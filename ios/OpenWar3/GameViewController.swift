import AVFAudio
import UIKit
import WebKit

final class GameViewController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    static let portKey = "OpenWar3.loopbackPort"

    /// The game's sound is `playback`: it plays with the Ring/Silent switch on silent, as a game's
    /// does, and is not mixed under somebody else's music. The page says so itself once it runs
    /// (src/audio/session.ts, `navigator.audioSession`); said here first so the session is right
    /// before the first sound, and again whenever the app comes back. The session is not made
    /// ACTIVE here: WebKit does that when the page first sounds, which is when another app's audio
    /// is interrupted — at the launcher, where nothing has played yet, music keeps playing.
    static func declareAudioPlayback() {
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default, options: [])
    }
    private let webRoot: URL?
    private let store: InstallStore
    private let defaults: UserDefaults
    private let makeDataStore: () -> WKWebsiteDataStore
    private var server: GameServer?
    private var origin: GameOrigin?
    private var bridge: GameBridge?
    private(set) var webView: WKWebView?

    private let status = UILabel()
    private let restart = UIButton(type: .system)
    private let notice = UIButton(type: .system)
    private let folderCheck = UIStackView()
    private var cancelFolderCheck: (() -> Void)?
    private var cancelDialog: (() -> Void)?
    var stoppedMessage: String? { server == nil && !restart.isHidden ? status.text : nil }

    init(webRoot: URL? = Bundle.main.url(forResource: "dist", withExtension: nil),
         store: InstallStore = InstallStore(), defaults: UserDefaults = .standard,
         makeDataStore: @escaping () -> WKWebsiteDataStore = { .default() }) {
        self.webRoot = webRoot
        self.store = store
        self.defaults = defaults
        self.makeDataStore = makeDataStore
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { fatalError("No storyboard") }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .landscape }
    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        status.textColor = .white
        status.textAlignment = .center
        status.numberOfLines = 0
        restart.setTitle("Restart OpenWar3", for: .normal)
        restart.addTarget(self, action: #selector(start), for: .touchUpInside)
        let stack = UIStackView(arrangedSubviews: [status, restart])
        stack.axis = .vertical
        stack.spacing = 12
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        // A non-modal error stays readable even if Files is still dismissing its sheet.
        notice.configuration = .filled()
        notice.titleLabel?.numberOfLines = 0
        notice.isHidden = true
        notice.translatesAutoresizingMaskIntoConstraints = false
        notice.addTarget(self, action: #selector(clearNotice), for: .touchUpInside)
        view.addSubview(notice)
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            stack.centerYAnchor.constraint(equalTo: safe.centerYAnchor),
            stack.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 20),
            stack.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -20),
            notice.topAnchor.constraint(equalTo: safe.topAnchor, constant: 4),
            notice.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 12),
            notice.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -12)
        ])
        start()
    }

    @objc private func start() {
        guard server == nil else { return }
        status.text = "Starting OpenWar3…"
        restart.isHidden = true
        guard let root = webRoot else { endSession("This app is missing dist/index.html."); return }
        let requested: UInt16
        if defaults.object(forKey: Self.portKey) == nil {
            requested = 0 // First launch only. Web Storage belongs to scheme + host + PORT.
        } else if let saved = UInt16(exactly: defaults.integer(forKey: Self.portKey)), saved > 0 {
            requested = saved
        } else {
            endSession("The saved local port is invalid. No page was opened."); return
        }
        let server = GameServer(webRoot: root, store: store)
        self.server = server
        server.start(port: requested) { [weak self, weak server] result in
            DispatchQueue.main.async {
                guard let self = self, let server = server, self.server === server else { return }
                switch result {
                case .failure(let error):
                    let port = requested == 0 ? "a local port" : "saved port \(requested)"
                    self.endSession("Could not start the game server on \(port). No page was opened.\n\(error.localizedDescription)")
                case .success(let url):
                    guard let origin = GameOrigin(url, requestedPort: requested) else {
                        self.endSession("The game server did not bind the expected local origin."); return
                    }
                    self.defaults.set(Int(origin.port), forKey: Self.portKey)
                    self.open(url, origin: origin, token: server.token)
                }
            }
        }
    }

    private func open(_ url: URL, origin: GameOrigin, token: String) {
        // No Domain/Expires: host-only, session-only. No token in JS, the URL or persistent
        // defaults. Cookies are NOT port-scoped; the navigation and bridge checks below are.
        let cookies = HTTPCookie.cookies(withResponseHeaderFields: [
            "Set-Cookie": "ow3_ios_session=\(token); Path=/; HttpOnly; SameSite=Strict"
        ], for: url)
        guard !token.isEmpty, let cookie = cookies.first, cookie.name == "ow3_ios_session",
              cookie.value == token, cookie.isHTTPOnly, cookie.isSessionOnly else {
            endSession("Could not create a private game session."); return
        }
        self.origin = origin
        Self.declareAudioPlayback()
        let bridge = GameBridge(owner: self, origin: origin, store: store)
        self.bridge = bridge
        let config = WKWebViewConfiguration()
        config.websiteDataStore = makeDataStore() // persistent in the app; isolated in tests
        config.allowsInlineMediaPlayback = true
        // No sound in the game starts from a player control on a media element: the menu theme
        // follows the load and a unit answers an order. Left at its default, WebKit holds every
        // AudioContext until a user gesture, and a context first made after the install loaded —
        // seconds after the tap that started the game — never got one.
        config.mediaTypesRequiringUserActionForPlayback = []
        bridge.attach(to: config.userContentController)
        let web = WKWebView(frame: view.bounds, configuration: config)
        webView = web
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsLinkPreview = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.bounces = false
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.insertSubview(web, belowSubview: notice)
        config.websiteDataStore.httpCookieStore.setCookie(cookie) { [weak self, weak web] in
            guard let web = web, self?.webView === web else { return }
            web.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData))
        }
    }

    func stop(completion: (() -> Void)? = nil) {
        bridge?.invalidate()
        bridge = nil
        cancelDialog?()
        cancelDialog = nil
        let finished = DispatchGroup()
        if presentedViewController != nil {
            finished.enter()
            dismiss(animated: false) { finished.leave() }
        }
        let web = webView
        webView = nil // A late startup/cookie/navigation callback may not resurrect the session.
        web?.navigationDelegate = nil
        web?.uiDelegate = nil
        web?.configuration.userContentController.removeScriptMessageHandler(forName: GameBridge.name, contentWorld: .page)
        web?.stopLoading()
        web?.removeFromSuperview()
        origin = nil
        let oldServer = server
        server = nil
        clearNotice()
        if let oldServer = oldServer {
            finished.enter()
            oldServer.stop { finished.leave() }
        }
        finished.notify(queue: .main) { completion?() }
    }

    func endSession(_ message: String) {
        restart.isHidden = true
        stop { [weak self] in
            guard let self = self, self.server == nil else { return }
            self.status.text = message
            self.restart.isHidden = false // The saved port is free before offering a retry.
        }
    }

    func showFolderCheck(importing: Bool = false, cancel: @escaping () -> Void) {
        hideFolderCheck()
        cancelFolderCheck = cancel
        let spinner = UIActivityIndicatorView(style: .medium)
        spinner.startAnimating()
        let label = UILabel()
        label.text = importing ? "正在保存 MPQ 到本机…" : "Checking game folder…"
        label.numberOfLines = 0
        label.textColor = .white
        let cancelButton = UIButton(type: .system)
        cancelButton.setTitle("Cancel", for: .normal)
        cancelButton.addTarget(self, action: #selector(cancelFolderSelection), for: .touchUpInside)
        folderCheck.axis = .horizontal
        folderCheck.spacing = 12
        folderCheck.alignment = .center
        folderCheck.isLayoutMarginsRelativeArrangement = true
        folderCheck.layoutMargins = UIEdgeInsets(top: 12, left: 16, bottom: 12, right: 16)
        folderCheck.backgroundColor = .darkGray
        folderCheck.layer.cornerRadius = 8
        folderCheck.accessibilityIdentifier = "ow3-folder-check"
        folderCheck.translatesAutoresizingMaskIntoConstraints = false
        [spinner, label, cancelButton].forEach { folderCheck.addArrangedSubview($0) }
        view.addSubview(folderCheck)
        NSLayoutConstraint.activate([
            folderCheck.centerXAnchor.constraint(equalTo: view.safeAreaLayoutGuide.centerXAnchor),
            folderCheck.centerYAnchor.constraint(equalTo: view.safeAreaLayoutGuide.centerYAnchor),
            folderCheck.widthAnchor.constraint(lessThanOrEqualTo: view.safeAreaLayoutGuide.widthAnchor, multiplier: 0.9)
        ])
        view.bringSubviewToFront(notice)
    }

    func hideFolderCheck() {
        cancelFolderCheck = nil
        folderCheck.removeFromSuperview()
        for child in folderCheck.arrangedSubviews {
            folderCheck.removeArrangedSubview(child)
            child.removeFromSuperview()
        }
    }

    @objc private func cancelFolderSelection() { cancelFolderCheck?() }

    func showNotice(_ message: String) {
        notice.setTitle("\(message)   Dismiss", for: .normal)
        notice.isHidden = false
        UIAccessibility.post(notification: .announcement, argument: message)
    }

    @objc private func clearNotice() { notice.isHidden = true }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard self.webView === webView, action.sourceFrame.isMainFrame, action.targetFrame?.isMainFrame == true,
              origin?.allowsDocument(action.request.url) == true, !action.shouldPerformDownload else { return .cancel }
        return .allow
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse) async -> WKNavigationResponsePolicy {
        guard self.webView === webView, response.isForMainFrame,
              origin?.allowsDocument(response.response.url) == true else { return .cancel }
        guard let http = response.response as? HTTPURLResponse, (200..<300).contains(http.statusCode),
              response.canShowMIMEType, http.mimeType == "text/html" else {
            endSession("The local server could not serve the bundled game page."); return .cancel
        }
        return .allow
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        navigationFailed(webView, error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        navigationFailed(webView, error)
    }

    private func navigationFailed(_ webView: WKWebView, _ error: Error) {
        let e = error as NSError
        guard self.webView === webView, !(e.domain == NSURLErrorDomain && e.code == NSURLErrorCancelled),
              !(e.domain == "WebKitErrorDomain" && e.code == 102) else { return } // policy cancellation
        endSession("Could not load OpenWar3.\n\(e.localizedDescription)")
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if self.webView === webView { endSession("The game web process stopped.") }
    }

    func webViewDidClose(_ webView: WKWebView) {
        if self.webView === webView { endSession("Game closed.") }
    }

    var canPresentDialog: Bool {
        viewIfLoaded?.window != nil && presentedViewController == nil && !isBeingDismissed
    }

    // WKWebView has no default JavaScript dialogs. Every branch (busy, denied, closed,
    // disconnected or answered) must call its completion exactly once or the page hangs.
    private enum DialogKind { case alert, confirm, prompt(String?) }

    private func dialog(_ kind: DialogKind, _ message: String, _ frame: WKFrameInfo, _ web: WKWebView,
                        answer: @escaping (String?) -> Void) {
        guard self.webView === web, origin?.trusts(frame) == true, canPresentDialog, cancelDialog == nil else {
            answer(nil); return
        }
        let alert = UIAlertController(title: "OpenWar3", message: message, preferredStyle: .alert)
        var answered = false
        let finish: (String?) -> Void = { [weak self] value in
            guard !answered else { return }
            answered = true
            self?.cancelDialog = nil
            answer(value)
        }
        cancelDialog = { finish(nil) }
        if case .prompt(let text) = kind { alert.addTextField { $0.text = text } }
        if case .alert = kind {} else {
            alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in finish(nil) })
        }
        alert.addAction(UIAlertAction(title: "OK", style: .default) { [weak alert] _ in
            finish(alert?.textFields?.first?.text ?? "")
        })
        present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        dialog(.alert, message, frame, webView) { _ in completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        dialog(.confirm, message, frame, webView) { completionHandler($0 != nil) }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        dialog(.prompt(defaultText), prompt, frame, webView, answer: completionHandler)
    }
}
