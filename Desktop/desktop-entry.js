const {BrowserWindow, ipcMain, session} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const {acquireRoster, portalUrl} = require('./roster-portal');

const settingsFile = path.join(__dirname, '.roster-portal.json');
let active = false;

function appWindow(event) {
  const wc = event.sender;
  const win = BrowserWindow.fromWebContents(wc);
  if (!win || event.senderFrame !== wc.mainFrame ||
      wc.session !== session.defaultSession ||
      !/^http:\/\/127\.0\.0\.1:\d+\/$/.test(event.senderFrame.url.split('#')[0])) {
    throw new Error('Open the roster assistant from NexA.');
  }
  return win;
}

function readSettings() {
  try { return JSON.parse(fs.readFileSync(settingsFile, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return {}; throw error; }
}

function saveSettings(settings) {
  fs.writeFileSync(settingsFile + '.tmp', JSON.stringify(settings), {mode: 0o600});
  fs.renameSync(settingsFile + '.tmp', settingsFile);
}

function startAddress(value) {
  const url = portalUrl(value);
  if (url.search || (url.hash && !/^#\/[a-zA-Z0-9_/-]*$/.test(url.hash))) {
    throw new Error('Use the portal start address or a login route such as #/login, without query parameters.');
  }
  return url.href;
}

ipcMain.handle('roster:settings', event => {
  appWindow(event);
  const {url = '', portals = {}} = readSettings();
  return {url, portals};
});

ipcMain.handle('roster:save-address', (event, company, value, reviewed) => {
  appWindow(event);
  if (!['ETD', 'UAE'].includes(company)) throw new Error('Unknown company.');
  const entry = {url: startAddress(value), reviewed: reviewed === true};
  const settings = readSettings();
  settings.portals = {...settings.portals, [company]: entry};
  saveSettings(settings);
  return entry;
});

ipcMain.handle('roster:open', async (event, value, month) => {
  const owner = appWindow(event);
  if (active) throw new Error('A roster portal is already open.');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Select a roster month.');
  const url = startAddress(value);
  active = true;
  try {
    saveSettings({...readSettings(), url});
    return await acquireRoster(owner, url, month);
  } finally { active = false; }
});

require('./main');
