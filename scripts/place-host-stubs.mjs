#!/usr/bin/env node
/**
 * Put the generated documents at the root of dist/, where the app's routes are.
 *
 * Vite keeps the folder of an input file, so the host stubs written to .generated/hosts/
 * end up in dist/.generated/hosts/. The app's routes are `/<slug>.html` and `/apps.html`
 * (TD-004_spec.md, the URL contract), so after the build they are moved to the root of
 * dist/. The pages reference their scripts by absolute address, so moving them changes
 * nothing else.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const FROM = path.join(DIST, '.generated', 'hosts');

if (!fs.existsSync(FROM)) throw new Error(`no generated documents in ${FROM}: run vite build first`);

let moved = 0;
for (const name of fs.readdirSync(FROM)) {
  if (!name.endsWith('.html')) continue;
  const target = path.join(DIST, name);
  // `index.html` and `app.html` are the app's own documents; gen-host-stubs.mjs refuses
  // a catalog app that would take one of their names.
  if (fs.existsSync(target)) throw new Error(`${name} would overwrite a document of the app`);
  fs.renameSync(path.join(FROM, name), target);
  moved += 1;
}
fs.rmSync(path.join(DIST, '.generated'), { recursive: true, force: true });

console.log(`placed ${moved} generated documents at the root of dist/: apps.html and one <slug>.html per verified app`);
