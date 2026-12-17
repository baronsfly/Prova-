const {BrowserWindow, ipcMain, session} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const {acquireRoster, loadContract} = require('./roster-portal');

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

async function startAddress(value) {
  return (await loadContract()).startAddress(value);
}

ipcMain.handle('roster:settings', event => {
  appWindow(event);
  const {url = '', portals = {}} = readSettings();
  return {url, portals};
});

ipcMain.handle('roster:save-address', async (event, company, value, reviewed) => {
  appWindow(event);
  const key = String(company || '').trim();
  if (!key) throw new Error('Select a company / hub first.');
  const settings = readSettings();
  settings.portals = {...(settings.portals || {})};
  const trimmed = String(value || '').trim();
  // RA-04: Edit/Remove for every company (including AeroLINE hubs). Empty value removes.
  if (!trimmed) {
    delete settings.portals[key];
    saveSettings(settings);
    return {removed: true};
  }
  const entry = {url: await startAddress(trimmed), reviewed: reviewed === true};
  settings.portals[key] = entry;
  saveSettings(settings);
  return entry;
});

ipcMain.handle('roster:remove-address', (event, company) => {
  appWindow(event);
  const key = String(company || '').trim();
  if (!key) throw new Error('Select a company / hub first.');
  const settings = readSettings();
  settings.portals = {...(settings.portals || {})};
  delete settings.portals[key];
  saveSettings(settings);
  return {removed: true};
});

ipcMain.handle('roster:open', async (event, value, month) => {
  const owner = appWindow(event);
  if (active) throw new Error('A roster portal is already open.');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Select a roster month.');
  const url = await startAddress(value);
  active = true;
  try {
    saveSettings({...readSettings(), url});
    return await acquireRoster(owner, url, month);
  } finally { active = false; }
});

require('./main');
