const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');
const { canForecast, predict } = require('../app.js');

const read = file => fs.readFileSync(require('node:path').join(__dirname, '..', file), 'utf8');
const readJSON = file => JSON.parse(read(file));

test('Poisson conserva las tasas y la selección respecto del código auditado', () => {
  const exec = require('node:child_process').execFileSync;
  const cwd = require('node:path').join(__dirname, '..');
  const base = 'f83a30a3685580150a0cb8ec439729610689a05e';
  const gitRead = file => exec('git', ['show', base+':'+file], {cwd, encoding:'utf8'});
  const snapshot = JSON.parse(gitRead('data/football.json'));
  const original = {
    localStorage: {getItem: () => null},
    data: snapshot,
  };
  const source = gitRead('app.js').split('function explainPrediction(')[0];
  vm.runInNewContext(source + '\nsnapshot=data; this.forecast=predict;', original);
  const match = snapshot.matches.find(row => !predict(row, snapshot).error);
  assert.ok(match);
  const forecast = predict(match, snapshot);
  const before = original.forecast(match);
  assert.equal(forecast.xh, before.xh);
  assert.equal(forecast.xa, before.xa);
  assert.deepEqual(forecast.selected, JSON.parse(JSON.stringify(before.selected)));
  assert.equal(forecast.selected.length, 3);
  assert.equal(forecast.candidates.length, 7);
  for (const entry of forecast.selected) {
    const options = forecast.candidates.filter(x => x.market === entry.market);
    assert.ok(Math.abs(options.reduce((sum, option) => sum + option.p, 0) - 1) < 0.0001);
    assert.equal(entry.p, Math.max(...options.map(option => option.p)));
  }
  const now = Date.parse(match.utcDate) - 1000;
  const stamp = new Date(now - 1000).toISOString();
  const data = { updatedAt: stamp, freshness: { [match.league]: {fixtures: stamp, history: stamp} } };
  const future = {...match, status: 'TIMED'};
  assert.equal(canForecast(future, data, now), true);
  assert.equal(canForecast(future, data, now + 1000), false);
  assert.equal(canForecast({...future, status: 'IN_PLAY'}, data, now), false);
  assert.equal(canForecast({...future, status: 'FINISHED'}, data, now), false);
  assert.equal(canForecast(future, {...data,history:{[match.league]:[{id:match.id}]}}, now), false);
  assert.equal(canForecast(future, {...data, errors: {[match.league+' history']: 'TimeoutError'}}, now), false);
  assert.equal(canForecast(future, {...data, freshness: {}}, now), false);
  assert.equal(canForecast(future, {...data, updatedAt: '2020-01-01'}, now), false);
});

test('manifest referencia los iconos publicados', () => {
  for (const icon of readJSON('manifest.webmanifest').icons) {
    const info = fs.readFileSync(require('node:path').join(__dirname, '..', icon.src));
    assert.equal(info.readUInt32BE(16) + 'x' + info.readUInt32BE(20), icon.sizes);
  }
});

test('service worker normaliza la caché y conserva cachés ajenas', async () => {
  const files = new Map();
  const handlers = {};
  const deleted = [];
  let online = true;
  const context = {
    URL, Headers, Response, console,
    self: {
      location: {href: 'https://example.test/matchlab/sw.js'},
      clients: {claim: async () => {}},
      addEventListener(name, callback) { handlers[name] = callback; },
    },
    fetch: async () => {
      if (!online) throw new Error('offline');
      return new Response('fresco');
    },
    caches: {
      keys: async () => ['matchlab-v14', 'matchlab-pwa-v13', 'otra-app'],
      delete: async key => deleted.push(key),
      open: async () => ({
        put: async (key, response) => files.set(key, response),
        match: async key => files.get(key)?.clone(),
      }),
    },
  };
  vm.runInNewContext(read('sw.js'), context);
  await new Promise(resolve => handlers.activate({waitUntil: promise => resolve(promise)}));
  assert.deepEqual(deleted, ['matchlab-v14', 'matchlab-pwa-v13']);
  const request = url => {
    let result;
    handlers.fetch({request: {method: 'GET', url}, respondWith: response => {result = response;}});
    return result;
  };
  const resource = 'https://example.test/matchlab/data/football.json';
  await request(resource+'?ts=1');
  await request(resource+'?ts=2');
  assert.deepEqual([...files.keys()], [resource]);
  online = false;
  const fallback = await request(resource+'?ts=3');
  assert.equal(fallback.headers.get('X-MatchLab-Cache'), 'offline');
  assert.equal(await fallback.text(), 'fresco');
  assert.equal(request('https://example.test/otra-app/index.html'), undefined);
  assert.equal(request('https://elsewhere.test/matchlab/data/football.json'), undefined);
});
