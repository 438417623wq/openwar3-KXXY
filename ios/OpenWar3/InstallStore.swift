import Foundation
import Darwin      // libSystem: descriptor-relative no-follow opens and fstat.
import ObjectiveC  // Keep the exact security grant alive with a caller-owned FileHandle.

/// One picker attempt. Cancellation and the entire state commit have one linearization point.
/// Never call cancel/check recursively from a commit body (NSLock is deliberately nonrecursive).
final class InstallSelection: @unchecked Sendable {
    private let lock = NSLock()
    private var cancelled = false
    private let deadline: TimeInterval

    init(timeout: TimeInterval = 30) {
        deadline = ProcessInfo.processInfo.systemUptime + max(0, timeout)
    }

    private func checkLocked() throws {
        if cancelled { throw CancellationError() }
        if ProcessInfo.processInfo.systemUptime >= deadline { throw URLError(.timedOut) }
    }

    func cancel() {
        lock.lock()
        defer { lock.unlock() }
        cancelled = true
    }

    func check() throws {
        lock.lock()
        defer { lock.unlock() }
        try checkLocked()
    }

    func commit<T>(_ body: () throws -> T) throws -> T {
        lock.lock()
        defer { lock.unlock() }
        try checkLocked()
        return try body()
    }
}

// A cancelled provider call may finish physically, but its result (including an error) must
// never escape as a live selection. No store queue or request lock is held across these reads.
private func selectionRead<T>(_ request: InstallSelection?, _ body: () throws -> T) throws -> T {
    try request?.check()
    do {
        let result = try body()
        try request?.check()
        return result
    } catch {
        try request?.check()
        throw error
    }
}

/// Each open has its own file position. The caller closes the handle (including on cancellation).
struct InstallResource {
    let handle: FileHandle
    let size: Int64
    let requiresRange: Bool
}

private enum InstallFolderError: LocalizedError {
    case notLocal
    case archive(String)
    var errorDescription: String? {
        switch self {
        case .notLocal: return "请在“我的 iPhone”中选择本机的魔兽争霸 III 目录。"
        case .archive(let message): return message
        }
    }
}

private func jsonString(_ value: String?) -> Any {
    if let value = value { return value }
    return NSNull()
}

private func posixError(_ code: Int32) -> NSError {
    NSError(domain: NSPOSIXErrorDomain, code: Int(code))
}

// File Providers may have to materialize a directory listing or a file first. Never nest
// coordinations, request a directory for uploading, or wait for the UI/server's queue here.
private func coordinated<T>(_ url: URL, _ read: () throws -> T) throws -> T {
    var error: NSError?
    var result: Result<T, Error>?
    NSFileCoordinator(filePresenter: nil).coordinate(readingItemAt: url, options: .withoutChanges, error: &error) { location in
        // A provider move needs a new bookmark resolution, not an unverified redirect.
        guard location.standardizedFileURL.path == url.standardizedFileURL.path else { return }
        result = Result { try read() }
    }
    if let error = error { throw error }
    guard let result = result else { throw CocoaError(.fileReadNoSuchFile) }
    return try result.get()
}

// Files can spell the system prefix /var or /private/var. Normalize only that alias:
// resolving the picked path itself would silently follow a link inside Documents.
private func sandboxPath(_ url: URL) throws -> String? {
    func path(_ value: String) -> String { value.hasPrefix("/private/var/") ? String(value.dropFirst(8)) : value }
    let home = path(NSHomeDirectory()) + "/"
    let full = path(url.path)
    guard url.isFileURL, (url.host ?? "").isEmpty, !full.utf8.contains(0),
          !full.split(separator: "/").contains("..") else { throw InstallFolderError.notLocal }
    guard full.hasPrefix(home) else { return nil }
    return String(full.dropFirst(home.count))
}

private func validLocalFolder(_ relative: String) -> Bool {
    let parts = relative.components(separatedBy: "/")
    return (parts.first == "Documents" || (parts.first == "tmp" && parts.count > 1))
        && !parts.contains(where: { $0.isEmpty || $0 == "." || $0 == ".." })
        && !relative.contains("\\") && !relative.utf8.contains(0)
}

