# PiPiBot 升级计划｜交给助手后，随时知道做到哪一步

**本篇保留任务板与收件箱的专项审视。** 整体开发顺序以 [09 一个 PiPiBot，所有设备共同完成任务](09-one-pipibot-across-devices.md) 为准。先让用户在任一设备继续同一个任务，同步解决完成状态与待确认口径问题。本篇阶段编号用于查找专项细节。

基于 2026-12-12 工作区，HEAD `1e94cbae47640bb0363551fad61e07c31ad9bcfa`，含未提交的 Mac、iOS 和 Fleet 改动。本文是设计与开发提案。证据来自 Swift、TypeScript 源码和竞品官方资料，尚未做真机走查或用户测试。

## 用一次周报任务检验产品

> “把本周项目进展整理成一页周报，附原始记录链接。先给我看草稿，不要发出去。”

| 时刻 | 用户应该看到什么 | 主操作与结果 |
| --- | --- | --- |
| 周五在 Mac 交代 | 本周项目周报 · 研究助手 · Mac Studio | **开始整理**。收到真实运行状态再显示执行中。只想记录时选「加入待办」 |
| 通勤时手机打开任务 | 已整理 3 条进展，有 1 条缺少来源 | **查看待核实项**。只有实际产出支持该摘要时才显示数字 |
| 助手需要取舍 | 是否将未核实的交付日期写入周报？下方只展示相关原文和来源 | **先略过这条** 或 **补充来源**。保留实际选项含义，决定后回到原任务 |
| 回到 Mac | 周报草稿 · 已附来源 · 尚未发送 | **查看草稿**。核对后「确认完成」或「要求修改」，修改保留原任务 |
| 下周还要用 | 每周五 16 时 · 研究助手 · 只生成草稿 | **启用例行任务**。启用前可编辑，启用后可暂停 |

这是目标体验示例。本篇先描述 Mac 本机流程。手机接入需要相同任务标识、可读取的内容和可回传的决定。这个例子无需接入邮件发送，也无需录屏学习。

## Rex 解决工作连续性，Grok Bot 解决委托连续性

