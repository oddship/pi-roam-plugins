"""Owner terminal only. Attach once to an already-ready skill unit, never start it."""
import ctypes
import hashlib
import json
import os
import re
import resource
import select
import signal
import socket
import stat
import struct
import subprocess
import sys
import time
from contextlib import contextmanager
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from x11 import AUTH, Display, exchange, interrupted, require

SKILL = '/root/projects/goa-flight-bookings/.pi/skills/pixel-browser/pixel.py'
PROC = Path('/proc')


def grant(scope):
    fields = json.loads(scope)
    require(isinstance(fields, list) and len(fields) == 3 and
            all(isinstance(s, str) and re.fullmatch('[a-zA-Z0-9_-]{1,128}', s) for s in fields))
    canonical = json.dumps(fields, separators=(',', ':')).encode('ascii')
    return Path('/run/oddship-display-' + hashlib.sha256(canonical).hexdigest())


@contextmanager
def listener(directory):
    directory.mkdir(0o700)
    path = directory / 'view'
    try:
        with socket.socket(socket.AF_UNIX) as sock:
            sock.bind(str(path))
            path.chmod(0o600)
            sock.listen(1)
            yield sock
    finally:
        path.unlink(missing_ok=True)
        directory.rmdir()


class Pin:
    def __init__(self, pid):
        require(pid > 1)
        self.pid = pid
        self.fd = os.pidfd_open(pid)
        self.root = PROC / str(pid)

    def poll(self):
        return 1 if select.select([self.fd], [], [], 0)[0] else None

    def children(self):
        return [Pin(int(p)) for p in (self.root / f'task/{self.pid}/children').read_text().split()]

    def args(self):
        return (self.root / 'cmdline').read_bytes().decode().rstrip('\0').split('\0')

    def ns(self, name):
        return os.readlink(self.root / 'ns' / name)


def unit_pid(unit):
    require(re.fullmatch('pixel-web-[0-9a-f]{12}', unit))
    return int(subprocess.check_output(['/usr/bin/systemctl', 'show', '-p', 'MainPID', '--value', unit+'.service'],
                                       env={'PATH': '/usr/bin:/bin'}, stdin=subprocess.DEVNULL,
                                       stderr=subprocess.DEVNULL, timeout=4))


def identify(unit, *, mobile=False):
    worker = Pin(unit_pid(unit))
    args = worker.args()
    if mobile:
        require(args == ['/usr/bin/python3', '-I', '/opt/oddship-mobile/mobile_worker.py', '--mobile', unit]
                and worker.root.stat().st_uid == 0)
    else:
        require(len(args) == 7 and args[:5] == ['/usr/bin/python3', '-I', SKILL, '--worker', unit]
            and args[-1] in ('blank', 'handoff') and worker.root.stat().st_uid == 0)
    group = (worker.root / 'cgroup').read_text()
    require(group == f'0::/system.slice/{unit}.service\n')
    for name in ('net', 'mnt'):
        require(worker.ns(name) not in [os.readlink(PROC / p / 'ns' / name) for p in ('self', '1')])
    home = Path('/tmp') / unit
    # Follow the exact launcher process tree, never scan desktops or match a title.
    wrapper, = [p for p in worker.children() if '/usr/bin/xvfb-run' in p.args()[:2]]
    children = wrapper.children()
    server, = [p for p in children if os.readlink(p.root / 'exe') == '/usr/bin/Xvfb']
    chrome, = [p for p in children if '--user-data-dir='+str(home/'profile') in p.args()
               and Path(os.readlink(p.root / 'exe')).name == 'chrome']
    flags = server.args()
    require(re.fullmatch(':[0-9]{1,5}', flags[1]) and flags[flags.index('-auth')+1] == str(home/'auth')
            and flags[flags.index('-nolisten')+1] == 'tcp' and '-ac' not in flags)
    for p in (wrapper, server, chrome):
        require(p.root.stat().st_uid == 65534 and (p.root / 'cgroup').read_text() == group)
        require(all(p.ns(name) == worker.ns(name) for name in ('mnt', 'net')))
    namespaces = [os.open(worker.root / 'ns' / name, os.O_RDONLY) for name in ('mnt', 'net')]
    require(unit_pid(unit) == worker.pid and all(p.poll() is None for p in (worker, wrapper, server, chrome)))
    return worker, namespaces, home, flags[1][1:], server, chrome


