'use strict';

// Clipboard engine (main process): monitors the system clipboard, tags
// captures (sensitive-content flags, timestamps), and hands them to the
// renderer for policy + persistence. The renderer's IndexedDB remains the
// single canonical store; this module keeps only UNACKNOWLEDGED captures in
// memory so nothing is lost while the renderer is busy or reloading.
//
// Privacy: capture is local-only. Nothing is logged except non-sensitive
// metadata (sizes, counts, flags) — never the clipboard text itself.

const crypto = require('node:crypto');
const { clipboard } = require('electron');
const { sendToMain } = require('./window');
const { refreshTray } = require('./tray');
const { EMITTED } = require('../ipc/channels');

// Poll interval tradeoff (documented): without native clipboard hooks,
// changes made faster than one poll collapse to the latest content.
// 300 ms keeps detection responsive at negligible cost (readText is ~µs).
const POLL_MS = 300;
const MAX_PENDING = 200;

const state = {
  enabled: true,      // master switch (mirrors settings; renderer corrects on boot)
  paused: false,      // temporary pause
  private: false,     // private mode: clipboard is read (state tracked) but captures are discarded
  lastText: null,     // last clipboard text seen by the monitor
  lastFiles: null,    // last file drop-list signature (paths joined by \n)
  lastImageHash: null, // last clipboard image hash (sha256 of the PNG bytes)
  lastCaptureAt: 0,
  skipped: 0,         // captures skipped (oversized/invalid/private)
  pending: new Map(), // id -> item awaiting renderer persistence ack
  timer: null,
  sensitive: null,    // shared/sensitive.mjs (loaded async — ESM)
  policy: null,       // shared/clipboard-policy.mjs (loaded async — ESM)
};

async function loadSharedModules() {
  if (!state.sensitive) {
    state.sensitive = await import('../../shared/sensitive.mjs');
  }
  if (!state.policy) {
    state.policy = await import('../../shared/clipboard-policy.mjs');
  }
}

function getState() {
  return {
    enabled: state.enabled,
    paused: state.paused,
    private: state.private,
    lastCaptureAt: state.lastCaptureAt,
    skipped: state.skipped,
    pending: state.pending.size,
  };
}

function notifyState() {
  sendToMain(EMITTED.CLIPBOARD_STATE_CHANGED, getState());
  try {
    refreshTray(getState());
  } catch { /* tray unavailable (e.g., headless) — never break capture */ }
}

function setPaused(paused) {
  state.paused = !!paused;
  notifyState();
}

function setPrivate(privateMode) {
  state.private = !!privateMode;
  notifyState();
}

function setEnabled(enabled) {
  state.enabled = !!enabled;
  notifyState();
}

// One in-flight clipboard read at a time — Electron 44 moved the whole
// clipboard module to the W3C async model (read() → ClipboardItem[] with
// MIME payloads); overlapping interval ticks must not interleave.
let readingClipboard = false;

/* ---------- multi-format readers (files → image → text priority) ---------- */

function decodePathBuffer(buf) {
  // Explorer writes ANSI or UTF-16LE NUL-separated path lists. UTF-8 decoding
  // of UTF-16 data leaves a NUL between every char — detect and re-decode.
  let s = buf.toString('utf8');
  if (s.includes('\u0000') && buf.length % 2 === 0) s = buf.toString('utf16le');
  // eslint-disable-next-line no-control-regex -- NUL is the drop-list separator
  return s.replace(/\u0000+$/, '').split('\u0000').map((p) => p.trim()).filter(Boolean);
}

async function readPathsFromItem(item, formatType) {
  try {
    const blob = await item.getType(formatType);
    const buf = Buffer.from(await blob.arrayBuffer());
    const paths = decodePathBuffer(buf);
    return paths.length ? paths : null;
  } catch {
    return null; // format vanished between read() and getType() — next tick
  }
}

function pngDimensions(buf) {
  // PNG IHDR: width/height live at fixed offsets 16/20
  try {
    if (buf.length > 24 && buf[0] === 0x89 && buf[1] === 0x50) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
  } catch { /* fall through */ }
  return null;
}

async function readImagePayload(item, imgType) {
  try {
    const blob = await item.getType(imgType);
    const buf = Buffer.from(await blob.arrayBuffer());
    const hash = crypto.createHash('sha256').update(buf).digest('hex');
    if (buf.length > state.policy.CLIPBOARD_IMAGE_LIMIT) {
      // oversized: remember the hash so we skip it once, not every poll
      if (state.lastImageHash !== hash) {
        state.lastImageHash = hash;
        state.skipped += 1;
        notifyState();
      }
      return null;
    }
    const mime = imgType === 'image/png' ? 'image/png' : imgType;
    let preview = '[image]';
    if (mime === 'image/png') {
      const dim = pngDimensions(buf);
      if (dim) preview = `[image ${dim.width}×${dim.height}]`;
    }
    return {
      dataUrl: `data:${mime};base64,${buf.toString('base64')}`,
      hash,
      preview,
    };
  } catch {
    return null;
  }
}

