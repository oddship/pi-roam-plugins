"""Not installed. Restricted supervisor for the owner Display remote only."""
import json
import os
import re
import resource
import secrets
import select
import signal
import socket
import stat
import subprocess as sp
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from mobile_worker import LINK, blockers, require, run
from operator_display import Pin, child, identify, interrupted

CONFIG = Path('/etc/oddship-mobile.json')
WORKER = '/opt/oddship-mobile/mobile_worker.py'


def review(scope):
    with os.fdopen(os.open(CONFIG, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), 'rb') as f:
        meta = os.fstat(f.fileno())
        require(stat.S_ISREG(meta.st_mode) and meta.st_uid == 0 and stat.S_IMODE(meta.st_mode) == 0o600)
        data = f.read(4097)
        require(len(data) <= 4096)
        cfg = json.loads(data)
    return validate(cfg, scope)


def validate(cfg, scope):
    require(set(cfg) == {'scope', 'expires', 'review', 'peer', 'tailnet', 'userID'})
    require(type(scope) is list and cfg['scope'] == scope and len(scope) == 3
            and all(isinstance(s, str) and s for s in scope))
    now = time.time()
    require(type(cfg['expires']) is int and now < cfg['expires'] <= now+900)
    require(cfg['review'] == 'restricted-user:pixel-only:no-host-exit:v2')
    require(type(cfg['userID']) is int and cfg['userID'] > 0)
    require(re.fullmatch('[a-zA-Z0-9_-]{4,80}', cfg['peer']))
    require(re.fullmatch('[a-zA-Z0-9][a-zA-Z0-9.-]{0,199}', cfg['tailnet']))
    return cfg


def verify(cfg):
    # Only detects local review withdrawal or expiry, not a tailnet change.
    require(review(cfg['scope']) == cfg)


def service(unit):
    cmd = ['/usr/bin/systemd-run','--unit='+unit,'--wait','--pipe','--collect','--quiet','--expand-environment=no']
    for prop in ['PrivateTmp=yes','RuntimeDirectory='+unit,'RuntimeDirectoryMode=0700','RuntimeMaxSec=900',
                 'TimeoutStopSec=12','KillMode=control-group','LimitCORE=0','UMask=0077',
                 'InaccessiblePaths=-/run/tailscale -/var/lib/tailscale -/run/dbus -/run/user -/run/systemd/resolve/io.systemd.Resolve -/run/nscd -/etc/oddship-mobile.json']:
        cmd += ['-p', prop]
    return cmd + ['/usr/bin/python3','-I',WORKER,'--mobile',unit]


def supervise(proc, unit, cfg, conn):
    def message(seconds):
        require(select.select([proc.stdout, sys.stdin], [], [], seconds)[0] == [proc.stdout])
        line = proc.stdout.readline(512)
        require(line.endswith(b'\n'))
        return line[:-1].decode('ascii')
    proc.stdin.write(json.dumps({k:cfg[k] for k in ('tailnet','peer','userID')}).encode()+b'\n')
    link = message(45)
    require(LINK.fullmatch(link))
    print(unit, link, flush=True)
    del link
    require(message(180)=='ENROLLED')
    print('CHECKING', flush=True)
    verify(cfg)
    proc.stdin.write(b'OK\n')
    require(message(75)=='READY '+unit)
    verify(cfg)
    target = identify(unit, mobile=True)
    pid = os.fork()
    if not pid:
        try:
            child(conn, *target)
        finally:
            os._exit(1)
    try:
        conn.close()
        viewer = Pin(pid)
        print('READY', flush=True)
        while not select.select([viewer.fd, target[0].fd, sys.stdin], [], [], 30)[0]:
            verify(cfg)
    finally:
        os.kill(pid, signal.SIGKILL)
        os.waitpid(pid, 0)


def main():
    require(sys.flags.isolated and os.getuid()==0 and len(sys.argv)==1 and not sys.stdin.isatty())
    resource.setrlimit(resource.RLIMIT_CORE, (0,0))
    os.umask(0o077)
    for sig in (signal.SIGALRM, signal.SIGTERM, signal.SIGHUP):
        signal.signal(sig, interrupted)
    signal.alarm(660)
    with socket.socket(fileno=3) as conn:
        require(conn.family==socket.AF_UNIX and conn.type==socket.SOCK_STREAM)
        cfg = review(json.loads(sys.stdin.buffer.readline(1024)))
        require(not blockers())
        require(int(run(['/usr/bin/systemd-run','--version']).split()[1])>=255)
        require(run(['/usr/bin/tailscale','version']).split()[0]==b'1.106.6')
        verify(cfg)
        remaining = int(cfg['expires'] - time.time())
        require(remaining > 0)
        signal.alarm(min(660, remaining))
        unit = 'pixel-web-'+secrets.token_hex(6)
        proc = sp.Popen(service(unit), stdin=sp.PIPE, stdout=sp.PIPE, stderr=sp.DEVNULL, bufsize=0)
        try:
            supervise(proc, unit, cfg, conn)
        finally:
            signal.alarm(0)
            signal.signal(signal.SIGTERM, signal.SIG_IGN)
            sp.run(['/usr/bin/systemctl','stop',unit+'.service'], stdin=sp.DEVNULL,
                   stdout=sp.DEVNULL, stderr=sp.DEVNULL, timeout=20)
            proc.wait(timeout=5)


if __name__ == '__main__':
    try:
        main()
    except BaseException:
        sys.exit(1)
