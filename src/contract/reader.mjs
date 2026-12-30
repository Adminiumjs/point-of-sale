// SPDX-License-Identifier: MIT
/**
 * Preloaded into the contract's Adminium (`node --import`) when
 * `CONTRACT_READER_PORT` is set: the counter of the engine's demo card reader,
 * spoken to over HTTP on that port, as a customer at the counter acts on it.
 *
 *   GET  /code?pairing=…            the code the reader shows while pairing
 *   POST /tap {card, tip}            the card on the reader: `succeeds` (with a
 *                                    tip) or `declined`
 *   POST /refund {paymentRef, amount}  money given back at the service itself: its ref
 *   POST /online {online}            the reader drops off the network, or comes back
 *   POST /answers {next}             what the service answers to the next charges sent,
 *                                    one by one: `lost` (the reader has the amount, the
 *                                    answer never comes), `held` (the same, and it comes
 *                                    at /release), `refused` (for good, nothing sent)
 *   POST /release                    the held answers go out
 *
 * Only the demo reader (test mode, no money) is reached; the server itself is
 * run as built.
 */
import { createServer } from 'node:http';
import { register } from 'node:module';

register('./reader-hooks.mjs', import.meta.url);

const answers = [];
const held = [];
/** Every charge sent to the demo reader passes here: answered as it is, unless a test said otherwise. */
globalThis.__contractAnswer = async (send) => {
  const how = answers.shift();
  if (how === undefined) return send();
  if (how === 'refused') return { ok: false, code: 'CREDENTIALS_REFUSED', providerMessage: 'The key was not accepted.', retryable: false };
  const sent = await send();
  if (how === 'lost') return { ok: false, code: 'UNAVAILABLE', providerMessage: 'No answer.', retryable: true };
  await new Promise((resolve) => held.push(resolve));
  return sent;
};

const port = Number(process.env.CONTRACT_READER_PORT);
if (Number.isFinite(port) && port > 0) {
  const reader = () => globalThis.__contractDemoReader;
  const body = (request) =>
    new Promise((resolve) => {
      let text = '';
      request.on('data', (chunk) => (text += chunk));
      request.on('end', () => {
        try {
          resolve(text === '' ? {} : JSON.parse(text));
        } catch {
          resolve({});
        }
      });
    });
  const reply = (response, status, value) => {
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(JSON.stringify(value));
  };
  createServer(async (request, response) => {
    const demo = reader();
    if (demo === undefined) return reply(response, 409, { error: 'no demo reader yet' });
    const url = new URL(request.url ?? '/', 'http://counter');
    if (request.method === 'GET' && url.pathname === '/code') {
      const pairing = demo.pairings.get(url.searchParams.get('pairing') ?? '');
      return pairing === undefined ? reply(response, 404, { error: 'no such pairing' }) : reply(response, 200, { code: pairing.code });
    }
    if (request.method === 'POST' && url.pathname === '/tap') {
      const { card = 'succeeds', tip = '0' } = await body(request);
      const charge = [...demo.charges.values()].find((one) => one.state === 'on_reader');
      if (charge === undefined) return reply(response, 409, { error: 'nothing is on the reader' });
      if (card === 'declined') charge.state = 'declined';
      else {
        charge.state = 'succeeded';
        charge.tip = String(tip);
        charge.paymentRef = `tmp_contract_${Date.now().toString(36)}`;
      }
      return reply(response, 200, { ref: charge.ref, state: charge.state });
    }
    if (request.method === 'POST' && url.pathname === '/refund') {
      const { paymentRef, amount, currency } = await body(request);
      const ref = `tmrf_contract_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      demo.refunds.set(ref, { ok: true, ref, paymentRef, status: 'succeeded', amount, currency, failureMessage: null });
      return reply(response, 200, { ref });
    }
    if (request.method === 'POST' && url.pathname === '/online') {
      const { online = true } = await body(request);
      for (const [id, one] of demo.readers) demo.readers.set(id, { ...one, online: online === true, lastSeenAt: online === true ? Date.now() : one.lastSeenAt });
      return reply(response, 200, { online: online === true });
    }
    if (request.method === 'POST' && url.pathname === '/answers') {
      const { next = [] } = await body(request);
      answers.splice(0, answers.length, ...next);
      return reply(response, 200, { next: answers });
    }
    if (request.method === 'POST' && url.pathname === '/release') {
      const out = held.splice(0);
      for (const go of out) go();
      return reply(response, 200, { released: out.length });
    }
    return reply(response, 404, { error: 'no such door' });
  }).listen(port, '127.0.0.1');
}
