import { contextBridge, ipcRenderer } from 'electron';
contextBridge.exposeInMainWorld('studio', {
  call: (name: string, args: unknown[]) => ipcRenderer.invoke('call', String(name), args),
  on: (cb: (k: string, d: unknown) => void) => { ipcRenderer.on('event', (_e, k, d) => cb(k, d)); },
});
