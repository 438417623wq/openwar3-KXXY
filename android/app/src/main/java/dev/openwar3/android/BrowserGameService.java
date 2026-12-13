package dev.openwar3.android;

import android.app.*;
import android.content.*;
import android.net.Uri;
import android.os.*;
import android.webkit.WebResourceResponse;
import java.io.*;
import java.nio.charset.StandardCharsets;

/** Android's foreground-service specialUse contract keeps user-started local gameplay
 * available while a different browser is foreground (developer.android.com/develop/
 * background-work/services/fgs/service-types#special-use). Stop is always explicit.
 */
public final class BrowserGameService extends Service {
    private LoopbackServer server;
    private String controls;
    private PowerManager power;
    private PowerManager.WakeLock resourceLock;
    private long renewedAt = -10000;
    private final BroadcastReceiver screen = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            if(Intent.ACTION_SCREEN_OFF.equals(intent.getAction())) releaseResources();
            else if(running) keepResourcesAvailable();
        }
    };
    public static volatile boolean running;
    @Override public void onCreate() {
        super.onCreate();
        power=getSystemService(PowerManager.class);
        resourceLock=power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"OpenWar3:BrowserResources");
        resourceLock.setReferenceCounted(false);
        IntentFilter filter=new IntentFilter(Intent.ACTION_SCREEN_OFF);
        filter.addAction(Intent.ACTION_SCREEN_ON);
        if(Build.VERSION.SDK_INT>=33)registerReceiver(screen,filter,Context.RECEIVER_NOT_EXPORTED);
        else registerReceiver(screen,filter);
    }
    /** A foreground notification alone did not keep the local server runnable on MIUI:
     * K60 Pro logs show SmartPower hibernation and Greeze thaw on returning to the app,
     * with pending Chrome reads resuming at that exact moment (2026-12-08 device QA).
     * Android PowerManager.WakeLock.acquire(timeout)/release: a bounded partial lock
     * protects active resource work. Visible pages renew it; hidden/closed pages stop,
     * the timeout releases it within 60 s, and screen-off/service-stop release at once.
     * Source: developer.android.com/develop/background-work/background-tasks/awake/wakelock
     */
    private synchronized void keepResourcesAvailable() {
        if(!power.isInteractive())return;
        long now=SystemClock.elapsedRealtime();
        if(!resourceLock.isHeld() || now-renewedAt>=10000) {
            resourceLock.acquire(60000); renewedAt=now;
        }
    }
    private synchronized void releaseResources() {
        if(resourceLock.isHeld())resourceLock.release();
        renewedAt=-10000;
    }
    @Override public IBinder onBind(Intent intent) { return null; }
    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if(intent==null || "stop".equals(intent.getAction())) { stopSelf(); return START_NOT_STICKY; }
        NotificationManager manager=getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel("browser-game","浏览器游戏",NotificationManager.IMPORTANCE_LOW));
        PendingIntent home=PendingIntent.getActivity(this,0,new Intent(this,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        PendingIntent stop=PendingIntent.getService(this,1,new Intent(this,BrowserGameService.class).setAction("stop"),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        startForeground(21,new Notification.Builder(this,"browser-game").setSmallIcon(R.drawable.app_icon)
            .setContentTitle("OpenWar3 · 浏览器游戏运行中").setContentText("本机资源服务已开启 · 点此返回应用")
            .setContentIntent(home).setOngoing(true).addAction(new Notification.Action.Builder(null,"停止服务",stop).build()).build());
        ResultReceiver receiver=intent.getParcelableExtra("result");
        Bundle result=new Bundle();
        try {
            if(server==null) {
                if(!InstallStore.get(this).ready()) throw new IOException("没有可读取的游戏资源");
                controls=intent.getStringExtra("controls");
                // Keep the same origin so this browser retains profiles/options across launches.
                // Do not silently change ports: that would make the user's saves appear lost.
                server=new LoopbackServer(18731,this::open);
                running=true;
            }
            keepResourcesAvailable();
            result.putString("url",server.launchUrl());
            if(receiver!=null)receiver.send(0,result);
        } catch(Exception e) {
            result.putString("error","无法启动浏览器游戏："+e.getMessage());
            if(receiver!=null)receiver.send(1,result); stopSelf();
        }
        return START_NOT_STICKY;
    }
    private LoopbackServer.Reply open(String target,String method) throws Exception {
        keepResourcesAvailable(); // Authorized resource requests also cover long synchronous table loads.
        Uri uri=Uri.parse(server.origin()+target);
        String path=uri.getPath();
        if("/browser/active".equals(path))return new LoopbackServer.Reply(200,"text/plain",new ByteArrayInputStream(new byte[0]));
        if("/browser/icons.json".equals(path)) return new LoopbackServer.Reply(200,"application/json",new ByteArrayInputStream(com.etheller.warsmash.android.KxxyControls.browserIcons(this).getBytes(StandardCharsets.UTF_8)));
        if("/browser/state.json".equals(path)) return new LoopbackServer.Reply(200,"application/json",new ByteArrayInputStream(controls.getBytes(StandardCharsets.UTF_8)));
        // The browser cannot invoke the native resource/import launcher.
        if(path!=null && path.startsWith("/launcher/")) return page("<meta name='viewport' content='width=device-width,initial-scale=1'><body style='background:#081526;color:#e8dfc5;font:18px sans-serif;padding:8vw'><h1>OpenWar3</h1><p>资源管理请切回 OpenWar3 应用。游戏期间请保持应用的浏览器服务运行。</p><p><a style='color:#b8d9ff' href='/?android-browser'>重新进入游戏</a></p></body>");
        WebResourceResponse response;
        if (InstallStore.isRoute(path)) response = InstallStore.get(this).serve(uri, method, null);
        else response = MainActivity.asset(this, "public" + ("/".equals(path) ? "/index.html" : path));
        if(response.getStatusCode()==200 && ("/".equals(path)||"/index.html".equals(path))) {
            try(InputStream in=response.getData(); ByteArrayOutputStream bytes=new ByteArrayOutputStream()) {
                byte[] buffer=new byte[8192];int n;while((n=in.read(buffer))!=-1)bytes.write(buffer,0,n);
                return page(new String(bytes.toByteArray(),StandardCharsets.UTF_8).replace("</head>","<meta name=\"ow3-android-browser\" content=\"local\"></head>"));
            }
        }
        LoopbackServer.Reply reply = new LoopbackServer.Reply(response.getStatusCode(), response.getMimeType(), response.getData());
        // Preserve file size/query slicing and Content-Range for upstream's CASC rangedReader.
        // Never forward Content-Length: this HTTP transport uses chunked framing throughout.
        for (String key : new String[]{"X-OW3-Size", "X-OW3-Ranges", "Accept-Ranges", "Content-Range"}) {
            String value = response.getResponseHeaders().get(key);
            if (value != null) reply.headers.put(key, value);
        }
        return reply;
    }
    private static LoopbackServer.Reply page(String html) { return new LoopbackServer.Reply(200,"text/html; charset=utf-8",new ByteArrayInputStream(html.getBytes(StandardCharsets.UTF_8))); }
    @Override public void onDestroy() { running=false;if(server!=null)server.close();releaseResources();unregisterReceiver(screen);stopForeground(STOP_FOREGROUND_REMOVE);super.onDestroy(); }
}
