// The Versus service's keyed hash is HMAC-SHA256 (server/zenith-versus/hmac.ts): RFC 4231 test vectors, SHA-256 known
// answers, Node's own HMAC as a cross-check, and the properties keyed()/tokens rely on.
import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { hmacSha256, safeEqual, sha256, toHex } from '../server/zenith-versus/hmac';
import { keyed, tokenFor, untoken, vidOf } from '../server/zenith-versus/versus';

const hex = (s: string) => Uint8Array.from(s.match(/../g)!.map((b) => parseInt(b, 16)));
const enc = new TextEncoder();

describe('sha256 / hmacSha256', () => {
  it('SHA-256 known answers, including block boundaries', () => {
    expect(toHex(sha256(enc.encode('')))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(toHex(sha256(enc.encode('abc')))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    for (const n of [55, 56, 63, 64, 65, 119, 120, 1000]) {
      const m = new Uint8Array(n).map((_, i) => (i * 7 + 3) & 0xff);
      expect(toHex(sha256(m)), `len ${n}`).toBe(createHash('sha256').update(m).digest('hex'));
    }
  });

  it('RFC 4231 test cases 1, 2, 4 and 6 (long key)', () => {
    expect(toHex(hmacSha256(hex('0b'.repeat(20)), 'Hi There'))).toBe('b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7');
    expect(toHex(hmacSha256('Jefe', 'what do ya want for nothing?'))).toBe('5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843');
    expect(toHex(hmacSha256(hex('0102030405060708090a0b0c0d0e0f10111213141516171819'), hex('cd'.repeat(50)))))
      .toBe('82558a389a443c0ea4cc819899f2083a85f0faa3e578f8077a2e3ff46729665b');
    expect(toHex(hmacSha256(hex('aa'.repeat(131)), 'Test Using Larger Than Block-Size Key - Hash Key First')))
      .toBe('60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54');
  });

  it('matches Node for unicode keys and data', () => {
    for (const [k, d] of [['sécret', 'vid:Ayla#1234'], ['k', 'tok:' + 'x'.repeat(300)], ['', '']]) {
      expect(toHex(hmacSha256(k!, d!))).toBe(createHmac('sha256', k!).update(d!).digest('hex'));
    }
  });

  it('safeEqual', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});

describe('keyed and what uses it', () => {
  it('keyed = the first 96 bits of HMAC-SHA256(secret, text), as hex', () => {
    expect(keyed('s', 'vid:u1')).toBe(createHmac('sha256', 's').update('vid:u1').digest('hex').slice(0, 24));
    expect(keyed('s', 'vid:u1')).not.toBe(keyed('t', 'vid:u1'));
    expect(vidOf('s', 'u1')).toMatch(/^v[0-9a-f]{24}$/);
  });

  it('galaxy tokens verify, and a tampered or re-signed token does not', () => {
    const t = tokenFor('s', 'vA', 'vB', 1000);
    expect(untoken('s', 'vA', t, 1100)).toBe('vB');
    expect(untoken('s', 'vC', t, 1100)).toBeUndefined(); // another viewer
    expect(untoken('other', 'vA', t, 1100)).toBeUndefined(); // another secret
    expect(untoken('s', 'vA', t, 1000 + 901)).toBeUndefined(); // expired
    const [body, sig] = t.split('.');
    expect(untoken('s', 'vA', `${body}.${sig!.slice(0, -1)}${sig!.endsWith('0') ? '1' : '0'}`, 1100)).toBeUndefined();
  });
});
