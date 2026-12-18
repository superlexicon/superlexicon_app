import type { FullConfig } from '@playwright/test';

/**
 * The end-to-end tests need the chain for the app, with its data (to_do/TD-002_spec.md): the
 * build is made with its catalog and its deployments data, and GET installs from its node.
 * Said here, once, before any test runs, in a message a person can act on.
 */
export default async function globalSetup(_config: FullConfig): Promise<void> {
  let answered = false;
  try {
    const response = await fetch('http://127.0.0.1:18545', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }),
      signal: AbortSignal.timeout(5_000),
    });
    answered = response.ok && /"result"/.test(await response.text());
  } catch {
    answered = false;
  }
  if (!answered) {
    throw new Error(
      'The node of the local chain does not answer on 127.0.0.1:18545. The end-to-end tests install apps from it. ' +
        'Start it: superlexicon_tools/superlexicon_app/lexicon_node.sh start',
    );
  }
}
