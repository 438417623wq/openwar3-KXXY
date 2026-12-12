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
    var errorDescription: String? { "Choose a local Warcraft III folder under On My iPhone." }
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

private final class FolderGrant {
    let url: URL
    private let started: Bool
    let needsCoordination: Bool

    init(_ url: URL, request: InstallSelection? = nil) throws {
        guard url.isFileURL else { throw CocoaError(.fileReadUnsupportedScheme) }
        self.url = url
        try request?.check()
        let started = url.startAccessingSecurityScopedResource()
        self.started = started
        do {
            try request?.check()
            let home = try selectionRead(request) {
                URL(fileURLWithPath: NSHomeDirectory()).resolvingSymlinksInPath().path
            }
            let path = try selectionRead(request) { url.resolvingSymlinksInPath().path }
            let inContainer = path == home || path.hasPrefix(home + "/")
            // Files → On My iPhone → OpenWar3 is our own app container: ordinary sandbox
            // permission is sufficient, and coordinating its root can stall behind Files
            // while the picker is open. External folders still require the picker grant.
            guard started || inContainer else { throw CocoaError(.fileReadNoPermission) }
            needsCoordination = !inContainer
        } catch {
            // A throwing initializer has no deinit to balance the independently owned grant.
            if started { url.stopAccessingSecurityScopedResource() }
            throw error
        }
    }

    deinit { if started { url.stopAccessingSecurityScopedResource() } }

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

/// Shared by the picker bridge and the file server. Call these synchronous operations from
/// background workers; this private queue never enters either caller's queue or the main queue.
final class InstallStore {
    private let io = DispatchQueue(label: "openwar3.install-store", qos: .userInitiated)
    private let defaults: UserDefaults
    private static let recordKey = "OpenWar3.installFolder"
    private var current: InstallDirectory?
    private var files: [String: InstallEntry]?

    init(defaults: UserDefaults = .standard) { self.defaults = defaults }

    private var record: [String: Any]? { defaults.dictionary(forKey: Self.recordKey) }

    private func save(_ url: URL) throws {
        // iOS implicitly includes the picker grant in a bookmark made while access is live.
        let bookmark = try url.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil)
        defaults.set(["bookmark": bookmark, "path": url.path] as [String: Any], forKey: Self.recordKey)
    }

    private func folder() throws -> InstallDirectory {
        if let current = current { return current }
        guard let saved = record, let bookmark = saved["bookmark"] as? Data else { throw CocoaError(.fileReadNoSuchFile) }
        var stale = false
        let url = try URL(resolvingBookmarkData: bookmark, options: [.withoutUI], relativeTo: nil, bookmarkDataIsStale: &stale)
        let dir = try InstallDirectory(url)
        if stale || (saved["path"] as? String) != url.path { try save(url) }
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
            return ["path": jsonString(path), "valid": valid, "present": present, "version": jsonString(layout?.version)]
        }
    }

    /// Prepare on the caller's independent worker. A stalled File Provider never owns io,
    /// and each attempt owns its security scope until discarded or installed as current.
    /// The bridge must cancel this request when it times out, dismisses, or is superseded.
    func prepareSelection(_ url: URL, request: InstallSelection) throws -> () throws -> [String: Any] {
        try request.check()
        guard url.isFileURL, (url.host ?? "").isEmpty else { throw InstallFolderError.notLocal }
        let candidate = try InstallDirectory(url, request: request)
        let values = try selectionRead(request) {
            try url.resourceValues(forKeys: [.isDirectoryKey, .isUbiquitousItemKey, .volumeIsLocalKey])
        }
        guard values.isDirectory == true, values.isUbiquitousItem != true, values.volumeIsLocal != false else {
            throw InstallFolderError.notLocal
        }
        let layout = try Layout(candidate, request: request)
        try request.check()
        guard layout.valid else {
            let refused: [String: Any] = ["refused": ["version": jsonString(layout.version),
                                                       "reignOfChaos": layout.roc] as [String: Any]]
            return { try request.commit { refused } }
        }
        // iOS embeds the picker grant while access is live. Bookmark creation can call a
        // provider too, so it must happen before, and entirely outside, the store queue.
        let bookmark = try selectionRead(request) {
            try url.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil)
        }
        let saved: [String: Any] = ["bookmark": bookmark, "path": url.path]
        return {
            try request.check()
            // Queue first, request lock second: cancel (including on the main thread) must
            // never wait for an unrelated provider read occupying io. Recheck the monotonic
            // deadline after the queue wait, before writing ANY state.
            return try self.io.sync {
                try request.commit {
                    self.defaults.set(saved, forKey: Self.recordKey)
                    self.current = candidate
                    self.files = nil
                    return ["path": url.path]
                }
            }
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
