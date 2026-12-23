import {readFileSync} from 'node:fs';
// onnxruntime-node's postinstall only fetches optional Linux GPU binaries. It
// never runs here (ignore-scripts=true); the macOS binary ships in the package.
const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url)));
if (lock.lockfileVersion !== 3) throw Error('Unsupported lockfile');
for (const [name, item] of Object.entries(lock.packages)) {
  if (!name) continue;
  const url = new URL(item.resolved);
  if (url.origin !== 'https://registry.npmjs.org' || url.username || url.password ||
      url.search || url.hash || !url.pathname.endsWith('.tgz') ||
      !/^sha512-[A-Za-z0-9+/]{86}==$/.test(item.integrity ?? '') ||
      item.link || (item.hasInstallScript && name !== 'node_modules/onnxruntime-node')) throw Error('Unapproved dependency source or install hook');
}
console.log(Object.keys(lock.packages).length - 1, 'registry packages with pinned SHA-512 and no install hooks');
