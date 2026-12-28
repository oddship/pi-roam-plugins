"""Synthetic offline test ONLY inside reviewed disposable sandbox (see docs)."""
import json
import os
import struct
import subprocess as sp
import sys
import time
from pathlib import Path


def fixture(env):
    page = Path(env['HOME'], 'fixture.html')
    page.write_text('''<!doctype html><title>Synthetic</title>
    <input style="position:fixed;inset:0;width:100%;height:100%;background:#0000ff"
      oninput="if(this.value==='OK7')this.style.background='#00ff00'">''')
    return process(['/opt/google/chrome/chrome', '--user-data-dir='+env['HOME']+'/profile',
                    '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
                    '--disable-sync', '--disable-extensions', '--window-size=1440,1000',
                    '--window-position=0,0', page.as_uri()], env, cwd=env['HOME'])


def require_offline():
    interfaces = Path('/proc/net/dev').read_text().splitlines()[2:]
    if not os.getuid() or [line.split(':')[0].strip() for line in interfaces] != ['lo']:
        raise RuntimeError('Need isolated disposable unit')


def offline():
    with sp.Popen([sys.executable, '-I', '-B', __file__, 'child'], stdin=sp.PIPE,
                  stdout=sp.PIPE, stderr=sp.PIPE) as child:
        def request(*args):
            child.stdin.write(json.dumps(args).encode()+b'\n')
            child.stdin.flush()
            header = child.stdout.read(4)
            if not header:
                raise RuntimeError('Helper stopped')
            size, = struct.unpack('>I', header)
            assert size <= 700000
            data = child.stdout.read(size)
            assert len(data) == size
            return data

        def wait_color(channel):
            for _ in range(20):
                jpg = request('state')
                pixel = sp.check_output(['/usr/bin/ffmpeg', '-v', 'error', '-f', 'mjpeg', '-i', 'pipe:0',
                                         '-vf', 'crop=32:32:400:400,scale=1:1', '-pix_fmt', 'rgb24',
                                         '-f', 'rawvideo', 'pipe:1'], input=jpg)
                if len(pixel) == 3 and pixel[channel] > 220 and sum(pixel) < 300:
                    return
                time.sleep(.25)
            raise RuntimeError('Fixture did not change color')

        try:
            wait_color(2)
            request('mouse', 400, 400, 'click')
            request('type', 'OK7')
            wait_color(1)
            child.stdin.close()
            assert child.wait(5) == 0
        finally:
            if child.poll() is None:
                child.terminate()
                child.wait(4)
    print('PASS: offline sandboxed Chrome input changed full display JPEG from blue to green; EOF closed helper')


if __name__ == '__main__':
    require_offline()
    if len(sys.argv) == 1:
        offline()
    else:
        from importlib.util import module_from_spec, spec_from_file_location
        spec = spec_from_file_location('x11', Path(__file__).with_name('x11.py'))
        helper = module_from_spec(spec)
        spec.loader.exec_module(helper)
        process = helper.process
        helper.serve(fixture)
