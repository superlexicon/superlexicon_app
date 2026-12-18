import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * The host documents the web build makes (TD-004_spec.md, the URL contract): one per verified
 * app of the catalog, and `apps.html`, the alias of the store document. The two scripts read
 * and write next to themselves, so each runs on a copy of the layout it reads: the build of
 * the repository is not touched.
 */

const here = dirname(fileURLToPath(import.meta.url));
const repository = join(here, '..');
const SCHEMA = 'SuperLexicon-HFS-AppStore-Catalog-v2';

/** The copies made, removed after each test. */
const made = [];

/** A root as the scripts see it: themselves, the two documents of the app, and a catalog. */
function root(manifest) {
  const dir = mkdtempSync(join(tmpdir(), 'slx-host-documents-'));
  made.push(dir);
  mkdirSync(join(dir, 'scripts'));
  for (const name of ['gen-host-stubs.mjs', 'place-host-stubs.mjs']) cpSync(join(repository, 'scripts', name), join(dir, 'scripts', name));
  for (const name of ['index.html', 'app.html']) cpSync(join(repository, name), join(dir, name));
  mkdirSync(join(dir, 'public', 'app-bundles'), { recursive: true });
  writeFileSync(join(dir, 'public', 'app-bundles', 'manifest.json'), JSON.stringify(manifest));
  return dir;
}

function run(dir, script) {
  return spawnSync(process.execPath, [join(dir, 'scripts', script)], { encoding: 'utf8' });
}

function app(slug, extra = {}) {
  return { appId: 1, slug, title: slug, version: '1.0.0', execMode: 1, ...extra };
}

function catalog(apps) {
  return { schema: SCHEMA, apps };
}

afterEach(() => {
  while (made.length) rmSync(made.pop(), { recursive: true, force: true });
});

describe('gen-host-stubs.mjs', () => {
  it('writes apps.html from the store document, and one host document per verified app, with its title', () => {
    const dir = root(catalog([app('persona', { title: 'Persona' }), app('vault'), app('sandbox-one', { execMode: 0 })]));
    const result = run(dir, 'gen-host-stubs.mjs');
    expect(result.status, result.stderr).toBe(0);
    const hosts = join(dir, '.generated', 'hosts');
    expect(readFileSync(join(hosts, 'apps.html'), 'utf8')).toBe(readFileSync(join(repository, 'index.html'), 'utf8'));
    for (const slug of ['persona', 'vault']) expect(existsSync(join(hosts, `${slug}.html`)), slug).toBe(true);
    // An app that runs in a sandbox has no document of its own.
    expect(existsSync(join(hosts, 'sandbox-one.html'))).toBe(false);
    // The host document is the app's own, with the title of the app and nothing else changed.
    const own = readFileSync(join(repository, 'app.html'), 'utf8');
    expect(readFileSync(join(hosts, 'persona.html'), 'utf8')).toBe(own.replace(/<title>[^<]*<\/title>/, '<title>Persona</title>'));
    expect(result.stdout).toContain('2 verified apps + apps.html');
  });

  it('escapes the title, and falls back to the slug when there is none', () => {
    const dir = root(catalog([app('a', { title: 'A <b>"App"</b> & Co' }), app('b', { title: '' })]));
    const result = run(dir, 'gen-host-stubs.mjs');
    expect(result.status, result.stderr).toBe(0);
    const hosts = join(dir, '.generated', 'hosts');
    expect(readFileSync(join(hosts, 'a.html'), 'utf8')).toContain('<title>A &lt;b&gt;&quot;App&quot;&lt;/b&gt; &amp; Co</title>');
    expect(readFileSync(join(hosts, 'b.html'), 'utf8')).toContain('<title>b</title>');
  });

  it('stops on a slug that is not plain, or that takes the name of a document of the app', () => {
    for (const slug of ['has space', '../x', 'index', 'app', 'apps']) {
      const dir = root(catalog([app('persona'), app(slug)]));
      const result = run(dir, 'gen-host-stubs.mjs');
      expect(result.status, slug).toBe(1);
      expect(result.stderr, slug).toMatch(/unexpected slug in the catalog|is the name of one of the app's own documents/);
    }
  });

  it('stops on a manifest that is not of the catalog of the app', () => {
    const dir = root({ schema: 'something-else', apps: [] });
    const result = run(dir, 'gen-host-stubs.mjs');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`is not a catalog of schema ${SCHEMA}`);
  });
});

describe('place-host-stubs.mjs', () => {
  /** A root after the build: the generated documents under dist/, as Vite keeps the folder of an input. */
  function built(dir) {
    const generated = run(dir, 'gen-host-stubs.mjs');
    expect(generated.status, generated.stderr).toBe(0);
    mkdirSync(join(dir, 'dist', '.generated'), { recursive: true });
    cpSync(join(dir, '.generated', 'hosts'), join(dir, 'dist', '.generated', 'hosts'), { recursive: true });
    writeFileSync(join(dir, 'dist', 'index.html'), '<!doctype html><title>the store</title>');
    writeFileSync(join(dir, 'dist', 'app.html'), '<!doctype html><title>the host</title>');
  }

  it('moves the generated documents to the root of dist/, and removes the folder that held them', () => {
    const dir = root(catalog([app('persona'), app('vault')]));
    built(dir);
    const result = run(dir, 'place-host-stubs.mjs');
    expect(result.status, result.stderr).toBe(0);
    for (const name of ['apps.html', 'persona.html', 'vault.html']) expect(existsSync(join(dir, 'dist', name)), name).toBe(true);
    expect(existsSync(join(dir, 'dist', '.generated'))).toBe(false);
    expect(result.stdout).toContain('placed 3 generated documents');
  });

  it('stops when there is nothing generated', () => {
    const dir = root(catalog([app('persona')]));
    mkdirSync(join(dir, 'dist'), { recursive: true });
    const result = run(dir, 'place-host-stubs.mjs');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('no generated documents');
  });

  it('stops rather than overwrite a document of the app', () => {
    const dir = root(catalog([app('persona')]));
    built(dir);
    writeFileSync(join(dir, 'dist', 'persona.html'), '<!doctype html><title>taken</title>');
    const result = run(dir, 'place-host-stubs.mjs');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('persona.html would overwrite a document of the app');
    expect(readFileSync(join(dir, 'dist', 'persona.html'), 'utf8')).toContain('taken');
  });
});
