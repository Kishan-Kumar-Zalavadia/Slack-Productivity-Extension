#!/usr/bin/env node
/* Generates the PNG icons from an inline SVG (original artwork: a bookmark-strip glyph). Needs `sharp` (dev-time only). */
'use strict';
const path = require('path');
const fs = require('fs');
let sharp;
try { sharp = require('sharp'); } catch (e) { sharp = require('/opt/npm-tools/node_modules/sharp'); }
const svg = (s) => `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 128 128">
<rect width="128" height="128" rx="26" fill="#4a154b"/>
<rect x="14" y="30" width="100" height="20" rx="6" fill="#ffffff" opacity="0.95"/>
<rect x="20" y="36" width="18" height="8" rx="3" fill="#4a154b"/><rect x="44" y="36" width="26" height="8" rx="3" fill="#4a154b" opacity="0.65"/><rect x="76" y="36" width="20" height="8" rx="3" fill="#4a154b" opacity="0.65"/>
<path d="M24 62h80a6 6 0 016 6v6a6 6 0 01-6 6H24a6 6 0 01-6-6v-6a6 6 0 016-6z" fill="#36c5f0"/>
<path d="M24 90h56a6 6 0 016 6v6a6 6 0 01-6 6H24a6 6 0 01-6-6v-6a6 6 0 016-6z" fill="#ecb22e"/>
</svg>`;
(async () => {
  const out = path.join(__dirname, '..', 'icons');
  fs.mkdirSync(out, { recursive: true });
  for (const s of [16, 32, 48, 128]) await sharp(Buffer.from(svg(128))).resize(s, s).png().toFile(path.join(out, `icon${s}.png`));
  console.log('icons written');
})();
