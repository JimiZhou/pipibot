// PiPiBot — Clean-room MIT implementation.
// Copyright (c) 2026 JimiZhou & PipiBot Contributors. Licensed under the MIT License.

import SwiftUI
import PipiBotKit

public struct PipiTelemetryToolbarButton: View {
    @Bindable public var store: PipiAppStore
    public var onOpenModelSettings: () -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var isPresented: Bool = false
    @State private var isHovered: Bool = false

    public init(store: PipiAppStore, onOpenModelSettings: @escaping () -> Void) {
        self.store = store
        self.onOpenModelSettings = onOpenModelSettings
    }

    private var s: PipiStrings { store.strings }

    public var body: some View {
        let snap = store.telemetryMonitor.snapshot
        let hasCPU = !store.telemetryMonitor.cpuHistory.isEmpty
        let hasMem = store.telemetryMonitor.hasMemorySample
        let cpuInt = Int(snap.cpuUsagePercent.rounded())
        let memInt = Int(snap.memoryUsagePercent.rounded())
        let cpuText = hasCPU ? "\(cpuInt)%" : "—"
        let memText = hasMem ? "\(memInt)%" : "—"

        let dotColor: Color = {
            guard hasCPU else { return PipiTokens.textMuted }
            if cpuInt >= 90 || memInt >= 92 { return PipiTokens.stateError }
            if cpuInt >= 75 || memInt >= 85 { return PipiTokens.stateWarning }
            return PipiTokens.stateSuccess
        }()

        Button {
            isPresented.toggle()
        } label: {
            HStack(spacing: 6) {
                Circle()
                    .fill(dotColor)
                    .frame(width: 5.5, height: 5.5)

                HStack(spacing: 3) {
                    Text("CPU")
                        .font(PipiTokens.fontMicro.weight(.medium))
                        .foregroundStyle(PipiTokens.textMuted)
                    Text(cpuText)
                        .font(PipiTokens.fontMonoSmall.weight(.medium))
                        .monospacedDigit()
                        .foregroundStyle(PipiTokens.textPrimary)
                        .frame(width: 28, alignment: .trailing)
                        .contentTransition(.numericText())
                }

                Rectangle()
                    .fill(PipiTokens.borderSubtle)
                    .frame(width: 1, height: 10)

                HStack(spacing: 3) {
                    Text(s.t("内存", "RAM"))
                        .font(PipiTokens.fontMicro.weight(.medium))
                        .foregroundStyle(PipiTokens.textMuted)
                    Text(memText)
                        .font(PipiTokens.fontMonoSmall.weight(.medium))
                        .monospacedDigit()
                        .foregroundStyle(PipiTokens.textPrimary)
                        .frame(width: 28, alignment: .trailing)
                        .contentTransition(.numericText())
                }
            }
            .padding(.horizontal, 9)
            .frame(height: 26)
            .background(isHovered || isPresented ? PipiTokens.bgSurfaceHover : PipiTokens.bgElevated)
            .overlay(
                Capsule()
                    .strokeBorder(isHovered || isPresented ? PipiTokens.borderStrong : PipiTokens.borderSubtle, lineWidth: 1)
            )
            .clipShape(Capsule())
            .animation(reduceMotion ? nil : .easeOut(duration: 0.25), value: cpuInt)
            .animation(reduceMotion ? nil : .easeOut(duration: 0.25), value: memInt)
        }
        .buttonStyle(.plain)
        .onHover { isHovered = $0 }
        .help(s.t("本机系统与推理监控", "System & inference monitor"))
        .accessibilityLabel(s.t("运行监控", "Runtime Monitor"))
        .accessibilityValue(s.t("CPU \(cpuText)，内存 \(memText)", "CPU \(cpuText), memory \(memText)"))
        .onAppear {
            store.telemetryMonitor.ensureBackgroundPolling()
        }
        .popover(isPresented: $isPresented, arrowEdge: .bottom) {
            PipiTelemetryPopoverView(
                store: store,
                onOpenModelSettings: {
                    isPresented = false
                    onOpenModelSettings()
                }
            )
        }
    }
}

public struct PipiTelemetryPopoverView: View {
    @Bindable public var store: PipiAppStore
    public var onOpenModelSettings: () -> Void

    public init(store: PipiAppStore, onOpenModelSettings: @escaping () -> Void) {
        self.store = store
        self.onOpenModelSettings = onOpenModelSettings
    }

