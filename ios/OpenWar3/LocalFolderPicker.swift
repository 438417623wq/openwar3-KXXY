import UIKit

/// A read-only picker for folders in this app's Documents directory.
/// The owner supplies the navigation controller and handles all three callbacks.
final class LocalFolderPicker: UITableViewController {
    private final class Session {
        let boundary: URL
        let onOpen: (URL) -> Void
        let onCancel: () -> Void
        let onBrowse: () -> Void
        var didOpen = false

        init(boundary: URL, onOpen: @escaping (URL) -> Void,
             onCancel: @escaping () -> Void, onBrowse: @escaping () -> Void) {
            self.boundary = boundary
            self.onOpen = onOpen
            self.onCancel = onCancel
            self.onBrowse = onBrowse
        }
    }

    private enum FolderError: LocalizedError {
        case outsideRoot
        case symbolicLink
        case notDirectory

        var errorDescription: String? {
            switch self {
            case .outsideRoot:
                return "This folder is outside OpenWar3's local folder."
            case .symbolicLink:
                return "Symbolic links cannot be opened here."
            case .notDirectory:
                return "This folder is no longer available."
            }
        }
    }

    private static let enumerationQueue = DispatchQueue(
        label: "OpenWar3.LocalFolderPicker.enumeration", qos: .userInitiated
    )
    nonisolated private static let directoryKeys: Set<URLResourceKey> = [
        .isDirectoryKey, .isSymbolicLinkKey
    ]

    private let session: Session
    private let folder: URL
    private let isRoot: Bool
    private let initialError: String?
    private var folders: [URL] = []
    private var loadID = UUID()
    private var isLoading = false
    private var canOpen = false
    private var openButton: UIBarButtonItem!
    private let spinner = UIActivityIndicatorView(style: .medium)
    private let statusLabel = UILabel()
    private let instructions = UILabel()

    /// Pass FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    /// as root to offer the whole local Documents folder, including Open on Documents.
    init(root: URL, onOpen: @escaping (URL) -> Void,
         onCancel: @escaping () -> Void, onBrowse: @escaping () -> Void) {
        let documents = FileManager.default.urls(
            for: .documentDirectory, in: .userDomainMask
        )[0].resolvingSymlinksInPath().standardizedFileURL
        let boundary: URL
        let errorMessage: String?
        do {
            // The bridge passes Documents, whose system ancestors may be /var or /private/var.
            let candidate = root.standardizedFileURL.resolvingSymlinksInPath()
            guard candidate.path == documents.path else { throw FolderError.outsideRoot }
            boundary = try Self.checkedDirectory(candidate, boundary: documents)
            errorMessage = nil
        } catch {
            // An invalid caller-supplied root never expands access beyond Documents.
            boundary = documents.resolvingSymlinksInPath().standardizedFileURL
            errorMessage = error.localizedDescription
        }
        self.session = Session(boundary: boundary, onOpen: onOpen,
                               onCancel: onCancel, onBrowse: onBrowse)
        self.folder = boundary
        self.isRoot = true
        self.initialError = errorMessage
        super.init(style: .insetGrouped)
    }

