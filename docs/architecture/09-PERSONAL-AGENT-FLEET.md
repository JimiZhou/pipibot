# 一个 PiPiBot，多台设备一起工作

本文对应仓库中的 0.17.0 完整版节点客户端。使用前先确认部署的 Relay 提供 `/cli/version.json`，清单的 `features` 包含 `fleet-tasks`。网站、节点客户端和 Apple 应用分别发布。旧版网站不会因为本地源码更新而自动获得这些功能。

## 日常使用

1. 选一台经常开机的电脑做主控，例如 Mac Studio。其他电脑登录同一账号，提供它们已有的助手和工具。项目继续存放在原来的电脑上。
2. 在 Mac 任务板打开「跨设备任务」，在 iPhone 或 iPad 的任务页打开电脑图标，网页则打开「任务」。只有一台在线主控时直接进入「我的任务」。
3. 写下目标，选择「开始任务」。要使用已有工程，首次在「任务选项 → 添加项目」填入项目所在设备、文件夹和常用助手。以后选项目名即可。对有特定工程要求的任务应选项目，否则会使用执行设备的默认目录。
4. 换设备时从「最近任务」打开原任务。只有「继续任务」会追加一轮。若要改用其他电脑，展开「交给其他设备」，选择目标、工具或助手，还可以带上一份前序步骤的文件。
5. 需要批准时核对设备和动作。结果可用后选择「确认完成」。任务验收后仍能继续。设备离线时，已固定到该设备的步骤会等待，其他独立步骤可继续。

网页「对话」在配置主控后使用默认管家发送新目标会转到同一任务列表。明确选定单个助手的对话、原有本机会话、看板和跨设备任务仍是不同记录。微信 iLink 已绑定的用户可用 `/tasks`、`/work 项目名 | 目标`、`/task 任务ID` 和 `/continue 任务ID | 补充要求`。批准和验收留在任务页面。

## 设备各自需要什么

| 角色 | 能力 | 使用条件 |
| --- | --- | --- |
| 主控 | 保存项目和任务、选择执行者、调度并行步骤、分块转发文件、等待确认 | 一台运行完整版 CLI 的常开设备，建议只设一个主控 |
| 完整版执行端 | 用本机现有 CLI、桌面程序提供的命令接口、指定构建或检测工具工作 | Node.js 22.6+，本地已有对应软件、登录授权和目录 |
| Python Lite 或 POSIX Edge | 通过主控查看系统信息、运行时间和磁盘用量，执行前需确认 | 轻量运行时。可用于兼容的 NAS、路由器、ARM 板等 |
| 操作端 | 提交、查看、批准、接续和验收 | Web、Mac、iPhone 或 iPad。只操作任务时不需要项目副本和编译环境 |

设备按实际运行时和已登记能力选择。树莓派、VPS、PC 和 NAS 能运行完整版时也能承担构建和文件处理。具体驱动、USB 配对、签名、SDK 和 GPU 软件仍在执行设备上安装。轻量节点原有的独立远程 Shell 入口与主控的三项只读操作分开。

## 安装、角色与连接

新版网站的「我的设备 → 添加设备」可复制安装命令。仅在主控电脑勾选「将这台常开的电脑设为主控」。网站安装器面向 macOS 和 Linux 系的 shell，按架构、内存和运行时选择版本。Windows 需自行准备 Node 及独立 CLI 文件，当前检测可执行文件以 `.exe` 为主。以下命令假设已安装本仓库的独立 CLI。

```bash
# 在 Mac Studio 上
pipibot login
pipibot up -d --home --name "Mac Studio" --workspace "$HOME/Projects"

# 在另一台电脑上
pipibot login
pipibot up -d --name "MacBook Air"
```

已有后台进程时先确认空闲再重启。长期主控推荐在 `~/.pipibot/fleet.json` 里写 `"home": true`。设置了 `PIPIBOT_CLI_AUTH_FILE` 时配置文件位于该凭据文件同目录。配置启动时读取。主控和节点自己的状态保存在同目录的 `cli-sessions/<用户ID>/<设备ID>/` 下。主控离线时其他终端无法读取或提交新任务，已启动的远程进程可能仍在执行。

