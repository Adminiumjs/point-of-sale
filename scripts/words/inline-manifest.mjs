// SPDX-License-Identifier: MIT
/**
 * CODEMOD (LAYOUT `inline`): THE MANIFEST'S LABELS, WRITTEN IN THE MANIFEST.
 *
 * An app whose manifest is a JSON file written by hand gives each label every
 * language where it stands:
 *
 *   "label": { "en-US": "Stage", "de-DE": "Phase", "fr-FR": "Étape", … }
 *
 * The folder's `manifest` part keys a label by its English, one word per
 * language. This reads it from those maps, and writes it back into them: the
 * folder is where a label's translations are written, and the manifest is
 * written from it (`npm run words`, and at build), so the two never drift.
 *
 * One English may need two words where it stands ("Sent" of a receipt, "Sent"
 * of a text). Then the place that says the other word is keyed by its English
 * and where it sits, `English#<id>`, in the folder too (Adminium reads such a
 * key at that place before the plain English):
 *
 *   "Sent": "Envoyé", "Sent#table:texts.status.sent": "Envoyée"
 *
 * The id is the place's, never written in the manifest (a label map holds
 * only languages):
 *
 *   a table's plural label            `table:<table>`  (a table with no plural: its label)
 *   a table's label beside a plural   `table:<table>.one`
 *   a column's label                  `table:<table>.<column>`
 *   a choice of a column              `table:<table>.<column>.<value>`
 *   a nav group's label               `group:<key>`
 *   a nav link's label                `link:<ref>`
 *   a module's label                  `part:<id>`
 *   a rule's name                     `rule:<key>`
 *   any other label                   `part:` and its path by names, less `config` and `layout`
 *                                     (`part:pages.pos-dashboard.items.1.titles`)
 *
 * The first run (the folder has no word for an English yet) takes, for each
 * language, the word most of its places say (the first met on a tie) as the
 * plain English's, and keys every place that says another word in any
 * language `English#<id>`, with all of its words. After that the folder is
 * the source, and the manifest's words are what is written from it: a word
 * changed in a map by hand is put back, unless its English is new to the
 * folder (then it is read as the first run reads it). A place-keyed word the
 * folder holds for a place that no longer says that English stops the run, so
 * a word is never kept for another label.
 *
 * A map whose values are not all strings is not a label (an e-mail's
 * languages). The config's `skip` names places a label must never be read
 * from, by a part of their path (`textConsent`: the words a customer agrees
 * to, which a log keeps as they read them), or as `/name` a whole block at
 * the manifest's top, whatever else in it has that name.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { ENGLISH, jsonText } from './folder.mjs';

const IDS = ['ref', 'key', 'id', 'name'];

/** Where a label sits, as Adminium names it (`folder.ts`, `SPLIT_ID`). */
export const SPLIT_ID = /^(?:nav|group|link|part|table|rule):[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** How an item of an array is named in a place: by an id unique among its siblings, else by its index. */
function itemName(items, at) {
  const item = items[at];
  if (item !== null && typeof item === 'object' && !Array.isArray(item)) {
    for (const field of IDS) {
      const value = item[field];
      if (typeof value === 'string' && items.filter((other) => other !== null && typeof other === 'object' && other[field] === value).length === 1) return `${field}=${value}`;
    }
  }
  return `#${String(at)}`;
}

const isLabel = (value) => value !== null && typeof value === 'object' && !Array.isArray(value) && typeof value[ENGLISH] === 'string' && Object.values(value).every((text) => typeof text === 'string');

const TABLE = /^requiredSchema\.tables\[ref=([^\]]+)\]\.(label|labelPlural)$/;
const COLUMN = /^requiredSchema\.tables\[ref=([^\]]+)\]\.columns\[ref=([^\]]+)\]\.label$/;
const CHOICE = /^requiredSchema\.tables\[ref=([^\]]+)\]\.columns\[ref=([^\]]+)\]\.rules\.enumLabels\.labels\.([^.[\]]+)$/;
const GROUP = /^navGroups\[key=([^\]]+)\]\.label$/;
const LINK = /^navLinks\[ref=([^\]]+)\]\.label$/;
const MODULE = /^modules\[id=([^\]]+)\]\.label$/;
const RULE = /^automations\[key=([^\]]+)\]\.name$/;

