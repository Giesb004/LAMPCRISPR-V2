// Uitvoeren met node --test tests/*.test.cjs (Node 20+), zonder extra pakketten.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const base = new URL('https://giesb004.github.io/LAMPCRISPR-V2/');
const url = file => new URL(file, base).href;
const read = (file, encoding = 'utf8') => fs.readFileSync(path.join(__dirname, '../docs', file), encoding);
const html = read('index.html');
const manifest = JSON.parse(read('manifest.webmanifest'));

test('De publieke installatielink, startpagina, scope en pictogrammen horen bij V2', () => {
  assert.ok(read('../README.md').includes('](' + url('#installeren') + ')'));
  assert.ok(html.includes('rel="manifest" href="manifest.webmanifest"'));
  for (const key of ['id', 'start_url', 'scope']) assert.equal(url(manifest[key]), base.href);
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.name, 'LAMPCRISPR V2');
  const icons = manifest.icons;
  for (const size of ['192x192', '512x512']) {
    assert.ok(icons.some(icon => icon.sizes === size && !icon.purpose));
  }
  assert.ok(icons.some(icon => icon.purpose === 'maskable'));
  const apple = html.match(/rel="apple-touch-icon" href="([^"]+)"/)[1];
  for (const icon of [...icons, {src:apple, sizes:'180x180'}]) {
    const png = read(icon.src, null);
    assert.equal(png.toString('ascii', 1, 4), 'PNG');
    assert.equal(png.readUInt32BE(16) + 'x' + png.readUInt32BE(20), icon.sizes);
  }
});

function serviceWorker() {
  const handlers = {}, files = new Map(), deleted = [];
  let online = false;
  const cache = {
    addAll(requests) {
      for (const {url: key} of requests) {
        assert.ok(key.startsWith(base.href));
        const file = new URL(key).pathname.slice(base.pathname.length) || 'index.html';
        files.set(key, new Response(read(file, null)));
      }
    },
    put: (key, response) => files.set(key, response)
  };
  const handlersOfWorker = {
    self: {location:{href:url('sw.js')}, clients:{claim() {}},
      addEventListener(name, fn) { handlers[name] = fn; }},
    URL, Request, Response,
    caches: {
      open: async () => cache, match: async key => files.get(key)?.clone(),
      keys: async () => ['other-site', 'lampcrispr-v2:/LAMPCRISPR-V2/:0'],
      delete: key => deleted.push(key)
    },
    async fetch() {
      if (!online) throw new Error('offline');
      return new Response('updated');
    }
  };
  vm.runInNewContext(read('sw.js'), handlersOfWorker);
  function dispatch(type, request) {
    let result;
    const set = promise => { result = promise; };
    handlers[type]({request, waitUntil:set, respondWith:set});
    return result;
  }
  return {files, deleted, dispatch, connect(value) { online = value; },
    request(file, method = 'GET') { return dispatch('fetch', new Request(url(file), {method})); }};
}

test('Offline heropenen laadt alle vaste bestanden, inclusief de achtergrondworker', async () => {
  const sw = serviceWorker();
  await sw.dispatch('install');
  const resources = [...html.matchAll(/<(?:img|link|script|use) [^>]*(?:src|href)="([^"#]+)/g)].map(m => m[1]);
  for (const file of [...resources, 'worker.js', ...manifest.icons.map(icon => icon.src)]) {
    const response = await sw.request(file);
    assert.equal(response?.status, 200, file);
  }
  for (const file of ['./','index.html','./?v=oud']) {
    assert.equal(await (await sw.request(file)).text(), html);
  }
  sw.connect(true);
  await sw.request('layout.js');
  sw.connect(false);
  assert.equal(await (await sw.request('layout.js')).text(), 'updated');
});

test('Geen toegang tot andere projecten, onbekende paden of gebruikersgegevens', async () => {
  const sw = serviceWorker();
  await sw.dispatch('install');
  await sw.dispatch('activate');
  assert.deepEqual(sw.deleted, ['lampcrispr-v2:/LAMPCRISPR-V2/:0']);
  for (const file of ['../LAMPCRISPR/', '/other', 'upload', 'https://other.invalid/LAMPCRISPR-V2/']) {
    assert.equal(sw.request(file), undefined);
  }
  assert.equal(sw.request('./', 'POST'), undefined);
  sw.connect(true);
  await sw.request('./?example=private');
  assert.equal(sw.files.has(url('./?example=private')), false);
  assert.equal(await sw.files.get(base.href).clone().text(), html);
});

function installPage({agent = 'Chrome/100', standalone = false, hash = '#installeren', install} = {}) {
  const events = {}, elements = {};
  const help = {open:false, showModal() { this.open = true; }, close() { this.open = false; }};
  const action = id => ({addEventListener(_, fn) { events[id] = fn; }});
  elements['install-app'] = action('top');
  elements['install-now'] = action('confirm');
  elements['install-help'] = help;
  elements['offline-state'] = {};
  elements['install-steps'] = {querySelector(selector) {
    elements.platform = selector.split('"')[1];
    assert.ok(html.includes('data-platform="' + elements.platform + '"'));
    return {};
  }};
  const location = new URL(hash, base);
  vm.runInNewContext(read('install.js'), {
    location, history:{replaceState(a,b,file) { location.href = url(file); }},
    window:{addEventListener(name, fn) { events[name] = fn; }},
    document:{getElementById(id) { return elements[id]; }},
    matchMedia: () => ({matches:standalone, addEventListener() {}}),
    navigator:{userAgent:agent, install}
  });
  return {help, location, events, elements};
}

test('Installatielink toont passende instructies en start geen installatie zonder klik', async () => {
  for (const [agent,platform] of [['iPhone','ios'],['Android','android'],['Edg/125','edge'],
    ['Macintosh Safari/17','mac'],['Chrome/100','chrome'],['Firefox','other']]) {
    const {elements, help, location} = installPage({agent});
    assert.equal(help.open, true);
    assert.equal(location.href, base.href);
    assert.equal(elements.platform, platform);
    assert.equal(elements['install-steps'].hidden, false);
  }
  let count = 0;
  const {events,help,elements} = installPage({install:async () => { count++; }});
  assert.equal(count, 0);
  assert.equal(elements['install-now'].hidden, false);
  await events.confirm();
  assert.equal(count, 1);
  assert.equal(help.open, false);
  assert.equal(elements['install-app'].hidden, true);
});

test('Late browserprompt, annuleren en een al geopende app', async () => {
  const {events,help,elements} = installPage({hash:''});
  assert.equal(help.open, false);
  await events.top();
  assert.ok(help.open);
  let prompts = 0;
  events.beforeinstallprompt({preventDefault() {}, prompt() { prompts++; },
    userChoice:Promise.resolve({outcome:'dismissed'})});
  assert.equal(elements['install-now'].hidden, false);
  await events.confirm();
  assert.equal(prompts, 1);
  assert.equal(elements['install-steps'].hidden, false);
  events.appinstalled();
  assert.equal(help.open, false);
  assert.equal(elements['install-app'].hidden, true);
  const app = installPage({standalone:true});
  assert.equal(app.help.open, false);
  assert.equal(app.elements['install-app'].hidden, true);
});
