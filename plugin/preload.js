const { contextBridge, ipcRenderer } = require('electron/renderer');
contextBridge.exposeInMainWorld('kf', {
    ask: (cmd, extra) => ipcRenderer.invoke('kf:ask', cmd, extra),
    setDock: (on, openView) => ipcRenderer.invoke('kf:setDock', on, openView),
    focus: (on) => ipcRenderer.invoke('kf:focus', on),
    busy: (b) => ipcRenderer.invoke('kf:busy', b),
    hoverFocus: (on) => ipcRenderer.invoke('kf:hoverFocus', on),
    close: () => ipcRenderer.invoke('kf:close'),
    resize: (dir) => ipcRenderer.invoke('kf:resize', dir),
    onDocked: (fn) => ipcRenderer.on('kf:docked', () => fn()),
    bgGet: () => ipcRenderer.invoke('kf:bgGet'),
    bgSet: (on) => ipcRenderer.invoke('kf:bgSet', on),
    onDockState: (fn) => ipcRenderer.on('kf:dockState', (_e, s) => fn(s)),
    onPlace: (fn) => ipcRenderer.on('kf:place', (_e, r) => fn(r)),
    capture: (rects, drag) => ipcRenderer.invoke('kf:capture', rects, drag),
    greyUi: () => ipcRenderer.invoke('kf:greyUi'),
    onGreyUi: (fn) => ipcRenderer.on('kf:greyUi', (_e, v) => fn(v)),
});
