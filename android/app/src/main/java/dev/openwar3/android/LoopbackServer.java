package dev.openwar3.android;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.*;
import java.util.concurrent.*;

/** Phone-only HTTP transport. No LAN listener, uploads, or arbitrary filesystem paths.
 * RFC 9110/9112: bounded headers, GET/HEAD only, chunked bodies, connection close.
 * A one-use launch URL establishes an HttpOnly same-site session cookie.
 */
public final class LoopbackServer implements AutoCloseable {
    public interface Content { Reply open(String target, String method) throws Exception; }
    public static final class Reply {
        final int status; final String mime; final InputStream body;
        final Map<String,String> headers = new LinkedHashMap<>();
        public Reply(int status, String mime, InputStream body) { this.status=status; this.mime=mime; this.body=body; }
        static Reply text(int status, String text) { return new Reply(status,"text/plain; charset=utf-8",new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8))); }
    }
    private final ServerSocket listener = new ServerSocket();
    // ThreadPoolExecutor's documented queue-before-growth rule left real reads
    // behind two idle browser preconnects until their 15-second header timeout.
    // Make the existing eight-reader cap the core size so idle sockets do not
    // hold all readers; keep the bounded queue for bursts of asset requests.
    // Source: Java SE ThreadPoolExecutor, "Core and maximum pool sizes" / "Queuing";
    // tools/androidLoopbackCheck.java reproduces the idle-connection stall.
    private final ExecutorService pool = new ThreadPoolExecutor(8, 8, 30, TimeUnit.SECONDS, new ArrayBlockingQueue<>(64));
    private final Set<Socket> sockets = ConcurrentHashMap.newKeySet();
    private final Set<String> launches = ConcurrentHashMap.newKeySet();
    private final String session = token();
    private final Content content;
    private volatile boolean closed;
    public LoopbackServer(int port, Content content) throws IOException {
        this.content=content;
        try { listener.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"),port)); }
        catch (IOException e) { listener.close(); pool.shutdownNow(); throw e; }
        Thread accept = new Thread(this::accept,"OpenWar3-browser"); accept.setDaemon(true); accept.start();
    }
    public int port() { return listener.getLocalPort(); }
    public String origin() { return "http://127.0.0.1:"+port(); }
    public String launchUrl() { String nonce=token(); if(launches.size()>16)launches.clear(); launches.add(nonce); return origin()+"/session?token="+nonce; }
    private static String token() { byte[] bytes=new byte[32]; new SecureRandom().nextBytes(bytes); return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes); }
    private void accept() {
        while(!closed) try {
            Socket socket=listener.accept(); socket.setSoTimeout(15000); sockets.add(socket);
            try { pool.execute(()->handle(socket)); } catch(RejectedExecutionException e) { sockets.remove(socket); socket.close(); }
        } catch(IOException e) { if(!closed)close(); }
    }
    private void handle(Socket socket) {
        try(Socket client=socket) {
            InputStream in=client.getInputStream(); ByteArrayOutputStream bytes=new ByteArrayOutputStream();
            int match=0; byte[] end={13,10,13,10};
            while(match<4) { int b=in.read(); if(b<0)return; bytes.write(b); if(bytes.size()>16384){send(client,Reply.text(431,"Headers too large"),false);return;} match=b==end[match]?match+1:(b==13?1:0); }
            String[] lines=new String(bytes.toByteArray(),StandardCharsets.ISO_8859_1).split("\r\n");
            String[] request=lines[0].split(" ");
            if(request.length!=3 || !request[2].equals("HTTP/1.1")){send(client,Reply.text(400,"Invalid request"),false);return;}
            Map<String,String> headers=new HashMap<>();
            for(int i=1;i<lines.length;i++) { int at=lines[i].indexOf(':'); if(at<1){send(client,Reply.text(400,"Invalid header"),false);return;} String name=lines[i].substring(0,at).toLowerCase(Locale.ROOT); if(headers.put(name,lines[i].substring(at+1).trim())!=null){send(client,Reply.text(400,"Duplicate header"),false);return;} }
            boolean head=request[0].equals("HEAD");
            if(!head && !request[0].equals("GET")){send(client,Reply.text(405,"Read only"),false);return;}
            if(!("127.0.0.1:"+port()).equals(headers.get("host")) || (headers.containsKey("origin") && !origin().equals(headers.get("origin")))) {send(client,Reply.text(403,"Local session only"),head);return;}
            String target=request[1];
            if(!target.startsWith("/") || target.startsWith("//") || target.contains("\\")){send(client,Reply.text(400,"Invalid target"),head);return;}
            if(target.startsWith("/session?token=") && !head && launches.remove(target.substring(15))) {
                // Commit a first-party document before navigating. Chrome/Edge can
                // omit Strict cookies through an external-intent redirect chain.
                // Chromium SameSite FAQ / cookie_util.h redirect-chain semantics.
                String html="<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>OpenWar3</title><body style='background:#0a1725;color:#e8e1ce;font:18px sans-serif;padding:8vw'><p>正在连接本机游戏…</p><a style='color:#9cdbcf' href='/?android-browser'>进入游戏</a><script>location.replace('/?android-browser');</script>";
                Reply reply=new Reply(200,"text/html; charset=utf-8",new ByteArrayInputStream(html.getBytes(StandardCharsets.UTF_8)));
                reply.headers.put("Set-Cookie","ow3session="+session+"; HttpOnly; SameSite=Strict; Path=/");
                send(client,reply,false);return;
            }
            boolean authorized=Arrays.stream(headers.getOrDefault("cookie","").split(";")).anyMatch(c->c.trim().equals("ow3session="+session));
            if(!authorized || "cross-site".equals(headers.get("sec-fetch-site"))) {send(client,Reply.text(403,"请回到 OpenWar3，重新点击「使用浏览器打开」。"),head);return;}
            try { send(client,content.open(target,request[0]),head); } catch(Exception e) {send(client,Reply.text(404,"Resource unavailable"),head);}
        } catch(IOException ignored) { /* Closing a browser tab cancels its streams. */ }
        finally { sockets.remove(socket); }
    }
    private static void send(Socket client, Reply reply, boolean head) throws IOException {
        try(InputStream body=reply.body) {
            OutputStream out=client.getOutputStream();
            StringBuilder h=new StringBuilder("HTTP/1.1 ").append(reply.status).append(" Response\r\nContent-Type: ").append(reply.mime)
                .append("\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nX-Frame-Options: DENY\r\nCross-Origin-Resource-Policy: same-origin\r\nTransfer-Encoding: chunked\r\n");
            reply.headers.forEach((k,v)->h.append(k).append(": ").append(v).append("\r\n")); h.append("\r\n");
            out.write(h.toString().getBytes(StandardCharsets.UTF_8));
            if(!head) { byte[] buffer=new byte[65536]; int n; while((n=body.read(buffer))!=-1) { if(n==0)continue;out.write((Integer.toHexString(n)+"\r\n").getBytes(StandardCharsets.US_ASCII));out.write(buffer,0,n);out.write(new byte[]{13,10}); } out.write("0\r\n\r\n".getBytes(StandardCharsets.US_ASCII)); }
            out.flush();
        }
    }
    @Override public void close() { closed=true; try{listener.close();}catch(IOException ignored){} for(Socket s:sockets)try{s.close();}catch(IOException ignored){} sockets.clear();pool.shutdownNow(); }
}
