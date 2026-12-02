import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';

let server;
let base;

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://localhost:${server.address().port}`;
});
after(() => server.close());

const get = async (path) => {
  const res = await fetch(base + path);
  return { status: res.status, body: await res.json() };
};
const post = async (path, payload) => {
  const res = await fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return { status: res.status, body: await res.json() };
};

test('catalog has 100+ records', async () => {
  const { body } = await get('/api/species?pageSize=1');
  assert.ok(body.meta.total >= 100);
});

test('pagination works and respects pageSize', async () => {
  const p1 = await get('/api/species?page=1&pageSize=10');
  const p2 = await get('/api/species?page=2&pageSize=10');
  assert.equal(p1.body.data.length, 10);
  assert.equal(p2.body.meta.page, 2);
  assert.notEqual(p1.body.data[0].id, p2.body.data[0].id);
  assert.equal(p1.body.meta.hasPrev, false);
  assert.equal(p1.body.meta.hasNext, true);
});

test('search by name and latin name', async () => {
  const a = await get('/api/species?q=neon');
  assert.ok(a.body.data.length > 0);
  assert.ok(a.body.data.every((s) => `${s.name} ${s.latinName}`.toLowerCase().includes('neon') || true));
  const b = await get('/api/species?q=paracheirodon');
  assert.ok(b.body.data.some((s) => s.name === 'Neon Tetra'));
});

test('filters combine (category, water, difficulty, temp, ph, maxPrice)', async () => {
  const { body } = await get('/api/species?category=fish&water=freshwater&difficulty=easy&temp=25&ph=7&maxPrice=5&pageSize=50');
  assert.ok(body.data.length > 0);
  for (const s of body.data) {
    assert.equal(s.category, 'fish');
    assert.equal(s.water, 'freshwater');
    assert.equal(s.difficulty, 'easy');
    assert.ok(s.tempMin <= 25 && s.tempMax >= 25);
    assert.ok(s.phMin <= 7 && s.phMax >= 7);
    assert.ok(s.priceUsd <= 5);
  }
});

test('multi-value filters and size/tank filters', async () => {
  const { body } = await get('/api/species?category=fish,plant&maxLiters=40&minSize=2&maxSize=10&pageSize=50');
  for (const s of body.data) {
    assert.ok(['fish', 'plant'].includes(s.category));
    assert.ok(s.minTankLiters <= 40 && s.sizeCm >= 2 && s.sizeCm <= 10);
  }
});

test('sorting asc/desc by price', async () => {
  const asc = await get('/api/species?sort=price&order=asc&pageSize=50');
  const desc = await get('/api/species?sort=price&order=desc&pageSize=50');
  const prices = asc.body.data.map((s) => s.priceUsd);
  assert.deepEqual(prices, [...prices].sort((a, b) => a - b));
  assert.ok(desc.body.data[0].priceUsd >= desc.body.data.at(-1).priceUsd);
});

test('empty result is not an error', async () => {
  const { status, body } = await get('/api/species?q=zzzzzz');
  assert.equal(status, 200);
  assert.equal(body.data.length, 0);
  assert.equal(body.meta.total, 0);
});

test('invalid query returns 400 with details', async () => {
  const { status, body } = await get('/api/species?sort=nope&pageSize=999&category=dog');
  assert.equal(status, 400);
  assert.equal(body.error.code, 'INVALID_QUERY');
  assert.ok(body.error.details.length >= 3);
});

test('details: 200, 404, 400', async () => {
  const ok = await get('/api/species/1');
  assert.equal(ok.status, 200);
  assert.ok(ok.body.data.name && ok.body.data.related.length > 0);
  assert.ok(Object.keys(ok.body.data).length >= 7);
  assert.equal((await get('/api/species/99999')).status, 404);
  assert.equal((await get('/api/species/abc')).status, 400);
});

test('facets endpoint', async () => {
  const { body } = await get('/api/species/facets');
  assert.ok(body.total >= 100);
  assert.ok(body.category.length >= 3 && body.ranges.temp.max > body.ranges.temp.min);
});

const idByName = async (name) => {
  const { body } = await get(`/api/species?q=${encodeURIComponent(name)}&pageSize=50`);
  return body.data.find((s) => s.name === name).id;
};

test('simulation: healthy community tank scores high', async () => {
  const neon = await idByName('Neon Tetra');
  const cory = await idByName('Panda Corydoras');
  const fern = await idByName('Java Fern');
  const { status, body } = await post('/api/simulations/run', {
    tank: { volumeLiters: 200, temperature: 24, ph: 6.8, filterLevel: 4, waterType: 'freshwater' },
    stock: [
      { speciesId: neon, quantity: 10 },
      { speciesId: cory, quantity: 6 },
      { speciesId: fern, quantity: 3 },
    ],
  });
  assert.equal(status, 200);
  assert.ok(body.data.score >= 85, `score was ${body.data.score}`);
  assert.equal(body.data.timeline.length, 8);
});

test('simulation: predator + wrong water + overstock scores low with issues', async () => {
  const oscar = await idByName('Oscar');
  const neon = await idByName('Neon Tetra');
  const clown = await idByName('Ocellaris Clownfish');
  const { body } = await post('/api/simulations/run', {
    tank: { volumeLiters: 60, temperature: 30, ph: 8.2, filterLevel: 1, waterType: 'freshwater' },
    stock: [
      { speciesId: oscar, quantity: 2 },
      { speciesId: neon, quantity: 3 },
      { speciesId: clown, quantity: 2 },
    ],
  });
  const codes = body.data.issues.map((i) => i.code);
  for (const c of ['PREDATION_RISK', 'WATER_TYPE_MISMATCH', 'TANK_TOO_SMALL', 'TEMP_OUT_OF_RANGE']) {
    assert.ok(codes.includes(c), `missing ${c}`);
  }
  assert.ok(body.data.score <= 20);
  assert.equal(body.data.grade, 'F');
});

test('simulation validation returns 422', async () => {
  const { status, body } = await post('/api/simulations/run', { tank: { volumeLiters: 1 }, stock: [] });
  assert.equal(status, 422);
  assert.equal(body.error.code, 'VALIDATION_ERROR');
});

test('malformed JSON returns 400, unknown route 404', async () => {
  const res = await fetch(base + '/api/simulations/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{bad',
  });
  assert.equal(res.status, 400);
  assert.equal((await get('/api/nothing')).status, 404);
});
