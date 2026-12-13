import dev.openwar3.android.LoopbackServer;
import java.io.*;
import java.net.*;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;

/** Real sockets: authentication, binary streams, origin checks and shutdown. */
public final class androidLoopbackCheck {
    static void check(boolean value,String message) { if(!value)throw new AssertionError(message); }
    public static void main(String[] args) throws Exception {
        byte[] payload=new byte[180000];new Random(123).nextBytes(payload);
        HttpClient client=HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).followRedirects(HttpClient.Redirect.NEVER).build();
        try(LoopbackServer server=new LoopbackServer(0,(target,method)->new LoopbackServer.Reply(200,"application/octet-stream",new ByteArrayInputStream(payload)))) {
            String origin=server.origin();
            check(client.send(HttpRequest.newBuilder(URI.create(origin+"/install/file")).build(),HttpResponse.BodyHandlers.ofByteArray()).statusCode()==403,"unauthorized data read");
            String launch=server.launchUrl();
            var auth=client.send(HttpRequest.newBuilder(URI.create(launch)).build(),HttpResponse.BodyHandlers.ofString());
            check(auth.statusCode()==200&&auth.body().contains("location.replace"),"first-party launch document");
            String set=auth.headers().firstValue("set-cookie").orElseThrow(),cookie=set.split(";")[0];
            check(set.contains("HttpOnly")&&set.contains("SameSite=Strict"),"cookie flags");
            check(client.send(HttpRequest.newBuilder(URI.create(launch)).build(),HttpResponse.BodyHandlers.ofString()).statusCode()==403,"one-use launch");
            var request=HttpRequest.newBuilder(URI.create(origin+"/install/file?path=War3.mpq&offset=4096&length=180000")).header("Cookie",cookie).build();
            check(Arrays.equals(client.send(request,HttpResponse.BodyHandlers.ofByteArray()).body(),payload),"binary/chunk integrity");
            var head=client.send(HttpRequest.newBuilder(URI.create(origin+"/")).header("Cookie",cookie).method("HEAD",HttpRequest.BodyPublishers.noBody()).build(),HttpResponse.BodyHandlers.ofByteArray());
            check(head.statusCode()==200&&head.body().length==0,"HEAD");
            for(String header:List.of("Origin","Sec-Fetch-Site")) {
                var response=client.send(HttpRequest.newBuilder(URI.create(origin+"/")).header("Cookie",cookie).header(header,header.equals("Origin")?"https://example.com":"cross-site").build(),HttpResponse.BodyHandlers.ofString());
                check(response.statusCode()==403,"cross-origin access");
            }
            check(client.send(HttpRequest.newBuilder(URI.create(origin+"/")).header("Cookie",cookie).POST(HttpRequest.BodyPublishers.noBody()).build(),HttpResponse.BodyHandlers.ofString()).statusCode()==405,"read only");
            try(Socket socket=new Socket("127.0.0.1",server.port())) {
                socket.getOutputStream().write(("GET / HTTP/1.1\r\nHost: attacker.example\r\nCookie: "+cookie+"\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
                check(new String(socket.getInputStream().readAllBytes(),StandardCharsets.UTF_8).startsWith("HTTP/1.1 403"),"DNS rebinding host");
            }
            var requests=new ArrayList<java.util.concurrent.CompletableFuture<HttpResponse<byte[]>>>();
            for(int i=0;i<8;i++)requests.add(client.sendAsync(request,HttpResponse.BodyHandlers.ofByteArray()));
            for(var pending:requests)check(Arrays.equals(pending.join().body(),payload),"parallel resource reads");
            server.close();
            try(Socket ignored=new Socket("127.0.0.1",URI.create(origin).getPort())) { throw new AssertionError("server stayed open"); }catch(ConnectException expected){}
        }
        // Browser preconnects can hold sockets open before sending request headers.
        // A real request must not wait for those idle sockets' 15-second timeout.
        try(LoopbackServer server=new LoopbackServer(0,(target,method)->new LoopbackServer.Reply(200,"application/octet-stream",new ByteArrayInputStream(payload)));
                Socket idle1=new Socket("127.0.0.1",server.port());
                Socket idle2=new Socket("127.0.0.1",server.port())) {
            var response=client.send(HttpRequest.newBuilder(URI.create(server.launchUrl())).timeout(Duration.ofSeconds(3)).build(),HttpResponse.BodyHandlers.ofString());
            check(response.statusCode()==200,"idle preconnects blocked launch");
            String cookie=response.headers().firstValue("set-cookie").orElseThrow().split(";")[0];
            var requests=new ArrayList<java.util.concurrent.CompletableFuture<HttpResponse<byte[]>>>();
            for(int i=0;i<8;i++)requests.add(client.sendAsync(HttpRequest.newBuilder(URI.create(server.origin()+"/asset/"+i))
                    .header("Cookie",cookie).timeout(Duration.ofSeconds(3)).build(),HttpResponse.BodyHandlers.ofByteArray()));
            for(var pending:requests)check(Arrays.equals(pending.join().body(),payload),"idle preconnects dropped parallel resource reads");
        }
        System.out.println("Android loopback: auth, one-use links, binary streams, HEAD, host/origin rejection, parallel reads, idle preconnects, shutdown passed");
    }
}
