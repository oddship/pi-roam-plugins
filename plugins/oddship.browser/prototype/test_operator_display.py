"""Synthetic operator boundary only; no unit queries, X server or network."""
import os
import socket
import struct
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import operator_display as op


class Operator(unittest.TestCase):
    def test_scope_and_listener(self):
        scope = op.grant('["owner", "session", "1"]')
        self.assertEqual(scope, op.grant('["owner","session","1"]'))
        self.assertNotEqual(scope, op.grant('["owner","session","2"]'))
        with self.assertRaises(ValueError):
            op.grant('["owner","../session","2"]')
        with tempfile.TemporaryDirectory() as temp:
            base = Path(temp)/scope.name
            with op.listener(base) as server, socket.socket(socket.AF_UNIX) as client:
                self.assertEqual(base.stat().st_mode & 0o777, 0o700)
                self.assertEqual((base/'view').stat().st_mode & 0o777, 0o600)
                client.connect(str(base/'view'))
                peer, _ = server.accept()
            self.assertFalse(base.exists())
            peer.close()

    def test_cookie(self):
        row = struct.pack('>H', 256) + b''.join(struct.pack('>H', len(s))+s for s in
                                              [b'local', b'99', op.AUTH, bytes(16)])
        self.assertEqual(op.authority(row, '99'), bytes(16))
        for data in (row[:-1], row+row, row.replace(b'99', b'98')):
            with self.assertRaises(ValueError):
                op.authority(data, '99')

    def test_unit(self):
        with patch.object(op.subprocess, 'check_output') as call:
            with self.assertRaises(ValueError):
                op.unit_pid('other.service')
            call.assert_not_called()

    def test_tree(self):
        unit = 'pixel-web-0123456789ab'
        class Fake:
            def __init__(self, pid):
                self.pid = pid
                self.root = tree/str(pid)
            def children(self):
                return [Fake(3)] if self.pid == 2 else [Fake(4), Fake(5)]
            def args(self):
                return {2: ['/usr/bin/python3','-I',op.SKILL,'--worker',unit,'example','blank'],
                        3: ['/bin/sh','/usr/bin/xvfb-run'],
                        4: ['Xvfb',':99','-nolisten','tcp','-auth','/tmp/'+unit+'/auth'],
                        5: ['chrome','--user-data-dir=/tmp/'+unit+'/profile']}[self.pid]
            def ns(self, name):
                return name+'-private'
            def poll(self):
                return None
        if os.getuid():
            self.skipTest('synthetic uid checks require root')
        with tempfile.TemporaryDirectory() as temp, patch.object(op, 'Pin', Fake), patch.object(op, 'unit_pid', return_value=2):
            tree = Path(temp)
            for i in range(2, 6):
                root = tree/str(i)
                (root/'ns').mkdir(parents=True)
                for name in ('net','mnt'):
                    (root/'ns'/name).touch()
                (root/'cgroup').write_text('0::/system.slice/'+unit+'.service\n')
                (root/'exe').symlink_to('/usr/bin/Xvfb' if i == 4 else '/opt/google/chrome/chrome')
                if i != 2:
                    os.chown(root,65534,65534)
            _, handles, _, number, server, app = op.identify(unit)
            for fd in handles:
                os.close(fd)
            self.assertEqual((number,server.pid,app.pid), ('99',4,5))
            (tree/'4/cgroup').write_text('0::/wrong.service\n')
            with self.assertRaises(ValueError):
                op.identify(unit)


if __name__ == '__main__':
    unittest.main()
