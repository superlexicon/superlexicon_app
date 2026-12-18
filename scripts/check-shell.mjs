#!/usr/bin/env node
/**
 * Fail the check when the shell's configuration is not the one the app has decided on.
 *
 * The app runs downloaded code in its own origin, so the web content gets as little native
 * capability as possible. The decisions are the table of the native capability boundary
 * (TD-004_spec.md): this script reads the files of the shell against that table, one line each.
 * What a file cannot prove (that a navigation is really denied, and that the content security
 * policy is really in force) is checked on the device by the diagnostics of the app
 * (`14-navigation` and `16-csp`).
 *
 * Exit codes: 0 the shell is as decided, 1 one line is not.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHELL = path.join(ROOT, 'src-tauri');

const read = (name) => fs.readFileSync(path.join(SHELL, name), 'utf8');
const conf = JSON.parse(read('tauri.conf.json'));
const cargo = read('Cargo.toml');
const lib = read(path.join('src', 'lib.rs'));
const capabilitiesDir = path.join(SHELL, 'capabilities');
const capabilityFiles = fs.existsSync(capabilitiesDir) ? fs.readdirSync(capabilitiesDir).filter((name) => name.endsWith('.json')) : [];
const capabilities = capabilityFiles.map((name) => JSON.parse(fs.readFileSync(path.join(capabilitiesDir, name), 'utf8')));

let failed = false;
const ok = (what) => console.log(`  ok      ${what}`);
const fail = (what, seen) => {
  console.error(`  FAILED  ${what}: ${seen}`);
  failed = true;
};

console.log('shell:');

// --- the crate and the plugins -------------------------------------------------------------------
const tauriVersion = /^tauri\s*=\s*\{[^}]*version\s*=\s*"([^"]+)"/m.exec(cargo)?.[1] ?? /^tauri\s*=\s*"([^"]+)"/m.exec(cargo)?.[1];
const minor = tauriVersion ? Number(tauriVersion.split('.')[1]) : NaN;
if (minor >= 13) ok(`tauri crate ${tauriVersion}, 2.13.0 or later (the fix of the 2026 origin-confusion advisory)`);
else fail('the tauri crate is 2.13.0 or later', tauriVersion ?? 'not declared');

const plugins = [...cargo.matchAll(/^\s*(tauri-plugin-[a-z0-9-]+)\s*=/gm)].map((match) => match[1]);
if (plugins.length === 0) ok('no plugin with a command: nothing with access to files, the keychain or hardware');
else fail('no plugin with a command', plugins.join(', '));

// --- what the web content can reach --------------------------------------------------------------
const security = conf.app?.security ?? {};
if (security.pattern?.use === 'isolation') ok('app.security.pattern is the isolation pattern');
else fail('app.security.pattern is the isolation pattern', security.pattern?.use ?? 'not set');

if (capabilities.length === 1 && Array.isArray(capabilities[0].permissions) && capabilities[0].permissions.length === 0) {
  ok(`one capability (${capabilities[0].identifier}), with no permission`);
} else {
  fail('one capability, with no permission', `${capabilities.length} file(s): ${capabilities.map((capability) => `${capability.identifier} grants ${(capability.permissions ?? []).length}`).join(', ') || 'none'}`);
}
const windows = capabilities[0]?.windows ?? [];
if (capabilities.length === 1 && windows.length === 1) ok(`the capability is for one window ("${windows[0]}")`);
else if (capabilities.length === 1) fail('the capability is for one window', windows.join(', ') || 'none');

if (security.assetProtocol?.enable === true) fail('the asset protocol is off', 'enabled');
else ok('the asset protocol is off');

if (conf.app?.withGlobalTauri === true) fail('no Tauri API object in the page', 'app.withGlobalTauri is true');
else ok('no Tauri API object in the page');

// The content security policy (TD-004_spec.md, D18): program code comes from the app only, as
// far as the policy can tell, and connections are left open. Read as one line per part:
//  - `script-src-elem`: a script element runs only if it is the app's own file, a `blob:` (the
//    way the client's host runtime runs a store app it verified), or a short inline snippet. The
//    client's wallet header, the host document and the store apps use such snippets: the texts
//    that HFS Studio keeps in `<script>` holders, and more. No script from an outside address.
//  - `script-src-attr`: an inline handler is allowed, as `onclick="event.stopPropagation()"` on
//    the notices of the client's wallet header and of 9 of the 22 store apps.
//  - `script-src`: what the two above do not decide. WebAssembly is allowed
//    (`'wasm-unsafe-eval'`); `eval` and `new Function` stay refused.
//  The script rule is written in these three parts because of what the shell's library does
//  when a policy is set: it puts a nonce on every script tag of the app's pages and adds that
//  nonce to `script-src`. A nonce there makes the browser ignore `'unsafe-inline'`, so it is not
//  put there. The library leaves the other two parts alone.
//  - `connect-src`: connections are left open, to any address. Two are named on purpose, the
//    addresses of the shell's own channel, which every call from the page to the shell goes
//    through: `ipc:` (`ipc://localhost`, on macOS and Linux) and `http://ipc.localhost` (on
//    Windows, as the documentation of the shell's library gives it). `*` does not cover the
//    first: without it each call is refused and then sent another way (seen on 2026-12-16).
//  - `default-src`: everything else (images, fonts, frames, workers) comes from anywhere too,
//    with the `blob:` and `data:` addresses the app makes on the device. The shell adds the
//    address of its isolation frame to this line.
//  - `object-src` and `base-uri`: nothing embedded, and no other base address.
// The shell's library adds to the policy itself where it must: the address of its isolation
// frame, and the nonce of that frame's script, without which no call reaches the shell (seen on
// 2026-12-16). For the pages of the app it adds nonces to `script-src`, which the three parts of
// the script rule are written for. What must not happen is a hash in `style-src`: it would make
// the browser drop `'unsafe-inline'` there, and the styles that the SDK puts on a page would be
// refused. A hash comes from an inline script or style in the file of a page, so the pages of the
// app carry none. That is checked below.
const POLICY = {
  'default-src': ['*', 'blob:', 'data:'],
  'script-src': ["'self'", 'blob:', "'wasm-unsafe-eval'"],
  'script-src-elem': ["'self'", 'blob:', "'unsafe-inline'"],
  'script-src-attr': ["'unsafe-inline'"],
  'style-src': ['*', "'unsafe-inline'"],
  'connect-src': ['*', 'ipc:', 'http://ipc.localhost', 'blob:', 'data:'],
  'object-src': ["'none'"],
  'base-uri': ["'self'"],
};
/** The policy as a map: a directive and its sources, in the order they are written. */
const policyOf = (text) =>
  Object.fromEntries(
    text
      .split(';')
      .map((directive) => directive.trim().split(/\s+/))
      .filter(([name]) => name)
      .map(([name, ...sources]) => [name.toLowerCase(), sources]),
  );
