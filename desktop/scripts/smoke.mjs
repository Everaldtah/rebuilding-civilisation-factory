// Headless smoke test of the packaged desktop app (run from the repo root after `npm run desktop:build`):
//   npm run desktop:smoke                 the unpacked build in desktop/out/RebuildingCivilisation-win32-x64
//   npm run desktop:smoke:install         ...then a silent install of the NSIS setup into a scratch folder, the same
//                                         smoke run against the installed copy, and a silent uninstall
// Options: --installer-only (skip the unpacked-build run), --scratch <dir> (default: <os temp>/rc-desktop-smoke), --out <file> (default: desktop/out/smoke-result.json),
//          --exe <path> (another build), --no-lg (don't wrap the app in LoadGuard), --timeout <seconds> (per app run).
//
// Nothing appears on screen: the app runs with RC_DESKTOP_SMOKE=1, which keeps its window hidden (show: false, off the
// taskbar, fullscreen ignored), uses a scratch profile instead of the player's, drives the game through its own debug
// API (no synthetic input), writes a result JSON and exits. The installer runs with /S (no UI) and
// --no-desktop-shortcut, and the test is skipped if the game is already installed or a shortcut with its name exists,
// so it can never replace or remove anything of the player's. Only processes started here are ever stopped.
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DESKTOP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.resolve(DESKTOP, '..');
const NAME = 'RebuildingCivilisation';
const PRODUCT = 'Rebuilding Civilisation';
const argv = process.argv.slice(2);
const opt = (k, d) => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d;
};
const flag = (k) => argv.includes(`--${k}`);

const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const scratch = path.resolve(opt('scratch', path.join(os.tmpdir(), 'rc-desktop-smoke')));
const outFile = path.resolve(opt('out', path.join(DESKTOP, 'out', 'smoke-result.json')));
const exe = path.resolve(opt('exe', path.join(DESKTOP, 'out', `${NAME}-win32-x64`, `${NAME}.exe`)));
const setup = path.join(DESKTOP, 'out', 'release', `${NAME}-Setup-${version}.exe`);
const timeoutMs = Number(opt('timeout', '240')) * 1000;
const LG = path.join(os.homedir(), '.loadguard', 'lg.exe');
const useLg = !flag('no-lg') && fs.existsSync(LG);
/** how long LoadGuard may hold a run back (GPU slot busy, machine RED) before the app starts; lg exits 75 after it */
const LG_WAIT_S = 1800;

// launch arguments as the Zenith.net launcher passes them; the app must hand back exactly this
const PARTY = '3f2a9c1e-8b7d-4e6f-9a0b-1c2d3e4f5a6b';
const ZENITH_ARGS = ['--zenith-user=Smoke_Tester#4321', `--zenith-party=${PARTY}:7`, '--zenith-role=host', '--zenith-launcher=1'];
const ZENITH_EXPECT = { launcher: true, user: { tag: 'Smoke_Tester#4321', name: 'Smoke_Tester', discriminator: '4321' }, party: { id: PARTY, seq: 7 }, role: 'host' };

