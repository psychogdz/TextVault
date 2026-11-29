# TextVault

<p align="center">
  <img src="src/assets/icons/FTextVault.png" width="128" alt="TextVault logo">
</p>

A privacy-first desktop **clipboard manager & text workspace** for Windows. TextVault watches your clipboard, keeps everything **local**, and makes text instantly searchable, organized and exportable — with **first-class Persian + English bidirectional support**.

![TextVault](test-output/dashboard.png)

## Download

Grab the latest build from [**GitHub Releases**](https://github.com/psychogdz/TextVault/releases/latest):

| Package | File |
|---|---|
| **Installer** | `TextVault-Setup.exe` — per-user install, no admin required, Start Menu shortcut, clean uninstall |
| **Portable** | `TextVault-Portable.zip` — extract anywhere, double-click `TextVault.exe` |

Requirements: Windows 10/11 (64-bit). Everything ships self-contained — no Node.js needed.

## Features

- **Clipboard history** — automatic local capture of text, **images** and **copied files**, with duplicate handling, pinned/favorite protection and configurable retention (unlimited by default).
- **Quick Clipboard launcher** — `Ctrl+Shift+V` opens a Spotlight-style popup: search your history, ↑/↓ to navigate, Enter to copy. Sensitive items stay masked until you hover.
- **Texts & editor** — tags, color labels, favorites, autosave with crash-safe drafts, find & replace, **markdown preview**, 16 Persian/Unicode-safe text tools.
- **Advanced search** — free text plus `"exact phrases"`, `-exclusion`, `re:regex`, date filters (`after:` / `before:` / `days:N`) and `tag:` / `type:` / `collection:` / `is:` operators.
- **Privacy** — private mode, sensitive-content masking, pause/resume from the tray, close-to-tray monitoring. All data stays in `%APPDATA%\TextVault\` — no cloud, no tracking.
- **Trash with recovery** — deleted texts and clipboard items stay restorable for 30 days, then purge automatically.
- **Backup & restore** — scheduled (daily/weekly) or manual full-library JSON backups, merge or replace, clipboard history optional.
- **Export** — TXT / Word (.docx) / PDF, single or combined, with correct RTL paragraph properties.
- **English + فارسی** — bilingual UI; mixed-direction text handled at the engine level (`unicode-bidi: plaintext`), never by string manipulation. Five UI modes, dark/light themes, accent colors.

## Keyboard shortcuts

| Action | Shortcut |
|---|---|
| New text | `Ctrl + N` |
| Search (library) / Find (editor) | `Ctrl + F` |
| Find & Replace | `Ctrl + H` |
| Export menu | `Ctrl + E` |
| Copy all text | `Ctrl + Shift + C` |
| Quick Clipboard launcher | `Ctrl + Shift + V` |
| Command palette | `Ctrl + K` |
| Back / Forward | Mouse side buttons · `Alt + ←/→` |
| Toggle theme | `Ctrl + Alt + T` |

## Running from source

```bash
npm install        # Electron + dependencies (~1–2 min, once)
npm start          # launch the app
npm test           # lint + syntax + 84 unit + 37 IPC/architecture checks
npm run test:e2e   # 195 end-to-end checks against the real app
npm run release    # build portable + installer artifacts
```

## Documentation

- [Architecture](docs/ARCHITECTURE.md) — design, IPC boundary, security model
- [Security](docs/SECURITY.md) — threat model and hardening decisions
- [Development](docs/DEVELOPMENT.md) — the doc set and engineering rules
- [Roadmap](docs/ROADMAP.md) — what shipped and what's next
- [Changelog](CHANGELOG.md) — every release

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). CI runs lint + the full test suite + the E2E suite on Windows for every change.

## License

MIT — bundles [Vazirmatn](https://github.com/rastikerdar/vazirmatn) (OFL).

---

**Made with Love by [PsychoGDZ](https://github.com/psychogdz)**
