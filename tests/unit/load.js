'use strict';
/* Loads the extension's browser scripts into a Node sandbox (shared files only: no DOM needed). */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');

function loadSandbox(files, extra) {
  const sandbox = Object.assign({ console, structuredClone, crypto: require('crypto').webcrypto, URL, Date, JSON, Math }, extra || {});
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox, { filename: f });
  return sandbox;
}
const SHARED = ['src/shared/constants.js', 'src/shared/util.js', 'src/shared/model.js'];
module.exports = { loadSandbox, SHARED, ROOT };