const say = (m) => console.log(`[smoke] ${m}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function ps(script) {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error(`powershell failed: ${r.stderr || r.stdout}`);
  return r.stdout.trim();
}

/** stops a process tree this script started (by its own PID only) */
function stopOwn(pid) {
  spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
}

async function runApp(label, appExe) {
  const dir = path.join(scratch, label);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const result = path.join(dir, 'result.json');
  const env = { ...process.env, RC_DESKTOP_SMOKE: '1', RC_DESKTOP_SMOKE_OUT: result, RC_DESKTOP_SMOKE_DIR: path.join(dir, 'userdata') };
  delete env.ELECTRON_RUN_AS_NODE;
  const [cmd, args] = useLg
    ? [LG, ['run', '--slot', 'gpu', '--mem', '10G', '--wait', String(LG_WAIT_S), '--', appExe, ...ZENITH_ARGS]]
    : [appExe, ZENITH_ARGS];
  say(`${label}: ${useLg ? 'lg run --slot gpu --mem 10G -- ' : ''}${path.basename(appExe)} (hidden)`);
  const logFd = fs.openSync(path.join(dir, 'stdout.log'), 'w');
  const t0 = Date.now();
  const child = spawn(cmd, args, { env, windowsHide: true, stdio: ['ignore', logFd, logFd] });
  const limit = timeoutMs + (useLg ? LG_WAIT_S * 1000 : 0);
  const exit = await new Promise((resolve) => {
    const timer = setTimeout(() => {
      say(`${label}: timed out after ${limit / 1000} s, stopping our own process ${child.pid}`);
      stopOwn(child.pid);
      resolve({ code: null, timedOut: true });
    }, limit);
    child.once('exit', (code) => {
      clearTimeout(timer);
      resolve({ code, timedOut: false });
    });
    child.once('error', (e) => {
      clearTimeout(timer);
      resolve({ code: null, timedOut: false, error: e.message });
    });
  });
  fs.closeSync(logFd);
  let r = null;
  try {
    r = JSON.parse(fs.readFileSync(result, 'utf8'));
  } catch {
    // no result: failed before writing it
  }
  if (!r && useLg && exit.code === 75) say(`${label}: not run - LoadGuard kept it back (GPU slot busy or machine RED for ${LG_WAIT_S} s); try again later`);
  const zenithOk = !!r && JSON.stringify(r.zenith) === JSON.stringify(ZENITH_EXPECT);
  const ok = !!r && r.ok === true && zenithOk && exit.code === 0;
  say(`${label}: ${ok ? 'PASS' : 'FAIL'} in ${((Date.now() - t0) / 1000).toFixed(1)} s` + (r ? '' : ' (no result file)') + (r?.error ? ` - ${r.error}` : '') + (r && !zenithOk ? ' - zenith args mismatch' : ''));
  if (r) for (const s of r.steps) say(`  ${s.ok ? 'ok  ' : 'FAIL'} ${s.name.padEnd(20)} ${String(s.ms).padStart(6)} ms  ${s.ok ? JSON.stringify(s.detail ?? '').slice(0, 150) : s.error}`);
  return { label, ok, exe: appExe, exit, zenithOk, wallSeconds: (Date.now() - t0) / 1000, result: r, log: path.join(dir, 'stdout.log') };
}

/** per-user uninstall entries of the game; electron-builder keeps the install folder in HKCU\Software\<guid> */
function uninstallEntries() {
  const out = ps(`$k = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall'; ` +
    `@(Get-ChildItem $k -ErrorAction SilentlyContinue | Get-ItemProperty | Where-Object { $_.DisplayName -eq '${PRODUCT}' -or $_.DisplayName -like '${PRODUCT} *' } | ` +
    `Select-Object PSChildName, DisplayName, DisplayVersion, QuietUninstallString, ` +
    `@{n='InstallLocation';e={(Get-ItemProperty ('HKCU:\\Software\\' + $_.PSChildName) -ErrorAction SilentlyContinue).InstallLocation}}) | ConvertTo-Json -Compress`);
  if (!out) return [];
  const v = JSON.parse(out);
  return Array.isArray(v) ? v : [v];
}

function shortcutPaths() {
  const [desktopDir, programsDir] = ps("[Environment]::GetFolderPath('Desktop'); [Environment]::GetFolderPath('Programs')").split(/\r?\n/);
  return { desktop: path.join(desktopDir, `${PRODUCT}.lnk`), startMenu: path.join(programsDir, `${PRODUCT}.lnk`) };
}

function shortcutTarget(lnk) {
  return ps(`(New-Object -ComObject WScript.Shell).CreateShortcut('${lnk.replace(/'/g, "''")}').TargetPath`);
}

/** NSIS wants its arguments verbatim (/D= unquoted and last); same as the Zenith.net launcher's runNsis */
function runNsis(file, args) {
  return new Promise((resolve) => {
    const p = spawn(file, args, { windowsVerbatimArguments: true, argv0: `"${file}"`, stdio: 'ignore', windowsHide: true });
    const timer = setTimeout(() => {
      stopOwn(p.pid);
      resolve(-1);
    }, 300_000);
    p.once('exit', (code) => {
      clearTimeout(timer);
      resolve(code);
    });
    p.once('error', () => {
      clearTimeout(timer);
      resolve(-2);
    });
  });
}