private func sandboxOpen(_ relative: String, flags: Int32) throws -> Int32 {
    guard !relative.isEmpty, !relative.hasPrefix("/"), !relative.utf8.contains(0),
          !relative.split(separator: "/").contains("..") else { throw InstallFolderError.notLocal }
    let home = open(NSHomeDirectory(), O_RDONLY | O_DIRECTORY | O_CLOEXEC)
    guard home >= 0 else { throw posixError(errno) }
    defer { close(home) }
    let fd = openat(home, relative, O_RDONLY | O_NOFOLLOW_ANY | O_CLOEXEC | flags)
    guard fd >= 0 else { throw posixError(errno) }
    return fd
}

private final class FolderGrant {
    let url: URL
    let local: String?
    let needsCoordination: Bool

    init(_ url: URL, request: InstallSelection? = nil) throws {
        self.url = url
        try request?.check()
        let relative = try sandboxPath(url)
        if relative == nil && !url.startAccessingSecurityScopedResource() { throw CocoaError(.fileReadNoPermission) }
        local = relative
        needsCoordination = relative == nil
    }

    deinit { if needsCoordination { url.stopAccessingSecurityScopedResource() } }

    func retainUntilReleased(_ handle: FileHandle) {
        // A response can outlive a change of folder, even if its caller keeps ONLY the handle.
        // The association owns this exact grant; the grant does not own the file handle.
        objc_setAssociatedObject(handle, Unmanaged.passUnretained(self).toOpaque(), self, .OBJC_ASSOCIATION_RETAIN_NONATOMIC)
    }
}

private struct InstallEntry {
    let name: String
    let path: String                 // Original spelling and WC3 separators, never a request path.
    let directory: Bool
    let size: Int64

    var lower: String { name.lowercased() }
    var diskPath: String { path.replacingOccurrences(of: "\\", with: "/") }
    var segment: Int? {
        let n = lower.utf8
        guard n.count == 8, lower.hasPrefix("data."), n.suffix(3).allSatisfy({ (48...57).contains($0) }) else { return nil }
        return Int(lower.suffix(3))
    }
}

private final class InstallDirectory {
    let grant: FolderGrant
    private let root: FileHandle

    init(_ url: URL, request: InstallSelection? = nil) throws {
        let grant = try FolderGrant(url, request: request)
        self.grant = grant
        // Pin the root directly. NSFileCoordinator is needed for provider contents, not
        // opening a directory descriptor; asking it for the root can wait on the picker.
        root = try selectionRead(request) {
            if let relative = grant.local {
                let fd = try sandboxOpen(relative, flags: O_DIRECTORY)
                return FileHandle(fileDescriptor: fd, closeOnDealloc: true)
            }
            let fd = url.withUnsafeFileSystemRepresentation { path -> Int32 in
                guard let path = path else { return -1 }
                return openat(AT_FDCWD, path, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC)
            }
            guard fd >= 0 else { throw posixError(errno) }
            return FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        }
    }

    private func read<T>(_ url: URL, request: InstallSelection?, _ body: () throws -> T) throws -> T {
        try selectionRead(request) {
            if grant.needsCoordination {
                return try coordinated(url) { try selectionRead(request, body) }
            }
            return try body()
        }
    }

