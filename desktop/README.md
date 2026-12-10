# Rebuilding Civilisation: Factory Edition - Windows desktop app

The browser game (Vite build in `dist/`) wrapped in Electron 38 for Windows: an NSIS installer for the website download
and the Zenith.net launcher, plus a portable zip. Same pipeline as the owner's other Electron games
(`@electron/packager`, then `electron-builder` on the prepackaged app). No auto-update: the Zenith.net launcher (or a new
installer from the website) updates the game.

```
desktop/
  src/main.ts          main process: app://rc/ protocol + CSP, window, F11 / Alt+Enter, single instance, IPC, saves
  src/preload.ts       window.rcDesktop bridge (typed in ../src/platform/types.ts)
  src/store.ts         file-backed save store (userData)
  src/zenith.ts        Zenith.net launch-argument parser
  src/windowState.ts   remembered window size / maximized / fullscreen
  src/smoke.ts         hidden self-test, active only with RC_DESKTOP_SMOKE=1
  scripts/build.mjs    vite build -> esbuild -> stage -> package -> fuses -> NSIS + zip
  scripts/smoke.mjs    headless smoke test (+ silent install / uninstall test)
  scripts/make-icon.py the app icon (original, Dawnhold palette) -> build/icon.ico, icon.png
  tests/               unit tests (vitest, plain Node; vitest.config.ts)
../src/platform/       the game-side shim (saves to files when running in Electron; no-op in the browser)
```

## Build

```bash
npm run desktop:deps       # once (or after desktop/package-lock.json changes): installs Electron + builders in desktop/
npm run desktop:build      # vite build + package + installer + zip
npm run desktop:typecheck  # main / preload / platform shim
npm run desktop:test       # unit tests: save store, localStorage shim, Zenith argument parser (plain Node)
```

Version = the `version` in the root `package.json` (bump it there before a release build). Output in `desktop/out/`:

| File | What |
|---|---|
| `release/RebuildingCivilisation-Setup-<version>.exe` | NSIS installer: per-user (no admin), choose folder, Desktop + Start menu shortcuts, uninstaller |
| `release/RebuildingCivilisation-<version>-win-x64.zip` | portable: unzip anywhere, run `RebuildingCivilisation.exe` |
| `release/build-info.json` | version, Electron version, size + SHA-256 of each artefact |
| `RebuildingCivilisation-win32-x64/` | the unpacked app (what the smoke test runs) |

`node desktop/scripts/build.mjs --skip-web` reuses an existing `dist/`; `--no-installer` stops after packaging.
The icon is committed; regenerate it with `npm run desktop:icon` (Python 3 + Pillow).

Silent install, as the launcher does it: `RebuildingCivilisation-Setup-<version>.exe /S /D=<folder>` (`/D=` last and
unquoted). A silent install never starts the game unless `--force-run` is added; `--no-desktop-shortcut` skips the
Desktop shortcut. Silent uninstall: `"<folder>\Uninstall RebuildingCivilisation.exe" /S _?=<folder>`. The default
folder of a manual install is `%LOCALAPPDATA%\Programs\Rebuilding Civilisation`.

## Smoke test

```bash
npm run desktop:smoke                                   # the unpacked build
npm run desktop:smoke:install -- --scratch <some temp folder>   # + silent install, installed-copy run, silent uninstall
node desktop/scripts/smoke.mjs --installer-only --scratch <folder>  # only the install / installed run / uninstall part
```

