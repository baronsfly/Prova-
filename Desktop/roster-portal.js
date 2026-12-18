const {BrowserWindow} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {pathToFileURL} = require('node:url');

function loadContract(webRoot) {
  return import(pathToFileURL(path.join(webRoot, 'modules', 'roster-capture-contract.mjs')).href);
}

async function acquireRoster(owner, address, month, webRoot, trace) {
  const {portalUrl: checkUrl, rosterSummary, ROSTER_PORTAL_LIMIT_BYTES} = await loadContract(webRoot);
  if (owner.isDestroyed()) return null;
  const portal = checkUrl(address);
  let lines = 0;
  function record(event) {
    if (lines >= 80) return;
    try {
      fs.writeFileSync(trace, new Date().toISOString() + ' ' + event + '\n',
        {flag: lines === 0 ? 'w' : 'a', mode: 0o600});
      lines++;
    } catch { /* Diagnostics must not prevent portal use. */ }
  }
  record('Portal requested');
  const window = new BrowserWindow({
    parent: owner, width: 1080, height: 800, title: 'AeroLINE roster',
    webPreferences: {partition: 'roster-' + randomUUID(), sandbox: true, contextIsolation: true, nodeIntegration: false}
  });
  record('Portal window created');
  const contents = window.webContents;
  const session = contents.session;
  session.setPermissionCheckHandler(() => false);
  session.setPermissionRequestHandler((_wc, _permission, respond) => respond(false));
  session.on('will-download', event => event.preventDefault());
  return new Promise((resolve, reject) => {
    const opened = new Set();
    const captureReady = new Map();
    session.webRequest.onBeforeRequest((details, respond) => {
      const ready = captureReady.get(details.webContentsId);
      if (!ready) return respond({cancel: finished});
      void ready.then(enabled => respond({cancel: !enabled || finished}));
    });
    const limit = ROSTER_PORTAL_LIMIT_BYTES;
    let finished = false;
    function finish(result, error) {
      if (finished) return;
      finished = true;

      owner.off('closed', cancel);
      for (const child of opened) {
        if (child !== window && !child.isDestroyed()) child.destroy();
      }
      if (!window.isDestroyed()) window.destroy();
      session.webRequest.onBeforeRequest(null);
      if (error) reject(error);
      else resolve(result);
    }
    function cancel() { finish(null); }
    owner.once('closed', cancel);
    window.once('closed', cancel);
    function observe(view) {
      opened.add(view);
      const contents = view.webContents;
      const network = contents.debugger;
      const pending = new Set();
      const webContentsId = contents.id;
      let blankTimer;
      view.once('closed', () => {
        clearTimeout(blankTimer);
        opened.delete(view);
        captureReady.delete(webContentsId);
      });
      contents.on('dom-ready', () => record('Document ready'));
      contents.on('did-finish-load', () => record('Page loaded'));
      contents.on('console-message', (_event, level, message) => {
        if (level < 3) return;
        const category = String(message).match(/SyntaxError|TypeError|ReferenceError|Content Security Policy|CORS|ChunkLoadError|ERR_[A-Z_]+/i);
        record('Console error: ' + (category ? category[0] : 'unclassified'));
      });
      function allowed(url) {
        return url === 'about:blank' || (URL.canParse(url) && new URL(url).protocol === 'https:');
      }
      contents.setWindowOpenHandler(({url}) => {
        if (!allowed(url)) return {action: 'deny'};
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            parent: view, webPreferences: {session, sandbox: true, contextIsolation: true, nodeIntegration: false}
          },
          createWindow: options => {
            const child = new BrowserWindow(options);
            captureReady.set(child.webContents.id, observe(child)());
            return child.webContents;
          }
        };
      });
      const guard = (event, url) => {
        if (!allowed(url)) event.preventDefault();
      };
      contents.on('will-navigate', guard);
      contents.on('will-redirect', guard);
      contents.on('did-fail-load', (_event, code, description, _url, isMainFrame) => {
        if (isMainFrame) record('Main frame load code ' + code);
        if (isMainFrame && code !== -3) finish(null, new Error('Portal page failed to load: ' + description));
      });
      contents.once('render-process-gone', () => finish(null, new Error('The portal window stopped. Open it again.')));
      contents.on('did-start-loading', () => clearTimeout(blankTimer));
      contents.on('did-finish-load', () => {
        clearTimeout(blankTimer);
        blankTimer = setTimeout(async () => {
          if (finished || contents.isDestroyed() || contents.isLoading() || opened.size > 1) return;
          try {
            const blank = await contents.executeJavaScript(`!document.body?.innerText.trim() &&
              !document.querySelector('input, button, iframe, canvas, svg, img, video, object')`);
            if (blank && !finished && !contents.isDestroyed()) {
              owner.webContents.send('roster:notice', 'The portal returned an empty page. Check that Portal URL is the full sign-in address you use in your browser.');
              view.setTitle('AeroLINE — empty page. Check the full sign-in address in NexA.');
            }
          } catch { /* Navigation can replace the page during the check. */ }
        }, 12000);
      });
      network.once('detach', () => {
        if (!finished && !view.isDestroyed() && !contents.isDestroyed()) {
          finish(null, new Error('Roster capture disconnected.'));
        }
      });
      network.on('message', async (_event, method, params) => {
        const {requestId, response} = params;
        if (method === 'Network.responseReceived') {
          if (params.type === 'Document' || response.status >= 400) {
            record(params.type + ' HTTP ' + response.status);
          }
          if (!['XHR', 'Fetch'].includes(params.type) || response.status !== 200) return;
          if (!URL.canParse(response.url)) return;
          const url = new URL(response.url);
          if (url.origin === portal.origin && /json/i.test(response.mimeType)) pending.add(requestId);
        } else if (method === 'Network.loadingFailed') {
          const reason = String(params.errorText || '').match(/ERR_[A-Z_]+/);
          record(params.type + ' failed: ' + (reason ? reason[0] : 'unclassified'));
          pending.delete(requestId);
        } else if (method === 'Network.loadingFinished' && pending.delete(requestId) && params.encodedDataLength <= limit) {
          try {
            const {body, base64Encoded} = await network.sendCommand('Network.getResponseBody', {requestId});
            if (finished || Buffer.byteLength(body) > limit) return;
            const json = base64Encoded ? Buffer.from(body, 'base64').toString('utf8') : body;
            const summary = rosterSummary(JSON.parse(json));
            if (summary?.start.slice(0, 7) === month) finish({json, summary});
          } catch { /* An expired response or a different payload is skipped. */ }
        }
      });
      return async function enableCapture() {
        let timer;
        try {
          network.attach('1.3');
          record('Capture attached');
          const timeout = new Promise((_resolve, reject) => {
            timer = setTimeout(() => reject(Error('Roster capture did not start within 30 seconds.')), 30000);
          });
          await Promise.race([network.sendCommand('Network.enable', {maxResourceBufferSize: limit}), timeout]);
          if (finished || view.isDestroyed()) return false;
          record('Capture ready');
          return true;
        } catch (error) {
          if (!finished && !view.isDestroyed()) {
            finish(null, new Error(error.message.startsWith('Roster capture did not start') ?
              error.message : 'Could not enable roster capture.'));
          }
          return false;
        } finally {
          clearTimeout(timer);
        }
      };
    }
    (async () => {
      const enableCapture = observe(window);
      if (!await enableCapture()) return;
      record('Starting navigation');
      await window.loadURL(portal.href);
    })().catch(error => {
      if (!finished && error.code !== 'ERR_ABORTED') finish(null, new Error('Could not open the roster portal.'));
    });
  });
}

module.exports = {acquireRoster, loadContract};
