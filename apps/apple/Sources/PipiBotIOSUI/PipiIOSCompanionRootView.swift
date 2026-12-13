// PiPiBot — Clean-room MIT implementation.
// Copyright (c) 2026 JimiZhou & PipiBot Contributors. Licensed under the MIT License.
//
// Apple-Native iOS Experience:
// Native TabView & NavigationStack, Manus-grade animated rich chat with Photo OCR & Voice,
// one-screen global multi-device overview + Dynamic Island & Widgets control, and slimmed-down Settings.

import SwiftUI
import PipiBotKit
#if canImport(PhotosUI)
import PhotosUI
#endif

#if os(iOS)
import UIKit
#endif

public enum PipiIOSTab: String, CaseIterable, Sendable, Identifiable {
    case chat
    case tasks
    case bots
    case settings

    public var id: String { rawValue }

    public func title(_ s: PipiStrings) -> String {
        switch self {
        case .chat: return s.t("对话", "Chat")
        case .tasks: return s.t("全局", "Overview")
        case .bots: return s.t("智能体", "Agents")
        case .settings: return s.t("设置", "Settings")
        }
    }

    public var iconName: String {
        switch self {
        case .chat: return "bubble.left.and.bubble.right"
        case .tasks: return "square.grid.2x2"
        case .bots: return "person.2"
        case .settings: return "gearshape"
        }
    }

    public var selectedIconName: String {
        switch self {
        case .chat: return "bubble.left.and.bubble.right.fill"
        case .tasks: return "square.grid.2x2.fill"
        case .bots: return "person.2.fill"
        case .settings: return "gearshape.fill"
        }
    }
}

public struct PipiIOSCompanionRootView: View {
    @Bindable public var store: PipiAppStore

    @State private var selectedTab: PipiIOSTab = .chat
    @State private var isInGroupRoom: Bool = false
    @State private var draftInput: String = ""
    @State private var groupDraftInput: String = ""
    @State private var pendingAttachments: [PipiChatAttachment] = []
    @State private var replyStartedAt: Date = Date()

    // Modal Sheets
    @State private var showThreadsDrawer: Bool = false
    @State private var showBotSwitcher: Bool = false
    @State private var showVoiceSheet: Bool = false
    @State private var showNewBoardTaskSheet: Bool = false
    @State private var showFleetSheet: Bool = false
    @State private var showAddBotSheet: Bool = false
    @State private var showAddModelSheet: Bool = false
    @State private var showClearChatsConfirm: Bool = false

    #if canImport(PhotosUI)
    @State private var selectedPhotoItem: PhotosPickerItem? = nil
    @State private var isRunningVisionOCR: Bool = false
    #endif

    // Quick Task & Model Form State
    @State private var newTaskTitle: String = ""
    @State private var modelPreset: PipiLLMProviderKind = .openai
    @State private var modelApiKey: String = ""
    @State private var modelBaseURL: String = PipiLLMProviderKind.openai.defaultBaseURL
    @State private var modelId: String = PipiLLMProviderKind.openai.defaultModelId

    @State private var liveActivityCoordinator = PipiLiveActivityCoordinator.shared

    public init(store: PipiAppStore) {
        self.store = store
    }

    private var s: PipiStrings { store.strings }
    private var lang: PipiResolvedLanguage { store.resolvedLanguage }
    private var activeAccent: Color { PipiTokens.color(for: store.activePersona.accent) }

    private var pendingCount: Int {
        store.pendingDecisions.count + store.boardNeedsYouThreads.count
    }

    private var onlineDevices: [PipiAccountDevice] {
        store.accountClient.devices.filter(\.isOnline)
    }

    private var activeTasksCount: Int {
        store.activeRuns.count + store.boardThreads.filter { $0.status == .claimed }.count
    }

    private var activeGroup: PipiGroupChat? {
        store.groupChats.first(where: { $0.id == store.activeGroupChatId }) ?? store.sortedGroupChats.first
    }

    public var body: some View {
        Group {
            if !store.hasCompletedOnboarding {
                iosOnboardingView
            } else {
                nativeTabShell
            }
        }
        .preferredColorScheme(store.themeMode.colorSchemeOverride)
        .sheet(isPresented: $showThreadsDrawer) {
            threadsAndRoomsSheet
                .presentationDetents([.medium, .large])
                .presentationDragIndicator(.visible)
        }
        .sheet(isPresented: $showBotSwitcher) {
            botSwitcherSheet
                .presentationDetents([.medium])
                .presentationDragIndicator(.visible)
        }
        .sheet(isPresented: $showVoiceSheet) {
            PipiIOSVoiceSheetView(
                store: store,
                onDismiss: { showVoiceSheet = false },
                onHaptic: triggerHaptic
            )
            .presentationDetents([.medium, .large])
        }
        .sheet(isPresented: $showNewBoardTaskSheet) {
            newBoardTaskSheet
                .presentationDetents([.medium])
                .presentationDragIndicator(.visible)
        }
        .sheet(isPresented: $showFleetSheet) {
            PipiIOSFleetView(account: store.accountClient, s: s)
        }
        .sheet(isPresented: $showAddBotSheet) {
            addBotCatalogSheet
                .presentationDetents([.large])
                .presentationDragIndicator(.visible)
        }
        .sheet(isPresented: $showAddModelSheet) {
            iosAddModelSheet
                .presentationDetents([.medium, .large])
                .presentationDragIndicator(.visible)
        }
        .task {
            await store.accountClient.refreshProfile()
            PipiIOSWidgetBridge.syncWidgetsAndLiveActivity(from: store)
        }
        .onChange(of: store.isGeneratingReply) { _, generating in
            if generating {
                replyStartedAt = Date()
            } else {
                triggerHaptic(.success)
            }
            PipiIOSWidgetBridge.syncWidgetsAndLiveActivity(from: store)
        }
        .onChange(of: pendingCount) { _, _ in
            PipiIOSWidgetBridge.syncWidgetsAndLiveActivity(from: store)
        }
        .onOpenURL { url in
            if let action = PipiIOSDeepLinkRouter.parse(url) {
                if case .openVoice = action {
                    selectedTab = .chat
                    showVoiceSheet = true
                    triggerHaptic(.medium)
                } else {
                    PipiIOSDeepLinkRouter.apply(action, to: store, selectedTab: &selectedTab)
                    triggerHaptic(.medium)
                }
            }
        }
        #if canImport(PhotosUI)
        .onChange(of: selectedPhotoItem) { _, newItem in
            guard let newItem else { return }
            isRunningVisionOCR = true
            Task {
                defer {
                    isRunningVisionOCR = false
                    selectedPhotoItem = nil
                }
                if let data = try? await newItem.loadTransferable(type: Data.self) {
                    let tempURL = FileManager.default.temporaryDirectory
                        .appendingPathComponent("pipi-photo-\(UUID().uuidString.prefix(8)).jpg")
                    try? data.write(to: tempURL, options: .atomic)
                    let ocr = await PipiOnDeviceNPUEngine.analyzeImageData(data)
                    var extractedParts: [String] = []
                    if !ocr.recognizedText.isEmpty { extractedParts.append(ocr.recognizedText) }
                    if !ocr.barcodes.isEmpty { extractedParts.append("QR: \(ocr.barcodes.joined(separator: ", "))") }
                    let att = PipiChatAttachment(
                        name: tempURL.lastPathComponent,
                        path: tempURL.path,
                        sizeBytes: data.count,
                        textContent: extractedParts.isEmpty ? nil : extractedParts.joined(separator: "\n")
                    )
                    withAnimation(.spring(response: 0.30, dampingFraction: 1.0)) {
                        pendingAttachments.append(att)
                    }
                    triggerHaptic(.success)
                }
            }
        }
        #endif
    }

