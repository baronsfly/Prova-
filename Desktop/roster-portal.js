const {BrowserWindow} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');

function portalUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('Enter an HTTPS portal address without embedded credentials.');
  }
  return url;
}

function rosterSummary(payload) {
  const candidates = [payload, payload?.data, payload?.result, payload?.response, payload?.body];
  const root = candidates.find(item => Array.isArray(item?.mainCrewScheduleInfoList));
  if (!root?.mainCrewScheduleInfoList.length) return null;
  return {
    start: String(root.schStartDate || '').slice(0, 10),
    end: String(root.schEndDate || '').slice(0, 10),
    crew: String(root.crewName || ''),
    rows: root.mainCrewScheduleInfoList.length
  };
}

function acquireRoster(owner, address, month) {
  const portal = portalUrl(address);
  const trace = path.join(__dirname, '.roster-load.log');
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
  session.setPermissionRequestHandler((_wc, _permission, respond) => respond(false));
  session.on('will-download', event => event.preventDefault());
  return new Promise((resolve, reject) => {
    const opened = new Set();
    const limit = 8 * 1024 * 1024;
    let finished = false;
    function finish(result, error) {
      if (finished) return;
      finished = true;

      owner.off('closed', cancel);
      for (const child of opened) {
        if (child !== window && !child.isDestroyed()) child.destroy();
      }
      if (!window.isDestroyed()) window.destroy();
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
      let blankTimer;
      view.once('closed', () => {
        clearTimeout(blankTimer);
        opened.delete(view);
      });
      contents.on('dom-ready', () => record('Document ready'));
      contents.on('did-finish-load', () => record('Page loaded'));
      contents.on('console-message', (_event, level, message) => {
        if (level < 3) return;
        const category = String(message).match(/SyntaxError|TypeError|ReferenceError|Content Security Policy|CORS|ChunkLoadError|ERR_[A-Z_]+/i);
        record('Console error: ' + (category ? category[0] : 'unclassified'));
      });
      contents.setWindowOpenHandler(({url}) => {
        if (url !== 'about:blank' && !url.startsWith('https://')) return {action: 'deny'};
        return {action: 'allow', overrideBrowserWindowOptions: {
          parent: view, webPreferences: {session, sandbox: true, contextIsolation: true, nodeIntegration: false}
        }};
      });
      contents.on('did-create-window', child => {
        observe(child)();
      });
      contents.on('will-navigate', (event, url) => {
        if (!url.startsWith('https://') && url !== 'about:blank') event.preventDefault();
      });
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
      network.on('message', async (_event, method, params) => {
        const {requestId, response} = params;
        if (method === 'Network.responseReceived') {
          if (params.type === 'Document' || response.status >= 400) {
            record(params.type + ' HTTP ' + response.status);
          }
          if (!['XHR', 'Fetch'].includes(params.type) || response.status !== 200) return;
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
        const timer = setTimeout(() => {
          if (!finished && !view.isDestroyed()) finish(null, new Error('Roster capture did not start within 30 seconds.'));
        }, 30000);
        try {
          network.attach('1.3');
          record('Capture attached');
          await network.sendCommand('Network.enable', {maxResourceBufferSize: limit});
          record('Capture ready');
        } catch {
          if (!finished && !view.isDestroyed()) finish(null, new Error('Could not enable roster capture.'));
        } finally { clearTimeout(timer); }
      };
    }
    (async () => {
      const enableCapture = observe(window);
      record('Starting navigation');
      const loading = window.loadURL(portal.href);
      void enableCapture();
      await loading;
    })().catch(error => {
      if (!finished && error.code !== 'ERR_ABORTED') finish(null, new Error('Could not open the roster portal.'));
    });
  });
}

module.exports = {acquireRoster, portalUrl};
