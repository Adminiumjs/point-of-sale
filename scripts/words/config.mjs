// SPDX-License-Identifier: MIT
/**
 * THIS APP'S WORDS: WHERE THEY WERE, AND WHICH FILES ARE WHICH SIDE'S.
 *
 * `convert.mjs` reads this. The other scripts here are the same in every app;
 * an app that copies them writes its own of this file.
 */

/** The screens' modules, one per language, and the language each is in (lower-case names: `zh-cn.ts` is zh-CN). */
const MESSAGE_FILES = {
  'en.ts': 'en-US',
  'de.ts': 'de-DE',
  'fr.ts': 'fr-FR',
  'cs.ts': 'cs-CZ',
  'da.ts': 'da-DK',
  'zh-cn.ts': 'zh-CN',
  'zh-tw.ts': 'zh-TW',
  'ar.ts': 'ar-EG',
};

export default {
  /** `|` plural forms, one per plural category of the language. */
  plural: 'pipe',

  /**
   * The plural categories the app's own runtime wrote each language's `|` forms in before the folder (its
   * `PLURAL_ORDER`): a word moves with every category given the form that runtime showed (`pipe.mjs`).
   */
  pluralOrder: {
    'en-US': ['one', 'other'],
    'de-DE': ['one', 'other'],
    'fr-FR': ['one', 'other'],
    'da-DK': ['one', 'other'],
    'cs-CZ': ['one', 'few', 'other'],
    'zh-CN': ['other'],
    'zh-TW': ['other'],
    'ar-EG': ['zero', 'one', 'two', 'few', 'many', 'other'],
  },

  /**
   * The screens' words before the folder: one module per language in `src/i18n/messages` (layout `per-language`),
   * gathered by its `index.ts`.
   */
  screens: { layout: 'per-language', dir: 'src/i18n/messages', area: 'messages', files: MESSAGE_FILES, others: ['index.ts'] },

  /**
   * The manifest's labels: written in `manifest.json` itself, every language beside the English (layout `inline`).
   * A label that needs another word where it stands is keyed `English#<id>` in the folder. The words of the
   * booking page's texts box are not read: the consent log keeps them with each yes, as the guest read them. The
   * block `points` (points to check) is not read either: its words are in `src/legal/points-to-check.json`.
   */
  manifest: { layout: 'inline', file: 'manifest.json', skip: ['textConsent', '/points'] },

  /**
   * The source files a key is looked for in, and those that name nothing: tests, the words' own modules, the
   * manifest's test kit and the contract proofs.
   */
  scan: { root: 'src', skip: ['src/i18n', 'src/testing', 'src/contract'] },

  /**
   * The files only one side draws. The guests' pages (and the skin they wear) are the customer side; the till's
   * screens and parts are the staff side. Every other file (the stores, the data, the start-up, the nav) may be
   * read by either, so its words are `shared`.
   */
  sides: {
    customer: ['src/guests/', 'src/skin/'],
    staff: ['src/screens/', 'src/components/', 'src/app/App.tsx'],
  },

  /** No review ledger: the app kept none before the folder, so there is no `translations/status/` to write. */
  status: undefined,

  /**
   * Keys nobody may change on a server in the languages the app ships: the texts box's two lines. The till records
   * a guest's yes with them (`wordingOf`, `state/store.ts`), and the booking page's box says the same words (the
   * manifest's `textConsent` wording, held equal by `manifest.texts.test.ts`), so the words on the page must be the
   * words shipped. A first run writes these into `index.json`; after that the folder's own list stands.
   */
  locked: ['guest.textsLabel', 'guest.textsSub'],

  /** Keys read on signed-out screens, or announced: none named. */
  sensitive: [],
  accessibleNames: [],
};