- 账号服务提供登录、设备目录、在线状态、版本和能力。主控仍依赖目录服务。项目要求、目标和步骤在主控持久化，执行端保存其收到的输入、会话和工具文件。
- 完整版节点与 Apple 客户端的任务请求优先尝试能到达的私网 IPv4 或组网地址。直连通过加密信封传输，无法连接时回到加密 WebSocket 中继。网页连接 Node 主控主要经中继。未实现任意公网 NAT 穿透。可用 `"direct": false` 关闭本机直连监听，或用 `"address"` 指定可用私网接口。写请求发出后若回执不明，先刷新任务再决定是否重试。
- 两个远程执行端间传文件时经过主控，按 192 KiB 分块，从接收端已有字节数接续，末尾核对 SHA-256。目录服务不保存明文包。一次步骤支持一个输入和一个输出，原件及分块留在执行端的 `work/<步骤ID>/`，当前没有自动清理。只传已声明的文件，工程目录及依赖不会随任务复制。
- Lite 和 Edge 经 HTTPS 长轮询，服务端能读取命令和结果。只应接入自己信任的设备、账号和服务。外部 Agent 是否将内容发送给模型服务由各自配置决定。

## 外部 Agent 通过 MCP 接管节点

每台运行完整版 `pipibot up` 的电脑都有独立的 MCP 地址，默认没有授权。外部 Agent 通过 HTTPS 请求 Relay，Relay 经节点主动建立的 `/ws` 连接转发，不需要 `--home`、Tailscale 或新增节点入站端口。Lite、Edge 和仅运行 Apple 控制端的设备不提供这个入口。

**部署前提**：更新 Node Relay 和独立 CLI，确认 `/cli/version.json` 包含 `node-mcp`、`mcp-catalog` 和 `mcp-admin`，并检查发布的 CLI 版本。若部署目录有 `cli/pipibot.ts`，它优先于源码，发布时也要更新。将 `/mcp/*`、`/api/devices/*/mcp` 和 `/ws` 路由到同一 Relay 实例，保留 `Authorization`、MCP 请求头和原始对外主机名、协议，不要记录授权头或请求正文。升级旧节点后，在空闲时重启其后台进程。

### 在 Web 上为外部客户端签发 Token

1. 使用设备所属账号登录 `/login`，在「我的设备」找到在线的完整版节点，打开「管理 MCP」。入口只在节点报告支持 Web 管理时出现。
2. 填写客户端名称，选择「只读会话」「自选工具」或「完整控制」。建议先用「自选工具」，按名称搜索或按分组勾选。「全选匹配项」只选当前搜索结果。对支持工具数量有限的客户端，优先勾选少量常用工具。
3. 生成 Token 后，选择「复制 MCP 配置」粘贴到兼容客户端，或分别复制地址和 Token。浏览器生成随机 Token，签发时仅把摘要发给节点；关闭窗口后不能取回明文。遗失时撤销并重新签发。
4. 每个客户端可独立撤销。Web 和 CLI 共用节点授权文件。节点离线时无法在 Web 上修改授权，可在本机用 CLI 撤销。

### 节点如何发现工具

| 来源 | 暴露规则 |
| --- | --- |
| 会话与文件 | 节点信息、会话接管、终端、目录、批量读取、行范围读取、文件校验、复制、移动、写入和单处文本替换 |
| Agent 和 Fleet | 已识别的 Agent 生成 `agent_*` 工具；`fleet.json` 中不要求确认的工具生成 `fleet_*`，参数来自其模板。需要确认的工具仍走原任务审批流程 |
| 浏览器 | 检测到受支持的 Chromium 内核浏览器或已有运行中的浏览器时，提供标签页、导航、页面快照、截图、点击、键盘和滚动操作 |
| Git 和代码搜索 | 找到 Git 时提供状态、历史、差异、分支、工作树等结构化工具；找到 ripgrep 时提供 `find_files` 和 `search_text` |
| 本机命令 | 扫描节点进程 `PATH` 中的绝对目录，按顺序去重可执行文件，Windows 只扫描 `.exe`。普通命令名变为 `cmd_*`，特殊名称映射为带摘要的 `bin_*`。不读取交互式 Shell 的别名、函数，也不自动加载其他客户端的 MCP 配置 |

例如，节点装有 Git 时，`git_status` 可以直接查看改动，`cmd_git` 则接收 `{"args":["status","--short"],"cwd":"/path/to/project"}`。命令通过独立参数执行，不会展开 Shell 变量；命令和 Fleet 模板的单次执行限时 15 秒，长任务使用会话。安装新命令后，重新打开管理面板或从头请求 `tools/list` 即可刷新。修改进程的 `PATH`、Agent 或 Fleet 配置后需重启节点。

