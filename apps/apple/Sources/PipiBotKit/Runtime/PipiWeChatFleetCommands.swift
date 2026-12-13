import Foundation

public enum PipiWeChatFleetCommand: Sendable, Equatable {
    case help
    case nodes
    case sessions(node: String)
    case status(node: String, session: String)
    case run(node: String, harness: String, prompt: String)
    case handoff(source: String, session: String, target: String, harness: String, note: String, syncGit: Bool)
    case handoffs
    case tasks
    case work(project: String, goal: String)
    case follow(id: String, prompt: String)
    case task(id: String)
    case invalid

    public static func parse(_ text: String) -> Self? {
        let value = text.trimmingCharacters(in: .whitespacesAndNewlines)
        let command = value.prefix(while: { !$0.isWhitespace }).lowercased()
        let tail = value.dropFirst(command.count).trimmingCharacters(in: .whitespacesAndNewlines)
        let fields = tail.split(separator: "|", maxSplits: 4, omittingEmptySubsequences: false)
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
        switch command {
        case "/fleet": return .help
        case "/tasks": return tail.isEmpty ? .tasks : .invalid
        case "/task": return tail.isEmpty ? .invalid : .task(id: tail)
        case "/work", "/continue":
            let parts = tail.split(separator: "|", maxSplits: 1, omittingEmptySubsequences: false)
                .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            guard parts.count == 2, !parts[1].isEmpty else { return .invalid }
            if command == "/work" { return .work(project: parts[0], goal: parts[1]) }
            return parts[0].isEmpty ? .invalid : .follow(id: parts[0], prompt: parts[1])
        case "/nodes", "设备列表", "节点状态": return tail.isEmpty ? .nodes : .invalid
        case "/handoffs", "接力记录": return tail.isEmpty ? .handoffs : .invalid
        case "/jobs": return tail.isEmpty ? .invalid : .sessions(node: tail)
        case "/status":
            guard fields.count == 2, fields.allSatisfy({ !$0.isEmpty }) else { return .invalid }
            return .status(node: fields[0], session: fields[1])
        case "/run":
            let runFields = tail.split(separator: "|", maxSplits: 2, omittingEmptySubsequences: false)
                .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            guard runFields.count == 3, runFields.allSatisfy({ !$0.isEmpty }) else { return .invalid }
            return .run(node: runFields[0], harness: runFields[1], prompt: runFields[2])
        case "/handoff", "/handoff-git":
            guard fields.count >= 4, fields.prefix(4).allSatisfy({ !$0.isEmpty }) else { return .invalid }
            return .handoff(source: fields[0], session: fields[1], target: fields[2], harness: fields[3],
                            note: fields.count == 5 ? fields[4] : "", syncGit: command == "/handoff-git")
        default: return nil
        }
    }

    private static let helpText = """
    PiPiBot 节点调度
    /tasks 查看跨设备任务和项目
    /work 项目名（可空） | 目标
    /task 任务 ID
    /continue 任务 ID | 补充要求
    /nodes 查看节点和可用 Harness
    /run 节点 | Harness | 任务目标
    /jobs 节点 查看最近会话
    /status 节点 | 会话 ID
    /handoff 源节点 | 会话 ID | 目标节点 | Harness | 接力指令
    /handoff-git 同上，并携带 Git 已跟踪改动
    /handoffs 查看接力记录
    """