    // Anchor both listing and opening at the pinned directory. Darwin's O_NOFOLLOW_ANY
    // rejects links in EVERY relative component, including ones swapped in after listing.
    func children(_ dir: InstallEntry? = nil, request: InstallSelection? = nil) throws -> [InstallEntry] {
        let url = dir.map { grant.url.appendingPathComponent($0.diskPath, isDirectory: true) } ?? grant.url
        return try read(url, request: request) {
            // Open a fresh directory description: dup(root) would SHARE readdir's offset.
            try request?.check()
            let fd = openat(root.fileDescriptor, dir?.diskPath ?? ".", O_RDONLY | O_DIRECTORY | O_NOFOLLOW_ANY | O_CLOEXEC)
            guard fd >= 0 else { throw posixError(errno) }
            do { try request?.check() } catch { _ = close(fd); throw error }
            guard let stream = fdopendir(fd) else {
                let error = posixError(errno); _ = close(fd); throw error
            }
            defer { closedir(stream) } // owns fd after fdopendir succeeds
            try request?.check()
            var entries: [InstallEntry] = []
            while true {
                try request?.check()
                errno = 0
                guard let entry = readdir(stream) else {
                    if errno != 0 { throw posixError(errno) }
                    break
                }
                try request?.check()
                let length = Int(entry.pointee.d_namlen)
                let name = withUnsafeBytes(of: &entry.pointee.d_name) { String(bytes: $0.prefix(length), encoding: .utf8) }
                guard let n = name, !n.isEmpty, n != ".", n != "..", !n.contains("\\"), !n.contains("/"), !n.contains(":") else { continue }
                var st = stat()
                let status = try selectionRead(request) { fstatat(fd, n, &st, AT_SYMLINK_NOFOLLOW) }
                guard status == 0 else { continue }
                let kind = st.st_mode & mode_t(S_IFMT)
                guard kind == mode_t(S_IFDIR) || (kind == mode_t(S_IFREG) && st.st_size >= 0) else { continue }
                entries.append(InstallEntry(name: n, path: dir.map { $0.path + "\\" + n } ?? n,
                                            directory: kind == mode_t(S_IFDIR), size: st.st_size))
            }
            // On a case-sensitive provider, expose only one spelling for each WC3 name.
            var seen = Set<String>()
            return entries.sorted { $0.name < $1.name }.filter { seen.insert($0.lower).inserted }
        }
    }

    func file(_ entry: InstallEntry, request: InstallSelection? = nil) throws -> InstallResource {
        let url = grant.url.appendingPathComponent(entry.diskPath, isDirectory: false)
        return try read(url, request: request) {
            let handle = try selectionRead(request) { () throws -> FileHandle in
                let fd = openat(root.fileDescriptor, entry.diskPath, O_RDONLY | O_NOFOLLOW_ANY | O_NONBLOCK | O_CLOEXEC)
                guard fd >= 0 else { throw posixError(errno) }
                return FileHandle(fileDescriptor: fd, closeOnDealloc: true)
            }
            var st = stat()
            guard try selectionRead(request, { fstat(handle.fileDescriptor, &st) }) == 0 else { throw posixError(errno) }
            guard (st.st_mode & mode_t(S_IFMT)) == mode_t(S_IFREG), st.st_size >= 0, st.st_size == entry.size else {
                throw CocoaError(.fileReadCorruptFile)
            }
            grant.retainUntilReleased(handle)
            return InstallResource(handle: handle, size: st.st_size, requiresRange: entry.lower.hasSuffix(".mpq") || entry.segment != nil)
        }
    }

    // .build.info is the ONLY file read by the store itself. Match installVersion's typed
    // header, active branch and first-row fallback; bound it as Android's InstallStore does.
    func version(_ entry: InstallEntry?, request: InstallSelection? = nil) throws -> String? {
        try request?.check()
        guard let entry = entry, !entry.directory, entry.size > 0, entry.size <= 64 * 1024 else { return nil }
        let resource: InstallResource
        do { resource = try file(entry, request: request) }
        catch { try request?.check(); return nil }
        defer { try? resource.handle.close() }
        var bytes = Data()
        while bytes.count < Int(resource.size) {
            let chunk: Data?
            do {
                chunk = try selectionRead(request) {
                    try resource.handle.read(upToCount: Int(resource.size) - bytes.count)
                }
            } catch { try request?.check(); return nil }
            guard let chunk = chunk, !chunk.isEmpty else { return nil }
            bytes.append(chunk)
        }
        try request?.check()
        let text = String(decoding: bytes, as: UTF8.self).trimmingCharacters(in: CharacterSet(charactersIn: "\u{feff}"))
        let rows = text.split(whereSeparator: { $0.isNewline }).filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }
        guard let header = rows.first else { return nil }
        let columns = header.components(separatedBy: "|").map { $0.prefix { $0 != "!" }.trimmingCharacters(in: .whitespaces) }
        guard let v = columns.firstIndex(of: "Version") else { return nil }
        let a = columns.firstIndex(of: "Active")
        var first: String?
        for (i, row) in rows.dropFirst().enumerated() {
            let cells = row.components(separatedBy: "|")
            let version = v < cells.count && !cells[v].isEmpty ? cells[v] : nil
            if i == 0 { first = version }
            if let a = a, a < cells.count, cells[a] == "1" { return version }
        }
        return first
    }
}

