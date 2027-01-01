const { app, BrowserWindow, dialog } = require('electron');

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    title: 'College ERP',
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  try {
    await win.loadURL('http://127.0.0.1:3000/');
  } catch (error) {
    if (win.isDestroyed()) return;
    dialog.showErrorBox('Cannot open College ERP', `Start the ERP backend, then reopen this window.\n${error.message}`);
    app.quit();
  }
});

app.on('window-all-closed', () => app.quit());
