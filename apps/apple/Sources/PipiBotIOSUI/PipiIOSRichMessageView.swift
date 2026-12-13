// PiPiBot — Clean-room MIT implementation.
// Copyright (c) 2026 JimiZhou & PipiBot Contributors. Licensed under the MIT License.
//
// Manus-grade Apple-native iOS Rich Chat Renderer:
// Live collapsible step & plan timelines, structured Markdown/code/diff/table+auto-chart cards,
// inline SVG/Mermaid/Chart visualizers, and interactive multimedia photo/file lightboxes.

import SwiftUI
import PipiBotKit

#if os(iOS)
import UIKit
import WebKit
#endif

// MARK: - Rich Assistant & User Message Stream View

public struct PipiIOSRichMessageView: View {
    public let message: PipiChatMessage
    public let persona: PipiBotPersona
    public let strings: PipiStrings
    public let language: PipiResolvedLanguage
    public var onCopyText: (String) -> Void
    public var onSpeakText: (String) -> Void
    public var onPostAsTask: (String) -> Void
    public var onHaptic: (PipiIOSCompanionRootView.HapticKind) -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var appeared: Bool = false
    @State private var expandedAttachment: PipiChatAttachment? = nil
    @State private var expandedDiagram: (kind: PipiDiagramKind, source: String, title: String?)? = nil

    public init(
        message: PipiChatMessage,
        persona: PipiBotPersona,
        strings: PipiStrings,
        language: PipiResolvedLanguage,
        onCopyText: @escaping (String) -> Void = { _ in },
        onSpeakText: @escaping (String) -> Void = { _ in },
        onPostAsTask: @escaping (String) -> Void = { _ in },
        onHaptic: @escaping (PipiIOSCompanionRootView.HapticKind) -> Void = { _ in }
    ) {
        self.message = message
        self.persona = persona
        self.strings = strings
        self.language = language
        self.onCopyText = onCopyText
        self.onSpeakText = onSpeakText
        self.onPostAsTask = onPostAsTask
        self.onHaptic = onHaptic
    }

    public var body: some View {
        Group {
            if message.role == .user {
                userMessageBubble
            } else {
                assistantEditorialStream
            }
        }
        .opacity(appeared || reduceMotion ? 1 : 0)
        .offset(y: appeared || reduceMotion ? 0 : 8)
        .onAppear {
            if reduceMotion {
                appeared = true
            } else {
                withAnimation(.spring(response: 0.34, dampingFraction: 1.0)) {
                    appeared = true
                }
            }
        }
        .sheet(item: $expandedAttachment) { att in
            PipiIOSAttachmentPreviewSheet(attachment: att, strings: strings)
        }
    }

    // MARK: - User Bubble (Tactile Pill + Photo Strip)

