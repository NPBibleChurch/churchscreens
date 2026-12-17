# ChurchScreens

ChurchScreens schedules the announcement slides that play on a church's lobby and hallway screens. The brand is a **lit window in a quiet building**: calm, warm and dependable. It should feel like the church office on a weekday morning, not a tech startup. Volunteers and staff use it a few minutes a week, often on a phone, so the interface stays plain, readable and hard to get wrong.

The mark is an arch-topped window in **pine** with a **candle** glow inside. Those two colours, the arch shape and a friendly grotesque display face are what people should remember.

## Voice

- Plain and specific. Say what will happen and when: "Plays Sundays until Dec 24", not "Scheduling configured".
- Name people and screens: "Sarah M. submitted changes", "Youth Room is offline".
- Sentence case everywhere, including buttons and titles. No exclamation marks, no emoji, no jargon (say "screen", never "endpoint" or "node").
- Buttons are verbs: "New slide", "Submit for approval", "Approve & publish", "Extend".
- Times are human: "Thu, Dec 24 at 8:00 PM", "2 h ago". Durations and codes in mono: `00:10`, `K7Q-4MX`.

Examples:

| Do | Don't |
|---|---|
| The current version keeps playing until you approve. | Revision pending moderation. |
| Youth Room hasn't checked in for 2 hours. | Device heartbeat timeout (ERR 504). |
| Gaps play the default playlist, Welcome loop. | Fallback content strategy: default. |

## Colour

Two themes, **Light** (first, the fallback) and **Dark**. Every colour is a semantic token with a value per theme; always use the semantic token, never a raw step, in UI.

**Identity**

- `pine` (#1D5C4D light, #2F7A64 dark): the brand. Primary buttons, selected tab line, logo body. Text on it is `on-pine` (white).
- `candle` (#E9A23B): the glow. Used sparingly, for attention: the pending count, one-time schedule blocks, the logo glow. Text on it is `on-candle` (ink), never white.
- `plum` (#6B3A5B light, #B57CA3 dark): third colour, for special events and plum-tagged playlists.

**Grounds and text** (a cool sage neutral, not grey and not cream)

- `ground` page background → `surface` cards and sidebar → `surface-sunk` wells and tracks → `surface-raised` popovers.
- `ink` primary text, `ink-muted` secondary, `ink-faint` timestamps and captions. All three pass 4.5:1 on ground and surface in both themes.
- `line` hairlines (decorative only); `line-strong` input, select and switch borders (3:1).

**Status** (each has a solid, a `-soft` background and an `-ink` text colour)

- `live`: online, playing, published.
- `candle-soft` / `candle-ink`: pending approval, waiting on someone.
- `offline`: offline, errors, destructive actions.

Status never relies on hue alone: badges carry a word, device status adds a dot, and live/offline differ in lightness as well as hue.

**Focus**: `focus` (pine in light, candle in dark), a 2px outline at 2px offset on every interactive element.

The raw scales (`pine-50…900`, `candle-50…900`, `plum-100…900`, `sage-0…950`) are for illustration and slide artwork only.

## Type

- **Display**: Bricolage Grotesque (Google Fonts), 650–700. Page titles, card titles, big numbers, the wordmark.
- **Text**: Figtree (Google Fonts), 400/500/600. All UI text.
- **Mono**: JetBrains Mono 500. Times on the schedule grid, durations, pairing codes, file names.

Styles: `display-xl` 56/60, `display-lg` 36/42, `heading-1` 26/32, `heading-2` 18/24, `body-lg` 16/24, `body` 14/20, `body-strong` 14/20 600, `caption` 12/16, `overline` 11/16 caps, `mono` 13/20. One `heading-1` per page. Body text never below 12px.

## Space, shape and depth

- **Spacing**: a 4px base: `space-1` 4 through `space-16` 64. Cards pad `space-5`, cards sit `space-6` apart, pages pad `space-8` top and `space-10` sides (`space-5` on phones).
- **Radius**: `radius-sm` 6 (badges, small buttons, schedule blocks), `radius-md` 10 (buttons, inputs, nav items), `radius-lg` 16 (cards, slide thumbnails, dialogs), `radius-arch` for pills and the arch motif.
- **Depth**: flat by default. Cards use a `line` border, not a shadow. `shadow-2` for menus and dialogs only. `shadow-glow` (a candle halo) marks one-time schedule blocks and the slide under review.

## The arch

The arch (a rectangle with a semicircular top) is the brand's one shape. It appears in the logo, the cover and empty-state illustrations. In UI it stays out of the way: no arch-shaped buttons or cards. Never combine it with crosses, doves or other religious clip art; the product serves many traditions and the arch alone says enough.

## Iconography

Stroke icons on a 24px grid, 1.8px stroke, round caps and joins, `currentColor`. Use the `Icon` component (`ChurchScreens.iconNames` lists them). 18px in nav and buttons, 14px inline with captions. No filled, duotone or emoji icons.

## Slide artwork

Slides are made in Canva, ProPresenter or Photoshop by each church. The admin UI never tints, filters or re-themes slide artwork in either theme; thumbnails show exactly what the screen will show, at 16:9 with `radius-lg` corners.

## Light and dark

The admin UI follows the system setting by default, with a System · Light · Dark `SegmentedControl` in the sidebar. Both themes are designed, not inverted: dark grounds are deep green-black (`sage-950`), pine lightens to stay readable, and candle stays the same. Check every new screen in both.

## Components

`components/bundle.js` defines `window.ChurchScreens` and needs React 18 on the page. Load `tokens.css` and `components/bundle.css` first (bundle.css also loads the three Google Fonts). Set `data-theme="light"` or `"dark"` on `<html>`, or on any container to theme just that part.

On a Design canvas, load in this order: `tokens.css`, `components/bundle.css`, then `components/bundle.js` (React comes from the canvas; skip `components/lib/`). Put `data-theme` on the artboard's root element. Text styles are classes from `tokens.css` (`heading-1`, `body`, `caption`, `mono`…).

Brand: `Logo`, `Icon` · Actions: `Button` · Status: `Badge` · Feedback: `Banner` · Layout: `Card` · Forms: `TextField`, `Select`, `Switch` · Navigation: `Tabs`, `SegmentedControl`, `NavItem` · Data: `StatCard`, `SlideCard`, `ScheduleBlock`, `Avatar`.

Each component's README has its rules. The admin app is built in React + Tailwind: map Tailwind's theme colours, spacing and radii to these CSS variables (for example `colors.pine = 'var(--pine)'`) rather than using Tailwind's default palette.

Not yet in the system: toast, dialog, dropdown menu, combobox, date/time picker, data table, empty states.
