import Foundation
import Network

// The web bundle and the selected install have ONE origin: the MPQ reader's synchronous
// XHR must finish even when WebKit's JavaScript thread is waiting for these bytes.
final class GameServer {
    let token = UUID().uuidString + UUID().uuidString
    private let webRoot: URL
    private let store: InstallStore
    private let queue = DispatchQueue(label: "openwar3.loopback", qos: .userInitiated)
    private let disk = DispatchQueue(label: "openwar3.loopback.files", qos: .userInitiated, attributes: .concurrent)
    private var listener: NWListener?
    private var stopped = DispatchGroup()
    private var peers = [ObjectIdentifier: HTTPPeer]()

    init(webRoot: URL, store: InstallStore) {
        self.webRoot = webRoot.resolvingSymlinksInPath().standardizedFileURL
        self.store = store
    }

    func start(port: UInt16, completion: @escaping (Result<URL, Error>) -> Void) {
        queue.async {
            var pending: ((Result<URL, Error>) -> Void)? = completion
            func finish(_ result: Result<URL, Error>) {
                guard let callback = pending else { return }
                pending = nil
                DispatchQueue.main.async { callback(result) }
            }
            do {
                guard self.listener == nil else { throw HTTPError(409) }
                let params = NWParameters.tcp
                params.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: NWEndpoint.Port(rawValue: port) ?? .any)
                let listener = try NWListener(using: params)
                self.listener = listener
                let retired = DispatchGroup()
                self.stopped = retired
                retired.enter()
                var terminal = false
                func retire() {
                    if !terminal { terminal = true; retired.leave() }
                }
                listener.stateUpdateHandler = { [weak listener] state in
                    switch state {
                    case .ready:
                        guard let p = listener?.port, let url = URL(string: "http://127.0.0.1:\(p.rawValue)/") else {
                            finish(.failure(HTTPError(503))); listener?.cancel(); return
                        }
                        finish(.success(url))
                    case .waiting(let error): finish(.failure(error)); listener?.cancel()
                    case .failed(let error): retire(); finish(.failure(error)); listener?.cancel()
                    case .cancelled: retire(); finish(.failure(HTTPError(503)))
                    default: break
                    }
                }
                listener.newConnectionHandler = { [weak self, weak listener] connection in
                    guard let self = self, let listener = listener, self.listener === listener,
                          let p = listener.port, self.peers.count < 48 else { connection.cancel(); return }
                    let id = ObjectIdentifier(connection)
                    let peer = HTTPPeer(connection, queue: self.queue, disk: self.disk, handler: { [weak self] request in
                        guard let self = self else { throw HTTPError(503) }
                        return try self.reply(request, port: p.rawValue)
                    }, closed: { [weak self] in self?.peers.removeValue(forKey: id) })
                    self.peers[id] = peer
                    peer.start()
                }
                listener.start(queue: self.queue)
            } catch { finish(.failure(error)) }
        }
    }

    func stop(completion: (() -> Void)? = nil) {
        queue.async {
            let old = self.listener
            self.listener = nil
            for peer in Array(self.peers.values) { peer.close() }
            old?.cancel()
            // cancel() returns before the socket is released. A restart must be able to
            // rebind the same port, not choose a new localStorage origin or race the old one.
            self.stopped.notify(queue: .main) {
                completion?()
                withExtendedLifetime(old) {}
            }
        }
    }

    private func reply(_ request: HTTPRequest, port: UInt16) throws -> HTTPReply {
        let host = "127.0.0.1:\(port)"
        guard request.headers["host"] == host,
              request.headers["origin"].map({ $0 == "http://" + host }) ?? true,
              request.headers["cookie"]?.split(separator: ";").contains(where: {
                  $0.trimmingCharacters(in: .whitespaces) == "ow3_ios_session=" + token
              }) == true else { throw HTTPError(403) }
        guard let parts = URLComponents(string: request.target), let path = parts.percentEncodedPath.removingPercentEncoding,
              parts.scheme == nil, parts.host == nil, parts.fragment == nil, !path.contains("\0"), !path.contains("\\"),
              !path.split(separator: "/").contains(where: { $0 == ".." || $0 == "." }) else { throw HTTPError(400) }
        if path == "/_ow3install/manifest.json" {
            guard parts.query == nil else { throw HTTPError(400) }
            return HTTPReply(data: try store.manifest(), type: "application/json")
        }
        if path == "/_ow3install/file" {
            var fields = [String: String]()
            for item in parts.queryItems ?? [] {
                guard let value = item.value, fields.updateValue(value, forKey: item.name) == nil else { throw HTTPError(400) }
            }
            guard let name = fields.removeValue(forKey: "path"), !name.isEmpty else { throw HTTPError(400) }
            // Native HTTP clients can use an ordinary byte range. The browser readers name
            // it in the URL. Never combine both or apply an offset twice.
            if let header = request.headers["range"] {
                guard fields.isEmpty, header.hasPrefix("bytes=") else { throw HTTPError(416) }
                fields["range"] = String(header.dropFirst(6))
            }
            let resource = try store.open(name)
            var result = HTTPReply(file: resource.handle, size: resource.size, type: "application/octet-stream")
            result.headers["X-OW3-Size"] = String(resource.size)
            result.headers["X-OW3-Ranges"] = "query"
            result.headers["Content-Disposition"] = "attachment"
            if fields.isEmpty {
                guard request.method == "HEAD" || !resource.requiresRange else { throw HTTPError(416) }
            } else if fields.count == 2, let offset = number(fields["offset"]), let length = number(fields["length"]) {
                guard offset <= resource.size, length <= resource.size - offset else { throw HTTPError(416) }
                result.offset = offset; result.length = length
            } else if fields.count == 1, let range = fields["range"] {
                let ends = range.components(separatedBy: "-")
                guard ends.count == 2, let a = number(ends[0]), let b = number(ends[1]), a <= b, b < resource.size else { throw HTTPError(416) }
                result.status = 206; result.offset = a; result.length = b - a + 1
                result.headers["Content-Range"] = "bytes \(a)-\(b)/\(resource.size)"
            } else { throw HTTPError(400) }
            return result
        }
        let url = webRoot.appendingPathComponent(path == "/" ? "index.html" : String(path.dropFirst())).resolvingSymlinksInPath().standardizedFileURL
        guard url.path.hasPrefix(webRoot.path + "/") else { throw HTTPError(404) }
        let values = try url.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
        guard values.isRegularFile == true, let size = values.fileSize else { throw HTTPError(404) }
        let types = ["html":"text/html; charset=utf-8", "js":"text/javascript", "mjs":"text/javascript", "css":"text/css", "wasm":"application/wasm", "json":"application/json", "svg":"image/svg+xml", "png":"image/png", "avif":"image/avif", "jpg":"image/jpeg", "ico":"image/x-icon", "woff":"font/woff", "woff2":"font/woff2", "ttf":"font/ttf"]
        return HTTPReply(file: try FileHandle(forReadingFrom: url), size: Int64(size), type: types[url.pathExtension.lowercased()] ?? "application/octet-stream")
    }

    private func number(_ text: String?) -> Int64? {
        guard let text = text, !text.isEmpty, text.utf8.allSatisfy({ (48...57).contains($0) }) else { return nil }
        return Int64(text)
    }
}

