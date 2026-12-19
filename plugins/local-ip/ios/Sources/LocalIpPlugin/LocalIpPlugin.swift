import Foundation
import Capacitor

@objc(LocalIpPlugin)
public class LocalIpPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LocalIpPlugin"
    public let jsName = "LocalIp"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getAddress", returnType: CAPPluginReturnPromise)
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
}
