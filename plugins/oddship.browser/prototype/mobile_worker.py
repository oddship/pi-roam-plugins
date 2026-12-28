#!/usr/bin/python3
"""Candidate only. Fork of pixel.py fe757e79; no key, terminal, or destination mode."""
import contextlib, http.client, ipaddress, json, os, re
import select, signal, socket, socketserver, ssl, subprocess as sp, sys, time
from pathlib import Path

PIXEL='100.80.68.66'
SOCKS=1080
PROXY=1081
BIN=['/usr/bin/systemd-run','/usr/bin/python3','/usr/bin/ip','/usr/bin/mount',
     '/usr/bin/tailscale','/usr/sbin/tailscaled','/usr/bin/slirp4netns',
     '/usr/sbin/nft','/usr/bin/xvfb-run','/usr/bin/Xvfb','/usr/bin/xauth',
     '/usr/bin/google-chrome','/usr/bin/setpriv','/usr/bin/systemctl','/bin/sh','/usr/bin/cat']
# Ubuntu installs ip under /usr/sbin on some hosts.
IP='/usr/sbin/ip' if Path('/usr/sbin/ip').exists() else '/usr/bin/ip'
BIN[2]=IP
NULL=sp.DEVNULL

def require(ok):
    if not ok: raise RuntimeError('precondition failed')

def commands(root):
    sock=str(root/'agent.sock')
    return (['/usr/sbin/tailscaled','--tun=userspace-networking','--state=mem:',
             '--statedir='+str(root),'--socket='+sock,'--port=0','--no-logs-no-support',
             '--socks5-server=127.0.0.1:1080'],['/usr/bin/tailscale','--socket='+sock])

def chrome(home):
    return ['/usr/bin/google-chrome','--user-data-dir='+str(home/'profile'),
            '--proxy-server=http://127.0.0.1:1081','--proxy-bypass-list=<-loopback>',
            '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
            '--no-first-run','--no-default-browser-check','--disable-quic',
            '--disable-background-networking','--disable-sync','--disable-extensions',
            '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
            '--window-size=1440,1000','about:blank']

def run(cmd,data=b'',timeout=6):
    return sp.run(cmd,input=data,stdout=sp.PIPE,stderr=NULL,check=True,timeout=timeout).stdout

def check_status(info,expected):
    node=info.get('ExitNodeStatus') or {}
    require(info.get('BackendState')=='Running' and node.get('Online') is True)
    peers=[p for p in (info.get('Peer') or {}).values() if PIXEL in (p.get('TailscaleIPs') or [])]
    require(len(peers)==1)
    peer=peers[0]
    require(all(peer.get(k) is True for k in ('Online','ExitNode','ExitNodeOption')))
    require(peer.get('ID')==node.get('ID') and peer['ID']==expected)

# Only the isolated namespace has these rules. Block any direct dial of browser
# destinations by the daemon too, even if its userspace routing were to fall back.
RULES=b'''table inet pixel {
 set guarded { type ipv4_addr; }
 chain output {
  type filter hook output priority -100; policy drop;
  ip daddr @guarded drop
  meta skuid 0 accept
  meta skuid 65534 oifname "lo" ip daddr 127.0.0.1 tcp dport 1081 accept
 }
}'''

def nft(rule):
    require(os.readlink('/proc/self/ns/net')!=os.readlink('/proc/1/ns/net'))
    run(['/usr/sbin/nft','-f','-'],rule+b'\n')

def exact(s,n):
    buf=b''
    while len(buf)<n:
        part=s.recv(n-len(buf)); require(part); buf+=part
    return buf

def numeric(ip):
    addr=ipaddress.IPv4Address(ip)
    require(addr.is_global and not addr.is_multicast and not addr.is_reserved)
    return addr

def through_pixel(ip):
    addr=numeric(ip)
    nft(('add element inet pixel guarded { '+str(addr)+' }').encode())
    require(ready.is_set())
    s=socket.create_connection(('127.0.0.1',SOCKS),timeout=10)
    try:
        s.sendall(b'\x05\x01\x00'); require(exact(s,2)==b'\x05\x00')
        s.sendall(b'\x05\x01\x00\x01'+addr.packed+b'\x01\xbb')
        reply=exact(s,4); require(reply[:3]==b'\x05\x00\x00')
        exact(s,{1:4,4:16}[reply[3]]+2)
        return s
    except BaseException:
        s.close(); raise

def fetch(ip,name,path):
    with through_pixel(ip) as raw, ssl.create_default_context().wrap_socket(raw,server_hostname=name) as s:
        s.sendall(f'GET {path} HTTP/1.1\r\nHost: {name}\r\nAccept: application/dns-json, */*\r\nConnection: close\r\n\r\n'.encode('ascii'))
        r=http.client.HTTPResponse(s); r.begin(); require(r.status==200)
        return r.read(65536)

