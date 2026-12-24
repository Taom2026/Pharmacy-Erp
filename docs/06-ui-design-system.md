# 06 — UI Design System & Desktop Ergonomics

## 1. Visual Direction

- **Domain**: Commercial Sudanese & enterprise pharmacy chain desktop ERP.
- **Density**: High-clarity desktop density with crisp 1px hairline borders, single-level surface elevation, and generous breathing room inside forms and dialogs.
- **Zero-Pill Discipline**: Metadata (branch codes, timestamps, currencies, counts) renders as clean unboxed text separated by `·` or `/`, never decorative pill capsules.
- **No Decorative Clutter**: No pulsing status dots on headings, no fake telemetry tickers, no thick colored left card bars.

## 2. Typography (2+1 Rule)

- **Arabic UI & Display**: `IBM Plex Sans Arabic` (first-class bilingual legibility for medicine names, RTL tables, and financial statements).
- **English UI & Display**: `Manrope` (clean geometric neo-grotesque for compact desktop controls).
- **Data, Barcodes, Currency & SQL**: `IBM Plex Mono` with `font-variant-numeric: tabular-nums` so SDG/USD figures, batch dates, and invoice numbers align vertically.

## 3. Palette (60 / 30 / 10)

| Role | Light Theme | Dark Theme |
| :--- | :--- | :--- |
| Canvas (60%) | `#F2F4F7` | `#0B1117` |
| Surface (30%) | `#FFFFFF` | `#121A23` |
| Hairline Border | `#DDE3EA` | `#233040` |
| Primary Text | `#0F172A` | `#E8EEF4` |
| Secondary Text | `#475569` | `#9FB0C3` |
| Primary Accent (10%) | `#0F766E` (Clinical Teal) | `#14B8A6` |
| Nominal State (paired w/ text) | `#16A34A` | `#22C55E` |
| Warning State (paired w/ text) | `#D97706` | `#F59E0B` |
| Error / Alert (paired w/ text) | `#DC2626` | `#EF4444` |

## 4. Layout Regions

1. **Custom Windows Title Bar** (`36px`): App emblem, product title, minimize / maximize-restore / close buttons.
2. **Collapsible Navigation Sidebar** (`256px` / `64px`): Left in LTR, mirrored right in RTL. Strictly permission-filtered across all 17 ERP modules.
3. **Top Header** (`56px`): Organization name, branch context, active user role, language (`العربية`/`English`), theme (`Light`/`Dark`).
4. **Main Workspace**: Contextual toolbar + single-elevation workspace panel with crisp data tables and keyboard-first flows.
5. **Status Bar** (`28px`): Connectivity state, local DB status, pending sync queue count, last sync timestamp, app version — real state only.

## 5. Planned Desktop Keyboard Shortcuts

- `F1`: Context help / shortcuts reference
- `F2`: Quick search medicine / barcode focus
- `F4`: Switch active branch (if authorized)
- `F8`: Open Sales / POS checkout (Phase 6)
- `Ctrl + B`: Collapse / expand navigation sidebar
- `Ctrl + Shift + L`: Toggle Arabic RTL / English LTR
- `Ctrl + Shift + D`: Toggle Light / Dark theme
- `Esc`: Close modal / cancel active dialog
