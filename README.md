# SuperLexicon app

The SuperLexicon App Store as a desktop app for macOS, Linux and Windows: the web build of the
client and of its SDK, in a Tauri 2 shell. Seen on macOS; on Linux and on Windows it is written
to build from the same source, and has not run yet.

The project was `superlexicon_mobile_spa`, an iOS app, until 2026-12-17.

Tasks and their specifications: `superlexicon_docs/tasks/superlexicon_app/`, outside this
repository. Its `to_do.md` lists the tasks; the `TD-…_spec.md` files that comments name here are
in its `to_do/` folder.

## State (2026-12-18)

The store works on the desktop build for macOS and in a desktop browser. It is the client's own
storefront (`client/src/embedded-app-directory.js`), unchanged, since 2026-12-17 (D24 of
`TD-004_spec.md`): a sidebar and a grid, made for a desktop screen. The app's own screens of the
store (`src/store/`), made on 2026-12-16 for a phone, stay in the tree and are not in the window:

- The app opens in a window, directly to the store, which lists the 22 apps of the catalog at
  once, one card each, by category. A click on a card opens the app. A thin bar of the app's own,
  above the storefront, leads to Settings.
- GET installs an app: its bundle comes from the node's `0x0101` store, is checked against the
  catalog, and is cached in IndexedDB. OPEN starts the app. "← Store" is on every app's page.
- With the node unreachable, an installed app opens from the local cache, and its card keeps
  OPEN. GET does not install; on a fresh install the storefront says nothing then, as it does
  on the website, and once an app is installed its dock says "⚠ …".
- The LAN validators that the SDK names on its own (`192.168.50.x`), and the address it guesses
  on Windows, are refused by the app at the socket. Left to the SDK, its first call to one of
  them held up every start of a page for 42 seconds on this network.
- Settings (`/settings`) shows the network, its node address, the block height and the address of
  the AppStore; it switches between the local testnet and the public Subnet 1 with no new build,
  and it clears the cache of app bundles.
- The app icon is the SuperLexicon icon of the client (`client/public/apple-touch-icon.png`).
- The shell puts a content security policy on every document it serves: program code comes from
  the app only, as far as a policy can tell, and connections are left open. See "The content
  security policy".
- The shell keeps the window from going outside the app. A link that leads out of it, as GitHub
  in the wallet header or in the storefront, is answered with a notice from the app's own code:
  "This app does not open addresses outside it.", with the address (`src/boot/outside-links.ts`).

On 2026-12-18 the two submodules moved twice: in the evening to the commits of that day (F57 of
`TD-002_spec.md`), with the app run again on a chain built from genesis with the new node and the new
contracts, and at night to their last commits (F58), with the local chain brought up to date by one
new release of the Vault. The results are those of the day before. Two findings of that day are
written down in `TD-004_spec.md`. F93: in the seven walks of the evening the pages of the apps took
six to nine times longer to come on screen in the window (a median of 644 to 938 ms, against 108 ms
the day before and 106 to 110 ms at night). The window of the app was covered by another window in
those walks, as the log of the system says at every page, and the same walk is quick when the
window is in front, at the same pins. F95 is fixed: a walk of the diagnostics that was cut short
was gone on with by the next start of the app within 90 seconds, in a normal build too. It is not
any more.

The checks and what they showed are in `TD-003_check_list.md` and `TD-004_check_list.md`. The
questions of 2026-12-17 are all settled (D24 to D28 of the task files); what is open belongs to
the later steps of `TD-004_spec.md`. Linux and Windows are built later, on each system, or on
GitHub Actions (`TD-005_spec.md`), when you want installers for the three systems.

## How the app is made

| Document | What it is |
| :--- | :--- |
| `index.html` | The store. It shows the client's own storefront under the SDK's wallet header, with a thin bar of the app's own above it (`src/ui/app-bar.ts`). See "The store" |
| `app.html` | The page a verified app takes over. It loads the client's own host boot, `client/src/app-host-boot.js`, which opens the installed app or offers to retrieve it from the node |
| `<slug>.html`, `apps.html` | Written at build: one copy of `app.html` per verified app, and one copy of `index.html` |

