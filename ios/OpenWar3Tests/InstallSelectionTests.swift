import Foundation
import XCTest
@testable import OpenWar3

// Archive names and synthetic bytes only; no game install or provider account is needed.
private final class SelectionFixture {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
    let suite: String
    let defaults: UserDefaults
    let store: InstallStore

    init() throws {
        let suite = "dev.openwar3.selection-tests." + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        self.suite = suite
        self.defaults = defaults
        self.store = InstallStore(defaults: defaults, importRoot: root.appendingPathComponent("imports", isDirectory: true))
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    }

    func install(_ name: String, byte: UInt8 = 1) throws -> URL {
        let url = root.appendingPathComponent(name, isDirectory: true)
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        try Data([byte]).write(to: url.appendingPathComponent("War3.mpq"))
        try Data([2]).write(to: url.appendingPathComponent("War3x.mpq"))
        return url
    }

    var imports: URL { root.appendingPathComponent("imports", isDirectory: true) }
    var restored: InstallStore { InstallStore(defaults: defaults, importRoot: imports) }

    func archives(_ name: String, byte: UInt8 = 1) throws -> [URL] {
        let dir = try install(name, byte: byte)
        return ["War3.mpq", "War3x.mpq"].map { dir.appendingPathComponent($0) }
    }

    func remove() throws {
        defaults.removePersistentDomain(forName: suite)
        try FileManager.default.removeItem(at: root)
    }
}

final class InstallSelectionTests: XCTestCase {
    private func fixture() throws -> SelectionFixture {
        let f = try SelectionFixture()
        addTeardownBlock { try f.remove() }
        return f
    }

    private func assertCancelled<T>(_ body: () throws -> T, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertThrowsError(try body(), file: file, line: line) { error in
            XCTAssertTrue(error is CancellationError, "Unexpected error: \(error)", file: file, line: line)
        }
    }

    func testCancelledBeforePreparationDoesNotReadOrSave() throws {
        let f = try fixture()
        let request = InstallSelection()
        request.cancel()
        // Deliberately nonexistent: cancellation must win even before the first filesystem read.
        assertCancelled { try f.store.prepareSelection(f.root.appendingPathComponent("missing"), request: request) }
        XCTAssertNil(f.defaults.dictionary(forKey: "OpenWar3.installFolder"))
        XCTAssertEqual(f.store.remembered()["valid"] as? Bool, false)
    }

    func testCancelledAfterPreparationPreservesLiveFilesAndBookmark() throws {
        let f = try fixture()
        let first = try f.install("first", byte: 11)
        let second = try f.install("second", byte: 22)
        _ = try f.store.select(first)
        _ = try f.store.manifest() // Install a live allowlist as well as a saved bookmark.
        let saved = try XCTUnwrap(f.defaults.dictionary(forKey: "OpenWar3.installFolder") as NSDictionary?)
        let request = InstallSelection()
        let commit = try f.store.prepareSelection(second, request: request)
        XCTAssertEqual(f.defaults.dictionary(forKey: "OpenWar3.installFolder") as NSDictionary?, saved)
        request.cancel()
        assertCancelled { try commit() }
        XCTAssertEqual(f.defaults.dictionary(forKey: "OpenWar3.installFolder") as NSDictionary?, saved)
        let resource = try f.store.open("War3.mpq")
        defer { try? resource.handle.close() }
        XCTAssertEqual(try resource.handle.read(upToCount: 1), Data([11]))
    }

    func testNonInstallReturnsRefusalWithoutReplacingSelection() throws {
        let f = try fixture()
        let first = try f.install("first")
        _ = try f.store.select(first)
        let empty = f.root.appendingPathComponent("empty", isDirectory: true)
        try FileManager.default.createDirectory(at: empty, withIntermediateDirectories: true)
        let request = InstallSelection()
        let commit = try f.store.prepareSelection(empty, request: request)
        let refused = try XCTUnwrap(try commit()["refused"] as? [String: Any])
        XCTAssertEqual(refused["reignOfChaos"] as? Bool, false)
        XCTAssertTrue(refused["version"] is NSNull)
        XCTAssertEqual(f.store.remembered()["path"] as? String, first.path)
        request.cancel()
        assertCancelled { try commit() } // Even a refusal belongs to the cancelled attempt.
    }

