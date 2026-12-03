import Foundation

/// One notification from Threadline's `/api/notifications` endpoints, limited to the
/// fields the menu-bar app shows. The server writes the text; the app never parses Markdown.
public struct InboxItem: Decodable, Equatable {
    public struct Issue: Decodable, Equatable {
        public let number: Int
        public let title: String
        /// Absolute canonical issue URL on the server.
        public let url: String
        public let workspaceSlug: String
        public let workspaceName: String
    }
    public let id: String
    /// Increases whenever the notification gains activity or changes read state.
    public let sequence: Int
    public let readAt: String?
    /// Latest activity time; unchanged when only the read state changes.
    public let updatedAt: String
    /// For example "Alice commented on !12".
    public let title: String
    /// A comment or body excerpt, or the other changes.
    public let detail: String
    public let issue: Issue

    public var isUnread: Bool { readAt == nil }
}

/// The response of `GET /api/notifications/updates`.
public struct InboxUpdates: Decodable {
    public let notifications: [InboxItem]
    public let unreadCount: Int
    public let latestSequence: Int
    public let hasMore: Bool

    /// Where the next request continues: after the last returned change while more are
    /// waiting, otherwise after the newest change (including ones you cannot see).
    public var nextCursor: Int {
        hasMore ? (notifications.last?.sequence ?? latestSequence) : latestSequence
    }
}

/// What to do with native notifications for one batch of changes.
public struct DeliveryPlan: Equatable {
    /// New or grown unread notifications to show (or replace, by identifier).
    public var post: [InboxItem] = []
    /// Notifications read elsewhere: withdraw them from Notification Center.
    public var withdraw: [String] = []
    /// Unread notifications of this batch that are summarized instead of shown.
    public var overflow = 0
    /// All notifications summarized in the current burst, for the one summary banner.
    public var summaryCount = 0
}

/// Remembers what was shown so a notification alerts once per activity, never again
/// for read-state changes such as "Mark as unread" in the browser. At most `bannerLimit`
/// banners appear per minute, however many batches arrive (catching up after sleep or a
/// restart, or a flood of activity); the rest are counted in one summary banner. Activity
/// older than a day is only summarized.
public struct DeliveryTracker {
    public static let bannerLimit = 5
    public static let burstWindow: TimeInterval = 60
    public static let staleAfter: TimeInterval = 24 * 60 * 60
    private static let memory = 500
    private var shown: [String: String] = [:]
    private var order: [String] = []
    private var posted: [Date] = []
    private var summaryStarted: Date?
    private var summarized = 0

    public init() {}

    public static func identifier(for id: String) -> String { "threadline-notification-\(id)" }

    public mutating func plan(_ items: [InboxItem], now: Date = Date()) -> DeliveryPlan {
        posted.removeAll { now.timeIntervalSince($0) >= Self.burstWindow }
        if let started = summaryStarted, now.timeIntervalSince(started) >= Self.burstWindow {
            summaryStarted = nil
            summarized = 0
        }
        var plan = DeliveryPlan()
        for item in items {
            guard item.isUnread else {
                plan.withdraw.append(Self.identifier(for: item.id))
                continue
            }
            if shown[item.id] == item.updatedAt { continue }
            remember(item)
            let recent = Self.date(item.updatedAt).map { now.timeIntervalSince($0) < Self.staleAfter } ?? true
            if recent && posted.count < Self.bannerLimit {
                plan.post.append(item)
                posted.append(now)
            } else {
                plan.overflow += 1
            }
        }
        if plan.overflow > 0 {
            if summaryStarted == nil { summaryStarted = now }
            summarized += plan.overflow
            plan.summaryCount = summarized
        }
        return plan
    }

    static func date(_ value: String) -> Date? {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter.date(from: value) ?? ISO8601DateFormatter().date(from: value)
    }

    private mutating func remember(_ item: InboxItem) {
        if shown.updateValue(item.updatedAt, forKey: item.id) == nil { order.append(item.id) }
        while order.count > Self.memory { shown.removeValue(forKey: order.removeFirst()) }
    }
}

public extension Endpoint {
    /// The exact browser origin the server expects in the Origin header of writes
    /// (browsers omit a scheme's default port).
    var origin: String {
        guard var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return url.absoluteString }
        if (parts.scheme == "https" && parts.port == 443) || (parts.scheme == "http" && parts.port == 80) { parts.port = nil }
        parts.path = ""
        return parts.url?.absoluteString ?? url.absoluteString
    }
    var notificationsURL: URL { url.appendingPathComponent("notifications") }

    /// Whether a WebKit cookie would be sent to this server's notification API
    /// (host-only or domain cookie, path, Secure flag and expiry).
    func sends(_ cookie: HTTPCookie, path: String = "/api/notifications", now: Date = Date()) -> Bool {
        guard let host = url.host?.lowercased() else { return false }
        let domain = cookie.domain.lowercased()
        let matches = domain.hasPrefix(".")
            ? host == String(domain.dropFirst()) || host.hasSuffix(domain)
            : host == domain
        let secureAllowed = !cookie.isSecure || url.scheme == "https"
        let current = cookie.expiresDate.map { $0 > now } ?? true
        let cookiePath = cookie.path.isEmpty ? "/" : cookie.path
        let pathMatches = path == cookiePath || path.hasPrefix(cookiePath.hasSuffix("/") ? cookiePath : cookiePath + "/")
        return matches && secureAllowed && current && pathMatches
    }
}
