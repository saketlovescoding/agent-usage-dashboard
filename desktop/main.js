import { app, BrowserWindow, Menu, nativeImage, screen, shell, Tray } from 'electron';
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const isPackaged = app.isPackaged;
const appRoot = isPackaged ? join(process.resourcesPath, 'app') : join(here, '..');
const API = 'http://127.0.0.1:4141';
let tray, widget, dashboard, serverHandle, trayTimer, quitting = false;
const logFile = join(app.getPath('userData'), 'agent-usage.log');
const log = (message, error = '') => {
  try { appendFileSync(logFile, `${new Date().toISOString()} ${message}${error ? `: ${error?.stack || error}` : ''}\n`); } catch { /* logging must never crash the tray */ }
};

// The compact dashboard does not need GPU acceleration. Disabling it also
// avoids Chromium shared-memory/GPU crashes on hardened Linux installations.
app.disableHardwareAcceleration();
// Avoid the root-owned SUID helper requirement in portable AppImage builds.
// Installed .deb builds use Electron's generated AppArmor/sandbox setup.
if (process.platform === 'linux' && process.argv.includes('--no-sandbox')) app.commandLine.appendSwitch('no-sandbox');
const hasLock = app.requestSingleInstanceLock();
if (!hasLock) app.quit();
else app.on('second-instance', () => showWidget());
process.on('uncaughtException', error => log('Uncaught exception', error));
process.on('unhandledRejection', error => log('Unhandled rejection', error));

