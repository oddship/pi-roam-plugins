"""One disposable Xvfb and one fixed local app. Import serve() in a reviewed
unprivileged launcher; no display, command or path accepted over the wire.
"""
import ctypes as C
import json
import os
import resource
import select
import signal
import socket
import struct
import subprocess
import tempfile
import time
from contextlib import contextmanager, closing
from pathlib import Path

W, H = 1480, 1100
AUTH = b'MIT-MAGIC-COOKIE-1'
KEYS = dict(Enter=0xff0d, Backspace=0xff08, Tab=0xff09, Escape=0xff1b,
            ArrowLeft=0xff51, ArrowUp=0xff52, ArrowRight=0xff53,
            ArrowDown=0xff54, Delete=0xffff, Home=0xff50, End=0xff57,
            PageUp=0xff55, PageDown=0xff56)


def require(ok):
    if not ok:
        raise ValueError('Viewer unavailable')


def jpeg(raw):
    # Xvfb ZPixmap is BGRX. GdkPixbuf needs packed RGB and no display.
    rgb = bytearray(W * H * 3)
    for i in range(3):
        rgb[i::3] = raw[2-i::4]
    lib = C.CDLL('libgdk_pixbuf-2.0.so.0')
    lib.gdk_pixbuf_new_from_data.restype = C.c_void_p
    buf = (C.c_char * len(rgb)).from_buffer(rgb)
    pix = C.c_void_p(lib.gdk_pixbuf_new_from_data(buf, 0, 0, 8, W, H, W*3, None, None))
    require(pix.value)
    try:
        for quality in (b'82', b'55', b'30'):
            data, size = C.c_void_p(), C.c_size_t()
            require(lib.gdk_pixbuf_save_to_buffer(pix, C.byref(data), C.byref(size),
                                                 b'jpeg', None, b'quality', quality, None))
            try:
                if size.value <= 700000:
                    return C.string_at(data, size.value)
            finally:
                lib.g_free(data)
        raise ValueError()
    finally:
        lib.g_object_unref(pix)


class Display:
    # Use one pinned socket: check the creating process *before* X auth,
    # never consult DISPLAY, Xlib defaults, TCP, or reconnect on failure.
    def __init__(self, sock, server, number, cookie):
        self.sock = sock
        sock.settimeout(3)
        sock.connect('\0/tmp/.X11-unix/X' + number)
        pid, uid, _ = struct.unpack('3i', sock.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))
        require(pid == server.pid and uid == os.getuid() and server.poll() is None)
        sock.sendall(struct.pack('<Bx5H', 108, 11, 0, len(AUTH), 16, 0) + AUTH + b'\0\0' + cookie)
        header = self.read(8)
        require(header[0] == 1)
        setup = self.read(struct.unpack_from('<H', header, 6)[0]*4)
        formats = 32 + ((struct.unpack_from('<H', setup, 16)[0]+3) & ~3)
        screen = formats + 8*setup[21]
        require(setup[20] == 1 and setup[22] == 0 and setup[screen+38] == 24)
        require(any(setup[i:i+2] == bytes([24, 32]) for i in range(formats, screen, 8)))
        require(struct.unpack_from('<HH', setup, screen+20) == (W, H))
        self.root = struct.unpack_from('<I', setup, screen)[0]
        ext, _ = self.reply(struct.pack('<BBHH2x8s', 98, 0, 4, 5, b'XTEST'))
        require(ext[8])
        self.xtest = ext[9]
        first = setup[26]
        count = setup[27] - first + 1
        info, mapping = self.reply(struct.pack('<BBHBB2x', 101, 0, 2, first, count))
        self.keys = {}
        for index in range(count):
            pair = struct.unpack_from('<II', mapping, index*info[1]*4)
            for shifted, key in enumerate(pair):
                self.keys.setdefault(key, (index+first, shifted))
        self.remainder = [0., 0.]

    def read(self, size):
        parts = bytearray()
        while len(parts) < size:
            data = self.sock.recv(size-len(parts))
            require(data)
            parts.extend(data)
        return parts

    def reply(self, request):
        self.sock.sendall(request)
        header = self.read(32)
        while header[0] == 34:  # MappingNotify (XKB switches core keyboard device on synthetic input)
            header = self.read(32)
        require(header[0] == 1)
        size = struct.unpack_from('<I', header, 4)[0]*4
        require(size <= W*H*4)
        return header, self.read(size)

    def fake(self, event, detail=0, x=0, y=0):
        self.sock.sendall(struct.pack('<BBHBB6xI8xhh8x', self.xtest, 2, 9, event, detail,
                                      self.root, x, y))

    def command(self, cmd):
        kind, *args = cmd
        if kind == 'state':
            header, raw = self.reply(struct.pack('<BBHIhhHHI', 73, 2, 5, self.root, 0, 0, W, H, 0xffffff))
            require(header[1] == 24 and len(raw) == W*H*4)
            return jpeg(raw)
        if kind in ('mouse', 'scroll'):
            x, y, *details = args
            require(type(x) is int and 0 <= x < W and type(y) is int and 0 <= y < H)
            self.fake(6, 0, x, y)
            if kind == 'mouse':
                event, = details
                require(event in ('down', 'up', 'move', 'click'))
                if event in ('down', 'click'):
                    self.fake(4, 1)
                if event in ('up', 'click'):
                    self.fake(5, 1)
            else:
                require(len(details) == 2)
                for i, delta in enumerate(details):
                    require(type(delta) in (float, int) and abs(delta) <= 1200)
                    self.remainder[i] += delta
                    ticks = int(self.remainder[i]/60)
                    self.remainder[i] -= 60*ticks
                    button = (6 if i == 0 else 4) + (ticks > 0)
                    for _ in range(abs(ticks)):
                        self.fake(4, button)
                        self.fake(5, button)
        else:
            text, = args
            if kind == 'type':
                require(1 <= len(text) <= 256 and text.isascii() and text.isprintable())
                symbols = map(ord, text)
            else:
                require(kind == 'key')
                symbols = [KEYS[text]]
            shift = self.keys[0xffe1][0]
            for code, shifted in [self.keys[s] for s in symbols]:
                if shifted:
                    self.fake(2, shift)
                self.fake(2, code)
                self.fake(3, code)
                if shifted:
                    self.fake(3, shift)
        self.reply(b'\x2b\0\1\0')  # GetInputFocus barrier: surface X errors before ack
        return b''


