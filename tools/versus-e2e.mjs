#!/usr/bin/env node
// Headless two-client Versus e2e: starts a local Versus node (tools/versus-local.mjs) on 127.0.0.1, runs two game
// clients against it (tests/e2e/versus_e2e.ts: an async raid, then a live raid over the relay), prints the steps,
// writes the report as JSON (--out) and stops the node by its PID. No browser, no window.
//
//   node tools/versus-e2e.mjs [--port 8795] [--out report.json] [--jitter 300]
//   (--jitter: each call waits a random 0..N ms first, so calls overlap and land out of order as over a real network)
//
// Against a DEPLOYED service (a staging preview; never production: its dev routes don't exist there) pass --url. Then
// no local node starts, the players get fresh names for the run, and the harness's fetch adds, for that origin only:
//   x-versus-dev-key   from the env var named by --dev-key-env (default VERSUS_DEV_KEY): the staging-only dev sign-in
//   --header-env h:VAR one more header from an env var, e.g. x-vercel-trusted-oidc-idp-token:VERCEL_OIDC_TOKEN for a
//                      protected Vercel preview (repeatable)
// and, with the env var named by --upkeep-key-env (default VERSUS_UPKEEP_KEY) set, it also checks that upkeep closes
// an abandoned raid (that adds ~10 minutes: the raid lock). Values come from the environment only, never printed:
//   node --env-file=<staging env file> tools/versus-e2e.mjs --url https://<preview> [--out report.json]
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, d) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : d;
};
const opts = (name) => args.flatMap((a, i) => (a === `--${name}` && args[i + 1] !== undefined ? [args[i + 1]] : []));
const port = Number(opt('port', '8795'));
const out = opt('out', undefined);
const remote = opt('url', undefined);

let node;
let url;
const e2eOpts = {};
const jitter = Number(opt('jitter', '0'));
if (jitter > 0) e2eOpts.jitter = jitter;
if (remote) {
  if (!/^https:\/\/[^/]+\/?$/.test(remote)) throw new Error('--url wants an https origin, e.g. https://example.vercel.app');
  url = remote.replace(/\/+$/, '');
  const origin = new URL(url).origin;
  const devKey = process.env[opt('dev-key-env', 'VERSUS_DEV_KEY')];
  if (!devKey) throw new Error(`set ${opt('dev-key-env', 'VERSUS_DEV_KEY')} (the staging dev key) in the environment`);
  const extra = {};
  for (const spec of opts('header-env')) {
    const [h, v] = spec.split(':');
    if (!h || !v || !process.env[v]) throw new Error(`--header-env ${spec}: ${v ?? '?'} is not set`);
    extra[h.toLowerCase()] = process.env[v];
  }
  const raw = globalThis.fetch;
  globalThis.fetch = (input, init = {}) => {
    const u = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url);
    if (u.origin !== origin) return raw(input, init);
    const h = new Headers(init.headers);
    for (const [k, v] of Object.entries(extra)) h.set(k, v);
    if (u.pathname.startsWith('/v1/versus/dev/')) h.set('x-versus-dev-key', devKey);
    return raw(input, { ...init, headers: h });
  };
  const run = randomBytes(3).toString('hex');
  e2eOpts.names = ['Ayla', 'Bren', 'Cato', 'Dana'].map((n) => `${n}${run}`);
  e2eOpts.realtime = true;
  const upkeepKey = process.env[opt('upkeep-key-env', 'VERSUS_UPKEEP_KEY')];
  if (upkeepKey) {
    e2eOpts.upkeep = async () => {
      const r = await fetch(`${url}/v1/versus/upkeep`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-upkeep-key': upkeepKey }, body: '{}' });
      const j = await r.json().catch(() => ({}));
      if (!j.ok) throw new Error(`upkeep answered ${r.status} ${j.error ?? ''}`);
      return j.value;
    };
  }
  console.log(`deployed service ${url} (players ${e2eOpts.names.join(', ')}${upkeepKey ? '; with the abandoned-raid check' : ''})`);
} else {
  node = spawn(process.execPath, [resolve(root, 'tools/versus-local.mjs'), '--port', String(port), '--stdin-stop'], { cwd: root, stdio: ['pipe', 'pipe', 'inherit'] });
  url = await new Promise((res, rej) => {
    let buf = '';
    const t = setTimeout(() => rej(new Error('the local node did not start')), 60_000);
    node.stdout.on('data', (d) => {
      buf += String(d);
      const m = /listening (http:\/\/127\.0\.0\.1:\d+)/.exec(buf);
      if (m) {
        clearTimeout(t);
        res(m[1]);
      }
    });
    node.on('exit', (c) => rej(new Error(`the local node exited (${c})`)));
  });
  console.log(`local node ${url} (pid ${node.pid})`);
}

let report;
try {
  const { createServer } = await import('vite');
  const vite = await createServer({ root, configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  const mod = await vite.ssrLoadModule('/tests/e2e/versus_e2e.ts');
  report = await mod.runE2e(url, (s) => console.log(s), e2eOpts);
  await vite.close();
} finally {
  if (node) {
    node.stdin.end();
    await new Promise((r) => {
      const t = setTimeout(() => {
        try {
          process.kill(node.pid);
        } catch {
          /* gone */
        }
        r();
      }, 3000);
      node.on('exit', () => {
        clearTimeout(t);
        r();
      });
    });
  }
}
if (out) writeFileSync(out, JSON.stringify(report, null, 2));
console.log(report?.ok ? 'E2E PASS' : 'E2E FAIL');
process.exit(report?.ok ? 0 : 1);