    private var userMessageBubble: some View {
        VStack(alignment: .trailing, spacing: 8) {
            if let atts = message.attachments, !atts.isEmpty {
                let images = atts.filter(\.isImage)
                let files = atts.filter { !$0.isImage }

                if !images.isEmpty {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach(images) { img in
                                Button {
                                    expandedAttachment = img
                                    onHaptic(.light)
                                } label: {
                                    PipiIOSAttachmentThumbnail(attachment: img, size: 120)
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                    .frame(maxWidth: 260, alignment: .trailing)
                }

                if !files.isEmpty {
                    HStack(spacing: 6) {
                        ForEach(files) { file in
                            Button {
                                expandedAttachment = file
                                onHaptic(.light)
                            } label: {
                                HStack(spacing: 5) {
                                    Image(systemName: file.iconName)
                                        .font(.system(size: 11, weight: .medium))
                                    Text(file.name)
                                        .font(PipiTokens.fontMicro)
                                        .lineLimit(1)
                                }
                                .foregroundStyle(PipiTokens.textPrimary)
                                .padding(.horizontal, 10)
                                .padding(.vertical, 6)
                                .background(PipiTokens.bgSurface, in: Capsule())
                                .overlay(Capsule().strokeBorder(PipiTokens.borderSubtle, lineWidth: 1))
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
            }

            if !message.content.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                HStack {
                    Spacer(minLength: 48)
                    Text(message.content)
                        .font(PipiTokens.fontBody)
                        .foregroundStyle(PipiTokens.userBubbleFg)
                        .lineSpacing(4)
                        .textSelection(.enabled)
                        .padding(.horizontal, 15)
                        .padding(.vertical, 10)
                        .background(PipiTokens.userBubbleBg, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                        .contextMenu {
                            Button {
                                onCopyText(message.content)
                                onHaptic(.light)
                            } label: {
                                Label(strings.t("复制", "Copy"), systemImage: "doc.on.doc")
                            }
                            Button {
                                onPostAsTask(message.content)
                                onHaptic(.light)
                            } label: {
                                Label(strings.t("转为跨设备任务", "Send as task"), systemImage: "checklist")
                            }
                        }
                }
            }
        }
    }

    // MARK: - Assistant Rich Stream (Manus-style Plan, Steps, Visuals, Delivery Chips)

    private var assistantEditorialStream: some View {
        let blocks = PipiMarkdownParser.parseBlocksCached(message.content)

        return VStack(alignment: .leading, spacing: 10) {
            // Header
            HStack(spacing: 7) {
                PipiBotPersonaGlyph(persona: persona, size: 20, isSelected: true)
                Text(persona.name(language))
                    .font(PipiTokens.fontCaption.weight(.medium))
                    .foregroundStyle(PipiTokens.textSecondary)
                if let engine = message.engineLabel, !engine.isEmpty {
                    Text("· \(engine)")
                        .font(PipiTokens.fontMicro)
                        .foregroundStyle(PipiTokens.textMuted)
                        .lineLimit(1)
                }
                Spacer()
            }

            // 1. Live Task Plan Progress Card (Manus signature)
            if !message.planItems.isEmpty {
                PipiIOSPlanProgressCard(items: message.planItems, strings: strings)
            }

            // 2. Collapsible Execution Steps Timeline
            if !message.steps.isEmpty {
                PipiIOSStepTimelineCard(steps: message.steps, strings: strings, onHaptic: onHaptic)
            }

            // 3. Parsed Markdown, Code, Tables (+ Auto Visual Bars), Diffs, & Diagrams
            if message.content.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                PipiIOSTypingDots()
                    .padding(.vertical, 4)
            } else {
                VStack(alignment: .leading, spacing: 10) {
                    ForEach(blocks) { block in
                        renderBlock(block)
                    }
                }
                .contextMenu {
                    Button {
                        onCopyText(message.content)
                        onHaptic(.light)
                    } label: {
                        Label(strings.t("复制全文", "Copy"), systemImage: "doc.on.doc")
                    }
                    Button {
                        onSpeakText(message.content)
                        onHaptic(.light)
                    } label: {
                        Label(strings.t("语音朗读", "Read aloud"), systemImage: "speaker.wave.2")
                    }
                    Button {
                        onPostAsTask(message.content)
                        onHaptic(.light)
                    } label: {
                        Label(strings.t("保存为任务", "Save as task"), systemImage: "checklist")
                    }
                }
            }

            // 4. Deliverable Attachments & Image Cards
            if let atts = message.attachments, !atts.isEmpty {
                let images = atts.filter(\.isImage)
                let files = atts.filter { !$0.isImage }

                if !images.isEmpty {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 10) {
                            ForEach(images) { img in
                                Button {
                                    expandedAttachment = img
                                    onHaptic(.light)
                                } label: {
                                    PipiIOSAttachmentThumbnail(attachment: img, size: 156)
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                }

                if !files.isEmpty {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            ForEach(files) { file in
                                Button {
                                    expandedAttachment = file
                                    onHaptic(.light)
                                } label: {
                                    HStack(spacing: 6) {
                                        Image(systemName: file.iconName)
                                            .font(.system(size: 12, weight: .medium))
                                            .foregroundStyle(PipiTokens.textPrimary)
                                        VStack(alignment: .leading, spacing: 1) {
                                            Text(file.name)
                                                .font(PipiTokens.fontCaption.weight(.medium))
                                                .foregroundStyle(PipiTokens.textPrimary)
                                                .lineLimit(1)
                                            if !file.formattedSize.isEmpty {
                                                Text(file.formattedSize)
                                                    .font(PipiTokens.fontMicro)
                                                    .foregroundStyle(PipiTokens.textMuted)
                                            }
                                        }
                                        Image(systemName: "arrow.up.right")
                                            .font(.system(size: 10, weight: .medium))
                                            .foregroundStyle(PipiTokens.textMuted)
                                    }
                                    .padding(.horizontal, 12)
                                    .padding(.vertical, 8)
                                    .pipiTactileCard(cornerRadius: PipiTokens.radiusControl)
                                }
                                .buttonStyle(PipiPressButtonStyle(pressedScale: 0.97))
                            }
                        }
                    }
                }
            }

            // 5. File Change Delivery Strip
            if !message.fileChanges.isEmpty {
                PipiIOSFileChangesStrip(changes: message.fileChanges, strings: strings)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.vertical, 2)
    }

    @ViewBuilder
    private func renderBlock(_ block: PipiMarkdownBlock) -> some View {
        switch block {
        case .thinking(_, let text, let isOpen):
            PipiIOSThinkingDisclosure(text: text, isStreaming: isOpen, strings: strings, onHaptic: onHaptic)

        case .prose(_, let text):
            PipiIOSProseRenderer(raw: text)

        case .code(_, let language, let code):
            PipiIOSCodeCard(language: language, code: code, isTerminal: false, strings: strings, onCopy: {
                onCopyText(code)
                onHaptic(.success)
            })

        case .terminal(_, let language, let code):
            PipiIOSCodeCard(language: language.isEmpty ? "shell" : language, code: code, isTerminal: true, strings: strings, onCopy: {
                onCopyText(code)
                onHaptic(.success)
            })

        case .diff(_, let code):
            PipiIOSDiffCard(code: code, strings: strings, onCopy: {
                onCopyText(code)
                onHaptic(.success)
            })

        case .table(_, let headers, let rows):
            PipiIOSTableAndChartCard(headers: headers, rows: rows, strings: strings)

        case .diagram(_, let kind, let source, let title, let isComplete):
            PipiIOSDiagramCard(kind: kind, source: source, title: title, isComplete: isComplete, strings: strings)
        }
    }
}

// MARK: - Live Working Banner (Manus-style Animated Progress Pill)

public struct PipiIOSLiveWorkingBanner: View {
    public let statusText: String
    public let startedAt: Date
    public let strings: PipiStrings

    @State private var pulse: Bool = false

    public init(statusText: String, startedAt: Date = Date(), strings: PipiStrings) {
        self.statusText = statusText
        self.startedAt = startedAt
        self.strings = strings
    }

    public var body: some View {
        TimelineView(.periodic(from: startedAt, by: 1.0)) { context in
            let elapsed = max(0, Int(context.date.timeIntervalSince(startedAt)))
            let mins = elapsed / 60
            let secs = elapsed % 60
            let timeStr = mins > 0 ? String(format: "%d:%02d", mins, secs) : "\(secs)s"

            HStack(spacing: 10) {
                ZStack {
                    Circle()
                        .fill(PipiTokens.soulPrimary.opacity(pulse ? 0.24 : 0.08))
                        .frame(width: 18, height: 18)
                    Circle()
                        .fill(PipiTokens.soulPrimary)
                        .frame(width: 7, height: 7)
                }
                .onAppear {
                    withAnimation(.easeInOut(duration: 1.1).repeatForever(autoreverses: true)) {
                        pulse = true
                    }
                }

                Text(statusText.isEmpty ? strings.t("正在思考并推进步骤…", "Working on your request…") : statusText)
                    .font(PipiTokens.fontCaption.weight(.medium))
                    .foregroundStyle(PipiTokens.textPrimary)
                    .lineLimit(1)
                    .truncationMode(.tail)

                Spacer(minLength: 4)

                Text(timeStr)
                    .font(PipiTokens.fontMonoSmall)
                    .monospacedDigit()
                    .foregroundStyle(PipiTokens.textMuted)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 9)
            .pipiTactileCard(cornerRadius: PipiTokens.radiusControl)
        }
    }
}

// MARK: - 1. Manus-Style Plan Progress Card

private struct PipiIOSPlanProgressCard: View {
    let items: [PipiPlanItem]
    let strings: PipiStrings
    @State private var isExpanded: Bool = true

    var body: some View {
        let doneCount = items.filter(\.isCompleted).count
        let progress = items.isEmpty ? 0.0 : Double(doneCount) / Double(items.count)

        VStack(alignment: .leading, spacing: 0) {
            Button {
                withAnimation(.spring(response: 0.32, dampingFraction: 1.0)) {
                    isExpanded.toggle()
                }
            } label: {
                HStack(spacing: 8) {
                    Image(systemName: doneCount == items.count ? "checkmark.circle.fill" : "list.bullet.clipboard")
                        .font(.system(size: 13, weight: .medium))
                        .foregroundStyle(doneCount == items.count ? PipiTokens.stateSuccess : PipiTokens.textPrimary)

                    Text(strings.t("执行计划", "Task Plan"))
                        .font(PipiTokens.fontCaption.weight(.semibold))
                        .foregroundStyle(PipiTokens.textPrimary)

                    Spacer()

                    Text("\(doneCount)/\(items.count)")
                        .font(PipiTokens.fontMonoSmall)
                        .monospacedDigit()
                        .foregroundStyle(PipiTokens.textSecondary)

                    Image(systemName: isExpanded ? "chevron.up" : "chevron.down")
                        .font(.system(size: 10, weight: .semibold))
                        .foregroundStyle(PipiTokens.textMuted)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    Rectangle().fill(PipiTokens.borderSubtle)
                    Rectangle()
                        .fill(doneCount == items.count ? PipiTokens.stateSuccess : PipiTokens.soulPrimary)
                        .frame(width: max(4, geo.size.width * progress))
                        .animation(.spring(response: 0.4, dampingFraction: 1.0), value: progress)
                }
            }
            .frame(height: 2)

            if isExpanded {
                VStack(alignment: .leading, spacing: 7) {
                    ForEach(items) { item in
                        HStack(alignment: .top, spacing: 8) {
                            Image(systemName: item.isCompleted ? "checkmark.circle.fill" : "circle")
                                .font(.system(size: 12, weight: .medium))
                                .foregroundStyle(item.isCompleted ? PipiTokens.stateSuccess : PipiTokens.textMuted)
                                .padding(.top, 2)
                            Text(item.title)
                                .font(PipiTokens.fontCaption)
                                .foregroundStyle(item.isCompleted ? PipiTokens.textSecondary : PipiTokens.textPrimary)
                                .strikethrough(item.isCompleted, color: PipiTokens.textMuted)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
                .padding(12)
            }
        }
        .pipiTactileCard(cornerRadius: PipiTokens.radiusControl)
    }
}

// MARK: - 2. Collapsible Live Execution Steps Card

private struct PipiIOSStepTimelineCard: View {
    let steps: [PipiStepEvent]
    let strings: PipiStrings
    let onHaptic: (PipiIOSCompanionRootView.HapticKind) -> Void
    @State private var isExpanded: Bool = false

    var body: some View {
        let running = steps.last(where: { $0.status == .running })
        let failedCount = steps.filter { $0.status == .failed }.count

        VStack(alignment: .leading, spacing: 0) {
            Button {
                withAnimation(.spring(response: 0.30, dampingFraction: 1.0)) {
                    isExpanded.toggle()
                }
                onHaptic(.light)
            } label: {
                HStack(spacing: 8) {
                    if running != nil {
                        PipiDotIndicator(vitality: .busy, color: PipiTokens.soulPrimary, size: 6)
                    } else if failedCount > 0 {
                        Image(systemName: "exclamationmark.circle.fill")
                            .font(.system(size: 12))
                            .foregroundStyle(PipiTokens.stateWarning)
                    } else {
                        Image(systemName: "checkmark.circle.fill")
                            .font(.system(size: 12))
                            .foregroundStyle(PipiTokens.stateSuccess)
                    }

                    Text(
                        running?.verbPhrase
                            ?? strings.t("已完成 \(steps.count) 个步骤", "Completed \(steps.count) steps")
                    )
                    .font(PipiTokens.fontCaption.weight(.medium))
                    .foregroundStyle(PipiTokens.textSecondary)
                    .lineLimit(1)

                    Spacer(minLength: 4)

                    Image(systemName: isExpanded ? "chevron.up" : "chevron.down")
                        .font(.system(size: 10, weight: .semibold))
                        .foregroundStyle(PipiTokens.textMuted)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 9)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            if isExpanded {
                Rectangle().fill(PipiTokens.borderSubtle).frame(height: 1)
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(steps) { step in
                        HStack(alignment: .top, spacing: 8) {
                            stepIcon(step.status)
                                .padding(.top, 2)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(step.verbPhrase)
                                    .font(PipiTokens.fontCaption.weight(.medium))
                                    .foregroundStyle(PipiTokens.textPrimary)
                                if let detail = step.detail, !detail.isEmpty {
                                    Text(detail)
                                        .font(PipiTokens.fontMicro)
                                        .foregroundStyle(PipiTokens.textMuted)
                                        .lineLimit(2)
                                }
                            }
                            Spacer(minLength: 4)
                            if let dur = step.formattedDuration {
                                Text(dur)
                                    .font(PipiTokens.fontMonoSmall)
                                    .foregroundStyle(PipiTokens.textMuted)
                            }
                        }
                    }
                }
                .padding(12)
            }
        }
        .pipiTactileCard(cornerRadius: PipiTokens.radiusControl)
    }

    @ViewBuilder
    private func stepIcon(_ status: PipiStepEvent.Status) -> some View {
        switch status {
        case .running:
            PipiDotIndicator(vitality: .busy, color: PipiTokens.soulPrimary, size: 5.5)
        case .succeeded:
            Image(systemName: "checkmark")
                .font(.system(size: 10, weight: .bold))
                .foregroundStyle(PipiTokens.stateSuccess)
        case .failed:
            Image(systemName: "xmark")
                .font(.system(size: 10, weight: .bold))
                .foregroundStyle(PipiTokens.stateError)
        }
    }
}

// MARK: - 3. Collapsible Thinking Block

private struct PipiIOSThinkingDisclosure: View {
    let text: String
    let isStreaming: Bool
    let strings: PipiStrings
    let onHaptic: (PipiIOSCompanionRootView.HapticKind) -> Void
    @State private var isExpanded: Bool = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button {
                withAnimation(.spring(response: 0.30, dampingFraction: 1.0)) {
                    isExpanded.toggle()
                }
                onHaptic(.light)
            } label: {
                HStack(spacing: 7) {
                    if isStreaming {
                        PipiDotIndicator(vitality: .busy, color: PipiTokens.textSecondary, size: 5.5)
                    } else {
                        Image(systemName: "brain.head.profile")
                            .font(.system(size: 11, weight: .medium))
                            .foregroundStyle(PipiTokens.textMuted)
                    }
                    Text(isStreaming ? strings.t("正在思考…", "Thinking…") : strings.t("思考过程", "Thought process"))
                        .font(PipiTokens.fontCaption.weight(.medium))
                        .foregroundStyle(PipiTokens.textSecondary)
                    Spacer()
                    Image(systemName: isExpanded ? "chevron.up" : "chevron.down")
                        .font(.system(size: 10, weight: .semibold))
                        .foregroundStyle(PipiTokens.textMuted)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            if isExpanded && !text.isEmpty {
                Rectangle().fill(PipiTokens.borderSubtle).frame(height: 1)
                Text(text)
                    .font(PipiTokens.fontCaption)
                    .foregroundStyle(PipiTokens.textSecondary)
                    .lineSpacing(4)
                    .padding(12)
                    .textSelection(.enabled)
            }
        }
        .background(PipiTokens.bgSurface.opacity(0.75), in: RoundedRectangle(cornerRadius: PipiTokens.radiusControl, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: PipiTokens.radiusControl, style: .continuous)
                .strokeBorder(PipiTokens.borderSubtle, lineWidth: 1)
        )
    }
}

// MARK: - 4. Rich Prose + Inline Remote Images Renderer

private struct PipiIOSProseRenderer: View {
    let raw: String

    var body: some View {
        let lines = raw.components(separatedBy: .newlines)
        VStack(alignment: .leading, spacing: 7) {
            ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                let trimmed = line.trimmingCharacters(in: .whitespaces)
                if trimmed.isEmpty {
                    Spacer().frame(height: 2)
                } else if let imgURL = extractMarkdownImageURL(trimmed) {
                    AsyncImage(url: imgURL) { phase in
                        switch phase {
                        case .success(let image):
                            image
                                .resizable()
                                .aspectRatio(contentMode: .fit)
                                .frame(maxHeight: 240)
                                .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                                .overlay(
                                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                                        .strokeBorder(PipiTokens.borderSubtle, lineWidth: 1)
                                )
                        case .failure:
                            EmptyView()
                        default:
                            RoundedRectangle(cornerRadius: 14, style: .continuous)
                                .fill(PipiTokens.bgSurface)
                                .frame(height: 140)
                                .overlay(ProgressView())
                        }
                    }
                } else if trimmed.hasPrefix("### ") {
                    inlineText(String(trimmed.dropFirst(4)))
                        .font(PipiTokens.fontSubheadline.weight(.semibold))
                        .padding(.top, 4)
                } else if trimmed.hasPrefix("## ") {
                    inlineText(String(trimmed.dropFirst(3)))
                        .font(PipiTokens.fontHeadline)
                        .padding(.top, 6)
                } else if trimmed.hasPrefix("# ") {
                    inlineText(String(trimmed.dropFirst(2)))
                        .font(PipiTokens.fontTitle)
                        .padding(.top, 6)
                } else if trimmed.hasPrefix("> ") {
                    HStack(alignment: .top, spacing: 10) {
                        RoundedRectangle(cornerRadius: 1.5)
                            .fill(PipiTokens.borderStrong)
                            .frame(width: 3)
                        inlineText(String(trimmed.dropFirst(2)))
                            .foregroundStyle(PipiTokens.textSecondary)
                    }
                    .padding(.vertical, 2)
                } else if trimmed.hasPrefix("- ") || trimmed.hasPrefix("• ") || trimmed.hasPrefix("* ") {
                    HStack(alignment: .firstTextBaseline, spacing: 9) {
                        Circle()
                            .fill(PipiTokens.textMuted.opacity(0.7))
                            .frame(width: 4.5, height: 4.5)
                            .offset(y: -2)
                        inlineText(String(trimmed.dropFirst(2)))
                    }
                } else {
                    inlineText(trimmed)
                }
            }
        }
        .textSelection(.enabled)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func inlineText(_ text: String) -> Text {
        let styled: AttributedString = {
            guard var attr = try? AttributedString(
                markdown: text,
                options: AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
            ) else {
                return AttributedString(text)
            }
            for run in attr.runs {
                if let intent = run.inlinePresentationIntent, intent.contains(.code) {
                    attr[run.range].font = PipiTokens.fontMonoSmall
                    attr[run.range].backgroundColor = PipiTokens.inlineCodeBg
                }
            }
            return attr
        }()
        return Text(styled)
            .font(PipiTokens.fontBody)
            .foregroundStyle(PipiTokens.textPrimary)
    }

    private func extractMarkdownImageURL(_ line: String) -> URL? {
        guard line.hasPrefix("!["), let openParen = line.range(of: "]("), line.hasSuffix(")") else {
            return nil
        }
        let urlStr = String(line[openParen.upperBound..<line.index(before: line.endIndex)])
            .trimmingCharacters(in: .whitespacesAndNewlines)
        guard let url = URL(string: urlStr),
              let scheme = url.scheme?.lowercased(),
              scheme == "https" || scheme == "http" else {
            return nil
        }
        return url
    }
}

// MARK: - 5. Code & Terminal Card with Animated Copy Button

private struct PipiIOSCodeCard: View {
    let language: String
    let code: String
    let isTerminal: Bool
    let strings: PipiStrings
    let onCopy: () -> Void

    @State private var copied: Bool = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 6) {
                Image(systemName: isTerminal ? "terminal" : "chevron.left.forwardslash.chevron.right")
                    .font(.system(size: 11, weight: .medium))
                    .foregroundStyle(PipiTokens.textMuted)
                Text(language.isEmpty ? "code" : language)
                    .font(PipiTokens.fontMicro.weight(.medium))
                    .foregroundStyle(PipiTokens.textSecondary)
                Spacer()
                Button {
                    onCopy()
                    withAnimation(.spring(response: 0.25, dampingFraction: 1.0)) {
                        copied = true
                    }
                    Task {
                        try? await Task.sleep(for: .seconds(1.6))
                        await MainActor.run { copied = false }
                    }
                } label: {
                    HStack(spacing: 4) {
                        Image(systemName: copied ? "checkmark" : "doc.on.doc")
                            .font(.system(size: 10.5, weight: .medium))
                        Text(copied ? strings.t("已复制", "Copied") : strings.t("复制", "Copy"))
                            .font(PipiTokens.fontMicro)
                    }
                    .foregroundStyle(copied ? PipiTokens.stateSuccess : PipiTokens.textSecondary)
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(PipiTokens.bgSurface)

            Rectangle().fill(PipiTokens.borderSubtle).frame(height: 1)

            ScrollView(.horizontal, showsIndicators: false) {
                Text(code)
                    .font(PipiTokens.fontMonoSmall)
                    .foregroundStyle(PipiTokens.textPrimary)
                    .textSelection(.enabled)
                    .padding(12)
            }
        }
        .background(PipiTokens.bgInset, in: RoundedRectangle(cornerRadius: PipiTokens.radiusControl, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: PipiTokens.radiusControl, style: .continuous)
                .strokeBorder(PipiTokens.borderSubtle, lineWidth: 1)
        )
        .clipShape(RoundedRectangle(cornerRadius: PipiTokens.radiusControl, style: .continuous))
    }
}

// MARK: - 6. Diff Card

private struct PipiIOSDiffCard: View {
    let code: String
    let strings: PipiStrings
    let onCopy: () -> Void

    var body: some View {
        let lines = code.components(separatedBy: .newlines)
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text("Diff")
                    .font(PipiTokens.fontMicro.weight(.semibold))
                    .foregroundStyle(PipiTokens.textSecondary)
                Spacer()
                Button(strings.t("复制", "Copy"), action: onCopy)
                    .buttonStyle(.plain)
                    .font(PipiTokens.fontMicro)
                    .foregroundStyle(PipiTokens.textSecondary)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(PipiTokens.bgSurface)

            Rectangle().fill(PipiTokens.borderSubtle).frame(height: 1)

            ScrollView(.horizontal, showsIndicators: false) {
                VStack(alignment: .leading, spacing: 1) {
                    ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                        let isAdd = line.hasPrefix("+") && !line.hasPrefix("+++")
                        let isDel = line.hasPrefix("-") && !line.hasPrefix("---")
                        Text(line.isEmpty ? " " : line)
                            .font(PipiTokens.fontMonoSmall)
                            .foregroundStyle(
                                isAdd ? PipiTokens.stateSuccess : (isDel ? PipiTokens.stateError : PipiTokens.textPrimary)
                            )
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 1.5)
                            .background(
                                isAdd ? PipiTokens.stateSuccess.opacity(0.10) : (isDel ? PipiTokens.stateError.opacity(0.10) : Color.clear)
                            )
                    }
                }
                .padding(.vertical, 6)
            }
        }
        .pipiTactileCard(cornerRadius: PipiTokens.radiusControl)
    }
}

// MARK: - 7. Structured Table + Automatic Inline Visual Bar Chart

private struct PipiIOSTableAndChartCard: View {
    let headers: [String]
    let rows: [[String]]
    let strings: PipiStrings

    private var chartBars: [(label: String, value: Double, raw: String)] {
        guard headers.count >= 2, rows.count >= 2, rows.count <= 8 else { return [] }
        var pairs: [(String, Double, String)] = []
        for row in rows {
            guard row.count >= 2 else { continue }
            let rawNum = row[1]
                .replacingOccurrences(of: ",", with: "")
                .replacingOccurrences(of: "%", with: "")
                .replacingOccurrences(of: "$", with: "")
                .replacingOccurrences(of: "¥", with: "")
                .trimmingCharacters(in: .whitespaces)
            if let v = Double(rawNum), v > 0 {
                pairs.append((row[0], v, row[1]))
            }
        }
        return pairs.count >= 2 ? pairs : []
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ScrollView(.horizontal, showsIndicators: false) {
                VStack(alignment: .leading, spacing: 0) {
                    HStack(spacing: 0) {
                        ForEach(Array(headers.enumerated()), id: \.offset) { _, h in
                            Text(h)
                                .font(PipiTokens.fontMicro.weight(.semibold))
                                .foregroundStyle(PipiTokens.textSecondary)
                                .frame(minWidth: 88, alignment: .leading)
                                .padding(.horizontal, 10)
                                .padding(.vertical, 8)
                        }
                    }
                    .background(PipiTokens.bgSurface)

                    ForEach(Array(rows.enumerated()), id: \.offset) { rIdx, row in
                        Rectangle().fill(PipiTokens.borderSubtle).frame(height: 1)
                        HStack(spacing: 0) {
                            ForEach(Array(row.enumerated()), id: \.offset) { _, cell in
                                Text(cell)
                                    .font(PipiTokens.fontCaption)
                                    .monospacedDigit()
                                    .foregroundStyle(PipiTokens.textPrimary)
                                    .frame(minWidth: 88, alignment: .leading)
                                    .padding(.horizontal, 10)
                                    .padding(.vertical, 8)
                            }
                        }
                        .background(rIdx.isMultiple(of: 2) ? PipiTokens.bgElevated : PipiTokens.bgSurface.opacity(0.45))
                    }
                }
            }

            // Automatic inline horizontal visual comparison bars when numeric data is present
            let bars = chartBars
            if !bars.isEmpty, let maxVal = bars.map(\.value).max(), maxVal > 0 {
                Rectangle().fill(PipiTokens.borderSubtle).frame(height: 1)
                VStack(alignment: .leading, spacing: 7) {
                    Text(headers.count > 1 ? headers[1] : strings.t("数据对比", "Comparison"))
                        .font(PipiTokens.fontMicro.weight(.medium))
                        .foregroundStyle(PipiTokens.textMuted)

                    ForEach(Array(bars.enumerated()), id: \.offset) { _, item in
                        VStack(alignment: .leading, spacing: 3) {
                            HStack {
                                Text(item.label)
                                    .font(PipiTokens.fontMicro)
                                    .foregroundStyle(PipiTokens.textPrimary)
                                    .lineLimit(1)
                                Spacer()
                                Text(item.raw)
                                    .font(PipiTokens.fontMonoSmall)
                                    .foregroundStyle(PipiTokens.textSecondary)
                            }
                            GeometryReader { geo in
                                ZStack(alignment: .leading) {
                                    Capsule().fill(PipiTokens.bgInset)
                                    Capsule()
                                        .fill(PipiTokens.soulPrimary)
                                        .frame(width: max(6, geo.size.width * CGFloat(item.value / maxVal)))
                                }
                            }
                            .frame(height: 5)
                        }
                    }
                }
                .padding(12)
            }
        }
        .pipiTactileCard(cornerRadius: PipiTokens.radiusControl)
    }
}

// MARK: - 8. Inline Diagram / SVG / Chart Visualizer Card

private struct PipiIOSDiagramCard: View {
    let kind: PipiDiagramKind
    let source: String
    let title: String?
    let isComplete: Bool
    let strings: PipiStrings

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 6) {
                Image(systemName: kind == .chart ? "chart.bar.xaxis" : "rectangle.3.group")
                    .font(.system(size: 11.5, weight: .medium))
                    .foregroundStyle(PipiTokens.textSecondary)
                Text(title ?? kind.displayLabel)
                    .font(PipiTokens.fontMicro.weight(.semibold))
                    .foregroundStyle(PipiTokens.textPrimary)
                    .lineLimit(1)
                Spacer()
                if !isComplete {
                    ProgressView().controlSize(.mini)
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(PipiTokens.bgSurface)

            Rectangle().fill(PipiTokens.borderSubtle).frame(height: 1)

            #if os(iOS)
            if kind == .svg && isComplete {
                PipiIOSSVGWebView(svgMarkup: PipiMarkdownParser.sanitizeDiagramSource(source))
                    .frame(height: 210)
                    .background(PipiTokens.bgElevated)
            } else {
                ScrollView(.horizontal, showsIndicators: false) {
                    Text(source)
                        .font(PipiTokens.fontMonoSmall)
                        .foregroundStyle(PipiTokens.textSecondary)
                        .padding(12)
                }
            }
            #else
            ScrollView(.horizontal, showsIndicators: false) {
                Text(source)
                    .font(PipiTokens.fontMonoSmall)
                    .foregroundStyle(PipiTokens.textSecondary)
                    .padding(12)
            }
            #endif
        }
        .pipiTactileCard(cornerRadius: PipiTokens.radiusControl)
    }
}

#if os(iOS)
private struct PipiIOSSVGWebView: UIViewRepresentable {
    let svgMarkup: String

    func makeUIView(context: Context) -> WKWebView {
        let cfg = WKWebViewConfiguration()
        cfg.defaultWebpagePreferences.allowsContentJavaScript = false
        let web = WKWebView(frame: .zero, configuration: cfg)
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.isScrollEnabled = false
        return web
    }

    func updateUIView(_ webView: WKWebView, context: Context) {
        let html = """
        <!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
        <style>html,body{margin:0;padding:8px;background:transparent;display:flex;align-items:center;justify-content:center;overflow:hidden}svg{max-width:100%;max-height:190px;height:auto}</style>
        </head><body>\(svgMarkup)</body></html>
        """
        webView.loadHTMLString(html, baseURL: nil)
    }
}
#endif

// MARK: - 9. File Changes Strip & Multimedia Lightbox

private struct PipiIOSFileChangesStrip: View {
    let changes: [PipiFileChange]
    let strings: PipiStrings
    @State private var expandedId: String? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(changes) { fc in
                let isOpen = expandedId == fc.id
                VStack(alignment: .leading, spacing: 0) {
                    Button {
                        withAnimation(.spring(response: 0.28, dampingFraction: 1.0)) {
                            expandedId = isOpen ? nil : fc.id
                        }
                    } label: {
                        HStack(spacing: 6) {
                            Image(systemName: "doc.badge.gearshape")
                                .font(.system(size: 11.5))
                                .foregroundStyle(PipiTokens.textSecondary)
                            Text((fc.path as NSString).lastPathComponent)
                                .font(PipiTokens.fontCaption.weight(.medium))
                                .foregroundStyle(PipiTokens.textPrimary)
                                .lineLimit(1)
                            Spacer()
                            if fc.additions > 0 {
                                Text("+\(fc.additions)")
                                    .font(PipiTokens.fontMonoSmall)
                                    .foregroundStyle(PipiTokens.stateSuccess)
                            }
                            if fc.deletions > 0 {
                                Text("-\(fc.deletions)")
                                    .font(PipiTokens.fontMonoSmall)
                                    .foregroundStyle(PipiTokens.stateError)
                            }
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 8)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)

                    if isOpen, let diff = fc.diffPreview, !diff.isEmpty {
                        Rectangle().fill(PipiTokens.borderSubtle).frame(height: 1)
                        ScrollView(.horizontal, showsIndicators: false) {
                            Text(diff)
                                .font(PipiTokens.fontMonoSmall)
                                .foregroundStyle(PipiTokens.textSecondary)
                                .padding(10)
                        }
                    }
                }
                .pipiTactileCard(cornerRadius: PipiTokens.radiusSM)
            }
        }
    }
}

