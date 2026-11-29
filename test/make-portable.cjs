// Assembles the portable Windows distribution without electron-builder:
//   release/TextVault-<version>-Portable/TextVault.exe + resources/app
// Then zips it into release/TextVault-<version>-Portable.zip
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
// Production builds use the package.json version. The installer upgrade
// verification (test/make-release.cjs upgrade) builds two differently-labeled
// installers from this same source and overrides the label via this variable.
const VERSION = process.env.TEXTVAULT_RELEASE_VERSION
  || JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const RELEASE = path.join(ROOT, 'release');
const APP = path.join(RELEASE, `TextVault-${VERSION}-Portable`);
const APP_RESOURCES = path.join(APP, 'resources', 'app');

/* ---- optional authenticode signing (env-gated; skips when unconfigured) ---- */
// Set TEXTVAULT_SIGN_PFX (path to a .pfx) + TEXTVAULT_SIGN_PASSWORD to sign.
// TEXTVAULT_SIGNTOOL may point at signtool.exe; otherwise it is resolved from
// PATH. TEXTVAULT_SIGN_TS overrides the RFC3161 timestamp server.
function maybeSign(file, label) {
  const pfx = process.env.TEXTVAULT_SIGN_PFX;
  const pass = process.env.TEXTVAULT_SIGN_PASSWORD;
  if (!pfx || !pass) {
    console.log(`signing: skipped ${label} — TEXTVAULT_SIGN_PFX / TEXTVAULT_SIGN_PASSWORD not set`);
    return;
  }
  let tool = process.env.TEXTVAULT_SIGNTOOL || null;
  if (!tool) {
    const where = spawnSync('where', ['signtool.exe'], { encoding: 'utf8' });
    tool = where.status === 0 ? where.stdout.split(/\r?\n/)[0].trim() : null;
  }
  if (!tool || !fs.existsSync(tool)) {
    console.warn(`signing: signtool.exe not found — ${label} left UNSIGNED`);
    return;
  }
  const ts = process.env.TEXTVAULT_SIGN_TS || 'http://timestamp.digicert.com';
  console.log(`signing: ${label}`);
  const res = spawnSync(tool, ['sign', '/fd', 'SHA256', '/td', 'SHA256', '/tr', ts, '/f', pfx, '/p', pass, file], { stdio: 'inherit' });
  if (res.status !== 0) {
    console.error(`signing FAILED for ${label} (exit ${res.status})`);
    process.exit(1);
  }
}

/* ---- collect production node_modules (docx + transitive deps) ---- */
function pkgRoot(name, from = ROOT) {
  let resolved;
  try {
    resolved = require.resolve(name, { paths: [from] });
  } catch {
    return null;
  }
  // core modules (e.g. string_decoder) resolve to bare specifiers — skip
  if (!path.isAbsolute(resolved)) return null;
  let dir = path.dirname(resolved);
  let prev = null;
  while (dir !== path.parse(dir).root && dir !== prev) {
    prev = dir;
    const pj = path.join(dir, 'package.json');
    if (fs.existsSync(pj)) {
      const m = JSON.parse(fs.readFileSync(pj, 'utf8'));
      if (m.name === name) return dir;
    }
    dir = path.dirname(dir);
  }
  return null;
}

