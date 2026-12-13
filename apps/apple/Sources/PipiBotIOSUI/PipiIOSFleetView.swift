import SwiftUI
import PipiBotKit

public struct PipiIOSFleetView: View {
    public init(account: PipiAccountClient, s: PipiStrings) {
        self.account = account
        self.s = s
    }

    let account: PipiAccountClient
    let s: PipiStrings
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @AppStorage("pipibot.ios.accountRelayOrigin") private var savedRelayOrigin = ""
    @State private var relayDraft = ""
    @State private var email = ""
    @State private var code = ""
    @State private var handoffs: [PipiFleetHandoff] = []
    @State private var feedback = ""
    @State private var loaded = false

    private var nodes: [PipiAccountDevice] { account.devices.filter { $0.handoffHarnesses != nil || $0.runtime != nil } }

    private var homes: [PipiAccountDevice] { nodes.filter { $0.runtime?.role == "home" } }
    private var singleHome: PipiAccountDevice? { homes.count == 1 && homes[0].isOnline ? homes[0] : nil }

    public var body: some View {
        NavigationStack {
            Group {
                if !loaded {
                    ProgressView()
                } else if let home = singleHome, let client = account.fleet {
                    PipiSharedWorkView(home: home, nodes: nodes, client: client, s: s)
                } else if account.isSignedIn {
                    roster
                } else {
                    signIn
                }
            }
            .navigationTitle(singleHome == nil ? s.t("我的设备", "My devices") : s.t("我的任务", "My tasks"))
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(s.t("关闭", "Close")) { dismiss() }
                }
                if singleHome != nil {
                    ToolbarItem(placement: .primaryAction) {
                        NavigationLink(s.t("设备", "Devices")) {
                            roster.navigationTitle(s.t("我的设备", "My devices"))
                        }
                    }
                } else if account.isSignedIn {
                    ToolbarItem(placement: .primaryAction) {
                        Button { Task { await refresh() } } label: { Image(systemName: "arrow.clockwise") }
                            .accessibilityLabel(s.t("刷新状态", "Refresh status"))
                    }
                }
            }
        }
        .task {
            #if os(iOS)
            if !savedRelayOrigin.isEmpty { account.relayOrigin = savedRelayOrigin }
            #endif
            relayDraft = account.relayOrigin
            await refresh()
            loaded = true
        }
    }

    private var roster: some View {
        List {
            if singleHome == nil, let client = account.fleet {
                ForEach(homes) { home in
                    Section {
                        NavigationLink {
                            PipiSharedWorkView(home: home, nodes: nodes, client: client, s: s)
                        } label: {
                            Label(s.t("跨设备任务", "Shared tasks") + " · " + home.name, systemImage: "desktopcomputer")
                        }
                        .disabled(!home.isOnline)
                    }
                }
            }
            Section(s.t("设备", "Devices")) {
                if nodes.isEmpty {
                    Text(s.t("还没有添加设备。", "This account has no managed CLI nodes."))
                    if let url = URL(string: account.relayOrigin + "/login") {
                        Link(s.t("打开设备管理", "Open device management"), destination: url)
                    }
                }
                ForEach(nodes) { node in
                    if node.hostPubKey == "edge-https" {
                        LabeledContent(node.name, value: nodeSummary(node))
                    } else {
                        NavigationLink {
                            if let client = account.fleet {
                                PipiIOSFleetNodeView(node: node, nodes: nodes, client: client, s: s)
                            }
                        } label: {
                            VStack(alignment: .leading, spacing: 4) {
                                Text(node.name).font(.headline)
                                Text(nodeSummary(node)).font(.subheadline).foregroundStyle(.secondary)
                            }
                            .padding(.vertical, 4)
                        }
                    }
                }
            }
            Section(s.t("接力记录", "Handoff history")) {
                if handoffs.isEmpty { Text(s.t("暂无接力记录。", "No handoffs yet.")).foregroundStyle(.secondary) }
                ForEach(handoffs) { handoff in
                    if let location = sessionLocation(handoff), let client = account.fleet {
                        NavigationLink {
                            PipiIOSFleetSessionView(node: location.0, sessionId: location.1, nodes: nodes, client: client, s: s)
                        } label: { handoffLabel(handoff) }
                    } else {
                        handoffLabel(handoff)
                    }
                }
            }
            if let policy = account.managedNodePolicy, let client = account.fleet {
                Section {
                    NavigationLink(s.t("模型与自动升级", "Models and auto-upgrade")) {
                        PipiIOSFleetPolicyView(policy: policy, client: client, s: s, onSave: refresh)
                    }
                }
            }
            Section {
                LabeledContent(s.t("账号", "Account"), value: account.currentUser?.email ?? account.currentUser?.displayName ?? "")
                Button(s.t("退出登录", "Sign out")) {
                    Task { await account.logout(); handoffs = []; feedback = "" }
                }
            }
            if !feedback.isEmpty { Text(feedback).foregroundStyle(.secondary) }
        }
        .refreshable { await refresh() }
    }

    private var signIn: some View {
        Form {
            Section(s.t("登录 PiPiBot 账号", "Sign in to PiPiBot")) {
                TextField(s.t("电子邮箱", "Email"), text: $email)
                #if os(iOS)
                    .keyboardType(.emailAddress)
                    .textInputAutocapitalization(.never)
                #endif
                    .autocorrectionDisabled()
                Button(s.t("发送验证码", "Send code")) {
                    Task {
                        guard setRelayOrigin() else { return }
                        feedback = (await account.sendEmailOtp(email: email)).message
                    }
                }
                .disabled(email.isEmpty || account.isBusy)
                TextField(s.t("六位验证码", "Six-digit code"), text: $code)
                #if os(iOS)
                    .keyboardType(.numberPad)
                #endif
                Button(s.t("登录", "Sign in")) {
                    Task {
                        guard setRelayOrigin() else { return }
                        let outcome = await account.verifyEmailOtp(email: email, code: code)
                        feedback = outcome.ok ? "" : outcome.message
                        if outcome.ok { await refresh() }
                    }
                }
                .disabled(email.isEmpty || code.count != 6 || account.isBusy)
                Button(s.t("在浏览器登录", "Sign in with browser")) {
                    Task {
                        guard setRelayOrigin() else { return }
                        await account.startBrowserOAuthLogin { Task { await refresh() } }
                        if let url = account.browserVerificationURL { openURL(url) }
                    }
                }
                .disabled(account.isBusy)
                if let userCode = account.pendingBrowserUserCode {
                    LabeledContent(s.t("授权码", "Authorization code"), value: userCode)
                }
            }
            DisclosureGroup(s.t("中继地址", "Relay address")) {
                TextField("https://", text: $relayDraft)
                #if os(iOS)
                    .keyboardType(.URL)
                    .textInputAutocapitalization(.never)
                #endif
                    .autocorrectionDisabled()
            }
            if !feedback.isEmpty || account.statusMessage != nil {
                Text(feedback.isEmpty ? account.statusMessage ?? "" : feedback)
                    .foregroundStyle(.secondary)
            }
        }
    }

    private func setRelayOrigin() -> Bool {
        let origin = relayDraft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let url = URLComponents(string: origin), let host = url.host,
              url.user == nil, url.password == nil, url.query == nil, url.fragment == nil,
              url.path.isEmpty || url.path == "/",
              url.scheme == "https" || (url.scheme == "http" && ["localhost", "127.0.0.1"].contains(host)) else {
            feedback = s.t("请输入 HTTPS 中继地址。", "Enter an HTTPS relay address.")
            return false
        }
        savedRelayOrigin = origin.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        account.relayOrigin = savedRelayOrigin
        return true
    }

    private func refresh() async {
        await account.refreshProfile()
        guard account.isSignedIn, let client = account.fleet else { return }
        do { handoffs = try await client.handoffs(); feedback = "" }
        catch { feedback = s.fleetError(error.localizedDescription) }
    }

    private func nodeSummary(_ node: PipiAccountDevice) -> String {
        let online = node.isOnline ? s.t("在线", "Online") : s.t("离线", "Offline")
        if let info = node.runtime {
            return [online, info.role == "home" ? s.t("主控", "Home") : nil, info.version]
                .compactMap { $0 }.joined(separator: " · ")
        }
        guard let managed = account.managedNodes[node.hostId], let revision = account.managedNodePolicy?.revision else {
            return online
        }
        let sync = managed.appliedRevision == revision ? s.t("策略已同步", "Policy synced") : s.t("等待同步", "Sync pending")
        return "\(online) · \(sync)"
    }

    private func sessionLocation(_ handoff: PipiFleetHandoff) -> (PipiAccountDevice, String)? {
        let hostId = handoff.sessionId == nil ? handoff.sourceHostId : handoff.targetHostId
        guard let node = nodes.first(where: { $0.hostId == hostId }), node.isOnline else { return nil }
        return (node, handoff.sessionId ?? handoff.sourceSessionId)
    }

    private func handoffLabel(_ handoff: PipiFleetHandoff) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(s.fleetStatus(handoff.status)).font(.headline)
            let node = nodes.first(where: { $0.hostId == handoff.targetHostId })?.name ?? handoff.targetHostId
            Text("\(node) · \(handoff.agent) · \(handoff.taskId.prefix(8))")
                .font(.subheadline).foregroundStyle(.secondary)
            if let error = handoff.error { Text(s.fleetError(error)).font(.footnote).foregroundStyle(.secondary) }
        }
        .padding(.vertical, 4)
    }
}

