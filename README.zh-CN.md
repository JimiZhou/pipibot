<div align="center">

<img src="packages/relay/public/app-icon.png" alt="PiPiBot" width="96" height="96" />

# PiPiBot

**你的私人 AI 助手团队。**

[官方网站](https://pipibot.jimizhou.com) · [下载 Mac 版](https://github.com/JimiZhou/pipibot/releases/latest) · [打开手机端](https://pipibot.jimizhou.com/pair) · [English](README.md)

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="packages/relay/public/mac-workspace-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="packages/relay/public/mac-workspace.png" />
  <img src="packages/relay/public/mac-workspace.png" alt="PiPiBot macOS 工作台" width="100%" />
</picture>

</div>

---

## PiPiBot 能帮你做什么

- **多位助手，各有所长** — 全能助理、编程搭档、写作助手与任务管家常驻在你的 Mac 里，点一下就开工。
- **拉个群，一起干活** — 一句话说清目标，几位助手按各自专长分工推进，在同一条时间线里汇报结果。
- **任务一目了然，手机随时接续** — 在任务台查看进度并确认重要改动；手机扫一下二维码就能加密连上电脑，不用装额外软件。
- **留在你自己的电脑里** — 对话记录、本地文件和密钥始终保存在你的设备中，完全免费开源。

---

## 界面一览

### 多助手群聊
像和同事建群一样，交代一次目标，大家同步推进并汇报结果。

<img src="packages/relay/public/mac-group.png" alt="PiPiBot 多助手群聊" width="100%" />

### 任务台与手机扫码连接
正在做什么、哪些等你确认、哪些已完成一目了然，扫码即可在手机上安全同步。

<img src="packages/relay/public/mac-mission.png" alt="PiPiBot 任务台" width="100%" />

---

## 快速开始

### 1. 下载 Mac 版（推荐）
前往 [GitHub Releases](https://github.com/JimiZhou/pipibot/releases/latest) 下载最新的 `PiPiBot-x.x.x-arm64.dmg`，拖入「应用程序」打开即可。

> 支持 Apple Silicon（M 系列芯片），macOS 14 及以上版本。

### 2. 用手机扫码连接
无需单独下载 App：
1. 在 Mac 版 PiPiBot 打开「**任务台**」，点击左下角「**开启连接**」。
2. 用手机相机扫描二维码，或访问 [pipibot.jimizhou.com/pair](https://pipibot.jimizhou.com/pair)。
3. 在手机浏览器选择「添加到主屏幕」，即可像原生应用一样全屏使用。

手机与电脑之间全程采用端到端加密，中继节点无法读取你的任何消息内容。

### 3. Linux 常驻主机（可选）
如果你有一台闲置主机或云服务器，也可以用一行命令 24 小时运行：

```bash
npm i -g @pipibot/daemon && pipibot-daemon start
```

### 4. 让不同设备完成同一个任务

在常开的电脑上运行完整版客户端 `pipibot up -d --home`，其他设备登录同一账号。打开「跨设备任务」，写下目标即可开始。换到手机或 iPad 后，从「最近任务」打开原任务。需要另一台电脑处理文件时，展开「交给其他设备」。

[查看设备接入、项目绑定、助手复用和跨机工作流示例](docs/architecture/09-PERSONAL-AGENT-FLEET.md)。这条路径需要支持 `fleet-tasks` 的新版中继和节点客户端。

外部 Agent 也可[通过 MCP 接管完整版节点](docs/architecture/09-PERSONAL-AGENT-FLEET.md#外部-agent-通过-mcp-接管节点)，不需要 Tailscale。在新版 Web「我的设备 → 管理 MCP」中搜索节点可用工具、按客户端生成 Token、复制 MCP 配置或撤销授权。默认只读；完整控制允许以节点用户执行任意命令。中继能读取 MCP 请求和结果。

将完整版节点 CLI 用 `pipibot login` 登录到同一个中继账号，再运行 `pipibot up -d`。在中继的「我的设备 → 模型与自动更新」可下发各 Harness 的默认模型和自动升级开关。设备列表显示在线节点已应用的策略状态，离线节点重连后会收到最新版本。

在 Web 工作台的「终端」用结构化输出或 CLI 模式派发任务。打开「跨节点接力」，选择目标节点、已安装的 Harness 和工作目录。任务到达当前轮的检查点后，源节点会发送原任务与最近输出。中继保存加密队列，目标节点恢复上线后继续执行。可以在「接力记录」查看同一任务的历次交接。

Web 工作台的「任务 → 设备与会话」可直接派发任务和查看接力记录。iOS 在「任务 → 跨设备任务」使用同一账号登录，可查看会话输出、安排接力和下发 CLI 节点策略。微信 iLink 已绑定的账号可发送 `/fleet` 查看指令，派工后回传的会话链接可在 Web 继续查看。

启用「带上 Git 已跟踪改动」可一起恢复最多 24 KiB 的 Git 补丁。目标目录须处在同一提交，且工作区干净。源目录的未跟踪文件需提前处理。本机的 Harness 登录和凭据由各节点管理。

Apple Silicon 验收包内附「启动跨节点验收.command」，可在同一台 Mac 验证两套隔离工作区、断线接力和中继重启恢复。执行环境和模型由本地测试 Harness 模拟。

---

<details>
<summary><strong>开发者：从源码构建与自建中继</strong></summary>

```bash
# 运行完整校验与测试
npm run verify

# 构建 macOS .app 与 .dmg 安装包
npm run app:mac
npm run app:dmg

# 自建端到端加密中继服务
node --experimental-strip-types packages/relay/src/cli.ts --host 127.0.0.1 --port 9191
```

更多架构与设计文档请参阅 [docs/](docs/)。

</details>

---

## 开源协议

MIT © [JimiZhou & PiPiBot Contributors](LICENSE)，第三方声明详见 [NOTICE](NOTICE)。
