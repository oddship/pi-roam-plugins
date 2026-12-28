"""Offline-only boundary experiment. Not loaded by the Pi Roam plugin."""
import json
import os
import secrets
import select
import subprocess
import time

SYSTEMD = '/usr/bin/systemd-run'
CHROME = '/opt/google/chrome/chrome'
# No outside network, account, profile, browser arguments or URL supplied by Pi.
# This literal runs inside the transient unit, never in the root process.
WORKER = r'''
import os, tempfile, stat, sys
if not (0 < os.getuid() == os.geteuid() and 0 < os.getgid() == os.getegid()):
    sys.exit(71)
if os.getgroups() or os.isatty(0) or os.isatty(1):
    sys.exit(72)
status = dict(line.strip().split(':',1) for line in open('/proc/self/status') if ':' in line)
if int(status['NoNewPrivs']) != 1 or any(int(status[k],16) for k in ('CapEff','CapPrm','CapBnd')):
    sys.exit(73)
if set(os.listdir('/sys/class/net')) - {'lo'}:
    sys.exit(74)
os.umask(0o077)
home = tempfile.mkdtemp(dir='/tmp',prefix='roam-')
os.chdir(home)
profile = os.path.join(home,'profile')
os.mkdir(profile,0o700)
chrome = '/opt/google/chrome/chrome'
for name in ('/', '/opt', '/opt/google', '/opt/google/chrome', chrome):
    info = os.lstat(name)
    if info.st_uid != 0 or info.st_mode & 0o022 or stat.S_ISLNK(info.st_mode):
        sys.exit(75)
if not stat.S_ISREG(info.st_mode) or info.st_mode & 0o6000:
    sys.exit(76)
# Chromium CDP reads fd 3, writes fd 4. Never emit diagnostic text to CDP.
os.dup2(0,3,inheritable=True)
os.dup2(1,4,inheritable=True)
null = os.open('/dev/null',os.O_RDWR)
for fd in (0,1,2): os.dup2(null,fd)
os.close(null)
os.execve(chrome,[chrome, '--headless=new','--remote-debugging-pipe',
    '--user-data-dir='+profile,'--no-first-run','--no-default-browser-check',
    '--disable-background-networking','--disable-sync','--disable-breakpad',
    '--password-store=basic','about:blank'],{
    'HOME':home,'TMPDIR':home,'XDG_RUNTIME_DIR':home,'PATH':'/usr/bin:/bin','LANG':'C.UTF-8'})
'''


def command():
    # No shell, no arbitrary privileged helper, no actor-controlled unit names.
    props = (
        'DynamicUser=yes', 'NoNewPrivileges=yes', 'CapabilityBoundingSet=',
        'PrivateNetwork=yes', 'PrivateDevices=yes', 'PrivateIPC=yes',
        'PrivateTmp=yes', 'ProtectHome=yes', 'ProtectSystem=strict',
        'ProtectProc=invisible', 'ProtectControlGroups=yes', 'ProtectKernelTunables=yes',
        'ProtectKernelModules=yes', 'ProtectKernelLogs=yes', 'RestrictSUIDSGID=yes',
        'InaccessiblePaths=/run /var/lib /var/log /srv', 'RestrictAddressFamilies=AF_UNIX',
        'UMask=0077', 'TasksMax=200', 'MemoryMax=768M', 'RuntimeMaxSec=25s',
        'KillMode=control-group', 'TimeoutStopSec=3s', 'LimitCORE=0',
    )
    return [SYSTEMD, '--quiet', '--pipe', '--wait', '--collect', '--service-type=exec',
            '--unit=prb-' + secrets.token_hex(8), *('--property='+p for p in props),
            '--', '/usr/bin/python3', '-I', '-S', '-c', WORKER]


def version_probe(reader, writer, timeout=15):
    """One fixed CDP request. Bounded, framed responses only; never log raw data."""
    writer.write(b'{"id":1,"method":"Browser.getVersion"}\0')
    writer.flush()
    end = time.monotonic() + timeout
    buf = bytearray()
    while True:
        left = end - time.monotonic()
        if left <= 0 or not select.select([reader], [], [], left)[0]:
            raise TimeoutError('No browser reply')
        chunk = os.read(reader.fileno(), 4096)
        if not chunk or len(buf) + len(chunk) > 65536:
            raise ValueError('Missing or excessive browser reply')
        buf.extend(chunk)
        if 0 not in chunk:
            continue
        result = json.loads(buf[:buf.index(0)])
        if (result.get('id') != 1 or not isinstance(result.get('result', {}).get('product'), str)
                or not result['result']['product'].startswith(('Chrome/', 'HeadlessChrome/'))):
            raise ValueError('Unexpected browser reply')
        writer.write(b'{"id":2,"method":"Browser.close"}\0')
        writer.flush()
        return


def probe():
    if os.getuid() or os.geteuid():
        raise PermissionError('Needs an operator-reviewed system service launch')
    # The manager starts Python as a transient, per-launch dynamic uid. Its unit
    # lifetime remains bounded even if this caller or systemd-run dies abruptly.
    with subprocess.Popen(command(), stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL, env={'PATH':'/usr/bin:/bin','LANG':'C'},
                          cwd='/', close_fds=True) as proc:
        try:
            version_probe(proc.stdout, proc.stdin)
            if proc.wait(timeout=8) != 0:
                raise RuntimeError('Browser did not exit cleanly')
        finally:
            if proc.poll() is None:
                proc.kill()
    print('Offline browser pipe responded; no network or renderer sandbox validation implied.')


if __name__ == '__main__':
    import sys
    if sys.argv[1:] != ['--offline-chrome-probe']:
        sys.exit('No action. Read prototype/README.md before explicitly opting in.')
    probe()