/**
 * The id of the place a label sits at, for its key `English#<id>`; `places`
 * is every label's place (a table's label takes the table's id when it has no
 * plural). The id may not be one Adminium takes (too long): `splitKey` says so
 * when a word needs it.
 */
export function placeId(place, places = new Set()) {
  let m = TABLE.exec(place);
  if (m !== null) return m[2] === 'labelPlural' || !places.has(`requiredSchema.tables[ref=${m[1]}].labelPlural`) ? `table:${m[1]}` : `table:${m[1]}.one`;
  if ((m = COLUMN.exec(place)) !== null) return `table:${m[1]}.${m[2]}`;
  if ((m = CHOICE.exec(place)) !== null) return `table:${m[1]}.${m[2]}.${m[3]}`;
  if ((m = GROUP.exec(place)) !== null) return `group:${m[1]}`;
  if ((m = LINK.exec(place)) !== null) return `link:${m[1]}`;
  if ((m = MODULE.exec(place)) !== null) return `part:${m[1]}`;
  if ((m = RULE.exec(place)) !== null) return `rule:${m[1]}`;
  const named = place
    .replace(/\[(?:ref|key|id|name)=([^\]]+)\]/g, '.$1')
    .replace(/\[#(\d+)\]/g, '.$1')
    .replace(/\.(?:config|layout)(?=\.)/g, '')
    .replace(/[^A-Za-z0-9._-]/g, '-');
  return `part:${named}`;
}

/** The key of a label's words at its own place, or an error naming the place when its id is not one Adminium takes. */
export function splitKey(english, id, place) {
  if (!SPLIT_ID.test(id)) throw new Error(`The label at ${place} ("${english}") needs its own words there, and its place's id "${id}" is not one Adminium takes (at most 64 letters, digits, ".", "_" or "-" after the kind).`);
  return `${english}#${id}`;
}

/** Every label map of a manifest, in the order met: `[{ place, id, map }]` (the map itself, so a writer can change it). */
export function labelsOf(manifest, skip = []) {
  const out = [];
  const walk = (value, place) => {
    if (skip.some((part) => (part.startsWith('/') ? place === part.slice(1) : place.split(/[.[\]]/).includes(part)))) return;
    if (Array.isArray(value)) {
      value.forEach((item, at) => walk(item, `${place}[${itemName(value, at)}]`));
      return;
    }
    if (value === null || typeof value !== 'object') return;
    if (isLabel(value)) {
      out.push({ place, map: value });
      return;
    }
    for (const [key, inner] of Object.entries(value)) walk(inner, place === '' ? key : `${place}.${key}`);
  };
  walk(manifest, '');
  const places = new Set(out.map((label) => label.place));
  return out.map((label) => ({ ...label, id: placeId(label.place, places) }));
}

/** The word most maps of one English say in one language (the first met on a tie). */
function mostSaid(texts) {
  const count = new Map();
  for (const text of texts) count.set(text, (count.get(text) ?? 0) + 1);
  let best;
  for (const [text, n] of count) if (best === undefined || n > count.get(best)) best = text;
  return best;
}

/** The English a manifest key is the label of: the key without the place it is split by. */
export const englishOfKey = (key) => key.replace(/#(?:nav|group|link|part|table|rule):[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, '');

/**
 * The `manifest` part as `{ tag: { key: text } }` and the file to write (the
 * manifest with its words from the folder), or null when the manifest is not
 * there. `folder` is the folder as read now, or null.
 */
export async function read(appDir, { file, skip = [] }, folder = null) {
  const path = join(appDir, file);
  if (!existsSync(path)) return null;
  const manifest = JSON.parse(readFileSync(path, 'utf8'));
  const labels = labelsOf(manifest, skip);
  const held = folder?.words.manifest ?? null;
  const heldEnglish = held?.[ENGLISH] ?? null;
  const isNew = (english) => heldEnglish === null || !(english in heldEnglish);

  // Every English and, per language, what its maps say, in the order met.
  const said = new Map();
  for (const { map } of labels) {
    const english = map[ENGLISH];
    if (english.trim() === '') throw new Error(`${file}: a label's English is empty.`);
    if (english.includes('#') && englishOfKey(english) !== english) throw new Error(`${file}: the label "${english}" ends the way a place-keyed word does.`);
    const byTag = said.get(english) ?? said.set(english, new Map()).get(english);
    for (const [tag, text] of Object.entries(map)) {
      if (tag === ENGLISH) continue;
      (byTag.get(tag) ?? byTag.set(tag, []).get(tag)).push(text);
    }
  }

  // The plain English's words: the folder's, or most places' for an English new to it.
  const plain = {};
  for (const [english, byTag] of said) {
    const own = { [ENGLISH]: english };
    for (const [tag, texts] of byTag) own[tag] = (isNew(english) ? undefined : held[tag]?.[english]) ?? mostSaid(texts);
    // A language the folder has a word in, for an English no map gives that language: the folder's word stands.
    if (!isNew(english)) for (const [tag, words] of Object.entries(held)) if (own[tag] === undefined && words[english] !== undefined) own[tag] = words[english];
    plain[english] = own;
  }

  // The words, key by key in the order met: an English where it is first met, a place's own words where it sits.
  const keyed = new Map();
  for (const { place, id, map } of labels) {
    const english = map[ENGLISH];
    if (!keyed.has(english)) keyed.set(english, plain[english]);
    let own;
    if (isNew(english)) {
      if (Object.entries(map).some(([tag, text]) => text !== plain[english][tag])) own = { ...map };
    } else {
      const key = `${english}#${id}`;
      if (heldEnglish[key] !== undefined) own = Object.fromEntries(Object.entries(held).filter(([, words]) => words[key] !== undefined).map(([tag, words]) => [tag, words[key]]));
    }
    if (own === undefined) continue;
    const key = splitKey(english, id, place);
    if (keyed.has(key)) throw new Error(`${file}: two labels "${english}" sit at ${id}.`);
    keyed.set(key, own);
  }
  // A place-keyed word the folder holds that no place claims is a word for a label that is not there any more.
  for (const key of Object.keys(heldEnglish ?? {})) {
    if (keyed.has(key) || englishOfKey(key) === key) continue;
    throw new Error(`translations/manifest: "${key}" is the words of "${englishOfKey(key)}" at ${key.slice(englishOfKey(key).length + 1)}, and no label there says that any more. Remove it, or key it by the English that is there now.`);
  }

  const words = {};
  for (const [key, own] of keyed) for (const [tag, text] of Object.entries(own)) (words[tag] ??= {})[key] = text;
  const tags = [ENGLISH, ...Object.keys(words).filter((tag) => tag !== ENGLISH)];
  const ordered = Object.fromEntries(tags.map((tag) => [tag, words[tag]]));

  return { words: ordered, files: { [file]: jsonText(withLabels(manifest, ordered, skip)) } };
}

/**
 * A copy of the manifest with each label's languages written from `words`
 * (the folder's `manifest` part): a place's own words (`English#<id>`) where
 * the folder has them, else its English's. A language the folder has no word
 * for keeps the map's.
 */
export function withLabels(manifest, words, skip = []) {
  const out = structuredClone(manifest);
  const tags = Object.keys(words).filter((tag) => tag !== ENGLISH);
  for (const { id, map } of labelsOf(out, skip)) {
    const english = map[ENGLISH];
    const key = `${english}#${id}`;
    const placed = words[ENGLISH]?.[key] !== undefined;
    for (const tag of tags) {
      const text = (placed ? words[tag]?.[key] : undefined) ?? words[tag]?.[english];
      if (text !== undefined) map[tag] = text;
    }
  }
  return out;
}
