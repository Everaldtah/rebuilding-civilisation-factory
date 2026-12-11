// The online services the desktop app may reach (the Zenith.net API: Versus, the store). Their https origins widen the
// page's CSP connect-src and pass the main process's request filter; every other request stays blocked. EMPTY today:
// the app is offline until the lead deploys the services and adds the API origin here (docs/STORE.md "Desktop",
// docs/ZENITH_VERSUS.md "Deploy"). Checkout pages are NOT listed: they open in the system browser
// (setWindowOpenHandler -> shell.openExternal), never inside the app.
export const ONLINE_ORIGINS: readonly string[] = [];

/** An origin the allowlist accepts: https, a host name, an optional port, nothing else (no path, no wildcard). */
export function validOrigin(o: string): boolean {
  return /^https:\/\/[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:\d{1,5})?$/.test(o);
}

/** The CSP's connect-src directive. */
export function connectSrc(origins: readonly string[] = ONLINE_ORIGINS): string {
  const ok = origins.filter(validOrigin);
  return ["connect-src 'self'", ...ok].join(' ');
}

/** True when the main process may let this http(s)/ws request through (exact origin match, https only). */
export function allowRequest(url: string, origins: readonly string[] = ONLINE_ORIGINS): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || u.username || u.password) return false;
  return origins.some((o) => validOrigin(o) && o === u.origin);
}
