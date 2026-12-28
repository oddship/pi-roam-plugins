import io
import os
import unittest
from sandbox_probe import command, version_probe, WORKER


class TestProbe(unittest.TestCase):
    def test_isolation(self):
        cmd = command()
        self.assertNotEqual(command(), cmd)
        for p in ['DynamicUser=yes', 'PrivateNetwork=yes', 'PrivateTmp=yes',
                  'ProtectHome=yes', 'NoNewPrivileges=yes', 'CapabilityBoundingSet=',
                  'KillMode=control-group', 'RestrictAddressFamilies=AF_UNIX']:
            self.assertIn('--property=' + p, cmd)
        self.assertEqual(cmd[-5:], ['/usr/bin/python3','-I','-S','-c',WORKER])
        compile(WORKER, 'worker', 'exec')
        self.assertIn('--remote-debugging-pipe', WORKER)
        self.assertNotIn('--remote-debugging-port', WORKER)
        self.assertNotIn('--no-sandbox', WORKER)

    def reply(self, body):
        r,w = os.pipe()
        with os.fdopen(r,'rb') as reader:
            with os.fdopen(w,'wb') as writer:
                writer.write(body)
            sent = io.BytesIO()
            version_probe(reader,sent,1)
            return sent.getvalue()

    def test_protocol(self):
        commands = self.reply(b'{"id":1,"result":{"product":"Chrome/test"}}\0')
        self.assertEqual(commands,b'{"id":1,"method":"Browser.getVersion"}\0{"id":2,"method":"Browser.close"}\0')

    def test_closed_malformed_or_wrong_id(self):
        for data in [b'',b'{}',b'bad\0',b'{"id":9,"result":{"product":"Chrome/test"}}\0']:
            with self.assertRaises(ValueError):
                self.reply(data)

    def test_deadline(self):
        r,w = os.pipe()
        with os.fdopen(r,'rb') as reader, os.fdopen(w,'wb'):
            with self.assertRaises(TimeoutError):
                version_probe(reader,io.BytesIO(),0.01)


if __name__ == '__main__':
    unittest.main()
