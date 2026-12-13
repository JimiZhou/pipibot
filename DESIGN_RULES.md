# PiPiBot Design Rules (`DESIGN_RULES.md`)

> Read this file before touching any UI in `apps/apple/`, `apps/ios-web/`, or `design-system/`.
> Grounded in `design-plans/10-favonis-grade-craft-system.md`: Favonis-grade neutral craft, concentric geometry, tactile artifact cards, and zero-jargon novice onboarding.
> Every line below is a concrete decision — not a vibe word.

---

## Never

- **No sparkle or magic-wand icons** (`sparkles`, `sparkles.*`, `wand.and.stars`) anywhere in buttons, tabs, cards, or empty states.
- **No icons inside tinted rounded boxes** (e.g. `24×24` / `28×28` colored rounded squares wrapping SF Symbols or checkmarks in circles). Use bare monochrome glyphs or a single `6px` semantic status dot.
- **No nested cards (box-in-box)**: never wrap bordered cards inside another bordered rounded container (e.g. bordered Kanban column wrapping bordered task cards, or outer card wrapping inner card).
- **No decorative pills or pill spam**: never put 3+ metadata pills on one card or wrap static status text in colored capsules. Use quiet inline `·` separated metadata text and plain `6px` status dots.
- **No bold (`700`) or semibold (`600`) spam**: Regular (`400`) and Medium (`500`) weights only across UI chrome, headings, cards, labels, and CSS. Build hierarchy through size, spacing, and `textPrimary` vs `textSecondary` contrast.
- **No all-caps labels or eyebrow headers** (no `.textCase(.uppercase)`, no `.uppercased()` on UI copy, no `text-transform: uppercase`). Sentence case everywhere.
- **No gradients or glow** on UI surfaces, buttons, cards, or backgrounds (exempt strictly: procedural hardware robot mark/avatar lenses and 3D SceneKit room).
- **No heavy drop shadows or colored halos**: never use blur-heavy or tinted shadows on grounded chrome; subtle `1px hairline + 1–3px` neutral ambient elevation is permitted strictly on tactile controls, artifact cards, and floating overlays (`composer`, `popover`, `sheet`, `dialog`).
- **No bounce or slow transitions**: never use under-damped overshoot curves (`cubic-bezier(0.34, 1.56, ...)` or spring `dampingFraction < 1.0` on standard UI) or transitions `> 300ms`.
- **No raw hex or rgb/rgba color literals** outside `DesignTokens.swift` and `design-system/tokens.css`.
- **No duplicate summary chrome**: never repeat the same count or entity list in 2+ places on the same screen.
- **No engineering jargon in Standard Mode**: never expose `Daemon`, `Fleet`, `Mesh`, `Relay`, `HostId`, `Harness`, `ACP`, `BYOK`, `MCP`, `Worktree`, `Sandbox`, or `PermissionTier` in default user-facing copy. Gate all developer/expert controls behind the Settings `Developer Mode` toggle (off by default).

---

## Always

- **Sentence case everywhere** across Chinese and English labels.
- **Semantic tokens only** (`bgCanvas`, `bgSidebar`, `bgSurface`, `bgSurfaceHover`, `bgInset`, `bgElevated`, `textPrimary`, `textSecondary`, `textMuted`, `borderSubtle`, `borderStrong`, `soulPrimary`, plus `stateSuccess` / `stateWarning` / `stateError` strictly for live status).
- **Zero-chroma neutral charcoal & paper-ink surfaces**:
  - Light: `#FFFFFF` canvas / `#F2F2F2` sidebar / `#F1F1F1` soft surface / `#141414` ink / `#6B6B6B` secondary ink.
  - Dark: `#1F1F1F` canvas / `#181818` sidebar / `#282828` elevated card & composer / `#E8E8E8` ink / `#A3A3A3` secondary ink / `rgba(255,255,255,0.10)` hairline border.
  - Reserve color exclusively for live status dots, diffs, PiPiBot hardware robot marks, and real artifact previews (documents, web pages, media thumbnails).
- **Concentric radius scale**: `chip 4px` → `badge 6px` → `item 8px` → `control 10px` → `popover/sidebar-card 12px` → `action-card 14px` → `card 16px` → `dialog 22px` → `composer/bento 24px` → `pill 999px`; nested containers follow `outer = inner + inset + 1px`.
- **Geist + CJK typography, two weights (`Regular` / `Medium`)**:
  - Latin & tabular numerals use `Geist` / `Geist Mono` (with `SF Pro` fallback on Apple platforms); Chinese uses `PingFang SC` / `Noto Sans SC` with relaxed CJK tracking (`-0.02em` display, `-0.015em` title, `0` body) and leading (`1.12` / `1.2`).
  - `fontHero`: `28pt` Medium · `fontTitle`: `20pt` Medium · `fontHeadline`: `15pt` Medium · `fontBody`: `14pt` Regular · `fontSubheadline`: `13.5pt` Medium · `fontCaption`: `13pt` Regular · `fontMicro`: `12pt` Medium.
  - Conversation reading column caps at `768px` max width; collapsed execution step icons occupy a dedicated `18px` leading column with `6px` gap.
- **Explicit motion budget (all `< 300ms`, exits faster than entries, zero bounce)**:
  - Keyboard highlight / selection: **instant (`0ms`)**
  - Button press (`scale 0.97`): **`100ms`**
  - Close / exit / collapse: **`140ms`**
  - Hover tint: **`150ms`**
  - Open / enter / popover: **`200ms`**
  - Panel / drawer / height change: **`260ms`, `cubic-bezier(0.22, 1, 0.36, 1)`, no bounce**
- **Canonical geometry**: Mobile buttons `44px` (`18px` icon, `8px` gap); macOS desktop buttons `32px` (`16px` icon, `6px` gap); Sheets anchored at `topEdge` `54px` or `102px`.
- **Conversation-first calm workspace & novice-friendly defaults**:
  - Desktop centers on slim sidebar + `768px` conversation stream + auto-collapsing 4-tab right Workspace Dock (`Artifacts & Files`, `Changes & Git`, `Live & Terminal`, `Plan & Steps`).
  - Empty state offers 4 concrete one-click everyday task cards and in-place 1-step AI activation on first send.
  - Settings consolidates into 4 plain-language sections (`General & Appearance`, `AI Account`, `Devices & Connections`, `Safety & Memory`) plus a bottom `Developer Mode` toggle.
- **Visual verification before declaring done**: inspect rendered Light, Dark, and `390px` mobile screenshots against these rules after UI changes, and run `npm run audit:design`.