private struct HTTPError: Error {
    let code: Int
    init(_ code: Int) { self.code = code }
}

private struct HTTPRequest {
    let method: String, target: String
    var headers = [String: String]()
    init(_ data: Data) throws {
        guard let text = String(data: data, encoding: .utf8) else { throw HTTPError(400) }
        let lines = text.components(separatedBy: "\r\n")
        let line = lines[0].split(separator: " ")
        guard line.count == 3, line[1].hasPrefix("/"), !line[1].hasPrefix("//"), line[2] == "HTTP/1.1" else { throw HTTPError(400) }
        method = String(line[0]); target = String(line[1])
        guard method == "GET" || method == "HEAD" else { throw HTTPError(405) }
        for line in lines.dropFirst() where !line.isEmpty {
            guard let colon = line.firstIndex(of: ":") else { throw HTTPError(400) }
            let name = line[..<colon].lowercased()
            guard !name.isEmpty, headers[name] == nil else { throw HTTPError(400) }
            headers[name] = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
        }
    }
}

private struct HTTPReply {
    var status = 200, offset: Int64 = 0, length: Int64
    var headers: [String: String]
    var data: Data?, file: FileHandle?
    init(data: Data, type: String) {
        self.data = data; length = Int64(data.count); headers = ["Content-Type": type]
    }
    init(file: FileHandle, size: Int64, type: String) {
        self.file = file; length = size; headers = ["Content-Type": type]
    }
}

