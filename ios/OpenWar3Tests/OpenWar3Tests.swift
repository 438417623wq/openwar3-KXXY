import XCTest
import UIKit
import WebKit
@testable import OpenWar3

// A pair of archive NAMES, not Warcraft data. The unequal guards catch returning the
// prefix (or applying the range twice); NUL and 0xff catch a text/UTF-8 round trip.
private let archive = Data([0x71, 0x72, 0x00, 0xff, 0x80, 0x41, 0x7f, 0x73, 0x74])
private let expectedSlice = Data([0x00, 0xff, 0x80, 0x41])

private final class Fixture {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
    let suite: String
    let defaults: UserDefaults
    let store: InstallStore
    var install: URL { root.appendingPathComponent("Classic", isDirectory: true) }
    var web: URL { root.appendingPathComponent("web", isDirectory: true) }

    init() throws {
        let suite = "dev.openwar3.tests." + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        self.suite = suite
        self.defaults = defaults
        self.store = InstallStore(defaults: defaults)
        for path in ["Classic/Maps/Test", "web/assets"] {
            try FileManager.default.createDirectory(at: root.appendingPathComponent(path), withIntermediateDirectories: true)
        }
        try archive.write(to: install.appendingPathComponent("War3.mpq"))
        try Data([0x42]).write(to: install.appendingPathComponent("War3x.mpq"))
        try Data([0x53]).write(to: install.appendingPathComponent("Maps/Test/Local.w3x"))
        try Data([0x64]).write(to: install.appendingPathComponent("unlisted.txt"))
        try Data("<!doctype html><title>Fixture</title><script src='/assets/probe.js'></script>".utf8)
            .write(to: web.appendingPathComponent("index.html"))
        try Data("document.documentElement.dataset.earlyPlatform = window.ow3native?.platform ?? 'missing'".utf8)
            .write(to: web.appendingPathComponent("assets/probe.js"))
    }

    func remove() throws {
        defaults.removePersistentDomain(forName: suite)
        try FileManager.default.removeItem(at: root)
    }
}

private struct CheckError: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}

final class OpenWar3Tests: XCTestCase {
    // Async XCTest methods yield the main run loop to the listener, WebKit, and Files. No
    // blocking wait in setUp, tearDown, a navigation delegate or a JS completion handler.
    private func fixture(selected: Bool = false) async throws -> Fixture {
        let f = try Fixture()
        addTeardownBlock { try f.remove() }
        if selected { _ = try XCTUnwrap(f.store.select(f.install)["path"] as? String) }
        return f
    }

    func testStoreManifestBookmarkAndBytes() async throws {
        let f = try await fixture()
        XCTAssertEqual(f.store.remembered()["valid"] as? Bool, false)
        XCTAssertNotNil(try f.store.select(f.install)["path"] as? String)
        let restored = InstallStore(defaults: f.defaults)
        XCTAssertEqual(restored.remembered()["valid"] as? Bool, true)
        let manifest = try XCTUnwrap(JSONSerialization.jsonObject(with: restored.manifest()) as? [String: Any])
        XCTAssertEqual(Set(manifest["archives"] as? [String] ?? []), ["War3.mpq", "War3x.mpq"])
        XCTAssertEqual((manifest["sizes"] as? [String: Int])?["War3.mpq"], archive.count)
        XCTAssertEqual(manifest["maps"] as? [String], ["Maps\\Test\\Local.w3x"])
        XCTAssertThrowsError(try restored.open("unlisted.txt"))
        let file = try restored.open("War3.mpq")
        defer { try? file.handle.close() }
        XCTAssertEqual(file.size, Int64(archive.count))
        XCTAssertTrue(file.requiresRange)
        try file.handle.seek(toOffset: 2)
        XCTAssertEqual(try file.handle.read(upToCount: 4), expectedSlice)
        // Removing a required archive isn't a first run: the folder can be chosen again.
        try FileManager.default.removeItem(at: f.install.appendingPathComponent("War3x.mpq"))
        let changed = restored.remembered()
        XCTAssertEqual(changed["present"] as? Bool, true)
        XCTAssertEqual(changed["valid"] as? Bool, false)
        XCTAssertNotNil(changed["path"] as? String)
    }

