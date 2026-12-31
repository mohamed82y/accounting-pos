// Electron wrapper: runs the same Express server locally and shows it in a desktop window.
const { app, BrowserWindow, Menu, shell, session } = require('electron');
const path = require('path');
const crypto = require('crypto');

if (!app.requestSingleInstanceLock()) { app.quit(); }

let win;
async function boot() {
  process.env.DB_FILE = path.join(app.getPath('userData'), 'data.db'); // survives app updates

  // توليد توكن عشوائي لوضع سطح المكتب وحفظه في متغيرات البيئة
  const desktopToken = crypto.randomBytes(32).toString('hex');
  process.env.DESKTOP_TOKEN = desktopToken;

  // حقن التوكن تلقائياً في ترويسة كل طلب يخرج من نافذة التطبيق إلى الخادم المحلي
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['http://127.0.0.1:*/*'] },
    (details, callback) => {
      details.requestHeaders['x-desktop-token'] = desktopToken;
      callback({ requestHeaders: details.requestHeaders });
    }
  );

  const server = require('./server.js');
  require('./sync').startAuto();

  const http = await new Promise(res => { const s = server.listen(0, '127.0.0.1', () => res(s)); });
  const url = `http://127.0.0.1:${http.address().port}/`;
  Menu.setApplicationMenu(null);
  win = new BrowserWindow({
    width: 1366,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    autoHideMenuBar: true,
    title: 'حِسبة',
    icon: path.join(__dirname, 'public', 'icon.png'),
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  });
  win.loadURL(url);
  win.webContents.setWindowOpenHandler(({ url: u }) => {
    if (u.startsWith(url) || u === 'about:blank') return { action: 'allow' }; // receipt print window
    shell.openExternal(u); return { action: 'deny' };
  });
win.on('closed', () => { http.close(); win = null; });
}
app.whenReady().then(boot);
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => {
  try { require('./lib').closeDb?.(); } catch {}
});
