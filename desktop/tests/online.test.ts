// The desktop app's online allowlist (empty today: the app stays offline) and the Zenith.net account token the store
// and Versus use (docs/STORE.md "Desktop"): parsed from the environment or the command line, validated, never logged.
//   npm run desktop:test
import { describe, expect, it } from 'vitest';
import { allowRequest, connectSrc, ONLINE_ORIGINS, validOrigin } from '../src/online';
import { hasZenith, parseZenith, redactZenith } from '../src/zenith';

const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NSIsImF1ZCI6Inplbml0aCJ9.c2lnbmF0dXJlLXZhbHVl';

describe('the online allowlist', () => {
  it('is empty: the CSP stays connect-src self and every request is blocked', () => {
    expect(ONLINE_ORIGINS).toEqual([]);
    expect(connectSrc()).toBe("connect-src 'self'");
    expect(allowRequest('https://api.example.com/v1/store/catalogue')).toBe(false);
    expect(allowRequest('http://127.0.0.1:8790/v1/versus/health')).toBe(false);
  });

  it('admits exactly the listed https origins', () => {
    const list = ['https://api.example.com', 'http://insecure.example.com', 'https://*.example.com', 'https://x.example.com/path'];
    expect(list.map(validOrigin)).toEqual([true, false, false, false]);
    expect(connectSrc(list)).toBe("connect-src 'self' https://api.example.com");
    expect(allowRequest('https://api.example.com/v1/store/entitlements', list)).toBe(true);
    expect(allowRequest('https://api.example.com:8443/x', list)).toBe(false);
    expect(allowRequest('https://evil.api.example.com/x', list)).toBe(false);
    expect(allowRequest('https://user:pw@api.example.com/x', list)).toBe(false);
    expect(allowRequest('http://api.example.com/x', list)).toBe(false);
    expect(allowRequest('not a url', list)).toBe(false);
  });
});

describe('the Zenith.net account token', () => {
  it('comes from ZENITH_TOKEN (preferred) or --zenith-token, and must look like a JWT', () => {
    expect(parseZenith([], { ZENITH_TOKEN: JWT }).token).toBe(JWT);
    expect(parseZenith([`--zenith-token=${JWT}`]).token).toBe(JWT);
    expect(parseZenith([`--zenith-token=${JWT}x.y`], {}).token).toBeUndefined();
    expect(parseZenith(['--zenith-token=<script>'], { ZENITH_TOKEN: 'nope' }).token).toBeUndefined();
    expect(parseZenith([`--zenith-token=${'a'.repeat(3000)}.${'b'.repeat(3000)}.ccccccccc`]).token).toBeUndefined();
    expect(parseZenith([]).token).toBeUndefined();
    expect(hasZenith(parseZenith([], { ZENITH_TOKEN: JWT }))).toBe(true);
  });

  it('is never in a log line', () => {
    const z = parseZenith(['--zenith-user=Ada_99#1234'], { ZENITH_TOKEN: JWT });
    expect(JSON.stringify(redactZenith(z))).not.toContain(JWT);
    expect(redactZenith(z).token).toBe('(set)');
    expect(redactZenith(parseZenith([])).token).toBeUndefined();
  });
});
