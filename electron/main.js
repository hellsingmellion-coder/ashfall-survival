// Optional Windows desktop shell. The game itself is a normal web app served by
// the authoritative server; this window simply hosts it and starts the server.
// Install once with:  bun add -d electron     then: bun run electron
import { app, BrowserWindow, shell } from 'electron';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8080);
let serverProcess = null;

function startServer() {
  const serverPath = path.join(__dirname, '..', 'server', 'index.js');
  serverProcess = spawn(process.execPath, [serverPath], {
    env: { ...process.env, PORT: String(PORT), ELECTRON_RUN_AS_NODE: '1' },
    stdio: 'ignore',
    windowsHide: true,
  });
  serverProcess.on('error', (err) => console.error('[ashfall] server failed to start', err));
}

async function waitForServer(url, tries = 60) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch { /* not ready yet */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

async function createWindow() {
  startServer();
  const ready = await waitForServer(`http://127.0.0.1:${PORT}/health`);
  if (!ready) console.error('[ashfall] server did not answer; open the URL manually to diagnose');

  const win = new BrowserWindow({
    width: 1440,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#0b0d0c',
    title: 'Ashfall Survival',
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  win.loadURL(`http://127.0.0.1:${PORT}/`);
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => {
  if (serverProcess) serverProcess.kill();
  app.quit();
});
app.on('before-quit', () => {
  if (serverProcess) serverProcess.kill();
});