/** Queue a capture for the renderer (pending bound + ack handshake). */
function queueCapture(item) {
  if (state.pending.size >= MAX_PENDING) {
    const oldest = state.pending.keys().next().value;
    state.pending.delete(oldest);
    state.skipped += 1;
  }
  state.pending.set(item.id, item);
  state.lastCaptureAt = item.createdAt;
  sendToMain(EMITTED.CLIPBOARD_CAPTURED, item);
  notifyState();
}

function captureFiles(paths, now) {
  const content = JSON.stringify(paths);
  if (content.length > state.policy.CLIPBOARD_CONTENT_LIMIT) {
    state.skipped += 1;
    notifyState();
    return;
  }
  const det = state.sensitive.detectSensitive(paths.join('\n'));
  queueCapture(state.policy.buildClipboardItem({
    id: crypto.randomUUID(),
    content,
    contentType: 'files',
    preview: paths.map((p) => p.split(/[\\/]/).pop()).join(', ').slice(0, 200),
    createdAt: now,
    updatedAt: now,
    isSensitive: det.sensitive,
    sensitiveKinds: det.kinds,
    sourceApplication: null,
  }));
}

function captureImage(img, now) {
  queueCapture(state.policy.buildClipboardItem({
    id: crypto.randomUUID(),
    content: img.dataUrl,
    contentType: 'image',
    preview: img.preview,
    createdAt: now,
    updatedAt: now,
    isSensitive: false, // pixel data is not run through text detection
    sensitiveKinds: [],
    sourceApplication: null,
  }));
}

/** One monitor tick: detect clipboard changes and emit a capture. */
async function tick() {
  if (readingClipboard || !state.enabled || state.paused) return;
  readingClipboard = true;
  try {
    const now = Date.now();
    let items;
    try {
      items = await clipboard.read(); // Electron 44: W3C async clipboard
    } catch {
      return; // clipboard temporarily unavailable — try again next tick
    }
    const item = items && items[0];
    if (!item || !Array.isArray(item.types) || item.types.length === 0) return;
    const types = item.types;

    // 1. files — raw OS drop-list formats (FileName = single, FileNameW = multi)
    const fileFmt = types.find((t) => /osclipboard;format="FileNameW?"/.test(t));
    if (fileFmt) {
      const paths = await readPathsFromItem(item, fileFmt);
      const sig = paths ? paths.join('\n') : null;
      if (sig && sig === state.lastFiles) return; // unchanged — captured before
      state.lastFiles = sig;
      state.lastText = null;
      state.lastImageHash = null;
      if (sig) {
        if (state.private) { state.skipped += 1; notifyState(); return; }
        captureFiles(paths, now);
      }
      return; // a file copy also carries text/uri-list — never capture it as text
    }

    // 2. image
    const imgType = types.find((t) => t.startsWith('image/'));
    if (imgType) {
      const img = await readImagePayload(item, imgType);
      state.lastText = null;
      state.lastFiles = null;
      if (img && img.hash !== state.lastImageHash) {
        // capture ONLY when the image actually changed — an unchanged
        // screenshot must not loop-capture on every poll (v2.3.1 regression)
        state.lastImageHash = img.hash;
        if (state.private) { state.skipped += 1; notifyState(); return; }
        captureImage(img, now);
      }
      return;
    }

    // 3. text
    if (!types.includes('text/plain')) return;
    let text = '';
    try {
      const blob = await item.getType('text/plain');
      text = await blob.text();
    } catch {
      return;
    }
    if (typeof text !== 'string' || text.length === 0) return;
    if (text === state.lastText) return;

    state.lastText = text;
    state.lastFiles = null;
    state.lastImageHash = null;

    // Private mode (SECURITY.md §47): clipboard state is tracked but content
    // is deliberately discarded — nothing is persisted while it is active.
    if (state.private) {
      state.skipped += 1;
      notifyState();
      return;
    }

    if (text.length > state.policy.CLIPBOARD_CONTENT_LIMIT) {
      state.skipped += 1; // oversized capture: skipped safely, never truncated
      notifyState();
      return;
    }

    const det = state.sensitive.detectSensitive(text);
    queueCapture(state.policy.buildClipboardItem({
      id: crypto.randomUUID(),
      content: text,
      createdAt: now,
      updatedAt: now,
      isSensitive: det.sensitive,
      sensitiveKinds: det.kinds,
      sourceApplication: null, // not available without native modules (documented)
    }));
  } finally {
    readingClipboard = false;
  }
}

function startMonitor() {
  if (state.timer) return;
  loadSharedModules().then(() => {
    // Initialize lastText without capturing pre-existing clipboard content
    // at boot? No — capturing on boot is desired: the content a user had on
    // their clipboard when launching TextVault is exactly what they want saved.
    state.timer = setInterval(tick, POLL_MS);
    tick();
  });
}

function stopMonitor() {
  if (state.timer) {
    clearInterval(state.timer);
    state.timer = null;
  }
}

/** Renderer acks captures after persisting them. */
function ackCaptured(ids) {
  for (const id of ids) state.pending.delete(id);
}

function getPending() {
  return [...state.pending.values()];
}

module.exports = {
  startMonitor,
  stopMonitor,
  getState,
  setPaused,
  setPrivate,
  setEnabled,
  ackCaptured,
  getPending,
  POLL_MS,
};
