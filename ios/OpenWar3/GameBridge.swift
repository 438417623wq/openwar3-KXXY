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

@MainActor
final class GameBridge: NSObject, WKScriptMessageHandlerWithReply, UIDocumentPickerDelegate,
                        UIAdaptivePresentationControllerDelegate {
    static let name = "ow3"
    private weak var owner: GameViewController? // WKUserContentController retains the handler.
    private let origin: GameOrigin
    private let store: InstallStore
    private let io = DispatchQueue(label: "dev.openwar3.install-picker", qos: .userInitiated)
    private weak var picker: UIDocumentPickerViewController?
    private var pickReply: ((Any?, String?) -> Void)?

    init(owner: GameViewController, origin: GameOrigin, store: InstallStore) {
        self.owner = owner
        self.origin = origin
        self.store = store
    }

    func attach(to content: WKUserContentController) {
        content.addScriptMessageHandler(self, contentWorld: .page, name: Self.name)
        // src/assets/nativeInstall.ts: only these four calls are required. In particular
        // platform isn't "android": ordinary coarse-pointer controls belong to the engine.
        let script = """
        (() => {
          if (window !== window.top || location.origin !== '\(origin.address)') return;
          const call = op => window.webkit.messageHandlers.\(Self.name).postMessage(op);
          Object.defineProperty(window, 'ow3native', {value: Object.freeze({
            platform: 'ios', installBase: '/_ow3install',
            installPath: () => call('installPath'), pickInstall: () => call('pickInstall'),
            servers: async () => [], onServers: () => () => {}
          })});
          // exitApp() uses window.close() outside Android. WKWebView ignores that on a
          // non-popup window. End the game session, never forcibly exit the iOS process.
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
              let op = message.body as? String else {
            replyHandler(nil, "Not the game document."); return
        }
        switch op {
        case "installPath":
            io.async { [store] in
                let folder = store.remembered()
                DispatchQueue.main.async { replyHandler(folder, nil) }
            }
        case "pickInstall":
            guard pickReply == nil, owner.canPresentDialog else {
                replyHandler(NSNull(), nil); return
            }
            let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.folder], asCopy: false)
            picker.allowsMultipleSelection = false
            picker.directoryURL = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first
            picker.delegate = self
            self.picker = picker
            pickReply = replyHandler
            owner.present(picker, animated: true)
            picker.presentationController?.delegate = self
        case "close":
            replyHandler(NSNull(), nil)
            owner.endSession("Game closed.")
        default:
            replyHandler(nil, "Unknown game operation.")
        }
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        guard controller === picker else { return }
        picker = nil // An ensuing sheet dismissal is not a cancellation of this read.
        guard urls.count == 1, let url = urls.first else { finishPick(NSNull()); return }
        io.async { [store, weak self] in
            let result = Result { () throws -> [String: Any] in
                guard url.isFileURL, (url.host ?? "").isEmpty else { throw FolderError.notLocal }
                let scoped = url.startAccessingSecurityScopedResource()
                defer { if scoped { url.stopAccessingSecurityScopedResource() } }
                let v = try url.resourceValues(forKeys: [.isDirectoryKey, .isUbiquitousItemKey, .volumeIsLocalKey])
                guard v.isDirectory == true, v.isUbiquitousItem != true, v.volumeIsLocal != false else {
                    throw FolderError.notLocal
                }
                return try store.select(url)
            }
            DispatchQueue.main.async {
                guard let self = self, self.pickReply != nil else { return }
                switch result {
                case .success(let folder): self.finishPick(folder)
                case .failure(let error):
                    // gate.ts treats null as retryable; its picker call has no rejection
                    // handler. Keep the actual error visible even while Files is dismissing.
                    self.owner?.showNotice(error.localizedDescription)
                    self.finishPick(NSNull())
                }
            }
        }
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        if controller === picker { finishPick(NSNull()) }
    }

    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        if presentationController.presentedViewController === picker { finishPick(NSNull()) }
    }

    private func finishPick(_ value: Any) {
        picker = nil
        let reply = pickReply
        pickReply = nil
        reply?(value, nil)
    }

    func invalidate() {
        owner = nil
        picker?.delegate = nil
        finishPick(NSNull())
    }
}

private enum FolderError: LocalizedError {
    case notLocal
    var errorDescription: String? { "Choose a local Warcraft III folder under On My iPhone." }
}