async function installerTest() {
  const r = { ok: false, setup, steps: [] };
  const step = (name, ok, detail) => {
    r.steps.push({ name, ok, detail });
    say(`  ${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(20)} ${JSON.stringify(detail ?? '').slice(0, 160)}`);
    return ok;
  };
  if (!fs.existsSync(setup)) {
    step('setup-exists', false, setup);
    return r;
  }
  // never touch an install or a shortcut of the player's
  const before = uninstallEntries();
  const links = shortcutPaths();
  if (before.length || fs.existsSync(links.desktop) || fs.existsSync(links.startMenu)) {
    r.skipped = 'the game (or a shortcut named like it) is already on this PC; the test would replace or remove it';
    say(`installer test skipped: ${r.skipped}`);
    return r;
  }
  const dir = path.join(scratch, 'install', NAME);
  fs.rmSync(path.join(scratch, 'install'), { recursive: true, force: true });
  fs.mkdirSync(path.dirname(dir), { recursive: true });

  say(`install: ${path.basename(setup)} /S --no-desktop-shortcut /D=<scratch>`);
  let t = Date.now();
  const code = await runNsis(setup, ['/S', '--no-desktop-shortcut', `/D=${dir}`]);
  const installedExe = path.join(dir, `${NAME}.exe`);
  step('silent-install', code === 0 && fs.existsSync(installedExe), { exitCode: code, seconds: (Date.now() - t) / 1000 });
  // electron-builder names it after the exe ("Uninstall RebuildingCivilisation.exe"); the launcher looks for Uninstall *.exe
  const unName = fs.existsSync(dir) ? fs.readdirSync(dir).find((f) => /^Uninstall .*\.exe$/i.test(f)) : undefined;
  const uninstaller = unName ? path.join(dir, unName) : '';
  step('uninstaller-present', !!unName, unName ?? null);
  const reg = uninstallEntries();
  const entry = reg.find((e) => path.resolve(e.InstallLocation || '.').toLowerCase() === dir.toLowerCase());
  step('registry-entry', !!entry && entry.DisplayVersion === version, entry ? { key: entry.PSChildName, version: entry.DisplayVersion } : reg);
  const smTarget = fs.existsSync(links.startMenu) ? shortcutTarget(links.startMenu) : '';
  step('start-menu-shortcut', !!smTarget && path.resolve(smTarget).toLowerCase() === installedExe.toLowerCase() && fs.existsSync(smTarget), { target: smTarget ? path.basename(smTarget) : null });
  step('no-desktop-shortcut', !fs.existsSync(links.desktop), null);

  // the installed files must be the build the packaged smoke ran: same exe (fuses) and same app.asar
  const sha = (f) => (fs.existsSync(f) ? crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') : null);
  const built = path.dirname(exe);
  const same = ['RebuildingCivilisation.exe', 'resources/app.asar'].map((f) => ({ file: f, installed: sha(path.join(dir, f)), built: sha(path.join(built, f)) }));
  step('same-as-tested-build', same.every((x) => x.installed && x.installed === x.built), same.map((x) => `${x.file} ${x.installed?.slice(0, 12)}`));

  r.installedRun = fs.existsSync(installedExe) ? await runApp('installed', installedExe) : null;
  step('installed-app-smoke', !!r.installedRun?.ok, r.installedRun ? { seconds: r.installedRun.wallSeconds } : null);

  say(`uninstall: "${unName}" /S _?=<scratch>`);
  t = Date.now();
  // _?= runs the uninstaller in place and waits for it (as the Zenith.net launcher does)
  const ucode = uninstaller ? await runNsis(uninstaller, ['/S', `_?=${dir}`]) : -3;
  await sleep(500);
  step('silent-uninstall', ucode === 0 && !fs.existsSync(installedExe), { exitCode: ucode, seconds: (Date.now() - t) / 1000 });
  const keyGone = !entry || ps(`Test-Path 'HKCU:\\Software\\${entry.PSChildName}'`) === 'False';
  step('registry-entry-removed', uninstallEntries().length === 0 && keyGone, null);
  step('start-menu-shortcut-removed', !fs.existsSync(links.startMenu), null);
  // with _?= the uninstaller can't delete itself: the launcher removes the folder afterwards, so do we. If the
  // uninstall failed, the folder is kept so it can still be uninstalled by hand (deleting it would orphan the entry).
  const left = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  step('leftovers', left.every((f) => /^Uninstall .*\.exe$/i.test(f)), left);
  if (ucode === 0) fs.rmSync(path.join(scratch, 'install'), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  else say(`uninstall failed: the scratch install is left at ${dir} (Apps > Installed apps > ${PRODUCT} removes it)`);
  r.ok = r.steps.every((s) => s.ok);
  return r;
}

// ------------------------------------------------------------------------------------------------ main
if (!fs.existsSync(exe)) {
  console.error(`[smoke] no build at ${exe}: run \`npm run desktop:build\` first`);
  process.exit(2);
}
fs.mkdirSync(scratch, { recursive: true });
const playerProfile = path.join(process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming'), NAME);
const playerProfileBefore = fs.existsSync(playerProfile);
const report = { version, startedAt: new Date().toISOString(), loadGuard: useLg, packaged: null, installer: null, ok: false };

if (!flag('installer-only')) report.packaged = await runApp('packaged', exe);
if (flag('installer') || flag('installer-only')) {
  say('installer test');
  report.installer = await installerTest();
}
// the smoke runs use scratch profiles: the player's profile folder must not have been created by them
report.playerProfileUntouched = playerProfileBefore || !fs.existsSync(playerProfile);
report.ok = (!report.packaged || report.packaged.ok) && report.playerProfileUntouched && (!report.installer || report.installer.ok || !!report.installer.skipped);
report.finishedAt = new Date().toISOString();
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(report, null, 2));
say(`${report.ok ? 'PASS' : 'FAIL'} -> ${outFile}`);
process.exit(report.ok ? 0 : 1);
