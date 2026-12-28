"""Resolve test dependencies from authenticated, uncompressed Noble apt lists."""
from hashlib import sha256
from pathlib import Path
import subprocess
import tempfile
from urllib.parse import unquote

REQUEST = '''google-chrome-stable python3 xvfb xkb-data x11-xkb-utils libxtst6
libgdk-pixbuf-2.0-0 fonts-liberation ca-certificates dash coreutils'''.split()


def signed_index(base, suite, component, key):
    prefix = '/var/lib/apt/lists/' + base.replace('/', '_') + '_dists_' + suite + '_'
    release = Path(prefix + 'InRelease')
    data = subprocess.check_output(['gpgv', '--keyring', '/usr/share/keyrings/'+key+'.gpg',
                                    '--output', '-', release]).decode()
    name = component + '/binary-amd64/Packages'
    raw = Path(prefix + name.replace('/', '_')).read_bytes()
    if [sha256(raw).hexdigest(), str(len(raw)), name] not in [s.split() for s in data.splitlines()]:
        raise ValueError(name)
    for paragraph in raw.split(b'\n\n'):
        fields = dict(line.split(b': ', 1) for line in paragraph.splitlines()
                      if line.startswith((b'Filename: ', b'SHA256: ')))
        if b'Filename' in fields:
            yield 'https://' + base + '/' + fields[b'Filename'].decode(), fields[b'SHA256'].decode()


def resolve():
    with tempfile.TemporaryDirectory() as cache:
        Path(cache, 'partial').mkdir()
        plan = subprocess.check_output(['apt-get', '-o', 'Dir::State::status=/dev/null',
            '-o', 'Dir::Cache::archives='+cache, '-o', 'Debug::NoLocking=true', '--print-uris',
            '--no-install-recommends', '-y', 'install', *REQUEST], text=True)
    packages = {unquote(row.split("'")[1]): row.split()[1]
                for row in plan.splitlines() if row.startswith("'")}
    found = {}
    for base, suite, components, key in [
        ('dl.google.com/linux/chrome-stable/deb', 'stable', ['main'], 'google-chrome'),
        ('mirror.hetzner.com/ubuntu/packages', 'noble', ['main','universe'], 'ubuntu-archive-keyring'),
        ('mirror.hetzner.com/ubuntu/packages', 'noble-updates', ['main','universe'], 'ubuntu-archive-keyring'),
    ]:
        for component in components:
            for url, digest in signed_index(base, suite, component, key):
                if url in packages:
                    found[packages[url]] = digest + ' ' + url
    if not packages or len(found) != len(packages):
        raise ValueError(set(packages.values()) - found.keys())
    for name in sorted(found):
        print(name, found[name])


if __name__ == '__main__':
    resolve()
