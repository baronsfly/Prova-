const {contextBridge} = require('electron');

contextBridge.exposeInMainWorld('NexADesktop', {
  runtime: 'electron'
});
