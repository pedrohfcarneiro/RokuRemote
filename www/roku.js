/* Cliente da API ECP da Roku (External Control Protocol, porta 8060).
 * Funciona no app (HTTP nativo via Capacitor) e no navegador (fetch). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RokuLib = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function xmlText(xml, tag) {
    var m = new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>').exec(xml || '');
    return m ? decode(m[1].trim()) : '';
  }
  function decode(s) {
    return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  }
  function parseDeviceInfo(xml) {
    return {
      name: xmlText(xml, 'user-device-name') || xmlText(xml, 'friendly-device-name') ||
            xmlText(xml, 'friendly-model-name') || 'Roku',
      model: xmlText(xml, 'model-name'),
      isTv: xmlText(xml, 'is-tv') === 'true',
      power: xmlText(xml, 'power-mode'),
      serial: xmlText(xml, 'serial-number')
    };
  }
  function parseApps(xml) {
    var apps = [], re = /<app\s+([^>]*)>([\s\S]*?)<\/app>/g, m;
    while ((m = re.exec(xml || ''))) {
      var id = /id="([^"]+)"/.exec(m[1]);
      var type = /type="([^"]+)"/.exec(m[1]);
      if (id) apps.push({ id: id[1], type: type ? type[1] : '', name: decode(m[2].trim()) });
    }
    return apps;
  }

  /* '192.168.0.25' -> '192.168.0.' (ou '' se não for IPv4 privado) */
  function prefixOf(ip) {
    var m = /^(10|172\.(1[6-9]|2\d|3[01])|192\.168)\.(\d+\.)?(\d+)\.(\d+)$/.exec(String(ip || '').trim());
    var q = /^(\d+)\.(\d+)\.(\d+)\.\d+$/.exec(String(ip || '').trim());
    return m && q ? q[1] + '.' + q[2] + '.' + q[3] + '.' : '';
  }

  /* transport(method, url, {timeout, blob}) -> Promise<{status, data}> */
  function create(transport) {
    var host = '';
    function base() { return 'http://' + (host.indexOf(':') > -1 ? host : host + ':8060'); }
    function need() { if (!host) throw new Error('Nenhuma TV configurada'); }
    function ok(r) { if (r.status < 200 || r.status >= 300) throw new Error('HTTP ' + r.status); return r; }

    var api = {
      setHost: function (h) { host = String(h || '').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, ''); },
      getHost: function () { return host; },

      key: function (name) {
        need();
        return transport('POST', base() + '/keypress/' + encodeURIComponent(name), { timeout: 2500 }).then(ok);
      },
      char: function (c) { return api.key('Lit_' + c); },
      text: function (str) {
        var chars = Array.from(String(str)), p = Promise.resolve();
        chars.forEach(function (c) { p = p.then(function () { return api.char(c); }); });
        return p;
      },
      launch: function (id) {
        need();
        return transport('POST', base() + '/launch/' + encodeURIComponent(id), { timeout: 4000 }).then(ok);
      },
      deviceInfo: function (timeout) {
        need();
        return transport('GET', base() + '/query/device-info', { timeout: timeout || 3000 })
          .then(ok).then(function (r) { return parseDeviceInfo(r.data); });
      },
      apps: function () {
        need();
        return transport('GET', base() + '/query/apps', { timeout: 4000 })
          .then(ok).then(function (r) { return parseApps(r.data); });
      },
      icon: function (id) {
        need();
        return transport('GET', base() + '/query/icon/' + encodeURIComponent(id), { timeout: 4000, blob: true })
          .then(ok).then(function (r) { return r.data; });
      },

      /* Consulta um IP e devolve os dados da TV (com .ip) ou rejeita */
      probe: function (ip) {
        return transport('GET', 'http://' + ip + ':8060/query/device-info', { timeout: 2500 })
          .then(ok).then(function (r) {
            if (!/<device-info>/.test(r.data || '')) throw new Error('nao e Roku');
            var d = parseDeviceInfo(r.data); d.ip = ip; return d;
          });
      },

      /* Procura TVs Roku numa sub-rede, ex.: scan('192.168.0.') */
      scan: function (prefix, onProgress) {
        var found = [], next = 1, done = 0, total = 254, workers = [];
        function worker() {
          if (next > total) return Promise.resolve();
          var n = next++, ip = prefix + n;
          return transport('GET', 'http://' + ip + ':8060/query/device-info', { timeout: 1200 })
            .then(function (r) {
              if (r.status === 200 && /<device-info>/.test(r.data || '')) {
                var d = parseDeviceInfo(r.data); d.ip = ip; found.push(d);
              }
            }, function () {})
            .then(function () { done++; if (onProgress) onProgress(done, total, found); return worker(); });
        }
        for (var i = 0; i < 64; i++) workers.push(worker());
        return Promise.all(workers).then(function () { return found; });
      }
    };
    return api;
  }

  return { create: create, prefixOf: prefixOf, parseDeviceInfo: parseDeviceInfo, parseApps: parseApps };
});
