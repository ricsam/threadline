import AppKit
import Combine
import UserNotifications
import WebKit
import ThreadlineCore

/// Follows the signed-in account's Threadline notifications with the composer's WebKit
/// session (no separate credential) and posts native macOS notifications for new activity.
/// A long-poll delivers changes within seconds; reading a notification anywhere withdraws it.
@MainActor
final class NotificationMonitor: NSObject, ObservableObject {
    enum State: Equatable {
        case off
        case connecting
        case connected
        case signedOut
        case unsupported
        case failing(String)
    }

    @Published private(set) var state: State = .off
    @Published private(set) var unreadCount = 0
    @Published private(set) var authorization: UNAuthorizationStatus = .notDetermined
    @Published var enabled: Bool {
        didSet {
            guard enabled != oldValue else { return }
            defaults.set(enabled, forKey: "notificationsEnabled")
            restart()
        }
    }
    var unreadDidChange: ((Int) -> Void)?

    private let defaults: UserDefaults
    private let session: URLSession
    /// Nil when not running from an app bundle (for example `swift run`), where the
    /// notification center is unavailable. The rest still works without banners.
    private let center: UNUserNotificationCenter?
    private var endpoint: Endpoint?
    private var loop: Task<Void, Never>?
    private var tracker = DeliveryTracker()
    private var cookieRestart: Task<Void, Never>?

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        enabled = defaults.object(forKey: "notificationsEnabled") as? Bool ?? true
        let configuration = URLSessionConfiguration.ephemeral
        // Cookies come from WebKit's store on every request; never keep a second copy.
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.urlCache = nil
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        configuration.timeoutIntervalForRequest = 45
        session = URLSession(configuration: configuration)
        center = Bundle.main.bundleURL.pathExtension == "app" ? UNUserNotificationCenter.current() : nil
        super.init()
        center?.delegate = self
        WKWebsiteDataStore.default().httpCookieStore.add(self)
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(didWake),
                                                          name: NSWorkspace.didWakeNotification, object: nil)
    }

    func start(_ endpoint: Endpoint?) {
        self.endpoint = endpoint
        restart()
    }

    func refreshAuthorization() {
        center?.getNotificationSettings { settings in
            let status = settings.authorizationStatus
            Task { @MainActor [weak self] in self?.authorization = status }
        }
    }

    func openNotificationSettings() {
        let id = Bundle.main.bundleIdentifier ?? "app.threadline.macos"
        if let url = URL(string: "x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=\(id)") {
            NSWorkspace.shared.open(url)
        }
    }

    func markAllRead() {
        Task { await post(["all": true]) }
    }

    private func restart() {
        loop?.cancel()
        tracker = DeliveryTracker()
        guard enabled, let endpoint else {
            state = .off
            setUnread(0)
            center?.removeAllDeliveredNotifications()
            return
        }
        state = .connecting
        center?.requestAuthorization(options: [.alert, .sound]) { _, _ in
            Task { @MainActor [weak self] in self?.refreshAuthorization() }
        }
        loop = Task { [weak self] in await self?.run(endpoint) }
    }

    private func run(_ endpoint: Endpoint) async {
        // Continue after the last change seen (also across launches and sleep), so activity
        // while away still alerts, within the banner limits. Without a saved position (the first
        // launch, or after signing out) the first answer only sets it: older notifications
        // are never replayed as banners, also not to the next person who signs in.
        let key = "notificationCursor:\(endpoint.origin)"
        var cursor = defaults.object(forKey: key) as? Int
        var failures = 0
        while !Task.isCancelled {
            do {
                let updates = try await updates(endpoint, after: cursor)
                failures = 0
                state = .connected
                setUnread(updates.unreadCount)
                if cursor != nil { deliver(updates, endpoint: endpoint) }
                cursor = updates.nextCursor
                defaults.set(updates.nextCursor, forKey: key)
            } catch {
                if Task.isCancelled { return }
                let delay: Double
                switch error {
                case FeedError.signedOut:
                    state = .signedOut
                    setUnread(0)
                    cursor = nil
                    defaults.removeObject(forKey: key)
                    center?.removeAllDeliveredNotifications()
                    delay = 60
                case FeedError.unsupported:
                    state = .unsupported
                    delay = 600
                default:
                    failures += 1
                    state = .failing(error.localizedDescription)
                    delay = min(60, pow(2, Double(min(failures, 6))))
                }
                try? await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000))
            }
        }
    }

    private func updates(_ endpoint: Endpoint, after cursor: Int?) async throws -> InboxUpdates {
        var components = URLComponents(url: endpoint.url.appendingPathComponent("api/notifications/updates"),
                                       resolvingAgainstBaseURL: false)!
        if let cursor {
            components.queryItems = [URLQueryItem(name: "after", value: String(cursor)), URLQueryItem(name: "wait", value: "25")]
        }
        var request = URLRequest(url: components.url!)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        try await authorize(&request, endpoint)
        let (data, response) = try await session.data(for: request)
        try check(response)
        return try JSONDecoder().decode(InboxUpdates.self, from: data)
    }

    /// Writes need the server's exact origin, as the browser would send it.
    private func post(_ body: [String: Any]) async {
        guard let endpoint else { return }
        var request = URLRequest(url: endpoint.url.appendingPathComponent("api/notifications/read"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(endpoint.origin, forHTTPHeaderField: "Origin")
        request.httpBody = try? JSONSerialization.data(withJSONObject: body)
        do {
            try await authorize(&request, endpoint)
            let (_, response) = try await session.data(for: request)
            try check(response)
        } catch {
            // The long-poll keeps the count; a failed write leaves the notification unread.
        }
    }

    private func authorize(_ request: inout URLRequest, _ endpoint: Endpoint) async throws {
        let cookies = await WKWebsiteDataStore.default().httpCookieStore.allCookies().filter { endpoint.sends($0) }
        guard !cookies.isEmpty else { throw FeedError.signedOut }
        for (field, value) in HTTPCookie.requestHeaderFields(with: cookies) {
            request.setValue(value, forHTTPHeaderField: field)
        }
    }

    private func check(_ response: URLResponse) throws {
        guard let http = response as? HTTPURLResponse else { throw FeedError.http(0) }
        switch http.statusCode {
        case 200: return
        case 401: throw FeedError.signedOut
        case 404: throw FeedError.unsupported
        default: throw FeedError.http(http.statusCode)
        }
    }

    private func setUnread(_ count: Int) {
        guard count != unreadCount else { return }
        unreadCount = count
        unreadDidChange?(count)
    }

    private func deliver(_ updates: InboxUpdates, endpoint: Endpoint) {
        let plan = tracker.plan(updates.notifications)
        guard let center else { return }
        if updates.unreadCount == 0 { center.removeAllDeliveredNotifications() }
        else if !plan.withdraw.isEmpty { center.removeDeliveredNotifications(withIdentifiers: plan.withdraw) }
        // Without permission macOS drops these requests; no need to track it here.
        for item in plan.post {
            let content = UNMutableNotificationContent()
            content.title = item.title
            content.subtitle = item.issue.title
            content.body = item.detail
            content.sound = .default
            content.threadIdentifier = "\(item.issue.workspaceSlug)/\(item.issue.number)"
            content.userInfo = ["url": item.issue.url, "id": item.id]
            // The same identifier replaces the banner when a notification gains activity.
            center.add(UNNotificationRequest(identifier: DeliveryTracker.identifier(for: item.id), content: content, trigger: nil))
        }
        if plan.summaryCount > 0 {
            let content = UNMutableNotificationContent()
            content.title = "\(plan.summaryCount) more Threadline notification\(plan.summaryCount == 1 ? "" : "s")"
            content.body = "Open your notifications to see them all."
            content.userInfo = ["url": endpoint.notificationsURL.absoluteString]
            // One summary per burst, replaced as its count grows.
            center.add(UNNotificationRequest(identifier: "threadline-notification-summary", content: content, trigger: nil))
        }
    }

    fileprivate func open(url: String?, id: String?) {
        if let url = url.flatMap(URL.init(string:)), Endpoint.permitsWebNavigation(url) {
            NSWorkspace.shared.open(url)
        }
        if let id { Task { await post(["ids": [id]]) } }
    }

    @objc private func didWake() {
        // A long-poll may not survive sleep; reconnect and catch up from the server.
        if enabled, endpoint != nil { restart() }
    }
}

enum FeedError: LocalizedError {
    case signedOut
    case unsupported
    case http(Int)
    var errorDescription: String? {
        switch self {
        case .signedOut: return "Not signed in."
        case .unsupported: return "This server has no notifications."
        case .http(let status): return "The server returned HTTP \(status)."
        }
    }
}

extension NotificationMonitor: UNUserNotificationCenterDelegate {
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                            withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .list, .sound])
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                            withCompletionHandler completionHandler: @escaping () -> Void) {
        let info = response.notification.request.content.userInfo
        let url = info["url"] as? String
        let id = info["id"] as? String
        Task { @MainActor [weak self] in self?.open(url: url, id: id) }
        completionHandler()
    }
}

extension NotificationMonitor: WKHTTPCookieStoreObserver {
    /// Signing in or out in the composer changes cookies: reconnect soon instead of
    /// waiting for the next retry. A connected feed notices sign-outs by itself.
    nonisolated func cookiesDidChange(in cookieStore: WKHTTPCookieStore) {
        Task { @MainActor [weak self] in
            guard let self, self.enabled, self.endpoint != nil, self.state != .connected, self.state != .connecting else { return }
            self.cookieRestart?.cancel()
            self.cookieRestart = Task { @MainActor [weak self] in
                try? await Task.sleep(nanoseconds: 2_000_000_000)
                guard let self, !Task.isCancelled, self.state != .connected else { return }
                self.restart()
            }
        }
    }
}
