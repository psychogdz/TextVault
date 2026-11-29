# Changelog

All notable changes to TextVault are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/) and the project adheres to
[Semantic Versioning](https://semver.org/).

## [2.3.3] — 2026-11-30

### Changed

- The About card tagline is now "**TextVault — Made with Love by
  [PsychoGDZ](https://github.com/psychogdz)**", with the name linking to the
  author's GitHub profile (links inside the sandboxed page open through the
  validated external-URL channel).

## [2.3.2] — 2026-11-29

### Fixed

- **Image capture loop** — an unchanged screenshot was re-captured on every
  300 ms poll (the rewritten Electron 44 capture tick had lost its hash
  guard). Images are now captured only when they actually change.
- **Trash survives backups** — trashed clipboard items are now included in
  backup exports and keep their trash state through import/restore (texts
  already did). Losing the trash in a backup would have broken the 30-day
  recovery promise.

### Changed

- The clipboard trash lives in the **Trash section** behind two tabs —
  "Deleted Texts" / "Deleted Clipboard" — instead of a chip inside the
  Clipboard view; per-item restore/delete-forever and an Empty button that
  follows the active tab.

## [2.3.1] — 2026-11-29

### Fixed

- **Backup switches actually toggle** — the "Include clipboard history" and
  "Automatic backup" switches now visibly flip (they previously only updated
  an accessibility attribute, not the visual `.on` state).
- **One clipboard-backup setting rules both paths** — the include-clipboard
  toggle is persisted and gates the scheduled auto backup too: clipboard
  history goes into automatic backups only when the toggle is on.
- **Settings layout** — the column is centered (no longer glued to one edge),
  cards are softer with shadows and roomier rows; switches animate correctly
  in RTL.
- **Search no longer looms over the editor** — while editing, the topbar
  (search + view filters) hides; the editor has its own Find & Replace.

### Changed

- Quick Clipboard launcher: a short grace period after every show keeps a
  delayed focus hand-off under load from instantly dismissing it.
- E2E: window-restore transitions are retried (Windows can swallow the first
  one under load).

## [2.3.0] — 2026-11-29

### Added

- **Image and file clipboard support** — screenshots and copied pictures are
  captured as thumbnails (up to 5 MB per capture) and file copies keep their
  path list; both render in the clipboard view and the Quick Clipboard
  launcher, and copying them back restores the real image / file drop-list.
- **Window size & position persistence** — the main window reopens exactly
  where you left it (with display-fit checks and maximized-state restore).
- **First-run welcome screen** — a one-time language pick (English / فارسی)
  persisted with the rest of the settings.
- **Advanced search** — quoted `"exact phrases"`, `-negation`, case-insensitive
  `re:regex`, and date filters `after:` / `before:` / `days:N` alongside the
  existing tag:/type:/collection:/is: operators (search never throws on an
  invalid regex — it degrades to a literal term).
- **Markdown preview in the editor** — an eye-toggle replaces the editing
  surface with a sanitized live preview (headings, emphasis, lists, fenced
  code, quotes, links). Every source character is HTML-escaped first and links
  are restricted to http(s)/mailto, so the preview cannot inject markup.
- **Scheduled auto backup** — Settings → Backup: daily/weekly full-library
  JSON backups into a folder chosen via the native dialog (main-process
  allowlist; keeps the newest 10 and prunes older ones).
- **E2E suite in CI** — the 195-check real-app suite now runs on GitHub
  Actions for every push/PR alongside lint + unit + IPC tests.
- **Code signing support** — set `TEXTVAULT_SIGN_PFX` +
  `TEXTVAULT_SIGN_PASSWORD` (optionally `TEXTVAULT_SIGNTOOL`,
  `TEXTVAULT_SIGN_TS`) when packaging and both the portable exe and the
  installer are Authenticode-signed; without them the build stays unsigned.

## [2.2.1] — 2026-11-29

### Added

- **New app logo** — a vault-dial-and-keyhole mark on a dark tile, matching the
  app's accent palette. Used in the sidebar brand, the tray icon, and the
  installer/exe icon (`test/make-icon.cjs` regenerates all sizes).

### Changed

- **No in-app auto-update** (product decision): the electron-updater machinery
  and its dependency are removed. Settings → About now offers an "Open
  releases" button that opens the GitHub releases page — new versions are
  downloaded and installed manually.
- **Quick Clipboard launcher: sensitive rows reveal on hover** — masked
  (password-like) items now materialize their content slowly over ~2 seconds
  when the mouse rests on them (blur + fade), so you can read what a row holds
  before clicking to copy. Without hover they stay masked as before.
- **Windows-style back / forward navigation** — new Back/Forward buttons in
  the topbar work alongside the mouse's side buttons (XButton1/XButton2) and
  Alt+←/→, with a per-destination history (dashboard destinations like a tag
  or Favorites are restored as left).
- **Bigger brand mark** in the sidebar (46px tile, 30px glyph) so the new logo
  is clearly visible; the About tagline sits on one line — "Made with Love"
  (no emoji step) next to the bidi support note.

### Fixed

- Portable builds bundle **every** runtime dependency from package.json
  instead of a hardcoded list — the v2.2.0 portable zip crashed at startup
  because `electron-updater` was not copied in.

## [2.2.0] — 2026-11-28

### Added

- **Auto-update** (electron-updater, GitHub Releases feed): Settings → About
  gets a "Check for updates" control with live status; updates download in the
  background and install on quit. Dev/unpackaged runs never touch the network.
- **Backups can exclude clipboard history** — a new toggle in Settings → Backup
  (default: included). Restoring a backup that contains no clipboard records
  never wipes the live clipboard history.
- **GitHub Actions CI** (`.github/workflows/ci.yml`): lint + full test suite
  (syntax, unit, IPC) on every push and pull request.
- **ESLint 9** with a flat config tuned per environment (electron / renderer /
  shared / tests); `npm run lint` runs before every `npm test`. Linting the
  codebase caught and fixed two real latent bugs (see Fixed).
- **MIT LICENSE file** (package.json already declared MIT; the file was missing).
- **CHANGELOG.md + CONTRIBUTING.md**.
- **Settings → Keyboard Shortcuts** documents the Quick Clipboard launcher keys
  (Ctrl+Shift+V, ↑/↓, Enter, Esc); the About card's Persian/English tagline
  renders with proper bidirectional balance (the ❤️ is direction-isolated).
- Clipboard history retention can now be set to **Unlimited** (0) in Settings —
  every capture is kept until you delete it. The default for new installs is
  Unlimited.

### Changed

- **Sidebar grouping:** navigation is organized into *Library* (All Texts,
  Favorites, Recently Used, Collections, Snippets) and *Quick Access*
  (Clipboard, Trash) — All Texts is now the first item, so the clipboard view
  can no longer be opened by accident.
- **Quick Clipboard launcher (Ctrl+Shift+V) overhaul:**
  - Fixed keyboard input after re-shows: window focus alone no longer left the
    page without a focused element (Esc/arrows/search were dead; only mouse
    worked). DOM focus is restored on every show, and keys are handled at
    document level.
  - Esc closes, ↑/↓ navigate with wrap-around, Enter copies the selection;
    the list shows up to 50 items with scrolling (was 8), and the window is
    taller (640×560).
  - Losing focus now dismisses the launcher (standard launcher behavior).
  - Search restyled to match the main app's searchbox (focus ring, accent
    icon, placeholder color).
