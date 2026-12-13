# iOS Companion 移动按钮统一为 44px 触控几何

Written against: `1e94cbae47640bb0363551fad61e07c31ad9bcfa`

## Evidence chain

- Surface: `apps/ios-web/` 的 iPhone Companion，包括 `/ios/` PWA、桌面 device-pair 中的 iPhone frame、任务板、待确认、对话、设备、记忆和 sheet。
- Problem: 移动内容路径中的按钮使用 `.pipi-btn-desktop`，该类把按钮高度覆盖为 `32px`。任务板频道筛选、发布任务、认领、完成、新建任务、语音输入、sheet 关闭和创建任务按钮都从这些渲染路径进入 iPhone Companion。动态岛展开区也使用同一紧凑类。
- Design evidence: `DESIGN_RULES.md:45` 和 `design-system/design-system.md:18` 要求移动交互按钮为 `44px` 高度、`18px` 图标和 `8px` 间距。`design-system/tokens.css:297-303` 已提供 `--pipi-btn-height-mobile`、`--pipi-btn-icon-mobile` 和 `--pipi-btn-gap-mobile`。`apps/ios-web/styles.css:350-368` 的 `.pipi-btn` 已经实现这组移动令牌，`apps/ios-web/styles.css:399-405` 的 `.pipi-btn-desktop` 将其覆盖为桌面几何。
- Owner: `apps/ios-web/styles.css` 的 Companion 作用域和 `design-system/tokens.css` 的现有移动按钮令牌。`apps/ios-web/app.js` 和 `apps/ios-web/index.html` 是受影响的渲染消费者。
- Scope and affected surfaces: 390px PWA、480px 以下 iPhone frame、桌面 device-pair 中的 iPhone Companion 内容、动态岛展开 CTA、移动 sheet 表单和五个 tab 的操作按钮。
- Uncertainty: 没有使用渲染截图，因此展开动态岛 CTA 在 44px 高度下的空间适配必须由执行者在验证阶段确认。

## Design decision

让 `.iphone-companion` 内所有交互按钮优先遵循移动按钮令牌，覆盖 `.pipi-btn-desktop` 的桌面尺寸覆盖。保留 `.pipi-btn-desktop` 作为桌面 toolbar 的紧凑按钮规则，保留动态岛外层几何、tab 导航高度、sheet top edge 和按钮文案。

## Reuse

- `--pipi-btn-height-mobile`、`--pipi-btn-icon-mobile`、`--pipi-btn-gap-mobile`。
- `.pipi-btn` 的基础 padding、字体和按压动效。
- Exemplar: `apps/ios-web/styles.css:350-377`。

## Changes

1. `apps/ios-web/styles.css`
   - Change: 在移动 Companion 作用域中覆盖 `.pipi-btn-desktop` 的高度、内部间距、水平 padding、圆角和字号，使其使用 `--pipi-btn-height-mobile`、`--pipi-btn-gap-mobile`、`--pipi-radius-md`、`--pipi-text-sm`。作用域覆盖 `.ios-scroll-body`、`.pipi-sheet`、`.pipi-form-sheet` 和 `.di-expanded-panel` 内的按钮。
   - Preserve: 桌面 `stage-toolbar` 的 32px 紧凑按钮，iPhone frame 外壳，Dynamic Island 的黑色容器和分层结构，`pipi-tab-item` 的 44px 最小高度，现有状态颜色与按钮行为。
   - Verify: 390px PWA 中任务板、待确认、对话、记忆和 sheet 的按钮计算高度均为 44px，按钮图标为 18px，内部 gap 为 8px。展开动态岛后 CTA 不被裁切，文本不溢出。

2. `design-system/tokens.css`
   - Change: 仅在当前令牌缺失时补充移动按钮的语义 alias。优先直接复用已经存在的 `--pipi-btn-height-mobile`、`--pipi-btn-icon-mobile` 和 `--pipi-btn-gap-mobile`，不复制数值。
   - Preserve: 32px 桌面按钮令牌和所有 sheet top edge 令牌。
   - Verify: `styles.css` 不出现新的裸像素按钮尺寸，移动和桌面按钮仍由不同作用域消费同一套令牌。

## Scope

- Inherit: `apps/ios-web/index.html` 中 iPhone Companion 的动态岛、dock、bottom bar 和 sheet 容器，以及 `apps/ios-web/app.js` 中五个 tab 和两个 sheet 的按钮。
- Verify: `apps/ios-web/app.js:903-960`、`:1017-1053`、`:1081-1120`、`:1233-1301` 的所有 `.pipi-btn-desktop` 消费者。
- Exclude: macOS host toolbar、Mac Native SwiftUI 按钮、业务状态和 API 行为。

## Validation

- Product: 在离线演示模式打开 `/ios/?pwa=1`，依次进入任务、待确认、对话、设备和记忆，打开引擎选择 sheet 和新建任务 form-sheet，确认每个动作仍可执行。
- Interface: 检查 390px、480px 以下和桌面 device-pair，覆盖 Light、Dark、长中文按钮文案、空状态和动态岛展开态。
- System: 确认桌面 toolbar 仍为 32px，移动内容按钮只消费移动令牌，没有新增并行尺寸常量。
- Repository: `npm run audit:design` → exit 0（`ALL DESIGN SYSTEM GOVERNANCE CHECKS PASSED.`）。

## Stop conditions

- Stop if Dynamic Island 展开 CTA 使用 44px 后无法在现有黑色容器内完整显示，且修复需要改变 Dynamic Island 的既定容器几何或增加新的产品例外。
- Stop if a caller requires the 32px rule inside the iPhone Companion and that exception is not documented by the current design system.

## Design documentation

- After acceptance and validation: None. The 44px mobile geometry is already documented in `DESIGN_RULES.md` and `design-system/design-system.md`.