private struct PipiIOSFleetNodeView: View {
    let node: PipiAccountDevice
    let nodes: [PipiAccountDevice]
    let client: PipiFleetClient
    let s: PipiStrings
    @State private var sessions: [PipiFleetSession] = []
    @State private var feedback = ""
    @State private var loaded = false
    @State private var showRun = false
    @State private var opened: String?

    var body: some View {
        List {
            if node.isOnline {
                if !loaded { ProgressView() }
                if loaded && sessions.isEmpty { Text(s.t("此节点暂无会话。", "This node has no sessions.")) }
                ForEach(sessions) { session in
                    NavigationLink {
                        PipiIOSFleetSessionView(node: node, sessionId: session.id, nodes: nodes, client: client, s: s)
                    } label: {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(session.displayTitle).font(.headline)
                            Text("\(session.agent) · \(s.fleetStatus(session.displayStatus))")
                                .font(.subheadline).foregroundStyle(.secondary)
                        }
                    }
                }
            } else {
                Text(s.t("节点当前离线。", "This node is offline."))
            }
            if !feedback.isEmpty { Text(feedback).foregroundStyle(.secondary) }
        }
        .navigationTitle(node.name)
        .navigationDestination(item: $opened) { id in
            PipiIOSFleetSessionView(node: node, sessionId: id, nodes: nodes, client: client, s: s)
        }
        .toolbar {
            if node.isOnline && node.handoffHarnesses?.isEmpty == false {
                ToolbarItem(placement: .primaryAction) {
                    Button(s.t("派发任务", "Dispatch")) { showRun = true }
                }
            }
        }
        .sheet(isPresented: $showRun) {
            PipiIOSFleetActionView(source: node, session: nil, nodes: nodes, client: client, s: s) { id in
                opened = id
            }
        }
        .task { await refresh() }
        .refreshable { await refresh() }
    }

    private func refresh() async {
        guard node.isOnline else { return }
        do { sessions = try await client.sessions(on: node).reversed(); feedback = "" }
        catch { feedback = s.fleetError(error.localizedDescription) }
        loaded = true
    }
}

