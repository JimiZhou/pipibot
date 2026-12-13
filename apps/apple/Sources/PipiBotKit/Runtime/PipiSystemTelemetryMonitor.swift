// PiPiBot — Clean-room MIT implementation.
// Copyright (c) 2026 JimiZhou & PipiBot Contributors. Licensed under the MIT License.
// Lightweight Native System & Inference Telemetry Monitor
// Samples real macOS CPU %, Memory, Metal Unified VRAM budget/usage, and Live Inference Input/Output Latency.

import Foundation
#if os(macOS)
import Darwin
import Metal
#endif

public struct PipiInferenceLatencyMetrics: Codable, Sendable, Equatable {
    public let engineLabel: String
    public let inputLatencyMs: Int?   // TTFT: dispatch -> first output token
    public let outputLatencyMs: Int?  // First token (or dispatch) -> completion
    public let totalLatencyMs: Int?
    public let tokensPerSecond: Double?
    public let inputTokensEstimate: Int
    public let outputTokensEstimate: Int
    public let succeeded: Bool
    public let recordedAt: Date

    public init(
        engineLabel: String,
        inputLatencyMs: Int?,
        outputLatencyMs: Int?,
        totalLatencyMs: Int?,
        tokensPerSecond: Double?,
        inputTokensEstimate: Int,
        outputTokensEstimate: Int,
        succeeded: Bool,
        recordedAt: Date = Date()
    ) {
        self.engineLabel = engineLabel
        self.inputLatencyMs = inputLatencyMs
        self.outputLatencyMs = outputLatencyMs
        self.totalLatencyMs = totalLatencyMs
        self.tokensPerSecond = tokensPerSecond
        self.inputTokensEstimate = inputTokensEstimate
        self.outputTokensEstimate = outputTokensEstimate
        self.succeeded = succeeded
        self.recordedAt = recordedAt
    }
}

public struct PipiSystemTelemetrySnapshot: Sendable, Equatable {
    public let cpuUsagePercent: Double
    public let memoryUsedGB: Double
    public let memoryTotalGB: Double
    public let gpuName: String
    public let vramUsedGB: Double
    public let vramBudgetGB: Double
    public let isUnifiedMemory: Bool
    public let sampledAt: Date

    public var memoryUsagePercent: Double {
        guard memoryTotalGB > 0 else { return 0 }
        return min(100, max(0, (memoryUsedGB / memoryTotalGB) * 100.0))
    }

    public var vramUsagePercent: Double {
        guard vramBudgetGB > 0 else { return 0 }
        return min(100, max(0, (vramUsedGB / vramBudgetGB) * 100.0))
    }

    public static let initial = PipiSystemTelemetrySnapshot(
        cpuUsagePercent: 0,
        memoryUsedGB: 0,
        memoryTotalGB: max(1, Double(ProcessInfo.processInfo.physicalMemory) / 1_073_741_824.0),
        gpuName: "Apple GPU",
        vramUsedGB: 0,
        vramBudgetGB: 0,
        isUnifiedMemory: true,
        sampledAt: Date()
    )
}

@MainActor
@Observable
public final class PipiSystemTelemetryMonitor {
    public private(set) var snapshot: PipiSystemTelemetrySnapshot = .initial
    public private(set) var cpuHistory: [Double] = []
    public private(set) var hasMemorySample = false
    public private(set) var lastInference: PipiInferenceLatencyMetrics? = nil
    public private(set) var isInferenceActive: Bool = false

    private struct ActiveInferenceTracker {
        let runId: String
        let engineLabel: String
        let startedAt: Date
        var firstTokenAt: Date?
        let inputTokensEstimate: Int
    }

    private var activeTrackers: [String: ActiveInferenceTracker] = [:]
    private var previousCPUTicks: (user: UInt32, system: UInt32, idle: UInt32, nice: UInt32)?
    private var lastCPUSampleAt: Date?
    private var smoothedCPUPercent: Double?
    private var smoothedMemoryGB: Double?
    private var pollTask: Task<Void, Never>?
    private var activeFastPollConsumers: Int = 0

    public init() {
        sampleNow()
    }

    // MARK: Polling Lifecycle (Steady window prevents CPU jitter)

    public func beginFastPolling() {
        activeFastPollConsumers += 1
        restartPollLoop(intervalSeconds: 1.8, firstDelay: 0.6)
    }

    public func endFastPolling() {
        activeFastPollConsumers = max(0, activeFastPollConsumers - 1)
        if activeFastPollConsumers == 0 {
            restartPollLoop(intervalSeconds: 3.5)
        }
    }

