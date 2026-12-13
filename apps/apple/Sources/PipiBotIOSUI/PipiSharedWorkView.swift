import SwiftUI
import PipiBotKit

struct PipiSharedWorkView: View {
    let home: PipiAccountDevice
    let nodes: [PipiAccountDevice]
    let client: PipiFleetClient
    let s: PipiStrings
    @State private var overview: PipiWorkOverview?
    @State private var goal = ""
    @State private var route = ""
    @State private var project = ""
    @State private var host = ""
    @State private var selection: String?
    @State private var feedback = ""
    @State private var saving = false
    @State private var registering = false
    @State private var name = ""
    @State private var cwd = ""
    @State private var projectHost = ""
    @State private var agent = ""
    @State private var session = ""

    private var optionsLabel: String {
        let name = overview?.projects.first { $0.id == project }?.name
        let device = nodes.first { $0.hostId == host }?.name
        let method = route == "mode:tui" ? s.t("交互终端", "Interactive terminal") : route.split(separator: ":", maxSplits: 1).last.map(String.init)
        let selected = [name, device, method].compactMap { $0 }
        return selected.isEmpty ? s.t("任务选项", "Options") : selected.joined(separator: " · ")
    }

    private var harnesses: [PipiFleetHarness] {
        var ids = Set<String>()
        return projectNodes.flatMap { $0.handoffHarnesses ?? [] }.filter { ids.insert($0.id).inserted }
    }
    private var candidates: [PipiAccountDevice] {
        nodes.filter { node in
            if route.hasPrefix("tool:") { return node.runtime?.tools.contains(String(route.dropFirst(5))) == true }
            return node.handoffHarnesses?.contains { harness in
                route == "mode:tui" ? harness.supportedModes.contains("tui") : route.isEmpty || route == "agent:" + harness.id
            } == true
        }
    }
    private var tools: [String] { Set(nodes.flatMap { $0.runtime?.tools ?? [] }).sorted() }
    private var projectNodes: [PipiAccountDevice] { nodes.filter { $0.handoffHarnesses?.isEmpty == false } }