    private var s: PipiStrings { store.strings }

    public var body: some View {
        let snap = store.telemetryMonitor.snapshot
        let inf = store.telemetryMonitor.lastInference
        let hasCPU = !store.telemetryMonitor.cpuHistory.isEmpty
        let hasMem = store.telemetryMonitor.hasMemorySample
        let cpuInt = Int(snap.cpuUsagePercent.rounded())
        let memInt = Int(snap.memoryUsagePercent.rounded())

        VStack(alignment: .leading, spacing: PipiTokens.spacing12) {
            HStack(spacing: PipiTokens.spacing8) {
                Text(s.t("本机状态", "System Status"))
                    .font(PipiTokens.fontSubheadline.weight(.semibold))
                    .foregroundStyle(PipiTokens.textPrimary)
                Spacer()
                if !snap.gpuName.isEmpty {
                    Text(snap.gpuName)
                        .font(PipiTokens.fontMicro)
                        .foregroundStyle(PipiTokens.textMuted)
                        .lineLimit(1)
                }
            }

            HStack(spacing: PipiTokens.spacing8) {
                // CPU Card with smooth continuous sparkline
                VStack(alignment: .leading, spacing: 8) {
                    HStack(alignment: .firstTextBaseline) {
                        Text("CPU")
                            .font(PipiTokens.fontCaption)
                            .foregroundStyle(PipiTokens.textSecondary)
                        Spacer()
                        Text(hasCPU ? "\(cpuInt)%" : "—")
                            .font(PipiTokens.fontHeadline.monospacedDigit())
                            .foregroundStyle(PipiTokens.textPrimary)
                            .contentTransition(.numericText())
                    }

                    cpuSparkline(points: store.telemetryMonitor.cpuHistory, tint: barColor(for: snap.cpuUsagePercent / 100.0))
                        .frame(height: 26)
                }
                .padding(11)
                .frame(maxWidth: .infinity, alignment: .leading)
                .pipiTactileCard(cornerRadius: PipiTokens.radiusSM)

                // Memory Card with clean hairline bar
                VStack(alignment: .leading, spacing: 8) {
                    HStack(alignment: .firstTextBaseline) {
                        Text(s.t("内存", "RAM"))
                            .font(PipiTokens.fontCaption)
                            .foregroundStyle(PipiTokens.textSecondary)
                        Spacer()
                        Text(hasMem ? "\(memInt)%" : "—")
                            .font(PipiTokens.fontHeadline.monospacedDigit())
                            .foregroundStyle(PipiTokens.textPrimary)
                            .contentTransition(.numericText())
                    }

                    VStack(alignment: .leading, spacing: 5) {
                        GeometryReader { geo in
                            let ratio = min(1.0, max(0.0, snap.memoryUsagePercent / 100.0))
                            ZStack(alignment: .leading) {
                                Capsule().fill(PipiTokens.bgInset)
                                Capsule()
                                    .fill(barColor(for: ratio))
                                    .frame(width: max(4, geo.size.width * ratio))
                            }
                        }
                        .frame(height: 5)

                        Text(
                            hasMem
                                ? String(format: "%.1f / %.0f GB", snap.memoryUsedGB, snap.memoryTotalGB)
                                : "—"
                        )
                        .font(PipiTokens.fontMicro.monospacedDigit())
                        .foregroundStyle(PipiTokens.textMuted)
                    }
                    .frame(height: 26, alignment: .bottomLeading)
                }
                .padding(11)
                .frame(maxWidth: .infinity, alignment: .leading)
                .pipiTactileCard(cornerRadius: PipiTokens.radiusSM)
            }

            // Inference Latency Strip
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Text(s.t("最近推理", "Last Inference"))
                        .font(PipiTokens.fontCaption.weight(.medium))
                        .foregroundStyle(PipiTokens.textSecondary)
                    Spacer()
                    if store.telemetryMonitor.isInferenceActive {
                        HStack(spacing: 4) {
                            PipiDotIndicator(vitality: .busy, color: PipiTokens.stateSuccess, size: 5)
                            Text(s.t("响应中", "Active"))
                                .font(PipiTokens.fontMicro)
                                .foregroundStyle(PipiTokens.stateSuccess)
                        }
                    } else if let inf {
                        Text(inf.engineLabel)
                            .font(PipiTokens.fontMicro)
                            .foregroundStyle(PipiTokens.textMuted)
                            .lineLimit(1)
                    }
                }

                HStack(spacing: 6) {
                    latencyMetricBox(label: s.t("首字", "TTFT"), value: formatMs(inf?.inputLatencyMs))
                    latencyMetricBox(label: s.t("耗时", "Total"), value: formatMs(inf?.totalLatencyMs))
                    latencyMetricBox(label: s.t("速率", "Speed"), value: inf?.tokensPerSecond.map { String(format: "%.1f t/s", $0) } ?? "—")
                }
            }

