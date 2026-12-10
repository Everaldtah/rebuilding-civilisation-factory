// Build the Windows desktop app (run from the repo root: `npm run desktop:build`):
//   1. vite build of the game                       -> dist/
//   2. esbuild main + preload (TypeScript)          -> desktop/dist/
//   3. stage the app (package.json with the game's version, main, preload, icon, game/)   -> desktop/out/stage/
//   4. @electron/packager (exe name, icon, version info, asar + integrity)                -> desktop/out/RebuildingCivilisation-win32-x64/
//   5. Electron fuses (no ELECTRON_RUN_AS_NODE, no NODE_OPTIONS / --inspect, asar-only + integrity check)
//   6. electron-builder (prepackaged): NSIS installer + portable zip                       -> desktop/out/release/
// Nothing is uploaded or published (publish: never). Options: --skip-web (reuse dist/), --no-installer (stop after 5).
// Same pipeline as the owner's other Electron games (packager + prepackaged electron-builder, signAndEditExecutable off).
import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DESKTOP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.resolve(DESKTOP, '..');
const OUT = path.join(DESKTOP, 'out');
const STAGE = path.join(OUT, 'stage');
const RELEASE = path.join(OUT, 'release');
const ICON = path.join(DESKTOP, 'build', 'icon.ico');

const NAME = 'RebuildingCivilisation'; // exe + install folder name (no spaces)
const PRODUCT = 'Rebuilding Civilisation';
const APP_ID = 'com.everaldtah.rebuildingcivilisation';
const AUTHOR = 'EveraldTah';

const args = new Set(process.argv.slice(2));
const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const version = rootPkg.version;
if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version)) throw new Error(`package.json version "${version}" is not x.y.z`);
const electronVersion = JSON.parse(fs.readFileSync(path.join(DESKTOP, 'node_modules', 'electron', 'package.json'), 'utf8')).version;
const t0 = Date.now();
const say = (m) => console.log(`[desktop] ${m}`);

if (!fs.existsSync(path.join(DESKTOP, 'node_modules', '@electron', 'packager'))) {
  throw new Error('desktop dependencies missing: run `npm run desktop:deps` first');
}
if (!fs.existsSync(ICON)) throw new Error('desktop/build/icon.ico missing: run `npm run desktop:icon`');

// 1. web build
if (!args.has('--skip-web')) {
  say('vite build');
  execSync('npm run build', { cwd: ROOT, stdio: 'inherit' });
}
const WEB = path.join(ROOT, 'dist');
if (!fs.existsSync(path.join(WEB, 'index.html'))) throw new Error('dist/index.html missing: the vite build did not run');

// 2. main + preload
say('esbuild main + preload');
const { build: esbuild } = await import('esbuild');
const common = { bundle: true, platform: 'node', format: 'cjs', target: 'node22', external: ['electron'], logLevel: 'warning', legalComments: 'none' };
fs.rmSync(path.join(DESKTOP, 'dist'), { recursive: true, force: true });
await esbuild({ ...common, entryPoints: [path.join(DESKTOP, 'src', 'main.ts')], outfile: path.join(DESKTOP, 'dist', 'main.cjs') });
await esbuild({ ...common, entryPoints: [path.join(DESKTOP, 'src', 'preload.ts')], outfile: path.join(DESKTOP, 'dist', 'preload.cjs') });

// 3. stage: exactly what ships inside app.asar
say(`stage ${PRODUCT} ${version}`);
fs.rmSync(STAGE, { recursive: true, force: true });
fs.mkdirSync(STAGE, { recursive: true });
fs.writeFileSync(path.join(STAGE, 'package.json'), JSON.stringify({
  name: 'rebuilding-civilisation', productName: PRODUCT, version, description: 'Rebuilding Civilisation: Factory Edition',
  main: 'main.cjs', author: AUTHOR, license: 'UNLICENSED', private: true,
}, null, 2));
for (const f of ['main.cjs', 'preload.cjs']) fs.copyFileSync(path.join(DESKTOP, 'dist', f), path.join(STAGE, f));
fs.copyFileSync(ICON, path.join(STAGE, 'icon.ico'));
fs.cpSync(WEB, path.join(STAGE, 'game'), { recursive: true });