- Retention clamp widened from 10..50000 to 0..50000 (0 = unlimited).

### Fixed

- **Wrong message in the "Empty Trash" confirmation** — a duplicate i18n key
  (`trash.empty.body` defined twice) silently overwrote the permanent-delete
  warning with the recoverable-trash text; the destructive confirmation now
  uses its own key (`trash.empty.purge`).
- **`toastError` ReferenceError** — the clipboard and snippets views called
  `toastError` without importing it, so the "open URL failed" path would
  crash if it ever ran.
- **IndexedDB durability** — write operations resolved on request success
  instead of transaction commit, so a failed commit (e.g. quota) was reported
  as success; aborted transactions without a request error could leave
  promises pending forever. Writes now resolve on `complete` and reject on
  `abort`.

## [2.1.0] — 2026-09-05

### Changed

- Editor RTL/LTR: the direction control changes the actual text direction
  (previously per-paragraph auto-detection overrode the explicit choice).
  Mixed Persian/English content stays correct; stored text is never modified.
- Five distinct UI modes in Settings → Appearance → UI Style: Classic, Compact,
  Glass, Focus and Power User — applied live and persisted.
- All 16 text tools audited and locked to their labels with an executable
  contract table and real menu-path E2E coverage.
- Theme and UI mode re-applied after settings load so both survive restart.
- Responsive polish: quick-capture placeholder wraps; card previews clamp to
  whole lines.

## [2.0.0] — 2026-09-04

### Fixed

- Double-clicking the tray icon restores and focuses the window.
- Sort control always shows the active sort after restart.
- Navigating to All Texts / Favorites / Recently Used (or a tag) no longer
  keeps a stale search filter from the previous context.
- Clicking the tag you are already in keeps that tag's filtered view.

## [1.0.0] — 2026-09-05

### Added

- Initial release: clipboard history with duplicate policies, sensitive
  content masking, private mode; texts with tags, colors, favorites, trash and
  undo; collections and snippets; TXT/DOCX/PDF export; JSON backup/merge;
  Quick Clipboard launcher; system tray; Persian/English UI with structural
  bidirectional text handling.