async function healthy() {
  try { return (await fetch(`${API}/api/health`, { signal: AbortSignal.timeout(1500) })).ok; } catch { return false; }
}
async function ensureServer() {
  if (await healthy()) return;
  const { startServer } = await import(pathToFileURL(join(appRoot, 'src', 'server.js')).href);
  serverHandle = await startServer({ host: '127.0.0.1', port: 4141, pollInterval: 4000 });
}
function icon() {
  const path = isPackaged ? join(process.resourcesPath, 'icon.png') : join(here, 'build', 'icon.png');
  const fallback = join(here, 'build', 'icon.png');
  return nativeImage.createFromPath(existsSync(path) ? path : fallback).resize({ width: 22, height: 22 });
}
function createWindows() {
  widget = new BrowserWindow({
    width: 370, height: 600, show: false, frame: false, resizable: false,
    skipTaskbar: true, alwaysOnTop: true, backgroundColor: '#0a0b0f',
    webPreferences: { contextIsolation: true, nodeIntegration: false }
  });
  widget.loadURL(`${API}/widget.html`).catch(error => log('Widget failed to load', error));
  widget.webContents.on('console-message', details => {
    if (details.level === 'error') log(`Widget console error (${details.sourceId}:${details.lineNumber})`, details.message);
  });
  widget.webContents.on('render-process-gone', (_event, details) => log('Widget renderer exited', JSON.stringify(details)));
  widget.on('blur', () => { if (!widget.webContents.isDevToolsOpened()) widget.hide(); });
  widget.on('close', event => { if (!quitting) { event.preventDefault(); widget.hide(); } });
  widget.webContents.setWindowOpenHandler(({ url }) => { if (url.endsWith('#dashboard')) openDashboard(); else shell.openExternal(url); return { action: 'deny' }; });
}
function widgetPosition() {
  const bounds = tray.getBounds(), size = widget.getBounds();
  const display = screen.getDisplayNearestPoint({ x: bounds.x, y: bounds.y });
  const work = display.workArea;
  const x = Math.max(work.x + 8, Math.min(bounds.x + bounds.width - size.width, work.x + work.width - size.width - 8));
  const topPanel = bounds.y < work.y + work.height / 2;
  const y = topPanel ? bounds.y + bounds.height + 7 : bounds.y - size.height - 7;
  return { x: Math.round(x), y: Math.round(y) };
}
function showWidget() {
  if (!widget) return;
  const { x, y } = widgetPosition(); widget.setPosition(x, y, false);
  widget.webContents.send('refresh'); widget.show(); widget.focus();
}
function toggleWidget() { widget.isVisible() ? widget.hide() : showWidget(); }
function compact(value) {
  const n = Number(value || 0);
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return `${Math.round(n)}`;
}
function localDay() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function trayMenu(report) {
  const t = report?.totals;
  const provider = name => report?.providers?.find(item => item.name === name);
  const providerTokens = name => (provider(name)?.input || 0) + (provider(name)?.output || 0);
  const summary = t ? [
    { label: `Today  ·  ${compact(t.totalTokens)} tokens`, enabled: false },
    { label: `Claude ${compact(providerTokens('claude'))}   ·   Codex ${compact(providerTokens('codex'))}`, enabled: false },
    { type: 'separator' },
    { label: `Cache read     ${compact(t.cacheRead)}`, enabled: false },
    { label: `Sessions        ${t.sessions}`, enabled: false },
    { label: `Messages       ${compact(t.messages)}`, enabled: false },
    { label: `Tool calls       ${compact(t.toolCalls)}`, enabled: false },
    { label: `Estimated cost   $${Number(t.cost || 0).toFixed(2)}`, enabled: false }
  ] : [{ label: 'Usage is loading…', enabled: false }];
  return Menu.buildFromTemplate([
    ...summary,
    { type: 'separator' },
    { label: 'Show detailed view', click: showWidget },
    { label: 'Open full dashboard', click: openDashboard },
    { label: 'Refresh usage', click: refreshTrayMenu },
    { type: 'separator' },
    { label: 'Quit Agent Usage', click: () => { quitting = true; app.quit(); } }
  ]);
}
async function refreshTrayMenu() {
  if (!tray) return;
  try {
    const today = localDay();
    const response = await fetch(`${API}/api/usage?from=${today}&to=${today}&refresh=1`, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const report = await response.json();
    tray.setContextMenu(trayMenu(report));
    tray.setToolTip(`Agent Usage — ${compact(report.totals.totalTokens)} tokens today`);
  } catch (error) {
    log('Could not refresh tray menu', error);
    tray.setContextMenu(trayMenu(null));
  }
}
function openDashboard() {
  if (dashboard && !dashboard.isDestroyed()) { dashboard.show(); dashboard.focus(); return; }
  dashboard = new BrowserWindow({ width: 1240, height: 820, minWidth: 760, minHeight: 580, backgroundColor: '#0a0b0f', title: 'Agent Usage' });
  dashboard.loadURL(API); dashboard.on('closed', () => { dashboard = null; });
}
function enableAutoStart() {
  if (!isPackaged) return;
  if (process.platform === 'linux') {
    const dir = join(app.getPath('home'), '.config', 'autostart'); mkdirSync(dir, { recursive: true });
    const executable = process.env.APPIMAGE || process.execPath;
    const escaped = executable.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
    const sandboxFlag = process.argv.includes('--no-sandbox') ? ' --no-sandbox' : '';
    writeFileSync(join(dir, 'agent-usage.desktop'), `[Desktop Entry]\nType=Application\nName=Agent Usage\nComment=Claude and Codex usage tray widget\nExec="${escaped}"${sandboxFlag} --hidden\nTerminal=false\nX-GNOME-Autostart-enabled=true\n`);
  } else app.setLoginItemSettings({ openAtLogin: true, openAsHidden: true });
}

if (hasLock) app.whenReady().then(async () => {
  app.setName('Agent Usage');
  if (process.platform === 'win32') app.setAppUserModelId('com.saketlovescoding.agentusage');
  try { await ensureServer(); } catch (error) { log('Could not start local usage service', error); }
  createWindows();
  tray = new Tray(icon()); tray.setToolTip('Agent Usage — Claude & Codex');
  if (process.platform === 'linux') {
    // GNOME/Ubuntu AppIndicator owns panel clicks and displays a DBusMenu.
    // A native context menu is therefore required for a reliable click target.
    tray.setContextMenu(trayMenu(null));
  } else {
    tray.on('click', toggleWidget);
    tray.on('right-click', () => tray.popUpContextMenu(trayMenu(null)));
  }
  await refreshTrayMenu();
  trayTimer = setInterval(refreshTrayMenu, 60_000);
  enableAutoStart();
  if (!process.argv.includes('--hidden')) showWidget();
});
app.on('window-all-closed', event => event?.preventDefault?.());
app.on('before-quit', () => { quitting = true; });
app.on('will-quit', async () => {
  if (trayTimer) clearInterval(trayTimer);
  if (serverHandle) await serverHandle.close();
});
