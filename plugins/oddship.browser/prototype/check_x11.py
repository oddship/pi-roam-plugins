"""Opt-in Linux check. Run from a private temporary copy as a disposable UID."""
import importlib.util
import json
import os
import struct
import subprocess as sp
import sys
import time
from contextlib import contextmanager
from pathlib import Path


@contextmanager
def fixture(env):
    # Only this synthetic X event logger has a test observation pipe.
    with sp.Popen(['/usr/bin/xev', '-geometry', '400x400+0+0'], env=env,
                  stdin=sp.DEVNULL, stdout=2, stderr=sp.DEVNULL) as child:
        try:
            yield child
        finally:
            child.terminate()
            child.wait(2)


def check():
    with sp.Popen([sys.executable, '-I', '-B', __file__, 'child'], stdin=sp.PIPE,
                  stdout=sp.PIPE, stderr=sp.PIPE) as child:
        def request(*args):
            child.stdin.write(json.dumps(args).encode()+b'\n')
            child.stdin.flush()
            header = child.stdout.read(4)
            if not header:
                raise RuntimeError(child.stderr.read()[-500:])
            size, = struct.unpack('>I', header)
            assert size <= 700000
            data = child.stdout.read(size)
            assert len(data) == size
            return data
        try:
            time.sleep(.6)
            request("state")
            time.sleep(.25)
            jpg = request('state')
            assert jpg.startswith(b'\xff\xd8') and jpg.endswith(b'\xff\xd9')
            pixels = sp.check_output(['/usr/bin/ffmpeg', '-v', 'error', '-f', 'mjpeg', '-i', 'pipe:0',
                                      '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'], input=jpg)
            assert len(pixels) == 1480*1100 and max(pixels) > 200 and min(pixels) < 30
            kids = Path(f'/proc/{child.pid}/task/{child.pid}/children').read_text().split()
            assert len(kids) == 2
            assert not request('mouse', 200, 200, 'click')
            assert not request('scroll', 200, 200, 0, 60)
            assert not request('type', 'aZ!')
            assert not request('key', 'Enter')
            time.sleep(.15)
            child.stdin.close()
            events = child.stderr.read()
            assert child.wait(3) == 0
            assert all(not Path(f'/proc/{pid}').exists() for pid in kids)
            for token in (b'ButtonPress', b'ButtonRelease', b'button 1', b'button 5',
                          b'0x61, a', b'0x5a, Z', b'0x21, exclam', b'0xff0d, Return'):
                assert token in events, token
        finally:
            if child.poll() is None:
                child.terminate()
                child.wait(4)
    print('PASS: decoded full Xvfb JPEG, click, wheel, ASCII, Return, EOF reaped both children')


if __name__ == '__main__':
    if len(sys.argv) == 1:
        check()
    else:
        spec = importlib.util.spec_from_file_location('x11', Path(__file__).with_name('x11.py'))
        x11 = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(x11)
        x11.serve(fixture)
