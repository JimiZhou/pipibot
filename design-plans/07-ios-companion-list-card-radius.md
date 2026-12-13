# iOS Companion list-card 统一为 16px 外圆角

Written against: `1e94cbae47640bb0363551fad61e07c31ad9bcfa`

## Evidence chain

- Surface: `apps/ios-web/` iPhone Companion 的所有结构化列表，包括任务板任务、Outcome、待确认、对话空间卡片、设备节点、记忆 diff、已学习事实和引擎选择 sheet。
- Problem: `.pipi-list-card` 使用 `var(--pipi-radius-md)`，而当前 `--pipi-radius-md` 的解析值是 `10px`。该类被所有上述结构化条目复用，因此运行时 list-card 几何没有达到设计系统明确规定的 `16px` 外圆角。
- Design evidence: `design-system/design-system.md:28` 要求所有结构化 item list、Outcome、fleet node 和 memory diff 使用 `list-card`，并明确规定 `16px` 外圆角和 `12px` 内 padding。`apps/ios-web/styles.css:432-441` 证明当前 owner 使用 `--pipi-radius-md`，`design-system/tokens.css:274-281` 证明现有 radius scale 没有精确的 `16px` 令牌。
- Owner: `design-system/tokens.css` 的几何令牌和 `apps/ios-web/styles.css` 的 `.pipi-list-card` owner。
- Scope and affected surfaces: 所有通过 `.pipi-list-card` 渲染的 iOS Companion 结构化条目，以及引擎选择 sheet 中复用该类的选项卡。
- Uncertainty: None. 目标值由当前设计系统文档直接给出，受影响消费者由 class 使用路径确定。

## Design decision

新增专用于 canonical `list-card` 的 `16px` 令牌，并让 `.pipi-list-card` 直接消费该令牌。保持现有 `12px` padding、边框、背景、间距、sheet top edge 和其他组件的 radius scale，不把现有 `radius-lg` 或 `radius-xl` 误用于 list-card。

## Reuse

- 现有三层令牌结构，新增令牌放在 `design-system/tokens.css` 的 theme-invariant geometry 区域。
- `.pipi-list-card` 的现有结构和所有当前消费者。
- Exemplar: `apps/ios-web/styles.css:432-441`。

## Changes

1. `design-system/tokens.css`
   - Change: 在现有几何令牌中新增 `--pipi-radius-list-card: 16px`，命名明确绑定 canonical block，而不是重定义 `--pipi-radius-md`。
   - Preserve: `--pipi-radius-xs`、`--pipi-radius-sm`、`--pipi-radius-md`、`--pipi-radius-lg`、`--pipi-radius-xl` 的现有消费者和 sheet、dock、bottom bar 几何。
   - Verify: 令牌只定义一次，Light 和 Dark 主题都解析到同一 `16px` 值。

2. `apps/ios-web/styles.css`
   - Change: 将 `.pipi-list-card` 的 `border-radius` 改为 `var(--pipi-radius-list-card)`。保留现有 `12px` padding、`bgSurface`、`borderSubtle` 和 gap。
   - Preserve: `.pipi-empty-state`、`.pipi-dock`、`.pipi-sheet`、`.pipi-form-sheet`、`.pipi-bottom-bar` 和 `.pipi-diagram-card` 的既有 radius。
   - Verify: 任务、Outcome、待确认、设备、记忆、Muse 卡片和引擎选项卡均解析为 `16px` 外圆角，不出现另一个 list-card radius 规则。

3. `apps/ios-web/index.html` 和 `apps/ios-web/app.js`
   - Change: 仅检查现有 `.pipi-list-card` 消费者，不复制 radius 行内样式，也不为任何单个卡片添加例外。
   - Preserve: 所有列表内容、事件绑定、状态胶囊、按钮和离线/实时数据路径。
   - Verify: 所有结构化列表继续通过同一个 `.pipi-list-card` owner 获得几何更新。

## Scope

- Inherit: `apps/ios-web/index.html` 中 Mac focal panel 的 list-card 和 `apps/ios-web/app.js` 中五个 tab、引擎 sheet 的 list-card。
- Verify: 通过 `rg -n "pipi-list-card" apps/ios-web/index.html apps/ios-web/app.js` 检查没有局部 radius 覆盖。
- Exclude: 设备外壳 44px 圆角、Dynamic Island 26px 圆角、empty-state、dock、sheet、diagram card 和 Mac Native SwiftUI 卡片。

## Validation

- Product: 在离线演示模式打开 `/ios/?pwa=1`，查看任务板、待确认、对话、设备和记忆，再打开引擎选择 sheet，确认所有列表内容和点击行为保持不变。
- Interface: 检查 390px、桌面 device-pair、Light 和 Dark，覆盖长标题、空状态、三条待确认、节点列表、memory diff 和引擎选项。
- System: 确认只有 `.pipi-list-card` 消费 `--pipi-radius-list-card`，没有通过改写全局 `radius-md` 影响输入框、按钮或其他 block。
- Repository: `npm run audit:design` → exit 0（`ALL DESIGN SYSTEM GOVERNANCE CHECKS PASSED.`）。

## Stop conditions

- Stop if an existing list-card consumer is documented as an explicit geometry exception. Current repository evidence does not document one.
- Stop if changing the canonical radius requires altering nested card structure or adding a second list-card primitive, because that would widen the scope beyond the supported contract.

## Design documentation

- After acceptance and validation: None. The existing `16px` list-card contract in `design-system/design-system.md` already governs this change.
