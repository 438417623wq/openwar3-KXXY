import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("--ow3-picker-ui-test") ||
           ProcessInfo.processInfo.environment["OW3_PICKER_TEST_FOLDER"] != nil {
            // Only the explicit UI-test launch forgets selection and the Web Storage origin.
            // InstallStore.recordKey and GameViewController.portKey are the production keys.
            UserDefaults.standard.removeObject(forKey: "OpenWar3.installFolder")
            UserDefaults.standard.removeObject(forKey: GameViewController.portKey)
            do {
                try seedPickerUITestFolders()
                NSLog("OpenWar3 picker UI-test fixtures prepared")
            } catch {
                NSLog("OpenWar3 picker UI-test seed failed: %@", String(describing: error))
            }
        }
        #endif
        return true
    }

    #if DEBUG
    private func seedPickerUITestFolders() throws {
        let files = FileManager.default
        let documents = try files.url(for: .documentDirectory, in: .userDomainMask,
                                      appropriateFor: nil, create: true)
        for name in ["OpenWar3UITest-Invalid", "OpenWar3UITest-Classic"] {
            let folder = documents.appendingPathComponent(name, isDirectory: true)
            // A previous run or a user may have put something here. Never erase, replace,
            // follow a pre-existing symlink, or write into a pre-existing fixture folder.
            guard !files.fileExists(atPath: folder.path),
                  (try? files.destinationOfSymbolicLink(atPath: folder.path)) == nil else { continue }
            try files.createDirectory(at: folder, withIntermediateDirectories: false)
            if name == "OpenWar3UITest-Classic" {
                // Deliberately invalid, original synthetic bytes; no game data or MPQ content.
                for archive in ["War3.mpq", "War3x.mpq"] {
                    let bytes = Data("OpenWar3 UI-test synthetic invalid archive: \(archive)\n".utf8)
                    try bytes.write(to: folder.appendingPathComponent(archive), options: .withoutOverwriting)
                }
            }
        }
    }
    #endif

    func applicationWillTerminate(_ application: UIApplication) {
        for scene in application.connectedScenes {
            (scene.delegate as? SceneDelegate)?.stop()
        }
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession,
               options connectionOptions: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = GameViewController()
        self.window = window
        window.makeKeyAndVisible()
    }

    func stop() {
        (window?.rootViewController as? GameViewController)?.stop()
    }

    func sceneDidDisconnect(_ scene: UIScene) {
        // Not sceneWillResignActive: the system folder picker must not lose its caller.
        stop()
        window = nil
    }
}
