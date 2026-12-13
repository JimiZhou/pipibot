import XCTest
@testable import PipiBotKit

final class PipiWeChatJarvisAndStreamContextTests: XCTestCase {

    func testFleetCommandsKeepNormalConversationAndPreserveTaskText() {
        XCTAssertNil(PipiWeChatFleetCommand.parse("帮我看看节点状态和接力记录"))
        XCTAssertEqual(PipiWeChatFleetCommand.parse("节点状态"), .nodes)
        XCTAssertEqual(PipiWeChatFleetCommand.parse("/work | Compare A | B"), .work(project: "", goal: "Compare A | B"))
        XCTAssertEqual(PipiWeChatFleetCommand.parse("/continue id | Next"), .follow(id: "id", prompt: "Next"))
        XCTAssertEqual(PipiWeChatFleetCommand.parse("/run Mac Studio | codex | 对比 A | B 两种结果"),
                       .run(node: "Mac Studio", harness: "codex", prompt: "对比 A | B 两种结果"))
        XCTAssertEqual(PipiWeChatFleetCommand.parse("/status Mac Studio | agt_9f6336ea"),
                       .status(node: "Mac Studio", session: "agt_9f6336ea"))
        XCTAssertEqual(PipiWeChatFleetCommand.parse("/handoff-git 源设备 | agt_9f6336ea | 目标设备 | agy | 先读进度"),
                       .handoff(source: "源设备", session: "agt_9f6336ea", target: "目标设备",
                                harness: "agy", note: "先读进度", syncGit: true))
        XCTAssertEqual(PipiWeChatFleetCommand.parse("/handoff A |  | B | codex"), .invalid)
    }

    @MainActor
    func testFleetCommandsAgainstLocalAcceptanceRelay() async throws {
        guard let origin = ProcessInfo.processInfo.environment["PIPIBOT_SWIFT_FLEET_FIXTURE"] else {
            throw XCTSkip("Set PIPIBOT_SWIFT_FLEET_FIXTURE to the local fleet acceptance relay.")
        }
        let account = PipiAccountClient(relayOrigin: origin, secretStore: PipiInMemorySecretStore())
        let email = "fleet-acceptance@pipibot.test"
        let sent = await account.sendEmailOtp(email: email)
        let code = try XCTUnwrap(sent.devCode)
        let signedIn = await account.verifyEmailOtp(email: email, code: code)
        XCTAssertTrue(signedIn.ok)
        let inventory = await PipiWeChatFleetCommand.nodes.execute(using: account)
        XCTAssertTrue(inventory.contains("验收节点 A"))
        XCTAssertTrue(inventory.contains("验收节点 B"))

        let run = PipiWeChatFleetCommand.run(node: "验收节点 A", harness: "codex", prompt: "Verify shared iOS and IM routes")
        let receipt = await run.execute(using: account)
        let match = try XCTUnwrap(receipt.range(of: "agt_[a-f0-9-]+", options: .regularExpression), receipt)
        let id = String(receipt[match])
        XCTAssertTrue(receipt.contains("/app?node="))
        let handoff = PipiWeChatFleetCommand.handoff(
            source: "验收节点 A", session: id, target: "验收节点 B", harness: "agy",
            note: "Follow up from WeChat", syncGit: false
        )
        let planned = await handoff.execute(using: account)
        XCTAssertTrue(planned.contains("接力 · 验收节点 B"), planned)
        let status = await PipiWeChatFleetCommand.status(node: "验收节点 A", session: id).execute(using: account)
        XCTAssertTrue(status.contains("Codex"), status)
        XCTAssertTrue(status.contains(id), status)

        let client = try XCTUnwrap(account.fleet)
        var transfer: PipiFleetHandoff?
        for _ in 0..<40 {
            transfer = try await client.handoffs().first { $0.sourceSessionId == id && $0.status == "completed" }
            if transfer != nil { break }
            try await Task.sleep(for: .milliseconds(500))
        }
        let completed = try XCTUnwrap(transfer)
        let target = try XCTUnwrap(account.devices.first { $0.hostId == completed.targetHostId })
        let targetID = try XCTUnwrap(completed.sessionId)
        let result = try await client.session(on: target, id: targetID)
        XCTAssertEqual(result.taskId, completed.taskId)
        XCTAssertTrue(result.outputLines.joined().contains("Follow up from WeChat"))

        let home = try XCTUnwrap(account.devices.first { $0.runtime?.role == "home" })
        XCTAssertFalse(home.direct?.isEmpty ?? true)
        var task = try await client.work(on: home, action: "create", fields: ["goal": "Check file", "workflow": "跨机验证"])
        for expected in ["approval", "review"] {
            for _ in 0..<24 where task.status != expected {
                try await Task.sleep(for: .milliseconds(500))
                task = try await client.work(on: home, action: "task", fields: ["id": task.id])
            }
            XCTAssertEqual(task.status, expected)
            if expected == "approval" {
                let step = try XCTUnwrap(task.steps.last)
                task = try await client.work(on: home, action: "approve", fields: ["id": task.id, "stepId": step.id])
            }
        }
        XCTAssertEqual(task.steps.last?.transport, "local → direct")
        XCTAssertEqual(task.steps.first?.artifact?.bytes, task.steps.last?.transferred)
        let summary = await PipiWeChatFleetCommand.task(id: task.id).execute(using: account)
        XCTAssertTrue(summary.contains("待验收"), summary)
        task = try await client.work(on: home, action: "accept", fields: ["id": task.id])
        XCTAssertEqual(task.status, "accepted")
    }

