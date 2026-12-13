import Foundation

public struct PipiFleetHarness: Codable, Equatable, Sendable, Identifiable {
    public let id: String
    public let name: String
    public let supportedModes: [String]
}

public struct PipiFleetSession: Decodable, Sendable, Identifiable {
    public let id: String
    public let agent: String
    public let cwd: String
    public let mode: String
    public let status: String
    public let exitCode: Int?
    public let taskId: String?
    public let taskTitle: String?
    public let handoffDurable: Bool?
    public let canHandoff: Bool?
    public let interrupted: Bool?
    public let outputLines: [String]
    public let nextHandoffId: String?

    public var displayTitle: String {
        if let taskTitle, !taskTitle.isEmpty { return taskTitle }
        return agent
    }

    public var displayStatus: String {
        if status == "running" { return status }
        if interrupted == true { return "interrupted" }
        return exitCode == 0 ? "completed" : "failed"
    }
}

public struct PipiFleetHandoff: Decodable, Sendable, Identifiable {
    public let id: String
    public let taskId: String
    public let agent: String
    public let status: String
    public let sourceHostId: String
    public let sourceSessionId: String
    public let targetHostId: String
    public let sessionId: String?
    public let error: String?
}

public struct PipiFleetPolicy: Codable, Equatable, Sendable {
    public var revision: Int?
    public var models: [String: String]
    public var autoUpgrade: Bool
}

public struct PipiFleetNodeStatus: Decodable, Sendable {
    public let version: String
    public let appliedRevision: Int?
    public let autoUpgradeEnabled: Bool?
}

public struct PipiFleetHandoffReceipt: Decodable, Sendable {
    public let id: String
    public let waitingForCheckpoint: Bool
}

public struct PipiFleetError: LocalizedError, Sendable {
    public let message: String
    public var errorDescription: String? { message }
}

public struct PipiFleetClient: Sendable {
    private struct Problem: Decodable { let error: String? }
    let relayOrigin: String
    let token: String
    let http: URLSession

    public func overview(on home: PipiAccountDevice) async throws -> PipiWorkOverview {
        try await rpc(home, path: "/api/work/overview", method: "POST", body: [:])
    }

    public func work(on home: PipiAccountDevice, action: String, fields: [String: String]) async throws -> PipiWorkTask {
        try await rpc(home, path: "/api/work/" + action, method: "POST", body: fields)
    }

    public func registerProject(on home: PipiAccountDevice, fields: [String: String]) async throws -> PipiWorkProject {
        try await rpc(home, path: "/api/work/project", method: "POST", body: fields)
    }

    public func handoffs() async throws -> [PipiFleetHandoff] {
        struct Response: Decodable { let handoffs: [PipiFleetHandoff] }
        let result: Response = try await accountRequest("/api/devices/handoffs")
        return result.handoffs
    }

    public func savePolicy(_ policy: PipiFleetPolicy) async throws -> PipiFleetPolicy {
        struct Response: Decodable { let policy: PipiFleetPolicy }
        let result: Response = try await accountRequest("/api/devices/policy", method: "PUT", body: JSONEncoder().encode(policy))
        return result.policy
    }

    public func sessions(on node: PipiAccountDevice) async throws -> [PipiFleetSession] {
        struct Response: Decodable { let sessions: [PipiFleetSession] }
        let result: Response = try await rpc(node, path: "/api/agents")
        return result.sessions
    }

    public func session(on node: PipiAccountDevice, id: String) async throws -> PipiFleetSession {
        struct Response: Decodable { let session: PipiFleetSession }
        let result: Response = try await rpc(node, path: "/api/agents/\(try sessionPathID(id))")
        return result.session
    }

    public func run(on node: PipiAccountDevice, agent: String, cwd: String, prompt: String) async throws -> PipiFleetSession {
        struct Response: Decodable { let session: PipiFleetSession }
        let result: Response = try await rpc(node, path: "/api/agents/run", method: "POST", body: [
            "agent": agent, "mode": "cli", "cwd": cwd, "prompt": prompt, "waitMs": 250,
        ])
        if result.session.exitCode == 127 { throw PipiFleetError(message: "harness_unavailable") }
        return result.session
    }

    public func handoff(
        on source: PipiAccountDevice, sessionId: String, to target: PipiAccountDevice,
        harness: PipiFleetHarness, mode: String, cwd: String, note: String, syncGit: Bool
    ) async throws -> PipiFleetHandoffReceipt {
        try await rpc(source, path: "/api/agents/\(try sessionPathID(sessionId))/handoff", method: "POST", body: [
            "targetHostId": target.hostId, "agent": harness.id,
            "mode": harness.supportedModes.contains(mode) && mode != "tui" ? mode : "cli",
            "cwd": cwd, "note": note, "syncGit": syncGit,
        ])
    }

    public func webSessionURL(node: PipiAccountDevice, sessionId: String) -> URL? {
        guard var url = URLComponents(string: relayOrigin + "/app") else { return nil }
        url.queryItems = [URLQueryItem(name: "node", value: node.hostId), URLQueryItem(name: "session", value: sessionId)]
        return url.url
    }

