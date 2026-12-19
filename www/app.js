(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  /* Transporte: HTTP nativo (sem CORS / conteúdo misto) no app; fetch no navegador */
  var native = window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform();
  function transport(method, url, o) {
    o = o || {};
    if (native && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorHttp) {
      return window.Capacitor.Plugins.CapacitorHttp.request({
        url: url, method: method, responseType: o.blob ? 'blob' : 'text',
        connectTimeout: o.timeout || 3000, readTimeout: o.timeout || 3000,
        headers: method === 'POST' ? { 'Content-Length': '0' } : {}
      }).then(function (r) { return { status: r.status, data: r.data }; });
    }
    var ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, o.timeout || 3000);
    return fetch(url, { method: method, signal: ctl.signal, mode: 'cors' })
      .then(function (r) {
        return (o.blob ? r.blob().then(function (b) {
          return new Promise(function (res) { var f = new FileReader(); f.onload = function () { res(String(f.result).split(',')[1]); }; f.readAsDataURL(b); });
        }) : r.text()).then(function (d) { return { status: r.status, data: d }; });
      }).finally(function () { clearTimeout(t); });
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
    if (!roku.getHost()) { openDialog(); return Promise.resolve(); }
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
    if (!roku.getHost()) return openDialog();
    roku.text(v).then(function () { el.value = ''; sent(); }, fail);
  });

  /* ---------- conexão ---------- */
  var dlg = $('#dlg');
  function openDialog() {
    $('#ip').value = roku.getHost();
    $('#prefix').value = store.get('prefix') || guessPrefix(roku.getHost());
    $('#msg').textContent = ''; $('#scanres').innerHTML = '';
    if (!dlg.open) dlg.showModal();
  }
  function guessPrefix(ip) { var m = /^(\d+\.\d+\.\d+)\.\d+$/.exec(ip || ''); return m ? m[1] + '.' : ''; }
  $('#tvbtn').addEventListener('click', openDialog);
  $('#close').addEventListener('click', function () { dlg.close(); });

  function connect(ip) {
    roku.setHost(ip); $('#msg').textContent = 'Conectando…';
    return roku.deviceInfo(4000).then(function (d) {
      store.set('ip', roku.getHost()); store.set('prefix', guessPrefix(roku.getHost()));
      appsLoadedFor = ''; failedOnce = false;
      setStatus('on', d.name + (d.model ? ' · ' + d.model : ''));
      $('#msg').textContent = ''; if (dlg.open) dlg.close();
    }, function () {
      setStatus('off'); $('#msg').textContent = 'Não consegui falar com a TV nesse IP. Verifique o IP, o Wi-Fi e a opção "Controle por aplicativos móveis" na TV.';
    });
  }
  $('#save').addEventListener('click', function () { var ip = $('#ip').value.trim(); if (ip) connect(ip); });

  var scanning = false;
  $('#scan').addEventListener('click', function () {
    if (scanning) return;
    var p = $('#prefix').value.trim();
    if (!/^\d+\.\d+\.\d+\.?$/.test(p)) { $('#msg').textContent = 'Informe a rede, ex.: 192.168.0.'; return; }
    if (p.slice(-1) !== '.') p += '.';
    store.set('prefix', p); scanning = true; $('#scanres').innerHTML = '';
    roku.scan(p, function (done, total) { $('#msg').textContent = 'Procurando… ' + Math.round(done / total * 100) + '%'; })
      .then(function (list) {
        scanning = false;
        $('#msg').textContent = list.length ? 'Toque na sua TV:' : 'Nenhuma TV encontrada nessa rede. Confira o prefixo (veja o IP do celular) e o Wi-Fi.';
        list.forEach(function (d) {
          var b = document.createElement('button'); b.type = 'button';
          b.innerHTML = '<b></b><small></small>';
          b.firstChild.textContent = d.name; b.lastChild.textContent = d.ip + (d.model ? ' · ' + d.model : '');
          b.addEventListener('click', function () { $('#ip').value = d.ip; connect(d.ip); });
          $('#scanres').appendChild(b);
        });
      });
  });

  /* ---------- início ---------- */
  var saved = store.get('ip') || new URLSearchParams(location.search).get('ip');
  if (saved) { connect(saved); } else { setTimeout(openDialog, 300); }
})();