// src/vfs/mpqEra.ts MPQ_ERA_ORDER and isMpqEraInstall. The picker accepts all data,
// including unrelated MPQs (e.g. Movies), so filter names before opening anything.
private let archiveNames: Set<String> = ["deprecated.mpq", "war3.mpq", "war3local.mpq",
                                         "war3x.mpq", "war3xlocal.mpq", "war3patch.mpq"]

// Own only this new generation until the record points at it. Dropping the prepared
// closure (e.g. the picker was dismissed) also drops an uncommitted generation.
private final class ArchiveImport {
    let id = UUID().uuidString
    let url: URL
    private var pending = false
    private(set) var sizes: [String: Int64] = [:]

    init(in root: URL) throws {
        url = root.appendingPathComponent("mpq-" + id, isDirectory: true)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        guard let path = try sandboxPath(root) else { throw InstallFolderError.notLocal }
        let parent = try sandboxOpen(path, flags: O_DIRECTORY)
        defer { close(parent) }
        guard mkdirat(parent, url.lastPathComponent, 0o700) == 0 else { throw posixError(errno) }
        pending = true
    }

    func copy(_ source: URL, request: InstallSelection) throws {
        let name = source.lastPathComponent
        guard let path = try sandboxPath(source), let fd = try? sandboxOpen(path, flags: O_NONBLOCK) else {
            throw InstallFolderError.archive("无法读取 \(name)，请选择本机普通文件，不能使用符号链接。")
        }
        let input = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        defer { try? input.close() }
        var st = stat()
        guard fstat(fd, &st) == 0, st.st_mode & mode_t(S_IFMT) == mode_t(S_IFREG), st.st_size > 0 else {
            throw InstallFolderError.archive("\(name) 为空或不是普通文件。")
        }
        let target = url.appendingPathComponent(name, isDirectory: false).path
        // Darwin sys/clonefile.h: clone directly from the checked descriptor. A volume
        // without cloning still needs only one bounded buffer and can stop between reads.
        if fclonefileat(fd, AT_FDCWD, target, 0) != 0 {
            let out = open(target, O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC, 0o600)
            guard out >= 0 else { throw posixError(errno) }
            let output = FileHandle(fileDescriptor: out, closeOnDealloc: true)
            var left = st.st_size
            while left > 0 {
                try request.check()
                let count = Int(min(left, 1024 * 1024))
                let written = try autoreleasepool { () throws -> Int64 in
                    guard let bytes = try input.read(upToCount: count), !bytes.isEmpty else {
                        throw CocoaError(.fileReadCorruptFile)
                    }
                    try output.write(contentsOf: bytes)
                    return Int64(bytes.count)
                }
                left -= written
            }
            try output.close()
        }
        sizes[name] = st.st_size
    }

    func publish() throws {
        guard pending else { throw CocoaError(.fileNoSuchFile) }
        pending = false
    }

    func discard() {
        if pending { pending = false; Self.remove(url) }
    }

    deinit { discard() }

    // Never recursively remove a picker URL or a saved absolute path. Only unlink known
    // names inside our private generation. A link in any directory component fails closed.
    static func remove(_ url: URL) {
        guard let path = try? sandboxPath(url), let fd = try? sandboxOpen(path, flags: O_DIRECTORY) else { return }
        defer { close(fd) }
        if let names = try? FileManager.default.contentsOfDirectory(atPath: url.path) {
            for name in names where archiveNames.contains(name.lowercased()) { unlinkat(fd, name, 0) }
        }
        rmdir(url.path)
    }
}

/// Shared by the picker bridge and the file server. Call these synchronous operations from
/// background workers; this private queue never enters either caller's queue or the main queue.
final class InstallStore {
    private let io = DispatchQueue(label: "openwar3.install-store", qos: .userInitiated)
    private let defaults: UserDefaults
    private static let recordKey = "OpenWar3.installFolder"
    private var current: InstallDirectory?
    private var files: [String: InstallEntry]?

