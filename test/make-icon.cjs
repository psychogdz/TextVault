// The app icon is the OWNER-PROVIDED artwork: src/assets/icons/FTextVault.ico
// (designed by psychogdz). This step simply promotes it to the canonical
// textvault.ico consumed by the runtime, the tray and the installer — the
// generated-art version was replaced in v2.3.2.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..', 'src', 'assets', 'icons', 'FTextVault.ico');
const OUT = path.join(__dirname, '..', 'src', 'assets', 'icons', 'textvault.ico');

if (!fs.existsSync(SRC)) {
  console.error('FTextVault.ico missing — keep the owner-provided icon in src/assets/icons/.');
  process.exit(1);
}
fs.copyFileSync(SRC, OUT);
console.log('wrote', OUT, fs.statSync(OUT).size, 'bytes (from FTextVault.ico)');
