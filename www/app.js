(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  /* ---------- utilidades ---------- */
  var native = window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform();
  var LocalIp = native ? window.Capacitor.registerPlugin('LocalIp') : null;
  var VERSION = 'build 11';
  /* chamada ao módulo nativo que nunca lança de forma síncrona */
  function has(name) { try { return !!LocalIp && typeof LocalIp[name] === 'function'; } catch (e) { return false; } }
  function callPlugin(name, args) {
    return new Promise(function (res, rej) {
      try { LocalIp[name](args).then(res, rej); } catch (e) { rej(e); }
    });
  }
  function showError(where, e) {
    var t = where + ': ' + (e && e.message ? e.message : String(e));
    try { log('ERRO ' + t); toast(t); } catch (x) {}
  }
  window.addEventListener('error', function (ev) { showError('erro', ev.error || ev.message); });
  window.addEventListener('unhandledrejection', function (ev) { showError('erro', ev.reason); });
  function errText(e) { return e && e.message ? e.message : String(e); }
  function withTimeout(p, ms, label) {
    return new Promise(function (res, rej) {
      var t = setTimeout(function () { rej(new Error(label + ': sem resposta em ' + (ms / 1000) + 's')); }, ms);
      p.then(function (v) { clearTimeout(t); res(v); }, function (e) { clearTimeout(t); rej(e); });
    });
  }
  function log(line) {
    var el = document.getElementById('log'); if (!el) return;
    el.textContent += (el.textContent ? '\n' : '') + line; el.scrollTop = el.scrollHeight;
  }

  /* Transporte: HTTP nativo (módulo próprio > CapacitorHttp > fetch) */
  function viaPlugin(method, url, o) {
    return withTimeout(callPlugin('http', { url: url, method: method, timeout: o.timeout || 3000, blob: !!o.blob }), (o.timeout || 3000) + 2500, 'http')
      .then(function (r) { return { status: r.status, data: r.data }; });
  }
  function viaCapHttp(method, url, o) {
    return window.Capacitor.Plugins.CapacitorHttp.request({
      url: url, method: method, responseType: o.blob ? 'blob' : 'text',
      connectTimeout: o.timeout || 3000, readTimeout: o.timeout || 3000,
      headers: method === 'POST' ? { 'Content-Length': '0' } : {}
    }).then(function (r) { return { status: r.status, data: r.data }; });
  }
  function viaFetch(method, url, o) {
    var ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, o.timeout || 3000);
    return fetch(url, { method: method, signal: ctl.signal, mode: 'cors' })
      .then(function (r) {
        return (o.blob ? r.blob().then(function (b) {
          return new Promise(function (res) { var f = new FileReader(); f.onload = function () { res(String(f.result).split(',')[1]); }; f.readAsDataURL(b); });
        }) : r.text()).then(function (d) { return { status: r.status, data: d }; });
      }).finally(function () { clearTimeout(t); });
  }
  function transport(method, url, o) {
    o = o || {};
    if (native && has('http')) {
      return viaPlugin(method, url, o).catch(function (e) {
        var m = errText(e);
        if (/not implemented|UNIMPLEMENTED|not available/i.test(m) && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorHttp)
          return viaCapHttp(method, url, o);
        throw e;
      });
    }
    return viaFetch(method, url, o);
  }

  var roku = RokuLib.create(transport);
  var store = { get: function (k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } },
                set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };

  /* ---------- status / avisos ---------- */
  var toastT;
  function toast(msg) {
    var t = $('.toast') || document.body.appendChild(Object.assign(document.createElement('div'), { className: 'toast' }));
    t.textContent = msg; t.hidden = false; clearTimeout(toastT);
    toastT = setTimeout(function () { t.hidden = true; }, 3500);
  }
  try { $('#tvname').textContent = 'Toque para conectar · ' + VERSION; } catch (e) {}
  function setStatus(state, name) {
    $('#dot').className = 'dot ' + state;
    if (name) $('#tvname').textContent = name;
  }
  var failedOnce = false;
  function fail(e) {
    setStatus('off');
    if (!failedOnce) toast('Sem resposta da TV. Confira o Wi-Fi, o IP e o "Controle por aplicativos móveis" na TV.');
    failedOnce = true;
  }
  function sent() { failedOnce = false; setStatus('on'); }

  /* ---------- teclas ---------- */
  function press(key) {
    if (!roku.getHost()) { openDialog(true); return Promise.resolve(); }
    if (navigator.vibrate) navigator.vibrate(8);
    return roku.key(key).then(sent, fail);
  }
  $$('.key[data-key]').forEach(function (b) {
    var timer, rep;
    function stop() { clearTimeout(timer); clearInterval(rep); }
    b.addEventListener('pointerdown', function (e) {
      e.preventDefault(); stop(); press(b.dataset.key);
      if (b.hasAttribute('data-repeat'))
        timer = setTimeout(function () { rep = setInterval(function () { press(b.dataset.key); }, 140); }, 420);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) { b.addEventListener(ev, stop); });
    b.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  });

  /* ---------- abas ---------- */
  $$('nav button').forEach(function (b) {
    b.addEventListener('click', function () {
      $$('nav button').forEach(function (x) { x.classList.toggle('on', x === b); });
      $$('.view').forEach(function (v) { v.classList.toggle('on', v.id === 'v-' + b.dataset.tab); });
      if (b.dataset.tab === 'apps') loadApps();
    });
  });

  /* ---------- apps ---------- */
  var appsLoadedFor = '';
  function loadApps() {
    if (!roku.getHost()) { $('#appsmsg').textContent = 'Conecte uma TV primeiro.'; return; }
    if (appsLoadedFor === roku.getHost()) return;
    $('#appsmsg').textContent = 'Carregando…';
    roku.apps().then(function (list) {
      appsLoadedFor = roku.getHost();
      $('#appsmsg').textContent = list.length ? '' : 'Nenhum app encontrado.';
      var box = $('#apps'); box.innerHTML = '';
      list.forEach(function (a) {
        var btn = document.createElement('button'); btn.className = 'app';
        var ph = document.createElement('div'); ph.className = 'ph'; ph.textContent = a.name.charAt(0).toUpperCase();
        var nm = document.createElement('span'); nm.textContent = a.name;
        btn.appendChild(ph); btn.appendChild(nm);
        btn.addEventListener('click', function () { roku.launch(a.id).then(sent, fail); });
        box.appendChild(btn);
        roku.icon(a.id).then(function (b64) {
          var img = new Image(); img.alt = '';
          img.onload = function () { btn.replaceChild(img, ph); };
          img.src = 'data:image/png;base64,' + b64;
        }, function () {});
      });
    }, function () { $('#appsmsg').textContent = 'Não foi possível carregar os apps.'; fail(); });
  }

  /* ---------- teclado ---------- */
  $('#kbsend').addEventListener('click', function () {
    var el = $('#kbtext'); var v = el.value; if (!v) return;
    if (!roku.getHost()) return openDialog(true);
    roku.text(v).then(function () { el.value = ''; sent(); }, fail);
  });

  /* ---------- conexão ---------- */
  var dlg = $('#dlg');
  function openDialog(auto) {
    $('#ip').value = roku.getHost();
    $('#prefix').value = '';
    $('#msg').textContent = ''; $('#scanres').innerHTML = '';
    try { if (!dlg.open) dlg.showModal(); } catch (e) { dlg.setAttribute('open', ''); }
    $('#ver').textContent = VERSION;
    if (auto) { try { search(); } catch (e) { showError('busca', e); $('#msg').textContent = 'Erro ao iniciar a busca. Digite o IP da TV.'; } }
  }
  $('#tvbtn').addEventListener('click', function () { openDialog(true); });
  $('#close').addEventListener('click', function () { dlg.close(); });

  function connect(ip) {
    roku.setHost(ip); $('#msg').textContent = 'Conectando…';
    var p; try { p = roku.deviceInfo(4000); } catch (e) { p = Promise.reject(e); }
    return p.then(function (d) {
      store.set('ip', roku.getHost());
      appsLoadedFor = ''; failedOnce = false;
      setStatus('on', d.name + (d.model ? ' · ' + d.model : ''));
      $('#msg').textContent = ''; if (dlg.open) dlg.close();
      return true;
    }, function (e) {
      setStatus('off');
      $('#msg').textContent = 'Não consegui falar com a TV nesse IP. Verifique o IP, o Wi-Fi e a opção "Controle por aplicativos móveis" na TV.';
      log('Erro ao conectar em ' + ip + ': ' + errText(e));
      return false;
    });
  }
  $('#save').addEventListener('click', function () { var ip = $('#ip').value.trim(); if (ip) connect(ip); });

  /* Descobre as redes (/24) em que o celular está: plugin nativo no app, lista comum no navegador */
  var COMMON = ['192.168.0.', '192.168.1.', '192.168.15.', '192.168.100.', '10.0.0.', '192.168.2.', '10.0.1.'];
  var diag = { addrs: [], ssdp: 0, open: 0 };
  function networkPrefixes() {
    var manual = $('#prefix').value.trim();
    if (manual) { if (manual.slice(-1) !== '.') manual += '.'; return Promise.resolve([manual]); }
    var fallback = function () { return COMMON; };
    if (!has('getAddress')) return Promise.resolve(fallback());
    return withTimeout(callPlugin('getAddress', {}), 3000, 'getAddress').then(function (r) {
      var out = [];
      diag.addrs = (r.addresses || []).map(function (a) { return a.ip + ' (' + a.iface + ')'; });
      (r.addresses || []).forEach(function (a) {
        var p = RokuLib.prefixOf(a.ip); if (p && out.indexOf(p) < 0) out.push(p);
      });
      log('IP do celular: ' + (diag.addrs.join(', ') || 'não detectado'));
      return out.length ? out : fallback();
    }, function (e) { log('getAddress falhou: ' + errText(e)); return fallback(); });
  }

  function showFound(list) {
    var box = $('#scanres'); box.innerHTML = '';
    list.forEach(function (d) {
      var b = document.createElement('button'); b.type = 'button';
      b.innerHTML = '<b></b><small></small>';
      b.firstChild.textContent = d.name; b.lastChild.textContent = d.ip + (d.model ? ' · ' + d.model : '');
      b.addEventListener('click', function () { $('#ip').value = d.ip; connect(d.ip); });
      box.appendChild(b);
    });
  }
  /* Varre um /24. No app: teste de porta nativo (rápido); no navegador: HTTP */
  function scanPrefix(prefix, onProgress) {
    if (has('scan')) {
      return withTimeout(callPlugin('scan', { prefix: prefix, timeout: 700, port: 8060 }), 15000, 'scan').then(function (r) {
        log('scan ' + prefix + 'x: ' + (r.open || []).length + ' porta(s) 8060 aberta(s) ' + (r.open || []).join(', '));
        var open = r.open || [];
        return Promise.all(open.map(function (ip) { return roku.probe(ip).catch(function () { return null; }); }))
          .then(function (l) { return { found: l.filter(Boolean), open: open.length }; });
      });
    }
    return roku.scan(prefix, onProgress).then(function (l) { return { found: l, open: l.length }; });
  }
  var searchId = 0;
  function search() {
    var my = ++searchId, msg = $('#msg'), btn = $('#scan');
    $('#scanres').innerHTML = ''; $('#log').textContent = ''; btn.textContent = 'Procurando…'; msg.textContent = 'Procurando TVs no seu Wi-Fi…';
    var found = [], totalOpen = 0, scanned = [];
    diag = { addrs: [], ssdp: 0, open: 0 };
    var ssdpP = has('ssdp')
      ? withTimeout(callPlugin('ssdp', { timeout: 3000 }), 8000, 'ssdp').then(function (r) { log('SSDP: ' + (r.ips || []).length + ' resposta(s) ' + (r.ips || []).join(', ')); return r.ips || []; }, function (e) { log('SSDP falhou: ' + errText(e)); return []; })
      : Promise.resolve([]);
    function end() { if (my === searchId) btn.textContent = 'Procurar TV'; }
    networkPrefixes().then(function (prefixes) {
      var i = 0;
      function next() {
        if (my !== searchId || i >= prefixes.length) return Promise.resolve();
        var prefix = prefixes[i++]; scanned.push(prefix + 'x');
        msg.textContent = 'Procurando em ' + prefix + 'x …';
        return scanPrefix(prefix, function (done, total) {
          if (my === searchId) msg.textContent = 'Procurando em ' + prefix + 'x … ' + Math.round(done / total * 100) + '%';
        }).catch(function (e) { log('scan ' + prefix + 'x falhou: ' + errText(e)); return { found: [], open: 0 }; }).then(function (r) {
          found = found.concat(r.found); totalOpen += r.open;
          if (!has('scan') && found.length) return;
          return next();
        });
      }
      return next();
    }).then(function () {
      return ssdpP.then(function (ips) {
        diag.ssdp = ips.length;
        var known = found.map(function (d) { return d.ip; });
        var extra = ips.filter(function (ip) { return known.indexOf(ip) < 0; });
        return Promise.all(extra.map(function (ip) { return roku.probe(ip).catch(function () { return null; }); }))
          .then(function (l) { found = found.concat(l.filter(Boolean)); });
      });
    }).then(function () {
      diag.open = totalOpen;
      if (my !== searchId) return;
      end();
      if (found.length === 1) { $('#ip').value = found[0].ip; msg.textContent = 'TV encontrada: ' + found[0].name; return connect(found[0].ip); }
      if (found.length) { msg.textContent = 'Toque na sua TV:'; showFound(found); return; }
      $('#prefixwrap').hidden = false;
      msg.textContent = 'Nenhuma TV encontrada.\n\nDiagnóstico: celular ' + (diag.addrs.join(', ') || 'IP não detectado') +
        ' · redes verificadas: ' + scanned.join(', ') + ' · aparelhos com porta 8060 aberta: ' + diag.open + ' · respostas SSDP: ' + diag.ssdp +
        '.\n\nConfira se celular e TV estão no mesmo Wi-Fi e se "Controle por aplicativos móveis" está em Padrão/Permissivo na TV. Você também pode informar a rede ou o IP manualmente.';
    }).catch(function (e) {
      if (my !== searchId) return;
      end(); $('#prefixwrap').hidden = false;
      msg.textContent = 'Erro ao procurar (' + (e && e.message ? e.message : e) + '). Tente digitar o IP da TV.';
    });
  }
  $('#scan').addEventListener('click', search);

  /* ---------- início ---------- */
  var saved = store.get('ip') || new URLSearchParams(location.search).get('ip');
  function autoConnect() {
    if (saved) {
      return connect(saved).then(function (ok) { if (!ok) { setTimeout(function () { openDialog(true); }, 200); } });
    }
    setTimeout(function () { openDialog(true); }, 300);
  }
  autoConnect();
  /* ao voltar para o app sem TV conectada, procura de novo */
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && $('#dot').className.indexOf('on') < 0 && !dlg.open) openDialog(true);
  });
})();