    private let importRoot: URL

    init(defaults: UserDefaults = .standard, importRoot: URL = URL.applicationSupportDirectory
        .appendingPathComponent("OpenWar3-Archives", isDirectory: true)) {
        self.defaults = defaults
        self.importRoot = importRoot
    }

    private var record: [String: Any]? { defaults.dictionary(forKey: Self.recordKey) }

    private func importedURL(_ saved: [String: Any]?) -> URL? {
        guard let id = saved?["archiveID"] as? String, UUID(uuidString: id)?.uuidString == id else { return nil }
        return importRoot.appendingPathComponent("mpq-" + id, isDirectory: true)
    }

    private func folder() throws -> InstallDirectory {
        if let current = current { return current }
        guard let saved = record else { throw CocoaError(.fileReadNoSuchFile) }
        let dir: InstallDirectory
        if let url = importedURL(saved) {
            dir = try InstallDirectory(url)
        } else if let relative = saved["local"] as? String {
            // Rebuild against this launch's container, never the saved absolute display path.
            // tmp also covers the hosted XCTest fixtures. No dot, empty or absolute components.
            guard validLocalFolder(relative) else { throw InstallFolderError.notLocal }
            let home = URL(fileURLWithPath: NSHomeDirectory(), isDirectory: true)
            let rebuilt = home.appendingPathComponent(relative, isDirectory: true)
            // Keep the picker's /private/var spelling only if it names this exact location.
            let label = URL(fileURLWithPath: saved["path"] as? String ?? rebuilt.path, isDirectory: true)
            dir = try InstallDirectory((try? sandboxPath(label)) == relative ? label : rebuilt)
        } else if let bookmark = saved["bookmark"] as? Data {
            var stale = false
            let url = try URL(resolvingBookmarkData: bookmark, options: [.withoutUI], relativeTo: nil, bookmarkDataIsStale: &stale)
            dir = try InstallDirectory(url)
            if stale || dir.grant.local != nil || (saved["path"] as? String) != url.path {
                defaults.set(try folderRecord(dir.grant), forKey: Self.recordKey)
            }
        } else { throw CocoaError(.fileReadNoSuchFile) }
        current = dir
        return dir
    }

    private struct Layout {
        let top: [InstallEntry]
        let info: InstallEntry?
        let data: InstallEntry?
        let version: String?
        let roc: Bool
        let mpq: Bool
        let valid: Bool

        init(_ dir: InstallDirectory, request: InstallSelection? = nil) throws {
            let entries = try dir.children(request: request)
            top = entries
            let names = Set(entries.filter { !$0.directory }.map { $0.lower })
            roc = names.contains("war3.mpq")
            mpq = roc && names.contains("war3x.mpq")
            info = entries.first { !$0.directory && $0.lower == ".build.info" }
            data = entries.first { $0.directory && $0.lower == "data" }
            version = try dir.version(info, request: request)
            // electron/install.mjs looksLikeInstall, docs/versions.md: Legacy's archives win
            // over its launcher's Data folder. MPQ build fingerprints belong to the TS loader.
            let build = version?.components(separatedBy: ".").prefix(3).joined(separator: ".") ?? ""
            valid = mpq || (data != nil && ["1.30.4", "1.30.1", "1.31.1"].contains(build))
        }
    }

    func remembered() -> [String: Any] {
        io.sync {
            // Re-resolve: a disconnected provider, a moved folder and an installed but patched
            // game are different states. A saved path is a label, NEVER authority to reopen it.
            files = nil
            current = nil
            var path = record?["path"] as? String
            var present = false
            var layout: Layout?
            if let dir = try? folder() {
                path = dir.grant.url.path
                present = true
                layout = try? Layout(dir)
            }
            let valid = layout?.valid == true
            if !valid { current = nil }
            var result: [String: Any] = ["path": jsonString(path), "valid": valid, "present": present, "version": jsonString(layout?.version)]
            if importedURL(record) != nil { result["imported"] = true }
            return result
        }
    }

