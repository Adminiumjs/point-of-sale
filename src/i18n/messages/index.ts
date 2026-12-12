/**
 * The message registry: the words this app ships, from `translations/`.
 *
 * The screens' words are in the folder Adminium reads (`translations/<part>/<tag>.json`):
 * `staff` (the till), `customer` (the guests' pages) and `shared` (both), each
 * key in one part only. This module is the only place that knows they are
 * separate: it puts the three parts of a language together, which is what the
 * runtime looks keys up in, under the words people changed in Adminium.
 *
 * A word is changed in the folder, never here (see "This app's words" in the
 * README); a new key goes into every language's file of its part, and
 * `npm run words` files it where its screen is.
 */
import type { ShippedTag } from '../locales';
import index from '../../../translations/index.json' with { type: 'json' };

import customerAr from '../../../translations/customer/ar-EG.json' with { type: 'json' };
import customerCs from '../../../translations/customer/cs-CZ.json' with { type: 'json' };
import customerDa from '../../../translations/customer/da-DK.json' with { type: 'json' };
import customerDe from '../../../translations/customer/de-DE.json' with { type: 'json' };
import customerEn from '../../../translations/customer/en-US.json' with { type: 'json' };
import customerFr from '../../../translations/customer/fr-FR.json' with { type: 'json' };
import customerZhCn from '../../../translations/customer/zh-CN.json' with { type: 'json' };
import customerZhTw from '../../../translations/customer/zh-TW.json' with { type: 'json' };
import sharedAr from '../../../translations/shared/ar-EG.json' with { type: 'json' };
import sharedCs from '../../../translations/shared/cs-CZ.json' with { type: 'json' };
import sharedDa from '../../../translations/shared/da-DK.json' with { type: 'json' };
import sharedDe from '../../../translations/shared/de-DE.json' with { type: 'json' };
import sharedEn from '../../../translations/shared/en-US.json' with { type: 'json' };
import sharedFr from '../../../translations/shared/fr-FR.json' with { type: 'json' };
import sharedZhCn from '../../../translations/shared/zh-CN.json' with { type: 'json' };
import sharedZhTw from '../../../translations/shared/zh-TW.json' with { type: 'json' };
import staffAr from '../../../translations/staff/ar-EG.json' with { type: 'json' };
import staffCs from '../../../translations/staff/cs-CZ.json' with { type: 'json' };
import staffDa from '../../../translations/staff/da-DK.json' with { type: 'json' };
import staffDe from '../../../translations/staff/de-DE.json' with { type: 'json' };
import staffEn from '../../../translations/staff/en-US.json' with { type: 'json' };
import staffFr from '../../../translations/staff/fr-FR.json' with { type: 'json' };
import staffZhCn from '../../../translations/staff/zh-CN.json' with { type: 'json' };
import staffZhTw from '../../../translations/staff/zh-TW.json' with { type: 'json' };

type Words = Readonly<Record<string, string>>;

/** One language's words: the shared part, then the guests' pages' and the till's (no key is in two). */
const language = (shared: Words, customer: Words, staff: Words): Words => ({ ...shared, ...customer, ...staff });

/** The words of every language the app ships, by tag. A language the server added has none here: it reads English under its changed words. */
export const MESSAGES: Record<ShippedTag, Words> = {
  'en-US': language(sharedEn, customerEn, staffEn),
  'de-DE': language(sharedDe, customerDe, staffDe),
  'fr-FR': language(sharedFr, customerFr, staffFr),
  'cs-CZ': language(sharedCs, customerCs, staffCs),
  'da-DK': language(sharedDa, customerDa, staffDa),
  'zh-CN': language(sharedZhCn, customerZhCn, staffZhCn),
  'zh-TW': language(sharedZhTw, customerZhTw, staffZhTw),
  'ar-EG': language(sharedAr, customerAr, staffAr),
};

/** Every key the app can ask for, typed off the English (the source of truth), so a typo in `t('…')` is a compile error. */
export type MessageKey = keyof typeof sharedEn | keyof typeof customerEn | keyof typeof staffEn;

/**
 * The keys no change on a server reaches in a language the app ships (`locked` in `translations/index.json`): the
 * texts box's lines, which the till records a guest's yes with. What a guest read must be what the log says they
 * agreed to.
 */
export const LOCKED: ReadonlySet<string> = new Set(index.locked);