    // MARK: - 1. Native Apple TabView Shell

    private var nativeTabShell: some View {
        TabView(selection: $selectedTab) {
            chatNavigationTab
                .tag(PipiIOSTab.chat)
                .tabItem {
                    Label(PipiIOSTab.chat.title(s), systemImage: selectedTab == .chat ? PipiIOSTab.chat.selectedIconName : PipiIOSTab.chat.iconName)
                }

            globalOverviewNavigationTab
                .tag(PipiIOSTab.tasks)
                .tabItem {
                    Label(PipiIOSTab.tasks.title(s), systemImage: selectedTab == .tasks ? PipiIOSTab.tasks.selectedIconName : PipiIOSTab.tasks.iconName)
                }
                .badge(pendingCount > 0 ? pendingCount : 0)

            agentsNavigationTab
                .tag(PipiIOSTab.bots)
                .tabItem {
                    Label(PipiIOSTab.bots.title(s), systemImage: selectedTab == .bots ? PipiIOSTab.bots.selectedIconName : PipiIOSTab.bots.iconName)
                }

            settingsNavigationTab
                .tag(PipiIOSTab.settings)
                .tabItem {
                    Label(PipiIOSTab.settings.title(s), systemImage: selectedTab == .settings ? PipiIOSTab.settings.selectedIconName : PipiIOSTab.settings.iconName)
                }
        }
        .tint(PipiTokens.textPrimary)
    }

    // MARK: - 2. Tab 1: Manus-Grade Native Chat

