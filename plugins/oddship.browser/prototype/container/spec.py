"""Pure Docker Engine create specification. No client, start or attach API."""
import re


def specification(image, unit):
    if not re.fullmatch('sha256:[0-9a-f]{64}', image) or not re.fullmatch('pixel-web-[0-9a-f]{12}', unit):
        raise ValueError('Expected immutable local image and pinned unit')
    # The supervisor must pin and verify the actual unit and endpoints before
    # creation. String validation is NOT authorization.
    return dict(Image=image, User='65534:65534', NetworkDisabled=True,
                AttachStdin=True, AttachStdout=True, AttachStderr=False,
                Tty=False, OpenStdin=True, StdinOnce=True, StopTimeout=3,
                HostConfig=dict(NetworkMode='none', PublishAllPorts=False, Dns=['127.0.0.1'],
                    DnsSearch=['.'],
                    AutoRemove=True, Init=True, Privileged=False, CapDrop=['ALL'],
                    SecurityOpt=['no-new-privileges=true'], ReadonlyRootfs=True,
                    IpcMode='private', ShmSize=256 << 20, PidsLimit=256,
                    Memory=2 << 30, MemorySwap=2 << 30, NanoCpus=2_000_000_000,
                    LogConfig=dict(Type='none'), Ulimits=[dict(Name='core', Soft=0, Hard=0)],
                    Tmpfs={'/tmp': 'rw,nosuid,nodev,noexec,mode=1777,size=512m'},
                    Mounts=[dict(Type='bind', Source=f'/run/{unit}/{name}',
                                 Target=f'/gate/{name}', ReadOnly=True,
                                 BindOptions=dict(Propagation='rprivate', CreateMountpoint=False))
                            for name in ('connect', 'lease')]))
