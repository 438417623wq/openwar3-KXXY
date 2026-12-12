import XCTest

/// End-to-end coverage of the local-folder workaround: real taps, selection, validation,
/// visible errors and retry. A separate test keeps the system Files entry available.
final class OpenWar3UITests: XCTestCase {
    private var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["--ow3-picker-ui-test", "-AppleLanguages", "(en)",
                               "-AppleLocale", "en_US"]
        XCUIDevice.shared.orientation = .landscapeLeft
    }

    override func tearDownWithError() throws {
        if app != nil {
            evidence("Final picker test state")
            app.terminate()
        }
        XCUIDevice.shared.orientation = .portrait
    }

    func testInvalidFolderOpenRejectsAndPickerCanReopenAndCancel() throws {
        try selectAndReject("OpenWar3UITest-Invalid", errorPrefix: "That folder has no Warcraft III game data")
    }

    func testSyntheticClassicFolderOpenFailsMountAndPickerCanReopenAndCancel() throws {
        try selectAndReject("OpenWar3UITest-Classic", errorPrefix: "Couldn't load that folder:")
    }

    private func selectAndReject(_ folder: String, errorPrefix: String) throws {
        app.launchArguments.append("--ow3-picker-folder=" + folder)
        app.launch()
        let marker = app.staticTexts["ow3-picker-fixture-status"]
        XCTAssertTrue(marker.waitForExistence(timeout: 30), "The app must execute the explicit fixture preparation")
        XCTAssertEqual(marker.label, "Picker fixture ready")
        let initialWeb = app.webViews.firstMatch
        XCTAssertTrue(initialWeb.waitForExistence(timeout: 40), "The bundled game page must load")
        let gate = initialWeb.buttons["Open OpenWar3 local folder"]
        try tapWhenReady(gate)
        let folders = app.tables["ow3-local-folders"]
        XCTAssertTrue(folders.waitForExistence(timeout: 20), "The local folder browser must appear")
        let cell = folders.cells["ow3-folder-" + folder]
        try tapWhenReady(cell)
        let open = app.buttons["ow3-local-open"]
        evidence("Local fixture folder before Open")
        try tapWhenReady(open)
        XCTAssertTrue(wait(timeout: 20) { !self.app.tables["ow3-local-folders"].exists }, "The local picker must dismiss")

        let rejection = initialWeb.staticTexts.matching(NSPredicate(
            format: "label BEGINSWITH %@", errorPrefix
        )).firstMatch
        XCTAssertTrue(rejection.waitForExistence(timeout: 40),
                      "The original game page must show an explicit folder rejection or mount error")
        XCTAssertTrue(rejection.isHittable, "The rejection must be visible on the game page")
        XCTAssertFalse(rejection.label.localizedCaseInsensitiveContains("took too long"),
                       "A checking timeout is not a successful folder rejection")
        evidence("Game page visibly rejected selected fixture")

        let retry = initialWeb.buttons["Open OpenWar3 local folder"]
        try tapWhenReady(retry)
        XCTAssertTrue(app.tables["ow3-local-folders"].waitForExistence(timeout: 20))
        evidence("Local folder picker reopened after rejection")
        let cancel = app.buttons["ow3-local-cancel"]
        try tapWhenReady(cancel)
        XCTAssertTrue(wait(timeout: 20) { !self.app.tables["ow3-local-folders"].exists }, "The local picker must dismiss")
        XCTAssertTrue(wait { retry.exists && retry.isEnabled && retry.isHittable },
                      "Cancel must leave the actual gate ready for another choice")
        let cancelled = initialWeb.staticTexts.matching(NSPredicate(
            format: "label == %@", "No Warcraft III folder selected. You can choose again."
        )).firstMatch
        XCTAssertTrue(cancelled.waitForExistence(timeout: 10), "The real picker cancellation must reach the gate")
        evidence("Game gate after local folder Cancel")
    }

    func testSystemFolderPickerRemainsAvailableAndCanCancel() throws {
        app.launch()
        XCTAssertTrue(app.staticTexts["ow3-picker-fixture-status"].waitForExistence(timeout: 30))
        let web = app.webViews.firstMatch
        XCTAssertTrue(web.waitForExistence(timeout: 40))
        try tapWhenReady(web.buttons["Load Game Files"])
        try waitForPicker()
        evidence("System Files entry retained")
        try tapWhenReady(dismissButton())
        try waitForPickerDismissal()
        let ready = web.buttons["Choose Warcraft III Folder"]
        XCTAssertTrue(wait { ready.exists && ready.isEnabled && ready.isHittable })
    }

    private var pickerDismissButtons: XCUIElementQuery {
        // iOS 26 may place the sheet dismissal affordance outside its navigation bar.
        app.buttons.matching(NSPredicate(format: "label == %@ OR label == %@", "Cancel", "Close"))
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

    private func uniqueVisibleButton(_ label: String, in query: XCUIElementQuery) throws -> XCUIElement {
        XCTAssertTrue(wait { query.matching(NSPredicate(format: "label == %@", label))
            .allElementsBoundByIndex.contains { $0.isHittable && $0.isEnabled } },
                      "Expected enabled system button: \(label)")
        let matches = query.matching(NSPredicate(format: "label == %@", label))
            .allElementsBoundByIndex.filter { $0.isHittable && $0.isEnabled }
        guard matches.count == 1, let button = matches.first else {
            evidence("Ambiguous system button \(label)")
            throw NSError(domain: "OpenWar3UITests", code: 1,
                          userInfo: [NSLocalizedDescriptionKey: "Expected one visible \(label) button, found \(matches.count)"])
        }
        return button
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
