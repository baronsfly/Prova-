const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('NexADesktop', {
  runtime: 'electron',
  localDataKey: create => ipcRenderer.invoke('nexa:local-data-key', create === true),
  openRosterPortal: (url, month) => ipcRenderer.invoke('roster:open', url, month),
  rosterSettings: () => ipcRenderer.invoke('roster:settings'),
  saveRosterAddress: (company, url, reviewed) => ipcRenderer.invoke('roster:save-address', company, url, reviewed),
  removeRosterAddress: company => ipcRenderer.invoke('roster:remove-address', company)
});

window.addEventListener('DOMContentLoaded', () => {
  ipcRenderer.on('roster:notice', (_event, message) => {
    const status = document.getElementById('rosterPortalStatus');
    if (status) status.textContent = message;
  });
});
