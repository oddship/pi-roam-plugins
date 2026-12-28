"""Container payload only. No enrollment, endpoint selection or Docker API."""
import asyncio
import os
from pathlib import Path
import signal
import socket
import stat
import struct
import sys
import threading

sys.path.insert(0, str(Path(__file__).resolve().parent))
import x11
from x11 import require


def isolated():
    require(os.getuid() == os.getgid() == 65534 and len(sys.argv) == 1)
    require(socket.if_nameindex() == [(1, 'lo')])
    status = dict(line.split(':', 1) for line in Path('/proc/self/status').read_text().splitlines())
    require(int(status['Seccomp']) == 2 and int(status['NoNewPrivs']) == 1)
    require(int(status['CapBnd'], 16) == 0)
    require(os.statvfs('/').f_flag & os.ST_RDONLY)
    mounts = {p[1]: p[2:4] for p in (line.split() for line in Path('/proc/mounts').read_text().splitlines())}
    for path in ('/tmp', '/dev/shm'):
        kind, flags = mounts[path]
        require(kind == 'tmpfs' and {'nodev', 'nosuid', 'noexec'} <= set(flags.split(',')))
    for path in ('/gate/connect', '/gate/lease'):
        info = os.lstat(path)
        require(stat.S_ISSOCK(info.st_mode) and info.st_uid == 65534 and stat.S_IMODE(info.st_mode) == 0o600)
        require('ro' in mounts[path][1].split(','))
    require(all(stat.S_ISFIFO(os.fstat(fd).st_mode) for fd in (0, 1)))


def chrome(env):
    return x11.process(['/opt/google/chrome/chrome', '--user-data-dir='+env['HOME']+'/profile',
                        '--proxy-server=http://127.0.0.1:1081', '--proxy-bypass-list=<-loopback>',
                        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
                        '--no-first-run', '--no-default-browser-check', '--disable-quic',
                        '--disable-background-networking', '--disable-sync', '--disable-extensions',
                        '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
                        '--window-size=1440,1000', 'about:blank'], env, cwd=env['HOME'])


async def endpoint(path):
    reader, writer = await asyncio.wait_for(asyncio.open_unix_connection(path), 2)
    try:
        cred = writer.get_extra_info('socket').getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12)
        require(struct.unpack('3i', cred)[1] == 0)
        return reader, writer
    except BaseException:
        writer.close()
        raise


async def copy(reader, writer):
    while chunk := await reader.read(65536):
        writer.write(chunk)
        await asyncio.wait_for(writer.drain(), 10)


async def relay(reader, writer, failure, connect=endpoint):
    # No DNS, TCP upstream, target parsing or retries. The skill's Tunnel
    # remains the sole CONNECT authority, including for malformed requests.
    try:
        try:
            remote, upstream = await connect('/gate/connect')
        except Exception:
            failure.set()
            return
        tasks = [asyncio.create_task(copy(reader, upstream)), asyncio.create_task(copy(remote, writer))]
        try:
            await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        finally:
            upstream.close()
            for task in tasks:
                task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
    finally:
        writer.close()


async def supervise(view, lease, failure):
    # Any lease byte after readiness, EOF, viewer exit or local failure ends it.
    tasks = [asyncio.create_task(coro) for coro in (view.wait(), lease.read(1), failure.wait())]
    try:
        await asyncio.wait(tasks, timeout=300, return_when=asyncio.FIRST_COMPLETED)
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        if view.returncode is None:
            try:
                view.terminate()
                await asyncio.wait_for(view.wait(), 2)
            except asyncio.TimeoutError:
                view.kill()
                await view.wait()
            except ProcessLookupError:
                pass


def pipe(source, target, loop, failure):
    # Docker can provide named FIFOs. Give x11 only fresh anonymous pipes.
    def pump():
        try:
            while data := os.read(source, 65536):
                remaining = memoryview(data)
                while remaining:
                    remaining = remaining[os.write(target, remaining):]
        except OSError:
            pass
        finally:
            if not loop.is_closed():
                loop.call_soon_threadsafe(failure.set)
    threading.Thread(target=pump, daemon=True).start()


async def run():
    failure = asyncio.Event()
    for sig in (signal.SIGTERM, signal.SIGHUP, signal.SIGINT):
        asyncio.get_running_loop().add_signal_handler(sig, failure.set)
    lease, hold = await endpoint('/gate/lease')
    try:
        require(await asyncio.wait_for(lease.readexactly(1), 2) == b'1' and not failure.is_set())
        async def accept(reader, writer):
            await relay(reader, writer, failure)
        async with await asyncio.start_server(accept, '127.0.0.1', 1081, family=socket.AF_INET):
            r, w = os.pipe()
            out, send = os.pipe()
            try:
                view = await asyncio.create_subprocess_exec(
                    sys.executable, '-I', '-B', '-c',
                    "import sys; sys.path.insert(0,'/opt/display'); import display; display.x11.serve(display.chrome)",
                    stdin=r, stdout=send, stderr=asyncio.subprocess.DEVNULL)
            finally:
                os.close(r)
                os.close(send)
            loop = asyncio.get_running_loop()
            pipe(0, w, loop, failure)
            pipe(out, 1, loop, failure)
            await supervise(view, lease, failure)
    finally:
        hold.close()


if __name__ == '__main__':
    try:
        isolated()
        asyncio.run(run())
    except BaseException:
        os._exit(1)