// 4. package
say(`package (electron ${electronVersion})`);
const { packager } = await import('@electron/packager');
const [appDir] = await packager({
  dir: STAGE, out: OUT, overwrite: true, platform: 'win32', arch: 'x64', electronVersion,
  name: NAME, executableName: NAME, icon: ICON, asar: true, prune: false, derefSymlinks: true,
  appVersion: version, buildVersion: version, appCopyright: `Copyright (c) ${new Date().getFullYear()} ${AUTHOR}`,
  win32metadata: { CompanyName: AUTHOR, FileDescription: PRODUCT, ProductName: PRODUCT, InternalName: NAME, OriginalFilename: `${NAME}.exe` },
});
const exe = path.join(appDir, `${NAME}.exe`);
if (!fs.existsSync(exe)) throw new Error(`packager did not produce ${exe}`);

// 5. fuses
say('fuses');
const { flipFuses, FuseVersion, FuseV1Options } = await import('@electron/fuses');
await flipFuses(exe, {
  version: FuseVersion.V1,
  [FuseV1Options.RunAsNode]: false,
  [FuseV1Options.EnableCookieEncryption]: true,
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
  [FuseV1Options.EnableNodeCliInspectArguments]: false,
  [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
  [FuseV1Options.OnlyLoadAppFromAsar]: true,
  [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
});
say(`packaged: ${appDir}`);

// 6. installer + portable zip
const artefacts = [];
if (!args.has('--no-installer')) {
  say('electron-builder: nsis + zip');
  fs.rmSync(RELEASE, { recursive: true, force: true });
  const { build: ebuild, Platform, Arch } = await import('electron-builder');
  const files = await ebuild({
    projectDir: STAGE,
    prepackaged: appDir,
    publish: 'never',
    targets: Platform.WINDOWS.createTarget(['nsis', 'zip'], Arch.x64),
    config: {
      appId: APP_ID, productName: PRODUCT, copyright: `Copyright (c) ${new Date().getFullYear()} ${AUTHOR}`,
      electronVersion, npmRebuild: false, publish: null,
      directories: { output: RELEASE },
      // executableName: shortcuts must point at RebuildingCivilisation.exe (otherwise NSIS assumes '<productName>.exe',
      // which doesn't exist). signAndEditExecutable off: packager already set icon + version info, and there is no
      // code-signing certificate.
      // win.artifactName names the portable zip; nsis.artifactName the installer
      win: { icon: ICON, signAndEditExecutable: false, executableName: NAME, artifactName: `${NAME}-\${version}-win-x64.\${ext}` },
      nsis: {
        // assisted, per-user (no UAC). Zenith.net runs it as `Setup.exe /S /D=<folder>`; silent installs never start
        // the game unless --force-run is passed.
        oneClick: false, perMachine: false, allowElevation: false, allowToChangeInstallationDirectory: true,
        createDesktopShortcut: true, createStartMenuShortcut: true, shortcutName: PRODUCT,
        uninstallDisplayName: PRODUCT, artifactName: `${NAME}-Setup-\${version}.\${ext}`,
        installerIcon: ICON, uninstallerIcon: ICON, runAfterFinish: true, deleteAppDataOnUninstall: false,
        differentialPackage: false,
      },
    },
  });
  for (const f of files.filter((f) => /\.(exe|zip)$/i.test(f))) {
    const buf = fs.readFileSync(f);
    artefacts.push({ file: path.basename(f), path: path.relative(ROOT, f).split(path.sep).join('/'), bytes: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex') });
  }
}

const info = {
  product: PRODUCT, version, electron: electronVersion, appId: APP_ID, exe: `${NAME}.exe`, unpacked: path.relative(ROOT, appDir).split(path.sep).join('/'),
  builtAt: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000), artefacts,
};
fs.mkdirSync(RELEASE, { recursive: true });
fs.writeFileSync(path.join(RELEASE, 'build-info.json'), JSON.stringify(info, null, 2));
for (const a of artefacts) say(`${a.file}  ${(a.bytes / 1048576).toFixed(1)} MiB  sha256 ${a.sha256}`);
say(`done in ${info.seconds} s -> ${RELEASE}`);
