// Minimal, dependency-free markdown → HTML renderer for the editor preview.
// SECURITY MODEL: every character of the source is HTML-escaped FIRST; the
// renderer then re-introduces only tags it generates itself. Links are limited
// to http(s)/mailto; everything else renders as plain text. No raw HTML ever
// passes through, so the preview can never inject script or markup.
// Pure + unit-testable (shared, no DOM).

import { escapeHtml } from './snippets.mjs';

const LINK_RE = /\[([^\]]+)\]\(([^)\s]+)\)/g;

function safeHref(href) {
  const h = href.trim();
  return /^(https?:\/\/|mailto:)/i.test(h) ? h : null;
}

function inline(text) {
  let s = text;
  // links: [label](href) — http(s)/mailto only; unsafe hrefs render as text
  s = s.replace(LINK_RE, (m, label, href) => {
    const url = safeHref(href);
    if (!url) return m;
    const attr = url.replace(/"/g, '%22');
    return `<a href="${attr}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  return s;
}

/**
 * Render a markdown subset: headings, bold/italic/inline-code, fenced code
 * blocks, lists, blockquotes, hr, and paragraphs (single newline = <br>).
 * @param {string} src raw markdown text
 * @returns {string} safe HTML
 */
export function renderMarkdown(src = '') {
  const lines = String(src).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let inCode = false;
  let codeLines = [];
  let listType = null; // 'ul' | 'ol'
  let quoteOpen = false;

  const closeList = () => { if (listType) { out.push(`</${listType}>`); listType = null; } };
  const closeQuote = () => { if (quoteOpen) { out.push('</blockquote>'); quoteOpen = false; } };
  const para = [];

  const flushPara = () => {
    if (para.length) {
      out.push(`<p>${inline(escapeHtml(para.join('\n'))).replace(/\n/g, '<br>')}</p>`);
      para.length = 0;
    }
  };

  for (const raw of lines) {
    if (/^```/.test(raw.trim())) {
      flushPara(); closeList(); closeQuote();
      if (inCode) {
        out.push(`<pre><code>${codeLines.join('\n')}</code></pre>`);
        codeLines = [];
        inCode = false;
      } else {
        inCode = true;
      }
      continue;
    }
    if (inCode) { codeLines.push(escapeHtml(raw)); continue; }

    const line = raw.trimEnd();
    if (!line.trim()) { flushPara(); closeList(); closeQuote(); continue; }

    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      flushPara(); closeList(); closeQuote();
      const level = h[1].length;
      out.push(`<h${level}>${inline(escapeHtml(h[2]))}</h${level}>`);
      continue;
    }
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      flushPara(); closeList(); closeQuote();
      out.push('<hr>');
      continue;
    }
    const quote = line.match(/^>\s?(.*)$/);
    if (quote) {
      flushPara(); closeList();
      if (!quoteOpen) { out.push('<blockquote>'); quoteOpen = true; }
      out.push(`<p>${inline(escapeHtml(quote[1]))}</p>`);
      continue;
    }
    const ul = line.match(/^\s*[-*+]\s+(.*)$/);
    if (ul) {
      flushPara(); closeQuote();
      if (listType !== 'ul') { closeList(); out.push('<ul>'); listType = 'ul'; }
      out.push(`<li>${inline(escapeHtml(ul[1]))}</li>`);
      continue;
    }
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (ol) {
      flushPara(); closeQuote();
      if (listType !== 'ol') { closeList(); out.push('<ol>'); listType = 'ol'; }
      out.push(`<li>${inline(escapeHtml(ol[1]))}</li>`);
      continue;
    }
    closeList(); closeQuote();
    para.push(line);
  }
  if (inCode) out.push(`<pre><code>${codeLines.join('\n')}</code></pre>`);
  flushPara(); closeList(); closeQuote();
  return out.join('\n');
}
