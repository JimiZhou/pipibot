import Foundation

/// Native macOS MCP tool executor for `PipiE2EERelayClient`.
/// Allows external MCP clients (Gemini, ChatGPT, Claude, Cursor) connected via the PiPiBot relay
/// to inspect and operate the logged-in Mac directly without launching a separate CLI daemon.
public enum PipiMacMCPExecutor {
    public struct NodeContext: Sendable {
        public let hostId: String
        public let deviceName: String
        public let workspacePath: String
        public let capabilities: [String]
        public let version: String

        public init(
            hostId: String,
            deviceName: String,
            workspacePath: String,
            capabilities: [String],
            version: String = "0.15.0"
        ) {
            self.hostId = hostId
            self.deviceName = deviceName
            self.workspacePath = workspacePath
            self.capabilities = capabilities
            self.version = version
        }
    }

    public static let toolNames: [String] = [
        "node_info",
        "system_info",
        "list_directory",
        "read_file",
        "read_lines",
        "file_info",
        "write_file",
        "replace_text",
        "create_directory",
        "search_files",
        "run_shell",
        "git_status",
        "git_diff",
        "get_clipboard",
        "set_clipboard",
        "open_app",
        "send_notification",
        "search_tools",
    ]

    public static func handleRequest(
        method: String,
        params: [String: Any],
        context: NodeContext
    ) -> [String: Any] {
        switch method {
        case "initialize":
            let requestedVersion = params["protocolVersion"] as? String ?? "2025-03-26"
            return [
                "result": [
                    "protocolVersion": requestedVersion,
                    "capabilities": ["tools": [String: Any]()],
                    "serverInfo": ["name": "pipibot-mac-node", "version": context.version],
                ]
            ]
        case "ping":
            return ["result": [String: Any]()]
        case "tools/list":
            return ["result": ["tools": toolSchemas()]]
        case "tools/call":
            let toolName = (params["name"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let arguments = params["arguments"] as? [String: Any] ?? [:]
            guard !toolName.isEmpty else {
                return ["error": ["code": -32602, "message": "Missing tool name"]]
            }
            return executeTool(name: toolName, args: arguments, context: context)
        default:
            return ["error": ["code": -32601, "message": "Method not found: \(method)"]]
        }
    }

    // MARK: - Tool Schemas

    private static func toolSchemas() -> [[String: Any]] {
        [
            schema("node_info", "Inspect this Mac node's identity, OS, workspace path, capabilities, and available MCP tools."),
            schema("system_info", "Inspect macOS version, CPU cores, physical memory, uptime, and workspace Git branch."),
            schema(
                "list_directory",
                "List up to 150 entries in a directory on this Mac. Relative paths resolve from the workspace; '~' expands to home.",
                properties: ["path": prop("string", "Directory path (optional, defaults to workspace)")],
                required: []
            ),
            schema(
                "read_file",
                "Read a UTF-8 text file on this Mac (up to 64 KiB).",
                properties: ["path": prop("string", "Absolute, ~/..., or workspace-relative file path")],
                required: ["path"]
            ),
            schema(
                "read_lines",
                "Read up to 250 lines of a UTF-8 file starting from a 1-based line number.",
                properties: [
                    "path": prop("string", "File path"),
                    "start": ["type": "integer", "minimum": 1, "description": "1-based start line"],
                    "count": ["type": "integer", "minimum": 1, "maximum": 250, "description": "Number of lines (default 120)"],
                ],
                required: ["path", "start"]
            ),
            schema(
                "file_info",
                "Get size, type, and modification timestamp for a file or directory.",
                properties: ["path": prop("string", "Path to inspect")],
                required: ["path"]
            ),
            schema(
                "write_file",
                "Create or overwrite a UTF-8 text file on this Mac, creating parent folders if needed.",
                properties: [
                    "path": prop("string", "Destination file path"),
                    "content": prop("string", "UTF-8 file content"),
                ],
                required: ["path", "content"]
            ),
            schema(
                "replace_text",
                "Replace one exact unique occurrence of 'before' with 'after' in a UTF-8 text file.",
                properties: [
                    "path": prop("string", "File path"),
                    "before": prop("string", "Exact existing text to replace"),
                    "after": prop("string", "Replacement text"),
                ],
                required: ["path", "before", "after"]
            ),
            schema(
                "create_directory",
                "Create a directory and any missing parent directories.",
                properties: ["path": prop("string", "Directory path")],
                required: ["path"]
            ),
            schema(
                "search_files",
                "Find files by name substring or search text inside files under a directory.",
                properties: [
                    "query": prop("string", "Filename substring or literal text to search"),
                    "path": prop("string", "Root directory (defaults to workspace)"),
                    "mode": ["type": "string", "enum": ["name", "content"], "description": "Search filenames or file contents (default name)"],
                ],
                required: ["query"]
            ),
            schema(
                "run_shell",
                "Execute a zsh command on this Mac (25s timeout) and return stdout, stderr, and exitCode.",
                properties: [
                    "command": prop("string", "Shell command to run via /bin/zsh -lc"),
                    "cwd": prop("string", "Optional working directory"),
                ],
                required: ["command"]
            ),
            schema(
                "git_status",
                "Inspect Git branch and modified files in the workspace or a given repo path.",
                properties: ["cwd": prop("string", "Optional repo directory")],
                required: []
            ),
            schema(
                "git_diff",
                "Inspect unstaged Git diff in the workspace or a given repo path.",
                properties: ["cwd": prop("string", "Optional repo directory")],
                required: []
            ),
            schema("get_clipboard", "Read current plain-text content from the macOS clipboard."),
            schema(
                "set_clipboard",
                "Copy plain text to the macOS clipboard.",
                properties: ["text": prop("string", "Text to place on clipboard")],
                required: ["text"]
            ),
            schema(
                "open_app",
                "Open a macOS application by name, or open a URL/file path via /usr/bin/open.",
                properties: [
                    "target": prop("string", "Application name (e.g. 'Safari', 'Finder'), URL, or file path"),
                ],
                required: ["target"]
            ),
            schema(
                "send_notification",
                "Show a native macOS desktop notification banner.",
                properties: [
                    "title": prop("string", "Notification title"),
                    "message": prop("string", "Notification body"),
                ],
                required: ["message"]
            ),
            schema(
                "search_tools",
                "Find available tools on this Mac by substring.",
                properties: ["query": prop("string", "Filter keyword")],
                required: ["query"]
            ),
        ]
    }

    private static func schema(
        _ name: String,
        _ description: String,
        properties: [String: Any] = [:],
        required: [String] = []
    ) -> [String: Any] {
        [
            "name": name,
            "description": description,
            "inputSchema": [
                "type": "object",
                "properties": properties,
                "required": required,
            ],
        ]
    }

    private static func prop(_ type: String, _ description: String) -> [String: Any] {
        ["type": type, "description": description]
    }

    private static func okResult(_ payload: Any) -> [String: Any] {
        let text: String
        if let s = payload as? String {
            text = s
        } else if let data = try? JSONSerialization.data(withJSONObject: payload, options: [.sortedKeys]),
                  let json = String(data: data, encoding: .utf8) {
            text = json
        } else {
            text = "{}"
        }
        return ["result": ["isError": false, "content": [["type": "text", "text": text]]]]
    }

    private static func errResult(_ message: String, extra: [String: Any] = [:]) -> [String: Any] {
        var obj = extra
        obj["error"] = message
        let text: String
        if let data = try? JSONSerialization.data(withJSONObject: obj, options: [.sortedKeys]),
           let json = String(data: data, encoding: .utf8) {
            text = json
        } else {
            text = "{\"error\":\"\(message)\"}"
        }
        return ["result": ["isError": true, "content": [["type": "text", "text": text]]]]
    }

    // MARK: - Path Resolution

    private static func resolvePath(_ raw: String?, workspacePath: String) -> String {
        let base = workspacePath.isEmpty ? NSHomeDirectory() : (workspacePath as NSString).expandingTildeInPath
        guard let raw else { return base }
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty || trimmed == "." { return base }
        if trimmed.hasPrefix("~") {
            return (trimmed as NSString).expandingTildeInPath
        }
        if trimmed.hasPrefix("/") {
            return (trimmed as NSString).standardizingPath
        }
        return ((base as NSString).appendingPathComponent(trimmed) as NSString).standardizingPath
    }

    // MARK: - Execution

    private static func executeTool(name: String, args: [String: Any], context: NodeContext) -> [String: Any] {
        #if os(macOS)
        let fm = FileManager.default
        let workspace = resolvePath(nil, workspacePath: context.workspacePath)

        switch name {
        case "node_info":
            return okResult([
                "hostId": context.hostId,
                "deviceName": context.deviceName,
                "platform": "macos",
                "osVersion": ProcessInfo.processInfo.operatingSystemVersionString,
                "version": context.version,
                "workspace": workspace,
                "home": NSHomeDirectory(),
                "capabilities": context.capabilities,
                "tools": toolNames,
            ])

        case "system_info":
            let info = ProcessInfo.processInfo
            let memMB = Int(info.physicalMemory / 1_048_576)
            let gitBranch = runProcess(
                executable: "/usr/bin/git",
                arguments: ["rev-parse", "--abbrev-ref", "HEAD"],
                cwd: workspace,
                timeoutSeconds: 4
            )
            let gitBranchValue: Any = gitBranch.exitCode == 0
                ? gitBranch.stdout.trimmingCharacters(in: .whitespacesAndNewlines)
                : NSNull()
            return okResult([
                "deviceName": context.deviceName,
                "hostName": info.hostName,
                "platform": "macos",
                "osVersion": info.operatingSystemVersionString,
                "cpuCores": info.processorCount,
                "memoryMB": memMB,
                "uptimeSeconds": Int(info.systemUptime),
                "workspace": workspace,
                "gitBranch": gitBranchValue,
            ])

        case "list_directory":
            let target = resolvePath(args["path"] as? String, workspacePath: workspace)
            var isDir: ObjCBool = false
            guard fm.fileExists(atPath: target, isDirectory: &isDir), isDir.boolValue else {
                return errResult("directory_not_found", extra: ["path": target])
            }
            do {
                let names = try fm.contentsOfDirectory(atPath: target).sorted()
                let iso = ISO8601DateFormatter()
                let entries: [[String: Any]] = names.prefix(150).map { entryName in
                    let full = (target as NSString).appendingPathComponent(entryName)
                    let attrs = (try? fm.attributesOfItem(atPath: full)) ?? [:]
                    let type = (attrs[.type] as? FileAttributeType) == .typeDirectory ? "dir" : "file"
                    let size = (attrs[.size] as? NSNumber)?.int64Value ?? 0
                    let mtime = (attrs[.modificationDate] as? Date).map { iso.string(from: $0) } ?? ""
                    return ["name": entryName, "type": type, "size": size, "modifiedAt": mtime]
                }
                return okResult([
                    "path": target,
                    "count": entries.count,
                    "truncated": names.count > 150,
                    "entries": entries,
                ])
            } catch {
                return errResult("list_directory_failed", extra: ["detail": error.localizedDescription])
            }

        case "file_info":
            guard let rawPath = args["path"] as? String, !rawPath.isEmpty else {
                return errResult("missing_path")
            }
            let target = resolvePath(rawPath, workspacePath: workspace)
            do {
                let attrs = try fm.attributesOfItem(atPath: target)
                let iso = ISO8601DateFormatter()
                let isDir = (attrs[.type] as? FileAttributeType) == .typeDirectory
                let modifiedAt: String = (attrs[.modificationDate] as? Date).map { iso.string(from: $0) } ?? ""
                return okResult([
                    "path": target,
                    "type": isDir ? "dir" : "file",
                    "size": (attrs[.size] as? NSNumber)?.int64Value ?? 0,
                    "modifiedAt": modifiedAt,
                ])
            } catch {
                return errResult("file_not_found", extra: ["path": target, "detail": error.localizedDescription])
            }

        case "read_file":
            guard let rawPath = args["path"] as? String, !rawPath.isEmpty else {
                return errResult("missing_path")
            }
            let target = resolvePath(rawPath, workspacePath: workspace)
            guard let data = fm.contents(atPath: target) else {
                return errResult("file_read_failed", extra: ["path": target])
            }
            let limit = 65_536
            let truncated = data.count > limit
            let slice = truncated ? data.prefix(limit) : data
            guard let text = String(data: slice, encoding: .utf8) else {
                return errResult("binary_or_non_utf8_file", extra: ["path": target, "bytes": data.count])
            }
            return okResult(["path": target, "bytes": data.count, "truncated": truncated, "content": text])

        case "read_lines":
            guard let rawPath = args["path"] as? String, !rawPath.isEmpty else {
                return errResult("missing_path")
            }
            let start = max(1, (args["start"] as? Int) ?? Int(args["start"] as? Double ?? 1))
            let count = min(250, max(1, (args["count"] as? Int) ?? Int(args["count"] as? Double ?? 120)))
            let target = resolvePath(rawPath, workspacePath: workspace)
            guard let content = try? String(contentsOfFile: target, encoding: .utf8) else {
                return errResult("file_read_failed", extra: ["path": target])
            }
            let allLines = content.components(separatedBy: .newlines)
            let startIdx = min(allLines.count, start - 1)
            let endIdx = min(allLines.count, startIdx + count)
            let selected = Array(allLines[startIdx..<endIdx])
            return okResult([
                "path": target,
                "start": start,
                "totalLines": allLines.count,
                "content": selected.joined(separator: "\n"),
            ])

        case "write_file":
            guard let rawPath = args["path"] as? String, !rawPath.isEmpty,
                  let content = args["content"] as? String else {
                return errResult("missing_path_or_content")
            }
            let target = resolvePath(rawPath, workspacePath: workspace)
            let parent = (target as NSString).deletingLastPathComponent
            do {
                try fm.createDirectory(atPath: parent, withIntermediateDirectories: true)
                try content.write(toFile: target, atomically: true, encoding: .utf8)
                return okResult(["ok": true, "path": target, "bytes": content.utf8.count])
            } catch {
                return errResult("write_file_failed", extra: ["path": target, "detail": error.localizedDescription])
            }

        case "replace_text":
            guard let rawPath = args["path"] as? String, !rawPath.isEmpty,
                  let before = args["before"] as? String, !before.isEmpty,
                  let after = args["after"] as? String else {
                return errResult("missing_replace_params")
            }
            let target = resolvePath(rawPath, workspacePath: workspace)
            guard let original = try? String(contentsOfFile: target, encoding: .utf8) else {
                return errResult("file_read_failed", extra: ["path": target])
            }
            let pieces = original.components(separatedBy: before)
            if pieces.count == 1 {
                return errResult("before_not_found", extra: ["path": target])
            }
            if pieces.count > 2 {
                return errResult("before_not_unique", extra: ["path": target, "matches": pieces.count - 1])
            }
            let updated = pieces[0] + after + pieces[1]
            do {
                try updated.write(toFile: target, atomically: true, encoding: .utf8)
                return okResult(["ok": true, "path": target, "bytes": updated.utf8.count])
            } catch {
                return errResult("write_file_failed", extra: ["path": target, "detail": error.localizedDescription])
            }

        case "create_directory":
            guard let rawPath = args["path"] as? String, !rawPath.isEmpty else {
                return errResult("missing_path")
            }
            let target = resolvePath(rawPath, workspacePath: workspace)
            do {
                try fm.createDirectory(atPath: target, withIntermediateDirectories: true)
                return okResult(["ok": true, "path": target])
            } catch {
                return errResult("create_directory_failed", extra: ["path": target, "detail": error.localizedDescription])
            }

        case "search_files":
            guard let query = args["query"] as? String, !query.isEmpty else {
                return errResult("missing_query")
            }
            let root = resolvePath(args["path"] as? String, workspacePath: workspace)
            let mode = (args["mode"] as? String ?? "name").lowercased()
            if mode == "content" {
                let res = runProcess(
                    executable: "/usr/bin/grep",
                    arguments: ["-rnI", "-m", "120", "--exclude-dir=.git", "--exclude-dir=node_modules", "--exclude-dir=.build", query, root],
                    cwd: root,
                    timeoutSeconds: 12
                )
                let lines = res.stdout.components(separatedBy: .newlines).filter { !$0.isEmpty }.prefix(120)
                return okResult(["path": root, "mode": "content", "matches": Array(lines)])
            } else {
                let res = runProcess(
                    executable: "/usr/bin/find",
                    arguments: [root, "-maxdepth", "5", "-iname", "*\(query)*", "-not", "-path", "*/.git/*", "-not", "-path", "*/node_modules/*"],
                    cwd: root,
                    timeoutSeconds: 10
                )
                let lines = res.stdout.components(separatedBy: .newlines).filter { !$0.isEmpty }.prefix(120)
                return okResult(["path": root, "mode": "name", "matches": Array(lines)])
            }

        case "run_shell":
            guard let command = args["command"] as? String, !command.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
                return errResult("missing_command")
            }
            let cwd = resolvePath(args["cwd"] as? String, workspacePath: workspace)
            let res = runProcess(
                executable: "/bin/zsh",
                arguments: ["-lc", command],
                cwd: cwd,
                timeoutSeconds: 25
            )
            return okResult([
                "cwd": cwd,
                "exitCode": res.exitCode,
                "timedOut": res.timedOut,
                "durationMs": res.durationMs,
                "stdout": res.stdout,
                "stderr": res.stderr,
            ])

        case "git_status":
            let cwd = resolvePath(args["cwd"] as? String, workspacePath: workspace)
            let res = runProcess(
                executable: "/usr/bin/git",
                arguments: ["status", "--short", "--branch"],
                cwd: cwd,
                timeoutSeconds: 8
            )
            return okResult(["cwd": cwd, "exitCode": res.exitCode, "stdout": res.stdout, "stderr": res.stderr])

        case "git_diff":
            let cwd = resolvePath(args["cwd"] as? String, workspacePath: workspace)
            let res = runProcess(
                executable: "/usr/bin/git",
                arguments: ["diff", "--no-ext-diff"],
                cwd: cwd,
                timeoutSeconds: 10
            )
            return okResult(["cwd": cwd, "exitCode": res.exitCode, "stdout": res.stdout, "stderr": res.stderr])

        case "get_clipboard":
            let res = runProcess(executable: "/usr/bin/pbpaste", arguments: [], cwd: workspace, timeoutSeconds: 4)
            return okResult(["text": res.stdout, "exitCode": res.exitCode])

        case "set_clipboard":
            guard let text = args["text"] as? String else {
                return errResult("missing_text")
            }
            let res = runProcess(executable: "/usr/bin/pbcopy", arguments: [], cwd: workspace, stdinText: text, timeoutSeconds: 4)
            return okResult(["ok": res.exitCode == 0, "bytes": text.utf8.count])

        case "open_app":
            guard let target = args["target"] as? String, !target.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
                return errResult("missing_target")
            }
            let trimmed = target.trimmingCharacters(in: .whitespacesAndNewlines)
            let isPathOrURL = trimmed.hasPrefix("http://") || trimmed.hasPrefix("https://") || trimmed.hasPrefix("/") || trimmed.hasPrefix("~")
            let openArgs = isPathOrURL ? [trimmed.hasPrefix("~") ? (trimmed as NSString).expandingTildeInPath : trimmed] : ["-a", trimmed]
            let res = runProcess(executable: "/usr/bin/open", arguments: openArgs, cwd: workspace, timeoutSeconds: 8)
            return okResult(["ok": res.exitCode == 0, "target": trimmed, "stderr": res.stderr])

        case "send_notification":
            guard let message = args["message"] as? String, !message.isEmpty else {
                return errResult("missing_message")
            }
            let title = (args["title"] as? String) ?? "PiPiBot"
            let esc: (String) -> String = { $0.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"") }
            let script = "display notification \"\(esc(message))\" with title \"\(esc(title))\""
            let res = runProcess(executable: "/usr/bin/osascript", arguments: ["-e", script], cwd: workspace, timeoutSeconds: 5)
            return okResult(["ok": res.exitCode == 0, "stderr": res.stderr])

        case "search_tools":
            let q = (args["query"] as? String ?? "").lowercased()
            let matched = toolSchemas().filter { item in
                let n = (item["name"] as? String ?? "").lowercased()
                let d = (item["description"] as? String ?? "").lowercased()
                return q.isEmpty || n.contains(q) || d.contains(q)
            }
            return okResult(["tools": matched])

        default:
            return errResult("unknown_tool", extra: ["tool": name, "availableTools": toolNames])
        }
        #else
        return errResult("macos_only_node_executor", extra: ["tool": name])
        #endif
    }

    #if os(macOS)
    private struct ProcessOutput {
        let exitCode: Int32
        let stdout: String
        let stderr: String
        let timedOut: Bool
        let durationMs: Int
    }

    private static func runProcess(
        executable: String,
        arguments: [String],
        cwd: String,
        stdinText: String? = nil,
        timeoutSeconds: Double = 20
    ) -> ProcessOutput {
        let started = Date()
        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: executable)
        proc.arguments = arguments
        var isDir: ObjCBool = false
        if FileManager.default.fileExists(atPath: cwd, isDirectory: &isDir), isDir.boolValue {
            proc.currentDirectoryURL = URL(fileURLWithPath: cwd)
        }
        var env = ProcessInfo.processInfo.environment
        let extraPath = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
        env["PATH"] = [env["PATH"], extraPath].compactMap { $0 }.joined(separator: ":")
        proc.environment = env

        let outPipe = Pipe()
        let errPipe = Pipe()
        proc.standardOutput = outPipe
        proc.standardError = errPipe

        if let stdinText {
            let inPipe = Pipe()
            proc.standardInput = inPipe
            if let data = stdinText.data(using: .utf8) {
                inPipe.fileHandleForWriting.write(data)
            }
            try? inPipe.fileHandleForWriting.close()
        }

        do {
            try proc.run()
        } catch {
            return ProcessOutput(
                exitCode: -1,
                stdout: "",
                stderr: error.localizedDescription,
                timedOut: false,
                durationMs: Int(Date().timeIntervalSince(started) * 1000)
            )
        }

        let sem = DispatchSemaphore(value: 0)
        proc.terminationHandler = { _ in sem.signal() }
        let waitResult = sem.wait(timeout: .now() + timeoutSeconds)
        let timedOut = waitResult == .timedOut
        if timedOut {
            proc.terminate()
            _ = sem.wait(timeout: .now() + 1)
        }

        let maxBytes = 65_536
        let outData = outPipe.fileHandleForReading.readDataToEndOfFile()
        let errData = errPipe.fileHandleForReading.readDataToEndOfFile()
        let stdout = String(data: outData.prefix(maxBytes), encoding: .utf8) ?? ""
        let stderr = String(data: errData.prefix(maxBytes), encoding: .utf8) ?? ""
        return ProcessOutput(
            exitCode: timedOut ? 124 : proc.terminationStatus,
            stdout: stdout,
            stderr: stderr,
            timedOut: timedOut,
            durationMs: Int(Date().timeIntervalSince(started) * 1000)
        )
    }
    #endif
}