def private_file(path):
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), 'rb') as f:
        info = os.fstat(f.fileno())
        require(stat.S_ISREG(info.st_mode) and info.st_uid == 65534 and not info.st_mode & 0o077)
        data = f.read(4097)
        require(len(data) <= 4096)
        return data


def authority(data, number):
    matches = []
    while data:
        family, = struct.unpack('>H', data[:2])
        data = data[2:]
        fields = []
        for _ in range(4):
            length, = struct.unpack('>H', data[:2])
            require(len(data) >= length+2)
            fields.append(data[2:2+length])
            data = data[2+length:]
        _, display, protocol, cookie = fields
        if family == 256 and display == number.encode('ascii') and protocol == AUTH:
            require(len(cookie) == 16)
            matches.append(cookie)
    key, = matches
    return key


def child(conn, worker, namespaces, home, number, server, chrome):
    # No launcher pipes, terminal or namespace handles in the protocol loop.
    os.setsid()
    os.dup2(conn.fileno(), 0)
    os.dup2(conn.fileno(), 1)
    os.dup2(os.open('/dev/null', os.O_WRONLY), 2)
    os.environ.clear()
    libc = ctypes.CDLL(None)
    require(libc.prctl(38, 1, 0, 0, 0) == 0)  # PR_SET_NO_NEW_PRIVS
    os.setns(namespaces[0], os.CLONE_NEWNS)
    os.setns(namespaces[1], os.CLONE_NEWNET)
    os.chdir('/')
    for fd in map(int, os.listdir('/proc/self/fd')):
        if fd > 2 and fd not in (worker.fd, server.fd, chrome.fd):
            try:
                os.close(fd)
            except OSError:
                pass
    os.setgroups([])
    os.setresgid(65534, 65534, 65534)
    os.setresuid(65534, 65534, 65534)
    require(os.getresuid() == os.getresgid() == (65534,)*3 and not os.getgroups())
    status = dict(line.split(':', 1) for line in Path('/proc/self/status').read_text().splitlines())
    require(all(int(status[k], 16) == 0 for k in ('CapInh', 'CapPrm', 'CapEff', 'CapAmb')))
    require(int(status['NoNewPrivs']) == 1 and libc.prctl(4, 0, 0, 0, 0) == 0)
    signal.alarm(5)
    require(worker.poll() is None and private_file(home/'display') == (':'+number+'\n').encode())
    key = authority(private_file(home/'auth'), number)
    with socket.socket(socket.AF_UNIX) as sock:
        display = Display(sock, server, number, key)
        signal.alarm(0)
        exchange(display, server, chrome, time.monotonic()+300)


def supervise(directory, target):
    worker = target[0]
    pid = None
    try:
        with listener(directory) as sock:
            print('Open the scoped owner display within 60 seconds. Viewer loss stops this unit.', flush=True)
            require(select.select([sock, worker.fd], [], [], 60)[0] == [sock])
            conn, _ = sock.accept()
        with conn:
            _, uid, _ = struct.unpack('3i', conn.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))
            require(uid == 0 and worker.poll() is None)
            pid = os.fork()
            if not pid:
                try:
                    child(conn, *target)
                    os._exit(0)
                finally:
                    os._exit(1)
        viewer = Pin(pid)
        require(select.select([viewer.fd, worker.fd], [], [], 310)[0])
    finally:
        if pid:
            os.kill(pid, signal.SIGKILL)  # unreaped direct child, never a looked-up PID
            os.waitpid(pid, 0)
        if worker.poll() is None:
            signal.pidfd_send_signal(worker.fd, signal.SIGTERM)
        print('Viewer closed. Verify service cleanup and ephemeral device removal privately.')


def main():
    require(len(sys.argv) == 1 and sys.flags.isolated and os.geteuid() == 0 and all(os.isatty(i) for i in range(3)))
    os.umask(0o077)
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    for sig in (signal.SIGALRM, signal.SIGTERM, signal.SIGHUP):
        signal.signal(sig, interrupted)
    directory = grant(input('Private terminal scope from owner display: '))
    unit = input('Exact READY unit without .service (viewer exit stops it): ')
    supervise(directory, identify(unit))


if __name__ == '__main__':
    try:
        main()
    except (Exception, KeyboardInterrupt):
        sys.exit('Viewer unavailable. Stop the exact launcher unit privately; verify cleanup. No fallback.')
