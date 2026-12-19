import Foundation
import Capacitor

@objc(LocalIpPlugin)
public class LocalIpPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LocalIpPlugin"
    public let jsName = "LocalIp"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getAddress", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "scan", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "http", returnType: CAPPluginReturnPromise)
    ]

    @objc func getAddress(_ call: CAPPluginCall) {
        var result: [[String: String]] = []
        var ifaddr: UnsafeMutablePointer<ifaddrs>?
        if getifaddrs(&ifaddr) == 0 {
            var cur = ifaddr
            while let p = cur {
                defer { cur = p.pointee.ifa_next }
                let flags = Int32(p.pointee.ifa_flags)
                guard (flags & (IFF_UP | IFF_RUNNING)) == (IFF_UP | IFF_RUNNING),
                      (flags & IFF_LOOPBACK) == 0,
                      let sa = p.pointee.ifa_addr,
                      sa.pointee.sa_family == UInt8(AF_INET) else { continue }
                let name = String(cString: p.pointee.ifa_name)
                // en* = Wi-Fi/Ethernet, bridge* = ponto de acesso; ignora celular (pdp_ip*)
                guard name.hasPrefix("en") || name.hasPrefix("bridge") else { continue }
                var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
                if getnameinfo(sa, socklen_t(sa.pointee.sa_len), &host, socklen_t(host.count),
                               nil, 0, NI_NUMERICHOST) == 0 {
                    result.append(["iface": name, "ip": String(cString: host)])
                }
            }
            freeifaddrs(ifaddr)
        }
        call.resolve(["addresses": result])
    }

    private func isOpen(_ ip: String, port: UInt16, timeoutMs: Int32) -> Bool {
        let fd = socket(AF_INET, SOCK_STREAM, 0)
        if fd < 0 { return false }
        defer { close(fd) }
        _ = fcntl(fd, F_SETFL, fcntl(fd, F_GETFL, 0) | O_NONBLOCK)
        var addr = sockaddr_in()
        addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = port.bigEndian
        if inet_pton(AF_INET, ip, &addr.sin_addr) != 1 { return false }
        let r = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                connect(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        if r == 0 { return true }
        if errno != EINPROGRESS { return false }
        var pfd = pollfd(fd: fd, events: Int16(POLLOUT), revents: 0)
        if poll(&pfd, 1, timeoutMs) <= 0 { return false }
        var err: Int32 = 0
        var len = socklen_t(MemoryLayout<Int32>.size)
        getsockopt(fd, SOL_SOCKET, SO_ERROR, &err, &len)
        return err == 0
    }

    /// Testa a porta 8060 (ECP da Roku) de prefix1..prefix254 em paralelo.
    @objc func scan(_ call: CAPPluginCall) {
        let prefix = call.getString("prefix") ?? ""
        let timeout = Int32(call.getInt("timeout") ?? 600)
        let port = UInt16(call.getInt("port") ?? 8060)
        DispatchQueue.global(qos: .userInitiated).async {
            var open: [String] = []
            let lock = NSLock()
            let group = DispatchGroup()
            let sem = DispatchSemaphore(value: 48)
            let q = DispatchQueue(label: "roku.scan", attributes: .concurrent)
            for i in 1...254 {
                let ip = "\(prefix)\(i)"
                sem.wait()
                group.enter()
                q.async {
                    if self.isOpen(ip, port: port, timeoutMs: timeout) {
                        lock.lock(); open.append(ip); lock.unlock()
                    }
                    sem.signal()
                    group.leave()
                }
            }
            group.wait()
            call.resolve(["open": open])
        }
    }

    /// HTTP simples (GET/POST sem corpo) direto pela rede do aparelho.
    @objc func http(_ call: CAPPluginCall) {
        guard let urlStr = call.getString("url"), let url = URL(string: urlStr) else {
            call.reject("URL inválida"); return
        }
        let timeout = TimeInterval(call.getInt("timeout") ?? 3000) / 1000.0
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
        req.httpMethod = call.getString("method") ?? "GET"
        if req.httpMethod == "POST" { req.httpBody = Data() }
        let blob = call.getBool("blob") ?? false
        URLSession.shared.dataTask(with: req) { data, resp, err in
            if let err = err { call.reject(err.localizedDescription); return }
            let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
            let d = data ?? Data()
            call.resolve(["status": status,
                          "data": blob ? d.base64EncodedString() : (String(data: d, encoding: .utf8) ?? "")])
        }.resume()
    }
}
