"""Build offline-only Docker import input. Run in an empty private tmpfs directory."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import file_digest
from pathlib import Path
import shutil
import subprocess

HERE = Path(__file__).resolve().parent
ROOT = Path('rootfs')


def archive(line):
    name, digest, url = line.split()
    path = Path('/var/cache/apt/archives', name)
    if not path.is_file():
        path = Path(name)
        if not path.exists():
            subprocess.run(['curl', '-q', '-fsS', '--max-time', '120', '--retry', '2',
                            '--remove-on-error', '-o', path, url], check=True)
    with path.open('rb') as f:
        if file_digest(f, 'sha256').hexdigest() != digest:
            raise ValueError(name)
    return path


def assemble():
    with ThreadPoolExecutor(5) as pool:
        archives = list(pool.map(archive, (HERE/'archives.lock').read_text().splitlines()))
    ROOT.mkdir(mode=0o755)
    for path in archives:
        subprocess.run(['dpkg-deb', '-x', path, ROOT], check=True)
    finish()


def finish():
    # No maintainer scripts. Provide merged-/usr links and fresh identity data.
    for child in (ROOT/'lib/x86_64-linux-gnu').iterdir():
        child.rename(ROOT/'usr/lib/x86_64-linux-gnu'/child.name)
    (ROOT/'lib/x86_64-linux-gnu').rmdir()
    (ROOT/'lib').rmdir()
    for name in ('bin', 'sbin', 'lib', 'lib64'):
        (ROOT/name).symlink_to('usr/'+name)
    (ROOT/'etc/passwd').write_text('root:x:0:0::/root:/bin/sh\nnobody:x:65534:65534::/tmp:/bin/false\n')
    (ROOT/'etc/group').write_text('root:x:0:\nnogroup:x:65534:\n')
    certs = sorted((ROOT/'usr/share/ca-certificates/mozilla').glob('*.crt'))
    (ROOT/'etc/ssl/certs/ca-certificates.crt').write_bytes(b''.join(c.read_bytes() for c in certs))
    for name in ('tmp', 'run', 'gate', 'opt/display'):
        (ROOT/name).mkdir()
    for name in ('connect', 'lease'):
        (ROOT/'gate'/name).touch()
    for src in (HERE/'display.py', HERE.parent/'x11.py'):
        dst = ROOT/'opt/display'/src.name
        shutil.copyfile(src, dst)
        dst.chmod(0o444)
    # English-only synthetic display; omit optional DRM, ML and management assets.
    chrome = ROOT/'opt/google/chrome'
    for path in (chrome/'locales').iterdir():
        if not path.name.startswith('en-US'):
            path.unlink()
    for name in ('chrome-management-service', 'libLiteRtWebGpuAccelerator.so',
                 'liboptimization_guide_internal.so'):
        (chrome/name).unlink()
    for path in (chrome/'WidevineCdm', ROOT/'usr/share/icons', ROOT/'usr/share/man'):
        shutil.rmtree(path)


if __name__ == '__main__':
    assemble()
