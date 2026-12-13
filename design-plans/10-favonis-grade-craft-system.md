# 10 · Favonis 级质感与小白零门槛体验升级方案

> 日期：2026-12-13  
> 适用范围：`DESIGN_RULES.md`、`design-system/`、`apps/apple/`（macOS + iOS）、`apps/ios-web/`（Web PWA）  
> 目标：在保留 PiPiBot 跨设备协同能力与硬件机器人品牌锚点的前提下，把 macOS、iOS 与 Web 三端的视觉质感、排版精度与新手上手门槛拉齐到 Favonis 级别。

---

## 1. 已锁定的 10 项核心决策

| 编号 | 维度 | 已锁定方案 |
| --- | --- | --- |
| Q1 | 色彩与材质 | 修订 `DESIGN_RULES.md`：暗色抬高到 0 色相柔炭灰（`#181818` / `#1F1F1F` / `#282828`），浅色统一为墨纸白（`#F2F2F2` / `#FFFFFF` / `#F1F1F1` / `#141414`）；允许控件与实体产物卡片使用克制的 `1px hairline + 1~3px` 轻环境阴影；保留无霓虹、无紫星光、仅 `400/500` 字重与无全大写纪律。 |
| Q2 | 主工作台结构 | 结合 `09` 提案，桌面主视图收敛为**极简侧栏 + 居中 `768px` 对话流 + 右侧可自动收起的 Workspace Dock**；任务板与待确认作为顶层轻入口。 |
| Q3 | 三端范围 | 先覆盖产品三端：**统一 Token 源 → macOS 原生端 → iOS 原生端 → `apps/ios-web` Web 端**；对外官网落地页后续独立立项。 |
| Q4 | 字体与品牌 | 全端采用开源 `Geist`（拉丁字母与等宽数字）+ 系统 `PingFang SC` / `Noto Sans SC`（中文独立调校字距行高）；保留 PiPiBot 硬件机器人徽标作为克制品牌锚点。 |
| Q5 | 右侧 Dock 切分 | 固定 4 个高频工作面 Tab：**`产物与文件`**、**`改动与 Git`**、**`实况与终端`**、**`计划与步骤`**；无活跃工作面时默认收起，让对话居中呼吸。 |
| Q6 | 对话流信息密度 | **过程默认折叠、产物默认具象、审批内联就地确认**：工具调用合并为 `18px` 状态图标左列的单行可展开时间线；生成文件/网页/报告渲染为带缩略图的实体 `ArtifactCard`；`Needs You` 审批内联钉在流末尾（1 主动作 + 1 次动作）。 |
| Q7 | 移动端与 Web 导航 | 对话与交付流优先：默认首屏直接进入单列对话与产物验收流；有审批时顶部浮出单行轻提醒条；底部常驻 `24px` 悬浮圆角输入框；任务板/设备/伙伴/设置收进左上角抽屉。 |
| Q8 | 实施节奏 | 4 阶段垂直闭环：① 规则/Token/字体/审计基座 → ② macOS 主工作台标杆 → ③ iOS 原生端 → ④ `apps/ios-web` Web 端，每阶段完成 Light/Dark/390px 视觉核验。 |
| Q9 | 开发者模式渐进披露 | 设置页最底部提供一个全局**「开发者模式」**开关（默认关闭）。关闭时整个 App 100% 零术语极简；打开后才露出 CLI 引擎、多机手动路由、自定义 MCP、Git Worktree 与底层终端细节。 |
| Q10 | 新手首次上手 | **直接进主界面 + 就地 1 步激活**：跳过冗长欢迎向导，空状态直接展示 4 张生活/办公一键示例卡；用户点击示例或发第一句话时若尚未配置 AI，就地弹出 1 步激活卡（粘贴 Key 或一键启用本机已装工具，测通即自动继续执行）。 |

---

## 2. 统一视觉基座（Tokens SSOT）

### 2.1 零色相柔炭灰暗色 & 墨纸浅色

| 语义角色 | Dark（柔炭灰） | Light（墨纸白） | 说明 |
| --- | --- | --- | --- |
| `bgSidebar` / `bgWindowTray` | `#181818` | `#F2F2F2` | 侧栏与窗口托盘，柔和区隔主画布 |
| `bgCanvas` | `#1F1F1F` | `#FFFFFF` | 主阅读与对话画布，告别冷蓝黑 |
| `bgSurface` / `bgElevated` | `#282828` | `#FFFFFF` / `#F1F1F1` | 卡片、输入框、Bento 软底块 |
| `bgSurfaceHover` | `#303030` | `#E8E8E8` | 悬停态，无色相偏移 |
| `bgInset` | `#141414` | `#F1F1F1` | 凹陷输入区、代码/终端内嵌底 |
| `textPrimary` | `#E8E8E8`（`oklch(91% 0 0)`） | `#141414`（`oklch(14.5% 0 0)`） | 高对比但不刺眼 |
| `textSecondary` | `#A3A3A3`（`oklch(72% 0 0)`） | `#6B6B6B`（`oklch(52.7% 0 0)`） | 次级说明与元信息 |
| `textMuted` | `#737373` | `#8C8C8C` | 时间戳与辅助提示 |
| `borderSubtle` | `rgba(255,255,255,0.10)` | `rgba(20,20,20,0.08)` | 1px 极淡边界 |
| `borderStrong` | `rgba(255,255,255,0.16)` | `rgba(20,20,20,0.15)` | 交互控件与聚焦前边界 |

