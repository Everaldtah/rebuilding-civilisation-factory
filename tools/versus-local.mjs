#!/usr/bin/env node
// The local Versus node: the Versus service (server/zenith-versus) on 127.0.0.1 with dev tokens, for development,
// the tests' e2e harness and two people on one machine / LAN tunnel. Not Zenith.net: nothing here is production.
//
//   node tools/versus-local.mjs [--port 8790] [--file versus-local.json] [--secret s] [--pid-file f]
//
// Get a token:  POST /v1/versus/dev/token {"user":"Ayla"}  -> { ok, value: { token } }
// The game uses it with ?versus=http://127.0.0.1:8790&vsuser=Ayla (browser build) or --versus-url/--zenith-user
// (desktop). Stop it with Ctrl+C or by its PID (printed, and written to --pid-file).
import { writeFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, d) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : d;
};
const port = Number(opt('port', '8790'));
const file = opt('file', undefined);
const secret = opt('secret', undefined);
const pidFile = opt('pid-file', undefined);

const { createServer } = await import('vite');
const vite = await createServer({
  root,
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
});
const mod = await vite.ssrLoadModule('/server/zenith-versus/local.ts');
const node = await mod.startLocal({ port, file: file ? resolve(file) : undefined, secret, log: (l) => console.error(l) });
console.log(`versus-local listening ${node.url} pid ${process.pid}${file ? ` file ${resolve(file)}` : ' (in memory)'}`);
if (pidFile) writeFileSync(pidFile, String(process.pid));

let closing = false;
const stop = async () => {
  if (closing) return;
  closing = true;
  await node.close();
  await vite.close();
  if (pidFile) rmSync(pidFile, { force: true });
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
// a parent that pipes stdin can stop the node by closing it (the e2e harness)
if (args.includes('--stdin-stop')) {
  process.stdin.on('end', stop);
  process.stdin.resume();
}
