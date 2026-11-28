'use strict';

// Auto-update service (electron-updater): checks the GitHub Releases feed
// configured in package.json `build.publish`. Downloads happen automatically
// in the background once an update is found and are installed on quit, so
// the user only ever sees a status line in Settings.
//
// electron-updater is required lazily: if the dependency is ever missing from
// a packaged build, updates are disabled — the app itself must NEVER fail to
// start because of the updater.
//
// Dev/unpackaged runs (app.isPackaged === false) never touch the network —
// checkForUpdates resolves { status: 'dev' } instead of throwing.

const { app } = require('electron');

let cachedAutoUpdater; // undefined = not tried yet, null = unavailable

function getAutoUpdater() {
  if (cachedAutoUpdater !== undefined) return cachedAutoUpdater;
  try {
    ({ autoUpdater: cachedAutoUpdater } = require('electron-updater'));
  } catch {
    cachedAutoUpdater = null; // dep not bundled: keep the app running
  }
  return cachedAutoUpdater;
}

const hooks = { onStatus: null };

function emitStatus(status, detail = null) {
  if (typeof hooks.onStatus === 'function') hooks.onStatus({ status, detail });
}

/** Wire events; statuses are forwarded to the renderer (Settings view). */
function initUpdater({ onStatus } = {}) {
  if (typeof onStatus === 'function') hooks.onStatus = onStatus;
  if (!app.isPackaged) return; // no updater in dev/test runs
  const autoUpdater = getAutoUpdater();
  if (!autoUpdater) return; // dependency missing: updates stay disabled
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-available', () => emitStatus('available'));
  autoUpdater.on('update-not-available', () => emitStatus('latest'));
  autoUpdater.on('download-progress', (p) => emitStatus('downloading', Math.round(p.percent || 0)));
  autoUpdater.on('update-downloaded', () => emitStatus('downloaded'));
  autoUpdater.on('error', (err) => emitStatus('error', err && err.message ? err.message : String(err)));
}

/**
 * Manual "Check for updates" (Settings → General). Never rejects: network
 * failures surface as { status: 'error', detail } for the status line.
 * @returns {{ ok: boolean, status: 'dev'|'latest'|'available'|'error', detail?: string }}
 */
async function checkForUpdates() {
  if (!app.isPackaged) return { ok: true, status: 'dev' };
  const autoUpdater = getAutoUpdater();
  if (!autoUpdater) {
    emitStatus('error', 'electron-updater is not bundled in this build');
    return { ok: false, status: 'error', detail: 'electron-updater is not bundled in this build' };
  }
  try {
    const result = await autoUpdater.checkForUpdates();
    const next = result && result.update && result.update.version ? result.update.version : null;
    if (next && next !== app.getVersion()) {
      emitStatus('available', next);
      return { ok: true, status: 'available', detail: next };
    }
    emitStatus('latest');
    return { ok: true, status: 'latest' };
  } catch (err) {
    const detail = err && err.message ? err.message : String(err);
    emitStatus('error', detail);
    return { ok: true, status: 'error', detail };
  }
}

module.exports = { initUpdater, checkForUpdates };
