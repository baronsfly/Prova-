const {contextBridge} = require('electron');

contextBridge.exposeInMainWorld('NexADesktop', {
  runtime: 'electron',
  localDataKey: create => ipcRenderer.invoke('nexa:local-data-key', create === true)
});

const {ipcRenderer} = require('electron');

const bases = [
  ['AeroLINE MAC', 'https://cesarmaroc.airarabia.com/#/login'],
  ['AeroLINE ABY', 'https://cesar.airarabia.com/#/login'],
  ['AeroLINE RBG', 'https://cesaregypt.airarabia.com/#/login']
];

window.addEventListener('DOMContentLoaded', async () => {
  const input = document.getElementById('aerolineRosterFile');
  if (!input) return;
  const group = document.createElement('details');
  group.className = 'settings-submenu';
  group.innerHTML = `<summary>Roster Portal</summary>
    <label>Company / Hub <select aria-label="Roster company or hub"></select></label>
    <label>Roster month <input type="month" required></label>
    <button type="button" class="secondary">Open roster portal</button>
    <div class="portal-editor" hidden>
      <label>Portal address <input type="url" placeholder="https://" required></label>
      <label><input type="checkbox"> I verified this address with the airline</label>
      <button type="button" class="secondary">Save address</button>
    </div>
    <div class="hint" role="status"></div>`;
  input.before(group);
  const base = group.querySelector('select');
  for (const [label, url] of bases) base.add(new Option(label, url));
  const pendingCompanies = new Map([['ETD', 'Etihad Airways (ETD)'], ['UAE', 'Emirates (UAE)']]);
  for (const [code, label] of pendingCompanies) base.add(new Option(label, code));
  const editor = group.querySelector('.portal-editor');
  const address = editor.querySelector('[type="url"]');
  const reviewed = editor.querySelector('[type="checkbox"]');
  const save = editor.querySelector('button');
  let portals = {};
  const month = group.querySelector('[type="month"]');
  const now = new Date();
  month.value = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
  const button = group.querySelector('button');
  const status = group.querySelector('[role="status"]');
  ipcRenderer.on('roster:notice', (_event, message) => { status.textContent = message; });
  function showCompany() {
    const pending = pendingCompanies.has(base.value);
    editor.hidden = !pending;
    month.parentElement.hidden = pending;
    button.hidden = pending;
    const entry = portals[base.value];
    address.value = entry?.url || '';
    reviewed.checked = entry?.reviewed === true;
    status.textContent = pending ? 'Roster import is not configured for this airline.' : '';
  }
  base.onchange = showCompany;
  address.oninput = () => { reviewed.checked = false; };
  save.onclick = async () => {
    if (!address.reportValidity()) return;
    const company = base.value;
    save.disabled = true;
    try {
      portals[company] = await ipcRenderer.invoke('roster:save-address', company, address.value.trim(), reviewed.checked);
      if (company === base.value) status.textContent = 'Portal address saved on this Mac.';
    } catch (error) { status.textContent = error.message; }
    finally { save.disabled = false; }
  };
  button.disabled = true;
  base.disabled = true;
  try {
    const settings = await ipcRenderer.invoke('roster:settings');
    portals = settings.portals;
    const saved = settings.url;
    if (saved) {
      const previous = new URL(saved);
      const match = bases.find(([, url]) => url === saved ||
        (previous.pathname === '/' && !previous.hash && new URL(url).origin === previous.origin));
      if (!match) base.add(new Option('Previously saved portal', saved));
      base.value = match ? match[1] : saved;
    }
  }
  catch { status.textContent = 'Could not read the saved portal address.'; }
  base.disabled = false;
  button.disabled = false;
  button.onclick = async () => {
    if (!month.reportValidity()) return;
    button.disabled = true;
    status.textContent = 'Sign in and open the roster for ' + month.value + ' in the portal window.';
    try {
      const result = await ipcRenderer.invoke('roster:open', base.value, month.value);
      if (!result) { status.textContent = 'Portal closed.'; return; }
      const {summary, json} = result;
      const period = [summary.start, summary.end].filter(Boolean).join(' – ') || 'Period unavailable';
      const details = [summary.crew, period, summary.rows + ' source rows'].filter(Boolean).join('\n');
      if (!window.confirm('Import this AeroLINE roster into NexA?\n\n' + details)) {
        status.textContent = 'Import cancelled.';
        return;
      }
      const transfer = new DataTransfer();
      transfer.items.add(new File([json], 'AeroLINE-roster.json', {type: 'application/json'}));
      input.files = transfer.files;
      input.dispatchEvent(new Event('change', {bubbles: true}));
      status.textContent = 'Roster sent to Monthly Roster Import.';
    } catch (error) {
      status.textContent = String(error.message || error).replace(/^Error invoking remote method '[^']+': Error: /, '');
    } finally { button.disabled = false; }
  };
});
