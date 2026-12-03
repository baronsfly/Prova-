const {app, BrowserWindow, dialog, shell} = require('electron');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const {ipcMain, safeStorage} = require('electron');
let localOrigin;
ipcMain.handle('nexa:local-data-key', (event, create) => {
  if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame ||
      new URL(event.senderFrame.url).origin !== localOrigin) throw Error('Unknown local window.');
  if (!safeStorage.isEncryptionAvailable() || (process.platform === 'linux' &&
      safeStorage.getSelectedStorageBackend() === 'basic_text')) throw Error('Secure key storage unavailable.');
  const target = path.join(app.getPath('userData'), 'local-data-key-v1');
  if (!fs.existsSync(target) && create === true) {
    const secret = require('node:crypto').randomBytes(32).toString('base64');
    fs.writeFileSync(target + '.pending', safeStorage.encryptString(secret), {mode:0o600});
    fs.renameSync(target + '.pending', target);
  }
  return safeStorage.decryptString(fs.readFileSync(target));
});

const webRoot = path.resolve(__dirname, '../Web');
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.ttf': 'font/ttf',
  '.pfb': 'application/octet-stream',
  '.bcmap': 'application/octet-stream',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json'
};

app.setName('NexA');
const single = app.requestSingleInstanceLock();
if (!single) app.quit();

let win = null;

function fileInWeb(urlPath) {
  const decoded = decodeURIComponent(urlPath.split('?')[0]);
  const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const file = path.resolve(webRoot, relative);
  if (file !== webRoot && !file.startsWith(webRoot + path.sep)) return null;
  return file;
}

function storagePort(profile) {
  const marker = path.join(profile, 'storage-port');
  if (fs.existsSync(marker)) {
    const port = Number(fs.readFileSync(marker, 'utf8'));
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid local storage port.');
    return port;
  }
  const folder = path.join(profile, 'IndexedDB');
  const ports = fs.existsSync(folder) ? fs.readdirSync(folder)
    .map(name => /^http_127\.0\.0\.1_(\d+)\.indexeddb\.leveldb$/.exec(name))
    .filter(Boolean).map(match => Number(match[1])) : [];
  if (ports.length > 1) {
    const cancelId = ports.length;
    const choice = dialog.showMessageBoxSync({
      type: 'question', title: 'NexA local storage',
      message: 'Choose the previous local archive to reopen.',
      detail: 'Each port identifies a separate archive from an earlier launch. All archives are retained.',
      buttons: [...ports.map(port => 'Port ' + port), 'Cancel'], cancelId, defaultId: cancelId
    });
    if (choice === cancelId) throw Error('Archive selection cancelled.');
    return ports[choice];
  }
  return ports[0] || 0;
}

function startServer(port) {
  const server = http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end();
      return;
    }
    const file = fileInWeb(req.url || '/');
    if (!file) {
      res.writeHead(403).end();
      return;
    }
    fs.stat(file, (error, stat) => {
      if (error || !stat.isFile()) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, {'Content-Type': types[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache'});
      if (req.method === 'HEAD') res.end();
      else fs.createReadStream(file).pipe(res);
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

function attachGuards(window, origin) {
  window.webContents.setWindowOpenHandler(({url}) => {
    if (url.startsWith('https://') || url.startsWith('http://')) shell.openExternal(url);
    return {action: 'deny'};
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(origin)) event.preventDefault();
  });
}

async function createWindow(origin) {
  win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 960,
    minHeight: 640,
    title: 'NexA',
    backgroundColor: '#ffffff',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false
    }
  });
  attachGuards(win, origin);
  await win.loadURL(origin + '/');
  if (process.env.NEXA_DESKTOP_CHECK === '1') {
    const ready = await win.webContents.executeJavaScript(`({
      title: document.title,
      desktop: window.NexADesktop?.runtime || '',
      node: typeof require === 'function' || typeof process !== 'undefined'
    })`);
    console.log('NEXA_DESKTOP_READY ' + JSON.stringify(ready));
    app.quit();
  }
}

app.on('second-instance', () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
});

app.whenReady().then(async () => {
  const profile = app.getPath('sessionData');
  const server = await startServer(storagePort(profile));
  const {port} = server.address();
  const marker = path.join(profile, 'storage-port');
  if (!fs.existsSync(marker)) {
    fs.writeFileSync(marker + '.tmp', String(port), {mode: 0o600});
    fs.renameSync(marker + '.tmp', marker);
  }
  const origin = `http://127.0.0.1:${port}`;
  app.on('before-quit', () => server.close());
  localOrigin = origin;
  await createWindow(origin);
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(origin);
  });
}).catch(error => {
  dialog.showErrorBox('NexA local storage', error.message);
  app.quit();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
