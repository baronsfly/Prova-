const {contextBridge, ipcRenderer} = require('electron');

contextBridge.exposeInMainWorld('NexADesktop', {
  runtime: 'electron',
  legacyLogbookSettings: () => ipcRenderer.invoke('nexa:legacy-logbook-settings'),
  localDataKey: create => ipcRenderer.invoke('nexa:local-data-key', create === true),
  openRosterPortal: (url, month) => ipcRenderer.invoke('roster:open', url, month),
  rosterSettings: () => ipcRenderer.invoke('roster:settings'),
  saveRosterAddress: (company, url, reviewed) => ipcRenderer.invoke('roster:save-address', company, url, reviewed)
});

function menuIcon(shape) {
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('aria-hidden', 'true');
  const outline = document.createElementNS(icon.namespaceURI, 'path');
  outline.setAttribute('d', shape);
  icon.append(outline);
  return icon;
}

async function mountTopMenu() {
  const navigation = document.querySelector('nav.nav');
  const main = document.querySelector('body > main');
  if (!navigation || !main) return;

  const model = await ipcRenderer.invoke('nexa:desktop-menu-model');
  const toolbar = document.createElement('nav');
  toolbar.className = 'nexa-top-menu';
  toolbar.setAttribute('aria-label', 'NexA Desktop Menu');
  const home = document.createElement('button');
  home.type = 'button';
  home.className = 'nexa-desktop-home';
  home.textContent = 'NexA';
  home.setAttribute('aria-label', 'NexA, go to Roster');
  home.addEventListener('click', () => navigation.querySelector('[data-view="rosterView"]')?.click());
  toolbar.append(home);

  for (const {id, label, icon} of model.groups) {
    const button = document.createElement('button');
    const text = document.createElement('span');
    text.textContent = label;
    button.type = 'button';
    button.dataset.desktopMenu = id;
    button.setAttribute('aria-haspopup', 'menu');
    button.append(menuIcon(icon), text, menuIcon('m7 10 5 5 5-5'));
    button.addEventListener('click', () => {
      const bounds = button.getBoundingClientRect();
      const available = [...navigation.querySelectorAll('button[data-view]')].map(tab => tab.dataset.view);
      ipcRenderer.send('nexa:desktop-menu-popup', id, bounds.left, bounds.bottom, available);
    });
    toolbar.append(button);
  }
  main.before(toolbar);
  navigation.hidden = true;
  document.body.classList.add('nexa-desktop-navigation');

  function publishHeight() {
    const height = Math.ceil(toolbar.getBoundingClientRect().height);
    document.body.style.setProperty('--nexa-desktop-menu-height', height + 'px');
    ipcRenderer.send('nexa:desktop-menu-height', height);
  }

  let desktopView = 'main';
  function markCurrentMenu() {
    const active = desktopView === 'main' ? navigation.querySelector('button.active')?.dataset.view : desktopView;
    const id = model.views[active];
    for (const button of toolbar.querySelectorAll('[data-desktop-menu]')) {
      if (button.dataset.desktopMenu === id) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
  }
  new ResizeObserver(publishHeight).observe(toolbar);
  new MutationObserver(markCurrentMenu).observe(navigation, {subtree: true, attributes: true, attributeFilter: ['class']});
  window.addEventListener('resize', publishHeight);
  navigation.addEventListener('click', event => {
    if (event.target.closest?.('button[data-view]')) ipcRenderer.send('nexa:desktop-shortcut', 'main');
  });
  ipcRenderer.on('nexa:desktop-view-changed', (_event, id) => {
    desktopView = id;
    markCurrentMenu();
  });
  markCurrentMenu();
}

window.addEventListener('DOMContentLoaded', () => {
  void mountTopMenu().catch(error => console.error(error.message));
  ipcRenderer.on('roster:notice', (_event, message) => {
    const status = document.getElementById('rosterPortalStatus');
    if (status && typeof message === 'string') status.textContent = message;
  });
});
