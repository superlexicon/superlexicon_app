#!/usr/bin/env node
/**
 * Fail the build when a submodule is missing, not initialised, or changed.
 *
 * The app uses lexicon-client-web and lexicon-js-sdk as git submodules and never modifies
 * them. Git itself is the proof: after every build and test run, both must have a clean
 * working tree and be checked out at the commit that is pinned.
 *
 * Exit codes: 0 both submodules are as pinned, 1 one of them is not.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const SUBMODULES = [
  { name: 'client', dir: 'client', declaredBy: '.gitmodules' },
  { name: 'client/packages/sdk', dir: 'client/packages/sdk', declaredBy: 'client/.gitmodules' },
];

let git;
try {
  git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
} catch {
  console.error('error: git not found');
  process.exit(1);
}

const short = (sha) => (sha ? sha.slice(0, 7) : '?');
let failed = false;
const fail = (message) => {
  console.error(`  FAILED  ${message}`);
  failed = true;
};

console.log('submodules:');
for (const { name, dir, declaredBy } of SUBMODULES) {
  const abs = path.join(ROOT, dir);
  const parent = path.dirname(abs);

  if (!fs.existsSync(path.join(ROOT, declaredBy))) {
    fail(`${name}: not declared (${declaredBy} is missing)`);
    continue;
  }
  if (!fs.existsSync(path.join(abs, 'package.json'))) {
    fail(`${name}: folder is missing or not initialised. Run: git submodule update --init --recursive`);
    continue;
  }

  let top;
  try {
    top = git(abs, 'rev-parse', '--show-toplevel');
  } catch {
    fail(`${name}: not a git working tree (run: git submodule update --init --recursive)`);
    continue;
  }
  if (path.resolve(top) !== path.resolve(abs)) {
    fail(`${name}: is not a submodule of its own; its working tree starts at ${top}`);
    continue;
  }

  const dirty = git(abs, 'status', '--porcelain');
  if (dirty) {
    fail(`${name}: has local changes, which the app never makes:\n${dirty}`);
    continue;
  }

  const head = git(abs, 'rev-parse', 'HEAD');
  try {
    // The commit the parent repository has pinned for this submodule.
    const recorded = git(parent, 'ls-tree', 'HEAD', path.basename(abs)).split(/\s+/)[2];
    if (recorded && recorded !== head) {
      fail(`${name}: checked out at ${short(head)}, but ${short(recorded)} is pinned`);
      continue;
    }
  } catch {
    // The parent has no commit yet: nothing is pinned.
  }
  console.log(`  ok      ${name} at ${short(head)}`);
}

if (failed) {
  console.error('A submodule is missing, changed, or not at its pinned commit. The build stops here.');
  process.exit(1);
}
