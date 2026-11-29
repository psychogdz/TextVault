// Clipboard domain layer (renderer): receives captures from the main-process
// monitor, applies the centralized duplicate + retention policies, and
// persists to the validated `clipboard` store. UI components never talk to
// storage directly (ARCHITECTURE.md §66 — no direct database access from UI).

import { db } from './db.js';
import { App } from '../state.js';
import { duplicateAction, applyRetention, applyTimeRetention, buildClipboardItem } from '../../../shared/clipboard-policy.mjs';
import { validateClipboardRecord } from '../../../shared/validation.mjs';
import { parseQuery, matchClipboardItem } from '../../../shared/query.mjs';
import { detectContentType } from '../../../shared/detect.mjs';
import { collectionList } from './snippets.js';

const items = new Map();      // id -> clipboard item
let ackQueue = [];
let ackTimer = null;
let monitorState = { enabled: true, paused: false, private: false, lastCaptureAt: 0, skipped: 0, pending: 0 };
let lastPersistMs = null;     // capture→persistence duration (perf metric)

function emitChanged() { App.emit('clipboard-changed'); }
function emitState() { App.emit('clipboard-state', monitorState); }

export function clipboardItems() {
  // soft-deleted items stay in the store (clipboard trash) until purge
  return [...items.values()]
    .filter((it) => !it.deletedAt)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export function clipboardCount() { return clipboardItems().length; }

/** Every stored item — active AND trashed (backup must round-trip the trash). */
export function allClipboardItems() {
  return [...items.values()].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

/** Items in the clipboard trash (soft-deleted), newest deletion first. */
export function deletedClipboardItems() {
  return [...items.values()]
    .filter((it) => it.deletedAt)
    .sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0));
}

export function getClipboardItem(id) { return items.get(id); }

export function getMonitorState() { return monitorState; }

/** Duration of the most recent capture→persistence write (ms), or null. */
export function getLastPersistMs() { return lastPersistMs; }

export function setMonitorState(st) {
  monitorState = { ...monitorState, ...st };
  emitState();
}

function ack(id) {
  ackQueue.push(id);
  clearTimeout(ackTimer);
  ackTimer = setTimeout(async () => {
    const batch = ackQueue;
    ackQueue = [];
    try { await window.tv.clipboardAck(batch); } catch { /* retried on next boot */ }
  }, 150);
}

/**
 * Handle one incoming capture from the monitor.
 * Privacy pipeline (SECURITY.md §47/§59): sensitive-skip → duplicate
 * policy → persist → size + time retention.
 */
export async function applyCapture(item) {
  try {
    const cbSettings = App.settings.clipboard || {};

    // Sensitive auto-skip: when enabled, flagged captures are deliberately
    // NOT persisted (user-configured; acked so the monitor drops them).
    if (cbSettings.autoClearSensitive && item.isSensitive) {
      ack(item.id);
      return;
    }

    const policy = cbSettings.duplicatePolicy || 'top';
    const action = duplicateAction([...items.values()], item.content, policy);
    const now = Date.now();

    if (action.action === 'skip') {
      // Move-to-top: bump the existing item's timestamp (last-used semantics).
      const existing = items.get(action.existingId);
      if (existing) {
        existing.updatedAt = now;
        await db.putClipboardItem(existing);
      }
      ack(item.id);
      emitChanged();
      return;
    }

    items.set(item.id, item);
    const t0 = performance.now();
    await db.putClipboardItem(item);
    lastPersistMs = performance.now() - t0;
    ack(item.id);

    // Retention: newest maxItems win (0 = unlimited) and time-based sweep
    // runs here; pinned/favorite are protected in both policies. Trashed
    // items don't consume the cap and are swept by the trash purge instead.
    const maxItems = cbSettings.maxItems ?? 0;
    const active = [...items.values()].filter((it) => !it.deletedAt);
    const remove = new Set(applyRetention(active, maxItems).remove);
    for (const id of applyTimeRetention(active, cbSettings.retentionDays ?? 0, now)) {
      remove.add(id);
    }
    if (remove.size) {
      const ids = [...remove];
      await db.deleteClipboardMany(ids);
      for (const id of ids) items.delete(id);
    }
    emitChanged();
  } catch (err) {
    // Do not ack on failure: the capture stays in the main-process queue and
    // is retried on next boot (no silent loss).
    console.error('Clipboard capture failed to persist:', err && err.message);
  }
}

/** Load persisted history + drain the monitor's pending-capture queue. */
export async function initClipboard() {
  const stored = await db.listClipboard().catch((err) => {
    console.error('Failed to load clipboard history:', err && err.message);
    return [];
  });
  for (const it of stored) items.set(it.id, it);

  // trashed items older than 30 days leave the store for good
  await purgeExpiredDeletedClipboard();

  // Captures that arrived while the renderer was busy/reloading.
  try {
    const pending = await window.tv.clipboardGetPending();
    for (const item of pending) await applyCapture(item);
  } catch { /* monitor may not be ready; pending persists */ }

  emitChanged();
}

