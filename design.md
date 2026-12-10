# Design — Qraft

A locked design system for this app. Every page redesign reads this file before
emitting code. Do not regenerate per page — extend or amend this file when the
system needs to grow.

## Identity (locked — "épure")

The épure identity predates this file and is preserved verbatim: tokens live in
`tailwind.config.js`, fonts in `app/layout.tsx`. This file locks the structural
layer added by the Split Studio redesign (2026-07-16).

## Genre

editorial

## Macrostructure family

- Marketing pages (`/`): **Split Studio** — alternating diptychs; text on one
  side, proof (terminal, portraits, ledger) on the other; direction flips down
  the page. Vertical hairline divider between halves on desktop. Exception
  (fold E2, 2026-07-16): the `/` hero is a full-viewport `panel` with the
  chrome-less terminal stream as background and the crew as inline proof.
  Exception (2026-12-07): the Réalisations section is a mosaic of cards, not a
  diptych — see Per-page allowances.
- Content pages (`/blog`, `/blog/[slug]`): **Long Document** — diptych page
  head (title left / lede right), then ruled ledger lists or prose at measure.
- Case pages (`/realisations/[slug]`): locked to the client-proto layout —
  excluded from structural rotation.
- Utility pages (`/cowork`, 404): follow the content-page voice; the cowork
  photo-labels bento is a separate future project.
- A pull-quote may cross the diptych rule at most once per page.

## Theme

Tailwind tokens (hex, locked — do not convert or retune):

- `canvas #fbfbf8` — paper
- `sand #f4f3ed` / `band #f0efe9` / `panel #f0f1f4` — secondary surfaces
- `ink #000000` / `ink2 #09090b` — text (locked identity choice)
- `muted #3f3f47` — secondary text
- `hair #e4e3de` / `line #cdccc3` / `rule #dcdee3` — hairlines
- `blue #2650e1` — the single accent, ≤ 5 % of any viewport
- `chip #f5f4ef` / `tint #eceae2` — chips and image placeholders
- `term.ok #1f8f52` / `term.del #c0304a` — status and diff accents
- `stream.txt #8f908a` / `stream.dim #b8b9b4` — hero background stream greys

## Typography

- Display: Sora (`font-display`), weight 600–700, roman only — never italic
  headers; letter-spacing −0.03em (set globally on h1–h3)
- Body: Inter (`font-sans`), weight 400
- Mono: Space Mono (`font-mono`) — labels, captions, colophon, terminal;
  uppercase tracking 0.08em for labels
- Section display anchor: `clamp(2rem, 5vw, 4rem)`; hero anchor
  `clamp(2.125rem, 4.8vw, 4.625rem)`

## Spacing

Tailwind 4-pt utilities. Section blocks breathe at `py-24` /
`nav:py-[9.375rem]`; diptych gutters at `clamp(1.5rem, 3.2vw, 3.25rem)`.
Rhythm is deliberately uneven — the final CTA and 404 run larger.

## Motion

- Easing: `cubic-bezier(0.65, 0, 0.15, 0.99)` (`ease-epure` / `lib/motion.ts EASE`)
- One orchestrated hero entrance on mount (RiseLine + Reveal), then at most
  one reveal-once per major section. No stagger on ledger rows.
- Functional loops only: terminal, ticker marquee.
- Reduced motion: global 0.01ms clamp in `globals.css` + `useReducedMotion`
  in client components.

## Microinteractions stance

- Silent success; no celebratory toasts.
- Hover = one signal (colour shift or 1px arrow translate — never both plus
  scale). Ledger rows: title → blue + arrow translate-x is the locked pattern.
- Focus: `outline-2 outline-offset-[3px] outline-blue`, never animated.

## CTA voice

- Primary: `CtaLink` — rectangular blue fill, hover → ink. Copy is a verb
  ("Discutons", "Voir nos réalisations").
- Secondary/inline: `MonoLink` / typographic `→` link. `→` = internal,
  `↗` = external (locked semantics).

## Nav — N4 top bar (supersedes the N3 side-rail, 2026-08-12)

Sticky top bar at every width (`--header-h`: 3.5rem, 4.5rem ≥900px), canvas at
85 % with a backdrop blur, hairline bottom rule. Wordmark (`Brand`) left, mono
uppercase links right of centre, then FR/EN and the « Discutons » CTA. Links:
Offres · Équipe · Réalisations · Blog · Cowork.

- The current page and the section under the reader carry a 2px blue underline
  (`aria-current` with it — never colour alone). Sections are tracked by one
  IntersectionObserver, home page only.
- Hover stays one signal: colour. The underline is state, never hover.
- Below 900px: wordmark left, FR/EN + hamburger right; the panel is mounted
  only when open and holds the links, then the CTA full-width.
- The « Discutons » CTA lives in the bar, not the hero topline — it is the only
  contact CTA on the page and it has to survive a scroll.

## Footer — Ft4 dense colophon

One Space Mono colophon block (tagline · build credits · copyright) with an
inline mono link row above it. No link columns, no social icon row.

## What pages MUST share

- The wordmark (`Brand`), the blue accent and its ≤5 % discipline.
- Sora/Inter/Space Mono roles.
- CTA voice and arrow semantics.
- Hairline rule language (`hair`/`line`), no card shadows except the locked
  Offres-hover elevation.

## What pages MAY differ on

- Macrostructure within the page-type family.
- Which side of the diptych carries the proof.
- Secondary surface (`sand`/`band`/`panel`) per section — max one band change
  between adjacent sections.

## Per-page allowances

- Marketing pages MAY use the terminal, portraits and documentary photographs,
  stack icons and client logos as proof panels. No new enrichment tiers without
  amending this file.
- The Réalisations section is a mosaic of cards (amended 2026-12-07), with
  allowances the rest of the page does not have:
  - **Cards.** One per case, three columns from `nav`, two from `sm`, one
    below. Each card is a single link to its case page: the image, the theme
    tags, the name, a one-sentence result and the stack icons. A hairline
    frames the image and separates the stack; no card surface, no shadow.
    Hover stays the ledger rows' one signal, the name turning blue and its
    arrow stepping right.
  - **Product screenshots as the proof**, the case's first screenshot cropped
    to 16:10, where the rest of the page shows people and terminals. A case
    whose product cannot be shown takes an image from its own articles,
    with no client or personal data in it. The case page shows the same
    image, so the card never promises one the page does not have.
  - Theme tags name the offers of the Offres section (plus « Prototype »):
    bordered paper chips over the image's top-left corner, never colour.
    Stack icons keep their brand colours, as in the Arsenal and on case
    pages: at 18px, in a row under a hairline, they are recognised by their
    colour more than their shape.
  - Why: a paragraph per case asked to be read, and nobody did. A card shows
    what was built and invites the click; the detail is on the case page.
- A client logo is a mark on the case it belongs to: greyscale, at label
  height, subordinate to the prose and the stack lines it sits with. The home
  page's cards carry no logo; the case page's hero does. Never
  sized or grouped so the marks read on their own — that is a wall, and the
  clause below still forbids it. A named case with no usable mark keeps the
  slot and says why.
- Content pages: typography only. One exception: a `/blog` row shows the
  article's `cover` image beside its lede when the front matter names one —
  the author's own image, never a stock placeholder for an article without one.
- No invented metrics, no testimonials that don't exist, no logo walls beyond
  the clients actually named in `lib/i18n/fr/clients.ts`.
