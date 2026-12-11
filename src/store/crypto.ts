// Web Crypto helpers for the store (Node 20+ and browsers on secure origins, incl. http://127.0.0.1): HMAC-SHA256 for
// webhook signatures and account ids, a constant-time compare, random ids. No dependencies.

const enc = new TextEncoder();

function subtle(): SubtleCrypto {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (!c?.subtle) throw new Error('Web Crypto is not available here');
  return c.subtle;
}

const hex = (buf: ArrayBuffer): string => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** HMAC-SHA256 of `data` (bytes as given, or the UTF-8 of a string) with `secret`, lower-case hex. */
export async function hmacHex(secret: string, data: string | Uint8Array): Promise<string> {
  const s = subtle();
  const key = await s.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bytes = typeof data === 'string' ? enc.encode(data) : data;
  return hex(await s.sign('HMAC', key, bytes as BufferSource));
}

/** Constant-time comparison of two hex strings (case-insensitive); false on any length or format mismatch. */
export function hexEqual(a: string, b: string): boolean {
  const x = a.trim().toLowerCase();
  const y = b.trim().toLowerCase();
  if (x.length !== y.length || x.length === 0 || !/^[0-9a-f]+$/.test(x) || !/^[0-9a-f]+$/.test(y)) return false;
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return d === 0;
}

/** `n` random bytes as hex (session ids). */
export function randomHex(n = 16): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (!c?.getRandomValues) throw new Error('Web Crypto is not available here');
  const b = new Uint8Array(n);
  c.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}