            Rectangle()
                .fill(PipiTokens.borderSubtle)
                .frame(height: 1)

            HStack(spacing: PipiTokens.spacing8) {
                Text(store.activeEngineDisplayLabel())
                    .font(PipiTokens.fontMicro)
                    .foregroundStyle(PipiTokens.textSecondary)
                    .lineLimit(1)
                    .truncationMode(.tail)
                Spacer(minLength: 4)
                Button {
                    onOpenModelSettings()
                } label: {
                    HStack(spacing: 3) {
                        Text(s.t("模型设置", "Models"))
                        Image(systemName: "chevron.right")
                            .font(.system(size: 9, weight: .semibold))
                    }
                    .font(PipiTokens.fontMicro.weight(.medium))
                    .foregroundStyle(PipiTokens.textPrimary)
                }
                .buttonStyle(.plain)
            }
        }
        .padding(14)
        .frame(width: 304)
        .background(PipiTokens.bgCanvas)
        .onAppear {
            store.telemetryMonitor.beginFastPolling()
        }
        .onDisappear {
            store.telemetryMonitor.endFastPolling()
        }
    }

    private func cpuSparkline(points: [Double], tint: Color) -> some View {
        GeometryReader { geo in
            let w = geo.size.width
            let h = geo.size.height
            let samples = points.count >= 2 ? points : [0, 0]
            let stepX = w / CGFloat(max(1, samples.count - 1))

            let linePath = Path { path in
                for (index, val) in samples.enumerated() {
                    let x = CGFloat(index) * stepX
                    let normalized = min(1.0, max(0.04, val / 100.0))
                    let y = h - normalized * (h - 3) - 1.5
                    if index == 0 {
                        path.move(to: CGPoint(x: x, y: y))
                    } else {
                        path.addLine(to: CGPoint(x: x, y: y))
                    }
                }
            }

            let fillPath = Path { path in
                path.addPath(linePath)
                path.addLine(to: CGPoint(x: w, y: h))
                path.addLine(to: CGPoint(x: 0, y: h))
                path.closeSubpath()
            }

            ZStack {
                fillPath
                    .fill(
                        LinearGradient(
                            colors: [tint.opacity(0.22), tint.opacity(0.02)],
                            startPoint: .top,
                            endPoint: .bottom
                        )
                    )
                linePath
                    .stroke(tint, style: StrokeStyle(lineWidth: 1.5, lineCap: .round, lineJoin: .round))
            }
        }
    }

    private func latencyMetricBox(label: String, value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label)
                .font(PipiTokens.fontMicro)
                .foregroundStyle(PipiTokens.textMuted)
                .lineLimit(1)
            Text(value)
                .font(PipiTokens.fontMonoSmall.weight(.semibold))
                .monospacedDigit()
                .foregroundStyle(PipiTokens.textPrimary)
                .lineLimit(1)
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 6)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(PipiTokens.bgSurface)
        .overlay(
            RoundedRectangle(cornerRadius: PipiTokens.radiusSM, style: .continuous)
                .strokeBorder(PipiTokens.borderSubtle, lineWidth: 1)
        )
        .clipShape(RoundedRectangle(cornerRadius: PipiTokens.radiusSM, style: .continuous))
    }

    private func barColor(for fraction: Double) -> Color {
        if fraction >= 0.90 { return PipiTokens.stateError }
        if fraction >= 0.75 { return PipiTokens.stateWarning }
        return PipiTokens.stateSuccess
    }

    private func formatMs(_ ms: Int?) -> String {
        guard let ms else { return "—" }
        if ms >= 1000 {
            return String(format: "%.2fs", Double(ms) / 1000.0)
        }
        return "\(ms)ms"
    }
}
