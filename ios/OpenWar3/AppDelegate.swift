import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    #if DEBUG
    static func preparePickerUITest() -> String? {
        let arguments = ProcessInfo.processInfo.arguments
        guard arguments.contains("--ow3-picker-ui-test") else { return nil }
        // Only an explicitly launched UI test resets its own install/origin record.
        UserDefaults.standard.removeObject(forKey: "OpenWar3.installFolder")
        UserDefaults.standard.removeObject(forKey: GameViewController.portKey)
        do {
            try seedPickerUITestFolders()
            return "Picker fixture ready"
        } catch {
            return "Picker fixture failed: \(error.localizedDescription)"
        }
    }

    private static func seedPickerUITestFolders() throws {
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
        #if DEBUG
        let fixtureStatus = AppDelegate.preparePickerUITest()
        #endif
        let window = UIWindow(windowScene: scene)
        let controller = GameViewController()
        window.rootViewController = controller
        self.window = window
        window.makeKeyAndVisible()
        #if DEBUG
        if let fixtureStatus = fixtureStatus {
            let marker = UILabel()
            marker.text = fixtureStatus
            marker.accessibilityIdentifier = "ow3-picker-fixture-status"
            marker.textColor = .white
            marker.backgroundColor = .darkGray
            marker.translatesAutoresizingMaskIntoConstraints = false
            controller.view.addSubview(marker)
            NSLayoutConstraint.activate([
                marker.bottomAnchor.constraint(equalTo: controller.view.safeAreaLayoutGuide.bottomAnchor),
                marker.leadingAnchor.constraint(equalTo: controller.view.safeAreaLayoutGuide.leadingAnchor)
            ])
        }
        #endif
    }

    func stop() {
        (window?.rootViewController as? GameViewController)?.stop()
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        // A call or another app's audio had the session while the game was away. Not
        // sceneWillResignActive's twin for stopping: the system folder picker resigns active too
        // and must not lose its caller, which is why stopping is sceneDidDisconnect's alone.
        GameViewController.declareAudioPlayback()
    }

    func sceneDidDisconnect(_ scene: UIScene) {
        // Not sceneWillResignActive: the system folder picker must not lose its caller.
        stop()
        window = nil
    }
}
