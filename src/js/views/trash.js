// Trash: two sections behind tabs — deleted TEXTS (restore / purge / empty)
// and deleted CLIPBOARD items (soft-deleted, restorable for 30 days).
import { App } from '../state.js';
import {
  deletedClipboardItems, restoreClipboardItem, purgeClipboardItemForever,
} from '../core/clipboard.js';
import { icon, emptyArt } from '../ui/icons.js';
import { toast, confirmDialog, timeAgo, formatNumber } from '../ui/components.js';
import { escapeHtml } from '../../../shared/snippets.mjs';
import { t } from '../../../shared/i18n.mjs';

const els = {};
let tab = 'texts'; // 'texts' | 'clipboard'

export function initTrash() {
  els.view = document.getElementById('view-trash');
  els.list = document.getElementById('trash-list');
  els.empty = document.getElementById('trash-empty');
  els.emptyBtn = document.getElementById('btn-empty-trash');
  els.tabTexts = document.getElementById('trash-tab-texts');
  els.tabClipboard = document.getElementById('trash-tab-clipboard');

  const setTab = (next) => {
    tab = next;
    els.tabTexts.classList.toggle('active', tab === 'texts');
    els.tabClipboard.classList.toggle('active', tab === 'clipboard');
    els.tabTexts.setAttribute('aria-selected', tab === 'texts' ? 'true' : 'false');
    els.tabClipboard.setAttribute('aria-selected', tab === 'clipboard' ? 'true' : 'false');
    refresh();
  };
  els.tabTexts.addEventListener('click', () => setTab('texts'));
  els.tabClipboard.addEventListener('click', () => setTab('clipboard'));

  els.emptyBtn.addEventListener('click', async () => {
    if (tab === 'clipboard') {
      const items = deletedClipboardItems();
      if (!items.length) return;
      const ok = await confirmDialog({
        title: t('trash.empty.title'),
        message: t('trash.empty.purge', { n: items.length, items: t('clip.trashChip') }),
        confirmText: t('trash.deleteForever'),
        danger: true,
      });
      if (!ok) return;
      for (const it of items) await purgeClipboardItemForever(it.id);
      toast(t('trash.deleted', { n: items.length, items: t('clip.trashChip') }));
      return;
    }
    const n = App.trashedEntries().length;
    if (!n) return;
    const ok = await confirmDialog({
      title: t('trash.empty.title'),
      message: t('trash.empty.purge', { n, items: t('texts') }),
      confirmText: t('trash.deleteForever'),
      danger: true,
    });
    if (!ok) return;
    const count = await App.emptyTrash();
    toast(t('trash.deleted', { n: count, items: t('texts') }));
  });

  App.on('entries-changed', refresh);
  App.on('clipboard-changed', () => { if (tab === 'clipboard') refresh(); });
}

export function refresh() {
  if (tab === 'clipboard') return refreshClipboardTrash();
  return refreshTextsTrash();
}

/* ---------------- texts (entries) ---------------- */

