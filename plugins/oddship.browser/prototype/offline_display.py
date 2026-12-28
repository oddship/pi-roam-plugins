"""Trusted operator side only. One fixed offline sandbox, never an attach operation."""
import os
import secrets
import shutil
import subprocess as sp
import tempfile
from contextlib import contextmanager, ExitStack
from pathlib import Path


# Same confinement as service(true, 'rehearsal'), with a shorter deadline.
PROPERTIES = '''DynamicUser=yes
NoNewPrivileges=yes
CapabilityBoundingSet=
PrivateNetwork=yes
RestrictAddressFamilies=AF_UNIX
PrivateDevices=yes
PrivateIPC=yes
PrivateTmp=yes
ProtectHome=yes
ProtectSystem=strict
ProtectProc=invisible
ProtectControlGroups=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectKernelLogs=yes
RestrictSUIDSGID=yes
TemporaryFileSystem=/run:ro,mode=000 /var/lib:ro,mode=000 /var/log:ro,mode=000 /srv:ro,mode=000
UMask=0077
TasksMax=256
MemoryMax=1G
RuntimeMaxSec=45s
KillMode=control-group
TimeoutStopSec=3s
LimitCORE=0'''.splitlines()


@contextmanager
def provision():
    """Pass fds only to the private server; close parent copies immediately after spawn."""
    if os.getuid() or os.geteuid():
        raise RuntimeError('Operator context required')
    unit = 'odd-display-' + secrets.token_hex(10) + '.service'
    with tempfile.TemporaryDirectory(dir='/tmp') as tmp, ExitStack() as cleanup:
        for name in ('x11.py', 'check_x11_chrome.py'):
            path = Path(tmp, name)
            shutil.copyfile(Path(__file__).with_name(name), path)
            path.chmod(0o444)
        os.chmod(tmp, 0o555)
        def pipe():
            r, w = os.pipe()
            return (cleanup.enter_context(os.fdopen(r, 'rb', 0)),
                    cleanup.enter_context(os.fdopen(w, 'wb', 0)))
        requests, send = pipe()
        receive, replies = pipe()
        args = ['/usr/bin/systemd-run', '--quiet', '--pipe', '--wait', '--collect',
                '--service-type=exec', '--unit='+unit,
                *('--property='+p for p in PROPERTIES),
                '--property=BindReadOnlyPaths='+tmp+':/tmp/display', '--',
                '/usr/bin/env', '-i', 'PATH=/usr/bin:/bin', 'LANG=C.UTF-8',
                '/usr/bin/python3', '-I', '-B', '/tmp/display/check_x11_chrome.py', 'child']
        with sp.Popen(args, stdin=requests, stdout=replies, stderr=sp.DEVNULL,
                      env={'PATH': '/usr/bin:/bin'}) as worker:
            requests.close()
            replies.close()
            ends = (send, receive)
            spec = ':'.join(f'{f.fileno()}:{os.fstat(f.fileno()).st_ino}' for f in ends)
            try:
                yield ends, spec, unit
            finally:
                for f in ends:
                    f.close()
                if worker.wait(timeout=52):
                    raise RuntimeError('Display service failed')


def check(end):
    root = Path(__file__).resolve().parents[1]
    with provision() as (ends, spec, unit):
        env = dict(os.environ, ODDSHIP_DISPLAY_V1=spec, TEST_DISPLAY_UNIT=unit, TEST_DISPLAY_END=end)
        with sp.Popen(['node', '--import', '@earendil-works/pi-roam/v1/testing/page',
                       '--test', '--test-isolation=none', '--test-force-exit', 'test/x11.offline.tsx'],
                      pass_fds=tuple(f.fileno() for f in ends), cwd=root, env=env) as server:
            for f in ends:
                f.close()
            try:
                if server.wait(40):
                    raise RuntimeError('Pi test failed')
            finally:
                if server.poll() is None:
                    server.kill()


if __name__ == '__main__':
    check("revoke")
    check("disconnect")