    var body: some View {
        List {
            Section {
                TextField(s.t("交给 PiPiBot 的任务", "What should PiPiBot do?"), text: $goal, axis: .vertical)
                    .lineLimit(2...6)
                DisclosureGroup(optionsLabel) {
                    Picker(s.t("项目", "Project"), selection: $project) {
                        Text(s.t("不指定", "No project")).tag("")
                        ForEach(overview?.projects ?? []) { Text($0.name).tag($0.id) }
                    }
                    Picker(s.t("执行方式", "Run with"), selection: $route) {
                        Text(s.t("自动选择", "Automatic")).tag("")
                        Text(s.t("交互终端", "Interactive PTY")).tag("mode:tui")
                        ForEach(harnesses) { Text($0.name).tag("agent:" + $0.id) }
                        ForEach(overview?.workflows ?? [], id: \.self) { Text($0).tag("workflow:" + $0) }
                        ForEach(tools, id: \.self) { Text($0).tag("tool:" + $0) }
                    }
                    if !route.hasPrefix("workflow:") && (project.isEmpty || route.hasPrefix("tool:")) {
                        Picker(s.t("设备", "Device"), selection: $host) {
                            Text(s.t("自动选择", "Automatic")).tag("")
                            ForEach(candidates) { Text($0.name).tag($0.hostId) }
                        }
                    }
                    if !project.isEmpty && (route.isEmpty || route == "mode:tui") {
                        TextField(s.t("沿用项目助手的会话 ID（可选）", "Resume project agent session ID (optional)"), text: $session)
                    }
                    DisclosureGroup(s.t("添加项目", "Register remote project"), isExpanded: $registering) {
                        TextField(s.t("项目名", "Project name"), text: $name)
                        Picker(s.t("项目所在设备", "Workspace device"), selection: $projectHost) {
                            Text(s.t("选择设备", "Select device")).tag("")
                            ForEach(projectNodes) { Text($0.name).tag($0.hostId) }
                        }
                        .onChange(of: projectHost) { _, id in
                            let node = nodes.first { $0.hostId == id }
                            cwd = node?.workspacePath ?? ""
                            agent = node?.handoffHarnesses?.first?.id ?? ""
                        }
                        TextField(s.t("项目文件夹", "Remote directory"), text: $cwd)
                        Picker(s.t("执行助手", "Agent"), selection: $agent) {
                            Text(s.t("选择助手", "Select agent")).tag("")
                            ForEach(nodes.first { $0.hostId == projectHost }?.handoffHarnesses ?? []) { Text($0.name).tag($0.id) }
                        }
                        Button(s.t("保存项目", "Save project")) { saveProject() }
                            .disabled(saving || name.isEmpty || agent.isEmpty || cwd.isEmpty)
                    }
                }
                Button(s.t("开始任务", "Start task")) { submit() }
                    .buttonStyle(.borderedProminent)
                    .disabled(saving || goal.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
            if !feedback.isEmpty { Text(feedback).foregroundStyle(PipiTokens.stateError) }
            Section(s.t("最近任务", "Recent tasks")) {
                ForEach(overview?.tasks ?? []) { item in
                    Button { selection = item.id } label: {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(item.goal).lineLimit(2).foregroundStyle(PipiTokens.textPrimary)
                            Text([item.project, s.fleetStatus(item.status)].compactMap { $0 }.joined(separator: " · "))
                                .font(PipiTokens.fontCaption).foregroundStyle(PipiTokens.textSecondary)
                        }
                    }
                }
            }
        }
        .navigationDestination(item: $selection) { id in
            PipiWorkDetailView(home: home, nodes: nodes, client: client, s: s, id: id)
        }
        .onChange(of: route) { _, _ in host = "" }
        .onChange(of: project) { _, _ in host = ""; session = "" }
        .task(id: selection) {
            while !Task.isCancelled && selection == nil {
                await reload()
                try? await Task.sleep(for: .seconds(8))
            }
        }
    }

    private func reload() async {
        do { overview = try await client.overview(on: home); feedback = "" }
        catch { if !Task.isCancelled { feedback = s.fleetError(error.localizedDescription) } }
    }

    private func submit() {
        saving = true
        Task {
            defer { saving = false }
            var fields = ["goal": goal, "projectId": project, "hostId": host]
            if !project.isEmpty && (route.isEmpty || route == "mode:tui") {
                fields["session"] = session.trimmingCharacters(in: .whitespacesAndNewlines)
            }
            if let split = route.firstIndex(of: ":") {
                fields[String(route[..<split])] = String(route[route.index(after: split)...])
            }
            do {
                let task = try await client.work(on: home, action: "create", fields: fields)
                goal = ""
                session = ""
                route = ""
                host = ""
                selection = task.id
            } catch { feedback = s.fleetError(error.localizedDescription) }
        }
    }

    private func saveProject() {
        saving = true
        Task {
            defer { saving = false }
            do {
                let saved = try await client.registerProject(on: home, fields: [
                    "name": name, "hostId": projectHost, "cwd": cwd, "agent": agent
                ])
                await reload()
                project = saved.id
                registering = false
                name = ""
                session = ""
            } catch { feedback = s.fleetError(error.localizedDescription) }
        }
    }
}

private struct PipiWorkDetailView: View {
    let home: PipiAccountDevice
    let nodes: [PipiAccountDevice]
    let client: PipiFleetClient
    let s: PipiStrings
    let id: String
    @State private var work: PipiWorkTask?
    @State private var prompt = ""
    @State private var busy = false
    @State private var directing = false
    @State private var host = ""
    @State private var executor = ""
    @State private var file = ""
    @State private var feedback = ""

    var body: some View {
        List {
            if let work {
                Section(s.fleetStatus(work.status)) {
                    Text(work.goal).textSelection(.enabled)
                    if let project = work.project { Text(project.name).font(PipiTokens.fontCaption) }
                }
                ForEach(work.steps) { step in
                    Section {
                        if let instruction = step.prompt { Text(instruction) }
                        Text([step.hostName, step.label ?? step.tool ?? (step.status == "approval" ? step.agent : nil), work.steps.count > 1 && step.status != work.status ? s.fleetStatus(step.status) : nil]
                            .compactMap { $0 }.joined(separator: " · ")).font(PipiTokens.fontSubheadline)
                        if let file = step.artifact { Label(file.name, systemImage: "doc") }
                        if let result = step.result, step.tool == nil, !result.isEmpty { Text(result).textSelection(.enabled) }
                        if let error = step.error { Text(s.fleetError(error)).foregroundStyle(PipiTokens.stateWarning) }
                        if step.sessionId != nil || step.transport != nil {
                            stepDetails(step)
                        }
                        if step.status == "terminal_review" {
                            Button(s.t("确认终端结果", "Confirm terminal result")) { act("finish", step.id) }
                        } else if step.status == "approval" {
                            Button(s.t("允许执行", "Allow")) { act("approve", step.id) }
                                .buttonStyle(.borderedProminent)
                        } else if ["failed", "interrupted"].contains(step.status) && work.status != "cancelled" {
                            Button(s.t("重试此步骤", "Retry step")) { act("retry", step.id) }
                        }
                    }
                }
                if work.status != "cancelled" {
                    Section {
                        if ["review", "accepted"].contains(work.status) {
                            TextField(s.t("补充要求", "Follow up"), text: $prompt, axis: .vertical)
                            followOptions(work)
                            Button(s.t("继续任务", "Continue task")) { act("continue") }.disabled(prompt.isEmpty || (directing && !host.isEmpty && executor.isEmpty))
                        }
                        if work.status == "review" {
                            Button(s.t("确认完成", "Accept result")) { act("accept") }
                        } else if work.status != "accepted" {
                            Button(s.t("取消任务", "Cancel task"), role: .destructive) { act("cancel") }
                        }
                    }
                }
            } else if feedback.isEmpty { ProgressView() }
            if !feedback.isEmpty { Text(feedback).foregroundStyle(PipiTokens.stateError) }
        }
        .disabled(busy)
        .navigationTitle(s.t("任务详情", "Task details"))
        .task {
            while !Task.isCancelled {
                if !busy {
                    do {
                        let snapshot = try await client.work(on: home, action: "task", fields: ["id": id])
                        if !busy { work = snapshot; feedback = "" }
                    } catch { if !Task.isCancelled { feedback = s.fleetError(error.localizedDescription) } }
                }
                try? await Task.sleep(for: .seconds(4))
            }
        }
    }