private struct PipiIOSFleetSessionView: View {
    let node: PipiAccountDevice
    let sessionId: String
    let nodes: [PipiAccountDevice]
    let client: PipiFleetClient
    let s: PipiStrings
    @State private var session: PipiFleetSession?
    @State private var feedback = ""
    @State private var showHandoff = false

    var body: some View {
        List {
            if let session {
                Section {
                    if let taskTitle = session.taskTitle, !taskTitle.isEmpty {
                        Text(taskTitle).font(.headline)
                    }
                    LabeledContent(s.t("状态", "Status"), value: s.fleetStatus(session.displayStatus))
                    LabeledContent(s.t("执行器", "Harness"), value: session.agent)
                    LabeledContent(s.t("工作目录", "Workspace"), value: session.cwd)
                    if session.nextHandoffId != nil {
                        Label(s.t("已安排接力", "Handoff scheduled"), systemImage: "arrow.triangle.branch")
                    }
                }
                if session.canHandoff == true, session.handoffDurable == true,
                   nodes.contains(where: { $0.hostId != node.hostId && $0.handoffHarnesses?.isEmpty == false }) {
                    Button(session.status == "running" ? s.t("安排本轮结束后接力", "Hand off after this turn") : s.t("跨节点接力", "Hand off to node")) {
                        showHandoff = true
                    }
                }
                Section(s.t("最近输出", "Recent output")) {
                    Text(session.outputLines.joined(separator: "\n"))
                        .font(.system(.footnote, design: .monospaced))
                        .textSelection(.enabled)
                }
            } else if feedback.isEmpty {
                ProgressView()
            }
            if !feedback.isEmpty { Text(feedback).foregroundStyle(.secondary) }
        }
        .navigationTitle(s.t("执行会话", "Agent session"))
        .task {
            await refresh()
            while !Task.isCancelled && session?.status == "running" {
                do { try await Task.sleep(for: .seconds(4)) } catch { break }
                await refresh()
            }
        }
        .refreshable { await refresh() }
        .sheet(isPresented: $showHandoff) {
            if let session {
                PipiIOSFleetActionView(source: node, session: session, nodes: nodes, client: client, s: s) { _ in
                    Task { await refresh() }
                }
            }
        }
    }