    func testSuccessfulCommitIsRememberedOnlyAfterCommit() throws {
        let f = try fixture()
        let url = try f.install("classic")
        let commit = try f.store.prepareSelection(url, request: InstallSelection())
        XCTAssertNil(f.defaults.dictionary(forKey: "OpenWar3.installFolder"))
        XCTAssertEqual(f.store.remembered()["valid"] as? Bool, false)
        XCTAssertEqual(try commit()["path"] as? String, url.path)
        let restored = InstallStore(defaults: f.defaults)
        let remembered = restored.remembered()
        XCTAssertEqual(remembered["path"] as? String, url.path)
        XCTAssertEqual(remembered["present"] as? Bool, true)
        XCTAssertEqual(remembered["valid"] as? Bool, true)
        let manifest = try XCTUnwrap(JSONSerialization.jsonObject(with: restored.manifest()) as? [String: Any])
        XCTAssertEqual(Set(manifest["archives"] as? [String] ?? []), ["War3.mpq", "War3x.mpq"])
    }

    func testCancelledOldPreparationCannotOverwriteNewSelect() throws {
        let f = try fixture()
        let old = try f.install("old", byte: 33)
        let new = try f.install("new", byte: 44)
        let request = InstallSelection()
        let lateCommit = try f.store.prepareSelection(old, request: request)
        request.cancel()
        // An old prepared attempt still owns its grant here. It cannot serialize a new
        // selection behind its provider work, or overwrite the newer choice when resumed.
        XCTAssertEqual(try f.store.select(new)["path"] as? String, new.path)
        assertCancelled { try lateCommit() }
        XCTAssertEqual(f.store.remembered()["path"] as? String, new.path)
        let resource = try f.store.open("War3.mpq")
        defer { try? resource.handle.close() }
        XCTAssertEqual(try resource.handle.read(upToCount: 1), Data([44]))
    }

    func testDeadlineRejectsCheckAndCommitWithoutMainThreadTimer() throws {
        let request = InstallSelection(timeout: 0)
        XCTAssertThrowsError(try request.check()) { error in
            XCTAssertEqual((error as? URLError)?.code, .timedOut)
        }
        var wrote = false
        XCTAssertThrowsError(try request.commit { wrote = true }) { error in
            XCTAssertEqual((error as? URLError)?.code, .timedOut)
        }
        XCTAssertFalse(wrote)
        let f = try fixture()
        XCTAssertThrowsError(try f.store.prepareSelection(try f.install("expired"), request: request)) { error in
            XCTAssertEqual((error as? URLError)?.code, .timedOut)
        }
        XCTAssertNil(f.defaults.dictionary(forKey: "OpenWar3.installFolder"))
    }

    func testDeadlineAfterPreparationPreventsSave() throws {
        let f = try fixture()
        let request = InstallSelection(timeout: 2)
        let commit = try f.store.prepareSelection(try f.install("late"), request: request)
        // Physical time advances without running a Timer or yielding to the main run loop.
        Thread.sleep(forTimeInterval: 2.1)
        XCTAssertThrowsError(try commit()) { error in
            XCTAssertEqual((error as? URLError)?.code, .timedOut)
        }
        XCTAssertNil(f.defaults.dictionary(forKey: "OpenWar3.installFolder"))
    }

    func testCancelAndCommitUseOneLock() throws {
        let request = InstallSelection()
        let entered = DispatchSemaphore(value: 0)
        let release = DispatchSemaphore(value: 0)
        let committed = expectation(description: "commit finishes")
        let cancelled = expectation(description: "cancel finishes")
        DispatchQueue.global().async {
            defer { committed.fulfill() }
            do {
                try request.commit {
                    entered.signal()
                    XCTAssertEqual(release.wait(timeout: .now() + 5), .success)
                }
            } catch { XCTFail("Commit won the lock but failed: \(error)") }
        }
        XCTAssertEqual(entered.wait(timeout: .now() + 5), .success)
        DispatchQueue.global().async {
            request.cancel()
            cancelled.fulfill()
        }
        release.signal()
        wait(for: [committed, cancelled], timeout: 5)
        var wrote = false
        assertCancelled { try request.commit { wrote = true } }
        XCTAssertFalse(wrote)
    }

