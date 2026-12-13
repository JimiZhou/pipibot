import WidgetKit
import SwiftUI
import ActivityKit
import PipiLiveActivityModel

// MARK: - Timeline Provider

struct PipiOverviewEntry: TimelineEntry {
    let date: Date
    let snapshot: PipiWidgetSharedSnapshot
}

struct PipiOverviewProvider: TimelineProvider {
    func placeholder(in context: Context) -> PipiOverviewEntry {
        PipiOverviewEntry(date: Date(), snapshot: .placeholder)
    }

    func getSnapshot(in context: Context, completion: @escaping (PipiOverviewEntry) -> Void) {
        completion(PipiOverviewEntry(date: Date(), snapshot: PipiWidgetSharedStore.load()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<PipiOverviewEntry>) -> Void) {
        let now = Date()
        let entry = PipiOverviewEntry(date: now, snapshot: PipiWidgetSharedStore.load())
        let nextRefresh = Calendar.current.date(byAdding: .minute, value: 15, to: now) ?? now.addingTimeInterval(900)
        completion(Timeline(entries: [entry], policy: .after(nextRefresh)))
    }
}

// MARK: - Home Screen & Lock Screen Widget Views

struct PipiOverviewWidgetEntryView: View {
    let entry: PipiOverviewEntry
    @Environment(\.widgetFamily) private var family

    private var snap: PipiWidgetSharedSnapshot { entry.snapshot }

    var body: some View {
        switch family {
        case .accessoryCircular:
            accessoryCircularView
        case .accessoryRectangular:
            accessoryRectangularView
        case .accessoryInline:
            accessoryInlineView
        case .systemMedium:
            systemMediumView
        default:
            systemSmallView
        }
    }

    // Home Screen: Small
    private var systemSmallView: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Image(systemName: "bubble.left.and.bubble.right.fill")
                    .font(.system(size: 13, weight: .semibold))
                Spacer()
                Circle()
                    .fill(statusColor)
                    .frame(width: 7, height: 7)
            }

            Spacer(minLength: 2)

            Text(snap.statusTitle)
                .font(.system(.headline, design: .default, weight: .semibold))
                .lineLimit(1)

            Text(snap.statusDetail)
                .font(.caption2)
                .foregroundStyle(.secondary)
                .lineLimit(2)

