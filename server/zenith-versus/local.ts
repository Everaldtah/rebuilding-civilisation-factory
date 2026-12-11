// The local Versus node's server (tools/versus-local.mjs loads this through Vite): the HTTP handler over the in-memory
// Io, optionally saved to a JSON file, with dev tokens and the Alliance Wars hooks. 127.0.0.1 only. A dev aid and the
// e2e harness's server: production is Zenith.net (docs/ZENITH_VERSUS.md).
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { buildDb } from '../../src/sim/db';
import { defaultData } from '../../src/sim/world';
import { createVersusHandler, devAuth } from './http';
import { upkeep } from './versus';
import { allianceHooks } from './hooks';
import { memIo, newMemData, type MemData, type MemIo } from './memio';

export interface LocalOpts {
  port?: number;
  /** JSON file the state is kept in (written at most every 500 ms); none = in memory */
  file?: string;
  secret?: string;
  /** a fixed clock (unix s) for tests; default the wall clock */
  clock?: () => number;
  log?: (line: string) => void;
}

export interface LocalNode {
  server: Server;
  io: MemIo;
  port: number;
  url: string;
  close(): Promise<void>;
}

export async function startLocal(o: LocalOpts = {}): Promise<LocalNode> {
  let data: MemData = newMemData();
  if (o.file && existsSync(o.file)) {
    try {
      data = { ...newMemData(), ...(JSON.parse(readFileSync(o.file, 'utf8')) as MemData) };
    } catch {
      o.log?.(`versus-local: ${o.file} unreadable, starting empty`);
    }
  }
  const io = memIo(Math.floor(Date.now() / 1000), data);
  const clock = o.clock ?? (() => Math.floor(Date.now() / 1000));
  io.now = () => clock();
  io.clock.t = clock();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const save = () => {
    if (!o.file || timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      const tmp = `${o.file}.tmp`;
      writeFileSync(tmp, JSON.stringify(io.data));
      renameSync(tmp, o.file!);
    }, 500);
  };
  io.onWrite = save;
  const db = buildDb(defaultData);
  const secret = o.secret ?? 'versus-local-dev-secret';
  const handler = createVersusHandler({ io, db, secret, auth: devAuth(secret), dev: true, alliance: allianceHooks });
  const server = createServer((req, res) => {
    // the memio clock follows the wall clock (map expiry, locks)
    io.clock.t = clock();
    void handler(req, res).then((mine) => {
      if (!mine) {
        res.writeHead(404, { 'content-type': 'text/plain' });
        res.end('versus-local: POST /v1/versus/<route>');
      }
    }).catch((e: unknown) => {
      o.log?.(`versus-local: ${String(e)}`);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
  // upkeep once a minute (abandoned raids, Alliance Wars rounds)
  const tick = setInterval(() => {
    io.clock.t = clock();
    void upkeep({ io, db, secret, alliance: allianceHooks, owner: 'local' }).then((r) => {
      if (r.closed.length > 0) o.log?.(`versus-local: closed ${r.closed.join(', ')}`);
    }).catch(() => undefined);
  }, 60_000);
  tick.unref?.();
  const port = await new Promise<number>((resolve, reject) => {
    server.once('error', reject);
    server.listen(o.port ?? 8790, '127.0.0.1', () => resolve((server.address() as AddressInfo).port));
  });
  const url = `http://127.0.0.1:${port}`;
  return {
    server, io, port, url,
    close: () => new Promise<void>((r) => {
      clearInterval(tick);
      if (timer) {
        clearTimeout(timer);
        timer = undefined;
        if (o.file) writeFileSync(o.file, JSON.stringify(io.data));
      }
      server.close(() => r());
      server.closeAllConnections?.();
    }),
  };
}