    func testImportedArchivesSurvivePickerCleanupAndRestart() throws {
        let f = try fixture()
        let dir = f.root.appendingPathComponent("picker", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let names = ["Deprecated.mpq", "WAR3.MPQ", "War3Local.mpq", "war3x.mpq", "War3xLocal.mpq", "War3Patch.mpq"]
        let urls = (names + ["Other.mpq", "CustomKeys.txt"]).map { dir.appendingPathComponent($0) }
        for url in urls { try Data([11, 22]).write(to: url) }
        let commit = try f.store.prepareArchives(urls, request: InstallSelection())
        XCTAssertNil(f.defaults.dictionary(forKey: "OpenWar3.installFolder"))
        XCTAssertTrue(urls.allSatisfy { FileManager.default.fileExists(atPath: $0.path) })
        try FileManager.default.removeItem(at: dir)
        let result = try commit()
        let path = try XCTUnwrap(result["path"] as? String)
        XCTAssertEqual(result["imported"] as? Bool, true)
        XCTAssertTrue(path.hasPrefix(f.imports.path + "/"))
        let copy = URL(fileURLWithPath: path, isDirectory: true)
        XCTAssertEqual(try copy.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup, true)
        let restored = f.restored
        let state = restored.remembered()
        XCTAssertEqual(state["path"] as? String, path)
        XCTAssertEqual(state["imported"] as? Bool, true)
        XCTAssertEqual(state["valid"] as? Bool, true)
        let manifest = try XCTUnwrap(JSONSerialization.jsonObject(with: restored.manifest()) as? [String: Any])
        XCTAssertEqual(Set(manifest["archives"] as? [String] ?? []), Set(names))
        XCTAssertEqual((manifest["sizes"] as? [String: Int])?["WAR3.MPQ"], 2)
        XCTAssertThrowsError(try restored.open("Other.mpq"))
        XCTAssertThrowsError(try restored.open("CustomKeys.txt"))
        let file = try restored.open("war3.mpq")
        defer { try? file.handle.close() }
        XCTAssertTrue(file.requiresRange)
        XCTAssertEqual(try file.handle.read(upToCount: 2), Data([11, 22]))
    }

    func testInvalidImportsLeaveSelectionAndOriginalsAlone() throws {
        let f = try fixture()
        let urls = try f.archives("picker")
        let old = try f.store.prepareArchives(urls, request: InstallSelection())()
        let path = try XCTUnwrap(old["path"] as? String)
        let empty = f.root.appendingPathComponent("War3Patch.mpq")
        try Data().write(to: empty)
        let link = f.root.appendingPathComponent("War3Local.mpq")
        try FileManager.default.createSymbolicLink(at: link, withDestinationURL: urls[0])
        let duplicate = f.root.appendingPathComponent("WAR3.MPQ")
        for (input, message) in [([URL](), "缺少"), ([urls[0]], "缺少"), (urls + [duplicate], "重复"),
                                 (urls + [empty], "为空"), (urls + [link], "符号链接")] {
            XCTAssertThrowsError(try f.store.prepareArchives(input, request: InstallSelection())) { error in
                XCTAssertTrue(error.localizedDescription.contains(message), error.localizedDescription)
            }
        }
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: f.imports.path), [URL(fileURLWithPath: path).lastPathComponent])
        XCTAssertEqual(f.restored.remembered()["path"] as? String, path)
        XCTAssertEqual(try Data(contentsOf: urls[0]), Data([1]))
    }

    func testCancelledExpiredAndAbandonedCopiesAreReleased() throws {
        let f = try fixture()
        let original = try f.install("original")
        _ = try f.store.select(original)
        let urls = try f.archives("picker")
        let request = InstallSelection()
        let commit = try f.store.prepareArchives(urls, request: request)
        request.cancel()
        assertCancelled { try commit() }
        assertCancelled { try f.store.prepareArchives([], request: request) }
        _ = try f.store.prepareArchives(urls, request: InstallSelection())
        let expired = InstallSelection(timeout: 2)
        let late = try f.store.prepareArchives(urls, request: expired)
        Thread.sleep(forTimeInterval: 2.1)
        XCTAssertThrowsError(try late()) { XCTAssertEqual(($0 as? URLError)?.code, .timedOut) }
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: f.imports.path), [])
        XCTAssertEqual(f.restored.remembered()["path"] as? String, original.path)
    }

    func testTruncatedPreparedArchiveCannotReplaceLiveSelection() throws {
        let f = try fixture()
        let old = try f.install("original", byte: 33)
        _ = try f.store.select(old)
        _ = try f.store.manifest()
        let commit = try f.store.prepareArchives(f.archives("picker"), request: InstallSelection())
        let batch = try XCTUnwrap(FileManager.default.contentsOfDirectory(at: f.imports, includingPropertiesForKeys: nil).first)
        try Data().write(to: batch.appendingPathComponent("War3.mpq"))
        XCTAssertThrowsError(try commit())
        XCTAssertFalse(FileManager.default.fileExists(atPath: batch.path))
        XCTAssertEqual(f.restored.remembered()["path"] as? String, old.path)
        let file = try f.store.open("War3.mpq")
        defer { try? file.handle.close() }
        XCTAssertEqual(try file.handle.read(upToCount: 1), Data([33]))
    }

    func testReplacementOnlyRemovesPreviousGeneration() throws {
        let f = try fixture()
        let first = try f.archives("first", byte: 11)
        let second = try f.archives("second", byte: 22)
        let original = try f.store.prepareArchives(first, request: InstallSelection())()
        let oldPath = try XCTUnwrap(original["path"] as? String)
        let open = try f.store.open("War3.mpq")
        defer { try? open.handle.close() }
        let other = try f.install("imports/" + UUID().uuidString)
        let next = try f.store.prepareArchives(second, request: InstallSelection())
        XCTAssertTrue(FileManager.default.fileExists(atPath: oldPath))
        let path = try XCTUnwrap(try next()["path"] as? String)
        XCTAssertFalse(FileManager.default.fileExists(atPath: oldPath))
        XCTAssertEqual(try open.handle.read(upToCount: 1), Data([11]))
        XCTAssertEqual(f.restored.remembered()["path"] as? String, path)
        _ = try f.store.select(first[0].deletingLastPathComponent())
        XCTAssertNil(f.restored.remembered()["imported"])
        XCTAssertFalse(FileManager.default.fileExists(atPath: path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: other.appendingPathComponent("War3.mpq").path))
        XCTAssertEqual(try Data(contentsOf: second[0]), Data([22]))
    }

    func testDocumentsRestoresRelativePathAndRejectsTraversalAndParentLink() throws {
        let f = try fixture()
        let base = URL.documentsDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: base) }
        let dir = base.appendingPathComponent("Classic", isDirectory: true)
        try FileManager.default.moveItem(at: f.install("classic"), to: dir)
        _ = try f.store.select(dir)
        let key = "OpenWar3.installFolder"
        var record = try XCTUnwrap(f.defaults.dictionary(forKey: key))
        XCTAssertNil(record["bookmark"])
        record["path"] = "/old-container/Documents/Classic"
        f.defaults.set(record, forKey: key)
        XCTAssertEqual(f.restored.remembered()["path"] as? String, dir.path)
        let alias = base.appendingPathComponent("alias", isDirectory: true)
        try FileManager.default.createSymbolicLink(at: alias, withDestinationURL: base)
        XCTAssertThrowsError(try f.store.select(alias.appendingPathComponent("Classic", isDirectory: true)))
        for value in ["Documents/../Documents/\(base.lastPathComponent)/Classic", dir.path,
                      "Documents/\(base.lastPathComponent)/alias/Classic"] {
            record["local"] = value
            f.defaults.set(record, forKey: key)
            XCTAssertEqual(f.restored.remembered()["valid"] as? Bool, false)
        }
    }

    func testNonLocalAndSymlinkCandidatesCannotBeCommitted() throws {
        let f = try fixture()
        XCTAssertThrowsError(try f.store.prepareSelection(URL(string: "https://example.com/install")!, request: InstallSelection()))
        XCTAssertThrowsError(try f.store.prepareSelection(URL(string: "file://remote/install")!, request: InstallSelection()))
        let target = try f.install("real")
        XCTAssertThrowsError(try f.store.prepareSelection(target.appendingPathComponent("War3.mpq"), request: InstallSelection()))
        let link = f.root.appendingPathComponent("link", isDirectory: true)
        try FileManager.default.createSymbolicLink(at: link, withDestinationURL: target)
        XCTAssertThrowsError(try f.store.prepareSelection(link, request: InstallSelection()))
        let fake = f.root.appendingPathComponent("linked-archives", isDirectory: true)
        try FileManager.default.createDirectory(at: fake, withIntermediateDirectories: true)
        for name in ["War3.mpq", "War3x.mpq"] {
            try FileManager.default.createSymbolicLink(at: fake.appendingPathComponent(name),
                                                     withDestinationURL: target.appendingPathComponent(name))
        }
        let commit = try f.store.prepareSelection(fake, request: InstallSelection())
        XCTAssertNotNil(try commit()["refused"])
        XCTAssertNil(f.defaults.dictionary(forKey: "OpenWar3.installFolder"))
    }
}