@contextmanager
def process(argv, env, **kwargs):
    with subprocess.Popen(argv, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                          stderr=subprocess.DEVNULL, **kwargs) as child:
        try:
            yield child
        finally:
            child.terminate()
            try:
                child.wait(1)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()


def interrupted(*_):
    raise InterruptedError()


def serve(start_app):
    """start_app(env) returns a context manager yielding a supervised Popen."""
    require(os.getuid() and len(set(os.getresuid())) == 1 and os.getgid() and
            len(set(os.getresgid())) == 1 and set(os.getgroups()) <= {os.getgid()})
    status = dict(line.split(':', 1) for line in Path('/proc/self/status').read_text().splitlines())
    require(all(int(status[k], 16) == 0 for k in ('CapInh', 'CapPrm', 'CapEff', 'CapAmb')))
    require(int(status['NoNewPrivs']) == 1)
    require(all(os.readlink(f'/proc/self/fd/{fd}').startswith('pipe:[') for fd in (0, 1)))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    os.umask(0o077)
    for sig in (signal.SIGALRM, signal.SIGTERM, signal.SIGHUP):
        signal.signal(sig, interrupted)
    signal.alarm(8)
    limit = time.monotonic() + 300
    with tempfile.TemporaryDirectory(dir='/tmp') as tmp:
        auth = Path(tmp, 'auth')
        cookie = os.urandom(16)
        auth.write_bytes(struct.pack('>HHHH', 65535, 0, 0, len(AUTH)) + AUTH + b'\0\x10' + cookie)
        env = dict(PATH='/usr/bin:/bin', HOME=tmp, XAUTHORITY=str(auth), LANG='C.UTF-8')
        r, w = os.pipe()
        cmd = ['/usr/bin/Xvfb', '-displayfd', str(w), '-screen', '0', f'{W}x{H}x24',
               '-auth', str(auth), '-nolisten', 'tcp', '-noreset']
        with os.fdopen(r, 'rb') as ready, os.fdopen(w, 'wb') as writer, \
                process(cmd, env, pass_fds=(w,)) as server, closing(socket.socket(socket.AF_UNIX)) as sock:
            writer.close()
            number = ready.readline(8).decode('ascii').strip()
            require(number.isdigit())
            display = Display(sock, server, number, cookie)
            with start_app(dict(env, DISPLAY=':'+number)) as app:
                exchange(display, server, app, limit)


def exchange(display, server, app, limit):
    signal.alarm(0)
    idle = time.monotonic() + 10
    pending = bytearray()
    while True:
        require(server.poll() is None and app.poll() is None and time.monotonic() < min(limit, idle))
        if not select.select([0], [], [], .25)[0]:
            continue
        data = os.read(0, 2048)
        if not data:
            return
        pending.extend(data)
        require(len(pending) <= 2048)
        if b'\n' not in pending:
            continue
        require(pending.count(b'\n') == 1 and pending.endswith(b'\n'))
        signal.alarm(4)
        payload = display.command(json.loads(pending))
        pending.clear()
        packet = memoryview(struct.pack('>I', len(payload)) + payload)
        while packet:
            packet = packet[os.write(1, packet):]
        signal.alarm(0)
        idle = time.monotonic() + 10
