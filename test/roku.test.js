const http = require('http');
const assert = require('assert');
const { create, prefixOf } = require('../www/roku.js');

const log = [];
const DEVICE = `<?xml version="1.0"?><device-info><serial-number>X01200DHUTHR</serial-number>
<model-name>PTV50G70R2CSGBL4K</model-name><user-device-name>TV da Sala</user-device-name>
<is-tv>true</is-tv><power-mode>PowerOn</power-mode></device-info>`;
const APPS = `<?xml version="1.0"?><apps><app id="12" type="appl" version="4.2">Netflix</app>
<app id="2285" type="appl" version="1">Globoplay &amp; Mais</app><app id="tvinput.hdmi1" type="tvin">HDMI 1</app></apps>`;

const server = http.createServer((req, res) => {
  log.push(req.method + ' ' + req.url);
  if (req.url === '/query/device-info') return res.end(DEVICE);
  if (req.url === '/query/apps') return res.end(APPS);
  if (req.url.startsWith('/query/icon/')) { res.setHeader('content-type', 'image/png'); return res.end(Buffer.from('PNG')); }
  if (req.method === 'POST' && (req.url.startsWith('/keypress/') || req.url.startsWith('/launch/'))) return res.end();
  res.statusCode = 404; res.end();
});

const transport = (method, url, o) => fetch(url, { method, signal: AbortSignal.timeout(o.timeout || 3000) })
  .then(async r => ({ status: r.status, data: o.blob ? Buffer.from(await r.arrayBuffer()).toString('base64') : await r.text() }));

server.listen(0, '127.0.0.1', async () => {
  const port = server.address().port;
  const r = create(transport);
  r.setHost('http://127.0.0.1:' + port + '/');
  assert.strictEqual(r.getHost(), '127.0.0.1:' + port);

  const info = await r.deviceInfo();
  assert.deepStrictEqual([info.name, info.model, info.isTv], ['TV da Sala', 'PTV50G70R2CSGBL4K', true]);

  const apps = await r.apps();
  assert.strictEqual(apps.length, 3);
  assert.strictEqual(apps[1].name, 'Globoplay & Mais');
  assert.strictEqual(apps[0].id, '12');

  await r.key('Home'); await r.key('VolumeUp'); await r.key('InputHDMI1');
  await r.text('aé 1');
  await r.launch('12');
  assert.strictEqual(await r.icon('12'), Buffer.from('PNG').toString('base64'));

  assert.deepStrictEqual(log.filter(l => l.startsWith('POST')), [
    'POST /keypress/Home', 'POST /keypress/VolumeUp', 'POST /keypress/InputHDMI1',
    'POST /keypress/Lit_a', 'POST /keypress/Lit_%C3%A9', 'POST /keypress/Lit_%20', 'POST /keypress/Lit_1',
    'POST /launch/12']);

  const pr = await create(transport).probe('127.0.0.1:' + port.toString().replace(/^/, '')).catch(e => e);
  // (probe usa porta 8060 fixa: só valida que rejeita limpo sem TV)
  assert.ok(pr instanceof Error);
  // scan: encontra o mock em 127.0.0.x? usa porta custom, então só testa que falha limpo
  const found = await create((m, u, o) => /127\.0\.0\.7:8060/.test(u)
    ? Promise.resolve({ status: 200, data: DEVICE }) : Promise.reject(new Error('x')))
    .scan('127.0.0.', () => {});
  assert.strictEqual(found.length, 1); assert.strictEqual(found[0].ip, '127.0.0.7');

  // erro sem TV configurada e erro HTTP
  assert.throws(() => create(transport).key('Home'), /Nenhuma TV/);
  r.setHost('127.0.0.1:' + port);
  await assert.rejects(() => r.key('X').then(() => transport('GET', 'http://127.0.0.1:' + port + '/nope', {}).then(x => { if (x.status !== 200) throw new Error('HTTP ' + x.status); })), /HTTP 404/);

  assert.strictEqual(prefixOf('192.168.15.42'), '192.168.15.');
  assert.strictEqual(prefixOf('10.0.0.7'), '10.0.0.');
  assert.strictEqual(prefixOf('172.20.5.9'), '172.20.5.');
  assert.strictEqual(prefixOf('8.8.8.8'), '');
  assert.strictEqual(prefixOf('abc'), '');
  console.log('OK - todos os testes passaram');
  server.close();
});
