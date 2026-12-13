import UIKit
import UniformTypeIdentifiers
import WebKit

/// Only the bundled engine document gets a native door. Even a file from the selected
/// install, although served on the same origin for fetch/XHR, is not a page we navigate to.
struct GameOrigin {
    let port: UInt16
    var address: String { "http://127.0.0.1:\(port)" }

    init?(_ url: URL, requestedPort: UInt16) {
        guard let number = url.port, let port = UInt16(exactly: number), port > 0,
              requestedPort == 0 || port == requestedPort else { return nil }
        self.port = port
        guard allowsDocument(url) else { return nil }
    }

    func allowsDocument(_ url: URL?) -> Bool {
        guard let url = url else { return false }
        return url.scheme == "http" && url.host == "127.0.0.1" && url.port == Int(port)
            && url.user == nil && url.password == nil
            && ["", "/", "/index.html"].contains(url.path)
    }

    @MainActor func trusts(_ frame: WKFrameInfo) -> Bool {
        let origin = frame.securityOrigin
        return frame.isMainFrame && origin.protocol == "http" && origin.host == "127.0.0.1"
            && origin.port == Int(port)
    }
}

/// A key press the player can feel. The Android controls drive a vibration motor at three
/// strengths (RtsHaptics.java); the iPhone's Taptic Engine has three impact styles to stand in.
private enum GameHaptics {
    static func impact(level: Int) {
        let style: UIImpactFeedbackGenerator.FeedbackStyle
        switch level {
        case 1: style = .light
        case 2: style = .medium
        case 3: style = .heavy
        default: return // 0 is "off"; anything else is not a level
        }
        UIImpactFeedbackGenerator(style: style).impactOccurred()
    }
}

/// A key layout the page exports: a small JSON the player keeps or sends (RtsLayoutTransfer.java
/// writes Download/Warsmash/rts and opens the share sheet; a WKWebView hands a download nowhere).
/// The file lands in the app's own Documents, which Files shows, under the same folder name.
private enum LayoutExport {
    static let folder = "Warsmash/rts"
    static let limit = 2 * 1024 * 1024 // the page's own ceiling for a layout file