    private var chatNavigationTab: some View {
        NavigationStack {
            Group {
                if isInGroupRoom, let group = activeGroup {
                    iosGroupRoomStream(group: group)
                } else {
                    iosDirectChatStream
                }
            }
            .background(PipiTokens.bgCanvas.ignoresSafeArea())
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .navigation) {
                    Button {
                        triggerHaptic(.light)
                        showThreadsDrawer = true
                    } label: {
                        Image(systemName: "line.3.horizontal")
                            .foregroundStyle(PipiTokens.textPrimary)
                    }
                    .accessibilityLabel(s.t("对话列表", "Conversations"))
                }

                ToolbarItem(placement: .principal) {
                    Button {
                        triggerHaptic(.light)
                        if isInGroupRoom {
                            showThreadsDrawer = true
                        } else {
                            showBotSwitcher = true
                        }
                    } label: {
                        HStack(spacing: 6) {
                            if isInGroupRoom, let grp = activeGroup {
                                Image(systemName: "person.2")
                                    .font(.system(size: 13, weight: .medium))
                                    .foregroundStyle(PipiTokens.textSecondary)
                                Text(grp.title)
                                    .font(PipiTokens.fontHeadline)
                                    .foregroundStyle(PipiTokens.textPrimary)
                                    .lineLimit(1)
                            } else {
                                PipiBotPersonaGlyph(persona: store.activePersona, size: 20, isSelected: true)
                                Text(store.activePersona.name(lang))
                                    .font(PipiTokens.fontHeadline)
                                    .foregroundStyle(PipiTokens.textPrimary)
                                    .lineLimit(1)
                            }
                            Image(systemName: "chevron.down")
                                .font(.system(size: 10, weight: .semibold))
                                .foregroundStyle(PipiTokens.textMuted)
                        }
                    }
                    .buttonStyle(.plain)
                }

                ToolbarItemGroup(placement: .primaryAction) {
                    Button {
                        triggerHaptic(.medium)
                        showVoiceSheet = true
                    } label: {
                        Image(systemName: "waveform")
                            .foregroundStyle(store.isVoiceCallActive ? PipiTokens.stateSuccess : PipiTokens.textPrimary)
                    }
                    .accessibilityLabel(s.t("语音对话", "Voice chat"))

                    Button {
                        triggerHaptic(.light)
                        isInGroupRoom = false
                        pendingAttachments = []
                        _ = store.createConversation(for: store.activePersona.id, activate: true)
                    } label: {
                        Image(systemName: "square.and.pencil")
                            .foregroundStyle(PipiTokens.textPrimary)
                    }
                    .accessibilityLabel(s.newChat)
                }
            }
        }
    }

    private var iosDirectChatStream: some View {
        ScrollViewReader { proxy in
            ScrollView(showsIndicators: false) {
                LazyVStack(spacing: PipiTokens.spacing16) {
                    if let conv = store.activeConversation, !conv.messages.isEmpty {
                        ForEach(conv.messages) { msg in
                            PipiIOSRichMessageView(
                                message: msg,
                                persona: store.activePersona,
                                strings: s,
                                language: lang,
                                onCopyText: copyToPasteboard,
                                onSpeakText: { _ in showVoiceSheet = true },
                                onPostAsTask: { content in
                                    newTaskTitle = String(content.prefix(160))
                                    showNewBoardTaskSheet = true
                                },
                                onHaptic: triggerHaptic
                            )
                            .id(msg.id)
                        }

                        if store.isGeneratingReply {
                            PipiIOSLiveWorkingBanner(
                                statusText: store.generatingStatusText ?? "",
                                startedAt: replyStartedAt,
                                strings: s
                            )
                            .id("live-working-banner")
                            .transition(.opacity.combined(with: .move(edge: .bottom)))
                        }
                    } else {
                        chatEmptyHero
                    }
                }
                .padding(.horizontal, PipiTokens.spacing16)
                .padding(.top, PipiTokens.spacing12)
                .padding(.bottom, PipiTokens.spacing20)
            }
            .scrollDismissesKeyboard(.interactively)
            .onChange(of: store.activeConversation?.messages.count ?? 0) { _, _ in
                if let lastId = store.activeConversation?.messages.last?.id {
                    withAnimation(.spring(response: 0.34, dampingFraction: 1.0)) {
                        proxy.scrollTo(lastId, anchor: .bottom)
                    }
                }
            }
            .onChange(of: store.isGeneratingReply) { _, generating in
                if generating {
                    withAnimation(.spring(response: 0.32, dampingFraction: 1.0)) {
                        proxy.scrollTo("live-working-banner", anchor: .bottom)
                    }
                }
            }
            .safeAreaInset(edge: .bottom, spacing: 0) {
                VStack(spacing: 8) {
                    if pendingCount > 0 {
                        Button {
                            selectedTab = .tasks
                            triggerHaptic(.light)
                        } label: {
                            HStack(spacing: 8) {
                                Circle().fill(PipiTokens.stateWarning).frame(width: 6, height: 6)
                                Text(s.t("有 \(pendingCount) 项待你确认", "\(pendingCount) awaiting confirmation"))
                                    .font(PipiTokens.fontCaption.weight(.medium))
                                    .foregroundStyle(PipiTokens.textPrimary)
                                Spacer()
                                Image(systemName: "chevron.right")
                                    .font(.system(size: 11, weight: .semibold))
                                    .foregroundStyle(PipiTokens.textMuted)
                            }
                            .padding(.horizontal, 14)
                            .padding(.vertical, 9)
                            .pipiTactileCard(cornerRadius: PipiTokens.radiusControl)
                        }
                        .buttonStyle(PipiPressButtonStyle(pressedScale: 0.98))
                    }

                    iosFloatingComposer(
                        text: $draftInput,
                        placeholder: s.t("说出目标，交给 \(store.activePersona.name(lang))…", "Tell \(store.activePersona.name(lang)) your goal…"),
                        isGenerating: store.isGeneratingReply,
                        onSend: sendDirectMessage,
                        onStop: {
                            store.stopGenerating()
                            triggerHaptic(.medium)
                        }
                    )
                }
                .padding(.horizontal, PipiTokens.spacing12)
                .padding(.top, 6)
                .padding(.bottom, 8)
            }
        }
    }

    private var chatEmptyHero: some View {
        VStack(spacing: PipiTokens.spacing20) {
            Spacer(minLength: 32)

            PipiAvatarView(
                engine: store.avatarEngine,
                size: 86,
                accentOverride: activeAccent,
                personaAccent: store.activePersona.accent,
                motif: PipiPersonaMotif.resolve(for: store.activePersona)
            )

            VStack(spacing: 6) {
                Text(timeOfDayGreeting)
                    .font(PipiTokens.fontTitle)
                    .tracking(PipiTokens.trackingTitle)
                    .foregroundStyle(PipiTokens.textPrimary)
                Text(store.activePersona.greeting(lang))
                    .font(PipiTokens.fontBody)
                    .foregroundStyle(PipiTokens.textSecondary)
                    .multilineTextAlignment(.center)
                    .lineSpacing(4)
                    .padding(.horizontal, PipiTokens.spacing12)
            }

            VStack(spacing: 8) {
                ForEach(store.activePersona.starterPrompts(lang).prefix(3), id: \.self) { prompt in
                    Button {
                        triggerHaptic(.light)
                        replyStartedAt = Date()
                        Task { await store.sendPersonalMessage(prompt) }
                    } label: {
                        HStack(spacing: 10) {
                            Text(prompt)
                                .font(PipiTokens.fontCaption)
                                .foregroundStyle(PipiTokens.textPrimary)
                                .multilineTextAlignment(.leading)
                                .lineLimit(2)
                            Spacer()
                            Image(systemName: "arrow.up.right")
                                .font(.system(size: 11, weight: .medium))
                                .foregroundStyle(PipiTokens.textMuted)
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 12)
                        .pipiTactileCard(cornerRadius: 14)
                    }
                    .buttonStyle(PipiPressButtonStyle(pressedScale: 0.98))
                }
            }
        }
    }

    private func sendDirectMessage() {
        let clean = draftInput.trimmingCharacters(in: .whitespacesAndNewlines)
        let atts = pendingAttachments
        guard !clean.isEmpty || !atts.isEmpty else { return }

        var fullText = clean
        let ocrNotes = atts.compactMap(\.textContent).filter { !$0.isEmpty }
        if !ocrNotes.isEmpty {
            let prefix = fullText.isEmpty ? s.t("请帮我查看这张图片：", "Please inspect this photo:") : fullText
            fullText = "\(prefix)\n\n[\(s.t("图片识别文字", "Photo OCR"))]\n\(ocrNotes.joined(separator: "\n"))"
        }

        draftInput = ""
        pendingAttachments = []
        replyStartedAt = Date()
        triggerHaptic(.light)
        Task {
            await store.sendPersonalMessage(fullText, attachments: atts)
        }
    }

    private func iosGroupRoomStream(group: PipiGroupChat) -> some View {
        let members = group.participantPersonaIds.compactMap { pid in store.personas.first(where: { $0.id == pid }) }
        let msgs = group.messages(forTopic: group.effectiveActiveTopicId)

        return ScrollView(showsIndicators: false) {
            LazyVStack(spacing: PipiTokens.spacing12) {
                if msgs.isEmpty {
                    Text(s.t("点一下底部 @助手 即可让多位智能体协同完成任务。", "Tap @agent below to collaborate across assistants."))
                        .font(PipiTokens.fontCaption)
                        .foregroundStyle(PipiTokens.textMuted)
                        .multilineTextAlignment(.center)
                        .padding(.vertical, 48)
                } else {
                    ForEach(msgs) { msg in
                        iosGroupMessageRow(msg)
                    }
                }
            }
            .padding(.horizontal, PipiTokens.spacing16)
            .padding(.vertical, PipiTokens.spacing12)
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            VStack(spacing: 6) {
                if !members.isEmpty {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 6) {
                            ForEach(members) { bot in
                                Button {
                                    let tag = "@\(bot.name(lang)) "
                                    if !groupDraftInput.contains(tag) {
                                        groupDraftInput = tag + groupDraftInput
                                    }
                                    triggerHaptic(.light)
                                } label: {
                                    Text("@\(bot.name(lang))")
                                        .font(PipiTokens.fontMicro.weight(.medium))
                                        .foregroundStyle(PipiTokens.textSecondary)
                                        .padding(.horizontal, 10)
                                        .padding(.vertical, 5)
                                        .pipiTactileCard(cornerRadius: PipiTokens.radiusPill)
                                }
                                .buttonStyle(PipiPressButtonStyle(pressedScale: 0.95))
                            }
                        }
                        .padding(.horizontal, PipiTokens.spacing12)
                    }
                }

                iosFloatingComposer(
                    text: $groupDraftInput,
                    placeholder: s.t("在「\(group.title)」里发消息…", "Message \(group.title)…"),
                    isGenerating: false,
                    onSend: {
                        let clean = groupDraftInput.trimmingCharacters(in: .whitespacesAndNewlines)
                        guard !clean.isEmpty else { return }
                        groupDraftInput = ""
                        triggerHaptic(.light)
                        Task {
                            await store.sendGroupMessage(clean, toGroupId: group.id, topicId: group.effectiveActiveTopicId)
                        }
                    },
                    onStop: {}
                )
                .padding(.horizontal, PipiTokens.spacing12)
            }
            .padding(.bottom, 8)
        }
    }

    private func iosGroupMessageRow(_ msg: PipiGroupMessage) -> some View {
        let isUser: Bool = {
            if case .user = msg.senderKind { return true }
            return false
        }()
        if isUser {
            return AnyView(
                HStack {
                    Spacer(minLength: 48)
                    Text(msg.content)
                        .font(PipiTokens.fontBody)
                        .foregroundStyle(PipiTokens.userBubbleFg)
                        .lineSpacing(4)
                        .padding(.horizontal, 15)
                        .padding(.vertical, 10)
                        .background(PipiTokens.userBubbleBg, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                }
            )
        }
        let bot: PipiBotPersona? = {
            if case .bot(let pid) = msg.senderKind {
                return store.personas.first(where: { $0.id == pid })
            }
            return nil
        }()
        let synthetic = PipiChatMessage(id: msg.id, role: .assistant, content: msg.content, createdAt: msg.createdAt)
        return AnyView(
            PipiIOSRichMessageView(
                message: synthetic,
                persona: bot ?? store.activePersona,
                strings: s,
                language: lang,
                onCopyText: copyToPasteboard,
                onSpeakText: { _ in showVoiceSheet = true },
                onPostAsTask: { content in
                    newTaskTitle = String(content.prefix(160))
                    showNewBoardTaskSheet = true
                },
                onHaptic: triggerHaptic
            )
        )
    }

    /// Frosted Liquid-Glass Tactile Composer with Photo Thumbnail Preview Strip
    private func iosFloatingComposer(
        text: Binding<String>,
        placeholder: String,
        isGenerating: Bool,
        onSend: @escaping () -> Void,
        onStop: @escaping () -> Void
    ) -> some View {
        let canSend = !text.wrappedValue.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !pendingAttachments.isEmpty

        return VStack(alignment: .leading, spacing: 6) {
            if !pendingAttachments.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(pendingAttachments) { att in
                            ZStack(alignment: .topTrailing) {
                                PipiIOSAttachmentThumbnail(attachment: att, size: 58)
                                Button {
                                    withAnimation(.spring(response: 0.25, dampingFraction: 1.0)) {
                                        pendingAttachments.removeAll { $0.id == att.id }
                                    }
                                    triggerHaptic(.light)
                                } label: {
                                    Image(systemName: "xmark.circle.fill")
                                        .font(.system(size: 16))
                                        .foregroundStyle(PipiTokens.textPrimary)
                                        .background(Circle().fill(PipiTokens.bgCanvas))
                                }
                                .offset(x: 4, y: -4)
                            }
                        }
                    }
                    .padding(.horizontal, 6)
                    .padding(.top, 4)
                }
            }

            HStack(alignment: .bottom, spacing: 8) {
                #if canImport(PhotosUI)
                let ocrBusy = isRunningVisionOCR
                PhotosPicker(selection: $selectedPhotoItem, matching: .images, photoLibrary: .shared()) {
                    Image(systemName: ocrBusy ? "viewfinder.circle.fill" : "photo.on.rectangle.angled")
                        .font(.system(size: 16, weight: .medium))
                        .foregroundStyle(ocrBusy ? PipiTokens.soulPrimary : PipiTokens.textSecondary)
                        .frame(width: 34, height: 34)
                        .background(PipiTokens.bgSurface, in: Circle())
                }
                .buttonStyle(.plain)
                .padding(.bottom, 2)
                .accessibilityLabel(s.t("添加图片识图", "Attach photo"))
                #endif

                TextField(placeholder, text: text, axis: .vertical)
                    .textFieldStyle(.plain)
                    .font(PipiTokens.fontBody)
                    .foregroundStyle(PipiTokens.textPrimary)
                    .lineLimit(1...5)
                    .padding(.vertical, 8)

                if isGenerating {
                    Button(action: onStop) {
                        Image(systemName: "stop.fill")
                            .font(.system(size: 10, weight: .semibold))
                            .foregroundStyle(PipiTokens.textInverse)
                            .frame(width: 34, height: 34)
                            .background(PipiTokens.soulPrimary, in: Circle())
                    }
                    .buttonStyle(PipiPressButtonStyle(pressedScale: 0.90))
                    .padding(.bottom, 2)
                } else if canSend {
                    Button(action: onSend) {
                        Image(systemName: "arrow.up")
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundStyle(PipiTokens.textInverse)
                            .frame(width: 34, height: 34)
                            .background(PipiTokens.soulPrimary, in: Circle())
                    }
                    .buttonStyle(PipiPressButtonStyle(pressedScale: 0.90))
                    .padding(.bottom, 2)
                } else {
                    Button {
                        triggerHaptic(.medium)
                        showVoiceSheet = true
                    } label: {
                        Image(systemName: "waveform")
                            .font(.system(size: 15, weight: .medium))
                            .foregroundStyle(PipiTokens.textInverse)
                            .frame(width: 34, height: 34)
                            .background(PipiTokens.soulPrimary, in: Circle())
                    }
                    .buttonStyle(PipiPressButtonStyle(pressedScale: 0.90))
                    .padding(.bottom, 2)
                }
            }
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .pipiLiquidGlassChrome(cornerRadius: 24)
    }

    // MARK: - 3. Tab 2: Global Multi-Device Overview (一屏看全局)

    private var globalOverviewNavigationTab: some View {
        NavigationStack {
            ScrollView(showsIndicators: false) {
                VStack(alignment: .leading, spacing: PipiTokens.spacing20) {
                    // 1. Glanceable 2x2 Global Status Grid
                    LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
                        globalMetricTile(
                            icon: "desktopcomputer",
                            title: s.t("在线设备", "Devices"),
                            value: store.accountClient.isSignedIn
                                ? "\(onlineDevices.count)/\(store.accountClient.devices.count)"
                                : s.t("未登录", "Sign in"),
                            tint: onlineDevices.isEmpty ? PipiTokens.textMuted : PipiTokens.stateSuccess
                        ) {
                            showFleetSheet = true
                            triggerHaptic(.light)
                        }

                        globalMetricTile(
                            icon: "bell.badge",
                            title: s.t("待你确认", "Needs You"),
                            value: "\(pendingCount)",
                            tint: pendingCount > 0 ? PipiTokens.stateWarning : PipiTokens.textMuted
                        ) {
                            triggerHaptic(.light)
                        }

                        globalMetricTile(
                            icon: "bolt.horizontal.circle",
                            title: s.t("进行中任务", "Active"),
                            value: "\(activeTasksCount)",
                            tint: activeTasksCount > 0 ? PipiTokens.soulPrimary : PipiTokens.textMuted
                        ) {
                            showNewBoardTaskSheet = true
                            triggerHaptic(.light)
                        }

                        globalMetricTile(
                            icon: "platter.filled.top.iphone",
                            title: s.t("灵动岛", "Dynamic Island"),
                            value: liveActivityCoordinator.isActive ? s.t("运行中", "Live") : s.t("点按开启", "Start"),
                            tint: liveActivityCoordinator.isActive ? PipiTokens.stateSuccess : PipiTokens.textSecondary
                        ) {
                            let snap = PipiIOSWidgetBridge.sharedWidgetSnapshot(from: store)
                            liveActivityCoordinator.togglePinned(
                                snapshot: snap,
                                accountLabel: store.accountClient.currentUser?.displayName ?? "PiPiBot"
                            )
                            triggerHaptic(.medium)
                        }
                    }

                    // 2. Pending Swipe Deck (only shown when items need approval)
                    if !store.pendingDecisions.isEmpty {
                        NeedsYouSwipeDeckView(store: store, onHaptic: triggerHaptic)
                            .padding(.horizontal, -PipiTokens.spacing16)
                    }

                    // 3. Multi-Device Control Center (One-screen visibility of Mac / Cloud / Linux)
                    VStack(alignment: .leading, spacing: 10) {
                        HStack {
                            Text(s.t("我的多端设备", "My Devices"))
                                .font(PipiTokens.fontHeadline)
                                .foregroundStyle(PipiTokens.textPrimary)
                            Spacer()
                            Button(store.accountClient.isSignedIn ? s.t("任务派发", "Dispatch") : s.t("登录账号", "Sign in")) {
                                showFleetSheet = true
                                triggerHaptic(.light)
                            }
                            .font(PipiTokens.fontCaption.weight(.medium))
                            .foregroundStyle(PipiTokens.textSecondary)
                        }

                        if !store.accountClient.isSignedIn {
                            Button {
                                showFleetSheet = true
                                triggerHaptic(.light)
                            } label: {
                                HStack(spacing: 12) {
                                    Image(systemName: "icloud.and.arrow.up")
                                        .font(.system(size: 18, weight: .medium))
                                        .foregroundStyle(PipiTokens.textPrimary)
                                        .frame(width: 36, height: 36)
                                        .background(PipiTokens.bgSurface, in: Circle())
                                    VStack(alignment: .leading, spacing: 3) {
                                        Text(s.t("连接 pipibot.jimizhou.com", "Connect pipibot.jimizhou.com"))
                                            .font(PipiTokens.fontSubheadline.weight(.medium))
                                            .foregroundStyle(PipiTokens.textPrimary)
                                        Text(s.t("一屏查看并控制你的 Mac 与云端设备", "View and control your Mac and cloud devices"))
                                            .font(PipiTokens.fontCaption)
                                            .foregroundStyle(PipiTokens.textSecondary)
                                    }
                                    Spacer()
                                    Image(systemName: "chevron.right")
                                        .font(.system(size: 11, weight: .semibold))
                                        .foregroundStyle(PipiTokens.textMuted)
                                }
                                .padding(14)
                                .pipiTactileCard(cornerRadius: 16)
                            }
                            .buttonStyle(PipiPressButtonStyle(pressedScale: 0.98))
                        } else if store.accountClient.devices.isEmpty {
                            Text(s.t("尚未绑定设备，在 Mac 端登录同一账号即可自动出现。", "Sign in with the same account on your Mac to see it here."))
                                .font(PipiTokens.fontCaption)
                                .foregroundStyle(PipiTokens.textSecondary)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(14)
                                .pipiTactileCard(cornerRadius: 16)
                        } else {
                            VStack(spacing: 0) {
                                ForEach(Array(store.accountClient.devices.enumerated()), id: \.element.id) { idx, dev in
                                    if idx > 0 {
                                        Rectangle().fill(PipiTokens.borderSubtle).frame(height: 1).padding(.leading, 52)
                                    }
                                    Button {
                                        showFleetSheet = true
                                        triggerHaptic(.light)
                                    } label: {
                                        HStack(spacing: 12) {
                                            Image(systemName: deviceIcon(for: dev.platform))
                                                .font(.system(size: 15, weight: .medium))
                                                .foregroundStyle(dev.isOnline ? PipiTokens.textPrimary : PipiTokens.textMuted)
                                                .frame(width: 32, height: 32)
                                                .background(PipiTokens.bgSurface, in: RoundedRectangle(cornerRadius: 8, style: .continuous))

                                            VStack(alignment: .leading, spacing: 2) {
                                                HStack(spacing: 6) {
                                                    Text(dev.name)
                                                        .font(PipiTokens.fontSubheadline.weight(.medium))
                                                        .foregroundStyle(PipiTokens.textPrimary)
                                                        .lineLimit(1)
                                                    Circle()
                                                        .fill(dev.isOnline ? PipiTokens.stateSuccess : PipiTokens.textMuted)
                                                        .frame(width: 6, height: 6)
                                                }
                                                Text(
                                                    dev.capabilities.isEmpty
                                                        ? dev.platform
                                                        : dev.capabilities.prefix(3).joined(separator: " · ")
                                                )
                                                .font(PipiTokens.fontMicro)
                                                .foregroundStyle(PipiTokens.textMuted)
                                                .lineLimit(1)
                                            }
                                            Spacer()
                                            Text(dev.isOnline ? s.t("在线", "Online") : s.t("离线", "Offline"))
                                                .font(PipiTokens.fontMicro.weight(.medium))
                                                .foregroundStyle(dev.isOnline ? PipiTokens.stateSuccess : PipiTokens.textMuted)
                                            Image(systemName: "chevron.right")
                                                .font(.system(size: 10, weight: .semibold))
                                                .foregroundStyle(PipiTokens.textMuted)
                                        }
                                        .padding(.horizontal, 14)
                                        .padding(.vertical, 11)
                                        .contentShape(Rectangle())
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                            .pipiTactileCard(cornerRadius: 16)
                        }
                    }

                    // 4. Active Tasks Quick List
                    VStack(alignment: .leading, spacing: 10) {
                        HStack {
                            Text(s.t("近期任务", "Tasks"))
                                .font(PipiTokens.fontHeadline)
                                .foregroundStyle(PipiTokens.textPrimary)
                            Spacer()
                            Button {
                                newTaskTitle = ""
                                showNewBoardTaskSheet = true
                                triggerHaptic(.light)
                            } label: {
                                Label(s.t("新建", "New"), systemImage: "plus")
                                    .font(PipiTokens.fontCaption.weight(.medium))
                                    .foregroundStyle(PipiTokens.textPrimary)
                            }
                        }

                        let visibleTasks = store.boardThreads.filter { $0.status != .cancelled }.prefix(8)
                        if visibleTasks.isEmpty {
                            HStack {
                                Text(s.t("暂无进行中的任务", "No active tasks"))
                                    .font(PipiTokens.fontCaption)
                                    .foregroundStyle(PipiTokens.textSecondary)
                                Spacer()
                                Button(s.t("新建任务", "New task")) {
                                    newTaskTitle = ""
                                    showNewBoardTaskSheet = true
                                }
                                .font(PipiTokens.fontCaption.weight(.medium))
                                .foregroundStyle(PipiTokens.textPrimary)
                            }
                            .padding(14)
                            .pipiTactileCard(cornerRadius: 16)
                        } else {
                            VStack(spacing: 10) {
                                ForEach(Array(visibleTasks)) { thread in
                                    compactTaskCard(thread)
                                }
                            }
                        }
                    }
                }
                .padding(.horizontal, PipiTokens.spacing16)
                .padding(.vertical, PipiTokens.spacing12)
            }
            .refreshable {
                await store.accountClient.refreshProfile()
                PipiIOSWidgetBridge.syncWidgetsAndLiveActivity(from: store)
                triggerHaptic(.light)
            }
            .background(PipiTokens.bgWindowTray.ignoresSafeArea())
            .navigationTitle(PipiIOSTab.tasks.title(s))
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button {
                        newTaskTitle = ""
                        showNewBoardTaskSheet = true
                        triggerHaptic(.light)
                    } label: {
                        Image(systemName: "plus")
                            .foregroundStyle(PipiTokens.textPrimary)
                    }
                    .accessibilityLabel(s.t("新建任务", "New task"))
                }
            }
        }
    }

    private func globalMetricTile(
        icon: String,
        title: String,
        value: String,
        tint: Color,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 10) {
                HStack {
                    Image(systemName: icon)
                        .font(.system(size: 14, weight: .medium))
                        .foregroundStyle(tint)
                    Spacer()
                    Circle()
                        .fill(tint)
                        .frame(width: 6, height: 6)
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(value)
                        .font(PipiTokens.fontTitle.monospacedDigit())
                        .foregroundStyle(PipiTokens.textPrimary)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                    Text(title)
                        .font(PipiTokens.fontMicro)
                        .foregroundStyle(PipiTokens.textSecondary)
                }
            }
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .pipiTactileCard(cornerRadius: 16)
        }
        .buttonStyle(PipiPressButtonStyle(pressedScale: 0.97))
    }

    private func compactTaskCard(_ thread: PipiBoardThread) -> some View {
        let ownerActor = PipiBoardActorRef(id: "human:ios", name: s.t("我", "Owner"), kind: .human)
        let dotColor: Color = {
            switch thread.status {
            case .claimed: return PipiTokens.soulPrimary
            case .needsYou, .blocked: return PipiTokens.stateWarning
            case .done: return PipiTokens.stateSuccess
            default: return PipiTokens.textMuted
            }
        }()

        return HStack(spacing: 12) {
            Circle().fill(dotColor).frame(width: 7, height: 7)

            VStack(alignment: .leading, spacing: 2) {
                Text(thread.title)
                    .font(PipiTokens.fontSubheadline)
                    .foregroundStyle(PipiTokens.textPrimary)
                    .lineLimit(2)
                if let claim = thread.claim, thread.status == .claimed {
                    Text(s.t("\(claim.actor.name) 执行中", "\(claim.actor.name) working"))
                        .font(PipiTokens.fontMicro)
                        .foregroundStyle(PipiTokens.textMuted)
                }
            }

            Spacer(minLength: 4)

            if thread.status != .done {
                Button {
                    _ = store.completeBoardTask(
                        threadId: thread.id,
                        actor: thread.claim?.actor ?? ownerActor,
                        summary: s.t("已在 iPhone 确认完成。", "Completed from iPhone."),
                        leaseToken: thread.claim?.leaseToken
                    )
                    PipiIOSWidgetBridge.syncWidgetsAndLiveActivity(from: store)
                    triggerHaptic(.success)
                } label: {
                    Image(systemName: "checkmark")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(PipiTokens.textPrimary)
                        .frame(width: 30, height: 30)
                        .background(PipiTokens.bgSurface, in: Circle())
                        .overlay(Circle().strokeBorder(PipiTokens.borderSubtle, lineWidth: 1))
                }
                .buttonStyle(PipiPressButtonStyle(pressedScale: 0.92))
            }
        }
        .padding(14)
        .pipiTactileCard(cornerRadius: 16)
    }

    // MARK: - 4. Tab 3: Minimal Apple-Native Agents Gallery

    private var agentsNavigationTab: some View {
        NavigationStack {
            ScrollView(showsIndicators: false) {
                VStack(spacing: 12) {
                    ForEach(store.personas) { persona in
                        let isSelected = store.activePersona.id == persona.id
                        Button {
                            store.selectPersona(persona.id)
                            isInGroupRoom = false
                            selectedTab = .chat
                            triggerHaptic(.light)
                        } label: {
                            HStack(spacing: 12) {
                                PipiBotPersonaGlyph(persona: persona, size: 42, isSelected: isSelected)

                                VStack(alignment: .leading, spacing: 3) {
                                    HStack(spacing: 6) {
                                        Text(persona.name(lang))
                                            .font(PipiTokens.fontHeadline)
                                            .foregroundStyle(PipiTokens.textPrimary)
                                        if isSelected {
                                            Circle()
                                                .fill(PipiTokens.stateSuccess)
                                                .frame(width: 6, height: 6)
                                        }
                                    }
                                    Text(persona.role(lang))
                                        .font(PipiTokens.fontCaption)
                                        .foregroundStyle(PipiTokens.textSecondary)
                                        .lineLimit(2)
                                }

                                Spacer(minLength: 6)

                                Button {
                                    store.selectPersona(persona.id)
                                    triggerHaptic(.medium)
                                    showVoiceSheet = true
                                } label: {
                                    Image(systemName: "waveform")
                                        .font(.system(size: 14, weight: .medium))
                                        .foregroundStyle(PipiTokens.textPrimary)
                                        .frame(width: 36, height: 36)
                                        .background(PipiTokens.bgSurface, in: Circle())
                                        .overlay(Circle().strokeBorder(PipiTokens.borderSubtle, lineWidth: 1))
                                }
                                .buttonStyle(PipiPressButtonStyle(pressedScale: 0.92))
                                .accessibilityLabel(s.t("语音聊", "Voice"))
                            }
                            .padding(14)
                            .pipiTactileCard(cornerRadius: 16)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(PipiPressButtonStyle(pressedScale: 0.985))
                        .contextMenu {
                            Button {
                                store.selectPersona(persona.id)
                                isInGroupRoom = false
                                selectedTab = .chat
                            } label: {
                                Label(s.t("发消息", "Chat"), systemImage: "bubble.left")
                            }
                            Button {
                                store.selectPersona(persona.id)
                                showVoiceSheet = true
                            } label: {
                                Label(s.t("语音对话", "Voice chat"), systemImage: "waveform")
                            }
                        }
                    }
                }
                .padding(.horizontal, PipiTokens.spacing16)
                .padding(.vertical, PipiTokens.spacing12)
            }
            .background(PipiTokens.bgWindowTray.ignoresSafeArea())
            .navigationTitle(PipiIOSTab.bots.title(s))
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button {
                        showAddBotSheet = true
                        triggerHaptic(.light)
                    } label: {
                        Image(systemName: "plus")
                            .foregroundStyle(PipiTokens.textPrimary)
                    }
                    .accessibilityLabel(s.newBot)
                }
            }
        }
    }

    // MARK: - 5. Tab 4: Apple-Native .insetGrouped Settings (Exact Parity with Slimmed macOS)

    private var settingsNavigationTab: some View {
        NavigationStack {
            Form {
                // 1. Account & Multi-Device Sync
                Section(s.t("账号与设备", "Account & Devices")) {
                    Button {
                        showFleetSheet = true
                        triggerHaptic(.light)
                    } label: {
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(store.accountClient.currentUser?.email ?? store.accountClient.currentUser?.displayName ?? s.t("登录 PiPiBot 账号", "Sign in to PiPiBot"))
                                    .font(PipiTokens.fontSubheadline)
                                    .foregroundStyle(PipiTokens.textPrimary)
                                Text(
                                    store.accountClient.isSignedIn
                                        ? s.t("\(onlineDevices.count)/\(store.accountClient.devices.count) 台设备在线", "\(onlineDevices.count)/\(store.accountClient.devices.count) devices online")
                                        : s.t("连接你的 Mac 与云端设备", "Connect your Mac and cloud devices")
                                )
                                .font(PipiTokens.fontCaption)
                                .foregroundStyle(PipiTokens.textSecondary)
                            }
                            Spacer()
                            Image(systemName: "chevron.right")
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle(PipiTokens.textMuted)
                        }
                    }
                }

                // 2. AI Model
                Section(s.t("AI 模型", "AI Model")) {
                    Button {
                        showAddModelSheet = true
                        triggerHaptic(.light)
                    } label: {
                        HStack {
                            Text(s.t("默认模型", "Default Model"))
                                .foregroundStyle(PipiTokens.textPrimary)
                            Spacer()
                            Text(store.hasConfiguredEngine ? store.activeEngineDisplayLabel() : s.t("未配置", "Not configured"))
                                .font(PipiTokens.fontCaption)
                                .foregroundStyle(PipiTokens.textSecondary)
                                .lineLimit(1)
                            Image(systemName: "chevron.right")
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle(PipiTokens.textMuted)
                        }
                    }
                }

                // 3. Appearance & Language
                Section(s.t("外观与语言", "Appearance & Language")) {
                    Picker(s.appearanceSectionTitle, selection: Binding(
                        get: { store.themeMode },
                        set: { store.setThemeMode($0) }
                    )) {
                        ForEach(PipiThemeMode.allCases) { mode in
                            Text(mode.localizedLabel(lang)).tag(mode)
                        }
                    }

                    Picker(s.languageSectionTitle, selection: Binding(
                        get: { store.language },
                        set: { store.setLanguage($0) }
                    )) {
                        ForEach(PipiAppLanguage.allCases) { option in
                            Text(option.displayName(in: lang)).tag(option)
                        }
                    }
                }

                // 4. Dynamic Island, Lock Screen & Home Screen Widgets
                Section {
                    Toggle(s.t("执行任务时自动展示灵动岛", "Auto-show Dynamic Island"), isOn: Binding(
                        get: { liveActivityCoordinator.autoShowOnActivity },
                        set: { liveActivityCoordinator.autoShowOnActivity = $0 }
                    ))

                    Button {
                        let snap = PipiIOSWidgetBridge.sharedWidgetSnapshot(from: store)
                        liveActivityCoordinator.togglePinned(
                            snapshot: snap,
                            accountLabel: store.accountClient.currentUser?.displayName ?? "PiPiBot"
                        )
                        triggerHaptic(.medium)
                    } label: {
                        HStack {
                            Text(liveActivityCoordinator.isActive ? s.t("关闭当前灵动岛", "End Live Activity") : s.t("立即固定到灵动岛与锁屏", "Pin to Dynamic Island"))
                                .foregroundStyle(PipiTokens.textPrimary)
                            Spacer()
                            Circle()
                                .fill(liveActivityCoordinator.isActive ? PipiTokens.stateSuccess : PipiTokens.textMuted)
                                .frame(width: 7, height: 7)
                        }
                    }
                } header: {
                    Text(s.t("灵动岛与小组件", "Dynamic Island & Widgets"))
                } footer: {
                    Text(s.t("长按主屏幕或锁屏即可添加 PiPiBot 桌面与锁屏小组件，随时一屏查看在线设备与待确认事项。", "Long-press your Home Screen or Lock Screen to add PiPiBot widgets for instant status."))
                }

                // 5. Privacy & Data
                Section(s.t("隐私与数据", "Privacy & Data")) {
                    Toggle(s.memoryEnabledTitle, isOn: Binding(
                        get: { store.memoryEnabled },
                        set: {
                            store.memoryEnabled = $0
                            store.saveResidentState()
                        }
                    ))

                    TextField(
                        s.t("个人背景与偏好（供助手参考）", "Personal preferences"),
                        text: Binding(
                            get: { store.personalProfileNote },
                            set: { store.setPersonalProfileNote($0) }
                        ),
                        axis: .vertical
                    )
                    .lineLimit(2...4)

                    Button(s.clearAllChatsTitle, role: .destructive) {
                        showClearChatsConfirm = true
                    }
                }
            }
            #if os(iOS)
            .listStyle(.insetGrouped)
            #endif
            .navigationTitle(PipiIOSTab.settings.title(s))
            .confirmationDialog(s.clearAllChatsConfirmTitle, isPresented: $showClearChatsConfirm, titleVisibility: .visible) {
                Button(s.clearNow, role: .destructive) {
                    store.clearAllConversations()
                    triggerHaptic(.success)
                }
                Button(s.cancel, role: .cancel) {}
            }
        }
    }

    // MARK: - 6. Serene First-Launch Onboarding

    private var iosOnboardingView: some View {
        ScrollView(showsIndicators: false) {
            VStack(spacing: PipiTokens.spacing24) {
                Spacer(minLength: 44)

                PipiAvatarView(engine: store.avatarEngine, size: 100, accentOverride: activeAccent)

                VStack(spacing: 8) {
                    Text(s.onboardingWelcomeTitle)
                        .font(PipiTokens.fontHero)
                        .foregroundStyle(PipiTokens.textPrimary)
                    Text(s.t("常驻你设备的私人 AI 伙伴，随时对话、语音、控制多端设备。", "Your private AI companion for chat, voice, and multi-device control."))
                        .font(PipiTokens.fontBody)
                        .foregroundStyle(PipiTokens.textSecondary)
                        .multilineTextAlignment(.center)
                }

                VStack(alignment: .leading, spacing: PipiTokens.spacing12) {
                    iosModelFormFields
                }
                .padding(PipiTokens.spacing20)
                .pipiTactileCard(cornerRadius: 20)

                VStack(spacing: 12) {
                    Button {
                        let cfg = PipiLLMProviderConfig(
                            name: modelPreset.displayName,
                            kind: modelPreset,
                            baseURL: modelBaseURL,
                            apiKey: modelApiKey,
                            modelId: modelId.isEmpty ? modelPreset.defaultModelId : modelId
                        )
                        if cfg.isReady {
                            store.upsertLLMProvider(cfg, setAsDefault: true)
                        }
                        store.completeOnboarding()
                        triggerHaptic(.success)
                    } label: {
                        Text(s.onboardingStartChatting)
                            .font(PipiTokens.fontSubheadline.weight(.medium))
                            .foregroundStyle(PipiTokens.textInverse)
                            .frame(maxWidth: .infinity)
                            .frame(height: 50)
                            .background(PipiTokens.soulPrimary, in: Capsule())
                    }
                    .buttonStyle(PipiPressButtonStyle(pressedScale: 0.97))

                    Button(s.skipForNow) {
                        store.completeOnboarding()
                        triggerHaptic(.light)
                    }
                    .buttonStyle(.plain)
                    .font(PipiTokens.fontCaption)
                    .foregroundStyle(PipiTokens.textMuted)
                }
            }
            .padding(.horizontal, PipiTokens.spacing24)
            .padding(.bottom, PipiTokens.spacing32)
        }
        .background(PipiTokens.bgCanvas.ignoresSafeArea())
    }

    // MARK: - 7. Clean Native Sheets

    private var iosAddModelSheet: some View {
        NavigationStack {
            Form {
                Section(s.t("模型服务", "Provider")) {
                    Picker(s.providerPreset, selection: $modelPreset) {
                        ForEach(PipiLLMProviderKind.allCases) { kind in
                            Text(kind.localizedName(lang)).tag(kind)
                        }
                    }
                    .onChange(of: modelPreset) { _, next in
                        modelBaseURL = next.defaultBaseURL
                        modelId = next.defaultModelId
                    }

                    SecureField(s.apiKeyPlaceholder, text: $modelApiKey)
                    TextField(s.modelNameLabel, text: $modelId)
                        .autocorrectionDisabled()
                    TextField(s.baseUrlLabel, text: $modelBaseURL)
                        .autocorrectionDisabled()
                }
            }
            .navigationTitle(s.addModelProvider)
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(s.cancel) { showAddModelSheet = false }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(s.save) {
                        let cfg = PipiLLMProviderConfig(
                            name: modelPreset.displayName,
                            kind: modelPreset,
                            baseURL: modelBaseURL,
                            apiKey: modelApiKey,
                            modelId: modelId.isEmpty ? modelPreset.defaultModelId : modelId
                        )
                        if cfg.isReady {
                            store.upsertLLMProvider(cfg, setAsDefault: true)
                            triggerHaptic(.success)
                            showAddModelSheet = false
                        }
                    }
                    .disabled(modelApiKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
        }
    }

    private var threadsAndRoomsSheet: some View {
        NavigationStack {
            List {
                Section(s.t("最近对话", "Recent Chats")) {
                    ForEach(store.conversations.filter { !$0.isArchived }.sorted { $0.updatedAt > $1.updatedAt }.prefix(14)) { conv in
                        let selected = !isInGroupRoom && conv.id == store.activeConversationId
                        Button {
                            store.selectConversation(conv.id)
                            isInGroupRoom = false
                            showThreadsDrawer = false
                            triggerHaptic(.light)
                        } label: {
                            HStack {
                                Text(conv.title)
                                    .foregroundStyle(PipiTokens.textPrimary)
                                    .lineLimit(1)
                                Spacer()
                                if selected {
                                    Image(systemName: "checkmark")
                                        .foregroundStyle(PipiTokens.textPrimary)
                                }
                            }
                        }
                    }
                }

                if !store.sortedGroupChats.isEmpty {
                    Section(s.t("多助手协作群", "Team Rooms")) {
                        ForEach(store.sortedGroupChats.prefix(6)) { grp in
                            let selected = isInGroupRoom && activeGroup?.id == grp.id
                            Button {
                                store.selectGroupChat(grp.id)
                                isInGroupRoom = true
                                showThreadsDrawer = false
                                triggerHaptic(.light)
                            } label: {
                                HStack {
                                    Label(grp.title, systemImage: "person.2")
                                        .foregroundStyle(PipiTokens.textPrimary)
                                    Spacer()
                                    if selected {
                                        Image(systemName: "checkmark")
                                            .foregroundStyle(PipiTokens.textPrimary)
                                    }
                                }
                            }
                        }
                    }
                }
            }
            .navigationTitle(s.t("对话记录", "Conversations"))
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button {
                        isInGroupRoom = false
                        _ = store.createConversation(for: store.activePersona.id, activate: true)
                        showThreadsDrawer = false
                        triggerHaptic(.light)
                    } label: {
                        Image(systemName: "square.and.pencil")
                    }
                }
            }
        }
    }

    private var botSwitcherSheet: some View {
        NavigationStack {
            List(store.personas) { persona in
                let selected = store.activePersona.id == persona.id
                Button {
                    store.selectPersona(persona.id)
                    isInGroupRoom = false
                    showBotSwitcher = false
                    triggerHaptic(.light)
                } label: {
                    HStack(spacing: 12) {
                        PipiBotPersonaGlyph(persona: persona, size: 34, isSelected: selected)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(persona.name(lang))
                                .font(PipiTokens.fontSubheadline.weight(.medium))
                                .foregroundStyle(PipiTokens.textPrimary)
                            Text(persona.role(lang))
                                .font(PipiTokens.fontCaption)
                                .foregroundStyle(PipiTokens.textSecondary)
                                .lineLimit(1)
                        }
                        Spacer()
                        if selected {
                            Image(systemName: "checkmark")
                                .foregroundStyle(PipiTokens.textPrimary)
                        }
                    }
                }
            }
            .navigationTitle(s.t("切换智能体", "Switch Agent"))
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
        }
    }

    private var newBoardTaskSheet: some View {
        NavigationStack {
            Form {
                Section(s.t("任务内容", "Task Goal")) {
                    TextField(s.t("交给助手完成什么事？", "What should your assistant do?"), text: $newTaskTitle, axis: .vertical)
                        .lineLimit(3...6)
                }
            }
            .navigationTitle(s.t("新建任务", "New Task"))
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(s.cancel) { showNewBoardTaskSheet = false }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(s.t("发布", "Post")) {
                        let clean = newTaskTitle.trimmingCharacters(in: .whitespacesAndNewlines)
                        guard !clean.isEmpty else { return }
                        _ = store.createBoardThread(
                            channelSlug: "inbox",
                            title: clean,
                            kind: .task,
                            priority: .normal,
                            author: PipiBoardActorRef(id: "human:ios", name: s.t("我", "Owner"), kind: .human)
                        )
                        newTaskTitle = ""
                        selectedTab = .tasks
                        showNewBoardTaskSheet = false
                        PipiIOSWidgetBridge.syncWidgetsAndLiveActivity(from: store)
                        triggerHaptic(.success)
                    }
                    .disabled(newTaskTitle.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
        }
    }

    private var addBotCatalogSheet: some View {
        NavigationStack {
            List {
                Section {
                    Button {
                        _ = store.openBotArchitectSession()
                        isInGroupRoom = false
                        selectedTab = .chat
                        showAddBotSheet = false
                        triggerHaptic(.success)
                    } label: {
                        HStack {
                            VStack(alignment: .leading, spacing: 3) {
                                Text(s.t("对话定制专属助手", "Create custom agent"))
                                    .font(PipiTokens.fontSubheadline.weight(.semibold))
                                    .foregroundStyle(PipiTokens.textPrimary)
                                Text(s.t("聊几句你的目标，自动装配角色与规则", "Describe your goal and auto-configure"))
                                    .font(PipiTokens.fontCaption)
                                    .foregroundStyle(PipiTokens.textSecondary)
                            }
                            Spacer()
                            Image(systemName: "arrow.up.right")
                                .foregroundStyle(PipiTokens.textMuted)
                        }
                    }
                }

                Section(s.t("精选智能体", "Featured Agents")) {
                    ForEach(PipiBotMarketplaceCatalog.curatedBots) { item in
                        let installed = store.personas.contains(where: { $0.id == item.id })
                        HStack(spacing: 12) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(item.name(lang))
                                    .font(PipiTokens.fontSubheadline.weight(.medium))
                                    .foregroundStyle(PipiTokens.textPrimary)
                                Text(item.tagline(lang))
                                    .font(PipiTokens.fontCaption)
                                    .foregroundStyle(PipiTokens.textSecondary)
                                    .lineLimit(2)
                            }
                            Spacer()
                            Button(installed ? s.t("打开", "Open") : s.t("添加", "Add")) {
                                let bot = store.installMarketplaceBot(item)
                                store.selectPersona(bot.id)
                                isInGroupRoom = false
                                selectedTab = .chat
                                showAddBotSheet = false
                                triggerHaptic(.success)
                            }
                            .buttonStyle(.bordered)
                        }
                    }
                }
            }
            .navigationTitle(s.newBot)
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(s.close) { showAddBotSheet = false }
                }
            }
        }
    }

    // MARK: - Helpers

    private var iosModelFormFields: some View {
        VStack(alignment: .leading, spacing: PipiTokens.spacing12) {
            Picker(s.providerPreset, selection: $modelPreset) {
                ForEach(PipiLLMProviderKind.allCases) { kind in
                    Text(kind.localizedName(lang)).tag(kind)
                }
            }
            .onChange(of: modelPreset) { _, next in
                modelBaseURL = next.defaultBaseURL
                modelId = next.defaultModelId
            }

            SecureField(s.apiKeyPlaceholder, text: $modelApiKey)
                .textFieldStyle(.plain)
                .padding(PipiTokens.spacing12)
                .background(PipiTokens.bgSurface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))

            TextField(s.modelNameLabel, text: $modelId)
                .textFieldStyle(.plain)
                .padding(PipiTokens.spacing12)
                .background(PipiTokens.bgSurface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))

            TextField(s.baseUrlLabel, text: $modelBaseURL)
                .textFieldStyle(.plain)
                .font(PipiTokens.fontMono)
                .padding(PipiTokens.spacing12)
                .background(PipiTokens.bgSurface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        }
    }

    private func deviceIcon(for platform: String) -> String {
        let lower = platform.lowercased()
        if lower.contains("mac") || lower.contains("darwin") { return "laptopcomputer" }
        if lower.contains("ios") || lower.contains("iphone") { return "iphone" }
        if lower.contains("ipad") { return "ipad" }
        if lower.contains("linux") || lower.contains("cloud") { return "server.rack" }
        return "desktopcomputer"
    }

    private var timeOfDayGreeting: String {
        let hour = Calendar.current.component(.hour, from: Date())
        switch hour {
        case 5..<12: return s.t("早安", "Good morning")
        case 12..<18: return s.t("下午好", "Good afternoon")
        default: return s.t("晚上好", "Good evening")
        }
    }

    private func copyToPasteboard(_ text: String) {
        #if os(iOS)
        UIPasteboard.general.string = text
        #endif
    }

    public enum HapticKind: Sendable {
        case light
        case medium
        case success
    }

    private func triggerHaptic(_ kind: HapticKind) {
        #if os(iOS)
        switch kind {
        case .light:
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
        case .medium:
            UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        case .success:
            UINotificationFeedbackGenerator().notificationOccurred(.success)
        }
        #else
        _ = kind
        #endif
    }
}