    func testQuietWeChatProgressGateSuppressesPreDeliverySpamAndAllowsSingleLongTaskCheckIn() async {
        let start = Date(timeIntervalSince1970: 1_764_000_000)
        let gate = PipiWeChatQuietProgressGate(
            startedAt: start,
            checkInDelaySeconds: 15.0,
            checkInMessage: "还在深挖核实，稍等我一下。"
        )

        // Rapid tool steps at t=0s, t=3s, t=8s, t=14s must stay completely silent on WeChat
        let m0 = await gate.messageToSend(now: start)
        let m3 = await gate.messageToSend(now: start.addingTimeInterval(3))
        let m8 = await gate.messageToSend(now: start.addingTimeInterval(8))
        let m14 = await gate.messageToSend(now: start.addingTimeInterval(14.9))
        XCTAssertNil(m0)
        XCTAssertNil(m3)
        XCTAssertNil(m8)
        XCTAssertNil(m14)

        // At t=16s (genuinely long task), emit AT MOST ONE calm human check-in
        let m16 = await gate.messageToSend(now: start.addingTimeInterval(16))
        XCTAssertEqual(m16, "还在深挖核实，稍等我一下。")

        // Subsequent steps at t=22s and t=40s must NEVER spam a second message
        let m22 = await gate.messageToSend(now: start.addingTimeInterval(22))
        let m40 = await gate.messageToSend(now: start.addingTimeInterval(40))
        XCTAssertNil(m22)
        XCTAssertNil(m40)
    }