Nothing appears on screen. The app is started with `RC_DESKTOP_SMOKE=1` (honoured only by the smoke path): its window
is created hidden and never shown (it renders offscreen at 30 fps, since Chromium draws no frames for a hidden window),
stays off the taskbar, ignores fullscreen, uses a scratch profile (never the
player's saves or single-instance lock), drives the game through its own debug API (no synthetic input), writes a
result JSON and exits. On this PC each app run goes through LoadGuard
(`~/.loadguard/lg.exe run --slot gpu --mem 10G -- ...`) when `lg.exe` exists (`--no-lg` to skip).

Checks, in order: old localStorage entries seeded on a same-origin page; the game loads; `window.rcReady`; the title
screen is mounted; the preload bridge is there with the right version and parsed Zenith arguments, and no Node globals
leak into the page; the localStorage entries were imported into files once and are served from them; a new game
starts through `rc.newGame()` and its story intro is skipped the way Esc does (`rcUi.story.skip()`); the sim advances (ticks) and frames render; `rc.save()` lands in
`saves/autosave.json`; a storage round trip (write, read, delete) hits the disk; the window was never shown; quitting
through `rcDesktop.quit()` autosaves again in `beforeunload` before the process exits; no CSP violations.

The installer test is skipped (not failed) if the game is already installed for this user or a shortcut named
"Rebuilding Civilisation" exists, so it can never replace or remove the player's copy. Result:
`desktop/out/smoke-result.json`.

## Saves

`%APPDATA%\RebuildingCivilisation\` (kept on uninstall):

| File | localStorage key the game uses |
|---|---|
| `saves/autosave.json` (+ `.bak`, the previous one) | `rc-factory:save:v1` |
| `saves/slot-N.json` (+ `.bak`), `saves/slot-N.meta.json` | `rc-factory:slot:N`, `rc-factory:slotmeta:N` |
| `settings/ui.json` | `rc-factory:ui:v1` |
| `store/k-*.txt` | any other `rc-factory:*` key |
| `window-state.json`, `logs/main.log` | window size/position/fullscreen, main-process log |

The game code is unchanged: `src/platform/desktop.ts` (imported first by `src/main.ts`) routes the `rc-factory:*`
localStorage keys to these files through the preload, synchronously, so a save is on disk before the window closes.
Writes are atomic (temp file, fsync, rename). On the first desktop run any `rc-factory:*` keys already in the app's
localStorage are copied into files once (`store.json` records it). Saves from the web version move over with the
game's own Export / Import buttons in the Load window.

## Zenith.net launch arguments

`--zenith-user=Name#1234 --zenith-party=<party uuid>:<seq> --zenith-role=host|member --zenith-launcher=1` are parsed and
validated in the main process and reach the game as `window.rcDesktop.zenith`
(`{ launcher, user: { tag, name, discriminator }, party: { id, seq }, role }`, null for anything absent or
malformed). A second launch while the game runs (a new party launch) focuses the window and is delivered through
`rcDesktop.onZenithLaunch(cb)`.

## Desktop bridge (`window.rcDesktop`, types in `src/platform/types.ts`)

`version`, `versions`, `zenith`, `storage` (used by the shim), `saves.list()`, `saves.openFolder()`,
`display.isFullscreen() / setFullscreen(on) / toggleFullscreen() / onFullscreenChange(cb)`, `onZenithLaunch(cb)`,
`quit()`. Game code should use `desktop()` / `isDesktop()` from `src/platform/desktop.ts`.

Keys: F11 and Alt+Enter toggle fullscreen (first run starts fullscreen; the last state is remembered).

## Security

- Renderer: `contextIsolation`, `sandbox` (also `app.enableSandbox()`), no `nodeIntegration` (page, workers, frames),
  `webviewTag` off, `webSecurity` on, no insecure content, spellcheck off (no dictionary downloads), DevTools only in
  unpackaged runs or with `--rc-devtools`, no application menu.
- Content: served from the private `app://rc/` origin (standard + secure scheme) out of `app.asar`, path traversal
  refused, CSP on every response: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
  img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; media-src 'self' data: blob:;
  worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; frame-ancestors 'none'`.
- Navigation outside `app://rc/` is blocked, new windows are denied (https links open in the default browser),
  `<webview>` attach is blocked, all http/https/ws requests are cancelled (the game is offline), permissions are
  denied except fullscreen, pointer lock and clipboard write.
- IPC: every handler checks the sender is our window's frame on `app://rc/`; keys and values are validated in the main
  process (key pattern, size cap).
- Fuses: `RunAsNode` off, `NODE_OPTIONS` and `--inspect` ignored, cookie encryption on, app only from `app.asar` with
  embedded integrity validation, no extra `file://` privileges.
- When online play arrives (Versus on Zenith.net / Supabase), widen `connect-src` and the request filter in
  `src/main.ts` to exactly those hosts.

## Publishing later (not done yet)

Nothing here uploads anything. When the owner decides to release, from a checkout of the zenith-net repo
(credentials once: `cd web && npx vercel env pull .env.local`):

```bash
node scripts/publish.mjs --game rebuilding-civilisation --edition main --version <version> \
  --file <path to rc-factory>/desktop/out/release/RebuildingCivilisation-Setup-<version>.exe --notes-file notes.md
```

Before the first publish the catalogue needs the game (copy `supabase/migrations/0002_seed.sql` into a new migration):
a `games` row with slug `rebuilding-civilisation`, a `game_editions` row
`('rebuilding-civilisation', 'main', 'Rebuilding Civilisation', 'RebuildingCivilisation.exe',
array['%LOCALAPPDATA%\Programs\Rebuilding Civilisation', '%LOCALAPPDATA%\Programs\RebuildingCivilisation'], false, 1)`
(set `online` to true once Versus is in), its forum boards, and art in `web/public/games/rebuilding-civilisation/`
(`banner.webp` 1280x560, `card.webp` 640x360, `icon.webp` 128x128; `desktop/build/icon.png` can be the start of the
icon). The website download can link the same GitHub release asset (or the zip).

## Code signing

The installer and exe are not signed (no certificate). Installs through the Zenith.net launcher are unaffected (it
runs the downloaded installer silently). A copy downloaded in a browser gets Microsoft Defender SmartScreen's
"Windows protected your PC" / "Unknown publisher" prompt (More info -> Run anyway) until the file builds reputation,
and some antivirus tools are stricter with unsigned installers. To sign later: an OV/EV code-signing certificate or
Azure Trusted Signing, then in `scripts/build.mjs` set `win.signAndEditExecutable: true` with `win.signtoolOptions`
(certificate) or `win.azureSignOptions`, so both the exe and the installer are signed.
