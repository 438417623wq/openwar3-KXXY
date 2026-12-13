package dev.openwar3.android;

import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;

/** Only the packaged game is a navigable document. Its data is not another page. Network
 *  subresources (e.g. the multiplayer relay) keep Capacitor's normal handling. */
public final class OW3WebViewClient extends BridgeWebViewClient {
    private final Bridge bridge;
    OW3WebViewClient(Bridge bridge) { super(bridge); this.bridge = bridge; }

    @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();
        if (!request.isForMainFrame() || !MainActivity.local(url)) return true;
        String path = url.getPath();
        if ("/launcher/index.html".equals(path)) bridge.getActivity().finish();
        return !"/".equals(path) && !"/index.html".equals(path);
    }

    @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();
        if (MainActivity.local(url) && InstallStore.isRoute(url.getPath())) {
            return InstallStore.get(view.getContext()).serve(url, request.getMethod(), request.getRequestHeaders().get("Range"));
        }
        return super.shouldInterceptRequest(view, request);
    }
}
