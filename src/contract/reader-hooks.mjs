// SPDX-License-Identifier: MIT
/**
 * Module hooks for the contract's Adminium (registered by `reader.mjs`): the
 * engine's demo card reader keeps what is on it in memory, and a test drives
 * it in process. Over HTTP nothing reaches it, so its module is handed to the
 * contract's counter (`reader.mjs`) as it loads: its readers, pairings and
 * charges become reachable from the counter, and what it answers to a charge
 * goes through the counter, which may keep the answer back. Nothing else changes.
 */
export async function load(url, context, nextLoad) {
  const loaded = await nextLoad(url, context);
  if (!/\/add-on-contracts\/dist\/terminal-demo\.js$/.test(url)) return loaded;
  const source = typeof loaded.source === 'string' ? loaded.source : new TextDecoder().decode(loaded.source);
  const anchor = 'const refunds = new Map();';
  if (!source.includes(anchor)) throw new Error('the demo card reader changed shape: the contract counter cannot reach it');
  const send = 'async sendToReader(input) {';
  if (!source.includes(send)) throw new Error('the demo card reader changed shape: the contract counter cannot keep its answers back');
  return {
    ...loaded,
    source: source
      .replace(anchor, `${anchor}\n    globalThis.__contractDemoReader = { readers, pairings, charges, refunds };`)
      .replace(send, `async sendToReader(input) {\n                return globalThis.__contractAnswer(() => this.contractSend(input));\n            },\n            async contractSend(input) {`),
  };
}