// One request per connection. Send the next file chunk only after the previous send was
// processed; a slow WebView never makes a large map or WebAssembly module queue up in RAM.
private final class HTTPPeer {
    let connection: NWConnection, queue: DispatchQueue, disk: DispatchQueue
    let handler: (HTTPRequest) throws -> HTTPReply, closed: () -> Void
    var timer: DispatchSourceTimer?, incoming = Data(), active = true
    var sending: FileHandle?, left: Int64 = 0
    init(_ connection: NWConnection, queue: DispatchQueue, disk: DispatchQueue,
         handler: @escaping (HTTPRequest) throws -> HTTPReply, closed: @escaping () -> Void) {
        self.connection = connection; self.queue = queue; self.disk = disk; self.handler = handler; self.closed = closed
    }
    func start() {
        timer = DispatchSource.makeTimerSource(queue: queue)
        timer?.setEventHandler { [weak self] in self?.close() }
        timer?.schedule(deadline: .now() + 30); timer?.resume()
        connection.stateUpdateHandler = { [weak self] state in
            switch state { case .failed, .cancelled: self?.close(); default: break }
        }
        connection.start(queue: queue)
        receive()
    }
    func close() {
        guard active else { return }
        active = false; timer?.cancel(); timer = nil
        try? sending?.close(); sending = nil
        connection.cancel(); closed()
    }
    private func receive() {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 8192) { [weak self] chunk, _, done, error in
            guard let self = self, self.active else { return }
            if let chunk = chunk { self.incoming.append(chunk) }
            guard error == nil, self.incoming.count <= 16384 else { self.fail(400); return }
            guard let marker = self.incoming.range(of: Data("\r\n\r\n".utf8)) else {
                if done { self.close() } else { self.receive() }; return
            }
            do {
                let request = try HTTPRequest(Data(self.incoming[..<marker.lowerBound]))
                self.disk.async {
                    let reply = Result { try self.handler(request) }
                    self.queue.async {
                        guard self.active else { return }
                        switch reply {
                        case .success(let body): self.send(body, head: request.method == "HEAD")
                        case .failure(let error): self.fail((error as? HTTPError)?.code ?? 404, head: request.method == "HEAD")
                        }
                    }
                }
            } catch { self.fail((error as? HTTPError)?.code ?? 400) }
        }
    }
    private func fail(_ code: Int, head: Bool = false) {
        var reply = HTTPReply(data: Data("Request failed (\(code)).".utf8), type: "text/plain")
        reply.status = code; send(reply, head: head)
    }
    private func send(_ reply: HTTPReply, head: Bool) {
        guard active else { return }
        sending = reply.file; left = reply.length
        if !head, reply.offset > 0 {
            do { try sending?.seek(toOffset: UInt64(reply.offset)) } catch { close(); return }
        }
        let reason = [200:"OK",206:"Partial Content",400:"Bad Request",403:"Forbidden",404:"Not Found",405:"Method Not Allowed",416:"Range Not Satisfiable"][reply.status] ?? "Error"
        var header = "HTTP/1.1 \(reply.status) \(reason)\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nContent-Length: \(reply.length)\r\n"
        for (key, value) in reply.headers { header += "\(key): \(value)\r\n" }
        var bytes = Data((header + "\r\n").utf8)
        if !head, let data = reply.data { bytes.append(data) }
        let finished = head || sending == nil || left == 0
        write(bytes, last: finished)
    }
    private func write(_ bytes: Data, last: Bool) {
        timer?.schedule(deadline: .now() + 30)
        connection.send(content: bytes, contentContext: last ? .finalMessage : .defaultMessage, isComplete: true, completion: .contentProcessed { [weak self] error in
            guard let self = self, self.active else { return }
            guard error == nil else { self.close(); return }
            if last {
                // A processed send isn't a peer acknowledgement. finalMessage sends FIN;
                // let WebKit consume the response before cancelling the TCP connection.
                try? self.sending?.close(); self.sending = nil
                self.timer?.schedule(deadline: .now() + 3)
                self.connection.receive(minimumIncompleteLength: 1, maximumLength: 1) { [weak self] _, _, _, _ in
                    self?.close()
                }
                return
            }
            guard let file = self.sending else { self.close(); return }
            do {
                guard let part = try file.read(upToCount: Int(min(self.left, 65536))), !part.isEmpty else { self.close(); return }
                self.left -= Int64(part.count)
                self.write(part, last: self.left == 0)
            } catch { self.close() }
        })
    }
}