            HStack(spacing: 4) {
                Image(systemName: "desktopcomputer")
                    .font(.system(size: 10))
                Text("\(snap.onlineDevicesCount) 在线")
                    .font(.caption2.monospacedDigit())
                if snap.pendingCount > 0 {
                    Text("· \(snap.pendingCount) 待确认")
                        .font(.caption2.monospacedDigit())
                        .foregroundStyle(.orange)
                }
            }
            .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .widgetURL(URL(string: "pipibot://tab/tasks"))
        .containerBackground(.fill.tertiary, for: .widget)
    }

    // Home Screen: Medium (一屏全局)
    private var systemMediumView: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .center) {
                HStack(spacing: 6) {
                    Circle().fill(statusColor).frame(width: 7, height: 7)
                    Text("PiPiBot · \(snap.agentName)")
                        .font(.subheadline.weight(.semibold))
                        .lineLimit(1)
                }
                Spacer()
                Text(snap.primaryDeviceName)
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }

            HStack(spacing: 10) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(snap.statusTitle)
                        .font(.headline)
                        .lineLimit(1)
                    Text(snap.statusDetail)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(2)
                }
                .frame(maxWidth: .infinity, alignment: .leading)

                HStack(spacing: 8) {
                    statBox(value: "\(snap.onlineDevicesCount)", label: "在线设备")
                    statBox(value: "\(snap.pendingCount)", label: "待确认")
                }
            }

            HStack(spacing: 8) {
                Link(destination: URL(string: "pipibot://tab/chat")!) {
                    Label("对话", systemImage: "bubble.left")
                        .font(.caption2.weight(.medium))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 6)
                        .background(.quaternary, in: Capsule())
                }
                Link(destination: URL(string: "pipibot://voice")!) {
                    Label("语音", systemImage: "waveform")
                        .font(.caption2.weight(.medium))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 6)
                        .background(.quaternary, in: Capsule())
                }
                Link(destination: URL(string: "pipibot://tab/tasks")!) {
                    Label("全局", systemImage: "square.grid.2x2")
                        .font(.caption2.weight(.medium))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 6)
                        .background(.quaternary, in: Capsule())
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .containerBackground(.fill.tertiary, for: .widget)
    }

    // Lock Screen: Circular
    private var accessoryCircularView: some View {
        ZStack {
            AccessoryWidgetBackground()
            VStack(spacing: 2) {
                Image(systemName: snap.pendingCount > 0 ? "bell.badge.fill" : "desktopcomputer")
                    .font(.system(size: 13, weight: .semibold))
                Text(snap.pendingCount > 0 ? "\(snap.pendingCount)" : "\(snap.onlineDevicesCount)")
                    .font(.system(size: 14, weight: .bold, design: .rounded).monospacedDigit())
            }
        }
        .widgetURL(URL(string: "pipibot://tab/tasks"))
        .containerBackground(.clear, for: .widget)
    }

    // Lock Screen: Rectangular
    private var accessoryRectangularView: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack(spacing: 4) {
                Image(systemName: "bubble.left.and.bubble.right.fill")
                    .font(.system(size: 10, weight: .semibold))
                Text("PiPiBot")
                    .font(.caption.weight(.semibold))
                Spacer()
                Text("\(snap.onlineDevicesCount) 在线")
                    .font(.caption2.monospacedDigit())
                    .foregroundStyle(.secondary)
            }
            Text(snap.statusTitle)
                .font(.caption.weight(.medium))
                .lineLimit(1)
            Text(snap.statusDetail)
                .font(.caption2)
                .foregroundStyle(.secondary)
                .lineLimit(1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .widgetURL(URL(string: "pipibot://tab/tasks"))
        .containerBackground(.clear, for: .widget)
    }

    // Lock Screen: Inline (above clock)
    private var accessoryInlineView: some View {
        Group {
            if snap.pendingCount > 0 {
                Label("PiPiBot · \(snap.pendingCount) 项待确认", systemImage: "bell.badge")
            } else if snap.isBusy {
                Label("PiPiBot · \(snap.statusTitle)", systemImage: "bolt.horizontal.circle")
            } else {
                Label("PiPiBot · \(snap.onlineDevicesCount) 台在线", systemImage: "desktopcomputer")
            }
        }
        .widgetURL(URL(string: "pipibot://tab/tasks"))
        .containerBackground(.clear, for: .widget)
    }

    private func statBox(value: String, label: String) -> some View {
        VStack(spacing: 2) {
            Text(value)
                .font(.headline.monospacedDigit())
            Text(label)
                .font(.system(size: 10))
                .foregroundStyle(.secondary)
        }
        .frame(width: 58, height: 46)
        .background(.quaternary.opacity(0.7), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
    }

    private var statusColor: Color {
        if snap.pendingCount > 0 { return .orange }
        if snap.isBusy || snap.onlineDevicesCount > 0 { return .green }
        return .secondary
    }
}

struct PipiOverviewWidget: Widget {
    let kind: String = "PipiOverviewWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: PipiOverviewProvider()) { entry in
            PipiOverviewWidgetEntryView(entry: entry)
        }
        .configurationDisplayName("PiPiBot 全局概览")
        .description("一屏查看在线设备、进行中任务与待确认事项。")
        .supportedFamilies([
            .systemSmall,
            .systemMedium,
            .accessoryCircular,
            .accessoryRectangular,
            .accessoryInline
        ])
    }
}

// MARK: - Live Activity & Dynamic Island Widget

