# Point of Sale

A complete, open-source **point-of-sale** example for cafes and restaurants — staff login, floor plan, order building with modifiers, split payments, a simulated card reader, receipts, and a kitchen display. Built with Vite + React + TypeScript, no backend required: it runs entirely on built-in demo data.

**Live demo → [adminium.dev/demo/point-of-sale](https://adminium.dev/demo/point-of-sale)**

The demo card beside it switches screens — the till, its tools and the guest booking pages — flips between **Restaurant** and **Retail** service modes, toggles **online/offline**, and changes the **theme** and the **language**. The app speaks to the card through `src/demoBridge.ts`; what the card offers is declared in `src/demo-card.ts`.

The demo also shows what the till does with **Offers & gift cards** and **Inventory** attached (see [Add-ons](#add-ons)) — an offer that applies by itself, a discount code, a staff discount held to a limit, a gift card paid from at Pay, and how many are left on a shelf. It has no server and calls no add-on: the demo café's own shop answers from memory ([`src/data/demoShop.ts`](src/data/demoShop.ts)) with the café's own figures, worked out by the till's own arithmetic. The card types the café's code and its gift card for you; a card's code is never shown, only its last four.

**Not a certified till.** The app signs no sales, reports nothing to a tax office and comes with no certificate. Several countries, among them Germany, Austria, France, Italy and Denmark, have rules for tills, also for card payments. Ask before you take money with it there; **Points to check** in Adminium Studio says what we know and whom to ask.

---

## What's inside

- **Login** — staff chips, a PIN pad that auto-verifies at 4 digits (shake on error), and an opening-float drawer count.
- **Register** — quick-add favourites, category filter + density toggle, a menu grid, a **modifier bottom-sheet** (size / milk / extras / seat / note with live price deltas), and a ticket pane that merges identical lines by a composite key. Hold / Send, coursing by seat, and **type-VOID-to-confirm** for sent items.
- **Payment** — tip presets, a cash keypad with change, a card reader paired in Adminium or a standalone terminal's slip (the demo keeps a **simulated card reader**: waiting → reading → approved / declined), QR with the ticket's pay link while guests can pay online, and a **split-payment ledger** (even + fraction splits with last-payer remainder absorption). See [Taking cards through Adminium](#taking-cards-through-adminium-from-033).
- **Receipt** — printable receipt facsimile (the till's own, printed at once, offline too), an emailed receipt when Invoices & Receipts is attached (see [Add-ons](#add-ons)), new order.
- **Floor** — zones, live table states, seat/auto-hold flow.
- **Kitchen display** — three-column bump flow with an all-day aggregate.
- Held-tickets tray, move / merge, discount & comps.
- **Customer display** — the guest's view of their order: the items, the money, the tip (the same buttons as Payment, custom amount on a keypad — and Payment keeps the guest's choice), then a signature and how they want their receipt. The choice is kept on the ticket and shown on the receipt screen; an address the guest typed there fills in the receipt screen's Email form. Email is offered only while the till can send one; Text only when the guest agreed to texts for the number on file (see [Texts](#texts-from-adminium-0377)).
- **Pickup** — mark a ticket for pickup (at the till or by phone, with the name and number to call), and work the queue in three lanes: Start, Mark ready, Hand off; Notify texts the guest that it is ready, through Adminium, and the card says what came of it (see [Texts](#texts-from-adminium-0377)). A paid order waits until it is collected.
- **Gift cards** — look a card up by its code (or scan it), put money on it through the ticket — untaxed, and credited once the ticket is paid — pay a ticket from it, issue a new one, and see its history. A refund of a sale paid by gift card can go back onto the card.
- **Loyalty & rewards** — find a member by phone, member number or name (or scan their code), enroll someone new, put them on the ticket, and spend their points on a reward that joins the ticket free. Points are earned when the ticket is paid — one per whole unit spent on goods — and a tier follows every point ever earned (Silver, Gold from 1,000, Platinum from 2,500). With the Offers add-on the shop can keep its guests' points there instead (see [Guests' points in Offers](#guests-points-in-offers)).

Money math is exact: tax is **8.25%** in the demo (a shop can have up to three rates, see [Several tax rates](#several-tax-rates-from-0312)), tip presets are **0 / 10 / 15 / 20%**, and split rounding matches the design to the cent.

---

## Deploy

### Deploy to Vercel

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/Adminiumjs/point-of-sale&project-name=point-of-sale&repository-name=point-of-sale)

`https://vercel.com/new/clone?repository-url=https://github.com/Adminiumjs/point-of-sale&project-name=point-of-sale&repository-name=point-of-sale`

### Deploy to DigitalOcean

[![Deploy to DO](https://www.deploytodo.com/do-btn-blue.svg)](https://cloud.digitalocean.com/apps/new?repo=https://github.com/Adminiumjs/point-of-sale/tree/main)

`https://cloud.digitalocean.com/apps/new?repo=https://github.com/Adminiumjs/point-of-sale/tree/main`

A DigitalOcean App Platform spec is included at [`.do/deploy.template.yaml`](.do/deploy.template.yaml).

### Host anywhere

It's a static single-page app — `npm run build` produces a plain `dist/` you can serve from any static host (Netlify, Cloudflare Pages, S3 + CloudFront, GitHub Pages, nginx, …). A multi-stage **Docker** image is provided that builds the app and serves it with Caddy:

```bash
docker build -t point-of-sale .
docker run -p 8080:80 point-of-sale   # → http://localhost:8080
```

---

## Full implementation (self-host)

There are two ways to run Point of Sale:

**1 · One-click frontend (Vercel / DigitalOcean).** The deploy buttons above ship the **POS terminal only**, running on the bundled demo catalogue — which now uses **real product photography**. No database, no backend: a static SPA you can hand to a café to try in a minute.

**2 · Full self-host (Docker Compose).** [`docker-compose.yml`](docker-compose.yml) brings up the whole product — a Postgres database seeded by default, an auto-generated Adminium admin dashboard, and the POS terminal:

```bash
cp .env.example .env      # optional for local; REQUIRED beyond your laptop
docker compose up
```

- **`pos-db`** — Postgres 16. On first boot it applies [`db/schema.sql`](db/schema.sql), then [`db/demo-toolkit.sql`](db/demo-toolkit.sql), then runs [`db/init-demo.sh`](db/init-demo.sh), which loads [`db/seed.sql`](db/seed.sql) unless you set `DEMO_DATA=0`: the same 25-item menu, prices, and **real images** the terminal ships.
- **`adminium`** — an Adminium instance pre-pointed at the `pos` database. It imports that connection and **auto-generates the back-office** (menu, tickets, payments, shifts) — see [`manifest.json`](manifest.json). Finish the ~1-minute setup wizard the first time.
- **`web`** — the POS terminal SPA, built and served by Caddy.

| Surface | URL |
| --- | --- |
| POS terminal | <http://localhost:8080> |
| Adminium back-office | <http://localhost:4600> |

The **same menu** appears in both, because both read the one `pos` database. Set a real `ADMINIUM_SECRET` (a 32-byte hex string — `openssl rand -hex 32`; see [`.env.example`](.env.example)) for any deployment beyond local dev.

> **Live data:** the terminal renders through a thin `DataSource` seam ([`src/data/source.ts`](src/data/source.ts)). Once the **browser-safe publishable key** ships, an HTTP source will read the same rows through the Adminium **records API** — the UI never changes. Today the terminal uses the built-in demo catalogue (now with real images).

### Demo data

The stack is seeded out of the box: `docker compose up` gives you the schema plus the demo menu, tickets, payments, and shifts, so the back-office has something to show on the first run. For an empty database with exactly the same schema, set `DEMO_DATA=0` in `.env` before the first `docker compose up`. Neither choice is permanent — four scripts drive it from then on:

| Command | What it does |
| --- | --- |
| `npm run demo:status` | What is loaded right now, table by table |
| `npm run demo:import` | Load `db/seed.sql` |
| `npm run demo:wipe` | Remove the demo rows — the schema and your own rows stay |
| `npm run demo:reset` | Wipe, then import a fresh copy |

A wipe deletes only the rows the seed added. They are tracked in a separate `adminium_demo` Postgres schema, so nothing is written to your tables. A demo row your own data still depends on is kept rather than force-deleted, and reported under `kept`. `ON DELETE CASCADE` still applies, though: deleting a demo ticket takes its `ticket_items` with it, including a line you added to that ticket yourself, and those rows are counted separately under `cascaded`. `wipe` and `reset` ask before they run — `npm run demo:wipe -- --yes` skips the question, which is what you need in a script, where there is nobody to ask. Set `DATABASE_URL` to point any of them at a Postgres elsewhere (Neon, Supabase, RDS) instead of the `pos-db` container.

The full reference, including how the tracking works, is in [db/README.md](db/README.md).

---

## Local development

Requires **Node 22**. Uses **npm** (a `package-lock.json` is committed).

```bash
npm install
npm run dev          # start the dev server
npm run build        # production build (base "/")  → dist/
npm run build:demo   # the hosted demo, served inside its card (base "/demo/point-of-sale/app/"; writes dist/demo.json)
npm run preview      # preview a production build locally
npm run typecheck    # type-check without emitting
npm run words        # file a new word into translations/ (`-- --check`: is the folder in order?)
npm run manifest     # write manifest.json's labels from translations/ (every build runs it first)
npm test             # unit tests (vitest)
npm run test:e2e     # every demo screen under axe, light/dark × English/Arabic (Playwright); and, with
                     # ADMINIUM_REPO and ADD_ONS_REPO pointing at built checkouts, the staff screens in a
                     # browser on a real Adminium (e2e/live.e2e.ts) — skipped, with the reason, without one
```

---

## Add-ons

Point of Sale needs no add-on to sell. Installed from Adminium, it **suggests** four, and each switches on its own features of the till. The install check offers them unticked; either can be added, switched off or removed later, and the till follows what its staff config says is attached.

| Add-on | Feature | What the till does with it |
| --- | --- | --- |
| **Invoices & Receipts** | Emailed receipts | The receipt screen's **Email** button asks for the guest's address and queues one message in the app's outbox (`messages`). Adminium sends it with the receipt the add-on draws on an 80 mm roll attached: a PDF, or the print copy in a language a PDF's standard fonts cannot set (Arabic, Chinese). The receipt is the sale line by line (without the lines voided before it was paid), with the figures the till stored — subtotal, a discount as its own row, tax, tip, total — what was taken, tip included (`tickets.charged`, worked out by Adminium), the order number and who served. Without the add-on there is no Email button, and the customer display does not offer an emailed receipt. |
| **Barcode Labels** | Shelf labels (retail) | **Shelf labels**, in the till's menu in retail mode, lists every item with a barcode and draws labels for one from its own `barcode`, `name` and key, through Adminium's staff document route — as many as you ask for, 1 to 240, 24 to an A4 sheet. The sheet opens as a PDF. |
| **Offers & gift cards** | Codes, offers and staff discounts · Gift cards | A **code field** on the ticket takes a discount code or a voucher; an offer that applies by itself shows as its own line. The **discount** dialog gives a staff discount with a reason from Offers' own list, held to the ceiling the owner set for the role — refused by Adminium, not by the till. **Gift cards** are Offers': sold and loaded by a line on a ticket, spent at Pay, given back to on a refund. |
| **Inventory** | Retail stock | A menu item linked to a stock item (on Inventory's own pages) falls when a ticket is **paid** and comes back when a refund says "Back on the shelf". A tile says "Only 3 left" or "Out"; at zero the till still sells, and the ticket's line says "Out on the books · count this item". The sold-out switch stays as it is. |

What to know:

- **The printed receipt stays the till's own.** It is drawn in the browser and printed at once, with or without a connection; the emailed one is a second, separate document.
- **The guest's address is kept in one place:** on that one message (`messages.to_address`), a column marked personal, so Adminium masks it for anyone who has no need to see it. No public page reads it. The ticket keeps nothing of it unless the guest typed it on the customer display (`tickets.receipt_to`, personal too).
- **An address on a reserved domain** (`example.com`, `.test`) is never sent: Adminium skips it.
- **A label sheet prints plain letters only.** It is set in the standard PDF fonts, which carry ASCII and nothing else, so an item named *Café crème* is refused and the till says which letters it cannot print — it never prints a label with holes in it. A number that is not a valid EAN-13 (thirteen digits, check digit included) or Code 128 is refused too, and so is an item with no barcode.
- Every emailed receipt is a row on the **Messages** page (Records), beside the texts: sent, not sent and why, and a manager can queue a failed one again.

### Who decides a ticket's figures (from 0.3.0)

Adminium does. The reduction, the tax and the total of a ticket are worked out by the server from its lines, in whole cents, the reduction rounded once before tax; a ticket keeps the tax rates of the day it was opened (`tickets.tax_rate_bp`, `tax_rate_2_bp`, `tax_rate_3_bp`) and whether its prices contain the tax (`tax_mode`). The till shows its own sum only as an **estimate** until the answer is in, and a ticket closes only on the server's word: it is `paid` when nothing is owing, and from then on its lines, payments and figures are closed. A sale is undone by a refund, never by voiding a paid ticket. A refund carries no money either: Adminium works out what the returned lines come to, and never gives back more than the payment took.

With **Offers & gift cards** connected:

- **Staff ceilings are Offers' rows, by role.** Add a row for `pos-cashier` and one for `pos-manager` on Offers' *Ceilings* page (the percent each may give, and whether a comp is allowed). With no row, a till role can give no staff discount at all — Adminium answers "over the ceiling, the most is 0". A Super Admin is held to none.
- **A code for a named customer** ("first order", "one each") needs a member on the ticket, and the member needs an email: that is what uses are counted by.
- **A gift card pays goods and tax, never the tip.** Its code is typed or scanned once and never shown again; the receipt prints the last four and what is left on it. Money a card paid on a ticket nobody finishes goes back to the card twelve hours later, and at once when the ticket is voided.
- **Selling a new card** needs Offers' own *desk* role beside the till's (the owner gives it); topping one up, paying with a card and reading its balance do not. The Gift card tile opens one sheet for both; someone who may not sell a new card is not offered it (the till reads that from their session, it does not try and fail). **Whoever sells a card is the one who prints it**: the print ticket is its maker's alone, so a cashier with only the till's role neither sells nor prints a new card — give a cashier Offers' desk role as well and they do both.
- **A new card's code is never on the till.** Offers hands the save that makes a card its whole code once, and a print ticket beside it. The till drops the code as it reads the reply and keeps only the ticket (in the browser tab, until the card is printed). Once the sale is paid — the card holds nothing before that — **Print the card** opens the page Offers draws, once, for the person who sold it; a reload in between loses nothing. The ticket is good for ten minutes and one use; after that a manager prints the card from Offers.
- **What is typed is never dropped at Pay.** A code left in the ticket's field when Pay is pressed is applied first: refused, the cashier stays on the ticket and the field says why (pressed again with the same refused code, Pay goes on); taken, Payment opens on the total Adminium worked out with it. A gift card typed there is kept for Payment's own tab, and one typed in that tab is asked what it covers before any other payment is taken — once the cashier has the answer, the choice is theirs.
- **A guest reads a card's balance on the Guests side**, at `/gift-card`: one field for the code on the card, the balance and until when it can be used, and nothing else. The code travels in a header, never the address, and is kept nowhere. A card that cannot pay — unknown, cancelled, never sold, past its date — reads the one sentence "That code is not valid", and Adminium allows a visitor only a few wrong codes a minute. The page is there while Offers is attached and its public access allowed; without it the address is the not-found page. The link in a card's email (`/gift-card#…`) opens that card directly, through Offers' own link key — made with Offers' public access, whether Offers was installed by itself or came with the till's install; a cancelled card's link reads the same one sentence. Where a shop holds no such key, the page asks for the code the email carries.
- **A staff discount is refused in words.** "You can give up to 10 %", "You can give up to $4.36" for an amount, "Your role can’t give a comp", or "Your role has no discount limit set in Offers · Ask the owner" when no ceiling row covers the role.
- **Switched off for the till** (not removed), Offers takes nothing new: a ticket with nothing of it sells on at the till's own prices, a code, a staff discount or a gift card is refused by name, and a ticket that already has a discount keeps it and can be paid. Switch it on again, or disconnect it — then the till is as it was without it.

With **Inventory** connected: link a menu item to a stock item on Inventory's pages (the link names the till's menu, `pos:menu_items`). Nothing is counted for an item with no link. Switched off for the till, sales go through uncounted.

## Taking cards through Adminium (from 0.3.3)

Point of Sale takes every payment it took before, the same way. With Adminium **0.3.62** or later it can also take a card **through Adminium**: on a card reader paired in Adminium, or by a pay link the guest scans and pays on their phone. Nothing changes until someone who manages payments switches **Point of Sale** on in Adminium's **Payments → Apps**; until then the till reads exactly as it did.

**The card tab** works one of three ways:

| | When | What the till does |
| --- | --- | --- |
| **Card reader** | A reader is paired in Adminium (**Payments → Card readers**: Card payments for Stripe Terminal readers, Card readers for Square Terminal) and chosen for this till in **Till settings** | **Charge** sends what is due (or the part being split) to the reader. The till follows it — sent, approved, declined, cancelled — and Adminium writes the payment into the till's own `payments` table: the amount asked, the tip the guest chose **on the reader** in `tip`, the card's last four, the approval code and what it was paid with ("Visa ••4242"). A cancel that arrives after the card was approved is a payment, and is recorded as one. One charge at a time per reader, whichever till sent it. |
| **Standalone terminal** | No reader for this till, or payments are off | The card is taken on the shop's own terminal; the cashier records it with the **approval code** (up to 12 letters and digits) and the **last four digits** from the slip. Nothing is sent anywhere. |
| **Demo** | The website demo only | Today's animation. No money moves. |

A reader needs the internet: a till that is offline, or a reader that stops answering, is sent to the standalone terminal with one button. When Adminium says that a charge never got an answer, the card may have been charged: the till says so, and asks before the money is taken another way. A test reader (Adminium's demo reader, or a service's simulated one) is offered only to a payment manager who is **rehearsing** in test mode; their tickets are sample data, and go when sample data is removed.

**Till settings** (in the till's menu, for people who may change the till's settings, while the till takes payments) picks this till's reader. The choice belongs to the device: every till picks its own.

**The QR tab** shows the ticket's **pay link** as a QR code while guests can pay online (Point of Sale is switched on, a payment service is live, and Adminium's pay address is on the public internet). The link asks for the ticket's balance, with no tip, and only ways that settle at once (cards and wallets); the till waits, and closes the ticket when the payment arrives. **Cancel** closes the link. Without online payments the QR tab is today's **Mark paid**.

**Refunds.** A refund is still the till's own refund row, with its lines; Adminium works out the amount, as before. A refund of a payment a reader or a pay link took goes back **through the payment service**: it asks for a reason and a confirm step, and only someone who may refund online payments can make it (the **POS manager** role carries that right; the install review shows it and it can be unticked). Adminium sends the money back and stamps the row (`refund_ref`, `refund_state`: asked, on its way, sent back, or not sent — a refund not sent counts for nothing, so the payment can be refunded another way). Cash and a standalone terminal's card keep their one step; the terminal's refund is made on the terminal too.

**Close shift** splits card takings into **Card reader** and **Standalone terminal** once a reader took any; a pay link counts with QR and wallets.

Taking cards through Adminium came with Adminium **0.3.62**: that release lets a till's screens-only cashier use the reader and the pay link, and gives a payment Adminium writes into the till's `payments` its key on SQLite and MySQL (an earlier Adminium wrote a reader's payment there without one). 0.3.3 as a whole needs **0.3.78** (see [Updating to 0.3.3](#updating-to-033)); 0.3.4 needs **0.3.91** (see [Updating to 0.3.4](#updating-to-034)); 0.3.5 needs **0.3.93** (see [Updating to 0.3.5](#updating-to-035)); 0.3.6 needs **0.3.99** (see [Updating to 0.3.6](#updating-to-036)), and so do 0.3.7 (see [Updating to 0.3.7](#updating-to-037)) and 0.3.8 (see [Updating to 0.3.8](#updating-to-038)); 0.3.9 and 0.3.10 need **0.4.17** (see [Updating to 0.3.10](#updating-to-0310)).

What 0.3.3 adds to the tables (every column new and empty; no row changes): on `payments`, `payment_ref` (unique: Adminium's reference), `provider`, `paid_with`, `approval_code`, `payment_last4` (a payment card's, never the gift card's `card_last4`), `refunded_elsewhere`, and the method `online`; on `refunds`, `refund_ref`, `refund_state` and the method `online`. Only Adminium writes a payment's reference and the refund stamps, and a payment Adminium took is changed only by a refund. The update gives the **POS manager** role the right to refund the till's online payments: allow it at the update.

## The guests' pages: legal texts, looks and skins (from 0.3.4)

The three pages a guest opens from a link (book a table, manage a booking, a gift card's balance) now carry what the
café must say and look like the café:

- **Legal notice and privacy notice.** Written in Adminium (**Studio → Legal texts**, as numbered versions) and drawn by
  the guests' pages: a band after the footer links each page that is written, on every page; `legal/legal-notice` and
  `legal/privacy` show them, the legal notice with the business Adminium names. The booking form says what the name and
  number are for, above **Confirm booking**, and links the privacy notice. Nothing on these pages is paid, so there are
  no terms and no withdrawal pages. Product research, not legal advice: write your own texts.
- **A footer** with the café's name and its address (the settings' **Address**).
- **The café's look**, in the till's menu under **Guest pages** (for whoever may change the settings): the line under
  the venue's name, the accent colour for light and dark (held so words stay readable on it; the screen says when it
  was moved), and a look: the café's own, **Editorial** or **Corner** (colours, faces and corners only). **Preview**
  opens the guests' pages with the unsaved values, marked "Preview: not live", with **Make it live**. The screen also
  lists the legal texts Adminium says the app still needs.
- **A skin package of your own** (contract 1.0, `public/skin-contract.json`; `skins/fernlight/` is an example) may draw
  the header, the footer and a one-line announcement; every page's own content, every code and balance, the privacy
  line and the legal band stay the café's. `?skin=off` shows the café's own look.
- **A closed page.** When the owner switches the guests' address off in Adminium, the pages say that online bookings
  are closed and give the venue's phone; the legal pages stay open.
- The guest's language is kept per install (`pos-locale:<slug>` on a later install's address).

### Guests' points in Offers

A shop with the **Offers** add-on (1.0.58 or later) can keep its guests' points there, one programme for every app that
gives them. Without Offers, and until somebody presses the button, the till's own points work as they always did.

- **The move.** The Loyalty screen shows managers the way: what there is, the settings it will start with, and one
  button. It is the owner's: somebody with the role **POS owner** (from 0.3.10) who is also **Offers manager**, or a
  Super Admin. Every guest's points are written down and compared before anything switches; if it is
  interrupted, open the page again and it goes on. Until the first guest has said yes it can be turned back. It waits
  for open tickets that have a reward on them.
- **Whose points count.** Points a paid ticket stands behind, and points a manager gave by hand. Any other row is on
  the owner's list on the Loyalty screen, with who wrote it and when, and counts for nothing in Offers until the owner
  says so. Once the points are in Offers, nobody writes the till's own history any more.
- **Nobody becomes a member without saying yes.** An old guest's points wait for three years, and go to the email and
  mobile on the guest's own entry; only what the entry lacks is typed. If they were brought to the wrong person, a
  manager takes them back on the Loyalty screen, with a reason; the history keeps both names. At the till the cashier
  sees the question, reads it out, and one press brings the points; a sale without an answer is an ordinary sale.
- **Swapping points** asks for the last three digits of the guest's mobile (or their email address): a number said
  aloud is not enough to spend. The reward goes onto the ticket, and comes back if it is taken off or the ticket is emptied.
  A member known by a mobile alone swaps too. Without an email they have no account page, no mail before points end and
  no member price, so the till offers to take one with the yes.
- **Points never hold a sale up.** Without a connection the ticket is paid as ever and its points are given when it is
  saved; a member who cannot be given points is left off, and the ticket closes. Swapping needs a connection.
- **A refund** takes back the points of the money given back. An empty ticket gives none.
- **A till that was offline during the move** saves its tickets when it is back; what they would have brought is on the
  owner's list on the Loyalty screen, and is added to what waits for the guest with one press.
- **If Offers is disconnected later**, tickets are paid as before and no points are shown or given. Connect it again and
  everybody has the points they had. The same while it is only switched off.

### Several tax rates (from 0.3.12)

A shop has one tax rate, or up to three: food at one, drinks at another.

- **Settings** holds **Tax rate**, **Tax rate 2** and **Tax rate 3**, and whether **your prices contain the tax** or it
  is added on top.
- **A category** says which rate its items are sold at; **an item** can have another one, and another one to take away.
  Whatever says nothing is sold at the first rate.
- **Eat in or take away** is asked on the ticket only where an item is taxed differently to take away. A single item on
  the ticket can be switched too.
- **A ticket** keeps the rates, and the way the tax is counted, from when it was opened. A change in Settings is for the
  next ticket. An item keeps the rate it was rung up at. **Reload each till after changing rates:** until then it may
  show the old rate for a moment, before Adminium's figures arrive, and it doesn't ask for take-away where that is new.
  The total and the receipt are right all the same.
- **A discount on the whole ticket** is shared over the rates by what was sold at each. What Offers takes off an item
  comes off that item's rate. The tax is rounded once for each rate.
- **A refund** gives an item back at the rate it was sold at. No rate ever gives back more than it took.
- **The receipt** marks each item with a letter and lists net, tax and gross for each rate. **End of day** adds them up
  for the shift, refunds taken off.
- A gift card has no tax when it is sold.

**Bookkeeping** gets each rate of a ticket as a line of its own, and an item refunded at the till at the rate it was
sold at (from 0.3.14). Money given back at the payment service itself names no item: it is shared over the ticket's rates.

A rate is written in hundredths of a percent: 7% is 700. From 0.3.14 Settings refuses 1 to 99, so a rate typed as "7"
no longer counts as 0.07%. A rate of 0 stays possible.

**A rate with three decimals doesn't fit,** like the 8.875% of New York City: the nearest the till can hold is 8.87% or
8.88%, about half a cent off on 100 dollars. Ask whether you may use one of them before you take real sales.

### Working hours in Staff rota (from 0.3.16)

Point of Sale has a small time clock of its own on **Staff & time clock**. A shop that also has the **Staff rota and time
clock** add-on (1.0.69 or later) can keep the hours there instead: people clock in with their own PIN, breaks included.
With an older Staff rota the till keeps its own clock and offers nothing of this until the add-on is updated. **Reload each
till after updating Staff rota too:** a till reads which version you have when its page loads.

- **Connecting the add-on changes nothing by itself.** On **Staff & time clock** a manager says who is who in Staff rota,
  and then presses **Keep hours in Staff rota from now on**. From that moment Adminium takes no new entry in the till's
  own clock, from any till or page. (An administrator can still import older hours from a file.) A new shop saves its
  **Settings** with its tax rate first; until then the till asks for that and changes nothing.
- **The till shows who is in and since when,** and who is on a break. From the rota it reads
  people's short names, whether they are in, since when, and whether somebody still works there: no shifts, no hours, no
  absences. It shows who is in whatever the rota's own setting for its shared clock says. **Clock in** opens the rota's
  shared clock, which is connected once with a code from Staff rota.
- **Whoever is still clocked in at the till stays so** until somebody presses **Clock out at the till**. Nobody is clocked
  out by the change. Old entries stay to read; they can be corrected at the till for two weeks, and in Adminium after that.
- **A till that was offline** and sends a clock-in after the change is told that it wasn't kept, and shows who, from
  when and, if they clocked out as well, until when, until somebody has added it in Staff rota.
- **If the add-on is switched off or disconnected later,** the till says so. A manager can connect it again, or press
  **Keep hours at the till again**. Hours kept in Staff rota meanwhile stay there: they are not copied to the till. Before
  going back, let everybody clock out in the rota, or they are clocked in at both.
- **The dashboard in Adminium** ("On shift") counts the till's own clock only. Who is in is on the till and in Staff rota.

### Updating to 0.3.17

Needs Adminium **0.4.33** or later (0.3.16 needed 0.4.25). **Update Adminium first, then the app.** It updates an install
on 0.3.16 in place and keeps every row, every total and every open ticket; a shift may stay open. **Reload each till after
the update.**

- **Points to check** are new in Adminium, in Studio beside your legal texts: where the law or the tax office may ask
  something of a shop like yours, what the app does, and whom to ask. Nothing is blocked while one is open. Start with the
  rules for tills.
- **Save the settings with your tax rate first.** Until somebody has, the till says so on Pay and when a gift card is
  sold, instead of failing with a message nobody understands.
- **A refund that could not be sent gives the guest's points back.** The points it had taken, and those it had returned
  for a reward, count as they did before the refund. This holds for refunds from before the update too, so a member's
  points may change with it. **If you gave such points back by hand, take them off again after the update.**
- **Going back to the till's own clock** now names who is still clocked in at Staff rota, so that nobody is in at both. A
  Staff rota too old for this is named, with the version it needs. The dashboard's "On shift" is called "Clocked in at the
  till".
- **The booking page no longer gives allergies as an example** of a special request, nor do the till's notes: health is
  specially protected, and a note is the wrong place for it. What guests wrote stays.

### Updating to 0.3.16

0.3.16 needs Adminium **0.4.25** or later, as 0.3.15 did. It updates an install on 0.3.15 in place and keeps every row,
every total and every open ticket; a shift may stay open, and so may anybody's entry in the time clock. **Reload each till
after the update.**

- **Working hours can be kept in Staff rota,** as described above. Until a manager switches, the till's clock stays as it was.
  The update asks to let the till's roles read from Staff rota: people's short names, whether they are in, since
  when, and whether somebody still works there. It asks whether you have that add-on or not, and needs a yes; without the add-on there is nothing to read.
- **Hours have no Undo any more.** Adminium no longer offers to undo a change or a deletion under **Working hours**,
  whether you use Staff rota or not. An entry deleted by mistake is written in again; once the hours are kept in Staff
  rota, an administrator imports it from a file.
- **A stock movement names the ticket it is for,** so that a batch called back leads to its sales. This needs
  **Inventory 1.0.65** or later, and the plan of the update says so. Best update Inventory first; with an older one the till
  sells on, and what it sold is counted once Inventory is up to date. Movements from before stay without a ticket.
- **On a tablet held upright** the search field no longer lies over the shop's letter, and the assistant's button no longer
  covers the total. A long ticket scrolls in its own pane, so **Pay** stays on the screen.

### Updating to 0.3.15

0.3.15 needs Adminium **0.4.25** or later, as 0.3.14 did. It updates an install on 0.3.14 in place and keeps every row,
every total and every open ticket; a shift may stay open. **Reload each till after the update.**

- **When nobody knows whether a card was charged,** because the payment service never answered, the till now says so.
  Somebody has to look at the payment service and mark the payment as checked in Adminium, under **Payments**; then the
  ticket can go on the reader again. For cash, a QR code or a standalone terminal the till asks first, because the guest
  may pay twice. It still knows after a reload, and a payment that turns up late closes the ticket. Newer versions of
  Adminium tell the till about such a payment.
- **An amount that is still on the card reader** is shown again after a reload, and the till asks before the money is
  taken another way. Once Cancel was pressed, an answer that doesn't come no longer holds the till up.
  When the line drops meanwhile, the till goes on taking the amount off the reader, also after the ticket is closed, and
  says on every screen that it is still there. A card charged after all is shown as money to give back.
- **A payment that somebody wrote down in Adminium** counts at the till: with nothing left to pay the ticket just closes.
- **A card refund that could not be sent** is no longer counted under Refunds in End of day and Close shift. Once its
  money was given back another way, the Refund page no longer says that it is missing.

### Updating to 0.3.14

0.3.14 needs Adminium **0.4.25** or later (0.3.13 needed 0.4.22). **Update Adminium first, then the app.** It updates an
install on 0.3.13 in place and keeps every row, every total and every open ticket; a shift may stay open. **Reload each
till after the update.**

- **Bookkeeping takes tickets with several tax rates.** Days that were held back for such a ticket, or for a refund on
  one, go to your books by themselves after the update. Days that went before stay as they are, with
  one exception: a voided ticket with several rates whose money you kept went at the first rate, and is now put right by a
  correction. **If you entered a day by
  hand and left it out,** Adminium doesn't send it: the difference stands on the bookkeeping page and waits for your
  answer. If your books are right already, leave it out too.
- **A card refund that could not be sent** no longer shows as given back. The Refund page offers its items again, for
  example in cash, and says how much was not sent; the reason is under Payments in Adminium. With Offers & gift cards on,
  this was refused before. What came back to the shelf with the first refund, and the points it took, are not counted a
  second time. **To look back:** if somebody typed in a second refund for such an item in Adminium itself, check its stock
  in Inventory, because it may have been added twice.
- **A refund made at the payment service itself,** for a ticket that is closed, is written to the ticket's payment.
- **Tax rates** from 1 to 99 are refused in Settings, because 7% is written as 700. A rate you already have stays as it
  is until you change it: if yours is that low, look at it.

### Updating to 0.3.13

0.3.13 needs Adminium **0.4.22** or later, as 0.3.12 did. It updates an install on 0.3.12 in place and keeps every row,
every total and every open ticket; a shift may stay open. Nothing in the till's screens changes.

**Update soon: it closes a gap in refunds.** Adminium now holds every refund to these rules, whoever asks for it:

- Money goes back to a payment of the same ticket, and that payment has to be named.
- No more pieces of an item go back than were sold, less those that came back before.
- Only an item of that ticket goes back. Money put on a gift card is not refunded.
- The refunds of a ticket paid with one payment come to its total, to the cent, also when one of them could not be sent.

**What was possible before.**

- From 0.3.0 to 0.3.11, in a shop whose gift cards are kept by Offers & gift cards, the Refund page offered the gift card
  on a ticket like any other item, already ticked. Anybody refunding such a ticket could give the card's money back while
  the card kept it, without meaning to. 0.3.12 took it off the page.
- Up to 0.3.12, a person signed in as cashier, manager or owner could have a refund recorded that was larger than the
  sale, or refund the money on a gift card, by a request made past the till's own screens. A manager or owner could also
  take an item off a refund in Adminium and refund it again. Guests could never do any of this. The gift card part has
  been there since refunds came with 0.2.0. So have the others in a shop without Offers & gift cards; with that add-on,
  Adminium has refused refunds larger than the sale since 0.3.0.

POS managers and owners can no longer delete a refund, or an item of one, in Adminium. The till never did.

**To look back:** compare Refunds with Tickets in Adminium. Worth a look are a refund that holds a gift card's line, one
that names no payment, one with no items, and refunds that come to more than their ticket's total. For a gift card's
line, see whether the card still holds the money. The update changes no old row.

Three cases are left. A ticket paid by gift card alone can still be refunded without naming a payment, so that it
can be refunded in cash when Offers & gift cards is switched off. Without that add-on, the pieces of a card refund that could not be
sent are counted for the whole ticket, not for each item; the money stays within what was paid.

The third is a ticket paid in parts, with Offers & gift cards on. A refund larger than what the chosen payment still
holds is cut down to that, and the item counts as given back. The Refund page shows the lower amount before you confirm:
check it, and choose the payment that still holds enough. Without that add-on, such a refund is refused.

### Updating to 0.3.12

0.3.12 needs Adminium **0.4.22** or later, as 0.3.11 did. It updates an install on 0.3.11 in place and keeps every row,
every total and every open ticket; a shift may stay open. **Reload each till after the update.**

**Nothing changes until you choose it.** Your shop goes on with its one rate, added to the price. To sell at several
rates, fill in **Tax rate 2** in Settings, then choose it on a category or an item (see
[Several tax rates](#several-tax-rates-from-0312)). Bookkeeping holds back a day with a ticket at several rates, and the
day such a ticket is refunded on.

### Updating to 0.3.11

0.3.11 needs Adminium **0.4.22** or later (0.3.10 needed 0.4.17). **Update Adminium first, then the app.** It updates an install on 0.3.10 in place and keeps every row, every total and every open
ticket; a shift may stay open. **Reload each till after the update.** Adminium shows the new rights of the till's roles
at the update; allow them.

This version moves what a till may charge, and who may change it afterwards, from the till's screen into Adminium.
**Update soon if cashiers sign in with their own accounts.**

**After the update, two things for the owner:**

1. **Set the largest discount a cashier may give** in Settings, in percent. An updated shop has none, so nothing changes
   until you set one. A manager may always give more, under their name.
2. **Open the screen "To look at"** now and then. It lists what is allowed and worth a look: tips changed after
   payment, discounts by hand, hours entered later, a guest who is on very many tickets. Nothing on it is refused or
   changed by itself.

What is different:

- **An item costs what the menu says.** Adminium takes the price, with its extras, from the menu when the item is rung
  up. A till that still shows an older price says so and charges the menu's. A manager can give one item another price;
  their name stays with it. An item already on a ticket keeps its price when the menu changes later.
- **A tip can be entered after payment** (new, on the paid ticket): by whoever took the ticket until their shift is
  closed, after that by a manager. Each change is kept with the name and the time. The tip of a paid ticket is no longer
  changed in any other way.
- **A gift card pays only what comes off it.** A ticket paid with a card of the till's own closes when the amount has
  left the card.
- **A free reward stands for its points**: a ticket with one closes when the points were taken.
- **A closed shift stays closed** for a cashier. A manager can still correct one, and their name is kept.
- **Hours**: staff clock in and out as before and can ask for a correction (new, in the staff clock). A manager confirms
  or refuses it. Hours a manager types are marked as typed.
- **A guest's email or mobile, once there, is changed by a manager.** A cashier can still fill in an email that is
  missing.
- **Bookkeeping**: Adminium can send this app's days to your books: sales by tax rate, payments by kind, tips, gift
  cards sold and used, refunds, and what a drawer was over or short. Older tickets are included where they have the hour
  they were paid. Nothing is sent until somebody switches it on in Adminium.

### Updating to 0.3.10

0.3.10 needs Adminium **0.4.17** or later, as 0.3.9 did. It updates an install on 0.3.9 in place and keeps every row,
every guest's points, every card and every open ticket. **Reload each till after the update**: a till that still shows
the old screens is told "not saved" when it takes points back with a refund, or puts money on a gift card without its
sale.

This version closes gaps in who may write points and money. **Update soon if guests collect points at your till.**
Adminium shows the new rights of the till's roles at the update; allow them.

**After the update, three things to do:**

1. **Give the owner the new role.** The update brings a role **POS owner**: all a POS manager may do, and the decisions
   about points below. Nobody gets it by itself. In Adminium, give it to the owner (beside **Offers manager** where the
   points are in Offers). A Super Admin needs nothing.
2. **The owner opens the Loyalty screen once**, presses **From the till** (before the move: **Move points into
   Offers**) and looks at the list **Rows with no paid ticket behind them**. It holds points no paid
   ticket stands behind, points given twice for one ticket, and points given by hand, each with who wrote it and when.
   Most are harmless: points carried over from an old card, a till that was offline. Press **Count it** or **Leave it out**,
   one by one or for one person at once. Nothing was taken from any guest and nothing is taken by itself: in a shop
   whose points already are in Offers, what waits for a guest changes only when the owner decides. Points a guest has
   **already taken along** stay with them; if a row on the list was wrong, change that member's points in Offers.
3. **A manager signs in at one till once**, where guests' points are in Offers and some still wait. The till then puts
   each guest's email and mobile in the form Offers needs, by itself. Until then such a guest is told to wait for a
   manager, and nothing is lost.

What is different:

- **A cashier's points come from a paid ticket.** Adminium works them out, once a ticket. Points by hand are the
  manager's, under their name. Nobody changes or deletes a row of the history.
- **Once the points are in Offers, the till's own history is closed** to everybody, to API keys as well.
- **Waiting points go to the guest's own email and mobile**, not to an address typed at the till. While they wait, a
  manager changes that address, not a cashier. A manager can take them back from a wrong person.
- **What waits, and the switch to Offers, are written by the owner's role alone.**
- **Gift cards of the till's own**: a cashier puts money on a card only for its sale or its refund, once. A manager can
  still correct a card by hand.
- **A cashier marks a dish as sold out and no longer changes its name or price.**
- **A guest's visits** go on being counted after the points moved.

### Updating to 0.3.9

0.3.9 needs Adminium **0.4.17** or later (0.3.8 needed 0.3.99), because Offers with points (1.0.58) does: **update
Adminium first, then the app, then Offers**. **Reload each till after the update.** It updates an
install on 0.3.8 in place and keeps every row, every guest's points and every open ticket. Nothing about points changes
until somebody presses the button described above.

- **Guests' points can move into Offers.** New: the table `points_asks` and columns on `customers`, `tickets`,
  `refunds`, `loyalty_ledger` and `settings`, all empty. The update asks to let the till's roles read Offers'
  members and rewards, also where Offers is not connected yet.
- With an Offers older than 1.0.58 nothing changes; update Offers to be offered the move.

### Updating to 0.3.8

0.3.8 needs Adminium **0.3.99** or later, as 0.3.7 did. It updates an install on 0.3.7 in place, changes no table and
keeps every row. **Reload each till after the update**: a till that is still open runs the version before.

- **An item a cashier takes off a ticket is off it everywhere.** From 0.3.0 to 0.3.7 an item taken off before it was
  sent left the cashier's screen, with "Couldn’t save that change.", and stayed on the saved ticket: the total to pay
  still held it, the kitchen saw it once the ticket was sent, and Inventory took it off the shelf at the sale. A
  manager's till was not affected. The item is now kept on the ticket as voided: it counts in no total, on no receipt,
  in no kitchen and on no shelf.
- **Tickets from before.** An open ticket shows such an item again: take it off once more. A paid ticket is not
  changed: its total is what the guest paid. The app keeps no list of such sales. The receipt printed at the till
  shows one: its items add up to less than its **Subtotal** (unless the till was reloaded before the guest paid: then
  the item is on the receipt too). To give the money back, reload the till, open **Refund**, find the sale and refund
  that item alone; where stock is counted, choose whether it goes back on the shelf.

### Updating to 0.3.7

0.3.7 needs Adminium **0.3.99** or later, as 0.3.6 did. It updates an install on 0.3.6 in place, changes no table and
keeps every row.

- Licensed under MIT from this version (earlier versions stay AGPL-3.0); built on Adminium's MIT packages 0.4.4.

### Updating to 0.3.6

0.3.6 needs Adminium **0.3.99** or later (0.3.5 needed 0.3.93): **update Adminium first, then the app**. It updates an
install on 0.3.5 in place, changes no table and keeps every row; the till, the guests' pages, the looks and the legal
texts stay as they were.

- **Change the app's words on the server.** In **Studio › Translations** the people who run the server can change any
  word the till, the guests' pages and the dashboard's labels for this app show, for this install or for every install.
  A change stays across updates of the app.
- **The server's languages.** A language the server adds is offered on the till and the guests' pages; its words show
  in English until someone writes them.
- **The consent to texts stays as shipped.** The words a guest agrees to when asking for texts about a booking cannot be
  changed in a language the app ships; in a language the server adds, they are written there like any other.
- **What the legal texts still need**, on the Guest pages screen, reads in a language the server adds too: the words
  written there for Adminium's legal texts, and English for any not written yet.

### Updating to 0.3.5

0.3.5 needs Adminium **0.3.93** or later: **update Adminium first, then the app**. It changes no table and keeps every
row.

- **Any licence for a skin.** A skin that uses only the published skin contract may be under any licence (an additional
  permission under AGPL section 7). The built-in looks' token sheet is MIT.
- **The guests' pages say who chose the skin package.** When a skin package is worn, or the server's admin chose it,
  the look settings say so and link Studio's Skins tab.
- **Skin contract 1.1.** The contract minor shares the café's tint per theme (the accent's tint per theme), and lists
  the built-in looks (the café's own, Editorial and Corner), so a skin package can name them. A skin written for 1.0
  fits as it is.
- **A built-in look named by the server.** When the served configuration names one of the built-in looks, the guests'
  pages wear it for that load.

### Updating to 0.3.4

0.3.4 needs Adminium **0.3.91** or later: **update Adminium first, then the app**. What the update does:

- On `settings`: `tagline`, `accent`, `accent_dark`, `look` (new and empty; until one is set the pages look as before).
- **The booking page's key reads more of the settings** (those four columns): Adminium names them at the update and
  asks you to allow it; the update goes ahead once you do (until then the install stays on its version).
- The **POS manager** role may edit the café's legal texts in Studio (`legal:@:edit`).
- No table is added, no row changes, and no legal text is imported: Studio lists the texts the app needs until you
  write them.

### Updating to 0.3.3

0.3.3 needs Adminium **0.3.78** or later. **Update Adminium first, then the app**: an older Adminium refuses the upload and says which version it needs. 0.3.78 reads the till's texts words, lets the till's own roles (POS cashier, POS manager) ask whether texts can go and record a yes at the counter, widens the outbox's list of message kinds on Postgres and MySQL when the app updates, and keeps Offers & gift cards' entries on the till's customer key, so the gift card balance page works with Offers 1.0.34 and later.

What the update does:

- **Taking cards through Adminium** (see above): the payments and refunds columns, and the refund right for the **POS manager** role — allow it at the update.
- **Texts** (see [Texts](#texts-from-adminium-0377)): on `reservations`, `texts_ok`; on `messages`, `reservation_id`, `text_reason`, and three new kinds (`pickup_ready`, `table_reminder`, `receipt_text`). The page that listed the emailed receipts is now **Messages**, shown with or without Invoices & Receipts.
- **Who the shop's people are:** a member is now known by their mobile too (an erasure finds them by it), and a booking's guest is a person of their own, by address or mobile — no longer a copy of a member.
- **A member's mobile is personal data.** Adminium masks it for anyone without the right to read personal data on members, and an erasure takes it. The update gives **POS cashier** and **POS manager** that right (`read_pii` on `customers`), so the till's search by phone goes on working; **a custom role of your own that reads members without it now sees the mobile masked and cannot search by phone** — give it the right if it needs to.
- Every new column comes empty and no row that was there changes. Nobody is asked anything and nobody is texted by the update: a text needs the shop to connect Twilio or Telnyx in **Studio → Texts**, and the guest's own yes.

### Moving from 0.3.0

0.3.1 needs Adminium **0.3.38** or later: update Adminium first, then the app. The update changes no table, no column and no row. It tells Adminium three things it reads for e-mail to contacts and for a person's data:

- **Who the shop's people are:** the loyalty members (`customers`), by their email and name; a member counts as a customer once they have visited. A guest's name, email and mobile on a table booking, and the address a guest typed for an emailed receipt (`tickets.receipt_to`), are copies of a person, found and exported with them.
- **The receipt is service mail.** The do-not-email list never stops it: a guest who said no to news still gets the receipt they asked for at the till.
- **Tickets, payments, refunds and the gift card ledger are kept for tax.** Erasing a person's data leaves those rows as they are, and says so.

The shop asks nobody for a yes to news, and the update adds nobody to the do-not-email list.

### Moving from 0.2.x

0.3.0 is a larger step than its number: update on a quiet moment, with every till **synced** (no "offline" chip) and, if you can, the shift closed.

1. **Update Adminium first** to 0.3.20 or later, then the app. The update adds one table and columns; it changes no row that is there — every ticket keeps the cents it charged.
2. **Reload every till** after the update. A till still running the old screens sends its own tax and total, which Adminium now ignores; it also reads a refused close as saved. Until it is reloaded, do not trust its receipt.
3. **A ticket that was open during the update cannot be paid** (it has no tax rate of its own). The till shows "Opened before the update" on it with one button that moves its items onto a new ticket. A ticket that was already part-paid is finished from the dashboard by a manager.
4. **Gift cards, if you had any.** They stay in the till's own tables, exactly as before, until Offers & gift cards is connected. Once it is, a manager sees **Bring your gift cards into Offers** — and the owner (a Super Admin) runs it, once:
   - finish or void any open ticket that carries a gift card first (the screen names them);
   - every card comes into Offers under the code it has always had, with its whole history and its balance to the cent; a card that was cancelled at the till is cancelled there too; a card never sold is left behind;
   - the run can be pressed again at any time: what was moved stays moved, and a run that stopped half-way goes on. While it runs, Offers issues and tops up no card;
   - afterwards the till's own card tables are closed, the old Gift cards screen leaves the menu, and cards are sold, loaded and spent through Offers. **Run the move before issuing any card from Offers' own pages.**
   - **a shop that never sold a card of its own has nothing to run.** With Offers connected and not one card in the till's own table, the cards are Offers' from the first minute: the tile that sells them is on the register, the gift card tab is at Pay, and nobody is shown the banner. It appears only once there is a card to bring in.
5. **A refund of a ticket paid before the update** comes out at the figure 0.2.x would have given. With Offers connected, a ticket that already holds an old refund cannot be refunded a second time from the till; do that one from the dashboard.

## Texts (from Adminium 0.3.77)

The till can text a guest through the business's **own** Twilio or Telnyx account, connected in Adminium's **Studio → Texts**. Adminium is never a party to them; the provider bills the business. The till never sends a text itself and never opens the device's messages: it writes one row in the app's outbox (`messages`) and Adminium checks the number, the guest's yes, the do-not-text list and the daily limit, adds the opt-out line that works for the sender ("Reply STOP to opt out.", or the shop's phone from a sender name), sends it, and writes how it ended on the row.

| Text | Sent when | Says |
| --- | --- | --- |
| **Order ready** (`pickup_ready`) | **Notify** on a ready pickup order | the shop's name and the order number |
| **Table reminder** (`table_reminder`) | **Message** on a booking in Reservations | the shop's name, the party, the time and the day |
| **Text receipt** (`receipt_text`) | **Text** on the receipt screen | the shop's name, the order number and what was taken — no link |

All three are texts a guest is waiting for, so they may go at any hour. Each starts with the shop's name and is written in all eight languages.

**Who agrees.** The guest, and nobody for them. **Book a table** has a box of its own under the mobile field, "Text me about my table or pickup", never ticked for them and never needed to book; Adminium records a tick with its words and their version. The till's own forms — **For pickup** and **Enroll a member** — carry the same box in the same words, with a line for the person at the till: ask the guest first, tick only if they said yes. A tick there is recorded by Adminium as that staff member's record of the guest's yes (in person, or by phone for a phone order), for the number on the customer's row. For a mainland China number (+86) every box is off and says why; Hong Kong and Taiwan numbers are texted as usual. No box is drawn while texts are not set up in Adminium. An e-mail yes never counts as a yes to texts.

**What staff see.** Reservations shows where the guest stands (agreed, not agreed, asked to stop), as Adminium says it. Notify and Message are busy until Adminium answers, then one small line, read from the code Adminium writes on the row (`messages.text_reason`): *Text sent*, *Not sent: no number on file*, *Not sent: they haven't agreed*, *Not sent: they opted out*, *Not sent: today's limit reached*, or *Unknown, don't send again* (and, more rarely, *texts aren't set up*, *the number can't take a text*, *no texts to this country*). A pickup reads **Told it's ready** only after a text really went. A text that went, is going or may have gone is never sent again from the till; a refusal can be tried again once its cause is fixed. Every text is a row on the **Messages** page (Records), beside the emailed receipts.

**The text receipt** is offered — on the customer display and on the receipt screen — only when Adminium says texts are set up and the guest agreed to texts for the number on file: the member's own, else the booking's. Otherwise there is no Text button at all. The customer display shows the number as Adminium masks it; nobody types one there.

**Members known by their mobile alone.** A member (`customers`) needs a mobile and no e-mail; Adminium texts, stops and erases them by that number. A booking's guest is a person of their own (`reservations`), by address or mobile.

**Replies** are on: a guest's reply reaches Adminium's **Texts → Conversations**, which only the Super Admin reads until a role is given the app's conversations. The owner can switch replies off there.

**The demo** sends nothing. Its café answers from memory, in Adminium's words and codes: Iris and Mara ticked the box when they booked, and Priya (pickup #1051) said yes too, so their texts read *Text sent*; anyone else's read *Not sent: they haven't agreed* — until someone ticks the box for them at the till.

What the texts add to the tables (every column new and empty; no row changes): on `reservations`, `texts_ok` (the guest's tick); on `messages`, `reservation_id`, `text_reason` (Adminium's code for each text) and the kinds `pickup_ready`, `table_reminder` and `receipt_text`. A text about a booking goes to the number typed on it (`outbox.recipient.textPhone`). The outbox's address column no longer insists on an e-mail format, because a text's row holds the number it went to. Needs Adminium **0.3.78**: update Adminium first, then the app.

## This app's words

Every word the app shows is in `translations/`, the folder Adminium reads from 0.3.99 (format
`adminium-translations/1`), in eight languages: English (US), German, French, Danish, Czech, Arabic (Egypt)
and Chinese (Simplified and Traditional). On a server, the people who run it can change any of these words,
add a language of their own, and switch one off; the till and the guests' pages read what they wrote over
their own words, take the server's languages (the till takes the dashboard's), and show English for a word
nobody wrote in a language. Adminium is updated first: an older one never names a change, and the app's own
words stand.

- **The parts.** `translations/staff/<tag>.json` holds the till's words, `customer/` the guests' pages'
  (booking a table, managing a booking, a gift card's balance, the e-mails' preview), `shared/` the words
  both draw (and any word no screen names in its source), and `manifest/` the dashboard's labels for this
  app, keyed by their English. A key is in one part only.
- **Changing a word.** Edit it in every language's file and run `npm test`.
- **A new key.** Add it to every language's file of a part, then run `npm run words`: it moves the key to
  the part its screens name (a key the till and the guests' pages both name goes to `shared`), and
  `npm run words -- --check` says whether a file would change.
- **The manifest's labels.** `manifest.json` keeps each label with its languages, as Adminium reads them,
  and they are written there from `translations/manifest` (`npm run manifest`, which `build` and
  `build:surface` run first). So a label's word is changed in `translations/manifest/<tag>.json`, never in
  the manifest: `src/manifest-drift.test.ts` fails when the two differ. A new label needs only its English
  where the English is known; a new English brings its words with it and the next run files them. Where one
  English needs another word in one place ("Sent" of a receipt, not of a text), that place's words are keyed
  `English#<id>` in the folder, the id saying where the label sits: `table:<table>` for a table's plural
  name (its name when it has none), `table:<table>.one` for its name beside a plural, `table:<table>.<column>`
  for a column, `table:<table>.<column>.<value>` for one of its choices, and `part:` with the label's path
  anywhere else (`part:pages.pos-dashboard.items.1.titles`). Adminium reads a table's place-keyed word where
  it names the table; its other places it reads by the English alone, so an edit of the plain English
  reaches them. A place-keyed word whose place no longer says that English stops the run until it is
  removed or keyed again.
- **Plurals.** A word that counts is written `{count} item|{count} items`: one form for each of the
  language's plural categories as `Intl` names them, in the order zero, one, two, few, many, other. English,
  German and Danish take two forms, French three, Czech four, Arabic six and Chinese one.
- **Locked words.** The texts box's two lines (`guest.textsLabel`, `guest.textsSub`) are listed in `locked`
  in `translations/index.json`: the till records a guest's yes with them, and the booking page's box says
  the same words (the manifest's `textConsent` wording), so no server may change them in the eight languages
  the app ships, and the till shows them as shipped there. The booking page's own box is the consent log's,
  and is not one of the folder's labels.
- **The legal words.** What the café's legal texts still need, on the Guest pages screen, is the legal kit's,
  locked in its eight languages; in a language the server added it reads the words written there for the
  kit, else the English. The legal pages' names are the kit's too, and read English in such a language.
- **The e-mails' and texts' words** stay in `manifest.json`, with each template.
- **Checking it.** `adminium words check .` reads the folder as a server does;
  `src/i18n/translations-folder.test.ts` runs a copy of the server's reader over it.

The scripts in `scripts/words/` are generic: `config.mjs` says where this app's words were kept before the
folder (one module per language in `src/i18n/messages/`) and which source files are the guests' pages' and
which the till's.

## Connecting to Adminium

This example runs on built-in demo data today (see [`src/data/demo.ts`](src/data/demo.ts)). Data access is behind a thin `DataSource` seam in [`src/data/source.ts`](src/data/source.ts): when the Adminium **publishable-key API** lands, an HTTP implementation can satisfy the same interface and connect this UI to your Adminium instance — the rest of the app never changes.

> **Note:** the contract's primary target is an **Electron local build**. This repository ships the **hosted-SPA** variant; the Electron wrap is future work.

---

## Tech

- [Vite 7](https://vite.dev) + [React 19](https://react.dev) + [TypeScript](https://www.typescriptlang.org)
- [Zustand](https://github.com/pmndrs/zustand) for the shared POS store (one store across register / floor / payment / kitchen; state-based view routing, no router)
- [lucide-react](https://lucide.dev) icons
- Plain CSS with design-token custom properties; self-hosted Manrope + JetBrains Mono

## License

[MIT](LICENSE) © 2026 Point of Sale. A demo shipped with Adminium.

## Building on this app with a coding agent

The Adminium skills teach Claude Code, Codex and other agents to build and change an app:
`npx skills add Adminiumjs/skills` — https://github.com/Adminiumjs/skills