    private func refresh() async {
        do { session = try await client.session(on: node, id: sessionId); feedback = "" }
        catch { feedback = s.fleetError(error.localizedDescription) }
    }
}

private struct PipiIOSFleetActionView: View {
    let source: PipiAccountDevice
    let session: PipiFleetSession?
    let nodes: [PipiAccountDevice]
    let client: PipiFleetClient
    let s: PipiStrings
    let onSuccess: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var targetId = ""
    @State private var harnessId = ""
    @State private var cwd = ""
    @State private var text = ""
    @State private var syncGit = false
    @State private var showGitHelp = false
    @State private var saving = false
    @State private var feedback = ""

    private var targets: [PipiAccountDevice] {
        session == nil ? [source] : nodes.filter { $0.hostId != source.hostId && $0.handoffHarnesses?.isEmpty == false }
    }
    private var target: PipiAccountDevice? { targets.first { $0.hostId == targetId } }
    private var harness: PipiFleetHarness? { target?.handoffHarnesses?.first { $0.id == harnessId } }
    private var valid: Bool { harness != nil && !cwd.trimmed.isEmpty && (session != nil || !text.trimmed.isEmpty) }

    var body: some View {
        NavigationStack {
            Form {
                Picker(s.t("目标节点", "Target node"), selection: $targetId) {
                    Text(s.t("选择节点", "Choose node")).tag("")
                    ForEach(targets) { target in
                        Text(target.name + (target.isOnline ? "" : s.t(" · 离线", " · Offline"))).tag(target.hostId)
                    }
                }
                Picker(s.t("执行 Harness", "Harness"), selection: $harnessId) {
                    if harnessId.isEmpty { Text(s.t("选择执行器", "Choose harness")).tag("") }
                    ForEach(target?.handoffHarnesses ?? []) { item in Text(item.name).tag(item.id) }
                }
                TextField(s.t("目标工作目录", "Target workspace"), text: $cwd).autocorrectionDisabled()
                TextField(session == nil ? s.t("任务目标", "Task goal") : s.t("接力指令（可选）", "Handoff instructions (optional)"), text: $text, axis: .vertical)
                    .lineLimit(3...6)
                if session != nil {
                    Toggle(s.t("带上 Git 已跟踪改动", "Include tracked Git changes"), isOn: $syncGit)
                    Button { showGitHelp = true } label: { Image(systemName: "info.circle") }
                        .accessibilityLabel(s.t("Git 接力条件", "Git handoff requirements"))
                        .popover(isPresented: $showGitHelp) {
                            Text(s.t("目标须处于同一提交，工作区干净。", "The target requires the same commit and a clean workspace.")).padding()
                        }
                }
                if saving { ProgressView() }
                if !feedback.isEmpty { Text(feedback).foregroundStyle(.secondary) }
            }
            .navigationTitle(session == nil ? s.t("派发任务", "Dispatch task") : s.t("跨节点接力", "Cross-node handoff"))
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(s.t("取消", "Cancel")) { dismiss() }.disabled(saving)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(session == nil ? s.t("派发", "Dispatch") : s.t("安排接力", "Schedule")) {
                        Task { await submit() }
                    }
                    .disabled(!valid || saving)
                }
            }
            .interactiveDismissDisabled(saving)
            .onAppear { if targetId.isEmpty { targetId = targets.first?.hostId ?? ""; updateTarget() } }
            .onChange(of: targetId) { _, _ in updateTarget() }
        }
    }

    private func updateTarget() {
        cwd = target?.workspacePath ?? ""
        harnessId = target?.handoffHarnesses?.first?.id ?? ""
    }

    private func submit() async {
        guard let target, let harness else { return }
        saving = true
        defer { saving = false }
        do {
            let id: String
            if let session {
                id = try await client.handoff(
                    on: source, sessionId: session.id, to: target, harness: harness, mode: session.mode,
                    cwd: cwd.trimmed, note: text.trimmed, syncGit: syncGit
                ).id
            } else {
                id = try await client.run(on: target, agent: harness.id, cwd: cwd.trimmed, prompt: text.trimmed).id
            }
            dismiss()
            onSuccess(id)
        } catch { feedback = s.fleetError(error.localizedDescription) }
    }
}