The addresses the client's code navigates to are served by these two documents
(`src/core/routes.ts`): `/` and `/apps.html` are the store; `/app/<slug>` is answered with the
store document, which sends the page on to `/app.html?app=<slug>`; `/apps.html?create`, `?edit`
and `?run=` show a notice with the way back.

The storefront reads nothing in the address, so the app answers it (`showParams`, in
`src/boot/main.ts`): `?cat=<key>` presses the entry of one category and `?view=installed` or
`updates` the entry of that view, both as the links of the wallet header write them.

`/settings` is answered with the store document too, which then shows the app's own Settings
screen in the place of the store (`src/ui/settings.ts`). The bar above the store has the link to
Settings; the screen has its way back too. The SDK's wallet header is on both.

`src/boot/` runs first in every document. It refuses the LAN validators and the SDK's guess on
Windows (`refuse-lan-validators.ts`), applies the network profile (`apply-network-profile.ts`,
`network-profile.ts`), and only then does anything else start: the SDK would otherwise pick its
nodes from the page's address.

The shell keeps the window from going outside the app (`src-tauri/src/lib.rs`,
`navigation_allowed`): the documents of the app and a document made on the computer are
allowed; on Windows the two addresses of the app itself (`http://tauri.localhost`,
`http://ipc.localhost`); and the loopback only while the app is developed, which is where
`npm run tauri -- dev` loads the page from. Every other `http:` and `https:` address is denied,
and each denial is written to the shell's log.

A link to another address is answered before the shell is asked. The app's own code stops the
click and shows a notice (`src/boot/outside-links.ts`), in this document and in the page of an
app. It uses nothing of the shell.

## The store

The store is the client's own storefront, `client/src/embedded-app-directory.js`, unchanged
(D24). The store document mounts it where the root page of the client mounts it, on the SDK. No
action of the store sends a transaction: each is a read on the node, or a write on the computer.

What the app adds is thin:

| File | What it does |
| :--- | :--- |
| `src/boot/main.ts` | Mounts the wallet header and the storefront. On a first start it hands the catalog of the package to the SDK's copy of the catalog before the mount, so that the cards are there at once, with a node and without |
| `src/ui/app-bar.ts`, `src/ui/app-bar.css` | The bar of the app's own above the storefront: one link, to Settings. The stylesheet also leaves the column of the other pages here, so that the window is used from side to side, and keeps the sidebar of the storefront to the width of the window below 920 px, where the client puts it on top |
| `src/boot/storefront.ts` | How the app's own code reads the storefront: the card of an app, its slug, the link that opens the installed version, the message of its last action |

For the checks and the walk, a card is read through the names the client's code puts on it: GET
is `button.slx-pill-get[data-ed-install=<slug>]`, OPEN is `a.slx-pill-open`, and beside UPDATE
the way to the version installed is `a.slx-subact-btn`.

The app's own screens of the store (`src/store/`, `src/ui/tabbar.ts`, `src/ui/store.css`) were
made on 2026-12-16 for a phone, in plain TypeScript with no library. They are mounted nowhere,
and stay for a layout of them in a desktop window, if that is wanted. What they add is not in
the window for now: a screen of details for an app, Remove in two clicks, and a message when
GET fails before any app is installed.

## The content security policy

The shell puts a policy on every document it serves (`app.security.csp` in
`src-tauri/tauri.conf.json`): program code comes from the app only, as far as a policy can tell,
and connections are left open. It is decided in `TD-004_spec.md` (D18).

