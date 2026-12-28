"""Synthetic only. No Docker, browser, network listeners, skill or daemon."""
import asyncio
from pathlib import Path
import socket
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
from container import display, owner, spec


class Contract(unittest.TestCase):
    def test_create(self):
        image = 'sha256:' + 'b'*64
        unit = 'pixel-web-0123456789ab'
        cfg = spec.specification(image, unit)
        host = cfg['HostConfig']
        self.assertEqual(host['NetworkMode'], 'none')
        self.assertTrue(cfg['NetworkDisabled'] and cfg['StdinOnce'] and not cfg['Tty'])
        self.assertTrue(host['ReadonlyRootfs'] and host['AutoRemove'] and not host['Privileged'])
        self.assertEqual(host['CapDrop'], ['ALL'])
        self.assertEqual(host['LogConfig']['Type'], 'none')
        self.assertFalse(host['PublishAllPorts'] or host.get('PortBindings'))
        self.assertTrue(all(m['ReadOnly'] for m in host['Mounts']))
        self.assertEqual([m['Source'] for m in host['Mounts']], ['/run/'+unit+'/'+p for p in ('connect','lease')])
        for bad in (unit+'/../agent.sock', '../'+unit, '', unit+'\n'):
            with self.assertRaises(ValueError):
                spec.specification(image, bad)
        with self.assertRaises(ValueError):
            spec.specification('latest', unit)

    def test_owner_stream(self):
        from unittest.mock import MagicMock
        scope = '["test","session","conversation"]'
        def stream():
            sock = MagicMock(family=socket.AF_UNIX, type=socket.SOCK_STREAM)
            sock.getsockopt.return_value = bytes(12)
            return sock
        caller, docker = stream(), stream()
        caller.getsockname.return_value = str(owner.grant(scope) / 'view')
        with self.assertRaises(ValueError):
            owner.bridge('["other","session","conversation"]', caller, docker)
        docker.sendall.assert_not_called()
        caller.recv.side_effect = [b'input', b'']
        docker.recv.side_effect = [b'\x01\0', bytes(5)+b'\x03', b'abc']
        with patch.object(owner.select, 'select', side_effect=[([caller,docker],[],[]),([caller],[],[])]):
            owner.bridge(scope, caller, docker)
        caller.sendall.assert_called_once_with(b'abc')
        docker.sendall.assert_called_once_with(b'input')
        docker.recv.side_effect = [b'\x02'+bytes(7)]
        with patch.object(owner.select, 'select', return_value=([docker],[],[])), self.assertRaises(ValueError):
            owner.bridge(scope, caller, docker)
        caller.sendall.assert_called_once()

    def test_chrome(self):
        with patch.object(display.x11, 'process') as spawn:
            display.chrome({'HOME':'/tmp/synthetic'})
        args = spawn.call_args.args[0]
        self.assertEqual(args[-1], 'about:blank')
        self.assertIn('--proxy-bypass-list=<-loopback>', args)
        self.assertIn('--proxy-server=http://127.0.0.1:1081', args)
        self.assertFalse(any('sandbox' in a or 'debugging' in a or 'direct://' in a for a in args))


class Streams(unittest.IsolatedAsyncioTestCase):
    async def pair(self):
        sides = []
        for sock in socket.socketpair():
            reader, writer = await asyncio.open_connection(sock=sock)
            self.addCleanup(writer.close)
            sides.append((reader, writer))
        return sides

    async def test_duplex(self):
        (client, sender), local = await self.pair()
        remote, (proxy, reply) = await self.pair()
        failure = asyncio.Event()
        async def open_fixed(path):
            self.assertEqual(path, '/gate/connect')
            return remote
        task = asyncio.create_task(display.relay(*local, failure, open_fixed))
        request = b'CONNECT synthetic.invalid:443 HTTP/1.1\r\n\r\n'
        sender.write(request)
        self.assertEqual(await asyncio.wait_for(proxy.readexactly(len(request)), 1), request)
        reply.write(b'denied')
        self.assertEqual(await asyncio.wait_for(client.readexactly(6), 1), b'denied')
        reply.close()
        await asyncio.wait_for(task, 1)
        self.assertEqual(await client.read(), b'')
        self.assertFalse(failure.is_set())

    async def test_missing_endpoint(self):
        (client, _), local = await self.pair()
        failure = asyncio.Event()
        async def missing(path):
            raise FileNotFoundError()
        await display.relay(*local, failure, missing)
        self.assertTrue(failure.is_set())
        self.assertEqual(await client.read(), b'')

    async def test_revoke(self):
        for reason in ('lease', 'data', 'failure'):
            (lease, _), (_, guard) = await self.pair()
            failure = asyncio.Event()
            class Viewer:
                returncode = None
                stopped = asyncio.Event()
                async def wait(self):
                    await self.stopped.wait()
                def terminate(self):
                    self.returncode = -15
                    self.stopped.set()
            proc = Viewer()
            if reason == 'lease':
                guard.close()
            elif reason == 'data':
                guard.write(b'?')
            else:
                failure.set()
            await asyncio.wait_for(display.supervise(proc, lease, failure), 3)
            self.assertIsNotNone(proc.returncode)


if __name__ == '__main__':
    unittest.main()