### 2.2 同心圆角阶梯（Concentric Radius Scale）

- `radiusChip`: `4px`
- `radiusBadge`: `6px`
- `radiusItem`: `8px`
- `radiusControl`: `10px`
- `radiusPopover` / `radiusSidebarCard`: `12px`
- `radiusActionCard`: `14px`
- `radiusCard`: `16px`
- `radiusDialog`: `22px`
- `radiusComposer` / `radiusBento`: `24px`
- `radiusPill`: `999px`
- 嵌套容器遵守同心公式：`outerRadius = innerRadius + inset + 1px`。

### 2.3 克制微阴影（Elevation）

- Grounded 控件（`elevationControl`）：`0 1px 3px rgba(0,0,0,0.10)`（Dark `0.24`）+ `1px` `borderSubtle`。
- 实体产物卡（`elevationArtifactCard`）：`0 0 0 1px borderSubtle, 0 2px 6px rgba(0,0,0,0.08)`（Dark `0.28`）。
- 悬浮输入框与浮层（`elevationFloating` / `elevationPanel` / `elevationDialog`）：按层级递进，无彩色光晕。

### 2.4 字体与中英分治排版

- 西文与等宽数字：`Geist` / `Geist Mono`（Web 通过 `@font-face` / CDN 渐进加载，Apple 端支持内嵌 `Geist` 字体回退系统 `SF Pro`）。
- 中文：`Noto Sans SC` / `PingFang SC`。
- 仅使用 Regular（`400`）与 Medium（`500`）。
- 中文排版专项参数（`:root:lang(zh)`）：`tracking-display: -0.02em`、`tracking-title: -0.015em`、`tracking-body: 0`、`leading-display: 1.12`、`leading-title: 1.2`。
- 对话阅读列宽上限：`768px`；步骤状态图标固定 `18px` 左列 + `6px` 间距。

---

## 3. 小白零术语与渐进披露规范

### 3.1 全域文案替换表（标准模式强制执行）

| 禁止出现在标准模式的术语 | 标准模式白话替代 |
| --- | --- |
| `Daemon` / `Fleet` / `Mesh` / `Relay` / `HostId` | 我的设备（本机 / 家里电脑 / 手机） |
| `Harness` / `CLI Agent` / `ACP` / `BYOK` | AI 助手 / 模型（默认“自动”） |
| `Skills & MCP` | 扩展能力 / 连接服务 |
| `PermissionTier` / `Sandbox` | 安全确认方式 |
| `Worktree` / `Diff` | 修改预览 |

### 3.2 设置页收敛（7 Tab → 4 白话分类 + 底部开发者模式开关）

1. **通用与外观**：语言、浅色/深色、字体缩放、快捷键、检查更新。
2. **AI 账号**：1 步粘贴 Key 或一键检测本机已装工具，测通即用（隐藏 BaseURL / Temperature / CLI 细项）。
3. **设备与连接**：扫码配对手机/电脑 + 开关常用连接服务。
4. **安全与记忆**：2~3 档白话确认策略 + 记住我的偏好 + 清空记录。
5. **底部「开发者模式」开关**（默认关闭）：打开后才显示 CLI 引擎切换、多机手动路由、自定义 MCP、Git Worktree 与底层终端详情。

---

## 4. 四阶段实施与验收计划

- **阶段 ①（当前）**：写入本规格文档；同步更新 `DESIGN_RULES.md`、`design-system/tokens.css`、`apps/apple/Sources/PipiBotKit/DesignSystem/DesignTokens.swift`、`scripts/audit-design-system.mjs`；验证 `npm run audit:design` 与 `swift build`。
- **阶段 ②（macOS 主工作台标杆）**：重构 `PipiWorkspaceView` 与 `PipiSettingsView`——极简侧栏、`768px` 对话流、折叠单行步骤时间线、实体 `ArtifactCard`、内联审批卡、`24px` 同心圆角输入框、右侧 4-Tab 自动收起 Dock、空状态 4 示例卡 + 就地 1 步激活、4 分类设置 + 开发者模式开关。
- **阶段 ③（iOS 原生端）**：重构 `PipiIOSCompanionRootView`——对话优先首屏、顶部轻审批提醒条、左上角抽屉、`2×2` 产物缩略图网格、底部 `24px` 悬浮输入框。
- **阶段 ④（`apps/ios-web` Web 端）**：同步升级 PWA 样式与交互骨架，与 iOS/macOS 达成 Light / Dark / 390px 三端视觉一致。
