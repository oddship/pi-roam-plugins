# Docker browser payload — offline experiment only, not authorized or deployed

The existing `pixel-browser` skill is the only approved path. This is a proposed
replacement for its **browser subprocess only**, not a second launcher. Neither
that skill nor the Pi plugin currently creates this container. There is no Docker
client, login flow, Tailscale state, owner activation or routing code here. Missing
integration is a hard stop, not an invitation to start a standalone container.

## What changes and what doesn't

Chrome and its disposable Xvfb/profile get a private PID/IPC namespace, read-only
root, tmpfs, no external interface, no published ports and no daemon access.
Even incorrect Chrome proxy settings should leave no external route. This is not
proof of isolation: root, the Docker daemon, the trusted Pi server and the owner
client remain trusted. Never use an untrusted daemon, shared terminal or recorder.

Docker cannot narrow a personal account's grants, force an account choice, prove
Pixel-only permissions or change device approval. Memory-only state doesn't grant
least privilege. No ordinary or interactive personal Tailscale login is authorized.
The private owner prompt, new restricted single-use ephemeral identity, preflight,
watchdog, exact egress and unchanged-host checks, stop on denial and revocation
requirements all remain. See `../../docs/mobile.md` for the separate inactive
proposal. Never enter credentials in the display.

## Offline image contract

