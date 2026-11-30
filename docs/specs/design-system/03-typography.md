# 03 — Typography

## Faces and how they load

Loaded via `<link>` in [apps/web/index.html](../../../apps/web/index.html), preconnected to `fonts.googleapis.com` and `fonts.gstatic.com`, all `display=swap`.

| Face | Weights requested | Token | Status |
| --- | --- | --- | --- |
| Outfit | 300;400;500;600;700;800;900 | `--font-outfit` | **Primary.** 386 uses. |
| Poppins | 400;500;600;700;800 | `--font-poppins` | **Secondary.** 304 uses. |
| Montserrat | not loaded | `--font-mont` | Only `Header.tsx` names it, and nothing imports `Header`. The request was removed 2026-11-29, so it falls back to `sans-serif`. |
| Mulish | not loaded here | none | Declared first in `body { font-family }` but only fetched by `features/donate-shop-trending/pages/Donate.css`, which is imported by `Donate.tsx` alone. On every other route the body stack falls through to `-apple-system` / `BlinkMacSystemFont` / `Segoe UI` / `Roboto`. |

Ubuntu and Open Sans were loaded and never used; both requests were removed 2026-11-29.
See [14-drift-register.md](./14-drift-register.md#d3) and [#d4](./14-drift-register.md#d4).

## Role assignment

This is the rule. Match it rather than introducing a fourth face.

| Role | Face | Why |
| --- | --- | --- |
| Headings, nav, buttons, labels, badges, eyebrows, card titles, stat values, anything that is not a paragraph | `font-outfit` | The default for everything that is not body copy. |
| Body copy, form helper text, card summaries, meta rows, footer link text, footer legal | `font-poppins` | |
| Nothing new | `font-mont` | `Header.tsx` (`text-[3.5rem]` `font-black` `uppercase` hero) is the remaining consumer. Do not extend its use. |
| Document base | `"Mulish"` stack in `body` | Almost always overridden at component level by the two tokens above. |

## Size ramp

`--text-*` tokens emit **font-size only**, with no line-height.
Tailwind's own `text-*` scale emits both.
This asymmetry matters: a `text-body` paragraph that wraps needs an explicit `leading-*`, a `text-sm` one does not.

Counts in this file were recounted on 2026-11-30 from non-comment `.tsx` source, variant-prefixed uses included; they are a snapshot, so recount before relying on one.

| Utility | font-size | line-height emitted | Uses | Typical role |
| --- | --- | --- | --- | --- |
| `text-caption` | **10px** | none | 164 | Uppercase eyebrows, meta rows, stat labels, footer headings, legal line |
| `text-xs` | 12px / 0.75rem | 16px | 19 | Required asterisk, footer links at mobile |
| `text-[13px]` | 13px | none | 2 | One-off small text |
| `text-sm` | 14px / 0.875rem | 20px | 66 | Dense secondary text, wordmark in `SplitPanelLayout` |
| `text-body` | **15px** | none | 307 | The default body size. Card summaries, form labels, combobox rows |
| `text-base` | 16px / 1rem | 24px | 11 | Navbar CTA, dropdown rows |
| `text-body-lg` | **17px** | none | 91 | Nav links, card titles at mobile, search input, lead paragraphs |
| `text-lg` | 18px / 1.125rem | 28px | 21 | Card titles from `sm` up, footer wordmark |
| `text-xl` | 20px / 1.25rem | 28px | 28 | Navbar wordmark, footer wordmark at `sm` |
| `text-2xl` | 24px / 1.5rem | 32px | 25 | Footer "Stay connected." at mobile |
| `text-3xl` | 30px / 1.875rem | 36px | 11 | Auth panel heading, footer heading at `sm` |
| `text-[2rem]` | 32px | none | 13 | Section heading at mobile |
| `text-4xl` | 36px / 2.25rem | 40px | 19 | Section heading from `sm` up; card monogram fallback |
| `text-[2.7rem]` | 43.2px | none | 3 | Landing hero at `max-500px` |
| `text-[45px]` | 45px | none | 1 | `Header` hero at `max-500px` |
| `text-[2.75rem]` | 44px | none | 1 | `DrivesRail` heading at `lg` |
| `text-5xl` | 48px / 1 | 48px | 1 | `HowItWorks` heading at `lg` |
| `text-[3.5rem]` | 56px | none | 1 | `Header` hero |
| `text-6xl` | 60px / 1 | 60px | 3 | Landing hero |
| `text-[120px]` | 120px | none | 1 | Decorative numeral |

Other arbitrary sizes present, all single-use, all candidates for the nearest token: `text-[15px]` (12 uses, **is** `text-body` — replace), `text-[26px]` (10 uses), `text-[32px]`, `text-[23px]`, `text-[22px]`, `text-[14px]`, `text-[1.75rem]`, `text-[1.8rem]`, `text-[1.2rem]`.

## Weights

| Utility | Value | Uses |
| --- | --- | --- |
| `font-normal` | 400 | 32 |
| `font-medium` | 500 | 195 |
| `font-semibold` | 600 | 171 |
| `font-bold` | 700 | 14 |
| `font-extrabold` | 800 | 0 |
| `font-black` | 900 | 1 (`Header.tsx`) |

Convention: section and card headings are `font-semibold`; labels, eyebrows and active filters are `font-medium`; nav links and body are `font-normal`.
`font-bold` and above are reserved for hero-scale type.

## Line height

| Utility | Computed | Uses | Role |
| --- | --- | --- | --- |
| `leading-none` | 1 | 16 | Single-line UI text: wordmark, nav links, dropdown rows, buttons |
| `leading-tight` | 1.25 | 30 | Multi-line headings and card titles |
| `leading-snug` | 1.375 | 2 | |
| `leading-normal` | 1.5 | 2 | |
| `leading-relaxed` | 1.625 | 5 | Long-form paragraphs |
| `leading-5` | **20px** | 18 | Spacing-scale step |
| `leading-6` | **24px** | 56 | The standard body paragraph leading at 15px |
| `leading-7` | **28px** | 26 | Body paragraph at 17px, i.e. `sm:text-body-lg sm:leading-7` |
| `leading-8` | **32px** | 2 | |
| `leading-10.75` | **43px** | 1 | `Header` hero at `max-500px` |
| `leading-[1.375rem]` | 22px | 3 | The card `line-clamp-2` summary |

### `leading-<decimal>` is a trap

In Tailwind v4 a bare number after `leading-` is resolved against the **spacing scale**, not as a unitless ratio.
`leading-4.5` is `calc(var(--spacing) * 4.5)` = 18px, which is intended and correct.
`leading-1.05` would mean 4.2px, which is not what anyone writing it intends.

Worse: Tailwind only generates the utility for values on its numeric grid.
`leading-1.05`, `leading-1.1` and `leading-1.12` **generate no CSS at all** (verified absent from `dist/assets/index-*.css`, while `leading-4.5` and `leading-10.75` are present).
An element carrying one of them silently falls back to the font's normal line-height.

**Rule:** for a unitless ratio always write the bracket form, `leading-[1.05]`.
For a real spacing step the bare form is correct, `leading-6`.

The installed `eslint-plugin-tailwindcss` misreads these Tailwind v4 ratios as spacing presets and suggests unsupported bare classes.
The affected landing components disable that rule and its class-order companion locally so autofix cannot remove their line-height CSS.
Keep the bracket form; do not copy those rule overrides to unrelated components without confirming the plugin behavior there.

## Letter spacing

| Utility | Computed | Uses | Role |
| --- | --- | --- | --- |
| `tracking-tight` | -0.025em | 66 | Headings, wordmark, card titles |
| `tracking-wide` | 0.025em | 39 | Uppercase meta and stat labels at `text-caption` |
| `tracking-widest` | 0.1em | 10 | Uppercase labels riding on a photo (card cause label, event date badge) |
| `tracking-[0.16em]` | 0.16em | 9 | **The eyebrow.** The single most standardized value in the app |
| `tracking-[0.14em]` | 0.14em | 10 | |
| `tracking-[0.12em]` | 0.12em | 6 | Footer column headings |
| `tracking-[0.08em]` | 0.08em | 5 | |
| `tracking-[0.2px]`, `[0.4px]`, `[1px]`, `[1.2px]` | px | few | Legacy `Header.tsx` and neighbours. Prefer `em`. |

Rule: uppercase small text always carries positive tracking; large headings always carry `tracking-tight`; 15px/17px body carries none.

## Canonical type recipes

Eyebrow (this is the reference form):

```
inline-flex items-center gap-2 rounded-full border border-brand/20 bg-brand/5
px-3.5 py-1.5 font-outfit text-caption font-medium tracking-[0.16em] text-brand uppercase
```

Section heading:

```
mt-6 max-w-xl font-outfit text-[2rem] font-semibold tracking-tight text-brand-secondary
leading-[1.1] sm:text-4xl lg:text-[2.75rem]
```

Section lead paragraph:

```
mt-5 max-w-xl font-poppins text-body leading-6 text-ink/70 sm:text-body-lg sm:leading-7
```

Card title:

```
font-outfit text-body-lg leading-tight font-semibold tracking-tight text-brand-secondary sm:text-lg
```

Card summary, fixed two-line box:

```
mt-2 line-clamp-2 min-h-11 font-poppins text-body leading-[1.375rem] text-ink/70
```

Meta row:

```
font-poppins text-caption tracking-wide text-ink/65
```

Form label:

```
mb-1.5 font-outfit text-body font-medium text-gray-800
```

`SetupFieldLabel` uses `text-ink/70` instead of `text-gray-800` for the same role; the two should converge on `text-ink/70`.