| 借鉴的能力与公开依据 | PiPiBot 已有基础 | 建议取舍 |
| --- | --- | --- |
| Rex 的 [Activity Mode](https://www.superlogical.com/updates/rex-available-to-everyone) 与[程序状态协议](https://www.superlogical.com/rex/docs/what-is-rex)让用户跨会话找出正在工作、等人和已结束的程序 | Mac 有任务板、下一步、活动流、会话运行记录 | 首先让状态与点击后的对象一致。暂不引入终端分屏、协议适配或另一个仪表盘 |
| Rex 将断开客户端、重新连接、[服务器重启后的恢复](https://www.superlogical.com/rex/docs/features/session-restore)分开处理，程序续跑依赖支持 | Fleet 已有远端会话、接力记录和检查点，iOS 能调度节点 | 让用户区分「回到原会话」与「换台机器继续」。中断必须可见 |
| Grok Bot 的[常驻执行、跨端对话与审批](https://x.ai/news/introducing-grok-bot)让用户交代目标后只在必要时介入 | 有对话、群组、独立审批、看板认领和远端派工 | 把「加入待办」和「开始执行」拆开。用户能从待确认项回到决定所影响的工作 |
| Grok Bot 的[示范工作流程、协作与记忆建议](https://grok.com/product/bot)让成功经验可复用 | 有例行、自动化蓝图、按助手隔离的记忆和多人协作交付物 | 从已验收结果预填一份可编辑例行任务。先验证用户是否复用，再考虑示范录制 |

## Mac 任务板是本轮审视的主界面

### Design language

- **审视范围**　[Mac 入口](../apps/apple/Sources/PipiBotMacApp/PipiBotMacApp.swift#L284) → [工作区任务板与独立收件箱](../apps/apple/Sources/PipiBotMacApp/PipiWorkspaceView.swift#L2534) → [看板与待确认分支](../apps/apple/Sources/PipiBotMacApp/PipiMissionBoardView.swift#L95)。iOS 与 Fleet 仅核对接续条件。
- **设计依据**　[DESIGN_RULES.md](../DESIGN_RULES.md) 与 [design-system.md](../design-system/design-system.md) 约束原生端。保持中性底色、常规与中等字重、裸图标、单层列表，实时状态可用 6pt 圆点，避免同屏重复统计。
- **组件归属**　[DesignTokens](../apps/apple/Sources/PipiBotKit/DesignSystem/DesignTokens.swift#L783) 定义桌面 32pt、移动端 44pt，[`PipiActionButton`](../apps/apple/Sources/PipiBotKit/DesignSystem/CanonicalBlocks.swift#L205) 通过密度使用它们。沿用 `PipiTokens.fontSubheadline`、`fontCaption`、`textSecondary`、`bgSurface`。现有 `missionColumn` 是状态点和列标题的样例。
- **Explicit exceptions**　None documented

### Findings

| # | 问题 | 证据与可复现结果 | 建议修改 | 范围 | 置信度 |
| --- | --- | --- | --- | --- | --- |
| 1 | 同一轮可以同时显示为「执行中」和「已完成」 | [创建运行记录](../apps/apple/Sources/PipiBotKit/State/PipiAppStore.swift#L2845)后以相同 runId 加入 activeRuns。[进行中](../apps/apple/Sources/PipiBotMacApp/PipiMissionBoardView.swift#L624)渲染它，[已完成计数](../apps/apple/Sources/PipiBotMacApp/PipiMissionBoardView.swift#L200)却包含全部记录，[列表](../apps/apple/Sources/PipiBotMacApp/PipiMissionBoardView.swift#L726)取前五条，连运行中也标「需关注」 | 从完成列及其计数移出原始运行历史，历史留在活动流 | Mac 看板、活动流 | 高，源码直接证明 |
| 2 | 「待确认 1」打开可为空 | [看板转待确认](../apps/apple/Sources/PipiBotKit/State/PipiAppStore+Board.swift#L315)只改变线程并记录事件。[标签](../apps/apple/Sources/PipiBotMacApp/PipiMissionBoardView.swift#L369)计入该线程，[收件箱](../apps/apple/Sources/PipiBotMacApp/PipiShellSubViews.swift#L92)只列会话审批、决策和新助手提议。仅一条待确认线程即可触发 | 收件箱加入待确认线程，入口计数、列表和空状态读取同一集合 | Mac 任务板与侧栏收件箱 | 高，源码直接证明 |
| 3 | 看板标题重复列计数，还可能与下一步冲突 | [顶部汇总](../apps/apple/Sources/PipiBotMacApp/PipiMissionBoardView.swift#L319)复用下方[列标题](../apps/apple/Sources/PipiBotMacApp/PipiMissionBoardView.swift#L1366)数字，违反禁止重复汇总的规则。仅有全局审批时，顶部可显示「全部运行平稳」，[下一步](../apps/apple/Sources/PipiBotMacApp/PipiMissionBoardView.swift#L224)却要求审批 | 去掉顶部状态汇总，费用归已有「用量」页 | Mac 任务板顶栏 | 高，源码直接证明 |

### Improve first

先修第 1 项。[实际审批路径](../apps/apple/Sources/PipiBotKit/State/PipiAppStore.swift#L3128)会以 `.succeeded` 结束生成审批卡的这一轮，同时把会话设为 `.needsYou`。只过滤成功运行仍会误报任务完成。这会直接影响用户能否放心离开电脑。

## P0 让 Mac 的每个状态都能打开正确对象

**可独立验证的界面改动。** 只改现有任务板、收件箱与必要的只读状态计算，不改运行协议、持久化模型和调度器。

1. **完成看交付，活动看记录。** 在 `PipiMissionBoardView.swift` 的 `completedTaskCount` 和完成列同时移出 `runRecords`，保留已完成线程和已合入工作树。若线程明确关联该工作树，只展示一条并保留合入证据。活动流保留原有租约、跟进和事件，加入运行历史，区分运行中、成功结束、失败、已取消。沿用 `onOpenConversation`。相同 runId 只出现一次，失败提供「查看原因」，取消不催办。
2. **同一个待确认集合驱动所有入口。** 在 [PipiAppStore+Board.swift](../apps/apple/Sources/PipiBotKit/State/PipiAppStore+Board.swift#L11) 复用 `boardNeedsYouThreads`，连同 [三类现有待办](../apps/apple/Sources/PipiBotKit/State/PipiAppStore.swift#L579)派生 Mac 收件箱条目。工作区、标签、空状态、下一步共用，保留全局收件箱范围。同屏只在一个入口显示待确认总数，独立收件箱打开后不再重复总数。用来源类型和原始 ID 路由，明确关联的同一决定只算一次。不要直接改全局 `totalNeedsYouCount` 影响菜单栏等消费者。
   - 看板线程打开已有详情，提供「重新开放」「确认完成」。侧栏入口也路由到该线程，保留原频道。会话审批沿用 `PipiInlineApprovalCard`，决策按钮使用实际选项名。代码审查与助手优化保留专属目的地，避免混作可直接批准的事项。
   - 去掉重复的顶部统计。现有四列保留。第一列改为「待开始」，分别标出可认领、等待前置任务、已认领但尚无执行反馈。第二列「进行中」只列有活跃执行证据的任务。第三列改为「待处理」，容纳需要处理的线程、审批和审查，按来源标识。频道筛选只作用于可归属该频道的线程，全局事项标明「全部频道」，不显示与真实待办矛盾的空状态。
3. **下一步直接落到对象。** [当前活动页](../apps/apple/Sources/PipiBotMacApp/PipiMissionBoardView.swift#L808)以看板事件为主。若只有一个活跃会话，直接打开它。群组按 groupId 打开原群，多个运行时进入包含这些运行的活动流。认领候选沿用[已有优先级、依赖与频道规则](../apps/apple/Sources/PipiBotKit/State/PipiAppStore+Board.swift#L179)，无候选时刷新推荐并明确反馈。
   - 优先顺序建议为等待用户决定 → 审查交付 → 查看正在运行的工作 → 可认领任务 → 查看阻塞或已认领事项 → 新建。将「查看正在运行」提前是待验证的产品取舍，避免用户回来找进度时先被引导领取更多任务。
   - 焦点条保留一个动作，去掉复述标题的说明和图标底框。示例为「周报草稿等你确认　研究助手 · Mac Studio　[查看草稿]」。窄窗优先保留任务名和动作，次要信息移入详情。必要解释交给已有 `PipiInfoHelpButton`。

**验收门槛**　仅有认领租约时，执行中数量为 0。单个运行中、运行失败、用户取消、生成审批后本轮成功，这四种输入都不增加完成数。仅一条看板待确认时，收件箱显示该条并可打开，处理后归零。仅一条会话审批时，不能同时出现「全部运行平稳」。空状态只留一句和一个可执行动作。

## P1 让用户能明确委托，也能中途换设备

### P1a 在 Mac 交代目标后看见真实执行

[发布到看板](../apps/apple/Sources/PipiBotMacApp/PipiMissionBoardView.swift#L1101)调用 `createBoardThread`。[认领](../apps/apple/Sources/PipiBotKit/Runtime/PipiBoardEngine.swift#L250)写入负责人、租约和事件。这两条原生路径本身都不能证明已启动助手。

- 在新任务表单保留「加入待办」，新增明确的「交给研究助手执行」。默认展示当前助手和实际执行位置，切换助手、模型与节点按需展开。只有待办意图时不启动运行。
- 先做本机单助手。复用 [创建对话](../apps/apple/Sources/PipiBotKit/State/PipiAppStore.swift#L2218)、[发送任务](../apps/apple/Sources/PipiBotKit/State/PipiAppStore.swift#L2461)和 [线程关联字段](../apps/apple/Sources/PipiBotKit/Models/SessionHostModels.swift#L1687)。对已有依赖的任务保留等待关系。认领成功显示「已认领」，收到运行反馈才显示「执行中」。
- 在原任务详情展示最新成果、依据与未解决项。有 `deliverableRef` 就打开对应成果，有工作树就进入已有审查；只有对话时提供「查看回复」。本轮结束不自动验收。复用现有完成操作，保留手工任务直接完成的能力。
- **验收**　加入待办不触发运行。显式委托一次只生成一次执行，重新打开仍能回到原会话。遇到阻塞显示前置任务，失败可回原会话修改。生成周报草稿后用户能查看来源、要求修改、确认完成。

### P1b 跨设备先接回原会话，再考虑迁移

[iOS 已有下一步](../apps/apple/Sources/PipiBotIOSUI/PipiIOSCompanionRootView.swift#L102)，不重复建设旧路线图中的卡片。当前「查看进展」切到以 boardThreads 为数据的任务板，远端输出与接力在[节点调度](../apps/apple/Sources/PipiBotIOSUI/PipiIOSFleetView.swift#L268)。先连接这些入口。

| 场景 | 应呈现的状态与操作 | 技术边界 |
| --- | --- | --- |
| 手机查看 Mac 发起的远端任务 | 「Mac Studio 正在执行」→「查看进展」 | 用 [FleetClient](../apps/apple/Sources/PipiBotKit/Runtime/PipiFleetClient.swift#L9) 的 hostId 与 sessionId 定位原会话，只读打开，不重新派发 |
| 用户主动换机器 | 「本轮结束后交给 Linux」→「查看接力」 | 仅对可接力、已有持久记录且目标支持的会话开放。用 taskId 串起源、目标两次会话 |
| 目标机离线 | 「等待目标设备上线」→「查看上次输出」 | 有 queued 回执才显示排队。源不可访问且没有留存输出时，展示可见的接力记录 |
| 执行宿主重启 | 「执行中断」→「查看最后记录」 | [恢复逻辑](../packages/daemon/src/relay-agent-host.ts#L892)会将保存时仍运行的会话标为 interrupted。不得显示已自动续跑 |
| 对话请求确认 | 动作、对象、影响范围与真实选项 → 处理后回原任务 | [iOS 现有决策卡](../apps/apple/Sources/PipiBotIOSUI/NeedsYouSwipeDeckView.swift#L31)读取 pendingDecisions。确认目标宿主的会话审批可读取、可回传并返回最终状态后才开放对应操作 |

**依赖与止步点**　先用一条真实 Fleet 任务验证两端可以查到同一会话，再接入任务板。原生 Board 的 threadId、conversationId 与 Fleet 的 taskId 不能按标题猜测关联。若缺少可持久化映射，先交付 Fleet 范围内的查看与接力，把映射和远端审批回传单独估算。已有[接力实现](../packages/daemon/src/relay-agent-host.ts#L990)传递原目标、近期输出及可选 Git 检查点，不承诺迁移正在运行的进程。

**验收**　手机从任务入口至目标会话最多两次操作，查看不产生新运行。接力后 taskId 相同、目标 sessionId 可追踪。离线排队、重启中断、目标目录错误分别有明确反馈。未能读取或回传的审批不显示成功。

## P2 从一次满意的交付生成下一次委托

- 在已验收任务的更多操作中提供「设为例行任务」。从原始委托、用户明确修改和交付要求预填可编辑内容。示例为「每周五生成一页周报，附来源，只产出草稿」。不把上周数字、临时路径或一次性审批写进长期规则。
- 复用 [例行表单](../apps/apple/Sources/PipiBotMacApp/PipiBotsHubView.swift#L865)、[`PipiBotRoutine`](../apps/apple/Sources/PipiBotKit/Models/PersonalBotModels.swift#L1658) 和 [执行入口](../apps/apple/Sources/PipiBotKit/State/PipiAppStore.swift#L1813)。现有构造器默认启用，预览阶段保持表单草稿，只有明确启用后才保存并调度。沿用已有停止和编辑入口。
- **验收**　取消预览不产生例行任务。启用后按选定周期执行，下一次产出能回查，暂停后不再自动执行。遇到新的审批仍按现有权限处理。先做单助手的每周例行，暂缓完整桌面录制与技能合成。

## 验证与发布顺序

| 交付顺序 | 验证方法 | 通过条件 |
| --- | --- | --- |
| P0 状态与收件箱 | 扩展 [Board 实际生命周期测试](../apps/apple/Tests/PipiBotKitTests/PipiBotBoardCoordinationTests.swift#L15)，调用真实 Store 和筛选逻辑。检查 Mac 浅色、深色、中英文、长标题和最窄支持窗口 | 上述错误状态为 0，点击后对象正确，计数、空状态与展开后的集合一致 |
| P1a 委托与验收 | 同一输入分别走待办、立即执行、等待决定、要求修改与验收 | 用户能区分已记录、已执行、已交付。未确认的草稿仍可继续修改 |
| P1b 跨端 | 先跑 [Relay 接力测试](../packages/relay/test/relay.test.ts#L517)，再用 Mac 与 iPhone 走查断连、重连、离线接力。覆盖 390pt 和大字号 | 读同一会话不重复派工。模拟节点测试与实体跨机结果分开记录 |
| P2 复用 | 以本次周报建立每周例行，核对下一次运行和暂停 | 预览零副作用，生成新一期内容，暂停有效 |

开发后沿用仓库命令。Mac 跑 `npm run test:apple`、`cd apps/apple && swift build --product PipiBotMacApp`，回到仓库根目录跑 `npm run audit:design` 和 `git diff --check`。跨端阶段补 `npm run test:relay`、`npm run test:daemon` 和 iOS 设备验证。设计脚本不能证明状态语义或点击结果。

建议用 5 名目标用户做首轮测试。先记录当前版基线，再用相同任务复测。目标为至少 4 人在 10 秒内指出哪项工作等自己、由谁执行，并在两次操作内打开对应事项。额外记录「误以为已经完成」和「为查看进度重复派工」次数，目标均为 0。以上为建议门槛，尚无实测数据。

验收后再更新 [04 竞品优化路线图](../docs/roadmap/04-COMPETITIVE-OPTIMIZATION.md) 的 iOS 状态，记录「运行历史与已验收成果分开」的决策。保留现有设计系统、导航和设备管理入口。暂不扩展到 PWA 改版、常驻云主机采购、新同步协议或全局视觉重做。