struct PipiLiveActivityWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: PipiLiveActivityAttributes.self) { context in
            // Lock Screen / StandBy Live Activity Banner
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 8) {
                    Circle()
                        .fill(bannerDotColor(context.state))
                        .frame(width: 8, height: 8)
                    Text("PiPiBot · \(context.state.agentName)")
                        .font(.subheadline.weight(.semibold))
                        .lineLimit(1)
                    Spacer()
                    Text("\(context.state.onlineDevicesCount) 台在线")
                        .font(.caption2.monospacedDigit())
                        .foregroundStyle(.secondary)
                }

                HStack(alignment: .center, spacing: 8) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(context.state.statusTitle)
                            .font(.headline)
                            .lineLimit(1)
                        Text(context.state.statusDetail)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                    Spacer()
                    if context.state.pendingCount > 0 {
                        Text("\(context.state.pendingCount) 待确认")
                            .font(.caption2.weight(.semibold).monospacedDigit())
                            .padding(.horizontal, 8)
                            .padding(.vertical, 4)
                            .background(.orange.opacity(0.2), in: Capsule())
                            .foregroundStyle(.orange)
                    }
                }

                if let progress = context.state.progress {
                    ProgressView(value: progress)
                        .tint(.primary)
                }
            }
            .padding(14)
            .activityBackgroundTint(Color(.secondarySystemBackground))
            .widgetURL(URL(string: "pipibot://tab/tasks"))
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    HStack(spacing: 6) {
                        Circle()
                            .fill(bannerDotColor(context.state))
                            .frame(width: 7, height: 7)
                        Text(context.state.agentName)
                            .font(.caption.weight(.semibold))
                            .lineLimit(1)
                    }
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Text(
                        context.state.pendingCount > 0
                            ? "\(context.state.pendingCount) 待确认"
                            : "\(context.state.onlineDevicesCount) 台在线"
                    )
                    .font(.caption2.weight(.medium).monospacedDigit())
                    .foregroundStyle(context.state.pendingCount > 0 ? .orange : .secondary)
                }
                DynamicIslandExpandedRegion(.center) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(context.state.statusTitle)
                            .font(.subheadline.weight(.semibold))
                            .lineLimit(1)
                        Text(context.state.statusDetail)
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    HStack(spacing: 8) {
                        Link(destination: URL(string: "pipibot://tab/chat")!) {
                            Label("对话", systemImage: "bubble.left")
                                .font(.caption2.weight(.medium))
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 6)
                                .background(.white.opacity(0.14), in: Capsule())
                        }
                        Link(destination: URL(string: "pipibot://tab/tasks")!) {
                            Label("全局控制", systemImage: "square.grid.2x2")
                                .font(.caption2.weight(.medium))
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 6)
                                .background(.white.opacity(0.14), in: Capsule())
                        }
                    }
                }
            } compactLeading: {
                HStack(spacing: 4) {
                    Circle()
                        .fill(bannerDotColor(context.state))
                        .frame(width: 6, height: 6)
                    Image(systemName: "bubble.left.and.bubble.right.fill")
                        .font(.system(size: 11, weight: .semibold))
                }
            } compactTrailing: {
                if context.state.pendingCount > 0 {
                    Text("\(context.state.pendingCount) 待确认")
                        .font(.caption2.weight(.semibold).monospacedDigit())
                        .foregroundStyle(.orange)
                } else if context.state.isBusy {
                    Text("执行中")
                        .font(.caption2.weight(.medium))
                        .foregroundStyle(.green)
                } else {
                    Text("\(context.state.onlineDevicesCount) 在线")
                        .font(.caption2.monospacedDigit())
                        .foregroundStyle(.secondary)
                }
            } minimal: {
                ZStack {
                    Circle()
                        .fill(bannerDotColor(context.state).opacity(0.22))
                    if context.state.pendingCount > 0 {
                        Text("\(context.state.pendingCount)")
                            .font(.system(size: 10, weight: .bold).monospacedDigit())
                            .foregroundStyle(.orange)
                    } else {
                        Circle()
                            .fill(bannerDotColor(context.state))
                            .frame(width: 6, height: 6)
                    }
                }
            }
            .widgetURL(URL(string: "pipibot://tab/tasks"))
        }
    }

    private func bannerDotColor(_ state: PipiLiveActivityAttributes.ContentState) -> Color {
        if state.pendingCount > 0 { return .orange }
        if state.isBusy || state.onlineDevicesCount > 0 { return .green }
        return .gray
    }
}

@main
struct PipiBotWidgetBundle: WidgetBundle {
    var body: some Widget {
        PipiOverviewWidget()
        PipiLiveActivityWidget()
    }
}
