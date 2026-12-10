// Preload (sandboxed, context-isolated): exposes window.rcDesktop, the typed bridge in src/platform/types.ts. Nothing
// else from Electron or Node reaches the page. Storage calls are synchronous so a save is on disk before unload ends.
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { DesktopApi, DesktopSaveFile, StorageResult, ZenithLaunch } from '../../src/platform/types';

interface Init {
  version: string;
  versions: { electron: string; chrome: string };
  zenith: ZenithLaunch;
}

function listen<T>(channel: string, cb: (v: T) => void): () => void {
  const h = (_e: IpcRendererEvent, v: T) => cb(v);
  ipcRenderer.on(channel, h);
  return () => {
    ipcRenderer.removeListener(channel, h);
  };
}

const init = ipcRenderer.sendSync('rc:init') as Init | null;
if (init) {
  const api: DesktopApi = {
    platform: 'electron',
    version: init.version,
    versions: init.versions,
    zenith: init.zenith,
    storage: {
      snapshot: () => ipcRenderer.sendSync('rc:storage:snapshot') as { entries: Record<string, string>; imported: boolean },
      set: (key, value) => ipcRenderer.sendSync('rc:storage:set', String(key), String(value)) as StorageResult,
      remove: (key) => ipcRenderer.sendSync('rc:storage:remove', String(key)) as StorageResult,
      markImported: (keys) => {
        ipcRenderer.sendSync('rc:storage:markImported', Array.isArray(keys) ? keys.map(String) : []);
      },
    },
    saves: {
      list: () => ipcRenderer.invoke('rc:saves:list') as Promise<DesktopSaveFile[]>,
      openFolder: () => ipcRenderer.invoke('rc:saves:openFolder') as Promise<void>,
    },
    display: {
      isFullscreen: () => ipcRenderer.invoke('rc:display:get') as Promise<boolean>,
      setFullscreen: (on) => ipcRenderer.invoke('rc:display:set', on === true) as Promise<boolean>,
      toggleFullscreen: () => ipcRenderer.invoke('rc:display:toggle') as Promise<boolean>,
      onFullscreenChange: (cb) => listen<boolean>('rc:display:changed', (on) => cb(on === true)),
    },
    onZenithLaunch: (cb) => listen<ZenithLaunch>('rc:zenith', cb),
    quit: () => ipcRenderer.send('rc:quit'),
  };
  contextBridge.exposeInMainWorld('rcDesktop', api);
}
