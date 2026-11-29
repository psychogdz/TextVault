# Contributing to TextVault

Thanks for helping make TextVault better. This project has an unusual amount
of automated guarding — the architecture rules below are enforced by tests, so
following them is mostly about reading what already exists.

## Development setup

- Node.js 18+ (22 LTS is what CI uses), npm, Windows 10/11 for packaging.
- `npm install` — Electron binaries download on first install.
- `npm start` — run the app from source.

## Commands

| Command | What it does |
|---|---|
| `npm run lint` | ESLint (electron / shared / src / test) |
| `npm test` | lint + syntax gate + unit tests + IPC/architecture tests |
| `npm run test:e2e` | 195-check E2E suite against the real app (Electron) |
| `npm run package` | portable build(s) into `dist/` |
| `npm run release` | portable + installer artifacts with smoke tests |

`npm test` must pass before any change is committed. CI runs the test suite
**and** the E2E suite on Windows for every push and pull request.

## Release signing (optional)

Without configuration the artifacts stay unsigned (SmartScreen warns on first
run). To sign, set these when running `npm run release`:

| Variable | Meaning |
|---|---|
| `TEXTVAULT_SIGN_PFX` | path to your code-signing `.pfx` certificate |
| `TEXTVAULT_SIGN_PASSWORD` | the certificate password |
| `TEXTVAULT_SIGNTOOL` | optional explicit `signtool.exe` path (otherwise resolved from PATH) |
| `TEXTVAULT_SIGN_TS` | optional RFC3161 timestamp URL (default: digicert) |

## Architecture rules (enforced by tests)

1. **IPC boundary.** Every renderer→main channel lives in
   `electron/ipc/channels.js`, every `ipcMain.handle` in
   `electron/ipc/register.js`, and the preload exposes only the fixed
   `window.tv` API. `test/ipc-tests.mjs` asserts all of this statically —
   if you add a channel, touch exactly those three files.
2. **Shared logic stays pure.** Anything used by both processes belongs in
   `shared/*.mjs` as pure functions (no Electron, no DOM) so it can be
   unit-tested in plain Node.
3. **Storage contract.** Writes go through `src/js/core/db.js`, every record
   is validated against `shared/validation.mjs`, multi-record operations run
   in a single IndexedDB transaction (all or nothing).
4. **Bidi safety.** Never reverse or reorder mixed-direction strings in JS;
   direction is handled structurally (CSS logical properties, `dir`
   attributes, `unicode-bidi: plaintext`).

## Conventions

- Vanilla ES modules in `src/`, CommonJS in `electron/` — no build step, no
  framework. Keep it that way.
- User-facing strings go in `shared/i18n.mjs` in **both** the English and
  Persian tables (the unit suite fails otherwise).
- Style: two-space indent, no semicolons on single-line declarations where
  the file already omits them — match the file you are editing. ESLint covers
  correctness, not formatting; do not run a formatter across the codebase.
- Tests: behavior changes need a test. Bug fixes need a regression test that
  fails without the fix.

## Pull requests

- Keep each PR focused; mixed refactors + features are hard to review.
- Run `npm test` and (for anything touching UI/storage/clipboard) the full
  E2E suite locally before pushing.
- Describe the user-visible change in one sentence — it will seed the
  CHANGELOG entry for the next release.
