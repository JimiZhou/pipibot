import Foundation

#if canImport(ActivityKit) && os(iOS)
import ActivityKit

public struct PipiLiveActivityAttributes: ActivityAttributes, Sendable {
    public struct ContentState: Codable, Hashable, Sendable {
        public var agentName: String
        public var statusTitle: String
        public var statusDetail: String
        public var pendingCount: Int
        public var onlineDevicesCount: Int
        public var totalDevicesCount: Int
        public var activeTasksCount: Int
        public var primaryDeviceName: String
        public var isBusy: Bool
        public var progress: Double?
        public var updatedAt: Date

        public init(
            agentName: String,
            statusTitle: String,
            statusDetail: String,
            pendingCount: Int,
            onlineDevicesCount: Int,
            totalDevicesCount: Int,
            activeTasksCount: Int,
            primaryDeviceName: String,
            isBusy: Bool,
            progress: Double?,
            updatedAt: Date = Date()
        ) {
            self.agentName = agentName
            self.statusTitle = statusTitle
            self.statusDetail = statusDetail
            self.pendingCount = pendingCount
            self.onlineDevicesCount = onlineDevicesCount
            self.totalDevicesCount = totalDevicesCount
            self.activeTasksCount = activeTasksCount
            self.primaryDeviceName = primaryDeviceName
            self.isBusy = isBusy
            self.progress = progress
            self.updatedAt = updatedAt
        }
    }

    public var accountLabel: String

    public init(accountLabel: String) {
        self.accountLabel = accountLabel
    }
}
#endif

public struct PipiWidgetSharedSnapshot: Codable, Sendable, Equatable {
    public var agentName: String
    public var statusTitle: String
    public var statusDetail: String
    public var pendingCount: Int
    public var onlineDevicesCount: Int
    public var totalDevicesCount: Int
    public var activeTasksCount: Int
    public var primaryDeviceName: String
    public var isBusy: Bool
    public var updatedAt: Date

    public init(
        agentName: String,
        statusTitle: String,
        statusDetail: String,
        pendingCount: Int,
        onlineDevicesCount: Int,
        totalDevicesCount: Int,
        activeTasksCount: Int,
        primaryDeviceName: String,
        isBusy: Bool,
        updatedAt: Date = Date()
    ) {
        self.agentName = agentName
        self.statusTitle = statusTitle
        self.statusDetail = statusDetail
        self.pendingCount = pendingCount
        self.onlineDevicesCount = onlineDevicesCount
        self.totalDevicesCount = totalDevicesCount
        self.activeTasksCount = activeTasksCount
        self.primaryDeviceName = primaryDeviceName
        self.isBusy = isBusy
        self.updatedAt = updatedAt
    }

    public static let placeholder = PipiWidgetSharedSnapshot(
        agentName: "PiPiBot",
        statusTitle: "待命",
        statusDetail: "所有设备在线就绪",
        pendingCount: 0,
        onlineDevicesCount: 1,
        totalDevicesCount: 1,
        activeTasksCount: 0,
        primaryDeviceName: "Mac",
        isBusy: false,
        updatedAt: Date()
    )
}

public enum PipiWidgetSharedStore {
    public static let appGroupId = "group.ai.pipibot.ios"
    private static let storageKey = "pipibot.widget.shared.snapshot.v1"

    public static func save(_ snapshot: PipiWidgetSharedSnapshot) {
        guard let data = try? JSONEncoder().encode(snapshot) else { return }
        if let groupDefaults = UserDefaults(suiteName: appGroupId) {
            groupDefaults.set(data, forKey: storageKey)
        }
        UserDefaults.standard.set(data, forKey: storageKey)
    }

    public static func load() -> PipiWidgetSharedSnapshot {
        if let groupDefaults = UserDefaults(suiteName: appGroupId),
           let data = groupDefaults.data(forKey: storageKey),
           let decoded = try? JSONDecoder().decode(PipiWidgetSharedSnapshot.self, from: data) {
            return decoded
        }
        if let data = UserDefaults.standard.data(forKey: storageKey),
           let decoded = try? JSONDecoder().decode(PipiWidgetSharedSnapshot.self, from: data) {
            return decoded
        }
        return .placeholder
    }
}
