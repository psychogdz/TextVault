// Unified query parsing + matching for clipboard items and snippets
// (shared renderer/tests). Operators:
//   tag:name          — item must have a tag containing "name"
//   is:fav            — favorites only (alias: is:favorite, fav:)
//   is:pinned         — pinned only (alias: pinned:)
//   type:x            — content-type filter (clipboard items; url, json, …)
//   collection:name   — member of a collection whose name contains "name"
//   "multi word"      — exact phrase (case-insensitive substring)
//   -term / -"phrase" — exclude (negation)
//   re:pattern        — case-insensitive regex over content (invalid → literal)
//   after:2026-01-01  — created on/after a date (ISO date or full timestamp)
//   before:2026-06-30 — created on/before a date (inclusive end of day)
//   days:7            — created within the last 7 days
// Everything else is a free term matched against content/title/tags.
// Parsing is pure and unit-testable (DEVELOPMENT.md §17 — predictable search).

export const QUERY_TYPES = ['url', 'email', 'ip', 'path', 'json', 'code', 'markdown', 'command', 'text'];

const DAY = 86_400_000;

/** Tokenize keeping quoted phrases intact ("multi word"). */
function tokenize(raw) {
  const matches = String(raw).match(/"[^"]*"|\S+/g);
  return (matches || []).filter(Boolean);
}

function parseStamp(value) {
  const v = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}($|T)/.test(v)) return NaN;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : NaN;
}

export function parseQuery(raw = '') {
  const terms = [];
  const phrases = [];
  const negTerms = [];
  const negPhrases = [];
  const regexes = [];
  const tags = [];
  const types = [];
  const collections = [];
  let favOnly = false;
  let pinnedOnly = false;
  let after = null;
  let before = null;
  let days = null;

  for (const tok of tokenize(raw)) {
    let negated = false;
    let work = tok;
    if (work.startsWith('-') && work.length > 1) { negated = true; work = work.slice(1); }

    // quoted phrase (with optional -"…" form)
    if (work.startsWith('"') && work.endsWith('"') && work.length >= 2) {
      const phrase = work.slice(1, -1).trim().toLowerCase();
      if (!phrase) continue;
      if (negated) negPhrases.push(phrase);
      else phrases.push(phrase);
      continue;
    }

    const lower = work.toLowerCase();
    if (lower.startsWith('tag:')) {
      const t = work.slice(4).trim();
      if (t) tags.push(t.toLowerCase());
    } else if (lower.startsWith('type:')) {
      const t = work.slice(5).trim().toLowerCase();
      if (t) types.push(t);
    } else if (lower.startsWith('collection:')) {
      const c = work.slice(11).trim().toLowerCase();
      if (c) collections.push(c);
    } else if (lower.startsWith('re:')) {
      const pattern = work.slice(3).trim();
      if (!pattern) continue;
      try {
        regexes.push(new RegExp(pattern, 'i'));
      } catch {
        // invalid regex degrades to a literal term — search never throws
        (negated ? negTerms : terms).push(lower.slice(3));
      }
    } else if (lower.startsWith('after:')) {
      const t = parseStamp(work.slice(6));
      if (Number.isFinite(t)) after = t;
    } else if (lower.startsWith('before:')) {
      const t = parseStamp(work.slice(7));
      if (Number.isFinite(t)) before = t;
    } else if (lower.startsWith('days:')) {
      const n = Number(work.slice(5));
      if (Number.isFinite(n) && n > 0) days = n;
    } else if (lower === 'is:fav' || lower === 'is:favorite' || lower === 'fav:') {
      favOnly = true;
    } else if (lower === 'is:pinned' || lower === 'pinned:') {
      pinnedOnly = true;
    } else if (negated) {
      negTerms.push(lower);
    } else {
      terms.push(lower);
    }
  }
  return {
    terms, phrases, negTerms, negPhrases, regexes,
    tags, types, collections, favOnly, pinnedOnly, after, before, days,
    empty: terms.length === 0 && phrases.length === 0 && tags.length === 0
      && types.length === 0 && collections.length === 0 && regexes.length === 0
      && !favOnly && !pinnedOnly && after === null && before === null && days === null,
  };
}

function hasTag(item, tagLower) {
  return (item.tags || []).some((t) => t.toLowerCase().includes(tagLower));
}

function inCollection(item, nameLower, idToName) {
  return (item.collections || []).some((id) => {
    const name = idToName.get(id);
    return name && name.toLowerCase().includes(nameLower);
  });
}

/** Free-text half of a match: positive terms/phrases/regexes in, negatives out. */
function freeMatch(haystackLower, q) {
  for (const term of q.terms) if (!haystackLower.includes(term)) return false;
  for (const phrase of q.phrases) if (!haystackLower.includes(phrase)) return false;
  for (const re of q.regexes) if (!re.test(haystackLower)) return false;
  for (const term of q.negTerms) if (haystackLower.includes(term)) return false;
  for (const phrase of q.negPhrases) if (haystackLower.includes(phrase)) return false;
  return true;
}

/** Time half of a match: after:/before:/days: against the record's createdAt. */
function timeMatch(item, q, now = Date.now()) {
  const created = Number(item.createdAt) || Number(item.updatedAt) || 0;
  if (q.after !== null && created < q.after) return false;
  if (q.before !== null && created > q.before + DAY - 1) return false; // inclusive end of day
  if (q.days !== null && created < now - q.days * DAY) return false;
  return true;
}

/**
 * Match a clipboard item against a parsed query.
 * @param {object} item  clipboard record (content, tags, collections, isPinned, isFavorite, contentType, createdAt)
 * @param {object} q     parseQuery result
 * @param {Map<string,string>} idToName  collection id → name (for collection: filters)
 * @param {string|null} forcedType  content type when already computed (else detected lazily via cb)
 */
export function matchClipboardItem(item, q, idToName = new Map(), detectType = null, now = Date.now()) {
  if (q.favOnly && !item.isFavorite) return false;
  if (q.pinnedOnly && !item.isPinned) return false;
  if (!timeMatch(item, q, now)) return false;
  for (const t of q.tags) if (!hasTag(item, t)) return false;
  for (const c of q.collections) if (!inCollection(item, c, idToName)) return false;
  if (q.types.length) {
    const type = item.contentType && item.contentType !== 'text'
      ? item.contentType
      : (detectType ? detectType(item.content || '') : 'text');
    if (!q.types.includes(type)) return false;
  }
  return freeMatch((item.content || '').toLowerCase(), q);
}

/** Match a snippet (title + content + tags + collections). */
export function matchSnippet(snippet, q, idToName = new Map(), now = Date.now()) {
  if (q.favOnly && !snippet.isFavorite) return false;
  if (q.pinnedOnly) return false; // snippets have no pin state
  if (q.types.length) return false; // type filters don't apply to snippets
  if (!timeMatch(snippet, q, now)) return false;
  for (const t of q.tags) if (!hasTag(snippet, t)) return false;
  for (const c of q.collections) if (!inCollection(snippet, c, idToName)) return false;
  const haystack = `${snippet.title || ''}\n${snippet.content || ''}`.toLowerCase();
  return freeMatch(haystack, q);
}