def domain(name):
    labels=name.lower().split('.')
    require(len(name)<=253 and len(labels)>1 and labels[-1].isalpha())
    require(all(re.fullmatch('[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?',x) for x in labels))
    require(labels[-1] not in ('local','localhost','internal','lan','ts','onion','arpa','home'))
    require(not name.lower().endswith('.ts.net'))
    return name.lower()

def resolve(name):
    # Never use host DNS for a browser destination, including proxy requests.
    data=fetch('1.1.1.1','cloudflare-dns.com','/dns-query?type=A&name='+domain(name))
    return str(numeric(next(x['data'] for x in json.loads(data)['Answer'] if x['type']==1)))

class Tunnel(socketserver.StreamRequestHandler):
    rbufsize=0
    timeout=12
    def handle(self):
        method,target,version=self.rfile.readline(512).decode('ascii').split()
        require(method=='CONNECT' and target.endswith(':443') and version.startswith('HTTP/1.'))
        name=domain(target[:-4]); total=0
        while True:
            h=self.rfile.readline(4096); total+=len(h); require(h and total<16384)
            if h==b'\r\n': break
        with through_pixel(resolve(name)) as remote:
            self.connection.sendall(b'HTTP/1.1 200 Connection Established\r\n\r\n')
            while ready.is_set():
                for src in select.select([remote,self.connection],[],[],3)[0]:
                    buf=src.recv(65536)
                    if not buf:return
                    (remote if src==self.connection else self.connection).sendall(buf)

class Proxy(socketserver.ThreadingTCPServer):
    request_queue_size=64
    def handle_error(self,*_): pass  # no URLs, credentials or tracebacks

@contextlib.contextmanager
def process(cmd,**kw):
    p=sp.Popen(cmd,stdin=NULL,stdout=NULL,stderr=NULL,**kw)
    try: yield p
    finally:
        if p.poll() is None:
            p.terminate()
            try:p.wait(2)
            except sp.TimeoutExpired:p.kill();p.wait()

DROP=['/usr/bin/setpriv','--reuid=65534','--regid=65534','--clear-groups']

def verify_country():
    lines=fetch('1.1.1.1','one.one.one.one','/cdn-cgi/trace').splitlines()
    require([line for line in lines if line.startswith(b'loc=')]==[b'loc=IN'])

def worker(unit,policy):
    import threading
    global ready
    ready=threading.Event()
    root=Path('/run')/unit
    require(re.fullmatch('pixel-web-[0-9a-f]{12}',unit) and os.getenv('RUNTIME_DIRECTORY')==str(root))
    require(root.stat().st_uid==0 and root.stat().st_mode & 0o077==0)
    os.umask(0o077)
    def abort(*_): raise SystemExit(1)
    signal.signal(signal.SIGTERM,abort)
    with contextlib.ExitStack() as stack:
        # Only slirp keeps a host network handle. No published ports or host routes.
        r,w=os.pipe(); host=os.open('/proc/self/ns/net',os.O_RDONLY)
        before_mount=os.stat('/proc/self/ns/mnt').st_ino
        os.unshare(os.CLONE_NEWNET|os.CLONE_NEWNS)
        require(os.stat('/proc/self/ns/net').st_ino!=os.fstat(host).st_ino)
        require(os.stat('/proc/self/ns/mnt').st_ino!=before_mount)
        run(['/usr/bin/mount','--make-rprivate','/'])
        run([IP,'link','set','lo','up']); nft(RULES)
        slirp=stack.enter_context(process(['/usr/bin/slirp4netns','--configure','--disable-host-loopback',
                 '--ready-fd='+str(w),str(os.getpid()),'tap0'],pass_fds=(w,host),
                 preexec_fn=lambda:os.setns(host,os.CLONE_NEWNET)))
        os.close(host);os.close(w);require(select.select([r],[],[],10)[0] and os.read(r,1));os.close(r)
        # This bind mount is visible only in this private, non-propagating mount namespace.
        dns=root/'resolv';dns.write_text('nameserver 10.0.2.3\n')
        run(['/usr/bin/mount','--bind',str(dns),str(Path('/etc/resolv.conf').resolve(strict=True))])
        daemon,cli=commands(root)
        ts=stack.enter_context(process(daemon))
        for _ in range(100):
            if (root/'agent.sock').exists():break
            time.sleep(.1)
        require((root/'agent.sock').is_socket() and ts.poll() is None)
        try:
            print('Authenticating private node and checking peer.',file=sys.stderr,flush=True)
            authenticate(cli,unit,policy)
            run(cli+['set','--exit-node='+PIXEL,'--exit-node-allow-lan-access=false'])
            def check():
                require(ts.poll() is None and slirp.poll() is None)
                require(not select.select([sys.stdin],[],[],0)[0])
                check_identity(status(cli),policy,selected=True)
            for _ in range(15):
                try:check();break
                except Exception:time.sleep(1)
            check();ready.set()
            # Validate expected country over the guarded path before launching Chrome.
            print('Checking guarded egress and DNS.',file=sys.stderr,flush=True)
            verify_country()
            resolve('example.com');check()
            proxy=stack.enter_context(Proxy(('127.0.0.1',PROXY),Tunnel))
            threading.Thread(target=proxy.serve_forever,daemon=True).start()
            print('Starting private graphical browser.',file=sys.stderr,flush=True)
            home=Path('/tmp')/unit; home.mkdir(mode=0o700);os.chown(home,65534,65534)
            cmd=DROP+['/usr/bin/xvfb-run','-a','-f',str(home/'auth'),'-s','-screen 0 1480x1100x24 -nolisten tcp',
                 '/bin/sh','-c','echo "$DISPLAY" > "$HOME/display"; exec "$@"','chrome']+chrome(home)
            try:
                env={'HOME':str(home),'PATH':'/usr/bin:/bin','LANG':'C.UTF-8'}
                with process(cmd,cwd=home,env=env) as browser:
                    time.sleep(2);check();require(browser.poll() is None)
                    print('READY '+unit,flush=True)
                    while browser.poll() is None:
                        check()
                        time.sleep(1)
            finally:ready.clear();proxy.shutdown()
        finally:
            ready.clear()
            with contextlib.suppress(Exception):run(cli+['logout'],timeout=4)