    @MainActor
    func execute(using account: PipiAccountClient) async -> String {
        if self == .help { return Self.helpText }
        if self == .invalid { return "指令格式有误。\n\n" + Self.helpText }
        await account.refreshProfile()
        guard account.isSignedIn, let fleet = account.fleet else { return "请先在 PiPiBot 的远程互联设置登录统一账号。" }
        let nodes = account.devices.filter { $0.handoffHarnesses != nil || $0.runtime != nil }
        let s = PipiStrings(resolved: .zhHans)
        do {
            switch self {
            case .help, .invalid:
                return Self.helpText
            case .tasks, .work, .task, .follow:
                let homes = nodes.filter { $0.runtime?.role == "home" }
                guard homes.count == 1, let home = homes.first else { return "请在节点调度中检查主控配置。" }
                guard home.isOnline else { return "主控当前离线。" }
                let task: PipiWorkTask
                switch self {
                case .tasks:
                    let overview = try await fleet.overview(on: home)
                    let projects = overview.projects.map(\.name).joined(separator: "、")
                    let recent = overview.tasks.prefix(6).map { "\($0.id) · \(s.fleetStatus($0.status))\n\($0.goal)" }
                    return (["项目 · " + (projects.isEmpty ? "暂无" : projects)] + recent).joined(separator: "\n\n")
                case .work(let name, let goal):
                    var fields = ["goal": goal]
                    if !name.isEmpty {
                        let matches = try await fleet.overview(on: home).projects.filter { $0.id == name || $0.name == name }
                        guard matches.count == 1 else { return "请用 /tasks 查看项目，选择唯一的项目名或 ID。" }
                        fields["projectId"] = matches[0].id
                    }
                    task = try await fleet.work(on: home, action: "create", fields: fields)
                case .follow(let id, let prompt):
                    task = try await fleet.work(on: home, action: "continue", fields: ["id": id, "prompt": prompt])
                case .task(let id):
                    task = try await fleet.work(on: home, action: "task", fields: ["id": id])
                default: return Self.helpText
                }
                let details = task.steps.suffix(4).map { step in
                    [step.hostName, step.agent ?? step.tool, s.fleetStatus(step.status), step.error.map(s.fleetError),
                     step.result.map { String($0.suffix(300)) }].compactMap { $0 }.joined(separator: " · ")
                }
                return (["\(task.id) · \(s.fleetStatus(task.status))", task.goal] + details).joined(separator: "\n")
            case .nodes:
                if nodes.isEmpty { return "当前账号没有已纳管的 CLI 节点。" }
                return nodes.map { node in
                    let names = node.handoffHarnesses?.map(\.id).joined(separator: "、") ?? ""
                    return "\(node.name) · \(node.isOnline ? "在线" : "离线")\n\(node.hostId)\(names.isEmpty ? "" : " · \(names)")"
                }.joined(separator: "\n\n")
            case .sessions(let query):
                let node = try nodeMatching(query, nodes: nodes, online: true)
                let sessions = try await fleet.sessions(on: node)
                if sessions.isEmpty { return "\(node.name) 暂无会话。" }
                return sessions.suffix(6).reversed().map {
                    "\($0.id) · \(s.fleetStatus($0.displayStatus))\n\($0.displayTitle)"
                }.joined(separator: "\n\n")
            case .status(let query, let id):
                let node = try nodeMatching(query, nodes: nodes, online: true)
                let session = try await fleet.session(on: node, id: id)
                let result = session.outputLines.suffix(5).joined(separator: "\n").suffix(900)
                let link = fleet.webSessionURL(node: node, sessionId: session.id)?.absoluteString
                return ["\(s.fleetStatus(session.displayStatus)) · \(node.name) · \(session.agent)", String(result), link ?? ""]
                    .filter { !$0.isEmpty }.joined(separator: "\n\n")
            case .run(let query, let agent, let prompt):
                let node = try nodeMatching(query, nodes: nodes, online: true)
                let harness = try harnessMatching(agent, on: node)
                let session = try await fleet.run(on: node, agent: harness.id, cwd: node.workspacePath ?? "", prompt: prompt)
                let link = fleet.webSessionURL(node: node, sessionId: session.id)?.absoluteString
                return ["\(s.fleetStatus(session.displayStatus)) · \(node.name) · \(harness.name)", "会话 \(session.id)", link ?? ""]
                    .filter { !$0.isEmpty }.joined(separator: "\n")
            case .handoff(let source, let id, let target, let agent, let note, let syncGit):
                let from = try nodeMatching(source, nodes: nodes, online: true)
                let to = try nodeMatching(target, nodes: nodes, online: false)
                guard from.hostId != to.hostId else { return "请选择另一台节点来接力。" }
                guard let cwd = to.workspacePath, !cwd.isEmpty else { return "目标节点没有登记工作目录。请在工作台指定目录后接力。" }
                let harness = try harnessMatching(agent, on: to)
                let session = try await fleet.session(on: from, id: id)
                let receipt = try await fleet.handoff(
                    on: from, sessionId: id, to: to, harness: harness, mode: session.mode,
                    cwd: cwd, note: note, syncGit: syncGit
                )
                let status = receipt.waitingForCheckpoint ? "已安排本轮结束后接力" : "已安排接力"
                return "\(status) · \(to.name) · \(harness.name)\n接力 \(receipt.id.prefix(8))"
            case .handoffs:
                let records = try await fleet.handoffs()
                if records.isEmpty { return "暂无接力记录。" }
                return records.prefix(6).map { handoff in
                    let target = nodes.first { $0.hostId == handoff.targetHostId }
                    let link = target.flatMap { node in handoff.sessionId.flatMap { fleet.webSessionURL(node: node, sessionId: $0) } }
                    let details = handoff.error.map(s.fleetError) ?? link?.absoluteString ?? ""
                    return ["\(s.fleetStatus(handoff.status)) · \(target?.name ?? handoff.targetHostId) · \(handoff.taskId.prefix(8))", details]
                        .filter { !$0.isEmpty }.joined(separator: "\n")
                }.joined(separator: "\n\n")
            }
        } catch let error as CommandError {
            return error.message
        } catch {
            return s.fleetError(error.localizedDescription)
        }
    }

    private struct CommandError: Error { let message: String }

    private func nodeMatching(_ query: String, nodes: [PipiAccountDevice], online: Bool) throws -> PipiAccountDevice {
        let matches = nodes.filter { $0.hostId == query || $0.name.caseInsensitiveCompare(query) == .orderedSame }
        guard matches.count == 1, let node = matches.first else {
            throw CommandError(message: "找不到唯一匹配的节点。请用 /nodes 查看设备，并使用节点 ID。")
        }
        if online && !node.isOnline { throw CommandError(message: "\(node.name) 当前离线。") }
        return node
    }

    private func harnessMatching(_ query: String, on node: PipiAccountDevice) throws -> PipiFleetHarness {
        guard let harness = node.handoffHarnesses?.first(where: {
            $0.id.caseInsensitiveCompare(query) == .orderedSame || $0.name.caseInsensitiveCompare(query) == .orderedSame
        }) else { throw CommandError(message: "\(node.name) 没有该 Harness。请用 /nodes 查看可用执行器。") }
        return harness
    }

}