| Part | What it says |
| :--- | :--- |
| `script-src-elem 'self' blob: 'unsafe-inline'` | A script element runs only if it is the app's own file, a `blob:` (which is how the client's host runtime runs a store app it verified), or a short inline snippet. The client's wallet header, the host document and the store apps use such snippets, among them the texts that HFS Studio keeps in `<script>` holders. No script from an outside address |
| `script-src-attr 'unsafe-inline'` | An inline handler runs, as `onclick="event.stopPropagation()"` on the notices of the client's wallet header and of 9 of the 22 store apps |
| `script-src 'self' blob: 'wasm-unsafe-eval'` | What the two lines above do not decide: WebAssembly runs, and `eval` and `new Function` stay refused |
| `connect-src * ipc: http://ipc.localhost blob: data:` | Connections are left open. `ipc:` is the shell's own channel, which every call from the page to the shell goes through, and `http://ipc.localhost` is the same channel on Windows; `*` does not cover the first |
| `default-src * blob: data:` | Everything else, images, fonts, frames and workers, comes from anywhere, with what the app makes on the computer. The shell adds the address of its isolation frame to this part |
| `style-src * 'unsafe-inline'` | Style sheets from anywhere, and inline styles |
| `object-src 'none'`, `base-uri 'self'` | Nothing embedded, and no other base address |

The script rule is written in three lines because of what the shell's library does when a policy
is set: it puts a nonce on every script tag of the app's pages and adds that nonce to
`script-src`. A nonce there makes the browser ignore `'unsafe-inline'`, so that keyword is not in
that line. The library leaves the other two lines alone.

What it does, and does not, stop:

- It stops a page from loading a script from an outside address, by a script tag or an `import`.
- It does not stop code that already runs in the app, a store app for instance, from fetching
  code from a server and running it from a `blob:`: connections are open, and the app's own way
  of running store apps is that one. Limiting that is the other option of D18, the list of
  allowed addresses, which was not taken for the first release.
- Which pages the window may show is decided by the shell, not by the policy: it denies every
  address outside the app, in the top page and in a frame.