完整控制包含此后新发现的工具；自选授权按工具名保存，节点对列表和实际调用应用相同限制。`tools/list` 每页最多 100 项，按 `nextCursor` 获取后续页。获得 `search_tools` 授权的客户端可按关键字查找本授权范围内的工具。**选工具不是系统沙箱**：解释器、Shell、Agent、可写文件等入口可能间接执行其他命令。

### 用 CLI 管理同一批授权

在目标电脑执行前两行登录并启动（已在线的新版节点可跳过）。每个外部客户端单独签发一个 Token，按需要选择只读或控制，不必同时创建两种：

```bash
pipibot login
pipibot up -d
pipibot mcp create reviewer
pipibot mcp create assistant --control
pipibot mcp list
```

`create` 仅显示一次 Token。把输出的 URL 和授权头配置到支持 Streamable HTTP 和自定义 Bearer 请求头的 MCP 客户端。以下是配置示例，实际字段以客户端为准；用客户端的密钥存储保存 Token，不要提交到项目仓库。接入多台电脑时，每台配置一个不同名称的服务器。

```json
{
  "mcpServers": {
    "pipibot-mac": {
      "type": "http",
      "url": "https://pipibot.jimizhou.com/mcp/<hostId>",
      "headers": { "Authorization": "Bearer <本机签发的完整Token>" }
    }
  }
}
```

- **只读**：`node_info` 查看节点和已安装的 Agent，`list_sessions` 找到会话 ID，`get_session` 查看状态和近期输出。可看到其他客户端的会话内容，输出可能含敏感信息。
- **控制**：用 `dispatch_agent` 启动 Agent 或持久终端（`agent: "shell"`），用 `get_session` 轮询。对其他客户端持有的运行中 TUI，先 `takeover_session` 转移输入权，再 `send_input` 发送一行或 `send_keys` 发送原始按键。非交互任务不能接管输入。`stop_session` 可停止运行中的任务。
- **主机权限**：控制授权还提供 `run_shell`、`list_directory` 和 `read_file`。它等同于以节点进程用户执行任意命令，工作目录不是沙箱。只给完全信任的客户端签发控制授权。

在目标电脑执行 `pipibot mcp revoke assistant` 可撤销后续调用，不会自动终止已启动的进程。授权变更不需要重启。节点授权文件只保存名称、权限、可选工具清单和 Token 的 SHA-256 摘要。与原有端到端加密的设备通信不同，**MCP 的 HTTPS 在 Relay 终止，Relay 能读取 Token、命令和结果**。仅使用可信中继。节点离线时不排队，收到 `execution_unconfirmed` 时先核对状态，避免重复执行。

## 两台电脑可复现的工作流

示例使用 macOS 或 Linux 自带的 cp 和 wc。主控工作目录需有一份可读的 progress.txt。在主控写入以下配置。

```json
{
  "home": true,
  "tags": ["build"],
  "instructions": "优先复用现有项目，只汇报结果和需要我决定的事。",
  "tools": {
    "pack": {
      "label": "准备报告",
      "command": "cp",
      "args": ["progress.txt", "{output}"],
      "output": "report.txt"
    }
  },
  "workflows": {
    "跨机核对报告": {
      "keywords": ["跨机核对报告"],
      "steps": [
        { "tool": "pack", "tag": "build" },
        { "tool": "verify", "label": "检查文件大小", "tag": "portable", "input": 0, "confirm": true }
      ]
    }
  }
}
```

在便携电脑写入以下配置。

```json
{
  "tags": ["portable"],
  "tools": {
    "verify": {
      "label": "检查文件大小",
      "command": "wc",
      "args": ["-c", "{input}"]
    }
  }
}
```

启动两端后输入「跨机核对报告」，或在任务选项直接选择工作流。批准第二步，展开执行详情核对字节数。把 cp 换成输出文件到指定位置的构建脚本，把 wc 换成本机厂商工具，即可沿用同一交接机制。若需自动回到原助手分析结果，在配置中追加 `{"agent":"codex","prompt":"根据验证记录判断是否通过"}` 并在发起时选择对应项目。

