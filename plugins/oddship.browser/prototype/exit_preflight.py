"""Offline Tailscale exit adapter. Run with /usr/bin/python3 -IB exit_preflight.py
for synthetic tests only. No plugin registration, processes, terminal or network I/O.

A caller supplies ONLY the exit status and stdout bytes of the documented
pixel-browser/pixel.py --dry-run. Never pass live output. This module deliberately
cannot execute a privileged checkout, select an address, authorize or open a route.
Piped inspection lacks a TTY by construction; even a real TTY cannot prove privacy.

Integration boundary: a route request replaces normal launch, never wraps or
falls back to it. Return diagnostics only. The sole operator path is the existing
/root/projects/goa-flight-bookings/.pi/skills/pixel-browser/SKILL.md. New exits
need separate policy review; never substitute a peer in that launcher.

Owner lifecycle (not API flags):
1. Review trusted checkout, host prerequisites and isolation; resolve blockers.
   Approve this run only, verify no host exit and independently pin the advertised
   Pixel address and stable peer ID. Arrange a private root terminal and trusted
   interactive viewer before starting. Neither a shared pane nor a probe counts.
2. Privately issue a single-use short-lived least-privilege ephemeral key for
   that exit only, no other tailnet access. Owner runs the skill, hidden prompt
   only. No phone login, shared terminal, stored credential or host daemon changes.
3. Bind viewer/control exclusively to the current unit and verified live PID's
   mount/network namespaces and private X display, as the browser UID. Never
   export X authority, CDP, frames or inputs to Pi. Start blank. After launcher
   peer/country checks, verify actual Chrome HTTPS egress against expected exit
   and unchanged host networking before browsing. Country alone is insufficient.
4. Stop on viewer loss, stale identity, denial, mismatch, uncertainty or finish.
   Stop only that unit; verify inactive, runtime directory gone and ephemeral
   device removed (revoke if necessary). No retries outside isolation.
"""

from dataclasses import dataclass
import re
import unittest
from typing import Literal


@dataclass(frozen=True)
class Request:
    policy: str
    scope: str = 'browser-only'
    identity: str = 'ephemeral'
    control: str = 'owner-private'


@dataclass(frozen=True)
class Report:
    static: Literal['unsupported', 'unknown', 'blocked', 'clear']
    blockers: tuple[str, ...]

    @property
    def can_launch(self) -> Literal[False]:
        return False  # Even a clean inspection is not runtime evidence.


_PIXEL = Request('pixel-browser')
_HEADER = 'Offline inspection only. No activation. Static blockers: '
_FOOTER = 'Not validated: systemd 255+, privileges, sandbox, private viewer, routing or authorization.'
_ISSUES = {
    'missing resolver mount target',
    'requires Python 3.12+ with Linux namespace APIs',
    'missing TUN character device',
    'systemd runtime not detected',
    'owner activation needs root',
    'owner activation needs a private interactive terminal',
}
_PENDING = (
    'Per-run owner approval, pinned exit and unchanged host route unverified',
    'Runtime privileges, systemd 255+, isolation and sandbox unverified',
    'Private terminal and restricted ephemeral enrollment unverified',
    'Owner-only interactive viewer bound to this unit unavailable here',
    'Actual browser egress and host networking require owner verification',
)
_UNKNOWN = Report('unknown', ('Missing, failed or unexpected offline inspection',))


def preflight(request: Request, status: int, stdout: bytes) -> Report:
    """Normalize the skill's static report. Never forward arbitrary diagnostics."""
    if request != _PIXEL:
        return Report('unsupported', ('No reviewed skill for this exit or session mode',))
    if type(status) is not int or status != 0 or type(stdout) is not bytes:
        return _UNKNOWN
    if len(stdout) > 4096 or not stdout.isascii() or not stdout.endswith(b'\n'):
        return _UNKNOWN
    lines = stdout[:-1].decode('ascii').split('\n')
    issues = lines[1:-1]
    if lines[0] != _HEADER + str(len(issues)) or lines[-1] != _FOOTER:
        return _UNKNOWN
    blockers = []
    for line in issues:
        if line.startswith('- ') and line[2:] in _ISSUES:
            blockers.append(line[2:])
        elif re.fullmatch(r'- missing executable: /(?:usr/)?s?bin/[\w.-]+', line):
            blockers.append('Required executable missing; review skill inspection locally')
        else:
            return _UNKNOWN
    return Report('blocked' if blockers else 'clear', tuple(blockers) + _PENDING)


class OfflineTests(unittest.TestCase):
    clean = (_HEADER + '0\n' + _FOOTER + '\n').encode()

    def test_clean_is_not_permission(self):
        result = preflight(_PIXEL, 0, self.clean)
        self.assertEqual(result.static, 'clear')
        self.assertIn('viewer', ' '.join(result.blockers))
        self.assertFalse(result.can_launch)

    def test_zero_status_with_blockers(self):
        tty = 'owner activation needs a private interactive terminal'
        data = (_HEADER + '2\n- missing executable: /usr/bin/example\n- ' + tty + '\n' + _FOOTER + '\n').encode()
        result = preflight(_PIXEL, 0, data)
        self.assertEqual(result.static, 'blocked')
        self.assertIn(tty, result.blockers)
        self.assertNotIn('example', repr(result))
        self.assertFalse(result.can_launch)

    def test_no_fallback(self):
        for request in (Request('other'), Request('pixel-browser', scope='host'),
                        Request('pixel-browser', identity='persistent'),
                        Request('pixel-browser', control='shared')):
            self.assertEqual(preflight(request, 0, self.clean).static, 'unsupported')

    def test_bad_evidence(self):
        for data in (b'', b'\xff\n', self.clean[:-1], self.clean * 100,
                     self.clean.replace(b'0', b'1'), self.clean + b'extra\n',
                     self.clean.replace(b'0\n', b'1\n- unknown\n')):
            self.assertEqual(preflight(_PIXEL, 0, data), _UNKNOWN)
        self.assertEqual(preflight(_PIXEL, 1, self.clean), _UNKNOWN)


if __name__ == '__main__':
    unittest.main(argv=['exit_preflight'])