    /// Prepare on the caller's independent worker. A stalled File Provider never owns io,
    /// and each attempt owns its security scope until discarded or installed as current.
    /// The bridge must cancel this request when it times out, dismisses, or is superseded.
    func prepareSelection(_ url: URL, request: InstallSelection) throws -> () throws -> [String: Any] {
        try request.check()
        guard url.isFileURL, (url.host ?? "").isEmpty else { throw InstallFolderError.notLocal }
        let candidate = try InstallDirectory(url, request: request)
        if candidate.grant.needsCoordination {
            let values = try selectionRead(request) {
                try url.resourceValues(forKeys: [.isDirectoryKey, .isUbiquitousItemKey, .volumeIsLocalKey])
            }
            guard values.isDirectory == true, values.isUbiquitousItem != true, values.volumeIsLocal != false else {
                throw InstallFolderError.notLocal
            }
        }
        let layout = try Layout(candidate, request: request)
        try request.check()
        guard layout.valid else {
            let refused: [String: Any] = ["refused": ["version": jsonString(layout.version),
                                                       "reignOfChaos": layout.roc] as [String: Any]]
            return { try request.commit { refused } }
        }
        let saved = try selectionRead(request) { try self.folderRecord(candidate.grant) }
        return prepared(candidate, saved: saved, request: request)
    }

