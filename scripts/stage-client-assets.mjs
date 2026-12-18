#!/usr/bin/env node
/**
 * Copy what the app bundles from client/public into public/ (generated, git-ignored).
 *
 * The client's code asks for these by absolute path on the app's own origin, and the app has
 * no web server, so every one of them has to be in the package. Only this folder of the
 * client is read, and nothing is ever written into the client checkout.
 *
 * Environment:
 *   SLX_LOCAL_OVERLAY  optional path (absolute, or relative to the app) of a folder holding
 *                      app bundles to use instead: its manifest.json and *.html.gz are
 *                      copied over public/app-bundles. For a chain built by hand and for the
 *                      update test (TD-002_spec.md).
 *   SLX_LOCAL_DEPLOYMENTS
 *                      optional path (absolute, or relative to the app) of the deployments data
 *                      of the chain for the app: what `hps.sh init-app-store` writes
 *                      (TD-002_spec.md). It is copied to public/contracts/local-deployments.json,
 *                      which the local network profile of the app names as its deployments data
 *                      (TD-004_spec.md, D12). When it is not set, that file is a copy of the
 *                      committed data of the client, so the profile always finds a file.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT_PUBLIC = path.join(ROOT, 'client', 'public');
const PUBLIC = path.join(ROOT, 'public');

// Folders copied as they are.
const FOLDERS = ['app-bundles', 'contracts', 'assets'];
// Files the SDK wallet header asks for by absolute path (the second is the first one's fallback).
const FILES = ['logo_horizontal_transparent.png', 'logo_horizontal.png'];

const overlay = process.env.SLX_LOCAL_OVERLAY || '';

fs.rmSync(PUBLIC, { recursive: true, force: true });
fs.mkdirSync(PUBLIC, { recursive: true });

for (const name of FOLDERS) {
  const src = path.join(CLIENT_PUBLIC, name);
  if (!fs.existsSync(src)) throw new Error(`client/public/${name} is missing in ${ROOT}/client`);
  fs.cpSync(src, path.join(PUBLIC, name), { recursive: true });
}
for (const name of FILES) {
  const src = path.join(CLIENT_PUBLIC, name);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(PUBLIC, name));
  else console.warn(`warning: client/public/${name} not found; the SDK header falls back to its own`);
}

let overlayNote = '';
if (overlay) {
  const dir = path.resolve(ROOT, overlay);
  if (!fs.existsSync(path.join(dir, 'manifest.json'))) {
    throw new Error(`SLX_LOCAL_OVERLAY points at ${dir}, which has no manifest.json`);
  }
  const target = path.join(PUBLIC, 'app-bundles');
  let copied = 0;
  for (const entry of fs.readdirSync(dir)) {
    if (entry === 'manifest.json' || entry.endsWith('.html.gz')) {
      fs.copyFileSync(path.join(dir, entry), path.join(target, entry));
      copied += 1;
    }
  }
  overlayNote = `; ${copied} files of the overlay ${dir} over app-bundles`;
}

// The deployments data of the local network profile (src/boot/network-profile.ts).
const givenDeployments = process.env.SLX_LOCAL_DEPLOYMENTS || '';
const deploymentsSource = givenDeployments
  ? path.resolve(ROOT, givenDeployments)
  : path.join(CLIENT_PUBLIC, 'contracts', 'subnet1-deployments.json');
if (!fs.existsSync(deploymentsSource)) {
  throw new Error(
    givenDeployments
      ? `SLX_LOCAL_DEPLOYMENTS points at ${deploymentsSource}, which is not there`
      : `client/public/contracts/subnet1-deployments.json is missing in ${ROOT}/client`,
  );
}
let deployments;
try {
  deployments = JSON.parse(fs.readFileSync(deploymentsSource, 'utf8'));
} catch {
  throw new Error(`${deploymentsSource} is not JSON`);
}
if (!deployments || typeof deployments !== 'object' || !/^0x[0-9a-fA-F]{40}$/.test(String(deployments.appStore || ''))) {
  throw new Error(`${deploymentsSource} is not deployments data: it names no AppStore address`);
}
fs.copyFileSync(deploymentsSource, path.join(PUBLIC, 'contracts', 'local-deployments.json'));
const deploymentsNote = `; local-deployments.json is ${givenDeployments ? deploymentsSource : 'the committed data (SLX_LOCAL_DEPLOYMENTS was not set)'}`;

function measure(dir) {
  let files = 0;
  let bytes = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const sub = measure(full);
      files += sub.files;
      bytes += sub.bytes;
    } else if (entry.isFile()) {
      files += 1;
      bytes += fs.statSync(full).size;
    }
  }
  return { files, bytes };
}

const total = measure(PUBLIC);
console.log(`client/public -> public/: ${total.files} files, ${(total.bytes / 1048576).toFixed(2)} MB${overlayNote}${deploymentsNote}`);