const samePolicy = (a, b) => JSON.stringify(policyOf(a)) === JSON.stringify(policyOf(b));
const decided = Object.entries(POLICY)
  .map(([name, sources]) => `${name} ${sources.join(' ')}`)
  .join('; ');
const seen = typeof security.csp === 'string' ? policyOf(security.csp) : {};
const asDecided = typeof security.csp === 'string' && samePolicy(security.csp, decided);
if (asDecided) {
  ok('the content security policy is as decided (D18): scripts from the app only, short inline snippets and blobs included; connections open; nothing embedded');
} else {
  for (const [name, sources] of Object.entries(POLICY)) {
    if (JSON.stringify(seen[name]) !== JSON.stringify(sources)) fail(`app.security.csp, its "${name}" part`, `${name} ${(seen[name] ?? []).join(' ') || '(missing)'}`);
  }
  for (const name of Object.keys(seen)) if (!(name in POLICY)) fail('app.security.csp has no part other than the decided ones', `${name} ${seen[name].join(' ')}`);
}
if (security.dangerousDisableAssetCspModification !== undefined && security.dangerousDisableAssetCspModification !== false) {
  fail('the shell is left to add to the policy (app.security.dangerousDisableAssetCspModification is not set)', 'it is set: the isolation frame could not run its script in the window');
} else {
  ok('the shell is left to add to the policy: the address of its isolation frame, and the nonce of its script');
}
// The documents of the app carry no inline script and no inline style. If one did, the shell
// would add its hash to the policy, and the browser would then ignore `'unsafe-inline'`.
const documents = ['index.html', 'app.html'].filter((name) => fs.existsSync(path.join(ROOT, name)));
for (const name of documents) {
  const html = fs.readFileSync(path.join(ROOT, name), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  const inline = [...html.matchAll(/<(script|style)\b([^>]*)>([\s\S]*?)<\/\1>/gi)].filter((match) => match[1].toLowerCase() === 'style' || !/\bsrc\s*=/.test(match[2]));
  if (inline.length === 0) ok(`${name} has no inline script and no inline style`);
  else fail(`${name} has no inline script and no inline style`, inline.map((match) => `<${match[1].toLowerCase()}>`).join(', '));
}

// --- where the window may go ---------------------------------------------------------------------
if (/\.plugin\(navigation_plugin\(\)\)/.test(lib) && /\.on_navigation\(/.test(lib)) ok('the shell answers whether the window may go to an address (checked on the device: 14-navigation)');
else fail('the shell keeps the window from going outside the app', 'no navigation handler in src-tauri/src/lib.rs');

// --- the commands of the shell -------------------------------------------------------------------
// With the isolation pattern, a call whose only arguments are named `nonce`, `payload` or
// `contentType` is dropped: the frame that forwards it takes it for an answer (F23 of TD-003_spec.md).
const ARGUMENTS_TAKEN_FOR_AN_ANSWER = new Set(['nonce', 'payload', 'contentType']);
const commands = [...lib.matchAll(/#\[tauri::command\]\s*(?:pub\s+)?fn\s+[a-z_0-9]+\s*\(([^)]*)\)/g)].map((match) => match[1]);
const takenForAnAnswer = commands.filter((arguments_) => {
  const names = arguments_.split(',').map((argument) => argument.trim().split(':')[0].replace(/^_/, '')).filter((name) => name && name !== 'app' && name !== 'window' && name !== 'state');
  return names.length > 0 && names.every((name) => ARGUMENTS_TAKEN_FOR_AN_ANSWER.has(name));
});
if (takenForAnAnswer.length === 0) ok(`no command takes only arguments named nonce, payload or contentType (${commands.length} command(s))`);
else fail('no command takes only arguments a call is dropped for', `${takenForAnAnswer.length} command(s)`);

// --- the desktop ----------------------------------------------------------------------------------
// The app is for the three desktop systems, macOS, Linux and Windows. The configuration names
// no mobile target: a bundle section for iOS would be a build that nobody checks.
if (conf.bundle?.iOS === undefined) ok('no iOS bundle section: the app is for macOS, Linux and Windows');
else fail('no iOS bundle section', `minimumSystemVersion ${conf.bundle.iOS.minimumSystemVersion ?? 'not set'}`);

// The identifier is the name of the app's folders on each system (its data, and the log of the
// shell). The README of the app says where they are.
if (conf.identifier === 'com.superlexicon.desktop') ok('the identifier of the app is com.superlexicon.desktop');
else fail('the identifier of the app is com.superlexicon.desktop', conf.identifier ?? 'not set');

// One window, with a size it opens at and a smallest size: the screens of the app are made for
// widths from the smallest one up.
const [window] = conf.app?.windows ?? [];
if (window?.width >= 800 && window?.height >= 600 && window.minWidth === 800 && window.minHeight === 600) ok(`the window opens at ${window.width}×${window.height} and can be narrowed to 800×600`);
else fail('the window can be narrowed to 800×600, and opens no smaller', window ? `${window.minWidth}×${window.minHeight}` : 'no window');

// On Windows the documents of the app are served from `http://tauri.localhost`, and the calls
// from the page to the shell go to `http://ipc.localhost`. The handler is asked before each of
// these, so it must let the window go there, or no page loads. Checked here in the code, as no
// Windows machine is at hand; `14-navigation` checks on the device that other addresses are denied.
const onWindows = ['tauri.localhost', 'ipc.localhost'].every((host) => lib.includes(`"${host}"`));
if (onWindows) ok('the window may go to http://tauri.localhost and http://ipc.localhost, the addresses of the app on Windows');
else fail('the window may go to http://tauri.localhost and http://ipc.localhost (the addresses of the app on Windows)', 'not both in navigation_allowed');

// The loopback of the computer is allowed only while the app is developed: `tauri dev` loads
// the page from the dev server of Vite there. An embedded build has nothing to fetch from it,
// and every local web page would be a page of the window. Read here in the code; `14-navigation`
// tries a page of the computer on the desktop build.
if (/tauri::is_dev\(\)/.test(lib)) ok('the loopback of the computer is allowed only while the app is developed (tauri::is_dev)');
else fail('the loopback of the computer is allowed only while the app is developed', 'navigation_allowed does not ask tauri::is_dev');

process.exit(failed ? 1 : 0);