    public func ensureBackgroundPolling() {
        if pollTask == nil {
            restartPollLoop(intervalSeconds: 3.5, firstDelay: cpuHistory.isEmpty ? 0.9 : nil)
        }
    }

    public func stopPolling() {
        pollTask?.cancel()
        pollTask = nil
    }

    private func restartPollLoop(intervalSeconds: Double, firstDelay: Double? = nil) {
        pollTask?.cancel()
        pollTask = Task { @MainActor [weak self] in
            var delay = firstDelay ?? intervalSeconds
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(delay))
                guard let self, !Task.isCancelled else { return }
                self.sampleNow()
                delay = intervalSeconds
            }
        }
    }

    // MARK: Inference I/O Latency Tracking

    public func beginInference(runId: String, engineLabel: String, inputTokensEstimate: Int) {
        activeTrackers[runId] = ActiveInferenceTracker(
            runId: runId,
            engineLabel: engineLabel,
            startedAt: Date(),
            firstTokenAt: nil,
            inputTokensEstimate: max(1, inputTokensEstimate)
        )
        isInferenceActive = !activeTrackers.isEmpty
    }

    public func markFirstToken(runId: String) {
        guard var tracker = activeTrackers[runId], tracker.firstTokenAt == nil else { return }
        tracker.firstTokenAt = Date()
        activeTrackers[runId] = tracker
    }

    public func finishInference(runId: String, outputTokensEstimate: Int, succeeded: Bool) {
        guard let tracker = activeTrackers.removeValue(forKey: runId) else {
            isInferenceActive = !activeTrackers.isEmpty
            return
        }
        isInferenceActive = !activeTrackers.isEmpty
        let now = Date()
        let metrics = Self.computeMetrics(
            engineLabel: tracker.engineLabel,
            startedAt: tracker.startedAt,
            firstTokenAt: tracker.firstTokenAt,
            finishedAt: now,
            inputTokensEstimate: tracker.inputTokensEstimate,
            outputTokensEstimate: max(0, outputTokensEstimate),
            succeeded: succeeded
        )
        lastInference = metrics
    }

    public nonisolated static func computeMetrics(
        engineLabel: String,
        startedAt: Date,
        firstTokenAt: Date?,
        finishedAt: Date,
        inputTokensEstimate: Int,
        outputTokensEstimate: Int,
        succeeded: Bool
    ) -> PipiInferenceLatencyMetrics {
        let totalMs = max(1, Int((finishedAt.timeIntervalSince(startedAt) * 1000.0).rounded()))
        let inputMs: Int
        let outputMs: Int
        if let first = firstTokenAt {
            inputMs = max(1, Int((first.timeIntervalSince(startedAt) * 1000.0).rounded()))
            outputMs = max(1, Int((finishedAt.timeIntervalSince(first) * 1000.0).rounded()))
        } else {
            inputMs = totalMs
            outputMs = 0
        }
        let genSeconds = max(0.05, Double(max(outputMs, 50)) / 1000.0)
        let tps: Double? = outputTokensEstimate > 0
            ? ((Double(outputTokensEstimate) / genSeconds) * 10.0).rounded() / 10.0
            : nil

        return PipiInferenceLatencyMetrics(
            engineLabel: engineLabel,
            inputLatencyMs: inputMs,
            outputLatencyMs: outputMs > 0 ? outputMs : totalMs,
            totalLatencyMs: totalMs,
            tokensPerSecond: tps,
            inputTokensEstimate: inputTokensEstimate,
            outputTokensEstimate: outputTokensEstimate,
            succeeded: succeeded,
            recordedAt: finishedAt
        )
    }

    // MARK: Native Hardware Sampling (CPU / RAM / Metal VRAM)

    public func sampleNow() {
        let totalGB = max(1.0, Double(ProcessInfo.processInfo.physicalMemory) / 1_073_741_824.0)
        #if os(macOS)
        let host = mach_host_self()
        defer { mach_port_deallocate(mach_task_self_, host) }
        let rawCPU = sampleCPUUsagePercent(host: host)
        let smoothedCPUValue: Double? = {
            guard let rawCPU else { return nil }
            let clamped = min(100, max(0, rawCPU))
            if let prev = smoothedCPUPercent {
                // EMA smoothing prevents single-window bursts from making the toolbar readout flicker.
                let next = prev * 0.72 + clamped * 0.28
                smoothedCPUPercent = next
                return next
            } else {
                smoothedCPUPercent = clamped
                return clamped
            }
        }()

        let rawMem = sampleMemoryUsedGB(host: host, totalGB: totalGB)
        let smoothedMemValue: Double? = {
            guard let rawMem else { return nil }
            if let prev = smoothedMemoryGB {
                let next = prev * 0.65 + rawMem * 0.35
                smoothedMemoryGB = next
                return next
            } else {
                smoothedMemoryGB = rawMem
                return rawMem
            }
        }()

        let gpuInfo = sampleMetalVRAM()
        if smoothedMemValue != nil { hasMemorySample = true }
        let cpuPct = smoothedCPUValue
        snapshot = PipiSystemTelemetrySnapshot(
            cpuUsagePercent: cpuPct ?? snapshot.cpuUsagePercent,
            memoryUsedGB: smoothedMemValue ?? snapshot.memoryUsedGB,
            memoryTotalGB: totalGB,
            gpuName: gpuInfo.name,
            vramUsedGB: gpuInfo.usedGB,
            vramBudgetGB: gpuInfo.budgetGB,
            isUnifiedMemory: gpuInfo.unified,
            sampledAt: Date()
        )
        #else
        let cpuPct: Double? = 0
        snapshot = PipiSystemTelemetrySnapshot(
            cpuUsagePercent: 0,
            memoryUsedGB: 0,
            memoryTotalGB: totalGB,
            gpuName: "Apple GPU",
            vramUsedGB: 0,
            vramBudgetGB: totalGB * 0.6,
            isUnifiedMemory: true,
            sampledAt: Date()
        )
        #endif
        if let cpuPct {
            cpuHistory.append(cpuPct)
            if cpuHistory.count > 20 {
                cpuHistory.removeFirst(cpuHistory.count - 20)
            }
        }
    }

    #if os(macOS)
    private func sampleCPUUsagePercent(host: host_t) -> Double? {
        let now = Date()
        if let last = lastCPUSampleAt, now.timeIntervalSince(last) < 0.6 {
            return nil
        }
        var load = host_cpu_load_info()
        var count = mach_msg_type_number_t(MemoryLayout<host_cpu_load_info>.stride / MemoryLayout<integer_t>.stride)
        let result = withUnsafeMutablePointer(to: &load) { ptr in
            ptr.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { intPtr in
                host_statistics(host, HOST_CPU_LOAD_INFO, intPtr, &count)
            }
        }
        guard result == KERN_SUCCESS else { return nil }
        let (user, system, idle, nice) = load.cpu_ticks
        lastCPUSampleAt = now
        defer { previousCPUTicks = (user, system, idle, nice) }
        guard let prev = previousCPUTicks else { return nil }
        let busy = Double(user &- prev.user) + Double(system &- prev.system) + Double(nice &- prev.nice)
        let total = busy + Double(idle &- prev.idle)
        guard total >= 20 else { return nil }
        return busy / total * 100
    }

    private func sampleMemoryUsedGB(host: host_t, totalGB: Double) -> Double? {
        var vmStats = vm_statistics64()
        var count = mach_msg_type_number_t(MemoryLayout<vm_statistics64>.stride / MemoryLayout<integer_t>.stride)
        let result = withUnsafeMutablePointer(to: &vmStats) { ptr in
            ptr.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { intPtr in
                host_statistics64(host, HOST_VM_INFO64, intPtr, &count)
            }
        }
        guard result == KERN_SUCCESS else { return nil }
        // File-backed cache is reclaimable and excluded from memory in use.
        let appPages = max(0, Int64(vmStats.internal_page_count) - Int64(vmStats.purgeable_count))
        let usedPages = appPages + Int64(vmStats.wire_count) + Int64(vmStats.compressor_page_count)
        let pageSize = sysconf(_SC_PAGESIZE)
        guard pageSize > 0 else { return nil }
        return min(totalGB, Double(usedPages) * Double(pageSize) / 1_073_741_824.0)
    }

    private func sampleMetalVRAM() -> (name: String, usedGB: Double, budgetGB: Double, unified: Bool) {
        guard let device = MTLCreateSystemDefaultDevice() else {
            return ("", 0, 0, true)
        }
        let budget = Double(device.recommendedMaxWorkingSetSize) / 1_073_741_824.0
        let metalAllocated = Double(device.currentAllocatedSize) / 1_073_741_824.0
        return (device.name, metalAllocated, budget, device.hasUnifiedMemory)
    }
    #endif
}
