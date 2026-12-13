import SwiftUI
import PipiBotKit

#if os(macOS)
import AppKit
#endif

public enum PipiSettingsTab: String, CaseIterable, Identifiable, Sendable {
    case general
    case aiEngine
    case skillsMCP
    case remoteAccess
    case memoryPrivacy
    case permissionsControl

    public var id: String { rawValue }

    public var iconName: String {
        switch self {
        case .general: return "gearshape"
        case .aiEngine: return "cpu"
        case .skillsMCP: return "puzzlepiece.extension"
        case .remoteAccess: return "iphone.radiowaves.left.and.right"
        case .memoryPrivacy: return "lock.shield"
        case .permissionsControl: return "hand.raised.app"
        }
    }

    public func title(_ s: PipiStrings) -> String {
        switch self {
        case .general: return s.t("通用", "General")
        case .aiEngine: return s.t("AI 模型", "AI Models")
        case .skillsMCP: return s.t("技能与 MCP", "Skills & MCP")
        case .remoteAccess: return s.t("连接与设备", "Connections")
        case .memoryPrivacy: return s.t("隐私与数据", "Privacy & Data")
        case .permissionsControl: return s.t("系统权限", "Permissions")
        }
    }
}

public struct PipiSettingsView: View {
    @Bindable public var store: PipiAppStore
    @State public var selectedTab: PipiSettingsTab
    public var onClose: (() -> Void)?
    public var onToggleQuickBar: () -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.pipiTextScale) private var textScale

    // Add / Edit Model Provider Form
    @State private var showModelEditor = false
    @State private var editingModelId: String?
    @State private var formPreset: PipiLLMProviderKind = .openai
    @State private var formName: String = "OpenAI"
    @State private var formApiKey: String = ""
    @State private var formBaseURL: String = PipiLLMProviderKind.openai.defaultBaseURL
    @State private var formModelId: String = PipiLLMProviderKind.openai.defaultModelId
    @State private var formTemp: Double = 0.7
    @State private var testingProviderId: String?
    @State private var testFeedback: [String: (ok: Bool, message: String)] = [:]

    // Destructive confirmations & secondary drawers
    @State private var showClearAllChatsConfirmation = false
    @State private var clearedBanner = false
    @State private var showAboutSheet = false
    @State private var isVersionFooterHovered = false
    @State private var showCustomSkillImport = false
    @State private var showCloudHostDrawer = false
    @State private var showGuardrailDrawer = false
    @State private var showPermissionDiagnostics = false

    // Account, Skill, Cloud Host & Permission test drafts
    @State private var accountEmailDraft = ""
    @State private var accountOtpDraft = ""
    @State private var accountOtpSent = false
    @State private var accountFeedback: String? = nil
    @State private var communitySkillSourceDraft = ""
    @State private var cloudBrigadeURLDraft = ""
    @State private var cloudBrigadeTokenDraft = ""
    @State private var cloudBrigadeSyncing = false
    @State private var copiedCloudDeployCmd = false
    @State private var macTestFeedback: String? = nil

    public init(
        store: PipiAppStore,
        initialTab: PipiSettingsTab = .general,
        onClose: (() -> Void)? = nil,
        onToggleQuickBar: @escaping () -> Void = {}
    ) {
        self.store = store
        self._selectedTab = State(initialValue: initialTab)
        self.onClose = onClose
        self.onToggleQuickBar = onToggleQuickBar
    }

    private var s: PipiStrings { store.strings }
    private var lang: PipiResolvedLanguage { store.resolvedLanguage }

    private var visibleTabs: [PipiSettingsTab] {
        var base: [PipiSettingsTab] = [.general, .aiEngine, .skillsMCP, .remoteAccess, .memoryPrivacy]
        if store.isDeveloperModeEnabled || selectedTab == .permissionsControl {
            base.append(.permissionsControl)
        }
        return base
    }

    public var body: some View {
        let _ = textScale
        HStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: PipiTokens.spacing8) {
                    PipiBotLogoMark(size: 20)
                    Text(s.settings)
                        .font(PipiTokens.fontHeadline)
                        .foregroundStyle(PipiTokens.textPrimary)
                }
                .padding(.horizontal, PipiTokens.spacing8)
                .padding(.top, PipiTokens.spacing20)
                .padding(.bottom, PipiTokens.spacing12)

                ForEach(visibleTabs) { tab in
                    let isSelected = selectedTab == tab
                    Button {
                        selectedTab = tab
                    } label: {
                        HStack(spacing: PipiTokens.spacing8) {
                            Image(systemName: tab.iconName)
                                .font(.system(size: 13, weight: .medium))
                                .foregroundStyle(isSelected ? PipiTokens.textPrimary : PipiTokens.textSecondary)
                                .frame(width: 18)
                            Text(tab.title(s))
                                .font(PipiTokens.fontSubheadline.weight(isSelected ? .medium : .regular))
                                .foregroundStyle(isSelected ? PipiTokens.textPrimary : PipiTokens.textSecondary)
                            Spacer()
                        }
                        .padding(.horizontal, PipiTokens.spacing8)
                        .frame(height: 36)
                        .background(
                            RoundedRectangle(cornerRadius: PipiTokens.radiusItem, style: .continuous)
                                .fill(isSelected ? PipiTokens.bgElevated : Color.clear)
                        )
                        .overlay(
                            RoundedRectangle(cornerRadius: PipiTokens.radiusItem, style: .continuous)
                                .strokeBorder(isSelected ? PipiTokens.borderSubtle : Color.clear, lineWidth: 1)
                        )
                        .shadow(color: isSelected ? PipiTokens.subtleShadow.opacity(0.65) : Color.clear, radius: 2, y: 1)
                        .contentShape(Rectangle())
                        .animation(PipiMotion.adaptive(PipiMotion.snappy, reduceMotion: reduceMotion), value: selectedTab)
                    }
                    .buttonStyle(PipiPressButtonStyle(pressedScale: 0.985))
                }

                Spacer()

                HStack(spacing: PipiTokens.spacing8) {
                    Image(systemName: "wrench.and.screwdriver")
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(PipiTokens.textMuted)
                    Text(s.t("开发者模式", "Developer Mode"))
                        .font(PipiTokens.fontCaption)
                        .foregroundStyle(PipiTokens.textSecondary)
                    Spacer(minLength: 4)
                    Toggle("", isOn: Binding(
                        get: { store.isDeveloperModeEnabled },
                        set: { enabled in
                            store.setDeveloperModeEnabled(enabled)
                            if !enabled && selectedTab == .permissionsControl {
                                selectedTab = .general
                            }
                        }
                    ))
                    .labelsHidden()
                    .toggleStyle(.switch)
                    .controlSize(.mini)
                }
                .padding(.horizontal, PipiTokens.spacing8)
                .padding(.vertical, 6)

                Button {
                    showAboutSheet = true
                } label: {
                    HStack(spacing: PipiTokens.spacing8) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(s.appName)
                                .font(PipiTokens.fontCaption.weight(.semibold))
                                .foregroundStyle(PipiTokens.textPrimary)
                            Text("\(s.versionLabel) \(store.appDisplayVersion)")
                                .font(PipiTokens.fontMonoSmall)
                                .foregroundStyle(PipiTokens.textMuted)
                        }
                        Spacer(minLength: 4)
                        Image(systemName: "info.circle")
                            .font(.system(size: 12, weight: .medium))
                            .foregroundStyle(isVersionFooterHovered ? PipiTokens.textPrimary : PipiTokens.textMuted)
                    }
                    .padding(.horizontal, PipiTokens.spacing8)
                    .padding(.vertical, 7)
                    .background(
                        RoundedRectangle(cornerRadius: PipiTokens.radiusSM, style: .continuous)
                            .fill(isVersionFooterHovered ? PipiTokens.bgSurfaceHover : Color.clear)
                    )
                    .contentShape(Rectangle())
                }
                .buttonStyle(PipiPressButtonStyle(pressedScale: 0.985))
                .onHover { isVersionFooterHovered = $0 }
                .help(s.aboutTitle)
                .padding(.bottom, PipiTokens.spacing16)
            }
            .padding(.horizontal, PipiTokens.spacing12)
            .frame(width: 204)
            .pipiStructuralMaterial()

            Rectangle()
                .fill(PipiTokens.borderSubtle)
                .frame(width: 1)

            VStack(spacing: 0) {
                HStack {
                    Text(selectedTab.title(s))
                        .font(PipiTokens.fontTitle)
                        .tracking(PipiTokens.trackingTitle)
                        .foregroundStyle(PipiTokens.textPrimary)
                    Spacer()
                    if let onClose {
                        PipiGhostIconButton(
                            systemImage: "xmark",
                            size: 28,
                            iconSize: 12,
                            cornerRadius: PipiTokens.radiusPill,
                            accessibilityLabel: s.close,
                            action: onClose
                        )
                    }
                }
                .padding(.horizontal, PipiTokens.spacing24)
                .padding(.vertical, PipiTokens.spacing16)
                .background(PipiTokens.bgCanvas)

                Rectangle()
                    .fill(PipiTokens.borderSubtle)
                    .frame(height: 1)

                ScrollView(showsIndicators: false) {
                    VStack(alignment: .leading, spacing: PipiTokens.spacing24) {
                        switch selectedTab {
                        case .general:
                            generalTab
                        case .aiEngine:
                            aiEngineTab
                        case .skillsMCP:
                            skillsMCPTab
                        case .remoteAccess:
                            remoteAccessTab
                        case .memoryPrivacy:
                            memoryPrivacyTab
                        case .permissionsControl:
                            permissionsControlTab
                        }
                    }
                    .frame(maxWidth: 640, alignment: .leading)
                    .padding(PipiTokens.spacing24)
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .pipiHideScrollbars()
                .background(PipiTokens.bgCanvas)
            }
        }
        .preferredColorScheme(store.themeMode.colorSchemeOverride)
        .sheet(isPresented: $showModelEditor) {
            modelEditorSheet
                .frame(minWidth: 500, minHeight: 460)
        }
        .sheet(isPresented: $showAboutSheet) {
            PipiAboutSheetView(
                store: store,
                onClose: { showAboutSheet = false }
            )
            .environment(\.pipiTextScale, store.uiZoomScale)
            .frame(minWidth: 580, minHeight: 560)
        }
    }

    // MARK: - 1. General Tab (Appearance & Updates only)

    private var generalTab: some View {
        VStack(alignment: .leading, spacing: PipiTokens.spacing20) {
            settingsGroup(title: s.t("外观与语言", "Appearance & Language")) {
                HStack {
                    Text(s.languageSectionTitle)
                        .font(PipiTokens.fontSubheadline.weight(.medium))
                        .foregroundStyle(PipiTokens.textPrimary)
                    Spacer(minLength: PipiTokens.spacing12)
                    PipiSelectMenu(
                        options: PipiAppLanguage.allCases,
                        selection: Binding(
                            get: { store.language },
                            set: { store.setLanguage($0) }
                        ),
                        width: 156
                    ) { option in
                        option.displayName(in: lang)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)

                settingsRowDivider

                HStack {
                    Text(s.appearanceSectionTitle)
                        .font(PipiTokens.fontSubheadline.weight(.medium))
                        .foregroundStyle(PipiTokens.textPrimary)
                    Spacer(minLength: PipiTokens.spacing12)
                    PipiSegmentedControl(
                        options: PipiThemeMode.allCases,
                        selection: Binding(
                            get: { store.themeMode },
                            set: { store.setThemeMode($0) }
                        )
                    ) { mode in
                        mode.localizedLabel(lang)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)

                settingsRowDivider

                HStack {
                    Text(s.zoomSectionTitle)
                        .font(PipiTokens.fontSubheadline.weight(.medium))
                        .foregroundStyle(PipiTokens.textPrimary)
                    Spacer(minLength: PipiTokens.spacing12)
                    HStack(spacing: PipiTokens.spacing8) {
                        Button {
                            store.zoomOut()
                        } label: {
                            Image(systemName: "minus")
                                .font(.system(size: 11, weight: .bold))
                                .foregroundStyle(PipiTokens.textPrimary)
                                .frame(width: 28, height: 28)
                                .background(PipiTokens.buttonSecondaryBg)
                                .overlay(
                                    RoundedRectangle(cornerRadius: PipiTokens.radiusSM, style: .continuous)
                                        .strokeBorder(PipiTokens.composerBorder, lineWidth: 1)
                                )
                                .clipShape(RoundedRectangle(cornerRadius: PipiTokens.radiusSM, style: .continuous))
                        }
                        .buttonStyle(PipiPressButtonStyle(pressedScale: 0.92))
                        .disabled(store.uiZoomScale <= PipiAppStore.minZoomScale + 0.001)
                        .accessibilityLabel(s.zoomOut)

                        Button {
                            store.resetZoom()
                        } label: {
                            Text(store.uiZoomPercentLabel)
                                .font(PipiTokens.fontMono.weight(.semibold))
                                .monospacedDigit()
                                .foregroundStyle(PipiTokens.textPrimary)
                                .frame(minWidth: 52, minHeight: 28)
                                .background(PipiTokens.bgInset)
                                .overlay(
                                    RoundedRectangle(cornerRadius: PipiTokens.radiusSM, style: .continuous)
                                        .strokeBorder(PipiTokens.borderSubtle, lineWidth: 1)
                                )
                                .clipShape(RoundedRectangle(cornerRadius: PipiTokens.radiusSM, style: .continuous))
                        }
                        .buttonStyle(PipiPressButtonStyle(pressedScale: 0.96))
                        .help(s.zoomReset)

                        Button {
                            store.zoomIn()
                        } label: {
                            Image(systemName: "plus")
                                .font(.system(size: 11, weight: .bold))
                                .foregroundStyle(PipiTokens.textPrimary)
                                .frame(width: 28, height: 28)
                                .background(PipiTokens.buttonSecondaryBg)
                                .overlay(
                                    RoundedRectangle(cornerRadius: PipiTokens.radiusSM, style: .continuous)
                                        .strokeBorder(PipiTokens.composerBorder, lineWidth: 1)
                                )
                                .clipShape(RoundedRectangle(cornerRadius: PipiTokens.radiusSM, style: .continuous))
                        }
                        .buttonStyle(PipiPressButtonStyle(pressedScale: 0.92))
                        .disabled(store.uiZoomScale >= PipiAppStore.maxZoomScale - 0.001)
                        .accessibilityLabel(s.zoomIn)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
            }

            settingsGroup(title: s.t("版本与更新", "Software Updates")) {
                VStack(alignment: .leading, spacing: PipiTokens.spacing12) {
                    HStack(spacing: PipiTokens.spacing12) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(s.t("当前版本 v\(store.appDisplayVersion)", "Version v\(store.appDisplayVersion)"))
                                .font(PipiTokens.fontSubheadline.weight(.semibold))
                                .foregroundStyle(PipiTokens.textPrimary)
                            Text(softwareUpdateSubtitle)
                                .font(PipiTokens.fontCaption)
                                .foregroundStyle(softwareUpdateSubtitleColor)
                        }
                        Spacer()
                        softwareUpdateActionButton
                    }

                    if case .updateAvailable(let release) = store.updateManager.state,
                       !release.body.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                        Text(release.body.trimmingCharacters(in: .whitespacesAndNewlines))
                            .font(PipiTokens.fontCaption)
                            .foregroundStyle(PipiTokens.textSecondary)
                            .lineLimit(4)
                            .padding(10)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(PipiTokens.bgSurface)
                            .clipShape(RoundedRectangle(cornerRadius: PipiTokens.radiusSM, style: .continuous))
                    } else if case .downloading(_, let progress) = store.updateManager.state {
                        ProgressView(value: progress)
                    }

                    settingsRowDivider

                    HStack {
                        Text(s.t("启动时自动检查更新", "Check for updates on launch"))
                            .font(PipiTokens.fontSubheadline.weight(.medium))
                            .foregroundStyle(PipiTokens.textPrimary)
                        Spacer()
                        Toggle("", isOn: Binding(
                            get: { store.autoCheckUpdatesEnabled },
                            set: { store.setAutoCheckUpdatesEnabled($0) }
                        ))
                        .labelsHidden()
                        .toggleStyle(.switch)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
            }
        }
    }

    // MARK: - 2. AI Models Tab (Streamlined Defaults + Cloud Models)

    private var defaultRoutingSelection: Binding<PipiExecutionTarget> {
        Binding(
            get: {
                switch store.defaultExecutionTarget {
                case .llm(let pid):
                    if store.readyLLMProviders.contains(where: { $0.id == pid }) {
                        return .llm(providerId: pid)
                    }
                    return .auto
                case .auto, .localAgent:
                    return .auto
                }
            },
            set: { store.setDefaultExecutionTarget($0) }
        )
    }

    private var defaultRoutingDisplayName: String {
        switch defaultRoutingSelection.wrappedValue {
        case .auto, .localAgent:
            return s.t("自动选择", "Automatic")
        case .llm(let pid):
            if let cfg = store.readyLLMProviders.first(where: { $0.id == pid }) {
                return "\(cfg.name) · \(cfg.modelId)"
            }
            return s.t("自动选择", "Automatic")
        }
    }

    private var aiEngineTab: some View {
        VStack(alignment: .leading, spacing: PipiTokens.spacing20) {
            settingsGroup(title: s.t("默认设置", "Defaults")) {
                HStack {
                    Text(s.t("默认模型", "Default Model"))
                        .font(PipiTokens.fontSubheadline.weight(.medium))
                        .foregroundStyle(PipiTokens.textPrimary)
                    Spacer(minLength: PipiTokens.spacing12)
                    Menu {
                        Button {
                            defaultRoutingSelection.wrappedValue = .auto
                        } label: {
                            if defaultRoutingSelection.wrappedValue == .auto {
                                Label(s.t("自动选择", "Automatic"), systemImage: "checkmark")
                            } else {
                                Text(s.t("自动选择", "Automatic"))
                            }
                        }
                        if !store.readyLLMProviders.isEmpty {
                            Divider()
                            ForEach(store.readyLLMProviders) { cfg in
                                let target = PipiExecutionTarget.llm(providerId: cfg.id)
                                Button {
                                    defaultRoutingSelection.wrappedValue = target
                                } label: {
                                    if defaultRoutingSelection.wrappedValue == target {
                                        Label("\(cfg.name) · \(cfg.modelId)", systemImage: "checkmark")
                                    } else {
                                        Text("\(cfg.name) · \(cfg.modelId)")
                                    }
                                }
                            }
                        }
                    } label: {
                        HStack(spacing: PipiTokens.spacing8) {
                            Text(defaultRoutingDisplayName)
                                .font(PipiTokens.fontCaption.weight(.medium))
                                .foregroundStyle(PipiTokens.textPrimary)
                                .lineLimit(1)
                                .truncationMode(.tail)
                            Spacer(minLength: 4)
                            Image(systemName: "chevron.up.chevron.down")
                                .font(.system(size: 9.5, weight: .semibold))
                                .foregroundStyle(PipiTokens.textMuted)
                        }
                        .padding(.horizontal, 10)
                        .frame(width: 216, height: 32)
                        .background(PipiTokens.buttonSecondaryBg)
                        .overlay(
                            RoundedRectangle(cornerRadius: PipiTokens.radiusSM, style: .continuous)
                                .strokeBorder(PipiTokens.composerBorder, lineWidth: 1)
                        )
                        .clipShape(RoundedRectangle(cornerRadius: PipiTokens.radiusSM, style: .continuous))
                    }
                    .pipiPlainMenu()
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)

                #if os(macOS)
                settingsRowDivider

                HStack(spacing: PipiTokens.spacing12) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(s.workspaceDirectory)
                            .font(PipiTokens.fontSubheadline.weight(.medium))
                            .foregroundStyle(PipiTokens.textPrimary)
                        Text(store.workspaceDirectory)
                            .font(PipiTokens.fontMonoSmall)
                            .foregroundStyle(PipiTokens.textSecondary)
                            .lineLimit(1)
                            .truncationMode(.middle)
                    }
                    Spacer(minLength: PipiTokens.spacing12)
                    PipiActionButton(s.t("更改", "Change"), systemImage: "folder", tone: .secondary, density: .desktopCompact) {
                        chooseWorkspaceFolder()
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
                #endif
            }

            settingsGroup(
                title: s.t("模型配置", "Model Providers"),
                trailing: {
                    PipiActionButton(s.t("添加模型", "Add Model"), systemImage: "plus", tone: .primary, density: .desktopCompact) {
                        openNewModelEditor()
                    }
                }
            ) {
                if store.llmProviders.isEmpty {
                    HStack(spacing: PipiTokens.spacing12) {
                        Text(s.t("添加模型 API 后即可开始对话。", "Add a model API key to start chatting."))
                            .font(PipiTokens.fontCaption)
                            .foregroundStyle(PipiTokens.textSecondary)
                        Spacer()
                        PipiActionButton(s.t("立即添加", "Add"), tone: .secondary, density: .desktopCompact) {
                            openNewModelEditor()
                        }
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 14)
                } else {
                    ForEach(Array(store.llmProviders.enumerated()), id: \.element.id) { idx, cfg in
                        if idx > 0 {
                            settingsRowDivider
                        }

                        let isDefault = store.defaultLLMProviderId == cfg.id
                        let fb = testFeedback[cfg.id]

                        VStack(alignment: .leading, spacing: PipiTokens.spacing8) {
                            HStack(spacing: PipiTokens.spacing12) {
                                VStack(alignment: .leading, spacing: 2) {
                                    HStack(spacing: 6) {
                                        Text("\(cfg.name) · \(cfg.modelId)")
                                            .font(PipiTokens.fontSubheadline.weight(.semibold))
                                            .foregroundStyle(PipiTokens.textPrimary)
                                            .lineLimit(1)

                                        if isDefault {
                                            Text(s.defaultEngine)
                                                .font(PipiTokens.fontMicro)
                                                .foregroundStyle(PipiTokens.textPrimary)
                                                .padding(.horizontal, 6)
                                                .padding(.vertical, 1.5)
                                                .background(PipiTokens.bgSurfaceHover)
                                                .clipShape(Capsule())
                                        }
                                    }

                                    Text("\(cfg.kind.localizedName(lang)) · \(cfg.baseURL)")
                                        .font(PipiTokens.fontMonoSmall)
                                        .foregroundStyle(PipiTokens.textMuted)
                                        .lineLimit(1)
                                        .truncationMode(.middle)
                                }

                                Spacer(minLength: PipiTokens.spacing8)

                                PipiActionButton(
                                    testingProviderId == cfg.id ? s.testingConnection : s.t("测试", "Test"),
                                    systemImage: "bolt.horizontal.circle",
                                    tone: .ghost,
                                    density: .desktopCompact
                                ) {
                                    testProvider(cfg)
                                }

                                Menu {
                                    if !isDefault {
                                        Button {
                                            store.setDefaultLLMProvider(id: cfg.id)
                                        } label: {
                                            Label(s.setAsDefault, systemImage: "star")
                                        }
                                    }

                                    Button {
                                        openEditModelEditor(cfg)
                                    } label: {
                                        Label(s.edit, systemImage: "pencil")
                                    }

                                    Divider()

                                    Button(role: .destructive) {
                                        store.deleteLLMProvider(id: cfg.id)
                                    } label: {
                                        Label(s.delete, systemImage: "trash")
                                    }
                                } label: {
                                    Image(systemName: "ellipsis")
                                        .font(.system(size: 13, weight: .semibold))
                                        .foregroundStyle(PipiTokens.textSecondary)
                                        .frame(width: 30, height: 30)
                                        .background(
                                            RoundedRectangle(cornerRadius: PipiTokens.radiusSM, style: .continuous)
                                                .fill(PipiTokens.buttonSecondaryBg)
                                        )
                                        .overlay(
                                            RoundedRectangle(cornerRadius: PipiTokens.radiusSM, style: .continuous)
                                                .strokeBorder(PipiTokens.composerBorder, lineWidth: 1)
                                        )
                                }
                                .pipiPlainMenu()
                                .fixedSize()
                                .help(s.t("更多操作", "More actions"))
                                .accessibilityLabel(s.t("更多操作", "More actions"))
                            }

                            if let fb {
                                HStack(spacing: 6) {
                                    Image(systemName: fb.ok ? "checkmark.circle.fill" : "exclamationmark.triangle.fill")
                                        .foregroundStyle(fb.ok ? PipiTokens.stateSuccess : PipiTokens.stateError)
                                    Text(fb.message)
                                        .font(PipiTokens.fontCaption)
                                        .foregroundStyle(fb.ok ? PipiTokens.stateSuccess : PipiTokens.stateError)
                                }
                            }
                        }
                        .padding(.horizontal, 16)
                        .padding(.vertical, 12)
                    }
                }
            }
        }
    }

    // MARK: - 3. Skills & MCP Tab

    private var skillsMCPTab: some View {
        VStack(alignment: .leading, spacing: PipiTokens.spacing20) {
            settingsGroup(title: s.t("已安装概览", "Installed")) {
                HStack(spacing: PipiTokens.spacing12) {
                    Text(
                        s.t(
                            "已安装 \(store.ecosystemManager.installedSkills.count) 项技能 · \(store.ecosystemManager.installedMCPServers.count) 项 MCP 工具",
                            "\(store.ecosystemManager.installedSkills.count) Skills · \(store.ecosystemManager.installedMCPServers.count) MCP Tools"
                        )
                    )
                    .font(PipiTokens.fontSubheadline.weight(.medium))
                    .foregroundStyle(PipiTokens.textPrimary)
                    Spacer()
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
            }

            settingsGroup(title: s.t("精选技能与工具", "Featured Skills & Tools")) {
                VStack(spacing: 0) {
                    ForEach(Array(PipiEcosystemCatalogEntry.curated.enumerated()), id: \.element.id) { idx, item in
                        if idx > 0 { settingsRowDivider }
                        let alreadyInstalled = item.kind == .skill
                            ? store.ecosystemManager.installedSkills.contains(where: { $0.id == item.id })
                            : store.ecosystemManager.installedMCPServers.contains(where: { $0.id == item.id })
                        HStack(spacing: PipiTokens.spacing12) {
                            Image(systemName: item.kind == .mcp ? "powerplug" : "book.pages")
                                .font(.system(size: 13, weight: .medium))
                                .foregroundStyle(PipiTokens.textSecondary)
                                .frame(width: 20)
                            VStack(alignment: .leading, spacing: 2) {
                                HStack(spacing: 6) {
                                    Text(item.name)
                                        .font(PipiTokens.fontSubheadline.weight(.medium))
                                        .foregroundStyle(PipiTokens.textPrimary)
                                    Text(item.kind == .mcp ? "MCP" : s.t("技能", "Skill"))
                                        .font(PipiTokens.fontMicro.weight(.medium))
                                        .foregroundStyle(PipiTokens.textSecondary)
                                        .padding(.horizontal, 6)
                                        .padding(.vertical, 1)
                                        .background(PipiTokens.bgSurfaceHover, in: Capsule())
                                }
                                Text(item.description)
                                    .font(PipiTokens.fontCaption)
                                    .foregroundStyle(PipiTokens.textMuted)
                                    .lineLimit(2)
                            }
                            Spacer()
                            PipiActionButton(
                                alreadyInstalled ? s.t("已安装", "Installed") : s.t("安装", "Install"),
                                systemImage: alreadyInstalled ? "checkmark" : "plus",
                                tone: alreadyInstalled ? .ghost : .secondary,
                                density: .desktopCompact
                            ) {
                                guard !alreadyInstalled else { return }
                                Task {
                                    if item.kind == .skill {
                                        _ = await store.installCommunitySkill(source: item.id)
                                    } else {
                                        _ = await store.installCommunityMCP(
                                            id: item.id,
                                            name: item.name,
                                            description: item.description,
                                            transport: .stdio,
                                            command: item.mcpCommand,
                                            args: item.mcpArgs
                                        )
                                    }
                                }
                            }
                        }
                        .padding(.horizontal, 16)
                        .padding(.vertical, 11)
                    }
                }
            }

            settingsDisclosureCard(
                icon: "square.and.arrow.down",
                title: s.t("从链接或本地导入技能", "Import Custom Skill"),
                summary: s.t("粘贴 GitHub 链接、SKILL.md 地址或本地目录", "GitHub repo, SKILL.md URL, or local folder"),
                isExpanded: $showCustomSkillImport
            ) {
                HStack(spacing: PipiTokens.spacing8) {
                    TextField(s.t("GitHub 仓库链接 / SKILL.md URL / 本地路径", "GitHub URL / SKILL.md / local path"), text: $communitySkillSourceDraft)
                        .textFieldStyle(.roundedBorder)
                    PipiActionButton(
                        s.t("导入", "Import"),
                        systemImage: "square.and.arrow.down",
                        tone: .primary,
                        density: .desktopCompact
                    ) {
                        let src = communitySkillSourceDraft.trimmingCharacters(in: .whitespacesAndNewlines)
                        guard !src.isEmpty else { return }
                        communitySkillSourceDraft = ""
                        Task { _ = await store.installCommunitySkill(source: src) }
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
            }
        }
    }

    // MARK: - 4. Connections & Devices Tab (Account + WeChat + Collapsible Cloud Host)

    private var remoteAccessTab: some View {
        VStack(alignment: .leading, spacing: PipiTokens.spacing20) {
            unifiedAccountSection
            wechatILinkRemoteSection
            cloudBrigadeDisclosureSection
        }
    }

    private var unifiedAccountSection: some View {
        let acct = store.accountClient
        return settingsGroup(
            title: s.t("账号与设备", "Account & Devices"),
            trailing: {
                if acct.isSignedIn {
                    HStack(spacing: 6) {
                        #if os(macOS)
                        PipiActionButton(s.t("管理设备", "Manage Devices"), systemImage: "safari", tone: .secondary, density: .desktopCompact) {
                            if let url = URL(string: "\(acct.relayOrigin)/login") {
                                NSWorkspace.shared.open(url)
                            }
                        }
                        #endif
                        PipiActionButton(s.t("退出", "Sign Out"), tone: .ghost, density: .desktopCompact) {
                            Task {
                                await acct.logout()
                                store.e2eeRelayClient.accountAccessToken = nil
                                accountOtpSent = false
                                accountOtpDraft = ""
                            }
                        }
                    }
                }
            }
        ) {
            VStack(alignment: .leading, spacing: PipiTokens.spacing12) {
                if let user = acct.currentUser {
                    HStack(spacing: PipiTokens.spacing8) {
                        Circle()
                            .fill(PipiTokens.stateSuccess)
                            .frame(width: 7, height: 7)
                        Text(user.email ?? user.displayName)
                            .font(PipiTokens.fontSubheadline.weight(.semibold))
                            .foregroundStyle(PipiTokens.textPrimary)
                        Spacer()
                    }

                    if !acct.devices.isEmpty {
                        settingsRowDivider
                        VStack(alignment: .leading, spacing: 6) {
                            Text(s.t("我的设备（\(acct.devices.count)）", "My Devices (\(acct.devices.count))"))
                                .font(PipiTokens.fontCaption.weight(.semibold))
                                .foregroundStyle(PipiTokens.textSecondary)

                            ForEach(acct.devices) { dev in
                                HStack(spacing: 8) {
                                    Circle()
                                        .fill(dev.isOnline ? PipiTokens.stateSuccess : PipiTokens.textMuted)
                                        .frame(width: 6, height: 6)
                                    VStack(alignment: .leading, spacing: 1) {
                                        Text("\(dev.name) · \(dev.platform)")
                                            .font(PipiTokens.fontCaption.weight(.semibold))
                                            .foregroundStyle(PipiTokens.textPrimary)
                                        if !dev.capabilities.isEmpty {
                                            Text(dev.capabilities.joined(separator: " · "))
                                                .font(PipiTokens.fontMicro)
                                                .foregroundStyle(PipiTokens.textMuted)
                                                .lineLimit(1)
                                        }
                                    }
                                    Spacer()
                                    Text(dev.isOnline ? s.t("在线", "Online") : s.t("离线", "Offline"))
                                        .font(PipiTokens.fontMicro.weight(.medium))
                                        .foregroundStyle(dev.isOnline ? PipiTokens.stateSuccess : PipiTokens.textMuted)
                                    PipiActionButton(s.t("移除", "Remove"), tone: .ghost, density: .desktopCompact) {
                                        Task { await acct.removeDevice(id: dev.id) }
                                    }
                                }
                                .padding(.horizontal, 10)
                                .padding(.vertical, 6)
                                .background(PipiTokens.bgSurface)
                                .clipShape(RoundedRectangle(cornerRadius: PipiTokens.radiusSM, style: .continuous))
                            }
                        }
                    }
                } else {
                    HStack(spacing: PipiTokens.spacing8) {
                        TextField(s.t("邮箱地址", "Email address"), text: $accountEmailDraft)
                            .textFieldStyle(.roundedBorder)
                        PipiActionButton(
                            accountOtpSent ? s.t("重发", "Resend") : s.t("获取验证码", "Send Code"),
                            tone: .secondary,
                            density: .desktopCompact
                        ) {
                            Task {
                                let res = await acct.sendEmailOtp(email: accountEmailDraft)
                                accountFeedback = res.message
                                if res.ok { accountOtpSent = true }
                            }
                        }
                    }

                    if accountOtpSent {
                        HStack(spacing: PipiTokens.spacing8) {
                            TextField(s.t("6 位验证码", "6-digit code"), text: $accountOtpDraft)
                                .textFieldStyle(.roundedBorder)
                            PipiActionButton(s.t("验证并登录", "Sign In"), tone: .primary, density: .desktopCompact) {
                                Task {
                                    let res = await acct.verifyEmailOtp(email: accountEmailDraft, code: accountOtpDraft)
                                    accountFeedback = res.message
                                    if res.ok {
                                        accountOtpSent = false
                                        accountOtpDraft = ""
                                        await store.syncAccountAndAutoConnectRelay()
                                    }
                                }
                            }
                        }
                    }

                    HStack(spacing: PipiTokens.spacing8) {
                        PipiActionButton(
                            s.t("Apple / GitHub / Google 登录", "Sign in with Apple / GitHub / Google"),
                            systemImage: "person.badge.key",
                            tone: .primary,
                            density: .desktopCompact
                        ) {
                            Task {
                                await acct.startBrowserOAuthLogin {
                                    Task { await store.syncAccountAndAutoConnectRelay() }
                                }
                            }
                        }
                        if let code = acct.pendingBrowserUserCode {
                            Text(s.t("授权码：\(code)", "Code: \(code)"))
                                .font(PipiTokens.fontMonoSmall.weight(.semibold))
                                .foregroundStyle(PipiTokens.textPrimary)
                        }
                    }

                    if let fb = accountFeedback ?? acct.statusMessage {
                        Text(fb)
                            .font(PipiTokens.fontCaption)
                            .foregroundStyle(PipiTokens.textSecondary)
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
        }
        .task {
            await store.syncAccountAndAutoConnectRelay()
        }
    }

    private var wechatILinkRemoteSection: some View {
        let wxState = store.wechatILinkManager.state
        let wxDotColor: Color = {
            switch wxState {
            case .connected: return PipiTokens.stateSuccess
            case .requestingQR, .awaitingScan: return PipiTokens.stateWarning
            case .sessionExpired, .error: return PipiTokens.stateError
            case .disconnected: return PipiTokens.textMuted
            }
        }()
        let wxStatusText: String = {
            switch wxState {
            case .connected:
                return s.t("已连接", "Connected")
            case .requestingQR:
                return s.t("正在生成二维码…", "Getting QR code…")
            case .awaitingScan(_, _, let scanned):
                return scanned ? s.t("请在微信中确认", "Confirm in WeChat") : s.t("等待扫码", "Waiting for scan")
            case .sessionExpired(let msg), .error(let msg):
                return msg
            case .disconnected:
                return store.wechatILinkManager.hasSavedCredentials
                    ? s.t("已绑定，未连接", "Linked, disconnected")
                    : s.t("未绑定", "Not Connected")
            }
        }()

        return settingsGroup(
            title: s.t("微信", "WeChat"),
            trailing: {
                HStack(spacing: 6) {
                    if wxState.isConnected {
                        PipiActionButton(s.t("断开", "Disconnect"), systemImage: "bolt.slash", tone: .secondary, density: .desktopCompact) {
                            store.disconnectWeChatILink(forgetBinding: false)
                        }
                        PipiActionButton(s.t("解绑", "Unbind"), systemImage: "trash", tone: .destructive, density: .desktopCompact) {
                            store.disconnectWeChatILink(forgetBinding: true)
                        }
                    } else {
                        if store.wechatILinkManager.hasSavedCredentials {
                            PipiActionButton(s.t("重连", "Reconnect"), systemImage: "arrow.clockwise", tone: .secondary, density: .desktopCompact) {
                                store.reconnectWeChatILink()
                            }
                        }
                        PipiActionButton(s.t("扫码绑定", "Bind QR"), systemImage: "qrcode", tone: .primary, density: .desktopCompact) {
                            Task { await store.startWeChatILinkQRLogin() }
                        }
                    }
                }
            }
        ) {
            VStack(alignment: .leading, spacing: PipiTokens.spacing12) {
                HStack(spacing: PipiTokens.spacing8) {
                    Circle()
                        .fill(wxDotColor)
                        .frame(width: 7, height: 7)
                    Text(wxStatusText)
                        .font(PipiTokens.fontSubheadline.weight(.semibold))
                        .foregroundStyle(PipiTokens.textPrimary)
                    Spacer()
                    if store.wechatILinkManager.messagesHandledCount > 0 {
                        Text(s.t("已处理 \(store.wechatILinkManager.messagesHandledCount) 条", "\(store.wechatILinkManager.messagesHandledCount) msgs"))
                            .font(PipiTokens.fontMonoSmall)
                            .foregroundStyle(PipiTokens.textMuted)
                    }
                }

                if case .awaitingScan(_, let qrContent, let scanned) = wxState {
                    settingsRowDivider
                    HStack(alignment: .center, spacing: PipiTokens.spacing16) {
                        PipiQRCodeView(payload: qrContent, size: 144)
                        VStack(alignment: .leading, spacing: PipiTokens.spacing8) {
                            Text(scanned ? s.t("请在微信中确认", "Confirm in WeChat") : s.t("用微信扫码", "Scan with WeChat"))
                                .font(PipiTokens.fontSubheadline.weight(.semibold))
                                .foregroundStyle(PipiTokens.textPrimary)
                            HStack(spacing: PipiTokens.spacing8) {
                                PipiActionButton(s.t("刷新", "Refresh"), systemImage: "arrow.clockwise", tone: .secondary, density: .desktopCompact) {
                                    Task { await store.startWeChatILinkQRLogin() }
                                }
                                PipiActionButton(s.cancel, tone: .ghost, density: .desktopCompact) {
                                    store.disconnectWeChatILink(forgetBinding: false)
                                }
                            }
                        }
                    }
                }

                settingsRowDivider

                HStack(spacing: PipiTokens.spacing12) {
                    Text(s.t("对话模式", "Chat Mode"))
                        .font(PipiTokens.fontSubheadline.weight(.medium))
                        .foregroundStyle(PipiTokens.textPrimary)
                    Spacer(minLength: PipiTokens.spacing12)
                    PipiSegmentedControl(
                        options: PipiWeChatRoutingMode.allCases,
                        selection: Binding(
                            get: { store.wechatILinkManager.routingMode },
                            set: { store.setWeChatRoutingMode($0) }
                        ),
                        label: { $0.shortLabel(lang) }
                    )
                    .frame(width: 224)
                }

                if store.wechatILinkManager.routingMode == .directMainBot {
                    wechatPrimaryBotPickerRow
                } else {
                    FlowWrapChips(items: store.personas) { persona in
                        let selected = store.wechatILinkManager.groupMemberBotIds.contains(persona.id)
                            || (store.wechatILinkManager.groupMemberBotIds.isEmpty && store.personas.prefix(3).contains(where: { $0.id == persona.id }))
                        Button {
                            store.toggleWeChatGroupMember(persona.id)
                        } label: {
                            HStack(spacing: 5) {
                                Image(systemName: selected ? "checkmark.circle.fill" : "circle")
                                    .font(.system(size: 11, weight: .semibold))
                                    .foregroundStyle(selected ? PipiTokens.stateSuccess : PipiTokens.textMuted)
                                Text(persona.name(lang))
                                    .font(PipiTokens.fontCaption.weight(selected ? .semibold : .regular))
                                    .foregroundStyle(selected ? PipiTokens.textPrimary : PipiTokens.textSecondary)
                            }
                            .padding(.horizontal, 10)
                            .padding(.vertical, 5)
                            .background(selected ? PipiTokens.bgSurfaceHover : PipiTokens.bgSurface)
                            .overlay(
                                RoundedRectangle(cornerRadius: PipiTokens.radiusSM, style: .continuous)
                                    .strokeBorder(selected ? PipiTokens.composerBorderFocused : PipiTokens.borderSubtle, lineWidth: 1)
                            )
                            .clipShape(RoundedRectangle(cornerRadius: PipiTokens.radiusSM, style: .continuous))
                        }
                        .buttonStyle(.plain)
                    }
                }

                settingsRowDivider

                HStack {
                    Text(s.t("启动时自动连接微信", "Connect WeChat on launch"))
                        .font(PipiTokens.fontCaption.weight(.medium))
                        .foregroundStyle(PipiTokens.textPrimary)
                    Spacer()
                    Toggle("", isOn: Binding(
                        get: { store.wechatAutoConnectEnabled },
                        set: {
                            store.wechatAutoConnectEnabled = $0
                            store.saveResidentState()
                        }
                    ))
                    .labelsHidden()
                    .toggleStyle(.switch)
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
        }
    }

    private var wechatPrimaryBotPickerRow: some View {
        let candidates: [PipiWeChatBotCandidate] = store.personas.map {
            PipiWeChatBotCandidate(id: $0.id, name: $0.name(lang))
        }
        let fallback = candidates.first ?? PipiWeChatBotCandidate(id: "pipibot-main", name: s.appName)
        let current = candidates.first(where: { $0.id == store.wechatILinkManager.primaryBotId }) ?? fallback
        return HStack(spacing: PipiTokens.spacing12) {
            Text(s.t("默认响应助手", "Default Assistant"))
                .font(PipiTokens.fontCaption.weight(.medium))
                .foregroundStyle(PipiTokens.textSecondary)
            Spacer()
            PipiSelectMenu(
                options: candidates.isEmpty ? [fallback] : candidates,
                selection: Binding(
                    get: { current },
                    set: { store.wechatILinkManager.primaryBotId = $0.id }
                ),
                width: 196
            ) { $0.name }
        }
    }

    private var cloudBrigadeDisclosureSection: some View {
        let deployCmd = "docker compose -f deploy/cloud/docker-compose.yml up -d"
        return settingsDisclosureCard(
            icon: "cloud",
            title: s.t("24/7 云端主机（Cloud Host）", "24/7 Cloud Host"),
            summary: store.cloudBrigadeConfig.isCloudReachable
                ? s.t("已连接 · \(store.cloud24x7TeammatesCount) 位云端助手", "Connected · \(store.cloud24x7TeammatesCount) cloud assistants")
                : s.t("Mac 休眠时继续运行的云端主机", "Keep assistants running while Mac sleeps"),
            isExpanded: $showCloudHostDrawer
        ) {
            VStack(alignment: .leading, spacing: 0) {
                VStack(alignment: .leading, spacing: PipiTokens.spacing12) {
                    HStack(spacing: PipiTokens.spacing8) {
                        TextField("http://127.0.0.1:4242", text: $cloudBrigadeURLDraft)
                            .textFieldStyle(.roundedBorder)
                        SecureField(s.t("访问令牌（可选）", "Token (optional)"), text: $cloudBrigadeTokenDraft)
                            .textFieldStyle(.roundedBorder)
                            .frame(width: 148)
                        PipiActionButton(
                            cloudBrigadeSyncing ? s.t("同步中…", "Syncing…") : s.t("连接同步", "Connect"),
                            systemImage: "arrow.triangle.2.circlepath",
                            tone: .primary,
                            density: .desktopCompact
                        ) {
                            cloudBrigadeSyncing = true
                            store.updateCloudBrigadeConfig(
                                hostURL: cloudBrigadeURLDraft.isEmpty ? store.cloudBrigadeConfig.cloudHostURL : cloudBrigadeURLDraft,
                                hubToken: cloudBrigadeTokenDraft,
                                autoSync: true
                            )
                            Task {
                                _ = await store.probeAndSyncCloudBrigadeHost()
                                cloudBrigadeSyncing = false
                            }
                        }
                        .disabled(cloudBrigadeSyncing)
                    }

                    HStack(spacing: PipiTokens.spacing8) {
                        Circle()
                            .fill(store.cloudBrigadeConfig.isCloudReachable ? PipiTokens.stateSuccess : PipiTokens.textMuted)
                            .frame(width: 6, height: 6)
                        Text(
                            store.cloudBrigadeConfig.lastHealthSummary
                                ?? s.t("\(store.cloud24x7TeammatesCount) 个云端助手", "\(store.cloud24x7TeammatesCount) cloud assistants")
                        )
                        .font(PipiTokens.fontCaption)
                        .foregroundStyle(PipiTokens.textSecondary)
                        Spacer()
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)

                settingsRowDivider

                HStack(spacing: PipiTokens.spacing8) {
                    Text(deployCmd)
                        .font(PipiTokens.fontMonoSmall)
                        .foregroundStyle(PipiTokens.textSecondary)
                        .lineLimit(1)
                        .truncationMode(.middle)
                        .textSelection(.enabled)
                    Spacer()
                    #if os(macOS)
                    PipiActionButton(
                        copiedCloudDeployCmd ? s.t("已复制", "Copied") : s.t("复制部署命令", "Copy"),
                        systemImage: copiedCloudDeployCmd ? "checkmark" : "doc.on.doc",
                        tone: .ghost,
                        density: .desktopCompact
                    ) {
                        NSPasteboard.general.clearContents()
                        NSPasteboard.general.setString(deployCmd, forType: .string)
                        copiedCloudDeployCmd = true
                    }
                    #endif
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 10)
            }
            .onAppear {
                if cloudBrigadeURLDraft.isEmpty {
                    cloudBrigadeURLDraft = store.cloudBrigadeConfig.cloudHostURL
                }
                if cloudBrigadeTokenDraft.isEmpty {
                    cloudBrigadeTokenDraft = store.cloudBrigadeConfig.cloudHubToken
                }
            }
        }
    }

    // MARK: - 5. Privacy & Data Tab (Memory + Personal Note + Guardrail + Clear Data)

    private var memoryPrivacyTab: some View {
        VStack(alignment: .leading, spacing: PipiTokens.spacing20) {
            settingsGroup(title: s.t("记忆与个人偏好", "Memory & Profile")) {
                HStack {
                    HStack(spacing: 6) {
                        Text(s.memoryEnabledTitle)
                            .font(PipiTokens.fontSubheadline.weight(.medium))
                            .foregroundStyle(PipiTokens.textPrimary)
                        PipiInfoHelpButton(title: s.memoryEnabledTitle, message: s.memoryEnabledDesc)
                    }
                    Spacer(minLength: PipiTokens.spacing12)
                    Toggle("", isOn: Binding(
                        get: { store.memoryEnabled },
                        set: {
                            store.memoryEnabled = $0
                            store.saveResidentState()
                        }
                    ))
                    .labelsHidden()
                    .toggleStyle(.switch)
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)

                settingsRowDivider

                VStack(alignment: .leading, spacing: PipiTokens.spacing8) {
                    Text(s.t("个人背景与偏好", "Background & Preferences"))
                        .font(PipiTokens.fontCaption.weight(.semibold))
                        .foregroundStyle(PipiTokens.textSecondary)

                    TextEditor(text: Binding(
                        get: { store.personalProfileNote },
                        set: { store.setPersonalProfileNote($0) }
                    ))
                    .onDisappear { store.flush() }
                    .font(PipiTokens.fontBody)
                    .scrollContentBackground(.hidden)
                    .pipiHideScrollbars()
                    .padding(PipiTokens.spacing8)
                    .frame(height: 84)
                    .background(PipiTokens.composerSurface)
                    .overlay(
                        RoundedRectangle(cornerRadius: PipiTokens.radiusSM, style: .continuous)
                            .strokeBorder(PipiTokens.composerBorder, lineWidth: 1)
                    )
                    .clipShape(RoundedRectangle(cornerRadius: PipiTokens.radiusSM, style: .continuous))
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
            }

            settingsDisclosureCard(
                icon: "shield.lefthalf.filled",
                title: s.guardrailSectionTitle,
                summary: s.t("白名单 \(store.approvalWhitelistRules.count) 项", "\(store.approvalWhitelistRules.count) whitelist rules"),
                isExpanded: $showGuardrailDrawer
            ) {
                VStack(alignment: .leading, spacing: 0) {
                    HStack {
                        HStack(spacing: 6) {
                            Text(s.guardrailJudgeToggleTitle)
                                .font(PipiTokens.fontSubheadline.weight(.medium))
                                .foregroundStyle(PipiTokens.textPrimary)
                            PipiInfoHelpButton(title: s.guardrailJudgeToggleTitle, message: s.guardrailJudgeToggleDesc)
                        }
                        Spacer(minLength: PipiTokens.spacing12)
                        Toggle("", isOn: Binding(
                            get: { store.llmGuardrailJudgeEnabled },
                            set: { store.setLLMGuardrailJudgeEnabled($0) }
                        ))
                        .labelsHidden()
                        .toggleStyle(.switch)
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 12)

                    settingsRowDivider

                    if store.approvalWhitelistRules.isEmpty {
                        Text(s.guardrailWhitelistEmpty)
                            .font(PipiTokens.fontCaption)
                            .foregroundStyle(PipiTokens.textMuted)
                            .padding(.horizontal, 16)
                            .padding(.vertical, 12)
                    } else {
                        HStack {
                            Text(s.t("已放行白名单", "Approved Whitelist"))
                                .font(PipiTokens.fontCaption.weight(.semibold))
                                .foregroundStyle(PipiTokens.textSecondary)
                            Spacer()
                            PipiActionButton(s.clearWhitelistRules, tone: .ghost, density: .desktopCompact) {
                                store.clearApprovalWhitelistRules()
                            }
                        }
                        .padding(.horizontal, 16)
                        .padding(.top, 10)

                        ForEach(Array(store.approvalWhitelistRules.enumerated()), id: \.element.id) { idx, rule in
                            if idx > 0 { settingsRowDivider }
                            HStack(spacing: PipiTokens.spacing12) {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(rule.toolName)
                                        .font(PipiTokens.fontSubheadline.weight(.medium))
                                        .foregroundStyle(PipiTokens.textPrimary)
                                    Text(rule.targetPattern ?? rule.actionKind.rawValue)
                                        .font(PipiTokens.fontMonoSmall)
                                        .foregroundStyle(PipiTokens.textMuted)
                                        .lineLimit(1)
                                        .truncationMode(.middle)
                                }
                                Spacer(minLength: PipiTokens.spacing8)
                                PipiGhostIconButton(
                                    systemImage: "trash",
                                    size: 28,
                                    iconSize: 12,
                                    cornerRadius: PipiTokens.radiusSM,
                                    accessibilityLabel: s.delete
                                ) {
                                    store.revokeApprovalWhitelistRule(id: rule.id)
                                }
                            }
                            .padding(.horizontal, 16)
                            .padding(.vertical, 10)
                        }
                    }
                }
            }

            settingsGroup(title: s.t("数据管理", "Data")) {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(s.clearAllChatsTitle)
                            .font(PipiTokens.fontSubheadline.weight(.medium))
                            .foregroundStyle(PipiTokens.textPrimary)
                        if clearedBanner {
                            Text(s.t("历史对话已清空。", "Conversation history cleared."))
                                .font(PipiTokens.fontCaption)
                                .foregroundStyle(PipiTokens.stateSuccess)
                        }
                    }
                    Spacer(minLength: PipiTokens.spacing12)
                    PipiActionButton(s.clearNow, systemImage: "trash", tone: .destructive, density: .desktopCompact) {
                        showClearAllChatsConfirmation = true
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
            }
        }
        .confirmationDialog(
            s.clearAllChatsConfirmTitle,
            isPresented: $showClearAllChatsConfirmation,
            titleVisibility: .visible
        ) {
            Button(s.clearNow, role: .destructive) {
                store.clearAllConversations()
                clearedBanner = true
            }
            Button(s.cancel, role: .cancel) {}
        } message: {
            Text(s.clearAllChatsConfirmMessage(store.conversations.count))
        }
    }

    // MARK: - 6. System Permissions Tab (Developer Mode / Direct Link)

    private var permissionsControlTab: some View {
        let snapshot = store.macPermissionsSnapshot
        let env = store.computerUseEnvironment
        return VStack(alignment: .leading, spacing: PipiTokens.spacing20) {
            settingsGroup(title: s.t("本机运行", "This Mac")) {
                HStack {
                    HStack(spacing: 6) {
                        Text(s.keepAwakeTitle)
                            .font(PipiTokens.fontSubheadline.weight(.medium))
                            .foregroundStyle(PipiTokens.textPrimary)
                        PipiInfoHelpButton(title: s.keepAwakeTitle, message: s.keepAwakeDesc)
                    }
                    Spacer(minLength: PipiTokens.spacing12)
                    Toggle("", isOn: Binding(
                        get: { store.bridgeSupervisor.keepAwakeEnabled },
                        set: { store.setKeepAwake($0) }
                    ))
                    .labelsHidden()
                    .toggleStyle(.switch)
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)

                settingsRowDivider

                HStack(spacing: PipiTokens.spacing12) {
                    Text(s.t("桌面与浏览器协作", "Browser & Desktop Control"))
                        .font(PipiTokens.fontSubheadline.weight(.medium))
                        .foregroundStyle(PipiTokens.textPrimary)
                    Spacer()
                    Toggle("", isOn: Binding(
                        get: { store.computerUseConfig.enabled },
                        set: { val in
                            var cfg = store.computerUseConfig
                            cfg.enabled = val
                            store.updateComputerUseConfig(cfg)
                        }
                    ))
                    .labelsHidden()
                    .toggleStyle(.switch)
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)

                if store.computerUseConfig.enabled {
                    settingsRowDivider
                    HStack(spacing: PipiTokens.spacing12) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(s.t("浏览器协作模式", "Browser Mode"))
                                .font(PipiTokens.fontCaption.weight(.medium))
                                .foregroundStyle(PipiTokens.textPrimary)
                            Text(
                                env?.chromeDebugReachable == true
                                    ? s.t("已连接 Chrome", "Chrome connected")
                                    : s.t("未连接 Chrome", "Chrome disconnected")
                            )
                            .font(PipiTokens.fontMicro)
                            .foregroundStyle(env?.chromeDebugReachable == true ? PipiTokens.stateSuccess : PipiTokens.textMuted)
                        }
                        Spacer()
                        PipiSelectMenu(
                            options: PipiBrowserSeatMode.allCases,
                            selection: Binding(
                                get: { store.computerUseConfig.browserSeatMode },
                                set: { val in
                                    var cfg = store.computerUseConfig
                                    cfg.browserSeatMode = val
                                    store.updateComputerUseConfig(cfg)
                                }
                            ),
                            width: 224
                        ) { $0.label(lang) }
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                }
            }

            settingsGroup(
                title: s.t("macOS 系统权限", "macOS Permissions"),
                trailing: {
                    PipiActionButton(s.t("重新检测", "Re-check"), systemImage: "arrow.clockwise", tone: .ghost, density: .desktopCompact) {
                        store.refreshMacPermissions()
                    }
                }
            ) {
                ForEach(Array(PipiMacPermissionKind.allCases.enumerated()), id: \.element.id) { idx, kind in
                    if idx > 0 { settingsRowDivider }
                    let item = snapshot.items.first(where: { $0.kind == kind })
                    let state = item?.state ?? .notGranted
                    let dotColor: Color = {
                        switch state {
                        case .granted: return PipiTokens.stateSuccess
                        case .manualVerify: return PipiTokens.stateWarning
                        case .notGranted: return PipiTokens.stateError
                        case .unavailable: return PipiTokens.textMuted
                        }
                    }()

                    HStack(spacing: PipiTokens.spacing12) {
                        Image(systemName: kind.iconName)
                            .font(.system(size: 13, weight: .medium))
                            .foregroundStyle(PipiTokens.textSecondary)
                            .frame(width: 20)
                        VStack(alignment: .leading, spacing: 2) {
                            HStack(spacing: 6) {
                                Text(kind.title(lang))
                                    .font(PipiTokens.fontSubheadline.weight(.medium))
                                    .foregroundStyle(PipiTokens.textPrimary)
                                Circle().fill(dotColor).frame(width: 6, height: 6)
                                Text(state.label(lang))
                                    .font(PipiTokens.fontMicro)
                                    .foregroundStyle(dotColor)
                            }
                            Text(item?.detail ?? kind.capabilitySummary(lang))
                                .font(PipiTokens.fontCaption)
                                .foregroundStyle(PipiTokens.textSecondary)
                                .lineLimit(1)
                        }
                        Spacer(minLength: PipiTokens.spacing8)
                        PipiActionButton(
                            state == .granted ? s.t("系统设置", "Settings") : s.t("前往授权", "Authorize"),
                            tone: state == .granted ? .ghost : .secondary,
                            density: .desktopCompact
                        ) {
                            Task { await store.requestMacPermission(kind) }
                        }
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                }

                if let feedback = macTestFeedback {
                    settingsRowDivider
                    Text(feedback)
                        .font(PipiTokens.fontCaption)
                        .foregroundStyle(PipiTokens.textSecondary)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 10)
                }
            }
        }
        .task {
            store.refreshMacPermissions()
            _ = await store.refreshComputerUseEnvironment()
        }
    }

    // MARK: - Model Editor Sheet

    private var modelEditorSheet: some View {
        VStack(alignment: .leading, spacing: PipiTokens.spacing16) {
            HStack {
                Text(editingModelId == nil ? s.addModelProvider : s.t("编辑模型配置", "Edit Model Provider"))
                    .font(PipiTokens.fontTitle)
                    .foregroundStyle(PipiTokens.textPrimary)
                Spacer()
                PipiGhostIconButton(
                    systemImage: "xmark",
                    size: 28,
                    iconSize: 12,
                    cornerRadius: PipiTokens.radiusPill,
                    accessibilityLabel: s.close
                ) {
                    showModelEditor = false
                }
            }

            VStack(alignment: .leading, spacing: PipiTokens.spacing8) {
                Text(s.providerPreset)
                    .font(PipiTokens.fontCaption.weight(.semibold))
                    .foregroundStyle(PipiTokens.textSecondary)
                PipiSelectMenu(
                    options: PipiLLMProviderKind.allCases,
                    selection: $formPreset
                ) { kind in
                    kind.localizedName(lang)
                }
                .onChange(of: formPreset) { _, newKind in
                    if editingModelId == nil {
                        formName = newKind.displayName
                        formBaseURL = newKind.defaultBaseURL
                        formModelId = newKind.defaultModelId
                    }
                }
            }

            HStack(spacing: PipiTokens.spacing12) {
                fieldBlock(s.displayNameLabel) {
                    TextField(formPreset.displayName, text: $formName).textFieldStyle(.plain)
                }
                fieldBlock(s.modelNameLabel) {
                    TextField(formPreset.defaultModelId, text: $formModelId).textFieldStyle(.plain)
                }
            }

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: PipiTokens.spacing8) {
                    ForEach(formPreset.suggestedModels, id: \.self) { m in
                        Button {
                            formModelId = m
                        } label: {
                            Text(m)
                                .font(PipiTokens.fontMonoSmall)
                                .foregroundStyle(formModelId == m ? PipiTokens.textPrimary : PipiTokens.textSecondary)
                                .padding(.horizontal, PipiTokens.spacing8)
                                .padding(.vertical, 4)
                                .background(formModelId == m ? PipiTokens.bgSurfaceHover : PipiTokens.bgInset)
                                .overlay(
                                    Capsule()
                                        .stroke(formModelId == m ? PipiTokens.borderStrong : Color.clear, lineWidth: 1)
                                )
                                .clipShape(Capsule())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }

            fieldBlock(s.apiKeyLabel) {
                SecureField(s.apiKeyPlaceholder, text: $formApiKey).textFieldStyle(.plain)
            }

            fieldBlock(s.baseUrlLabel) {
                TextField(formPreset.defaultBaseURL, text: $formBaseURL)
                    .textFieldStyle(.plain)
                    .font(PipiTokens.fontMono)
            }

            HStack {
                Text(String(format: "Temperature: %.2f", formTemp))
                    .font(PipiTokens.fontCaption)
                    .foregroundStyle(PipiTokens.textSecondary)
                Slider(value: $formTemp, in: 0...1.5, step: 0.05)
            }

            Spacer()

            HStack {
                PipiActionButton(s.cancel, tone: .secondary, density: .desktopCompact) {
                    showModelEditor = false
                }
                Spacer()
                PipiActionButton(s.save, systemImage: "checkmark", tone: .primary, density: .desktopCompact) {
                    let cfg = PipiLLMProviderConfig(
                        id: editingModelId ?? "llm_\(UUID().uuidString.prefix(8).lowercased())",
                        name: formName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? formPreset.displayName : formName,
                        kind: formPreset,
                        baseURL: formBaseURL,
                        apiKey: formApiKey,
                        modelId: formModelId.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? formPreset.defaultModelId : formModelId,
                        isEnabled: true,
                        temperature: formTemp
                    )
                    store.upsertLLMProvider(cfg, setAsDefault: editingModelId == nil)
                    showModelEditor = false
                }
            }
        }
        .padding(PipiTokens.spacing24)
        .background(PipiTokens.bgCanvas)
        .preferredColorScheme(store.themeMode.colorSchemeOverride)
    }

    // MARK: - Helpers

    private func settingsGroup<Content: View, Trailing: View>(
        title: String,
        @ViewBuilder trailing: () -> Trailing = { EmptyView() },
        @ViewBuilder content: () -> Content
    ) -> some View {
        VStack(alignment: .leading, spacing: PipiTokens.spacing8) {
            HStack(alignment: .center) {
                Text(title)
                    .font(PipiTokens.fontCaption.weight(.semibold))
                    .foregroundStyle(PipiTokens.textSecondary)
                Spacer()
                trailing()
            }

            VStack(alignment: .leading, spacing: 0) {
                content()
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .pipiTactileCard(cornerRadius: PipiTokens.radiusMD)
        }
    }

    private func settingsDisclosureCard<Content: View>(
        icon: String,
        title: String,
        summary: String,
        isExpanded: Binding<Bool>,
        @ViewBuilder content: () -> Content
    ) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Button {
                withAnimation(PipiMotion.adaptive(PipiMotion.snappy, reduceMotion: reduceMotion)) {
                    isExpanded.wrappedValue.toggle()
                }
            } label: {
                HStack(spacing: PipiTokens.spacing12) {
                    Image(systemName: icon)
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(PipiTokens.textSecondary)
                        .frame(width: 20)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(title)
                            .font(PipiTokens.fontSubheadline.weight(.medium))
                            .foregroundStyle(PipiTokens.textPrimary)
                        Text(summary)
                            .font(PipiTokens.fontCaption)
                            .foregroundStyle(PipiTokens.textSecondary)
                            .lineLimit(1)
                    }
                    Spacer(minLength: 8)
                    Image(systemName: isExpanded.wrappedValue ? "chevron.up" : "chevron.down")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(PipiTokens.textMuted)
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            if isExpanded.wrappedValue {
                settingsRowDivider
                content()
            }
        }
        .pipiTactileCard(cornerRadius: PipiTokens.radiusMD)
    }

    private var settingsRowDivider: some View {
        Rectangle()
            .fill(PipiTokens.borderSubtle)
            .frame(height: 1)
    }

    private func fieldBlock<Content: View>(_ label: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: PipiTokens.spacing4) {
            Text(label)
                .font(PipiTokens.fontCaption.weight(.semibold))
                .foregroundStyle(PipiTokens.textSecondary)
            content()
                .padding(.horizontal, PipiTokens.spacing12)
                .frame(height: 36)
                .background(PipiTokens.bgSurface)
                .overlay(RoundedRectangle(cornerRadius: PipiTokens.radiusSM, style: .continuous).stroke(PipiTokens.borderSubtle, lineWidth: 1))
                .clipShape(RoundedRectangle(cornerRadius: PipiTokens.radiusSM, style: .continuous))
        }
    }

    private func openNewModelEditor() {
        editingModelId = nil
        formPreset = .openai
        formName = "OpenAI"
        formApiKey = ""
        formBaseURL = PipiLLMProviderKind.openai.defaultBaseURL
        formModelId = PipiLLMProviderKind.openai.defaultModelId
        formTemp = 0.7
        showModelEditor = true
    }

    private func openEditModelEditor(_ cfg: PipiLLMProviderConfig) {
        editingModelId = cfg.id
        formPreset = cfg.kind
        formName = cfg.name
        formApiKey = cfg.apiKey
        formBaseURL = cfg.baseURL
        formModelId = cfg.modelId
        formTemp = cfg.temperature
        showModelEditor = true
    }

    private func testProvider(_ cfg: PipiLLMProviderConfig) {
        testingProviderId = cfg.id
        let currentLang = lang
        Task {
            let res = await PipiInferenceEngine.testLLMConnection(config: cfg, language: currentLang)
            testFeedback[cfg.id] = res
            testingProviderId = nil
        }
    }

    #if os(macOS)
    private func chooseWorkspaceFolder() {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.allowsMultipleSelection = false
        panel.directoryURL = URL(fileURLWithPath: store.workspaceDirectory)
        if panel.runModal() == .OK, let url = panel.url {
            store.workspaceDirectory = url.path
            store.saveResidentState()
        }
    }
    #endif

    private var softwareUpdateSubtitle: String {
        switch store.updateManager.state {
        case .idle:
            return s.t("检查 GitHub Release 最新版本", "Check latest GitHub Release")
        case .checking:
            return s.t("正在检查更新…", "Checking for updates…")
        case .upToDate(let version, _):
            return s.t("已是最新版本（v\(version)）", "Up to date (v\(version))")
        case .updateAvailable(let rel):
            return s.t("发现新版本 \(rel.tagName)", "Update available \(rel.tagName)")
        case .downloading(let rel, let p):
            return s.t("正在下载 \(rel.tagName) (\(Int(p * 100))%)…", "Downloading \(rel.tagName) (\(Int(p * 100))%)…")
        case .verifying(let rel):
            return s.t("正在校验 \(rel.tagName)…", "Verifying \(rel.tagName)…")
        case .installing(let rel):
            return s.t("正在安装 \(rel.tagName)…", "Installing \(rel.tagName)…")
        case .error(let msg):
            return msg
        }
    }

    private var softwareUpdateSubtitleColor: Color {
        switch store.updateManager.state {
        case .updateAvailable, .upToDate, .installing:
            return PipiTokens.stateSuccess
        case .error:
            return PipiTokens.stateError
        default:
            return PipiTokens.textSecondary
        }
    }

    @ViewBuilder
    private var softwareUpdateActionButton: some View {
        switch store.updateManager.state {
        case .updateAvailable(let rel):
            PipiActionButton(
                s.t("立即更新", "Update"),
                systemImage: "arrow.down.circle.fill",
                tone: .primary,
                density: .desktopCompact
            ) {
                store.updateManager.downloadAndInstallUpdate(rel) {
                    store.prepareForAppUpgrade()
                }
            }
        case .checking, .downloading, .verifying, .installing:
            ProgressView().controlSize(.small)
        default:
            PipiActionButton(
                s.t("检查更新", "Check"),
                systemImage: "arrow.triangle.2.circlepath",
                tone: .secondary,
                density: .desktopCompact
            ) {
                Task {
                    _ = await store.updateManager.checkForUpdates(currentVersion: store.appDisplayVersion, silent: false)
                }
            }
        }
    }
}

private struct FlowWrapChips<Item: Identifiable, Content: View>: View {
    let items: [Item]
    @ViewBuilder let content: (Item) -> Content

    var body: some View {
        LazyVGrid(
            columns: [GridItem(.adaptive(minimum: 116), spacing: 8, alignment: .leading)],
            alignment: .leading,
            spacing: 8
        ) {
            ForEach(items) { item in
                content(item)
            }
        }
    }
}
