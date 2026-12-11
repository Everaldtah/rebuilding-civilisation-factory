#!/usr/bin/env node
// Headless two-client Versus e2e: starts a local Versus node (tools/versus-local.mjs) on 127.0.0.1, runs two game
// clients against it (tests/e2e/versus_e2e.ts: an async raid, then a live raid over the relay), prints the steps,
// writes the report as JSON (--out) and stops the node by its PID. No browser, no window.
//
//   node tools/versus-e2e.mjs [--port 8795] [--out report.json]
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, d) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : d;
};
const port = Number(opt('port', '8795'));
const out = opt('out', undefined);

const node = spawn(process.execPath, [resolve(root, 'tools/versus-local.mjs'), '--port', String(port), '--stdin-stop'], { cwd: root, stdio: ['pipe', 'pipe', 'inherit'] });
const url = await new Promise((res, rej) => {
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

let report;
try {
  const { createServer } = await import('vite');
  const vite = await createServer({ root, configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  const mod = await vite.ssrLoadModule('/tests/e2e/versus_e2e.ts');
  report = await mod.runE2e(url, (s) => console.log(s));
  await vite.close();
} finally {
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
if (out) writeFileSync(out, JSON.stringify(report, null, 2));
console.log(report?.ok ? 'E2E PASS' : 'E2E FAIL');
process.exit(report?.ok ? 0 : 1);
