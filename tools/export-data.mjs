// npm run export-data: regenerates data/*.json from the source game's Luau Defs with lune (read-only on the source).
// Source repo (the Roblox edition): $RC_SOURCE, else the path in the git-ignored file .rc-source at the project root. lune: <source>/tools/lune.exe (or `lune` on PATH).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const rcSourceFile = join(root, '.rc-source');
const sourcePath = process.env.RC_SOURCE ?? (existsSync(rcSourceFile) ? readFileSync(rcSourceFile, 'utf8').trim() : '');
if (!sourcePath) {
  console.error('set RC_SOURCE or write the Roblox edition repo path into .rc-source');
  process.exit(1);
}
const source = resolve(sourcePath);
const shared = join(source, 'src', 'ReplicatedStorage', 'Shared');
if (!existsSync(join(shared, 'Defs', 'Items.luau'))) {
  console.error(`source repo not found at ${source} (set RC_SOURCE)`);
  process.exit(1);
}
const luneLocal = join(source, 'tools', process.platform === 'win32' ? 'lune.exe' : 'lune');
const lune = existsSync(luneLocal) ? luneLocal : 'lune';

// lune resolves require() relative to the requiring script (tools/export_data.luau)
const req = relative(join(root, 'tools'), shared).split('\\').join('/') + '/';
const git = spawnSync('git', ['-C', source, 'rev-parse', 'HEAD'], { encoding: 'utf8' });
let commit = git.status === 0 ? git.stdout.trim() : 'unknown';
// the exporter reads the working tree: say so when the files it reads have uncommitted edits
const dirty = spawnSync('git', ['-C', source, 'status', '--porcelain', '--', 'src/ReplicatedStorage/Shared', 'src/ServerScriptService'], {
  encoding: 'utf8',
});
const dirtyFiles = dirty.status === 0 ? dirty.stdout.split('\n').map((l) => l.slice(3).trim()).filter(Boolean) : [];
if (dirtyFiles.length > 0) {
  commit += '+dirty';
  console.warn(`note: ${dirtyFiles.length} source file(s) have uncommitted changes; exporting the working tree:\n  ${dirtyFiles.join('\n  ')}`);
}

const out = join(root, 'data');
const r = spawnSync(lune, ['run', 'tools/export_data.luau', req, source, out, commit], {
  cwd: root,
  stdio: 'inherit',
  windowsHide: true,
});
if (!process.env.RC_EXPORT_DEBUG) rmSync(join(out, '_empty_paths.txt'), { force: true });
process.exit(r.status ?? 1);