    private func sessionPathID(_ id: String) throws -> String {
        guard !id.isEmpty, id.count <= 64, id.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "_" || $0 == "-") }) else {
            throw PipiFleetError(message: "invalid_session_id")
        }
        return id
    }

    private func accountRequest<T: Decodable>(_ path: String, method: String = "GET", body: Data? = nil) async throws -> T {
        guard let url = URL(string: relayOrigin + path) else { throw PipiFleetError(message: "invalid_relay_url") }
        var request = URLRequest(url: url)
        request.timeoutInterval = 10
        request.httpMethod = method
        request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = body
        }
        let (data, response) = try await http.data(for: request)
        guard let status = (response as? HTTPURLResponse)?.statusCode, (200...299).contains(status) else {
            let code = (try? JSONDecoder().decode(Problem.self, from: data))?.error
            throw PipiFleetError(message: code ?? "fleet_service_unavailable")
        }
        return try JSONDecoder().decode(T.self, from: data)
    }

    private func rpc<T: Decodable>(
        _ node: PipiAccountDevice, path: String, method: String = "GET", body: [String: Any]? = nil
    ) async throws -> T {
        let payload = try body.map { try JSONSerialization.data(withJSONObject: $0) }
        let response = await PipiRemoteNodeClient.sendEncryptedRPC(
            relayOrigin: relayOrigin, targetHostId: node.hostId, targetHostPubKey: node.hostPubKey,
            accountAccessToken: token, method: method, path: path, bodyJSONData: payload, direct: node.direct ?? [], timeoutSeconds: 10
        )
        guard response.ok else { throw PipiFleetError(message: response.errorMessage ?? "fleet_service_unavailable") }
        return try JSONDecoder().decode(T.self, from: response.bodyData)
    }
}

public extension PipiStrings {
    func fleetStatus(_ status: String) -> String {
        switch status {
        case "interactive": t("终端交互中", "Interactive terminal")
        case "terminal_review": t("待确认终端结果", "Review terminal result")
        case "approval": t("待批准", "Approval needed")
        case "waiting": t("等待设备", "Waiting for device")
        case "done": t("步骤完成", "Step finished")
        case "review": t("待验收", "Review result")
        case "accepted": t("已验收", "Accepted")
        case "edge_running": t("设备执行中", "Running on device")
        case "cancelled": t("已取消", "Cancelled")
        case "stop_unconfirmed": t("停止未确认", "Stop unconfirmed")
        case "transferring": t("传输中", "Transferring")
        case "queued": t("已排队", "Queued")
        case "running": t("运行中", "Running")
        case "completed": t("已完成", "Completed")
        case "failed": t("失败", "Failed")
        case "interrupted": t("已中断", "Interrupted")
        default: t("已结束", "Ended")
        }
    }

    func fleetError(_ code: String) -> String {
        switch code {
        case "workspace_busy": t("正在等待工作区空闲", "Waiting for workspace")
        case "request_unconfirmed": t("未收到回执，请先刷新任务列表", "No receipt. Refresh tasks before retrying.")
        case "invalid_session": t("请核对项目和会话 ID", "Check the project and session ID")
        case "interactive_unavailable": t("此设备不支持交互终端", "Interactive terminal unavailable")
        case "device_offline", "source_offline", "peer_unreachable": t("设备暂时不可达", "Device unreachable")
        case "no_matching_device": t("没有符合要求的设备", "No compatible device")
        case "checksum_mismatch": t("文件校验失败", "File checksum mismatch")
        case "tool_unavailable": t("设备未提供所需工具", "Tool unavailable")
        case "output_missing", "artifact_missing": t("未找到输出文件", "Missing output file")
        case "workspace_not_found": t("目标工作目录不存在", "Target workspace does not exist")
        case "harness_unavailable": t("目标节点没有可用的 Harness", "The requested harness is unavailable")
        case "handoff_already_planned": t("此会话已有接力安排", "This session already has a handoff")
        case "handoff_authentication_failed", "unauthenticated", "unauthorized_same_account_required":
            t("请使用同一个 PiPiBot 账号重新连接", "Reconnect using the same PiPiBot account")
        case "invalid_managed_node_policy": t("请输入有效的模型 ID", "Enter a valid model ID")
        case "source_has_untracked_files": t("源工作区有未跟踪文件", "The source workspace contains untracked files")
        case "source_git_checkpoint_unavailable": t("Git 检查点不可用或超过大小上限", "The Git checkpoint is unavailable or exceeds the size limit")
        case "target_git_head_mismatch": t("目标目录的 Git 提交与源节点不同", "The target Git commit differs from the source")
        case "target_workspace_dirty": t("目标目录有未提交改动", "The target workspace has uncommitted changes")
        case "target_git_checkpoint_failed": t("Git 检查点恢复失败", "The Git checkpoint could not be restored")
        case "agent_exit": t("请打开会话查看执行失败原因", "Open the session to inspect the failure")
        default: t("操作未确认，请刷新状态后重试", "Action unconfirmed. Refresh the status and try again")
        }
    }
}

public struct PipiWorkProject: Decodable, Sendable, Identifiable {
    public let id, name, hostId, cwd, agent: String
}

public struct PipiWorkOverview: Decodable, Sendable {
    public struct Summary: Decodable, Sendable, Identifiable {
        public let id, goal, status: String
        public let project: String?
    }
    public let projects: [PipiWorkProject]
    public let tasks: [Summary]
    public let workflows: [String]
}

public struct PipiWorkTask: Decodable, Sendable, Identifiable {
    public struct Artifact: Decodable, Sendable {
        public let name, sha256: String
        public let bytes: Int64
    }

    public struct Usage: Decodable, Sendable {
        public let input, output: Int
        public let cached: Int?
    }

    public struct Step: Decodable, Sendable, Identifiable {
        public let label, cwd: String?
        public let usage: Usage?
        public let id, status: String
        public let tool, agent, node, hostName, prompt, sessionId, transport, result, error: String?
        public let artifact: Artifact?
        public let transferred: Int64?
    }
    public let id, goal, status: String
    public let steps: [Step]
    public let project: PipiWorkProject?
}