    @ViewBuilder private func stepDetails(_ step: PipiWorkTask.Step) -> some View {
        let url = nodes.first { $0.hostId == step.node }.flatMap { node in
            step.sessionId.flatMap { client.webSessionURL(node: node, sessionId: $0) }
        }
        if step.status == "interactive", let url {
            Link(s.t("打开交互终端", "Open terminal"), destination: url)
        }
        DisclosureGroup(s.t("执行详情", "Details")) {
            Text([step.agent, step.tool, step.transport, step.cwd].compactMap { $0 }.joined(separator: " · "))
            if let usage = step.usage {
                Text(s.t("输入 \(usage.input) · 输出 \(usage.output) tokens", "Input \(usage.input) · Output \(usage.output) tokens"))
            }
            if let file = step.artifact {
                Text(ByteCountFormatter.string(fromByteCount: file.bytes, countStyle: .file))
                Text(file.sha256).font(.caption.monospaced()).textSelection(.enabled)
            }
            if let result = step.result, step.tool != nil { Text(result).textSelection(.enabled) }
            if step.status != "interactive", let url { Link(s.t("打开原会话", "Open session"), destination: url) }
        }
    }

    private func followOptions(_ task: PipiWorkTask) -> some View {
        DisclosureGroup(s.t("交给其他设备", "Use another device"), isExpanded: $directing) {
            Picker(s.t("设备", "Device"), selection: $host) {
                Text(s.t("原任务", "Same task")).tag("")
                ForEach(nodes.filter { $0.runtime?.tools.isEmpty == false || $0.handoffHarnesses?.isEmpty == false }) { Text($0.name).tag($0.hostId) }
            }
            .onChange(of: host) { _, _ in executor = "" }
            if let target = nodes.first(where: { $0.hostId == host }) {
                Picker(s.t("使用", "Use"), selection: $executor) {
                    Text(s.t("选择助手或工具", "Choose an agent or tool")).tag("")
                    ForEach(target.handoffHarnesses ?? []) { Text($0.name).tag("agent:" + $0.id) }
                    ForEach(target.runtime?.tools ?? [], id: \.self) { Text($0).tag("tool:" + $0) }
                }
            }
            let sources = task.steps.filter { $0.artifact != nil }
            if !sources.isEmpty {
                Picker(s.t("带上文件", "Include file"), selection: $file) {
                    Text(s.t("不传文件", "No file")).tag("")
                    ForEach(sources) { Text($0.artifact?.name ?? "").tag($0.id) }
                }
            }
        }
    }

    private func act(_ action: String, _ step: String = "") {
        busy = true
        Task {
            defer { busy = false }
            do {
                var fields = ["id": id, "stepId": step, "prompt": prompt]
                if action == "continue" && directing {
                    fields["hostId"] = host
                    fields["inputId"] = file
                    if let split = executor.firstIndex(of: ":") {
                        fields[String(executor[..<split])] = String(executor[executor.index(after: split)...])
                    }
                }
                work = try await client.work(on: home, action: action, fields: fields)
                feedback = ""
                if action == "continue" { prompt = ""; directing = false; host = ""; executor = ""; file = "" }
            } catch { feedback = s.fleetError(error.localizedDescription) }
        }
    }
}
