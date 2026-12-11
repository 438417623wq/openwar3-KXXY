import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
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
