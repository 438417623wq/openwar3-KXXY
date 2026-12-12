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

// Keep the picker extension alive across dismissal and the background preparation.
// InstallStore acquires its own extension when it adopts the directory.
private final class PickedDirectoryAccess {
    let url: URL
    private let scoped: Bool
    init(_ url: URL) { self.url = url; scoped = url.startAccessingSecurityScopedResource() }
    deinit { if scoped { url.stopAccessingSecurityScopedResource() } }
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
          const call = op => window.webkit.messageHandlers.\(Self.name).postMessage(op);
          Object.defineProperty(window, 'ow3native', {value: Object.freeze({
            platform: 'ios', installBase: '/_ow3install',
            installPath: () => call('installPath'), pickInstall: () => call('pickInstall'),
            pickLocalInstall: () => call('pickLocalInstall'),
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
              origin.allowsDocument(view.url), let op = message.body as? String else {
            replyHandler(nil, "Not the game document."); return
        }
        switch op {
        case "installPath":
            DispatchQueue.global(qos: .userInitiated).async { [store] in
                let folder = store.remembered()
                DispatchQueue.main.async { replyHandler(folder, nil) }
            }
        case "pickLocalInstall":
            guard pickReply == nil else { replyHandler(nil, "A folder selection is already in progress."); return }
            guard owner.canPresentDialog else { replyHandler(nil, "Close the current panel, then choose the folder again."); return }
            pickReply = replyHandler
            showLocalPicker()
        case "pickInstall":
            guard pickReply == nil else { replyHandler(nil, "A folder selection is already in progress."); return }
            guard owner.canPresentDialog else { replyHandler(nil, "Close the current panel, then choose the folder again."); return }
            pickReply = replyHandler
            showSystemPicker()
        case "close":
            replyHandler(NSNull(), nil)
            owner.endSession("Game closed.")
        default:
            replyHandler(nil, "Unknown game operation.")
        }
    }

    private func showSystemPicker() {
        guard let owner = owner, owner.canPresentDialog else {
            finishPick(error: "Close the current panel, then choose the folder again."); return
        }
        let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.folder], asCopy: false)
        picker.allowsMultipleSelection = false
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
            nav.dismiss(animated: true) { [weak self] in self?.checkFolder(url) }
        }, onCancel: { [weak self] in
            guard let self = self, let nav = self.localPicker else { return }
            self.localPicker = nil
            nav.dismiss(animated: true) { [weak self] in self?.finishPick() }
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

    private func checkFolder(_ url: URL, afterDismiss: ((@escaping () -> Void) -> Void)? = nil) {
        guard pickReply != nil else { return }
        let access = PickedDirectoryAccess(url)
        let request = InstallSelection(timeout: checkingSeconds)
        selection = request
        owner?.showFolderCheck { [weak self] in self?.cancelSelection() }
        owner?.webView?.evaluateJavaScript("window.dispatchEvent(new CustomEvent('ow3-install-selection', {detail: 'checking'}))", completionHandler: nil)
        selectionTimer = Timer.scheduledTimer(withTimeInterval: checkingSeconds, repeats: false) { [weak self] _ in
            Task { @MainActor in
                guard let self = self, self.selection === request else { return }
                request.cancel()
                self.finishPick(error: "Checking this folder took too long. Keep the game files under On My iPhone > OpenWar3, then choose the local folder.")
            }
        }
        let begin: () -> Void = { [weak self] in
            guard let self = self, self.selection === request else { return }
            self.prepare(access, request: request)
        }
        if let afterDismiss = afterDismiss { afterDismiss(begin) } else { begin() }
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        guard controller === picker, pickReply != nil else { return }
        picker = nil
        controller.delegate = nil
        controller.presentationController?.delegate = nil
        guard urls.count == 1, let url = urls.first else {
            dismissPicker(controller) { [weak self] in
                self?.finishPick(error: "Choose one Warcraft III folder, not an individual file.")
            }
            return
        }
        checkFolder(url) { [weak self] begin in
            self?.dismissPicker(controller, completion: begin)
        }
    }

    private func dismissPicker(_ controller: UIDocumentPickerViewController, completion: @escaping () -> Void) {
        if controller.presentingViewController == nil { completion(); return }
        // Selection may already be animating the sheet out. Waiting until that transition
        // completes avoids opening the provider while Files still holds its read request.
        if controller.isBeingDismissed, let transition = controller.transitionCoordinator {
            transition.animate(alongsideTransition: nil) { _ in completion() }
        } else {
            controller.dismiss(animated: true, completion: completion)
        }
    }

    private func prepare(_ access: PickedDirectoryAccess, request: InstallSelection) {
        // A stalled provider must not serialize every subsequent folder choice behind it.
        DispatchQueue.global(qos: .userInitiated).async { [store, weak self] in
            let prepared = Result { try store.prepareSelection(access.url, request: request) }
            DispatchQueue.main.async {
                guard let self = self, self.selection === request else { request.cancel(); return }
                switch prepared {
                case .failure(let error): self.selectionFailed(error)
                case .success(let commit):
                    // Commit separately and check identity again when it returns. The request
                    // owns the atomic cancellation/deadline boundary inside InstallStore.
                    DispatchQueue.global(qos: .userInitiated).async {
                        let result = Result { try commit() }
                        DispatchQueue.main.async {
                            guard self.selection === request else { return }
                            switch result {
                            case .success(let folder): self.finishPick(folder)
                            case .failure(let error): self.selectionFailed(error)
                            }
                        }
                    }
                }
                withExtendedLifetime(access) {}
            }
        }
    }

    private func selectionFailed(_ error: Error) {
        if error is CancellationError { finishPick(); return }
        let ns = error as NSError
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
        dismissPicker(controller) { [weak self] in self?.finishPick() }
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