    func testAuthenticatedLoopbackAndRangedReads() async throws {
        let f = try await fixture(selected: true)
        let server = GameServer(webRoot: f.web, store: f.store)
        defer { server.stop() }
        let base: URL = try await withCheckedThrowingContinuation { c in
            server.start(port: 0) { c.resume(with: $0) }
        }
        let origin = try XCTUnwrap(GameOrigin(base, requestedPort: 0))
        XCTAssertFalse(origin.allowsDocument(URL(string: "\(origin.address)/_ow3install/manifest.json")))
        XCTAssertFalse(origin.allowsDocument(URL(string: "https://127.0.0.1:\(origin.port)/")))
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieStorage = nil
        config.httpShouldSetCookies = false
        config.timeoutIntervalForRequest = 10
        let session = URLSession(configuration: config)
        defer { session.invalidateAndCancel() }
        func read(_ route: String, method: String = "GET", authenticated: Bool = true,
                  range: String? = nil) async throws -> (Data, HTTPURLResponse) {
            let url = try XCTUnwrap(URL(string: route, relativeTo: base)?.absoluteURL)
            var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData)
            request.httpMethod = method
            if authenticated { request.setValue("ow3_ios_session=" + server.token, forHTTPHeaderField: "Cookie") }
            if let range = range { request.setValue(range, forHTTPHeaderField: "Range") }
            let (data, response) = try await session.data(for: request)
            return (data, try XCTUnwrap(response as? HTTPURLResponse))
        }
        for route in ["/", "/_ow3install/manifest.json"] {
            let (_, denied) = try await read(route, authenticated: false)
            XCTAssertTrue((400..<500).contains(denied.statusCode), "Unauthenticated \(route): \(denied.statusCode)")
        }
        let (manifest, listed) = try await read("/_ow3install/manifest.json")
        XCTAssertEqual(listed.statusCode, 200)
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: manifest) as? [String: Any])
        XCTAssertEqual((json["sizes"] as? [String: Int])?["War3.mpq"], archive.count)
        let file = "/_ow3install/file?path=War3.mpq"
        let (_, head) = try await read(file, method: "HEAD")
        XCTAssertEqual(head.statusCode, 200)
        XCTAssertEqual(head.value(forHTTPHeaderField: "X-OW3-Size") ?? head.value(forHTTPHeaderField: "Content-Length"), String(archive.count))
        let (slice, partial) = try await read(file + "&offset=2&length=4")
        XCTAssertEqual(partial.statusCode, 200)
        XCTAssertEqual(slice, expectedSlice)
        let (ranged, response) = try await read(file, range: "bytes=2-5")
        XCTAssertEqual(response.statusCode, 206)
        XCTAssertEqual(response.value(forHTTPHeaderField: "Content-Range"), "bytes 2-5/\(archive.count)")
        XCTAssertEqual(ranged, expectedSlice)
        let (queryBytes, queryRange) = try await read(file + "&range=2-5")
        XCTAssertEqual(queryRange.statusCode, 206)
        XCTAssertEqual(queryRange.value(forHTTPHeaderField: "Content-Range"), "bytes 2-5/\(archive.count)")
        XCTAssertEqual(queryBytes, expectedSlice)
        let (_, wholeArchive) = try await read(file)
        XCTAssertEqual(wholeArchive.statusCode, 416, "Never serve a whole MPQ to a ranged reader")
        let (_, invalid) = try await read(file + "&offset=9&length=1")
        XCTAssertEqual(invalid.statusCode, 416)
    }

    @MainActor private func until<T>(_ description: String, seconds: TimeInterval = 25,
                                     _ probe: () async throws -> T?) async throws -> T {
        let deadline = ProcessInfo.processInfo.systemUptime + seconds
        repeat {
            if let value = try await probe() { return value }
            try await Task.sleep(nanoseconds: 50_000_000)
        } while ProcessInfo.processInfo.systemUptime < deadline
        throw CheckError(message: "Timed out waiting for \(description)")
    }

    @MainActor private func page(_ host: GameViewController) async throws -> WKWebView {
        try await until("bundled HTTP document") {
            if let reason = host.stoppedMessage { throw CheckError(message: reason) }
            guard let web = host.webView, web.url?.scheme == "http", !web.isLoading else { return nil }
            let ready = try await web.evaluateJavaScript("(document.readyState === 'interactive' || document.readyState === 'complete') && location.protocol === 'http:' && window.ow3native?.platform === 'ios'")
            return ready as? Bool == true ? web : nil
        }
    }

    @MainActor private func show(_ controller: GameViewController) async throws -> UIWindow {
        // Hosted tests may start before the app's scene has connected. Wait for it rather
        // than creating a scene-less window (UIKit cannot present a document picker there).
        let scene: UIWindowScene = try await until("test host scene") {
            UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
                .first { $0.activationState == .foregroundActive }
        }
        let previous = scene.windows.first { $0.isKeyWindow }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = controller
        window.makeKeyAndVisible()
        addTeardownBlock { @MainActor in
            // Finish the server and sheet lifecycle before the next test replaces its window.
            await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
                controller.stop { done.resume() }
            }
            window.isHidden = true
            window.rootViewController = nil
            previous?.makeKeyAndVisible()
        }
        return window
    }

    @MainActor func testWebKitDocumentStartFetchSyncXHRAndStableOrigin() async throws {
        let f = try await fixture(selected: true)
        let storage = WKWebsiteDataStore.nonPersistent()
        func host() -> GameViewController {
            GameViewController(webRoot: f.web, store: f.store, defaults: f.defaults, makeDataStore: { storage })
        }
        let first = host()
        let window = try await show(first)
        let web = try await page(first)
        let url = try XCTUnwrap(web.url)
        let port = try XCTUnwrap(url.port)
        XCTAssertEqual(f.defaults.integer(forKey: GameViewController.portKey), port)
        let early = try await web.evaluateJavaScript("document.documentElement.dataset.earlyPlatform") as? String
        XCTAssertEqual(early, "ios")
        let bridge = try await web.callAsyncJavaScript("""
            const n = window.ow3native;
            return { origin: location.origin, base: n.installBase, valid: (await n.installPath()).valid,
                     servers: await n.servers(), unsub: typeof n.onServers(() => {}),
                     cookieHidden: !document.cookie.includes('ow3_ios_session') };
            """, arguments: [:], in: nil, contentWorld: .page)
        let state = try XCTUnwrap(bridge as? [String: Any])
        XCTAssertEqual(state["origin"] as? String, "http://127.0.0.1:\(port)")
        XCTAssertEqual(state["base"] as? String, "/_ow3install")
        XCTAssertEqual(state["valid"] as? Bool, true)
        XCTAssertEqual((state["servers"] as? [Any])?.count, 0)
        XCTAssertEqual(state["unsub"] as? String, "function")
        XCTAssertEqual(state["cookieHidden"] as? Bool, true)

        let part = "/_ow3install/file?path=War3.mpq&offset=2&length=4"
        let fetchResult = try await web.callAsyncJavaScript("""
            const response = await fetch(part);
            return { status: response.status, bytes: Array.from(new Uint8Array(await response.arrayBuffer())) };
            """, arguments: ["part": part], in: nil, contentWorld: .page)
        let fetched = try XCTUnwrap(fetchResult as? [String: Any])
        XCTAssertEqual(fetched["status"] as? Int, 200)
        XCTAssertEqual(fetched["bytes"] as? [Int], expectedSlice.map(Int.init))

        // Let the async request finish before making a separate sync request. Polling
        // evaluateJavaScript from Swift while sync XHR runs hides which stage stalls.
        print("WebKit MPQ slice: async fetch completed; starting synchronous XHR")
        let xhrResult = try await web.evaluateJavaScript("""
            (() => {
              const xhr = new XMLHttpRequest(); xhr.open('GET', '\(part)', false);
              xhr.overrideMimeType('text/plain; charset=x-user-defined'); xhr.send();
              localStorage.setItem('fixture-key', 'survives');
              return { status: xhr.status, bytes: Array.from(xhr.responseText, c => c.charCodeAt(0) & 255) };
            })()
            """)
        let xhr = try XCTUnwrap(xhrResult as? [String: Any])
        XCTAssertEqual(xhr["status"] as? Int, 200)
        XCTAssertEqual(xhr["bytes"] as? [Int], expectedSlice.map(Int.init))

        // The old listener is still the peer occupying the saved port. A second boot must
        // fail closed, not send a cookie/request there, nor silently change storage origin.
        let blocked = host()
        blocked.loadViewIfNeeded()
        let reason: String = try await until("occupied saved port refusal") { blocked.stoppedMessage }
        XCTAssertTrue(reason.contains(String(port)), reason)
        XCTAssertNil(blocked.webView)
        XCTAssertEqual(f.defaults.integer(forKey: GameViewController.portKey), port)
        await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in
            first.stop { done.resume() }
        }
        let second = host()
        defer { second.stop() }
        window.rootViewController = second
        let reopened = try await page(second)
        XCTAssertEqual(reopened.url?.port, port)
        let stored = try await reopened.evaluateJavaScript("localStorage.getItem('fixture-key')")
        XCTAssertEqual(stored as? String, "survives")
    }

    @MainActor func testASelectedFolderClosesPickerAndReturnsManifest() async throws {
        let f = try await fixture()
        let host = GameViewController(webRoot: f.web, store: f.store, defaults: f.defaults,
                                      makeDataStore: { .nonPersistent() })
        _ = try await show(host)
        let web = try await page(host)
        _ = try await web.evaluateJavaScript("void window.ow3native.pickInstall().then(x => { window.pickedFolder = x; }, e => { window.pickedFolder = {error: String(e)}; }); true")
        let picker: UIDocumentPickerViewController = try await until("folder picker") {
            guard let p = host.presentedViewController as? UIDocumentPickerViewController,
                  p.viewIfLoaded?.window != nil, !p.isBeingPresented else { return nil }
            return p
        }
        picker.delegate?.documentPicker?(picker, didPickDocumentsAt: [f.install])
        let picked: [String: Any] = try await until("selected directory reply") {
            try await web.evaluateJavaScript("window.pickedFolder || null") as? [String: Any]
        }
        XCTAssertNil(picked["error"], String(describing: picked["error"]))
        XCTAssertEqual(picked["path"] as? String, f.install.path)
        let _: Bool = try await until("folder picker dismissed") {
            host.presentedViewController == nil ? true : nil
        }
        XCTAssertFalse(host.view.subviews.contains { $0.accessibilityIdentifier == "ow3-folder-check" })
        let manifest = try await web.callAsyncJavaScript("return await (await fetch('/_ow3install/manifest.json')).json();",
                                                       arguments: [:], in: nil, contentWorld: .page)
        let listed = try XCTUnwrap(manifest as? [String: Any])
        XCTAssertEqual(Set(listed["archives"] as? [String] ?? []), ["War3.mpq", "War3x.mpq"])
    }

    @MainActor func testBundledMpqPickerAllowsMultipleFilesAndCancels() async throws {
        let (host, web) = try await bundledDist()
        _ = try await web.evaluateJavaScript("document.querySelector('.ios-kxxy-launcher #stop-browser').click(); true")
        let picker: UIDocumentPickerViewController = try await until("MPQ file picker") {
            guard let p = host.presentedViewController as? UIDocumentPickerViewController,
                  p.viewIfLoaded?.window != nil, !p.isBeingPresented else { return nil }
            return p
        }
        XCTAssertTrue(picker.allowsMultipleSelection)
        picker.delegate?.documentPickerWasCancelled?(picker)
        let _: Bool = try await until("MPQ cancellation releases the launcher") {
            guard host.presentedViewController == nil else { return nil }
            let ready = try await web.evaluateJavaScript("""
                !!document.querySelector('.ios-kxxy-launcher #stop-browser:not(:disabled)') &&
                document.querySelector('.ios-kxxy-launcher #status')?.textContent.includes('未选择文件')
                """)
            return ready as? Bool == true ? true : nil
        }
    }

    /// The bundled page is the KXXY launcher, the APK's own 资源管理 screen, over the same native
    /// folder door: real compiled dist, no fake WebGL and no injected HTML. A headless simulator
    /// which explicitly reaches the engine's no-GPU screen still ran its entry module.
    @MainActor func testBundledDistLauncherOpensFolderPickerAndCanCancel() async throws {
        let (host, web) = try await bundledDist()
        let picker = try await openPicker(from: host, web: web)
        XCTAssertFalse(picker.allowsMultipleSelection)
        picker.delegate?.documentPickerWasCancelled?(picker)
        picker.dismiss(animated: false)
        let _: Bool = try await until("launcher ready again after cancellation") {
            guard host.presentedViewController == nil else { return nil }
            let ok = try await web.evaluateJavaScript("""
                !!document.querySelector('.ios-kxxy-launcher #replace:not(:disabled)') &&
                document.querySelector('.ios-kxxy-launcher #status')?.textContent.includes('未选择') &&
                !document.querySelector('.ios-kxxy-launcher #status').classList.contains('error')
                """)
            return ok as? Bool == true ? true : nil
        }
        _ = try await web.evaluateJavaScript("document.querySelector('.ios-kxxy-launcher #replace').click(); true")
        let _: UIDocumentPickerViewController = try await until("folder chooser reopened") {
            guard let picker = host.presentedViewController as? UIDocumentPickerViewController,
                  !picker.isBeingPresented else { return nil }
            return picker
        }
    }

    /// Sound on the iPhone, without a finger on the screen: the bundled page declares itself a
    /// playback session, and an AudioContext made by nobody's tap runs — the two gates that left
    /// the 0.4.30 shell silent (docs/ios.md, 声音). The KXXY key layer's two native doors are
    /// exercised on the same page: a layout file saved where Files shows it, and a key's haptic.
    @MainActor func testBundledDistSoundSessionLayoutExportAndHaptics() async throws {
        let (host, web) = try await bundledDist()
        let audio = try await web.callAsyncJavaScript("""
            const ctx = new AudioContext();
            for (let i = 0; i < 200 && ctx.state !== 'running'; i++) await new Promise(r => setTimeout(r, 25));
            return { declared: navigator.audioSession?.type ?? 'absent', state: ctx.state };
            """, arguments: [:], in: nil, contentWorld: .page)
        let sound = try XCTUnwrap(audio as? [String: Any])
        XCTAssertEqual(sound["declared"] as? String, "playback", "the page must say it plays, or the silent switch mutes it")
        XCTAssertEqual(sound["state"] as? String, "running", "an AudioContext must run without a user gesture")

        let exported = try await web.callAsyncJavaScript(
            "return await window.ow3native.exportLayout('kxxy-test.json', JSON.stringify({version: 1}));",
            arguments: [:], in: nil, contentWorld: .page)
        let saved = try XCTUnwrap(exported as? [String: Any])
        XCTAssertEqual(saved["path"] as? String, "Warsmash/rts/kxxy-test.json")
        let documents = try XCTUnwrap(FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first)
        XCTAssertEqual(try String(contentsOf: documents.appendingPathComponent("Warsmash/rts/kxxy-test.json"), encoding: .utf8),
                       #"{"version":1}"#)
        _ = try await until("the layout's share sheet") { host.presentedViewController is UIActivityViewController ? true : nil }
        host.presentedViewController?.dismiss(animated: false)
        try? FileManager.default.removeItem(at: documents.appendingPathComponent("Warsmash"))

        let refused = try await web.callAsyncJavaScript(
            "return await window.ow3native.exportLayout('../outside.json', 'x').then(() => 'written', e => String(e));",
            arguments: [:], in: nil, contentWorld: .page)
        XCTAssertNotEqual(refused as? String, "written", "a name that is not a plain file name is refused")
        XCTAssertFalse(FileManager.default.fileExists(atPath: documents.appendingPathComponent("outside.json").path))
        let haptic = try await web.callAsyncJavaScript(
            "window.ow3native.haptic(2); await new Promise(r => setTimeout(r, 100)); return 'alive';",
            arguments: [:], in: nil, contentWorld: .page)
        XCTAssertEqual(haptic as? String, "alive")
        XCTAssertNil(host.stoppedMessage)
    }

    /// The launcher's about page, on the same bundled page: the APK's five project addresses are
    /// links, and the shell opens exactly those five — by their exact text, so no page script can
    /// send the player anywhere else (AGPL-3.0 §13: the first of them is this app's own source).
    /// The licence texts the page says are in the box are read out of it, in the dialog.
    @MainActor func testBundledDistAboutPageLinksAndLicences() async throws {
        let (host, web) = try await bundledDist()
        XCTAssertEqual(ProjectLinks.allowed.count, 5)
        for address in ProjectLinks.allowed {
            XCTAssertEqual(ProjectLinks.url(address)?.absoluteString, address)
        }
        for refused: Any? in ["https://github.com/438417623wq/openwar3-KXXY/", "https://github.com/438417623wq/openwar3-KXXY?tab=readme",
                              "https://github.com/elevchyt/openwar3/blob/main/LICENSE", "http://github.com/elevchyt/openwar3",
                              "https://github.com.evil.example/elevchyt/openwar3", "https://example.com/", "elevchyt/openwar3", "", nil, 7] {
            XCTAssertNil(ProjectLinks.url(refused), "\(refused ?? "nil") is not one of the five addresses")
        }
        let declined = try await web.callAsyncJavaScript(
            "return await window.ow3native.openLink('https://example.com/not-a-project').then(() => 'opened', e => String(e));",
            arguments: [:], in: nil, contentWorld: .page)
        XCTAssertNotEqual(declined as? String, "opened", "an address that is not one of the five is not opened")

        _ = try await web.evaluateJavaScript("document.querySelector('.ios-kxxy-launcher #about').click(); true")
        let links = try await web.evaluateJavaScript(
            "[...document.querySelectorAll('.ios-kxxy-launcher #dialog-content a.project-link')].map(a => a.getAttribute('href'))") as? [String]
        XCTAssertEqual(Set(links ?? []), ProjectLinks.allowed, "the about page lists the five projects, as written in the shell")
        let targetLinks = try await web.evaluateJavaScript(
            "document.querySelectorAll('.ios-kxxy-launcher #dialog-content a.project-link[target]').length") as? Int
        XCTAssertEqual(targetLinks, 0, "a link that asked for a new window would do nothing in this shell")
        let about: String = try await until("the about page's words") {
            try await web.evaluateJavaScript("""
                const text = document.querySelector('.ios-kxxy-launcher #dialog-content').textContent;
                text.includes('AGPL-3.0') && text.includes('build/ios-kxxy') && text.includes('不附带 Blizzard') ? text : null
                """) as? String
        }
        XCTAssertTrue(about.contains("项目维护：438417623wq / KXXY"))

        // The AGPL text, out of the app's own files, in the same dialog.
        _ = try await web.evaluateJavaScript(
            "[...document.querySelectorAll('.ios-kxxy-launcher #dialog-content button.entry')].find(b => b.textContent.includes('AGPL')).click(); true")
        let licence: String = try await until("the AGPL text in the dialog", seconds: 20) {
            let text = try await web.evaluateJavaScript("document.querySelector('.ios-kxxy-launcher #dialog-content pre.license')?.textContent") as? String
            return text.flatMap { $0.contains("GNU AFFERO GENERAL PUBLIC LICENSE") && $0.count > 20000 ? $0 : nil }
        }
        XCTAssertTrue(licence.trimmingCharacters(in: .whitespacesAndNewlines).hasPrefix("GNU AFFERO GENERAL PUBLIC LICENSE"))
        let licenceTitle = try await web.evaluateJavaScript("document.querySelector('.ios-kxxy-launcher #dialog-title').textContent") as? String
        XCTAssertEqual(licenceTitle, "KXXY 操控及 iOS 移植 · AGPL-3.0")
        _ = try await web.evaluateJavaScript("document.querySelector('.ios-kxxy-launcher #close').click(); true")
        // The page's own script is not on the iPhone: the launcher answers its buttons itself.
        let scripts = try await web.evaluateJavaScript("document.querySelectorAll('.ios-kxxy-launcher script').length") as? Int
        let edition = try await web.evaluateJavaScript("document.querySelector('.ios-kxxy-launcher .tiny')?.textContent") as? String
        let localButton = try await web.evaluateJavaScript("document.querySelector('.ios-kxxy-launcher #browser')?.textContent") as? String
        XCTAssertEqual(scripts, 0)
        XCTAssertEqual(edition, "iOS · KXXY EDITION")
        XCTAssertEqual(localButton, "打开本机资源目录")
        XCTAssertNil(host.stoppedMessage)
    }

    /// The real bundled page on a fresh, persistent-data controller, once its KXXY launcher is up.
    @MainActor private func bundledDist() async throws -> (GameViewController, WKWebView) {
        let f = try await fixture()
        let dist = try XCTUnwrap(Bundle.main.url(forResource: "dist", withExtension: nil))
        XCTAssertTrue(FileManager.default.fileExists(atPath: dist.appendingPathComponent("index.html").path))
        let host = GameViewController(webRoot: dist, store: f.store, defaults: f.defaults,
                                      makeDataStore: { .nonPersistent() })
        _ = try await show(host)
        let web = try await page(host)
        let gate: String = try await until("real dist KXXY launcher", seconds: 35) {
            try await web.evaluateJavaScript("""
                document.querySelector('.no-webgl') ? 'no-webgl' :
                document.querySelector('.ios-kxxy-launcher #primary:not(:disabled)') &&
                document.querySelector('.ios-kxxy-launcher #browser:not(:disabled)') &&
                document.querySelector('.ios-kxxy-launcher #replace:not(:disabled)') ? 'ready' : null
                """) as? String
        }
        if gate == "no-webgl" { throw XCTSkip("The actual game reports no usable WebGL on this simulator.") }
        let title = try await web.evaluateJavaScript("document.querySelector('.ios-kxxy-launcher h1')?.textContent") as? String
        XCTAssertEqual(title, "重返战场")
        let desktopGate = try await web.evaluateJavaScript("Boolean(document.querySelector('.load-gate'))") as? Bool
        XCTAssertEqual(desktopGate, false, "the iPhone shell does not open on the desktop gate")
        // A DOM .click() ignores hit testing. #ui normally passes input through to the world:
        // these checks catch a launcher which inherits pointer-events:none and cannot be tapped.
        let reachable = try await web.evaluateJavaScript("""
            ['primary', 'browser', 'replace'].every(id => {
                const button = document.querySelector('.ios-kxxy-launcher #' + id);
                const r = button.getBoundingClientRect();
                return r.width > 0 && r.height > 0 &&
                    button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
            })
            """) as? Bool
        XCTAssertEqual(reachable, true, "the start and folder buttons receive real screen taps")
        return (host, web)
    }

    @MainActor private func openPicker(from host: GameViewController, web: WKWebView) async throws -> UIDocumentPickerViewController {
        _ = try await web.evaluateJavaScript("document.querySelector('.ios-kxxy-launcher #replace').click(); true")
        return try await until("native folder chooser") {
            guard let picker = host.presentedViewController as? UIDocumentPickerViewController,
                  picker.viewIfLoaded?.window != nil, !picker.isBeingPresented else { return nil }
            return picker
        }
    }
}