- 主控用关键词匹配已配置的工作流，也可以显式指定。未匹配的任务交给可用助手。当前没有对任意自然语言自动拆解出可靠工作流的保证。
- 步骤默认串行。`after: []` 可独立启动，`after: [0, 1]` 等两步完成。`input: 0` 还会等待第一步的文件。序号从零开始。`hostId` 固定设备，`tag` 限定能力。自动选择优先已绑定的项目设备和已有外部助手，再比较 CPU 核数。没有实时负载、GPU 自动探测或传输成本预测。
- 工具命令和参数保存在执行端。`{output}` 是实际写入路径，`output` 是展示文件名。`{input}` 为已经验证的文件路径。工具可设置固定 `cwd` 和 `confirm`。需要传文件前确认时在工作流步骤加 `confirm`。工具自身的确认只约束启动。
- 固定工具直接运行，不发起模型请求。相同工作目录的助手启动会等待已有会话结束。独立工具并行时请使用各自的输出路径。硬件状态、磁盘空间和设备使用权需由实际工具负责。

## 使用已有助手

| 使用方式 | 接续行为 |
| --- | --- |
| 后台任务 | Claude Code、Codex、Antigravity 的 agy、Pi、OMP、OpenCode 用各自的结构化 CLI 输出。只有返回可识别会话标识时，才有机会在相同设备、目录、助手下恢复原上下文 |
| 已有原生会话 | 在项目任务选项中填写该助手支持的会话 ID，仅该任务使用。助手须支持对应恢复参数，且已有本机登录权限 |
| 交互终端 | 在支持的 macOS 或 Linux 主机上用系统 script 分配 PTY。打开原会话可在不同屏幕连接同一进程。正常退出后由用户确认结果。主机或进程重启后无法复活原 PTY |
| 自定义程序 | 在运行程序的设备登记命令入口。桌面应用需有官方命令、自动化接口或用户提供的适配脚本。仅启动窗口无法证明工作已完成 |
| 轻量兜底 | 配置可选的 `fallbackModel`，该机有 Ollama 时可用 PiPiBot 调用已准备的模型生成文本。应选择已安装的模型并检查 Ollama 服务地址。它不具备通用桌面控制权 |

自定义适配器示例中的命令应改成自己的程序。只有支持交互的程序才提供 `interactiveArgs`，需要复用会话时程序需支持 `{session}`，未指定会话时该参数为空字符串。

```json
{
  "agents": {
    "studio-helper": {
      "name": "工作室助手",
      "command": "/usr/local/bin/studio-helper",
      "args": ["run", "--session", "{session}", "{prompt}"],
      "interactiveArgs": ["chat", "--session", "{session}", "{prompt}"]
    }
  }
}
```

结构化输出与 ACP 服务是不同的接口。旧协议的 `acp` 字段在此路径代表 CLI JSON 流。沿用会话时只传本轮要求和中间步骤的新增证据。换助手时补上任务目标、约束和最近不超过 6000 字符的证据。任务页的用量来自助手返回的字段，缓存和计费以各服务为准。终端界面不自动代用户批准，不通过伪装交互规避平台限制。

## 本地验收与上线检查

```bash
npm run verify
node --experimental-strip-types scripts/fleet-acceptance.ts --no-open
```

第二条命令启动隔离的本机 Relay 和两个节点。用其打印的本地地址登录测试账号，选择「跨机验证」，审批后验收。可在命令行用 `offline`、`online`、`restart` 和 `quit` 测试恢复或退出。默认用测试助手，不会调用付费模型。另开终端，将下方地址替换为脚本输出的本地服务地址，可运行含 Swift 跨端用例的测试。

```bash
PIPIBOT_SWIFT_FLEET_FIXTURE=http://127.0.0.1:端口 npm run test:apple
```

部署时同步 Relay 和独立 CLI 源文件。若部署目录存在 `packages/relay/cli/pipibot.ts`，服务优先使用该副本，需同步更新。反向代理应转发原始 HTTPS 协议、域名及 WebSocket。核对 `/cli/version.json`、`/cli/pipibot.ts`、`/cli/pipibot-lite.py`、`/cli/pipibot-edge.sh` 和 `/install.sh`。三种客户端自动更新使用网站清单和 SHA-256，默认约六小时检查一次，完整版自动重启会等待会话和调度操作空闲。摘要与文件来自同一网站，尚无独立发布签名。网站自动更新开关只管完整版，轻量端可设置 `PIPIBOT_AUTO_UPGRADE=0`。生产发布前还需在目标系统验证安装、权限、真实 Agent、断网恢复和回退。