function refreshTextsTrash() {
  const items = App.trashedEntries().sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0));
  els.emptyBtn.classList.toggle('hidden', items.length === 0);
  els.emptyBtn.querySelector('span:not(.btn-icon)').textContent = t('trash.emptyBtn');

  if (!items.length) {
    renderEmpty('trash', t('trash.empty'), t('trash.empty.body'));
    return;
  }
  els.empty.classList.add('hidden');

  els.list.innerHTML = '';
  for (const entry of items) {
    const row = document.createElement('div');
    row.className = 'trash-row';
    row.innerHTML = `
      <div class="trash-main">
        <div class="trash-title"></div>
        <div class="trash-sub"></div>
      </div>
      <span class="trash-deleted">${t('trash.deletedAgo', { time: timeAgo(entry.deletedAt) })}</span>
      <div class="trash-actions">
        <button class="btn btn-ghost btn-sm" data-act="restore">${icon('restore', 14)} ${t('trash.restore')}</button>
        <button class="btn btn-ghost-danger btn-sm" data-act="purge">${icon('trash', 14)} ${t('trash.deleteForever')}</button>
      </div>`;
    row.querySelector('.trash-title').textContent = App.titleOf(entry);
    row.querySelector('.trash-sub').textContent =
      `${formatNumber(entry.stats?.chars ?? 0)} ${t('chars')} • ${formatNumber(entry.stats?.lines ?? 0)} ${t('lines')} • ${t('trash.metaModified', { time: timeAgo(entry.updatedAt) })}`;
    row.querySelector('[data-act="restore"]').addEventListener('click', async () => {
      await App.restoreEntry(entry.id);
      toast(t('trash.restoreOne'), {
        action: { label: t('qc.open'), onClick: () => App.openEditor(entry.id) },
      });
    });
    row.querySelector('[data-act="purge"]').addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: t('trash.delForeverTitle'),
        message: t('trash.delForeverBody'),
        confirmText: t('trash.deleteForever'),
        danger: true,
      });
      if (!ok) return;
      await App.purgeEntry(entry.id);
      toast(t('trash.purgeToast'), { type: 'info' });
    });
    els.list.appendChild(row);
  }
}

/* ---------------- clipboard (soft-deleted items) ---------------- */

function clipboardPreview(it) {
  if (it.contentType === 'image') {
    return `<img class="clip-thumb" alt="" src="${it.content}">`;
  }
  if (it.contentType === 'files') {
    let names = '';
    try { names = JSON.parse(it.content).map((p) => p.split(/[\\/]/).pop()).join(', '); } catch { names = ''; }
    return `<span class="clip-files">${escapeHtml(names || it.preview || '')}</span>`;
  }
  return `<span>${escapeHtml(it.isSensitive ? t('clip.masked') : (it.preview || it.content).slice(0, 200))}</span>`;
}

function refreshClipboardTrash() {
  const items = deletedClipboardItems();
  els.emptyBtn.classList.toggle('hidden', items.length === 0);
  els.emptyBtn.querySelector('span:not(.btn-icon)').textContent = t('clip.trashChip');

  if (!items.length) {
    renderEmpty('trash', t('clip.trashEmpty.title'), t('clip.trashEmpty.body'));
    return;
  }
  els.empty.classList.add('hidden');

  els.list.innerHTML = '';
  for (const it of items) {
    const row = document.createElement('div');
    row.className = 'trash-row trash-row-clip';
    row.innerHTML = `
      <div class="trash-main">
        <div class="trash-sub clip-preview"></div>
        <div class="trash-sub">${it.contentType !== 'text' ? `${it.contentType} • ` : ''}${timeAgo(it.deletedAt)}</div>
      </div>
      <div class="trash-actions">
        <button class="btn btn-ghost btn-sm" data-act="restore">${icon('restore', 14)} ${t('trash.restore')}</button>
        <button class="btn btn-ghost-danger btn-sm" data-act="purge">${icon('trash', 14)} ${t('trash.deleteForever')}</button>
      </div>`;
    row.querySelector('.clip-preview').innerHTML = clipboardPreview(it);
    row.querySelector('[data-act="restore"]').addEventListener('click', async () => {
      await restoreClipboardItem(it.id);
      toast(t('clip.restored'));
    });
    row.querySelector('[data-act="purge"]').addEventListener('click', async (e) => {
      e.stopPropagation();
      await purgeClipboardItemForever(it.id);
      toast(t('clip.purged'), { type: 'info' });
    });
    els.list.appendChild(row);
  }
}

function renderEmpty(art, title, body) {
  els.list.innerHTML = '';
  els.empty.innerHTML = `
    <div class="empty-art">${emptyArt(art)}</div>
    <h3>${title}</h3>
    <p>${body}</p>`;
  els.empty.classList.remove('hidden');
}