const copied = new Set();
function collect(name, from = ROOT) {
  if (copied.has(name)) return;
  copied.add(name);
  const root = pkgRoot(name, from);
  if (!root) {
    console.warn('  (skipping unresolvable/core dependency:', name + ')');
    return;
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const target = path.join(APP_RESOURCES, 'node_modules', name);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(root, target, { recursive: true });
  for (const dep of Object.keys(manifest.dependencies || {})) collect(dep, root);
}

function build() {
  fs.rmSync(RELEASE, { recursive: true, force: true });
  fs.mkdirSync(APP_RESOURCES, { recursive: true });

  // 1. runtime = the exact electron dist the app was tested with
  fs.cpSync(path.join(ROOT, 'node_modules', 'electron', 'dist'), APP, { recursive: true });

  // 2. application code
  for (const dir of ['electron', 'src', 'shared']) {
    fs.cpSync(path.join(ROOT, dir), path.join(APP_RESOURCES, dir), { recursive: true });
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const slim = {
    name: manifest.name,
    productName: manifest.productName,
    version: VERSION,
    description: manifest.description,
    main: manifest.main,
    license: manifest.license,
  };
  fs.writeFileSync(path.join(APP_RESOURCES, 'package.json'), JSON.stringify(slim, null, 2));
  fs.copyFileSync(path.join(ROOT, 'README.md'), path.join(APP_RESOURCES, 'README.md'));

  // 3. production dependencies — every runtime dep in package.json (docx,
  //    electron-updater, …) plus their transitive trees. Hardcoding one name
  //    here shipped a portable build that crashed at startup when a new
  //    runtime dependency was added (v2.2.0 regression).
  for (const dep of Object.keys(manifest.dependencies || {})) collect(dep);

  // 4. branded exe name + owner-provided icon resource. Without this step the
  //    exe keeps the Electron icon on the desktop / taskbar (v2.3.1 bug).
  fs.renameSync(path.join(APP, 'electron.exe'), path.join(APP, 'TextVault.exe'));
  const ICON = path.join(ROOT, 'src', 'assets', 'icons', 'textvault.ico');
  const exePath = path.join(APP, 'TextVault.exe');
  const res = spawnSync(process.execPath, ['-e',
    `const { rcedit } = require('rcedit');`
    + ` rcedit(${JSON.stringify(exePath)}, { icon: ${JSON.stringify(ICON)} })`
    + '.then(() => console.log("icon: TextVault.exe branded with textvault.ico"))'
    + '.catch((e) => { console.error("icon: rcedit failed —", e.message); process.exit(1); });',
  ], { cwd: ROOT, stdio: 'inherit' });
  if (res.status !== 0) {
    console.warn('icon: patching did not complete cleanly — exe keeps its current icon');
  }
  maybeSign(exePath, 'TextVault.exe (portable)');

  console.log('assembled', APP);
}

function smoke() {
  const userData = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tv-smoke-'));
  const env = { ...process.env, TEXTVAULT_SMOKE: '1' };
  console.log('smoke test: launching TextVault.exe ...');
  try {
    const out = execFileSync(path.join(APP, 'TextVault.exe'), ['--user-data-dir=' + userData], {
      env,
      timeout: 60000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const text = String(out);
    console.log(text.trim());
    if (!text.includes('SMOKE OK')) {
      console.error('SMOKE FAILED');
      process.exit(1);
    }
  } catch (err) {
    console.error('smoke run failed:', err.stdout && String(err.stdout), err.stderr && String(err.stderr), err.message);
    process.exit(1);
  }
}

function zip() {
  const zipPath = path.join(RELEASE, `TextVault-${VERSION}-Portable.zip`);
  if (fs.existsSync(zipPath)) fs.rmSync(zipPath);
  // A freshly executed/scanned exe (Defender, indexer) can be transiently
  // locked — retry the compression instead of failing the release on a
  // timing race (same robustness layer as the E2E output cleanup).
  const attempts = 5;
  for (let attempt = 1; ; attempt++) {
    try {
      execFileSync('powershell', ['-NoProfile', '-Command',
        `Compress-Archive -Path "${APP}" -DestinationPath "${zipPath}" -CompressionLevel Optimal -Force`], { stdio: 'inherit' });
      break;
    } catch (err) {
      if (attempt >= attempts) throw err;
      console.log(`zip attempt ${attempt} failed (${err.status || err.message}) — retrying in 3s...`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3000);
    }
  }
  const size = fs.statSync(zipPath).size;
  console.log('zip:', zipPath, (size / 1024 / 1024).toFixed(1), 'MB');
}

const step = process.argv[2] || 'all';
if (step === 'build' || step === 'all') build();
if (step === 'smoke' || step === 'all') smoke();
if (step === 'zip' || step === 'all') zip();
if (step === 'all') console.log('DONE');