    func testInfiniteStreamAutoTopicSegmentationReplaysTodayWeChatSession() {
        // Replays today's real conv_4c9047f5 sequence:
        // 00:11 Twitter news (HTTP 500) -> 00:57 Patreon Magic Lumix URL (46 min gap -> auto new topic!)
        // -> 01:00 background question (same topic) -> 01:02 follow-up "原理是什么" (same topic)
        // -> 01:04 explicit switch "顺便问一个问题..." (auto new topic!)
        var conv = PipiConversation(
            personaId: "bot_pipi_general",
            title: "微信 · PiPi · 全能助手",
            messages: [
                PipiChatMessage(
                    role: .user,
                    content: "帮我看看推特上面最近有什么新闻",
                    createdAt: "2026-11-25T00:11:22Z"
                ),
                PipiChatMessage(
                    role: .assistant,
                    content: "模型接口返回错误 (HTTP 500)",
                    createdAt: "2026-11-25T00:11:25Z",
                    isError: true
                )
            ]
        )

        let iso = ISO8601DateFormatter()
        let tPatreon = iso.date(from: "2026-11-25T00:57:56Z")!
        let d1 = PipiInfiniteStreamContextManager.applyAutoTopicSegmentation(
            to: &conv,
            incomingUserText: "https://www.patreon.com/MagicLumix/posts/lumix-s9-raw-and-176215797",
            now: tPatreon
        )
        XCTAssertTrue(d1.shouldSplit)
        XCTAssertEqual(d1.reason, .timeGap)
        XCTAssertEqual(conv.topicSegments.count, 1)
        XCTAssertEqual(conv.activeTopicStartIndex, 2)
        XCTAssertEqual(conv.compactionGeneration, 1)

        // Append the Patreon turn & assistant reply (visible stream stays 100% intact)
        conv.messages.append(PipiChatMessage(
            role: .user,
            content: "https://www.patreon.com/MagicLumix/posts/lumix-s9-raw-and-176215797",
            createdAt: "2026-11-25T00:57:56Z"
        ))
        conv.messages.append(PipiChatMessage(
            role: .assistant,
            content: "Magic Lumix 是 Andrew Reid 为松下 Lumix S9 做的第三方固件项目。",
            createdAt: "2026-11-25T00:58:10Z"
        ))

        // Follow-up 4 minutes later must stay in the same Magic Lumix topic!
        let tFollowUp = iso.date(from: "2026-11-25T01:02:48Z")!
        let d2 = PipiInfiniteStreamContextManager.applyAutoTopicSegmentation(
            to: &conv,
            incomingUserText: "Open gate和颜色直出，好像S9本来就有啊。然后这个第三方固件的原理是什么？他有透露吗",
            now: tFollowUp
        )
        XCTAssertFalse(d2.shouldSplit)
        XCTAssertEqual(conv.topicSegments.count, 1)

        conv.messages.append(PipiChatMessage(
            role: .user,
            content: "Open gate和颜色直出，好像S9本来就有啊。然后这个第三方固件的原理是什么？他有透露吗",
            createdAt: "2026-11-25T01:02:48Z"
        ))

        // Outbound prompt context must exclude the old Twitter HTTP 500 error turn!
        let window = PipiInfiniteStreamContextManager.buildBoundedPromptHistory(
            messages: conv.messages,
            topicSegments: conv.topicSegments,
            activeTopicStartIndex: conv.activeTopicStartIndex,
            activeTopicTitle: conv.activeTopicTitle
        )
        XCTAssertFalse(window.messages.contains(where: { $0.content.contains("HTTP 500") }))
        XCTAssertTrue(window.messages.contains(where: { $0.content.contains("MagicLumix") }))
        XCTAssertEqual(conv.messages.count, 5) // Non-destructive: all visible messages preserved!

        // Explicit topic switch phrase starts a brand new segment immediately
        let d3 = PipiInfiniteStreamContextManager.applyAutoTopicSegmentation(
            to: &conv,
            incomingUserText: "顺便问一个问题，新版 OMP 为什么把 Antigravity 登录去掉了",
            now: iso.date(from: "2026-11-25T01:04:00Z")!
        )
        XCTAssertTrue(d3.shouldSplit)
        XCTAssertEqual(d3.reason, .explicitCue)
        XCTAssertEqual(conv.topicSegments.count, 2)
    }

    func testBoundedPromptHistoryCapsInfinite72MessageStreamWithoutDeletingVisibleHistory() {
        var msgs: [PipiChatMessage] = []
        let base = Date(timeIntervalSince1970: 1_764_000_000)
        let iso = ISO8601DateFormatter()
        for i in 0..<72 {
            let role: PipiChatMessage.Role = i.isMultiple(of: 2) ? .user : .assistant
            let text = "Topic turn #\(i) " + String(repeating: "详细分析与代码上下文内容。", count: 20)
            msgs.append(PipiChatMessage(
                role: role,
                content: text,
                createdAt: iso.string(from: base.addingTimeInterval(Double(i) * 30))
            ))
        }

        let window = PipiInfiniteStreamContextManager.buildBoundedPromptHistory(
            messages: msgs,
            topicSegments: [],
            activeTopicStartIndex: 0,
            activeTopicTitle: "长流式对话",
            maxVerbatimMessages: 10,
            maxChars: 6_000
        )

        // Strictly bounded even for 72 long turns, while folding older active turns into rolling summary
        XCTAssertLessThanOrEqual(window.messages.count, 11) // 1 rolling capsule + <=10 verbatim
        XCTAssertGreaterThan(window.foldedActiveMessageCount, 50)
        XCTAssertLessThan(window.estimatedChars, 7_500)
        XCTAssertEqual(msgs.count, 72)
    }
}