def blockers():
    issues=['missing executable: '+x for x in BIN if not (Path(x).is_file() and os.access(x,os.X_OK))]
    if not Path('/etc/resolv.conf').is_file():issues.append('missing resolver mount target')
    if sys.version_info<(3,12) or not all(hasattr(os,x) for x in ('unshare','setns','CLONE_NEWNET','CLONE_NEWNS')):
        issues.append('requires Python 3.12+ with Linux namespace APIs')
    if not Path('/dev/net/tun').is_char_device():issues.append('missing TUN character device')
    if not Path('/run/systemd/system').is_dir():issues.append('systemd runtime not detected')
    if os.geteuid()!=0:issues.append('owner activation needs root')
    return issues

LINK = re.compile(r'https://login\.tailscale\.com/a/[A-Za-z0-9_-]{8,256}')


def check_identity(info, policy, selected=False):
    require(info['BackendState'] == 'Running' and info['CurrentTailnet']['Name'] == policy['tailnet'])
    me = info['Self']
    require(me['Online'] is True and me.get('Tags') in (None, []))
    require(type(me['UserID']) is int and me['UserID'] == policy['userID'])
    # Visibility is only a negative signal. It cannot prove restricted grants.
    peer, = info['Peer'].values()
    require(peer['ID'] == policy['peer'] and PIXEL in peer['TailscaleIPs'])
    require(peer.get('Tags') in (None, []) and peer['Online'] is True and peer['ExitNodeOption'] is True)
    defaults = {'0.0.0.0/0', '::/0'}
    hosts = {str(ipaddress.ip_network(ipaddress.ip_address(ip))) for ip in peer['TailscaleIPs']}
    require(set(peer['AllowedIPs']) <= defaults | hosts)
    require(set(peer.get('PrimaryRoutes') or []) <= defaults)
    if selected:
        check_status(info, policy['peer'])
    else:
        require(not info.get('ExitNodeStatus') and not peer.get('ExitNode'))


def status(cli):
    return json.loads(run(cli + ['status', '--json'], timeout=3))


def authenticate(cli, unit, policy):
    require(cli == commands(Path('/run')/unit)[1])
    # Neither daemon nor CLI output is inherited. Extract only AuthURL from
    # the fresh private LocalAPI status; never forward CLI diagnostics or QR.
    with process(cli + ['up', '--hostname='+unit, '--accept-dns=false', '--accept-routes=false',
                        '--shields-up', '--netfilter-mode=off',
                        '--qr=false', '--timeout=180s']) as login:
        for _ in range(60):
            require(login.poll() is None)
            info = status(cli)
            url = info.get('AuthURL')
            if url:
                require(info['BackendState'] == 'NeedsLogin' and LINK.fullmatch(url))
                print(url, flush=True)
                break
            time.sleep(.25)
        else:
            require(False)
        require(login.wait(timeout=180) == 0)
    check_identity(status(cli), policy)
    print('ENROLLED', flush=True)
    # Supervisor rechecks the local review before allowing exit selection.
    require(sys.stdin.buffer.readline(4) == b'OK\n')


if __name__ == '__main__':
    try:
        require(len(sys.argv)==3 and sys.argv[1]=='--mobile' and sys.flags.isolated and os.geteuid()==0)
        worker(sys.argv[2], json.loads(sys.stdin.buffer.readline(1024)))
    except BaseException:
        sys.exit(1)
