import XCTest

/// End-to-end coverage: the bundled game gate -> UIKit Files picker -> native selection ->
/// the same game page. No JavaScript evaluation, bridge calls, or delegate invocation.
final class OpenWar3UITests: XCTestCase {
    private var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["--ow3-picker-ui-test", "-AppleLanguages", "(en)",
                               "-AppleLocale", "en_US"]
        XCUIDevice.shared.orientation = .landscapeLeft
        app.launch()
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
        let initialWeb = app.webViews.firstMatch
        XCTAssertTrue(initialWeb.waitForExistence(timeout: 40), "The bundled game page must load")
        let gate = initialWeb.buttons.matching(NSPredicate(
            format: "label == %@ OR label == %@", "Load Game Files", "Choose Warcraft III Folder"
        )).firstMatch
        try tapWhenReady(gate)
        try waitForPicker()
        evidence("Files picker opened from actual gate")
        try navigateToFixture(folder)

        // Enter the folder, then press the real system Open, not a contextual selection action.
        let title = app.navigationBars.matching(NSPredicate(format: "identifier == %@", folder)).firstMatch
        let heading = app.navigationBars.descendants(matching: .any).matching(NSPredicate(format: "label == %@", folder)).firstMatch
        XCTAssertTrue(wait { title.exists || heading.exists }, "Files must show the selected fixture folder")
        let open = try uniqueVisibleButton("Open", in: app.buttons)
        evidence("Fixture folder before system Open")
        try tapWhenReady(open)
        try waitForPickerDismissal()

        let rejection = initialWeb.staticTexts.matching(NSPredicate(
            format: "label BEGINSWITH %@", errorPrefix
        )).firstMatch
        XCTAssertTrue(rejection.waitForExistence(timeout: 40),
                      "The original game page must show an explicit folder rejection or mount error")
        XCTAssertTrue(rejection.isHittable, "The rejection must be visible on the game page")
        XCTAssertFalse(rejection.label.localizedCaseInsensitiveContains("took too long"),
                       "A checking timeout is not a successful folder rejection")
        evidence("Game page visibly rejected selected fixture")

        let retry = initialWeb.buttons.matching(NSPredicate(format: "label == %@", "Choose Warcraft III Folder")).firstMatch
        try tapWhenReady(retry)
        try waitForPicker()
        evidence("Files picker reopened after rejection")
        let cancel = try dismissButton()
        try tapWhenReady(cancel)
        try waitForPickerDismissal()
        XCTAssertTrue(wait { retry.exists && retry.isEnabled && retry.isHittable },
                      "Cancel must leave the actual gate ready for another choice")
        let cancelled = initialWeb.staticTexts.matching(NSPredicate(
            format: "label == %@", "No Warcraft III folder selected. You can choose again."
        )).firstMatch
        XCTAssertTrue(cancelled.waitForExistence(timeout: 10), "The real picker cancellation must reach the gate")
        evidence("Game gate after actual Files Cancel")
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

    private func navigateToFixture(_ name: String) throws {
        // GameBridge sets directoryURL to Documents. Usually the fixture is already visible;
        // a fresh Files provider may instead start on Recents. Use English system labels and
        // folder content, never coordinates, generated UIKit identifiers, or a guessed index.
        if try tapFolderIfVisible(name) { return }

        let browseTab = app.tabBars.buttons.matching(NSPredicate(format: "label == %@", "Browse")).firstMatch
        if browseTab.exists && browseTab.isHittable { browseTab.tap() }
        if try tapFolderIfVisible(name) { return }

        let browseButtons = app.navigationBars.buttons.matching(NSPredicate(format: "label == %@", "Browse"))
        if browseButtons.allElementsBoundByIndex.contains(where: { $0.isHittable }) {
            try uniqueVisibleButton("Browse", in: app.navigationBars.buttons).tap()
        }
        if try tapFolderIfVisible(name) { return }

        // Browse may be showing a previously visited directory. A second Browse returns
        // to Locations on systems that keep a navigation back button with that same label.
        if !location("On My iPhone").exists,
           browseButtons.allElementsBoundByIndex.contains(where: { $0.isHittable }) {
            try uniqueVisibleButton("Browse", in: app.navigationBars.buttons).tap()
        }
        try tapWhenReady(location("On My iPhone"))
        try tapWhenReady(location("OpenWar3"))
        XCTAssertTrue(wait(timeout: 15) { self.folderElement(name).exists },
                      "The seeded fixture must be visible in On My iPhone / OpenWar3")
        try tapWhenReady(folderElement(name))
    }

    private func location(_ label: String) -> XCUIElement {
        // Scope to provider rows: OpenWar3 is also the game/document navigation title.
        let text = NSPredicate(format: "label == %@", label)
        let cell = app.cells.containing(.staticText, identifier: label).firstMatch
        if cell.exists { return cell }
        return app.staticTexts.matching(text).firstMatch
    }

    private func folderElement(_ name: String) -> XCUIElement {
        let cell = app.cells.containing(.staticText, identifier: name).firstMatch
        if cell.exists { return cell }
        // Files grid rows may expose their own folder label instead of a UILabel child.
        let labelledCell = app.cells.matching(NSPredicate(
            format: "label == %@ OR label BEGINSWITH %@", name, name + ","
        )).firstMatch
        if labelledCell.exists { return labelledCell }
        return app.staticTexts.matching(NSPredicate(format: "label == %@", name)).firstMatch
    }

    private func tapFolderIfVisible(_ name: String) throws -> Bool {
        guard wait(timeout: 3, { self.folderElement(name).exists && self.folderElement(name).isHittable }) else {
            return false
        }
        try tapWhenReady(folderElement(name))
        return true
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
