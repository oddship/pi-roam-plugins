// SPDX-License-Identifier: MIT
import type { Provider } from './types.ts';

// Only the machine owner supplies an origin. Internal DNS is intentional;
// deployments must also constrain server egress to trusted networks.
export function checkOrigin(provider: Provider, origin: string) {
  if (typeof origin !== 'string') throw Error('Expected an HTTPS origin');
  const url = new URL(origin);
  const dns = url.hostname.split('.');
  const suffix = dns.at(-1)!;
  // Block loopback names, multicast DNS and the cloud metadata service.
  const metadata = suffix === 'internal' && dns.at(-2) === 'google' && dns.at(-3) === 'metadata';
  if (
    url.port === '0' ||
    url.hostname.length > 253 ||
    /^local(?:host)?$/.test(suffix) ||
    metadata ||
    url.protocol !== 'https:' ||
    url.origin !== origin ||
    dns.length < 2 ||
    !dns.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
    !/^[a-z]{2,63}$/.test(suffix) ||
    (provider.fixedOrigin && provider.fixedOrigin !== origin)
  )
    throw Error();
}

export async function send<T>(
  provider: Provider,
  origin: string,
  token: string,
  signal: AbortSignal | undefined,
  request: { path: string; body?: unknown; project(data: unknown): T },
) {
  checkOrigin(provider, origin);
  const { path, body, project } = request;
  const url = new URL(path, origin);
  if (
    !path.startsWith('/') ||
    path.startsWith('//') ||
    (provider.name === 'Dummie') !== token.startsWith('dpat_') ||
    url.origin !== origin ||
    url.pathname + url.search !== path ||
    !/^[!-~]+$/.test(token)
  )
    throw Error();
  const response = await fetch(url.href, {
    method: body === undefined ? 'GET' : 'POST',
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
      ...provider.auth(token),
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
    },
    body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
  });
  if (!response.ok || response.redirected || !response.body) {
    await response.body?.cancel();
    throw Error();
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader();
  while (true) {
    const { done, value: chunk } = await reader.read();
    if (done) break;
    size += chunk.byteLength;
    if (size > 2 * 1024 * 1024) {
      await reader.cancel();
      throw Error();
    }
    chunks.push(chunk);
  }
  const data: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  // Nomad returns the credential itself alongside the public AccessorID.
  // Discard that one field before the normal token check and projection.
  if (provider.name === 'Nomad' && path === provider.identity.path && data && typeof data === 'object' && 'SecretID' in data) {
    Reflect.deleteProperty(data, 'SecretID');
  }
  if (JSON.stringify(data).includes(JSON.stringify(token).slice(1, -1))) throw Error();
  const result = project(data);
  if (JSON.stringify(result).length > 100000) throw Error();
  return result;
}