    private func folderRecord(_ grant: FolderGrant) throws -> [String: Any] {
        if let relative = grant.local {
            guard validLocalFolder(relative) else { throw InstallFolderError.notLocal }
            return ["local": relative, "path": grant.url.path]
        }
        // Only external folders need the provider grant embedded in an iOS bookmark.
        let bookmark = try grant.url.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil)
        return ["bookmark": bookmark, "path": grant.url.path]
    }

    func prepareArchives(_ urls: [URL], request: InstallSelection) throws -> () throws -> [String: Any] {
        try request.check()
        var sources: [String: URL] = [:]
        for url in urls {
            try request.check()
            let key = url.lastPathComponent.lowercased()
            guard archiveNames.contains(key) else { continue }
            guard sources.updateValue(url, forKey: key) == nil else {
                throw InstallFolderError.archive("重复选择了 \(url.lastPathComponent)，每个归档只能选择一次。")
            }
        }
        guard sources["war3.mpq"] != nil, sources["war3x.mpq"] != nil else {
            throw InstallFolderError.archive("请选择同一版本的 War3.mpq 和 War3x.mpq，缺少必需的游戏归档。")
        }
        do {
            let batch = try ArchiveImport(in: importRoot)
            var url = batch.url
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try url.setResourceValues(values)
            for source in sources.values { try selectionRead(request) { try batch.copy(source, request: request) } }
            let candidate = try InstallDirectory(url, request: request)
            let saved: [String: Any] = ["archiveID": batch.id, "path": url.path]
            return prepared(candidate, saved: saved, request: request, batch: batch)
        } catch {
            try request.check()
            if let error = error as? InstallFolderError { throw error }
            throw InstallFolderError.archive("无法保存游戏归档，请检查文件是否可读及本机剩余空间。")
        }
    }

    private func prepared(_ candidate: InstallDirectory, saved: [String: Any], request: InstallSelection,
                          batch: ArchiveImport? = nil) -> () throws -> [String: Any] {
        return {
            var obsolete: URL?
            // Queue first, request lock second. No clone, provider work or deletion under
            // the cancellation lock. An existing open response owns its own descriptor.
            try self.io.sync {
                do {
                    try request.check()
                    if let batch = batch {
                        let copied = try candidate.children(request: request)
                        guard copied.count == batch.sizes.count,
                              copied.allSatisfy({ !$0.directory && batch.sizes[$0.name] == $0.size }) else {
                            throw InstallFolderError.archive("导入的归档已失效，请重新选择。")
                        }
                    }
                    try request.commit {
                        try batch?.publish()
                        obsolete = self.importedURL(self.record)
                        self.defaults.set(saved, forKey: Self.recordKey)
                        self.current = candidate
                        self.files = nil
                    }
                } catch {
                    batch?.discard()
                    throw error
                }
            }
            if let obsolete = obsolete { ArchiveImport.remove(obsolete) }
            var result: [String: Any] = ["path": candidate.grant.url.path]
            if batch != nil { result["imported"] = true }
            return result
        }
    }

    func select(_ url: URL) throws -> [String: Any] {
        try prepareSelection(url, request: InstallSelection())()
    }

    func manifest() throws -> Data {
        try io.sync { try rebuild(folder()) }
    }

    func open(_ path: String) throws -> InstallResource {
        try io.sync {
            let dir = try folder()
            if files == nil { _ = try rebuild(dir) }
            // Never turn user input into a filesystem URL. Empty/absolute/traversal paths
            // cannot be keys, and an unlisted sibling with the right extension isn't a key.
            let key = path.replacingOccurrences(of: "/", with: "\\").lowercased()
            guard let entry = files?[key] else { throw CocoaError(.fileReadNoSuchFile) }
            return try dir.file(entry)
        }
    }

    private func rebuild(_ dir: InstallDirectory) throws -> Data {
        files = nil
        let layout = try Layout(dir)
        guard layout.valid else { throw CocoaError(.fileReadCorruptFile) }
        let archives = layout.top.filter { !$0.directory && $0.lower.hasSuffix(".mpq") }
        let keys = layout.top.first { !$0.directory && $0.lower == "customkeys.txt" }
        var maps: [InstallEntry] = []
        // electron/install.mjs enumerateInstall: an unreadable optional map branch is skipped.
        var pending = layout.top.filter { $0.directory && $0.lower == "maps" }
        while let branch = pending.popLast() {
            for e in (try? dir.children(branch)) ?? [] {
                if e.directory { pending.append(e) }
                else if e.lower.hasSuffix(".w3m") || e.lower.hasSuffix(".w3x") { maps.append(e) }
            }
        }
        if let campaigns = layout.top.first(where: { $0.directory && $0.lower == "campaigns" }) {
            maps += ((try? dir.children(campaigns)) ?? []).filter { !$0.directory && $0.lower.hasSuffix(".w3n") }
        }

        var listed = archives + maps
        if let keys = keys { listed.append(keys) }
        var casc: Any = NSNull()
        if !layout.mpq, let info = layout.info, let data = layout.data {
            // docs/casc.md / Android InstallStore.walkCasc: flat index/segments and a two-level
            // config hash fan-out. The 1.31.1 archive renames are done by the renderer, not here.
            var config: [InstallEntry] = [], idx: [InstallEntry] = [], segments: [String: InstallEntry] = [:]
            func hex(_ text: Substring, _ count: Int) -> Bool {
                text.utf8.count == count && text.utf8.allSatisfy { (48...57).contains($0) || (97...102).contains($0) }
            }
            func walk(_ branch: InstallEntry, _ depth: Int) throws {
                for e in try dir.children(branch) {
                    if e.directory { if depth < 3 { try walk(e, depth + 1) }; continue }
                    let n = e.lower
                    if n.hasSuffix(".idx") && hex(n.dropLast(4), 10) { idx.append(e) }
                    else if let number = e.segment { segments[String(number)] = e }
                    else if hex(n[...], 32) { config.append(e) }
                }
            }
            try walk(data, 0)
            listed += [info] + config + idx + Array(segments.values)
            casc = ["buildInfo": info.path, "config": config.map { $0.path }, "idx": idx.map { $0.path },
                    "data": segments.mapValues { $0.path }] as [String: Any]
        }
        // nativeInstall.ts:233, remoteInstall.ts and Android InstallStore.manifest: sizes is
        // keyed by the EXACT archive spelling; without it the renderer fetches MPQs whole.
        let json: [String: Any] = ["archives": archives.map { $0.path }, "maps": maps.map { $0.path }.sorted(),
                                   "sizes": Dictionary(uniqueKeysWithValues: archives.map { ($0.path, $0.size) }),
                                   "casc": casc, "customKeys": jsonString(keys?.path)]
        let bytes = try JSONSerialization.data(withJSONObject: json, options: [.sortedKeys])
        files = Dictionary(uniqueKeysWithValues: listed.map { ($0.path.lowercased(), $0) })
        return bytes
    }
}