`Dockerfile` uses **prototype/** as context. Use a current offline BuildKit with
Dockerfile-specific ignore support and no registry access. Stage only `x11.py`,
`container/display.py`, `container/Dockerfile` and its `.dockerignore` in an
otherwise empty context. `BASE` has no default: it must be a reviewed local
Linux amd64 image pinned by immutable digest, with no ONBUILD, volumes, exposed
ports, health checks, login/profile data, injected environment, proxy settings,
custom CAs or sandbox overrides. Require a clean Ubuntu 24.04 distribution base
with `/bin/sh`, coreutils, UID/GID 65534 and these packages **plus their complete
signed dependency closure** (reference versions from the local inventory, not a
verified lock or an assertion of patch currency):

| Package | Reference version |
|---|---|
| google-chrome-stable | 159.0.8154.112-1 |
| python3 | 3.12.3-0ubuntu2.1 |
| xvfb | 2:21.1.12-1ubuntu1.9 |
| xkb-data | 2.41-2ubuntu1.1 |
| x11-xkb-utils | 7.7+8build2 |
| libxtst6 | 2:1.2.3-1.1ubuntu0.1 |
| libgdk-pixbuf-2.0-0 | 2.42.10+dfsg-3ubuntu3.4 |
| fonts-liberation | 1:2.1.5-3 |
| ca-certificates | 20261130ubuntu0.24.04.1 |

Require `/opt/google/chrome/chrome`, `/usr/bin/python3` ≥3.12, Xvfb with XTEST,
working keyboard maps, fonts, stock trust store and a functional GdkPixbuf JPEG
encoder. Use reviewed package archives, verify repository signatures and file
hashes offline, check Chrome licensing and updates before use. Installed package
lists are not verified archives; copying a running host's libraries, modified
configuration, caches or trust store would risk including host data. No production base was assembled or pulled. Build checks are not a renderer sandbox test. If the stock
seccomp/LSM policies, non-root Chrome namespaces, mount flags or Docker engine
can't meet the contract, stop. Never relax the sandbox or enable privileges.

## Local import experiment (synthetic only, blocked)

`archives.lock` records 238 package filenames, SHA-256 digests and URLs. To audit
on the original amd64 Noble snapshot, compare `/usr/bin/python3 -I -B lock.py`
with the lock. It solves against an empty installed status, then checks the
uncompressed Packages indexes against gpgv-verified Ubuntu and Chrome InRelease
files. New metadata may resolve differently; review changes before rebuilding.
`assemble.py` checks every archive (APT cache or HTTPS from the host) against
the reviewed lock. It extracts package data only, without maintainer scripts,
constructs identity files and a Mozilla CA bundle, and trims optional assets.
This is not a configured distro, a verified production base, or for distribution.

To reproduce the test **image only** from this directory on the isolated daemon,
use a private empty tmpfs with 1.3 GiB available and allow at least 2.6 GiB free
on the Docker filesystem. Use a fresh tag. Do not start a live session.

```bash
set -euo pipefail
src=$PWD
work=$(mktemp -d /dev/shm/browser-build.XXXXXXXX)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
umask 022
export DOCKER_HOST=unix:///run/docker-none/docker.sock DOCKER_CONFIG="$work/cli"
mkdir cli
/usr/bin/python3 -I -B "$src/assemble.py"
tar --numeric-owner --owner=0 --group=0 --sort=name --mtime=@0 -C rootfs -cf - . |
  gzip -1n | docker import -c 'USER 65534:65534' -c 'WORKDIR /opt/display' \
    -c 'ENTRYPOINT ["/usr/bin/python3","-I","-B","/opt/display/display.py"]' - oddship-browser:offline-noble-159
```

Docker 29.1.3 on this host: the imported image ran as 65534 with only loopback,
read-only root, private IPC, no capabilities, no-new-privileges, stock sandbox
policies and no host mounts. Python encoded a synthetic JPEG, Xvfb completed
XTEST negotiation and Chrome 159.0.8154.112 started with a synthetic data URL.
Chrome failed **before rendering**: `Failed to move to new namespace: PID
namespaces supported, Network namespace supported, but failed: errno = Operation
not permitted`, then `Zygote process exited prematurely with exit code 82`.
No viewer frame or owner integration was validated. Stop here on this runtime;
use an isolated host/runtime where stock policy already supports sandboxed
non-root Chrome namespaces. Do not weaken Chrome, seccomp, LSM or Docker flags.

## Required future integration (not implemented by the skill)

- A trusted owner-only supervisor must pin the live skill unit, preflight result,
  scope, image and immutable container ID. `spec.py` returns only an Engine create
  dictionary; it does not authorize or call Docker. Inspect effective settings,
  mounts, logging, namespace isolation and image before allowing the lease. Never
  give the plugin or the container a Docker control socket. Only local trusted
  rootful Linux Engine with matching UID mapping is contemplated.
- Inside the approved unit, provide **only** two distinct AF_UNIX stream sockets
  in the root-owned 0700 runtime directory. Each socket is bound by root, owned
  65534:65534 mode 0600, individually read-only bind-mounted; never share the
  directory, node socket, host X11 or profile. Pin caller credentials and container
  membership. `connect` must dispatch each stream directly to that unit's existing
  guarded `Tunnel` handler, not a general proxy. `lease` accepts once and sends
  one ASCII `1` only after all guards and owner attachment are valid. Keep silent
  until teardown. Invalidate readiness, close all streams and end both sides on
  guard, listener, owner or unit loss. No host TCP listener. The container's
  own loopback relay only copies bytes to `connect`; no upstream TCP/DNS code.
- `owner.py` consumes one **already authorized**, scoped operator socket from the
  existing `x11.ts` / `operator_display.py` owner gate and one **already upgraded**
  private Engine attach stream (stdin/stdout only, no logs, stderr or TTY). The
  supervisor must bind them to the same run and never allow reattachment. Unix
  root credentials alone are not person authentication. No current operator
  launcher is compatible: its PID/X11 checks target the old browser process.
- Reuses `x11.py` with anonymous pipes, private X authority, 10 s idle and 300 s
  maximum viewer time. Stop on any failure, EOF, lease change or timeout. Docker
  runs outside the unit cgroup: the supervisor must enforce an independent hard
  deadline within the unit lifetime, kill/remove the exact container in cleanup,
  verify removal even after supervisor loss, stop that unit and verify runtime
  and ephemeral device removal. AutoRemove alone does not stop a running orphan.

Offline checks from `prototype/`: `/usr/bin/python3 -I -B -Werror test_container.py`.
Synthetic streams and mocked owner transport only. A separate offline Docker
29.1.3 smoke check used a local BusyBox image whose binary matched the verified
installed package. Equivalent CLI restrictions showed only loopback, UID/GID
65534, empty bounding capabilities, no-new-privileges, seccomp filtering, tmpfs,
FIFO stdio, read-only mounts of two synthetic non-listening Unix sockets and
container removal. This did not test the exact Engine create/attach API, browser
image, renderer sandbox, unit integration, DNS, policy or live egress.
