package br.com.controleroku.localip;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.net.Inet4Address;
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
}
