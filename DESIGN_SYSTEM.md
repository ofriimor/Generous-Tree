# Design system

Warm, organic, calm. Apple-style hierarchy: big numbers, generous whitespace, soft radii, restrained shadows, purposeful motion.

## Color

| Token | Hex | Use |
|---|---|---|
| `cream` (Sulpher Yellow) | `#F5ECC2` | Hero net-worth card, highlights, summaries |
| `green` (Cossack Green) | `#437742` | Primary actions, progress, positive values (text uses `green-ink #3A6939`) |
| `blue` (Salvia Blue) | `#97ACC8` | Investments, informational fills (text uses `blue-ink #4C6589`) |
| `paper` | `#FAF9F5` | App background |
| `ink` | `#20241F` | Text |
| `mist` | `#E9E9E3` | Tracks, secondary buttons |
| `clay` (terracotta) | `#BC7265` | Negative trends (text uses `clay-ink #9A4E41`) |

Raw brand tones are for fills; any colored text uses the `-ink` variants (≥ 4.5:1). Gains/losses always carry ▲/▼, a sign and a label — never color alone. Green is reserved for primary actions and positive progress.

### Charts

- One axis per chart; x-axis reversed so time flows right→left with the text.
- Category colors follow the category entity (user-editable). The first 8 defaults are a validated categorical set (`#3D7F3C, #257DE0, #F47230, #00B894, #F2A600, #EE7FAC, #6A4CE2, #EC4647`) — checked with a CVD/lightness/contrast validator; low-contrast slots are always paired with labeled legends/lists.
- Donuts show the top 7 categories + “אחר”; legends list name, amount and share.
- 2px lines, rounded bar ends, white 1–2px separators, crosshair tooltips.

## Typography

Requested: **Mitzmutz** (FontSim / Shana Koppel) and **Krisper** (Fontimonim; Ofri Gil & Merav Lerech). Both are **commercial fonts**: Mitzmutz is sold with a desktop + web license per website; Krisper's web license is priced per domain and monthly page views (from ₪245 per weight + VAT). Neither may be embedded without purchase, so they are not bundled.

Used: **Rubik** (SIL OFL, self-hosted via `@fontsource-variable/rubik`) — rounded corners, contemporary, full Hebrew, weights 300–900 for bold amounts. Assistant is the system fallback.

To switch to a licensed font later: add the licensed `woff2` files to `public/fonts/`, declare `@font-face { font-family: "Mitzmutz"; … }` in `globals.css`, and set `--font-brand: "Mitzmutz"` on `:root`. Everything else follows automatically.

## Layout

- Mobile: sticky translucent top bar, 5-item bottom tab bar, floating quick-add (end side), bottom sheets.
- Desktop (≥ lg): right-side sidebar (RTL) with prominent “הוספת פעולה”, max content width 1120px.
- Cards: 24px radius, soft shadow; hero card 28px.
- Touch targets ≥ 44px; focus rings in green; `prefers-reduced-motion` respected.

## Components

`src/components/ui`: Button, Card, Field/Input/Select, AmountInput (numeric keypad, LTR digits), Chip, Scale, Toggle, Segmented, Progress, Badge, Tip (contextual tooltip), EmptyState, Skeleton, Sheet (focus-trapped dialog/bottom sheet), Toast, Money/Pct/Delta (privacy-aware), CategoryBadge/Icon (curated Lucide set).

## Copy

Natural Hebrew, warm and non-judgmental (“מתקרבים לתקציב — עדיין יש מקום”), personalized by the user's chosen form of address (female / male / neutral). Numbers, tickers and amounts are isolated LTR inside RTL text (`.num`).
