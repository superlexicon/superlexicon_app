#!/usr/bin/env node
/**
 * Write one host stub per verified app, and the apps.html alias (generated, git-ignored).
 *
 * The client's code navigates to fixed addresses (TD-004_spec.md, the URL contract). In the
 * built app every address with a file name is a real file, so no rewrite is needed:
 *
 *   apps.html        the store document: the alias the client's code uses for it
 *   <slug>.html      the host document, once per VERIFIED_HOST app of the catalog
 *
 * The stubs are read from the catalog as staged in public/, so an overlay's catalog decides
 * which stubs exist. Run stage-client-assets.mjs first.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST = path.join(ROOT, 'public', 'app-bundles', 'manifest.json');
const OUT = path.join(ROOT, '.generated', 'hosts');
const CATALOG_SCHEMA = 'SuperLexicon-HFS-AppStore-Catalog-v2';
const VERIFIED_HOST = 1;

const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
if (manifest.schema !== CATALOG_SCHEMA) {
  throw new Error(`${MANIFEST} is not a catalog of schema ${CATALOG_SCHEMA}`);
}
const apps = Array.isArray(manifest.apps) ? manifest.apps : [];
const verified = apps.filter((app) => app.execMode === VERIFIED_HOST);

const storeDocument = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const hostDocument = fs.readFileSync(path.join(ROOT, 'app.html'), 'utf8');

const escapeHtml = (text) =>
  String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

fs.writeFileSync(path.join(OUT, 'apps.html'), storeDocument);

for (const app of verified) {
  // The slug becomes a file name, so only plain characters are accepted, and it must not
  // take the name of one of the app's own documents.
  if (!/^[a-z0-9_-]+$/.test(app.slug)) throw new Error(`unexpected slug in the catalog: ${JSON.stringify(app.slug)}`);
  if (['index', 'app', 'apps'].includes(app.slug)) throw new Error(`the catalog has an app named "${app.slug}", which is the name of one of the app's own documents`);
  const title = escapeHtml(app.title || app.slug);
  const host = hostDocument.replace(/<title>[^<]*<\/title>/, `<title>${title}</title>`);
  fs.writeFileSync(path.join(OUT, `${app.slug}.html`), host);
}

console.log(`host stubs: ${verified.length} verified apps + apps.html -> .generated/hosts (${apps.length} apps in the catalog)`);