    static func save(name: String, text: String) throws -> URL {
        // A plain file name and nothing else: no separator, no "..", nothing that climbs out.
        guard name.range(of: #"^[A-Za-z0-9][A-Za-z0-9._ -]{0,79}\.json$"#, options: .regularExpression) != nil,
              !name.contains("..") else { throw CocoaError(.fileWriteInvalidFileName) }
        guard let data = text.data(using: .utf8), data.count <= limit else { throw CocoaError(.fileWriteOutOfSpace) }
        let documents = try FileManager.default.url(for: .documentDirectory, in: .userDomainMask,
                                                    appropriateFor: nil, create: true)
        let directory = documents.appendingPathComponent(folder, isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let url = directory.appendingPathComponent(name)
        try data.write(to: url, options: .atomic)
        return url
    }
}

/// The about page's project links (launcher.js's six, which AndroidHost.openProjectLink opens).
/// This shell cancels every main-frame navigation off its own loopback origin, so a page link
/// could only ever do nothing; the page asks, and these — by their exact address, nothing a
/// script assembles — open in the browser. The first is the corresponding source (AGPL-3.0 §13).
enum ProjectLinks {
    static let allowed: Set<String> = [
        "https://github.com/438417623wq/openwar3-KXXY",
        "https://github.com/elevchyt/openwar3",
        "https://github.com/438417623wq/W3AndroidEngine-KXXY-CN",
        "https://github.com/nikoltu/W3AndroidEngine",
        "https://github.com/Veigar890/Warsmash-Mobile-MOBA",
    ]

    /// The URL, when `text` is one of `allowed` exactly as written; nil for anything else.
    static func url(_ text: Any?) -> URL? {
        guard let text = text as? String, allowed.contains(text), let url = URL(string: text),
              url.scheme == "https", url.host == "github.com" else { return nil }
        return url
    }
}

@MainActor
final class GameBridge: NSObject, WKScriptMessageHandlerWithReply, UIDocumentPickerDelegate,
                        UIAdaptivePresentationControllerDelegate {
    static let name = "ow3"
    private weak var owner: GameViewController? // WKUserContentController retains the handler.
    private let origin: GameOrigin
    private let store: InstallStore
    private var picker: UIDocumentPickerViewController?
    private var localPicker: UINavigationController?
    private var pickReply: ((Any?, String?) -> Void)?
    private var selection: InstallSelection?
    private var selectionTimer: Timer?
    private let checkingSeconds: TimeInterval

    init(owner: GameViewController, origin: GameOrigin, store: InstallStore, checkingSeconds: TimeInterval = 30) {
        self.owner = owner
        self.origin = origin
        self.store = store
        self.checkingSeconds = checkingSeconds
    }

    func attach(to content: WKUserContentController) {
        content.addScriptMessageHandler(self, contentWorld: .page, name: Self.name)
        let script = """
        (() => {
          if (window !== window.top || location.origin !== '\(origin.address)') return;
          const call = (op, args) => window.webkit.messageHandlers.\(Self.name).postMessage(args ? Object.assign({op: op}, args) : op);
          Object.defineProperty(window, 'ow3native', {value: Object.freeze({
            platform: 'ios', installBase: '/_ow3install',
            installPath: () => call('installPath'), pickInstall: () => call('pickInstall'),
            pickLocalInstall: () => call('pickLocalInstall'), pickMpqInstall: () => call('pickMpqInstall'),
            // A key's tap under the finger: fire and forget, never awaited by the controls.
            haptic: level => { void call('haptic', {level: level}).catch(() => {}); },
            // A key layout saved where Files shows it; resolves to {path} for the player to be told.
            exportLayout: (name, text) => call('exportLayout', {name: name, text: text}),
            // One of the about page's project addresses, opened in the browser; anything else is refused.
            openLink: url => call('openLink', {url: url}),
            servers: async () => [], onServers: () => () => {}
          })});
          window.close = () => { void call('close'); };
        })();
        """
        content.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentStart,
                                           forMainFrameOnly: true, in: .page))
    }

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard let owner = owner, let view = owner.webView, message.webView === view,
              message.name == Self.name, origin.trusts(message.frameInfo),
              origin.allowsDocument(view.url) else {
            replyHandler(nil, "Not the game document."); return
        }
        // A plain operation by name, or one that carries arguments ({op, …}).
        let op: String
        var argument: [String: Any] = [:]
        if let name = message.body as? String {
            op = name
        } else if let body = message.body as? [String: Any], let name = body["op"] as? String {
            op = name
            argument = body
        } else {
            replyHandler(nil, "Not a game operation."); return
        }
        switch op {
        case "installPath":
            DispatchQueue.global(qos: .userInitiated).async { [store] in
                let folder = store.remembered()
                DispatchQueue.main.async { replyHandler(folder, nil) }
            }
        case "pickLocalInstall", "pickInstall", "pickMpqInstall":
            guard pickReply == nil else { replyHandler(nil, "A folder selection is already in progress."); return }
            guard owner.canPresentDialog else { replyHandler(nil, "Close the current panel, then choose the folder again."); return }
            pickReply = replyHandler
            if op == "pickLocalInstall" { showLocalPicker() }
            else { showSystemPicker(archives: op == "pickMpqInstall") }
        case "close":
            replyHandler(NSNull(), nil)
            owner.endSession("Game closed.")
        case "haptic":
            replyHandler(NSNull(), nil)
            GameHaptics.impact(level: argument["level"] as? Int ?? 0)
        case "openLink":
            // By exact address, so the page can never send the player anywhere but these projects.
            guard let url = ProjectLinks.url(argument["url"]) else { replyHandler(nil, "Not one of the about page's project links."); return }
            replyHandler(["opened": true], nil)
            UIApplication.shared.open(url)
        case "exportLayout":
            guard let name = argument["name"] as? String, let text = argument["text"] as? String else {
                replyHandler(nil, "No layout was given."); return
            }
            do {
                let file = try LayoutExport.save(name: name, text: text)
                replyHandler(["path": LayoutExport.folder + "/" + file.lastPathComponent], nil)
                // The file is saved whatever the share sheet does: if a panel is already up, Files
                // still shows it.
                guard owner.canPresentDialog else { return }
                let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
                sheet.popoverPresentationController?.sourceView = owner.view
                sheet.popoverPresentationController?.sourceRect =
                    CGRect(x: owner.view.bounds.midX, y: owner.view.bounds.midY, width: 1, height: 1)
                owner.present(sheet, animated: true)
            } catch {
                replyHandler(nil, error.localizedDescription)
            }
        default:
            replyHandler(nil, "Unknown game operation.")
        }
    }

    private func showSystemPicker(archives: Bool = false) {
        guard let owner = owner, owner.canPresentDialog else {
            finishPick(error: "Close the current panel, then choose the folder again."); return
        }
        // Files has no standard MPQ type. Import individual copies and let InstallStore
        // filter their names. Folder access continues to use the original URL in place.
        let picker = UIDocumentPickerViewController(forOpeningContentTypes: archives ? [.data] : [.folder], asCopy: archives)
        picker.allowsMultipleSelection = archives
        picker.directoryURL = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first
        picker.delegate = self
        self.picker = picker
        owner.present(picker, animated: true) { [weak self, weak picker] in
            guard let self = self, let picker = picker, self.picker === picker else { return }
            picker.presentationController?.delegate = self
        }
        picker.presentationController?.delegate = self
    }

    private func showLocalPicker() {
        guard let owner = owner,
              let root = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first else {
            finishPick(error: "OpenWar3's local folder is unavailable."); return
        }
        let folders = LocalFolderPicker(root: root, onOpen: { [weak self] url in
            guard let self = self, let nav = self.localPicker, self.pickReply != nil else { return }
            nav.presentationController?.delegate = nil
            self.localPicker = nil
            self.checkSelection(.folder(url))
            nav.dismiss(animated: true)
        }, onCancel: { [weak self] in
            guard let self = self, let nav = self.localPicker else { return }
            nav.presentationController?.delegate = nil
            self.finishPick()
            nav.dismiss(animated: true)
        }, onBrowse: { [weak self] in
            guard let self = self, let nav = self.localPicker else { return }
            self.localPicker = nil
            nav.dismiss(animated: true) { [weak self] in self?.showSystemPicker() }
        })
        let nav = UINavigationController(rootViewController: folders)
        localPicker = nav
        owner.present(nav, animated: true) { [weak self, weak nav] in
            guard let self = self, let nav = nav, self.localPicker === nav else { return }
            nav.presentationController?.delegate = self
        }
    }

    private enum SelectionSource: Sendable {
        case folder(URL)
        case archives([URL])
    }

    private func checkSelection(_ source: SelectionSource) {
        guard pickReply != nil else { return }
        let importing: Bool
        switch source {
        case .folder: importing = false
        case .archives: importing = true
        }
        // The system has already materialized individual files, but saving multiple large
        // archives may take longer than checking the top of a directory.
        let timeout = importing ? 300 : checkingSeconds
        let request = InstallSelection(timeout: timeout)
        selection = request
        owner?.showFolderCheck(importing: importing) { [weak self] in self?.cancelSelection() }
        let stage = importing ? "importing" : "checking"
        owner?.webView?.evaluateJavaScript("window.dispatchEvent(new CustomEvent('ow3-install-selection', {detail: '\(stage)'}))", completionHandler: nil)
        selectionTimer = Timer.scheduledTimer(withTimeInterval: timeout, repeats: false) { [weak self] _ in
            Task { @MainActor in
                guard let self = self, self.selection === request else { return }
                request.cancel()
                if importing { self.finishPick(error: Self.importTimeout) }
                else { self.finishPick(error: "Checking this folder took too long. Keep the game files under On My iPhone > OpenWar3, then choose the local folder.") }
            }
        }
        runSelection(request, source: source, importing: importing)
    }

    private static let importTimeout = "保存 MPQ 超时，请检查本机存储空间后重试。"

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        guard controller === picker, pickReply != nil else { return }
        picker = nil
        controller.delegate = nil
        controller.presentationController?.delegate = nil
        if controller.allowsMultipleSelection {
            if urls.isEmpty { finishPick() }
            else { checkSelection(.archives(urls)) }
            dismissPicker(controller)
            return
        }
        guard urls.count == 1, let url = urls.first else {
            finishPick(error: "Choose one Warcraft III folder, not an individual file.")
            dismissPicker(controller)
            return
        }
        // The delegate callback is the selection event. Start validation immediately on a
        // worker; dismissal is only cleanup and must not be the sole path to the result.
        checkSelection(.folder(url))
        dismissPicker(controller)
    }

    private func dismissPicker(_ controller: UIDocumentPickerViewController) {
        guard controller.presentingViewController != nil, !controller.isBeingDismissed else { return }
        controller.dismiss(animated: true)
    }

    private func runSelection(_ request: InstallSelection, source: SelectionSource, importing: Bool) {
        // A stalled provider must not serialize every subsequent folder choice behind it.
        // Security-scope acquisition and all provider/bookmark work stay off the main actor.
        let store = self.store
        DispatchQueue.global(qos: .userInitiated).async { [weak self, store, source] in
            let prepared = Result { () throws -> (() throws -> [String: Any]) in
                switch source {
                case .folder(let url): return try store.prepareSelection(url, request: request)
                case .archives(let urls): return try store.prepareArchives(urls, request: request)
                }
            }
            DispatchQueue.main.async {
                guard let self = self, self.selection === request else { request.cancel(); return }
                switch prepared {
                case .failure(let error): self.selectionFailed(error, importing: importing)
                case .success(let commit):
                    // Commit separately and check identity again when it returns. The request
                    // owns the atomic cancellation/deadline boundary inside InstallStore.
                    DispatchQueue.global(qos: .userInitiated).async {
                        let result = Result { try commit() }
                        DispatchQueue.main.async {
                            guard self.selection === request else { return }
                            switch result {
                            case .success(let folder): self.finishPick(folder)
                            case .failure(let error): self.selectionFailed(error, importing: importing)
                            }
                        }
                    }
                }
            }
        }
    }

    private func selectionFailed(_ error: Error, importing: Bool) {
        if error is CancellationError { finishPick(); return }
        let ns = error as NSError
        if importing {
            let timedOut = ns.domain == NSURLErrorDomain && ns.code == NSURLErrorTimedOut
            finishPick(error: timedOut ? Self.importTimeout : error.localizedDescription)
            return
        }
        if ns.domain == NSURLErrorDomain && ns.code == NSURLErrorTimedOut {
            finishPick(error: "Checking this folder took too long. Copy the complete game folder to On My iPhone, then try again.")
        } else {
            finishPick(error: "Could not read this folder: \(error.localizedDescription)")
        }
    }

    private func cancelSelection() {
        selection?.cancel()
        finishPick()
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        guard controller === picker else { return }
        controller.delegate = nil
        picker = nil
        controller.presentationController?.delegate = nil
        finishPick()
        dismissPicker(controller)
    }

    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        if presentationController.presentedViewController === picker || presentationController.presentedViewController === localPicker { cancelSelection() }
    }

    private func finishPick(_ value: Any = NSNull(), error: String? = nil) {
        selectionTimer?.invalidate(); selectionTimer = nil
        selection?.cancel()
        selection = nil
        picker?.delegate = nil
        picker = nil
        localPicker = nil
        owner?.hideFolderCheck()
        let reply = pickReply
        pickReply = nil
        if let error = error { owner?.showNotice(error) }
        reply?(error == nil ? value : nil, error)
    }

    func invalidate() {
        selection?.cancel()
        finishPick()
        owner = nil
    }
}
