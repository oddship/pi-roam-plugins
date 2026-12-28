"""One pre-authorized operator_display connection and one fresh private attach.

No listener, Docker API request, scope discovery or CLI. The trusted supervisor
supplies the exact scope it pinned at owner approval, never viewer input.
"""
import select
import socket
import struct
import time

from operator_display import grant
from x11 import require


def exact(stream, count):
    data = bytearray()
    deadline = time.monotonic() + 4
    while len(data) < count:
        require(time.monotonic() < deadline)
        part = stream.recv(count - len(data))
        require(part)
        data.extend(part)
    return data


def bridge(scope, owner, attached):
    # Take ownership even on validation failure. attached must already be an
    # upgraded, non-TTY, stdout-only Docker Engine stream, not a control fd.
    with owner, attached:
        require(owner.getsockname() == str(grant(scope) / 'view'))
        for stream in (owner, attached):
            require(stream.family == socket.AF_UNIX and stream.type == socket.SOCK_STREAM)
            require(struct.unpack('3i', stream.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))[1] == 0)
            stream.settimeout(4)
        limit = time.monotonic() + 300
        while time.monotonic() < limit:
            ready = select.select([owner, attached], [], [], 10)[0]
            require(ready)
            if owner in ready:
                command = owner.recv(2048)
                if not command:
                    return
                attached.sendall(command)
            if attached in ready:
                # Docker multiplexes stdout in arbitrary chunks, independent
                # of the inner length-prefixed X11 frame boundaries.
                header = exact(attached, 8)
                require(header[:4] == b'\x01\0\0\0')
                size, = struct.unpack('>I', header[4:])
                require(0 < size <= 700004)
                owner.sendall(exact(attached, size))
