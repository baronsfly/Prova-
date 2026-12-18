const {app, BrowserWindow, dialog, ipcMain, safeStorage, shell} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const configureRuntime = require('./runtime-paths');
const {hasOrigin, requireAppWindow} = require('./ipc-guard');
const startServer = require('./local-server');
const registerRoster = require('./roster-ipc');
const installDesktopTools = require('./desktop-tools');
const {menuModel, buildGroupMenu} = require('./desktop-menu');

app.setName('NexA');
const webRoot = configureRuntime(app);
if (!app.requestSingleInstanceLock()) {
  app.exit(0);
} else {
  start();
}

function start() {
  let localOrigin;
  let win = null;
  let desktopTools;
  const authorize = event => requireAppWindow(event, win, localOrigin);
  registerRoster(authorize, webRoot);

  ipcMain.handle('nexa:legacy-logbook-settings', event => {
    authorize(event);
    return require('./aircraft-settings')();
  });

  ipcMain.handle('nexa:local-data-key', (event, create) => {
    authorize(event);
    if (typeof create !== 'boolean') throw Error('Invalid local key request.');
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

  function attachGuards(window, origin) {
    window.webContents.setWindowOpenHandler(({url}) => {
      if (process.env.NEXA_DESKTOP_CHECK !== '1' && URL.canParse(url)) {
        const target = new URL(url);
        if (['https:', 'http:'].includes(target.protocol) && !target.username && !target.password) {
          void shell.openExternal(target.href).catch(() => {});
        }
      }
      return {action: 'deny'};
    });
    const guard = (event, url) => {
      if (!hasOrigin(url, origin)) event.preventDefault();
    };
    window.webContents.on('will-navigate', guard);
    window.webContents.on('will-redirect', guard);
  }

  async function createWindow(origin) {
    win = new BrowserWindow({
      width: 1280,
      height: 840,
      minWidth: 960,
      minHeight: 640,
      title: 'NexA',
      show: false,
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
    const owner = win;
    owner.webContents.ipc.handle('nexa:desktop-menu-model', event => {
      authorize(event);
      return menuModel();
    });
    owner.webContents.ipc.on('nexa:desktop-menu-popup', (event, id, x, y, available) => {
      try {
        authorize(event);
      } catch {
        return;
      }
      if (!Array.isArray(available) || !Number.isFinite(x) || !Number.isFinite(y)) return;
      const menu = buildGroupMenu(id, available, item => {
        void (async () => {
          if (item.universal) {
            await desktopTools.navigate('main');
            await owner.webContents.executeJavaScript(`document.querySelector('.nav [data-view="${item.universal}"]')?.click()`);
            return;
          }
          const view = await desktopTools.navigate(item.desktop);
          if (item.focus) await view.webContents.executeJavaScript(`(() => {
            const element = document.getElementById(${JSON.stringify(item.focus)});
            if (element) {
              if (${JSON.stringify(item.activate === true)}) element.click();
              element.scrollIntoView({block: 'nearest'});
              element.querySelector('input, select, button')?.focus();
              if (element.matches('input, select, button')) element.focus();
            }
          })()`);
        })().catch(error => dialog.showErrorBox('Desktop Views', error.message));
      });
      if (menu && process.env.NEXA_DESKTOP_CHECK !== '1') {
        const scale = owner.webContents.getZoomFactor();
        menu.popup({window: owner, x: Math.max(0, Math.round(x * scale)), y: Math.max(0, Math.round(y * scale))});
      }
    });
    owner.webContents.ipc.on('nexa:desktop-shortcut', (event, id) => {
      try {
        authorize(event);
      } catch {
        return;
      }
      if (id !== 'main') return;
      void desktopTools.navigate(id).catch(error => {
        if (process.env.NEXA_DESKTOP_CHECK === '1') console.error(error.message);
        else dialog.showErrorBox('Desktop View', error.message);
      });
    });
    win.webContents.ipc.on('nexa:desktop-menu-height', (event, height) => {
      try {
        desktopTools.setMenuHeight(authorize(event), height);
      } catch {
        // Ignore layout messages from other frames.
      }
    });
    if (process.env.NEXA_DESKTOP_CHECK === '1') {
      win.webContents.session.webRequest.onBeforeRequest((details, respond) => {
        respond({cancel: !hasOrigin(details.url, origin)});
      });
    }
    await win.loadURL(origin + '/');
    const menuStyle = fs.readFileSync(path.join(__dirname, 'desktop-navigation.css'), 'utf8');
    await win.webContents.insertCSS(menuStyle);
    if (process.env.NEXA_DESKTOP_CHECK !== '1') win.show();
    if (process.env.NEXA_DESKTOP_CHECK === '1') {
      if (process.env.NEXA_DESKTOP_RESTORE_CHECK === '1') {
        await require('./test/restore-archives-smoke.cjs')(win, desktopTools.navigate);
        app.exit(0);
        return;
      }
      const ready = await win.webContents.executeJavaScript(`(async () => ({
        title: document.title,
        desktop: window.NexADesktop?.runtime || '',
        methods: ['localDataKey', 'openRosterPortal', 'rosterSettings', 'saveRosterAddress']
          .every(method => typeof window.NexADesktop?.[method] === 'function'),
        settings: await window.NexADesktop?.rosterSettings(),
        node: typeof require === 'function' || typeof process !== 'undefined'
      }))()`);
      await require('./test/menu-smoke.cjs')(win);
      await require('./test/empty-roster-days-smoke.cjs')(win, desktopTools.navigate);
      await require('./test/career-smoke.cjs')(win, desktopTools.navigate);
      await require('./test/live-archive-smoke.cjs')(win);
      await require('./test/crew-smoke.cjs')(win, desktopTools.navigate);
      await require('./test/aircraft-smoke.cjs')(win, desktopTools.navigate);
      console.log('NEXA_DESKTOP_READY ' + JSON.stringify(ready));
      app.exit(ready.title && ready.desktop === 'electron' && ready.methods && ready.settings?.url === '' && !ready.node ? 0 : 1);
    }
  }

  app.on('second-instance', () => {
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });

  app.whenReady().then(async () => {
    const profile = app.getPath('sessionData');
    const server = await startServer(webRoot, storagePort(profile), require('./live-archive').adaptAppModule);
    const {port} = server.address();
    const marker = path.join(profile, 'storage-port');
    if (!fs.existsSync(marker)) {
      fs.writeFileSync(marker + '.tmp', String(port), {mode: 0o600});
      fs.renameSync(marker + '.tmp', marker);
    }
    const origin = `http://127.0.0.1:${port}`;
    app.on('before-quit', () => server.close());
    localOrigin = origin;
    desktopTools = installDesktopTools(() => win, process.env.NEXA_DESKTOP_CHECK === '1', webRoot);
    await createWindow(origin);
    app.on('activate', () => {
      if (!win || win.isDestroyed()) {
        void createWindow(origin).catch(reportStartupError);
      }
    });
  }).catch(reportStartupError);

  function reportStartupError(error) {
    if (process.env.NEXA_DESKTOP_CHECK === '1') console.error(error.message);
    else dialog.showErrorBox('NexA local storage', error.message);
    app.exit(1);
  }

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