public struct PipiIOSAttachmentThumbnail: View {
    public let attachment: PipiChatAttachment
    public var size: CGFloat = 120

    public init(attachment: PipiChatAttachment, size: CGFloat = 120) {
        self.attachment = attachment
        self.size = size
    }

    public var body: some View {
        #if os(iOS)
        if let uiImage = UIImage(contentsOfFile: attachment.path) {
            Image(uiImage: uiImage)
                .resizable()
                .aspectRatio(contentMode: .fill)
                .frame(width: size, height: size)
                .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .strokeBorder(PipiTokens.borderSubtle, lineWidth: 1)
                )
        } else {
            fallbackTile
        }
        #else
        fallbackTile
        #endif
    }

    private var fallbackTile: some View {
        VStack(spacing: 6) {
            Image(systemName: attachment.iconName)
                .font(.system(size: 20, weight: .regular))
                .foregroundStyle(PipiTokens.textSecondary)
            Text(attachment.name)
                .font(PipiTokens.fontMicro)
                .foregroundStyle(PipiTokens.textSecondary)
                .lineLimit(1)
        }
        .frame(width: size, height: size)
        .pipiTactileCard(cornerRadius: 14)
    }
}

private struct PipiIOSAttachmentPreviewSheet: View {
    let attachment: PipiChatAttachment
    let strings: PipiStrings
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    #if os(iOS)
                    if attachment.isImage, let uiImage = UIImage(contentsOfFile: attachment.path) {
                        Image(uiImage: uiImage)
                            .resizable()
                            .aspectRatio(contentMode: .fit)
                            .frame(maxWidth: .infinity)
                            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                    }
                    #endif
                    if let text = attachment.textContent, !text.isEmpty {
                        Text(text)
                            .font(PipiTokens.fontBody)
                            .foregroundStyle(PipiTokens.textPrimary)
                            .textSelection(.enabled)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(14)
                            .pipiTactileCard(cornerRadius: PipiTokens.radiusControl)
                    }
                }
                .padding(16)
            }
            .background(PipiTokens.bgCanvas)
            .navigationTitle(attachment.name)
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(strings.close) { dismiss() }
                }
            }
        }
    }
}

private struct PipiIOSTypingDots: View {
    @State private var phase: Int = 0

    var body: some View {
        HStack(spacing: 5) {
            ForEach(0..<3, id: \.self) { idx in
                Circle()
                    .fill(PipiTokens.textMuted)
                    .frame(width: 6, height: 6)
                    .opacity(phase == idx ? 1.0 : 0.32)
                    .scaleEffect(phase == idx ? 1.15 : 0.88)
            }
        }
        .task {
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(320))
                withAnimation(.easeInOut(duration: 0.22)) {
                    phase = (phase + 1) % 3
                }
            }
        }
    }
}
