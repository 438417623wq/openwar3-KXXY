import XCTest

/// The KXXY launcher on the real bundled page: the APK's Chinese resource screen opens the
/// iPhone's own folder doors, says a refused folder in Chinese, and stays ready for another
/// choice. A separate test keeps the system Files entry available.
final class OpenWar3UITests: XCTestCase {
    private var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["--ow3-picker-ui-test", "-AppleLanguages", "(zh-Hans)",
                               "-AppleLocale", "zh_CN"]
        XCUIDevice.shared.orientation = .landscapeLeft
    }

    override func tearDownWithError() throws {
        if app != nil {
            evidence("Final picker test state")
            app.terminate()
        }
        XCUIDevice.shared.orientation = .portrait
    }

    func testInvalidFolderIsRefusedAndLauncherCanReopenAndCancel() throws {
        try selectAndReject("OpenWar3UITest-Invalid", verdict: "该目录无法使用", startGame: false)
    }

    func testSyntheticClassicFolderFailsMountAndLauncherCanRetry() throws {
        try selectAndReject("OpenWar3UITest-Classic", verdict: "无法加载资源", startGame: true)
    }

    /// Open the local-folder door from the launcher, pick the fixture, and read the launcher's
    /// verdict. A folder that passes the layout check (two archive names) is then started, which
    /// is where its empty archives fail the mount; no game file is the test's.
    private func selectAndReject(_ folder: String, verdict: String, startGame: Bool) throws {
        app.launchArguments.append("--ow3-picker-folder=" + folder)
        app.launch()
        let marker = app.staticTexts["ow3-picker-fixture-status"]
        XCTAssertTrue(marker.waitForExistence(timeout: 30), "The app must execute the explicit fixture preparation")
        XCTAssertEqual(marker.label, "Picker fixture ready")
        let web = app.webViews.firstMatch
        XCTAssertTrue(web.waitForExistence(timeout: 40), "The bundled game page must load")
        try tapWhenReady(launcherButton("打开本机资源目录", in: web))
        let folders = app.tables["ow3-local-folders"]
        XCTAssertTrue(folders.waitForExistence(timeout: 20), "The local folder browser must appear")
        let cell = folders.cells["ow3-folder-" + folder]
        // UIKit's disclosure cell contains a disabled chevron on iOS 26. The visible name is
        // the row's tap target; testing the container's aggregate enabled/hittable state is flaky.
        try tapWhenReady(cell.staticTexts[folder])
        let open = app.buttons["ow3-local-open"]
        evidence("Local fixture folder before Open")
        try tapWhenReady(open)
        XCTAssertTrue(wait(timeout: 20) { !self.app.tables["ow3-local-folders"].exists }, "The local picker must dismiss")

        if startGame {
            let ready = verdictLabel("资源已就绪", in: web)
            XCTAssertTrue(ready.waitForExistence(timeout: 40), "A folder with both archive names is accepted and remembered")
            try tapWhenReady(launcherButton("开始游戏", in: web))
        }
        let rejection = verdictLabel(verdict, in: web)
        XCTAssertTrue(rejection.waitForExistence(timeout: 40),
                      "The KXXY launcher must state the folder's rejection or mount failure")
        XCTAssertTrue(rejection.isHittable, "The rejection must be visible on the launcher")
        XCTAssertFalse(rejection.label.localizedCaseInsensitiveContains("took too long"),
                       "A checking timeout is not a successful folder rejection")
        evidence("Launcher stated the folder's verdict")

        try tapWhenReady(launcherButton("打开本机资源目录", in: web))
        XCTAssertTrue(app.tables["ow3-local-folders"].waitForExistence(timeout: 20), "The local folder browser must reopen")
        evidence("Local folder picker reopened after the verdict")
        let cancel = app.buttons["ow3-local-cancel"]
        try tapWhenReady(cancel)
        XCTAssertTrue(wait(timeout: 20) { !self.app.tables["ow3-local-folders"].exists }, "The local picker must dismiss")
        let cancelled = verdictLabel("未选择游戏目录", in: web)
        XCTAssertTrue(cancelled.waitForExistence(timeout: 10), "The real picker cancellation must reach the launcher")
        XCTAssertTrue(wait { self.launcherButton("打开本机资源目录", in: web).isEnabled },
                      "Cancel must leave the launcher ready for another choice")
        evidence("Launcher after local folder Cancel")
    }

    func testSystemFolderPickerRemainsAvailableAndCanCancel() throws {
        app.launch()
        XCTAssertTrue(app.staticTexts["ow3-picker-fixture-status"].waitForExistence(timeout: 30))
        let web = app.webViews.firstMatch
        XCTAssertTrue(web.waitForExistence(timeout: 40))
        try tapWhenReady(launcherButton("选择资源目录", in: web))
        try waitForPicker()
        evidence("System Files entry retained")
        try tapWhenReady(dismissButton())
        try waitForPickerDismissal()
        XCTAssertTrue(wait { self.launcherButton("选择资源目录", in: web).isEnabled },
                      "Cancel must leave the launcher ready for another choice")
    }

    /// A launcher button by its Chinese caption: the primary one also carries its arrow.
    private func launcherButton(_ caption: String, in web: XCUIElement) -> XCUIElement {
        web.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", caption)).firstMatch
    }

    /// The launcher's status line (`#status`, a live region).
    private func verdictLabel(_ prefix: String, in web: XCUIElement) -> XCUIElement {
        web.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", prefix)).firstMatch
    }

    private var pickerDismissButtons: XCUIElementQuery {
        // iOS 26 may place the sheet dismissal affordance outside its navigation bar; the
        // simulator's language is Chinese but a system sheet may still answer in English.
        app.buttons.matching(NSPredicate(format: "label == %@ OR label == %@ OR label == %@ OR label == %@",
                                         "Cancel", "Close", "取消", "关闭"))
    }

    private func dismissButton() throws -> XCUIElement {
        let buttons = pickerDismissButtons.allElementsBoundByIndex.filter { $0.isHittable && $0.isEnabled }
        guard buttons.count == 1, let button = buttons.first else {
            evidence("Missing or ambiguous Files dismissal button")
            throw NSError(domain: "OpenWar3UITests", code: 3,
                          userInfo: [NSLocalizedDescriptionKey: "Expected one Cancel/Close button, found \(buttons.count)"])
        }
        return button
    }

    private func waitForPicker() throws {
        let appeared = wait(timeout: 25) {
            self.pickerDismissButtons.allElementsBoundByIndex.contains { $0.isHittable }
        }
        if !appeared { evidence("System picker did not expose Cancel or Close") }
        XCTAssertTrue(appeared, "The system Files picker must appear")
    }

    private func waitForPickerDismissal() throws {
        XCTAssertTrue(wait(timeout: 20) {
            !self.pickerDismissButtons.allElementsBoundByIndex.contains { $0.isHittable }
        }, "The system Files picker must dismiss")
        XCTAssertTrue(app.webViews.firstMatch.exists, "The bundled game page must survive Files dismissal")
    }

    private func tapWhenReady(_ element: XCUIElement) throws {
        guard wait(timeout: 20, { element.exists && element.isEnabled && element.isHittable }) else {
            evidence("Element unavailable")
            XCTFail("UI element must be visible and enabled before tapping: \(element)")
            throw NSError(domain: "OpenWar3UITests", code: 2)
        }
        element.tap()
    }

    private func wait(timeout: TimeInterval = 10, _ condition: @escaping () -> Bool) -> Bool {
        let expectation = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in condition() }, object: nil)
        return XCTWaiter.wait(for: [expectation], timeout: timeout) == .completed
    }

    private func evidence(_ name: String) {
        let screenshot = XCTAttachment(screenshot: app.screenshot())
        screenshot.name = name
        screenshot.lifetime = .keepAlways
        add(screenshot)
        // A full WebKit AX dump takes tens of seconds on the hosted Intel simulator. Keep it
        // for failures; screenshots already record each successful step without delaying the next tap.
        guard name.contains("unavailable") || name.contains("Missing") || name.contains("did not") else { return }
        let hierarchy = app.debugDescription
        // Fixtures contain no player files. Keep a bounded AX trace available with the
        // normal CI log too, so a selector mismatch can be diagnosed without guessing.
        print("Picker UI evidence: \(name)\n\(hierarchy.prefix(18000))")
        let tree = XCTAttachment(string: hierarchy)
        tree.name = name + " accessibility tree"
        tree.lifetime = .keepAlways
        add(tree)
    }
}