private struct PipiIOSFleetPolicyView: View {
    @State var policy: PipiFleetPolicy
    let client: PipiFleetClient
    let s: PipiStrings
    let onSave: () async -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var saving = false
    @State private var feedback = ""

    var body: some View {
        Form {
            Section(s.t("默认模型", "Default models")) {
                policyField("Codex", "codex")
                policyField("Antigravity", "agy")
                policyField("Claude Code", "claude-code")
                policyField("Pi", "pi")
                policyField("OpenCode", "opencode")
                policyField("Oh My Pi", "omp")
            }
            Toggle(s.t("自动升级 CLI", "Automatically upgrade CLI"), isOn: $policy.autoUpgrade)
            if saving { ProgressView() }
            if !feedback.isEmpty { Text(feedback).foregroundStyle(.secondary) }
        }
        .navigationTitle(s.t("CLI 节点策略", "CLI node policy"))
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button(s.t("保存并下发", "Save and apply")) { Task { await submit() } }.disabled(saving)
            }
        }
    }

    private func policyField(_ name: String, _ key: String) -> some View {
        TextField(name, text: Binding(get: { policy.models[key] ?? "" }, set: { policy.models[key] = $0 }))
            .autocorrectionDisabled()
            #if os(iOS)
            .textInputAutocapitalization(.never)
            #endif
    }

    private func submit() async {
        saving = true
        defer { saving = false }
        policy.models = policy.models.mapValues(\.trimmed).filter { !$0.value.isEmpty }
        do { _ = try await client.savePolicy(policy); await onSave(); dismiss() }
        catch { feedback = s.fleetError(error.localizedDescription) }
    }
}

private extension String {
    var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
}