/** Repair an imported clipboard record; returns null if hopeless. */
export function reviveClipboardItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.content !== 'string') return null;
  const now = Date.now();
  const item = buildClipboardItem({
    id: (typeof raw.id === 'string' && raw.id) || undefined,
    content: raw.content,
    createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : now,
    updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : now,
    isSensitive: !!raw.isSensitive,
    sensitiveKinds: Array.isArray(raw.sensitiveKinds) ? raw.sensitiveKinds : [],
    sourceApplication: typeof raw.sourceApplication === 'string' ? raw.sourceApplication : null,
  });
  item.contentType = typeof raw.contentType === 'string' ? raw.contentType : 'text';
  item.isFavorite = !!raw.isFavorite;
  item.isPinned = !!raw.isPinned;
  item.collections = Array.isArray(raw.collections)
    ? raw.collections.filter((c) => typeof c === 'string') : [];
  item.preview = typeof raw.preview === 'string' ? raw.preview : item.preview;
  // trashed items keep their trash state through backup/restore round-trips
  if (Number.isFinite(raw.deletedAt)) item.deletedAt = raw.deletedAt;
  return validateClipboardRecord(item).ok ? item : null;
}

/** Re-read the whole store into the cache (used after a backup restore). */
export async function reloadClipboardCache() {
  const stored = await db.listClipboard().catch(() => []);
  items.clear();
  for (const it of stored) items.set(it.id, it);
  emitChanged();
  return items.size;
}

export async function copyClipboardItem(id) {
  const it = items.get(id);
  if (!it) return false;
  // text copies as a string; images/files go back with their content type
  await window.tv.clipboardWrite(
    it.contentType && it.contentType !== 'text'
      ? { contentType: it.contentType, content: it.content }
      : it.content,
  );
  return true;
}

export async function toggleClipboardPin(id) {
  const it = items.get(id);
  if (!it) return;
  it.isPinned = !it.isPinned;
  await db.putClipboardItem(it);
  emitChanged();
}

export async function toggleClipboardFavorite(id) {
  const it = items.get(id);
  if (!it) return;
  it.isFavorite = !it.isFavorite;
  await db.putClipboardItem(it);
  emitChanged();
}

export async function deleteClipboardItem(id) {
  // soft delete: the row moves to the clipboard trash (purged after 30 days)
  const it = items.get(id);
  if (!it || it.deletedAt) return;
  it.deletedAt = Date.now();
  await db.putClipboardItem(it);
  emitChanged();
}

/** Bring a soft-deleted item back (undo path + trash view). */
export async function restoreClipboardItem(itemOrId) {
  const it = typeof itemOrId === 'string'
    ? items.get(itemOrId)
    : (items.get(itemOrId && itemOrId.id) || itemOrId);
  if (!it) return;
  delete it.deletedAt;
  it.updatedAt = Date.now();
  await db.putClipboardItem(it);
  items.set(it.id, it);
  emitChanged();
}

/** Hard-delete a trashed item forever. */
export async function purgeClipboardItemForever(id) {
  await db.deleteClipboardItem(id);
  items.delete(id);
  emitChanged();
}

const CLIPBOARD_TRASH_DAYS = 30;

/** Drop trashed items older than 30 days (runs at boot). */
export async function purgeExpiredDeletedClipboard() {
  const cutoff = Date.now() - CLIPBOARD_TRASH_DAYS * 86_400_000;
  const expired = [...items.values()].filter((it) => it.deletedAt && it.deletedAt < cutoff);
  for (const it of expired) {
    await db.deleteClipboardItem(it.id);
    items.delete(it.id);
  }
  if (expired.length) emitChanged();
  return expired.length;
}

export async function clearClipboardHistory() {
  // soft-delete everything active — recoverable from the clipboard trash
  const now = Date.now();
  const actives = clipboardItems();
  for (const it of actives) it.deletedAt = now;
  if (actives.length) await db.putClipboardItems(actives);
  emitChanged();
}

export async function setPaused(paused) {
  const res = await window.tv.clipboardSetPaused(paused);
  if (res && res.state) setMonitorState(res.state);
  return res;
}

export async function setMonitorEnabled(enabled) {
  const res = await window.tv.clipboardSetEnabled(enabled);
  if (res && res.state) setMonitorState(res.state);
  return res;
}

/** Private mode (session-only): captures are discarded while active. */
export async function setPrivateMode(privateMode) {
  const res = await window.tv.clipboardSetPrivate(privateMode);
  if (res && res.state) setMonitorState(res.state);
  return res;
}

/* ------------------ test/performance helpers (e2e only) ------------------ */

/** Bulk-seed synthetic items in one transaction (E2E perf measurement). */
export async function seedPerfItems(n = 10000) {
  const now = Date.now();
  const batch = [];
  for (let i = 0; i < n; i++) {
    batch.push(buildClipboardItem({
      id: 'perf-' + i,
      content: 'perf item ' + i + ' — متن شماره ' + i + ' https://example.com/' + i,
      createdAt: now - i,
      updatedAt: now - i,
      isPinned: i % 500 === 0,
      isFavorite: i % 750 === 0,
    }));
    batch[batch.length - 1].contentType = 'text';
  }
  await db.putClipboardItems(batch);
  for (const it of batch) items.set(it.id, it);
  emitChanged();
  return items.size;
}

/** Measure a full parsed-query scan over the cache (E2E perf measurement). */
export function searchPerf(query, runs = 20) {
  const q = parseQuery(query);
  const idToName = new Map(collectionList().map((c) => [c.id, c.name]));
  const samples = [];
  let hits = 0;
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    hits = 0;
    for (const it of items.values()) {
      if (matchClipboardItem(it, q, idToName, detectContentType)) hits++;
    }
    samples.push(performance.now() - t0);
  }
  samples.sort((a, b) => a - b);
  const p95 = samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.95))];
  return { p95, max: samples[samples.length - 1], avg: samples.reduce((a, b) => a + b, 0) / samples.length, hits, total: items.size };
}
