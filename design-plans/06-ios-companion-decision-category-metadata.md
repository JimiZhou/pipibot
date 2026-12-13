# iOS Companion 待确认分类改为普通元数据

Written against: `1e94cbae47640bb0363551fad61e07c31ad9bcfa`

## Evidence chain

- Surface: `apps/ios-web/app.js:990-1078` 的 iPhone Companion 待确认 tab，包含当前决策卡和后续决策列表。
- Problem: 当前决策卡把 `categoryLabel(card.category)` 渲染为 `.pipi-pill`。`代码合并 / 推送`、`基础设施变更` 和 `记忆更新` 是静态分类，使用了与动态严重程度相同的胶囊容器。
- Design evidence: `DESIGN_RULES.md:14` 明确禁止装饰性 pills 和静态状态胶囊，要求使用安静的 `·` 分隔元数据和状态点。`DESIGN_RULES.md:28-29` 要求语义颜色仅承担状态含义。`apps/ios-web/app.js:1018-1027` 证明分类和严重程度同时到达当前卡片头部，`apps/ios-web/app.js:1058-1065` 的后续列表仅将严重程度作为胶囊。
- Owner: `apps/ios-web/app.js` 的 `renderNeedsYouTab`，复用 `apps/ios-web/styles.css` 已有的 `.pipi-list-card-sub`。
- Scope and affected surfaces: 当前待确认卡片的分类标签，后续待确认列表保持现有严重程度展示。
- Uncertainty: None. 分类来源和目标呈现均由当前源码与同一页的兄弟变体确定。

## Design decision

把当前决策卡中的静态分类从胶囊改为普通辅助文本，保留严重程度胶囊作为动态状态标识。分类文案、`categoryLabel` 映射、决策解析和审批请求保持不变。

## Reuse

- `.pipi-list-card-sub` 作为已有的普通辅助文本样式。
- `.pipi-pill.is-warn` 和 `.pipi-pill.is-soul` 继续承担严重程度状态。
- Exemplar: `apps/ios-web/app.js:1058-1065` 的后续决策行。

## Changes

1. `apps/ios-web/app.js`
   - Change: 在 `renderNeedsYouTab` 的当前卡片头部，将 `categoryLabel(card.category)` 的 `.pipi-pill` 改为 `.pipi-list-card-sub`，必要时增加一个局部 class 以保持不换行和 trailing 对齐。不要改变 `severityLabel(card.severity)` 的状态胶囊。
   - Preserve: `categoryLabel` 映射、严重程度标签、证据区、补充说明输入框、批准和稍后按钮、后续决策选择和 `handleResolveDecision` 的 payload。
   - Verify: 当前决策卡最多显示一个严重程度胶囊，分类仍可读且不再使用 tinted rounded container。后续列表行为不变。

2. `apps/ios-web/styles.css`
   - Change: 仅在现有辅助文本样式不足以保持分类的单行对齐时，补充局部元数据规则，使用 `--pipi-text-secondary`、`--pipi-text-xs` 和现有 spacing token。不要为分类新增状态颜色或独立 pill 组件。
   - Preserve: `.pipi-pill` 对严重程度、动态状态和数量的现有用途。
   - Verify: Light 和 Dark 下分类文字对比清晰，长分类不会挤压标题和严重程度状态。

## Scope

- Inherit: 待确认 tab 的当前卡片和现有后续决策行。
- Verify: 离线 seed decisions 与 `/api/v1/decisions?status=pending` 返回的动态 decision 结构，包括不同 category 和 severity 组合。
- Exclude: 决策状态模型、审批选项、证据数据、Dynamic Island 待确认摘要和 Mac host telemetry 卡片。

## Validation

- Product: 在离线演示模式打开待确认 tab，依次查看代码合并、基础设施变更和记忆更新三类决策，完成批准和稍后操作，确认 API payload 和本地 fallback 不变。
- Interface: 检查单条待确认、三条待确认、长分类、长标题、严重程度为 warning、critical 和 info 的组合，覆盖 Light、Dark 和 390px。
- System: 检查静态分类不再命中 `.pipi-pill`，状态胶囊仍只承载严重程度或动态状态。
- Repository: `npm run audit:design` → exit 0（`ALL DESIGN SYSTEM GOVERNANCE CHECKS PASSED.`）。

## Stop conditions

- Stop if分类文本需要新的产品语义或必须显示为交互控件才能完成任务，因为当前证据只支持静态元数据呈现。
- Stop if a downstream decision payload supplies a category that is itself a dynamic status rather than the current static classification contract.

## Design documentation

- After acceptance and validation: None. The static metadata rule already exists in `DESIGN_RULES.md`.