The pages of the app carry no inline script or style in their files, and `npm run check` says so:
a hash from one in `style-src` would make the browser drop `'unsafe-inline'` there, and the styles
that the SDK puts on a page would be refused. The library must be left to add to the policy where
it must (the address of its isolation frame, and the nonce of that frame's script): told not to,
it left that frame mute, and no call reached the shell.

The preview server writes the same policy, read from that one file, into a `<meta>` tag of each
document it serves. A desktop browser then checks the app against what the shell enforces.
`npm run check` reads the policy against the table above (`scripts/check-shell.mjs`), and the
check `16-csp` tries each kind of thing in the app.

## Settings

| On the screen | Where it comes from |
| :--- | :--- |
| Network: the local testnet or the public Subnet 1 | The profile of `src/boot/network-profile.ts`. A click on the other one keeps the choice in `localStorage`, under `slx-app.network`, and starts the page again on it |
| Node, pub/sub | The addresses the SDK resolved for the network |
| Connection, the block height | `eth_blockNumber` at that node. When the node does not answer, the screen says so |
| AppStore | Asked of the node (`AppStoreClient.resolveStoreAddress()`). When the node does not answer, read from the deployments data of the profile, and said as such |
| Storage, and the cache of bundles | `navigator.storage.estimate()`, the installed apps and the bundle cache of the SDK. "Clear the cache of bundles" empties the bundle cache; an installed app stays installed |
| Versions | The version of the app, the commits of the two submodules, the version of Tauri, and the build type, read when the web build is made (`vite.config.ts`) |

Without a choice kept in Settings, a debug build starts with the local testnet and a release
build with the public Subnet 1 (`SLX_BUILD_TYPE`, or `SLX_NETWORK`).

## What is here

| Path | What it is |
| :--- | :--- |
| `client/` | Git submodule `lexicon-client-web`, pinned at `cfeb386`. It contains a second submodule, `client/packages/sdk` (`lexicon-js-sdk`, `529aae1`). Both are read only: the build copies from them and never writes to them, and `npm run build` refuses to run when one is missing or has local changes |
| `index.html`, `app.html` | The store document, and the host document that a verified app takes over |
| `src/boot/` | Start-up of both documents: the refusal of the LAN validators, the network profile, the routes, the notice for a link that leaves the app, the checks, and the walks that a diagnostics build makes |
| `src/core/` | Adapters over the SDK: the bundled catalog, the routes, what Settings shows |
| `src/store/` | The app's own screens of the store, made for a phone. Mounted nowhere since 2026-12-17 |
| `src/host/` | Entry of the host document, and the "← Store" button |
| `src/platform/tauri.ts` | The only file that talks to the native shell |
| `src/ui/`, `src/types/` | Styles of the app, the bar above the store, the Settings screen; declarations for SDK names that the SDK's type file lacks |
| `scripts/` | The build scripts and the checks, see "Build", and their tests (`*.test.mjs`) |
| `src/**/*.test.ts` | The unit tests, each beside its module, see "Tests" |
| `e2e/` | The end-to-end tests, with `playwright.config.ts` and `tsconfig.e2e.json`, see "Tests". `vitest.config.ts` is the config of the unit tests |
| `src-tauri/` | The native shell: `tauri.conf.json`, the Rust code, the one capability, and `isolation/`, the page that alone talks to the shell |
| `src-tauri/icons/` | The app's icons, made from `client/public/apple-touch-icon.png` by `npm run tauri -- icon <source png>`: the `icns` of macOS, the `ico` of Windows, and PNG files for Linux. The client's file is read, never changed |

Generated, and not in git: `public/`, `.generated/`, `dist/`, `src-tauri/target/`,
`test-results/` (the traces of the end-to-end runs that failed).

## Versions used on 2026-12-17

| | |
| :--- | :--- |
| Node.js | 26.13.1 with npm 11.20.0. Vite 8 needs Node 20.19 or 22.12 and later |
| Rust | 1.100.0, with its target for this Mac, `aarch64-apple-darwin` |
| Tauri | CLI 2.13.0; `@tauri-apps/api` 2.13.0; `tauri` crate 2.13.0, the first version the shell's specification accepts (`TD-004_spec.md`) |
| Vite, TypeScript, ESLint | 8.4.2, 6.0.3, 10.16.0 |
| Vitest, Playwright | 5.1.2, 1.66.1, added on 2026-12-18 for the tests (D29). The browsers of Playwright: Chromium 161.0.8219.4, WebKit 2413 |

## Build

```bash
npm ci
npm run check     # type check, lint, both submodules present and clean, and the shell as decided
npm run build     # -> dist/: the app's documents and the client's public files
npm run preview   # http://127.0.0.1:4173 : the built app, for a desktop browser
```

`npm run check` also reads the shell against the table of the native capability boundary of
`TD-004_spec.md` (`scripts/check-shell.mjs`): one capability with no permission, the isolation
pattern, no asset protocol, the policy as decided, the window and its smallest size, the
identifier, the navigation denied, the two addresses of Windows, the loopback only for development, and no bundle section for iOS.

`npm run build` runs five steps: it checks the submodules, copies the client's `public/` into
`public/`, writes one host stub per verified app from the catalog, runs Vite, and moves the
generated documents to the root of `dist/`.

For the chain that `hps.sh` prepares, the build takes that chain's data from the tools folder
(`superlexicon_tools/superlexicon_app/`):

```bash
SLX_LOCAL_OVERLAY=hps_app_bundles SLX_LOCAL_DEPLOYMENTS=local-deployments.json npm run build
```

The development and preview servers of Vite deliver a bundle file as stored bytes. Their
static file handler would declare `.html.gz` files as gzip-encoded, the browser would unpack
them unseen, and the SDK's check of a bundle would fail for every app (`vite.config.ts`).

## The desktop app

There is no tool for it. On macOS, in this repository:

```bash
npm run build
HOMEBREW_NO_AUTO_UPDATE=1 npm run tauri -- build --debug --bundles app
# -> src-tauri/target/debug/bundle/macos/SuperLexicon.app
open src-tauri/target/debug/bundle/macos/SuperLexicon.app
osascript -e 'quit app "SuperLexicon"'
```

The first build compiles the shell for minutes; a build after it embeds the web build again.
Without `--bundles app` a `.dmg` is made too. Without `--debug` the build is a release build, in
`src-tauri/target/release/bundle/`, not signed and not notarized (3 min 15 s and 12 MB on
2026-12-17). Its web build is to be made with `SLX_BUILD_TYPE=release` first, which makes the app
start with the public Subnet 1: nothing sets that by itself.

On this Mac the Tauri CLI stops for Homebrew unless `HOMEBREW_NO_AUTO_UPDATE=1` is set. A debug
build has the inspector of the web view on, as the library of the shell does where the Rust code
is not optimised; a release build has it off.

The app keeps what its pages keep (the list of the last start, the settings, the installed apps)
in `~/Library/WebKit/com.superlexicon.desktop/`, and the shell writes its log to
`~/Library/Caches/com.superlexicon.desktop/shell.log`. To start from nothing, remove both
folders. On Linux the log is in `~/.cache/com.superlexicon.desktop/`, and on Windows in
`%LOCALAPPDATA%\com.superlexicon.desktop\` (read in the source of the shell's library; seen on
neither system).

On Linux and on Windows the commands are the same, on that system. What each needs to build is
in `TD-003_spec.md`, "Linux and Windows". `npm run tauri -- dev` opens the shell with the page
loaded from the dev server of Vite, for iteration on a trusted network only.

## Variables of the web build

They are set at build time, and nothing else from the environment reaches the code.

| Variable | Values | Default |
| :--- | :--- | :--- |
| `SLX_BUILD_TYPE` | `release` for a release build. A release build starts with the public Subnet 1, any other with the local testnet. The Settings screen names the type | not set, so a debug build |
| `SLX_NETWORK` | `local` or `public`: the network the app starts with, before the default of the build type. A choice made in Settings comes before both | by build type |
| `SLX_LOCAL_HOST` | Address of the local node. The app and the chain run on the same computer, so it is the loopback | `127.0.0.1` |
| `SLX_LOCAL_OVERLAY` | A folder with a `manifest.json` and `*.html.gz` that replace the bundled app bundles | not set |
| `SLX_LOCAL_DEPLOYMENTS` | The deployments data of the local chain (`local-deployments.json` of `hps.sh init-app-store`), which the local profile reads. Without it the committed data of the client is copied there | not set |
| `SLX_DIAGNOSTICS` | `1`: the checks run at every start and stay on the store's page. `open`: the store presses GET on an app, opens it, and the page of the app checks itself. `settings`: the store presses its link to Settings, and the screen checks itself. `apps`: the app walks its apps, see "The checks" | not set |

## The checks

With `?diag` in the address of a page, or built with `SLX_DIAGNOSTICS`, a page runs its checks
and shows each answer as soon as it is in. They read and write only the app's own storage; none
of them sends a transaction. The two that change something press GET and UPDATE, as a user does.

- In the store: the checks of spike S2 (`TD-003_spec.md`), and those of the store: the list of
  the catalog (AC1), GET (AC2), UPDATE (AC5), the cache with the node stopped (AC4), the start of
  the page held up by the SDK or not (F16), the rule for the address the SDK guesses on Windows,
  the navigation denied by the shell (AC8), and the content security policy in force, as decided
  (AC8).
- A link that leaves the app: check `18-links` clicks one, to an address that does not exist,
  and reads the notice. On the page of an app it is `H5-links`, and the walk of the apps reads
  the notice on every page of an app.
- An update: check `12-update` presses UPDATE on the first card that offers it, and reads the
  record, the bundle in the cache and its hash. When no card offers UPDATE, it asks the chain
  whether a new release of an installed app is there; when none is, the answer is "not asked".
- In the page of an app: whether the app took over the page, how soon, whether the node was
  reachable, and whether the policy refused anything on the page.
- On the Settings screen (`/settings?diag` in a browser, or `SLX_DIAGNOSTICS=settings`): the walk
  of the screen (`src/boot/settings-walk.ts`). The screen reads the network it is on, presses
  the other one, reads it there, presses the first one back, and reads it a third time (AC7).
  Its report names the three readings and says whether the switch needed a build. The walk
  leaves the choice of network as it found it.
- The walk of the apps (`?diag=apps` in a browser, or `SLX_DIAGNOSTICS=apps`;
  `src/boot/apps-walk.ts`): the store presses GET, then OPEN, on each app of the catalog; the
  page of each app reads what is on screen and what the policy refused, then presses "← Store".
  The last page of the store reports one line per app (AC3 and AC8). A walk keeps its place from
  page to page of one opening of the window. When the app is started again, a walk that was cut
  short is not gone on with. Its times are those of a window in front: when another window covers
  the app, the pages come on screen later (F93 of `TD-004_spec.md`).

In the app, the store hands its report to the shell's `ping` command, which writes it to the
shell's log (see "The desktop app" for where). The page of an app cannot: the frame that
forwards a call to the shell is replaced with the rest of the page when an app takes it over.
That report is on the screen.

## Tests

Decided on 2026-12-18 (`TD-004_spec.md`, D29). Two parts, two scripts:

```bash
npm test           # the unit tests: the app's own code that needs no page
npm run test:e2e   # the end-to-end tests: the web build in WebKit and in Chromium
```

**The unit tests** (Vitest). Each file sits beside its module, `src/**/*.test.ts`; the tests of
the build scripts are `scripts/*.test.mjs`. They cover the routes of the URL contract, the rule
for a link that leaves the app, the refusal of the LAN validators and of the address the SDK
guesses on Windows, the reading of the catalog, the report of what the policy refused, the host
documents the build makes, the place of the walk of the apps, and what says whether a page is in
the shell. They run in Node, in about three seconds. `npm run check` type-checks and lints them
with the rest of `src/`.

**The end-to-end tests** (Playwright), `e2e/*.spec.ts`. They build the app, serve the build as
`npm run preview` serves it, and open it in WebKit and in Chromium, at 1280×800 and at 800×600.
Each test waits until the page says that its checks are over, reads them as a person reads them
from the page, and fails on the first line that says `FAILED`:

| Test | What it holds |
| :--- | :--- |
| `store.spec.ts` | The store with `?diag`: every check passes, 22 cards, and the page is not wider than the window. And a real click on the storefront's link to GitHub: the notice comes, and no window opens |
| `apps-walk.spec.ts` | The walk of the apps: 22 of 22 on screen, the policy out of their way, and the notice for a link that leaves the app on every page |
| `settings.spec.ts` | The walk of Settings: three readings, and one build |
| `app-page.spec.ts` | The page of an installed app: it takes over the page, and its checks pass |

A run is twenty tests, in about three minutes.

The end-to-end tests need three things that are not in the repository:

1. **The local chain, with its data.** The build is made with the catalog and the deployments data
   of that chain, and GET installs from its node. The tools of TD-001 and TD-002 make them
   (`superlexicon_tools/superlexicon_app/`). The folder is looked for next to this repository;
   `SLX_TOOLS_DIR` names it when it is elsewhere. Before any test runs, the suite asks the node
   at `127.0.0.1:18545` whether it is up, and says how to start it when it is not.
2. **The two browsers of Playwright.** They are downloaded once, into the cache folder of the
   user (`~/Library/Caches/ms-playwright` on macOS; 913 MB on 2026-12-18): `npm run test:browsers`.
3. **The network**, for the walk of Settings, which reads the block number of the public node.

The server of the tests listens on port 4180, so that it does not stand in the way of the one on
4173. `npm run test:e2e` type-checks the tests first (`tsconfig.e2e.json`). A run that fails
leaves its traces in `test-results/`.
