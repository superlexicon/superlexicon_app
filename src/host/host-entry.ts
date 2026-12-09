/**
 * Entry of the host document, the page a verified app takes over (development plan §3.2).
 *
 * The scaffold only proves that the document boots: the client's host runtime, which runs
 * the apps, is wired in development plan M3.
 */

// 1. The network profile, as in every document.
import { network } from '../boot/apply-network-profile';

// 2. Everything else. The client's host page loads both stylesheets of the SDK.
import '@superlexicon/sdk/ui/wallet.css';
import '@superlexicon/sdk/ui/inst.css';
import '../ui/scaffold.css';
import { loadBundledCatalog } from '../core/catalog';
import { diagnosticsRequested, formatDiagnostics, reportDiagnostics, runDiagnostics } from '../boot/diagnostics';

const mount = document.getElementById('app') as HTMLElement;

function text(tag: 'h1' | 'p', className: string, content: string): void {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = content;
  mount.append(node);
}

async function boot(): Promise<void> {
  if (network.error || !network.profile) {
    text('h1', '', 'SuperLexicon');
    text('p', 'stop', network.error?.message ?? 'The app could not apply its network profile.');
    return;
  }
  const catalogShownAtMs = performance.now();
  text('h1', '', 'Host document');
  text('p', 'note', `This page is where a verified app runs. The address asks for: ${location.pathname}${location.search || ''}.`);
  text('p', 'note', `Network: ${network.profile.name} (${network.profile.rpcUrl}). Opening apps is built in development milestone M3.`);

  if (!diagnosticsRequested()) return;
  const section = document.createElement('section');
  section.id = 'diagnostics';
  const heading = document.createElement('h2');
  heading.textContent = 'Diagnostics (spike S2), host document';
  section.append(heading);
  const pre = document.createElement('pre');
  pre.className = 'diagnostics';
  pre.textContent = 'The checks are running…';
  section.append(pre);
  mount.prepend(section);
  const results = await runDiagnostics({
    profile: network.profile,
    localHost: import.meta.env.SLX_LOCAL_HOST || '127.0.0.1',
    catalog: await loadBundledCatalog(),
    catalogShownAtMs,
    onProgress: (answers) => {
      pre.textContent = `${formatDiagnostics(answers)}\n[·] … running`;
    },
  });
  pre.textContent = formatDiagnostics(results);
  document.documentElement.dataset.diagnostics = 'done';
  window.dispatchEvent(new CustomEvent('slx:diagnostics-done'));
  // Last, and not waited for: the page has its answers whatever the shell does.
  void reportDiagnostics(results, 'S2 diagnostics (host document)');
}

boot().catch((error: unknown) => text('p', 'stop', `The host document could not start: ${error instanceof Error ? error.message : String(error)}`));
