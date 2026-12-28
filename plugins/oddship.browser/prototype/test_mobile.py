"""Offline only. Neither subprocess launches nor network access are allowed."""
import contextlib
import copy
import io
import sys
import unittest
from pathlib import Path
from unittest.mock import patch, MagicMock

sys.path.insert(0,str(Path(__file__).resolve().parent))
import mobile as m
import mobile_worker as w


def deny(event, _):
    if event in ('socket.connect', 'socket.getaddrinfo', 'subprocess.Popen', 'os.fork', 'os.system'):
        raise AssertionError('live operation')


# Audit hooks are process-wide and cannot be removed. Limit this guard to
# the mobile suite so other suites can exercise their local Unix sockets.
_guard = False

def setUpModule():
    global _guard
    _guard = True
    unittest.addModuleCleanup(stop_guard)

def stop_guard():
    global _guard
    _guard = False

sys.addaudithook(lambda event, args: deny(event, args) if _guard else None)
policy = dict(peer='stable', userID=42, tailnet='example.invalid')
peer = dict(ID='stable', TailscaleIPs=[w.PIXEL], AllowedIPs=[w.PIXEL+'/32','0.0.0.0/0','::/0'], Online=True, ExitNodeOption=True)
info = dict(BackendState='Running', CurrentTailnet=dict(Name=policy['tailnet']),
            Self=dict(UserID=42, Online=True), Peer={'one':peer})
unit = 'pixel-web-0123456789ab'


class Offline(unittest.TestCase):
    def test_identity(self):
        w.check_identity(info, policy)
        routed = copy.deepcopy(info)
        routed['ExitNodeStatus'] = dict(ID='stable', Online=True)
        routed['Peer']['one']['ExitNode'] = True
        w.check_identity(routed, policy, selected=True)
        for change in (dict(Self=dict(UserID=43, Online=True)), dict(Self=dict(info['Self'], Tags=['other'])),
                       dict(Peer={'one':dict(peer, AllowedIPs=['10.0.0.0/8'], ExitNode=True)}),
                       dict(Peer={'one':dict(peer, PrimaryRoutes=['192.168.0.0/16'], ExitNode=True)}),
                       dict(Peer={'one':dict(peer, ID='other', ExitNode=True)}),
                       dict(Peer={'one':dict(peer, TailscaleIPs=['100.64.0.2'], ExitNode=True)}),
                       dict(CurrentTailnet={'Name':'other'}),dict(Peer={'one':peer,'two':peer}),
                       dict(ExitNodeStatus={'ID':'other','Online':True}),
                       dict(Peer={'one':dict(peer, Tags=['other'], ExitNode=True)})):
            with self.assertRaises((RuntimeError, ValueError)):
                w.check_identity(routed|change, policy, selected=True)

    def test_local_review(self):
        scope = ['owner','session','conversation']
        cfg = dict(scope=scope, expires=1500, review='restricted-user:pixel-only:no-host-exit:v2', **policy)
        with patch.object(m.time, 'time', return_value=1000):
            self.assertEqual(m.validate(cfg,scope),cfg)
            for change in (dict(expires=1000),dict(expires=1901),dict(userID=True),dict(scope=scope[::-1]),
                           dict(review='ordinary'),dict(secret='obsolete')):
                with self.assertRaises(RuntimeError):m.validate(cfg|change,scope)
        with patch.object(m,'review',return_value=dict(cfg,userID=43)):
            with self.assertRaises(RuntimeError):m.verify(cfg)

    def test_destination_guard(self):
        for addr in (w.PIXEL,'100.64.0.2','127.0.0.1','10.0.0.1','192.168.1.1','169.254.169.254'):
            with self.assertRaises(RuntimeError):w.through_pixel(addr)
        with patch.object(w,'nft',side_effect=RuntimeError()):
            with self.assertRaises(RuntimeError):w.through_pixel('1.1.1.1')

    def test_private_up(self):
        daemon,cli = w.commands(Path('/run')/unit)
        self.assertIn('--state=mem:',daemon)
        self.assertIn('--no-logs-no-support',daemon)
        self.assertIn('--socket=/run/'+unit+'/agent.sock', cli)
        login = MagicMock()
        login.poll.return_value=None
        login.wait.return_value=0
        with patch.object(w,'process',return_value=contextlib.nullcontext(login)) as proc, \
             patch.object(w,'status',side_effect=[dict(BackendState='NeedsLogin',AuthURL='synthetic'),info]), \
             patch.object(w,'LINK') as validator, patch('sys.stdin') as pipe, contextlib.redirect_stdout(io.StringIO()) as out:
            pipe.buffer.readline.return_value=b'OK\n'
            w.authenticate(cli, unit, policy)
            validator.fullmatch.assert_called_once_with('synthetic')
            self.assertEqual(out.getvalue(),'synthetic\nENROLLED\n')
            args = proc.call_args.args[0]
            self.assertEqual(args[:3],cli+['up'])
            self.assertTrue({'--shields-up','--accept-dns=false','--accept-routes=false','--qr=false'} <= set(args))
            self.assertFalse(any(arg.startswith(('--advertise','--auth','--exit-node')) for arg in args))
        with self.assertRaises(RuntimeError):w.authenticate(['tailscale'], unit, policy)

    def test_no_link_confusion(self):
        for url in ('http://login.tailscale.com/a/notreal0','https://login.tailscale.com.evil/a/notreal0',
                    'https://login.tailscale.com/a/notreal0?next','https://login.tailscale.com/a/notreal0#fragment',
                    'https://login.tailscale.com/a/notreal0\n','https://login.tailscale.com/a/../escape'):
            self.assertIsNone(w.LINK.fullmatch(url))

    def test_stop_before_exit(self):
        proc = MagicMock()
        proc.stdout.readline.side_effect=[b'synthetic\n',b'ENROLLED\n']
        with patch.object(m,'verify',side_effect=RuntimeError()),patch.object(m,'LINK'), \
             patch.object(m.select,'select',return_value=([proc.stdout],[],[])),contextlib.redirect_stdout(io.StringIO()):
            with self.assertRaises(RuntimeError):m.supervise(proc,unit,policy,None)
            self.assertEqual(proc.stdin.write.call_count,1)


if __name__=='__main__':unittest.main()
