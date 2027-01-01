# Declared visual differences

Every change that moves a baseline under `__screenshots__/linux/` is written up here, in the commit that moves it:
what moved, in which states, and why. A shot that moves with no entry here is a defect.

## A0 (the baselines)

Point of Sale 0.3.3's guest pages as they are: book a table (when, details, confirmed), manage a booking (find, the
booking, a late one, change, changed, the cancel sheet, cancelled), a gift card's balance (form, invalid, the
balance) and the not-found page. Nothing moved.

## A1 (the seam)

### §1 Tokens (`7af3863`): nothing moved
Every type size, corner, weight and face of the guest pages reads a token, 1:1 with the literal it replaced (the kit's
steps where the value matches, the café's in-between ones kept as `--text-12h` and so on; off-by-a-pixel corners read
`calc(var(--radius-*) ± n)`). Proved against A0 in a temporary worktree with only this change: **61/61 unchanged**.

### §2 O1, 3:1 control edges (`1ebc7f7`): every state with a field or a tile
Fields, the party/day/time tiles, the occasion pills and the outline buttons draw their edge in `--border-control`
(#84848f light, #8b8b96 dark) instead of `--border-strong` / `--border` (1.1–1.5:1). A full time keeps the faint edge
(it is not pressable). Comp map O1, ruled A.

### §3 The new footer (`10bef3b`): every state
The header is now the `header` slot (drawn as before, from props); a new `footer` slot follows the page's main inside
the scrolling column: "© 2026 {venue}" and the venue's address (isolated with `<bdi>`, so an Arabic page keeps a Latin
name and a street number in order). The main no longer scrolls on its own: the column holding main, footer and (from
LW) the legal band does. Shots with a short page show the footer at the foot of the viewport; long ones (book-details,
book-filled at 390) scroll to the same place as before, with the footer further down.

### §4 Brand (`baba63e`): nothing moved
The tagline and the owner's accent pair are new settings; the demo café has neither, so nothing is drawn.

## C3 (the skin boot)

### §5 Nothing the boot drew; three shots start at the top now
The kit's start-up (`src/skin/kit.tsx`), the `guests` container on `.pos-guests`, `data-kit-rules-main` on the main:
nothing moved. The harness's `still()` scrolled `main`, which no longer scrolls since §3 (the column around it does),
so a state whose last press scrolled the column was shot where the press left it. It now resets `.pos-scroll` too:
`book-details` (390), `manage-booking` (dark 1280) and `manage-late` (1280) are shot from the top, as every other state.

## LW (the legal texts)

### §6 The legal band on every page; the legal pages; the privacy line
The café's legal notice and privacy notice are Adminium's (Studio › Legal texts); the demo café has written both
(`DEMO_LEGAL`), so the **legal band** ("Legal notice", "Privacy") now follows the footer on every state, outside every
slot (`data-kit-band`). The booking form (`book-details`, `book-filled` and the new `book-privacy-line`) has a line
above "Confirm booking" saying what the name and number are for, linking the privacy notice. New states:
`legal-notice` (the café's text, then the business: name, address, e-mail, phone), `legal-privacy`.

## F4 (the surface's gate)

### §7 New states only
`gated-closed` (1280, 390, 390-ar), `gated-invited` (390), `gated-legal` (390: a legal page opens behind the gate).
No earlier state moved (71/71 before the new ones were added). The phone on the legal notice is isolated left to
right (`<bdi dir="ltr">`), which draws as before.

## A3 (two token-only looks)

### §8 New states only
`editorial-*` and `corner-*` (book, book-filled, book-confirmed, manage-booking, balance-card, legal-notice, each in a
few of light/dark, 1280/390, Arabic): 24 shots. Worn on `html[data-look]` from the settings' `look` (demo: `look=`).
No earlier state moved (the café's own look has no `data-look`).

## A4-lite (the till's Guest pages screen)

### §9 New states only
`till-guest-look` (1280, 390): the till's Guest pages screen (the line under the name, the accent pair with the
colour drawn, the look, Save, Preview). `look-preview` (1280, 390): Corner with a typed accent, previewed in place in
the demo under "Preview: not live". No earlier state moved.

## 0.3.17 (the example of a special request)

### §10 States that moved
`book-details`, `book-filled`, `editorial-book-filled` and `corner-book-filled` (390, light and dark): the field's example reads "High chair,
quiet corner, birthday…" and no longer names allergies. Nothing else moved.
