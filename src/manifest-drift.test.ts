/**
 * `manifest.json` IS WRITTEN FROM `translations/`.
 *
 * The manifest gives every label its languages where it stands, and those words
 * are the folder's (`translations/manifest/<tag>.json`, keyed by the English, or
 * `English#<id>` where one place needs its own word). `npm run manifest` writes
 * them into the manifest, and every build runs it first. This fails when the two
 * differ: a word changed in the manifest by hand would be put back by the next
 * build, and one changed in the folder would not have reached the manifest yet.
 */
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

// @ts-expect-error — a build script, plain JavaScript with no types of its own.
import { labelsOf, withLabels } from '../scripts/words/inline-manifest.mjs';
// @ts-expect-error — as above.
import { readFolder } from '../scripts/words/folder.mjs';
// @ts-expect-error — as above.
import config from '../scripts/words/config.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const text = readFileSync(new URL('../manifest.json', import.meta.url), 'utf8');

describe('manifest.json', () => {
  it('is what the folder writes, byte for byte (run `npm run manifest`)', () => {
    const { words } = readFolder(ROOT) as { words: { manifest: Record<string, Record<string, string>> } };
    const skip = (config as { manifest: { skip: string[] } }).manifest.skip;
    expect(`${JSON.stringify(withLabels(JSON.parse(text), words.manifest, skip), null, 2)}\n`).toBe(text);
  });

  it('gives every label all eight languages', () => {
    const skip = (config as { manifest: { skip: string[] } }).manifest.skip;
    const short = (labelsOf(JSON.parse(text), skip) as { place: string; map: Record<string, string> }[]).filter(({ map }) => Object.keys(map).length !== 8).map(({ place }) => place);
    expect(short).toEqual([]);
  });
});