    private init(folder: URL, session: Session) {
        self.folder = folder
        self.session = session
        self.isRoot = false
        self.initialError = nil
        super.init(style: .insetGrouped)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("Use init(root:onOpen:onCancel:onBrowse:)")
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        title = folder.lastPathComponent
        tableView.accessibilityIdentifier = "ow3-local-folders"
        tableView.register(UITableViewCell.self, forCellReuseIdentifier: "folder")

        openButton = UIBarButtonItem(title: "Open", style: .done,
                                     target: self, action: #selector(openFolder))
        openButton.accessibilityIdentifier = "ow3-local-open"
        openButton.isEnabled = false
        navigationItem.rightBarButtonItem = openButton

        let cancel = UIBarButtonItem(title: "Cancel", style: .plain,
                                     target: self, action: #selector(cancelPicker))
        cancel.accessibilityIdentifier = "ow3-local-cancel"
        let browse = UIBarButtonItem(title: "Other Folder…", style: .plain,
                                     target: self, action: #selector(browseFolders))
        browse.accessibilityIdentifier = "ow3-local-browse"
        let space = UIBarButtonItem(barButtonSystemItem: .flexibleSpace,
                                    target: nil, action: nil)
        if isRoot {
            navigationItem.leftBarButtonItem = cancel
            toolbarItems = [space, browse]
        } else {
            // Keep UIKit's system Back button; Cancel remains available in the toolbar.
            toolbarItems = [cancel, space, browse]
        }

        instructions.text = "Copy the complete Warcraft III folder to Files > On My iPhone > OpenWar3, then open that folder. If the game files are directly in OpenWar3, tap Open here."
        instructions.font = .preferredFont(forTextStyle: .subheadline)
        instructions.adjustsFontForContentSizeCategory = true
        instructions.textColor = .secondaryLabel
        instructions.numberOfLines = 0
        instructions.isAccessibilityElement = true
        let header = UIView()
        instructions.translatesAutoresizingMaskIntoConstraints = false
        header.addSubview(instructions)
        NSLayoutConstraint.activate([
            instructions.leadingAnchor.constraint(equalTo: header.leadingAnchor, constant: 20),
            instructions.trailingAnchor.constraint(equalTo: header.trailingAnchor, constant: -20),
            instructions.topAnchor.constraint(equalTo: header.topAnchor, constant: 16),
            instructions.bottomAnchor.constraint(equalTo: header.bottomAnchor, constant: -16)
        ])
        tableView.tableHeaderView = header

        statusLabel.font = .preferredFont(forTextStyle: .body)
        statusLabel.adjustsFontForContentSizeCategory = true
        statusLabel.textColor = .secondaryLabel
        statusLabel.textAlignment = .center
        statusLabel.numberOfLines = 0
        spinner.hidesWhenStopped = true
        let status = UIStackView(arrangedSubviews: [spinner, statusLabel])
        status.axis = .vertical
        status.alignment = .center
        status.spacing = 12
        status.translatesAutoresizingMaskIntoConstraints = false
        let background = UIView()
        background.addSubview(status)
        NSLayoutConstraint.activate([
            status.centerXAnchor.constraint(equalTo: background.centerXAnchor),
            status.centerYAnchor.constraint(equalTo: background.centerYAnchor),
            status.leadingAnchor.constraint(greaterThanOrEqualTo: background.leadingAnchor, constant: 24),
            status.trailingAnchor.constraint(lessThanOrEqualTo: background.trailingAnchor, constant: -24)
        ])
        tableView.backgroundView = background
    }

    override func viewWillAppear(_ animated: Bool) {
        super.viewWillAppear(animated)
        navigationController?.setToolbarHidden(false, animated: animated)
        loadFolders()
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        guard let header = tableView.tableHeaderView else { return }
        let width = tableView.bounds.width
        let height = header.systemLayoutSizeFitting(
            CGSize(width: width, height: UIView.layoutFittingCompressedSize.height),
            withHorizontalFittingPriority: .required,
            verticalFittingPriority: .fittingSizeLevel
        ).height
        if header.frame.width != width || abs(header.frame.height - height) > 0.5 {
            header.frame.size = CGSize(width: width, height: height)
            tableView.tableHeaderView = header
        }
    }

    private func loadFolders() {
        let request = UUID()
        loadID = request
        isLoading = true
        canOpen = false
        openButton.isEnabled = false
        folders = []
        tableView.reloadData()
        statusLabel.text = "Loading…"
        spinner.startAnimating()
        tableView.backgroundView?.isHidden = false
        let current = folder
        let boundary = session.boundary
        Self.enumerationQueue.async { [weak self] in
            let result: Result<[URL], Error> = Result {
                let directory = try Self.checkedDirectory(current, boundary: boundary)
                // One level only: no traversal, resource copying, or file-content reads.
                let entries = try FileManager.default.contentsOfDirectory(
                    at: directory, includingPropertiesForKeys: Array(Self.directoryKeys),
                    options: []
                )
                var children: [URL] = []
                for entry in entries {
                    // Ignore files, links, and entries that disappeared during enumeration.
                    guard let values = try? entry.resourceValues(forKeys: Self.directoryKeys),
                          values.isDirectory == true, values.isSymbolicLink != true,
                          let child = try? Self.checkedDirectory(entry, boundary: boundary)
                    else { continue }
                    children.append(child)
                }
                // Recheck in case the current directory changed during enumeration.
                _ = try Self.checkedDirectory(directory, boundary: boundary)
                return children.sorted {
                    let order = $0.lastPathComponent.localizedStandardCompare($1.lastPathComponent)
                    return order == .orderedSame
                        ? $0.lastPathComponent < $1.lastPathComponent
                        : order == .orderedAscending
                }
            }
            DispatchQueue.main.async { [weak self] in
                guard let self = self, self.loadID == request else { return }
                self.isLoading = false
                self.spinner.stopAnimating()
                switch result {
                case .success(let children):
                    self.folders = children
                    self.canOpen = true
                    self.openButton.isEnabled = !self.session.didOpen
                    self.statusLabel.text = self.initialError.map { _ in
                        "Unable to open the requested folder. Showing OpenWar3's local folder instead."
                    } ?? "No subfolders. You can open this folder or choose Other Folder…."
                    self.tableView.backgroundView?.isHidden = !children.isEmpty
                    if let message = self.initialError {
                        self.showError(message)
                    }
                case .failure:
                    self.folders = []
                    self.canOpen = false
                    self.openButton.isEnabled = false
                    self.statusLabel.text = "Unable to read this folder. It may have been moved or removed. Go back or choose Other Folder… to try again."
                    self.tableView.backgroundView?.isHidden = false
                }
                self.tableView.reloadData()
            }
        }
    }

    override func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int {
        folders.count
    }

    override func tableView(_ tableView: UITableView,
                            cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let cell = tableView.dequeueReusableCell(withIdentifier: "folder", for: indexPath)
        let name = folders[indexPath.row].lastPathComponent
        var content = cell.defaultContentConfiguration()
        content.text = name
        content.image = UIImage(systemName: "folder")
        cell.contentConfiguration = content
        cell.accessoryType = .disclosureIndicator
        cell.accessibilityIdentifier = "ow3-folder-\(name)"
        cell.accessibilityLabel = name
        return cell
    }

    override func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        tableView.deselectRow(at: indexPath, animated: true)
        guard !isLoading, !session.didOpen, folders.indices.contains(indexPath.row) else { return }
        do {
            let child = try Self.checkedDirectory(folders[indexPath.row], boundary: session.boundary)
            navigationController?.pushViewController(
                LocalFolderPicker(folder: child, session: session), animated: true
            )
        } catch {
            showError(error.localizedDescription)
        }
    }

    @objc private func openFolder() {
        guard canOpen, !isLoading, !session.didOpen else { return }
        do {
            let selected = try Self.checkedDirectory(folder, boundary: session.boundary)
            // Shared by all pushed controllers, so navigating back cannot open twice.
            session.didOpen = true
            openButton.isEnabled = false
            session.onOpen(selected)
        } catch {
            canOpen = false
            openButton.isEnabled = false
            showError(error.localizedDescription)
        }
    }

    @objc private func cancelPicker() {
        session.onCancel()
    }

    @objc private func browseFolders() {
        session.onBrowse()
    }

    private func showError(_ message: String) {
        // System errors can embed absolute paths; expose only our own stable message.
        let alert = UIAlertController(
            title: "Unable to Open Folder",
            message: "The folder could not be accessed. It may have been moved, removed, or replaced by a symbolic link. Go back or choose Other Folder… to try again.",
            preferredStyle: .alert
        )
        alert.addAction(UIAlertAction(title: "OK", style: .default))
        if presentedViewController == nil { present(alert, animated: true) }
    }

    nonisolated private static func contains(_ candidate: URL, boundary: URL) -> Bool {
        guard candidate.isFileURL, boundary.isFileURL else { return false }
        let parent = boundary.standardizedFileURL.pathComponents
        let child = candidate.standardizedFileURL.pathComponents
        return child.count >= parent.count && Array(child.prefix(parent.count)) == parent
    }

    nonisolated private static func checkedDirectory(_ url: URL, boundary: URL) throws -> URL {
        guard url.isFileURL else { throw FolderError.outsideRoot }
        let normalized = url.standardizedFileURL
        guard contains(normalized, boundary: boundary) else { throw FolderError.outsideRoot }

        // Check every component below the trusted canonical boundary: an ancestor link
        // is forbidden even when it resolves to another directory still inside Documents.
        var componentURL = boundary
        let suffix = normalized.pathComponents.dropFirst(boundary.pathComponents.count)
        try requireDirectory(componentURL)
        for component in suffix {
            componentURL.appendPathComponent(component, isDirectory: true)
            try requireDirectory(componentURL)
        }
        let resolvedBoundary = boundary.resolvingSymlinksInPath().standardizedFileURL
        let resolved = normalized.resolvingSymlinksInPath().standardizedFileURL
        var expected = resolvedBoundary
        for component in suffix {
            expected.appendPathComponent(component, isDirectory: true)
        }
        // iOS can spell the sandbox's system ancestors as /var or /private/var.
        // Allow that canonicalization, while refusing any link below the boundary.
        guard contains(resolved, boundary: resolvedBoundary),
              resolved.path == expected.standardizedFileURL.path else {
            throw FolderError.outsideRoot
        }
        return resolved
    }

    nonisolated private static func requireDirectory(_ url: URL) throws {
        let values = try url.resourceValues(forKeys: directoryKeys)
        guard values.isSymbolicLink != true else { throw FolderError.symbolicLink }
        guard values.isDirectory == true else { throw FolderError.notDirectory }
    }
}
