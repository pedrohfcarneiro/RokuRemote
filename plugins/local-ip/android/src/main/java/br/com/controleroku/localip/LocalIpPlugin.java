package br.com.controleroku.localip;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import android.content.Context;
import android.net.wifi.WifiManager;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.Inet4Address;
import java.net.SocketTimeoutException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.net.NetworkInterface;
import java.util.Collections;

@CapacitorPlugin(name = "LocalIp")
public class LocalIpPlugin extends Plugin {

    @PluginMethod
    public void getAddress(PluginCall call) {
        JSArray list = new JSArray();
        try {
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                String name = ni.getName();
                // wlan*/swlan* = Wi-Fi, ap* = ponto de acesso, eth* = cabo; ignora celular (rmnet*, ccmni*...)
                if (!(name.startsWith("wlan") || name.startsWith("swlan") || name.startsWith("ap") || name.startsWith("eth"))) continue;
                for (InetAddress a : Collections.list(ni.getInetAddresses())) {
                    if (a instanceof Inet4Address && a.isSiteLocalAddress()) {
                        JSObject o = new JSObject();
                        o.put("iface", name);
                        o.put("ip", a.getHostAddress());
                        list.put(o);
                    }
                }
            }
        } catch (Exception ignored) {
        }
        JSObject ret = new JSObject();
        ret.put("addresses", list);
        call.resolve(ret);
    }

    /** Testa a porta 8060 (ECP da Roku) de prefix+1 .. prefix+254 em paralelo. */
    @PluginMethod
    public void scan(final PluginCall call) {
        final String prefix = call.getString("prefix", "");
        final int timeout = call.getInt("timeout", 600);
        final int port = call.getInt("port", 8060);
        new Thread(new Runnable() {
            @Override
            public void run() {
                JSArray open = new JSArray();
                ExecutorService ex = Executors.newFixedThreadPool(64);
                try {
                    List<Future<String>> fs = new ArrayList<>();
                    for (int i = 1; i <= 254; i++) {
                        final String ip = prefix + i;
                        fs.add(ex.submit(new Callable<String>() {
                            @Override
                            public String call() {
                                Socket s = new Socket();
                                try {
                                    s.connect(new InetSocketAddress(ip, port), timeout);
                                    return ip;
                                } catch (Exception e) {
                                    return null;
                                } finally {
                                    try { s.close(); } catch (Exception ignored) { }
                                }
                            }
                        }));
                    }
                    for (Future<String> f : fs) {
                        try {
                            String ip = f.get();
                            if (ip != null) open.put(ip);
                        } catch (Exception ignored) { }
                    }
                } finally {
                    ex.shutdownNow();
                }
                JSObject ret = new JSObject();
                ret.put("open", open);
                call.resolve(ret);
            }
        }).start();
    }

    /** SSDP (multicast UDP): pergunta quem é Roku na rede, independente de sub-rede. */
    @PluginMethod
    public void ssdp(final PluginCall call) {
        final int timeout = call.getInt("timeout", 2500);
        new Thread(new Runnable() {
            @Override
            public void run() {
                JSArray out = new JSArray();
                java.util.HashSet<String> seen = new java.util.HashSet<>();
                WifiManager.MulticastLock lock = null;
                DatagramSocket sock = null;
                try {
                    WifiManager wm = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                    if (wm != null) {
                        lock = wm.createMulticastLock("controleroku");
                        lock.setReferenceCounted(false);
                        lock.acquire();
                    }
                    sock = new DatagramSocket();
                    sock.setBroadcast(true);
                    sock.setSoTimeout(400);
                    byte[] msg = ("M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\n"
                        + "MAN: \"ssdp:discover\"\r\nMX: 2\r\nST: roku:ecp\r\n\r\n").getBytes("UTF-8");
                    InetAddress group = InetAddress.getByName("239.255.255.250");
                    long end = System.currentTimeMillis() + timeout;
                    long nextSend = 0;
                    byte[] buf = new byte[4096];
                    while (System.currentTimeMillis() < end) {
                        if (System.currentTimeMillis() >= nextSend) {
                            sock.send(new DatagramPacket(msg, msg.length, group, 1900));
                            nextSend = System.currentTimeMillis() + 700;
                        }
                        try {
                            DatagramPacket p = new DatagramPacket(buf, buf.length);
                            sock.receive(p);
                            String r = new String(p.getData(), 0, p.getLength(), "UTF-8").toLowerCase();
                            String ip = p.getAddress().getHostAddress();
                            if (r.contains("roku") && seen.add(ip)) out.put(ip);
                        } catch (SocketTimeoutException ignored) { }
                    }
                } catch (Exception ignored) {
                } finally {
                    try { if (sock != null) sock.close(); } catch (Exception ignored) { }
                    try { if (lock != null && lock.isHeld()) lock.release(); } catch (Exception ignored) { }
                }
                JSObject ret = new JSObject();
                ret.put("ips", out);
                call.resolve(ret);
            }
        }).start();
    }

    /** HTTP simples (GET/POST sem corpo) direto pela rede do aparelho. */
    @PluginMethod
    public void http(final PluginCall call) {
        final String urlStr = call.getString("url", "");
        final String method = call.getString("method", "GET");
        final int timeout = call.getInt("timeout", 3000);
        final boolean blob = Boolean.TRUE.equals(call.getBoolean("blob", false));
        new Thread(new Runnable() {
            @Override
            public void run() {
                HttpURLConnection c = null;
                try {
                    c = (HttpURLConnection) new URL(urlStr).openConnection();
                    c.setRequestMethod(method);
                    c.setConnectTimeout(timeout);
                    c.setReadTimeout(timeout);
                    c.setUseCaches(false);
                    if ("POST".equals(method)) {
                        c.setDoOutput(true);
                        c.setFixedLengthStreamingMode(0);
                        c.getOutputStream().close();
                    }
                    int code = c.getResponseCode();
                    InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
                    ByteArrayOutputStream bo = new ByteArrayOutputStream();
                    if (in != null) {
                        byte[] buf = new byte[4096];
                        int n;
                        while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
                        in.close();
                    }
                    JSObject ret = new JSObject();
                    ret.put("status", code);
                    ret.put("data", blob ? Base64.encodeToString(bo.toByteArray(), Base64.NO_WRAP) : bo.toString("UTF-8"));
                    call.resolve(ret);
                } catch (Exception e) {
                    call.reject(e.getClass().getSimpleName() + ": " + e.getMessage());
                } finally {
                    if (c != null) c.disconnect();
                }
            }
        }).start();
    }
}
