import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import handler, { delDia } from './api/index.js';

function llamar(url) {
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, send(b) { this.body = b; return this; } };
  return handler({ url }, res);
}

test('lista recursos', () => assert.ok(llamar('/api').body.recursos.includes('/api/dichos')));
test('ruta reescrita por vercel', () => assert.equal(llamar('/api?ruta=dichos/no-dar-papaya').body.dicho, 'No dar papaya'));
test('busca sin tildes', () => assert.ok(llamar('/api/dichos?q=CAMARON').body.length >= 1));
test('filtra por campo', () => {
  const tolima = llamar('/api/platos?region=tolima').body;
  assert.deepEqual(tolima.map((p) => p.id), ['lechona', 'tamal-tolimense', 'champus', 'insulsos']); // champús es de varias regiones
  for (const r of ['valle del cauca', 'narino']) assert.ok(llamar(`/api/platos?region=${r}`).body.some((p) => p.id === 'champus'));
  assert.deepEqual(llamar('/api/platos?region=casanare').body.map((p) => p.id), ['ternera-a-la-llanera', 'cachapa']);
  assert.deepEqual(llamar('/api/platos?region=narino').body.map((p) => p.id), ['champus', 'cuy-asado', 'hervido-pastuso']);
  assert.deepEqual(llamar('/api/departamentos?nombre=santander').body.map((d) => d.nombre), ['Santander']); // no trae Norte de Santander
  assert.ok(llamar('/api/platos?region=bogota').body.some((p) => p.id === 'ajiaco')); // sin tilde
  assert.deepEqual(llamar('/api/platos?region=tolima&q=arveja').body.map((p) => p.id), ['lechona', 'tamal-tolimense']);
  assert.deepEqual(llamar('/api/platos?region=narnia').body, []);
  assert.deepEqual(llamar('/api/dichos?region=antioquia').body.map((d) => d.id), ['hagale-pues', 'ave-maria-pues', 'que-mas-pues', 'que-charro', 'pispo', 'parce', 'cucho', 'montanero', 'embejucarse', 'mecato', 'que-jartera', 'corotos', 'embolatarse', 'ome', 'que-berraquera', 'arriero-somos', 'vea-pues', 'mane', 'cacharrear', 'falton', 'camajan', 'mas-paisa-que-una-arepa', 'entrador', 'toche', 'carriel', 'gurbia']);
});
test('cada dicho tiene región', () => assert.ok(llamar('/api/dichos').body.every((d) => d.region)));
test('animales: foto con licencia, estado UICN y filtro por estado', () => {
  const animales = llamar('/api/animales').body;
  assert.ok(animales.every((a) => a.imagen.url && a.imagen.licencia && /\((LC|NT|VU|EN|CR)\)$/.test(a.estado) && a.habitat.length && a.datos.length));
  assert.ok(llamar('/api/animales?estado=peligro').body.every((a) => /\((EN|CR)\)$/.test(a.estado)));
  const deptos = llamar('/api/departamentos').body.map((d) => d.id);
  assert.ok(animales.every((a) => a.departamentos.length && a.departamentos.every((d) => deptos.includes(d))));
  assert.ok(deptos.every((d) => animales.some((a) => a.departamentos.includes(d))), 'cada departamento tiene al menos un animal en el mapa');
  assert.deepEqual(llamar('/api/animales?departamentos=rana').body, []);
  assert.ok(llamar('/api/animales?departamentos=cauca').body.some((a) => a.id === 'rana-dorada'));
});
test('coincidencia exacta manda sobre la parcial', () => {
  const santander = llamar('/api/municipios?departamento=santander').body;
  assert.equal(santander.length, 87);
  assert.ok(santander.every((m) => m.departamento === 'santander'));
  assert.ok(llamar('/api/municipios?departamento=santan').body.some((m) => m.departamento === 'norte-de-santander'));
});
test('el nombre se puede escribir con espacios, tildes o el código DANE', () => {
  assert.equal(llamar('/api/municipios?departamento=Valle%20del%20Cauca').body.length, 42);
  assert.equal(llamar('/api/municipios?departamento=norte%20de%20santander').body.length, 40);
  assert.equal(llamar('/api/municipios?departamento=San%20Andr%C3%A9s').body.length, 2);
  assert.equal(llamar('/api/municipios?departamento=cauca').body.length, 42); // no se cuela el Valle del Cauca
  assert.equal(llamar('/api/municipios?departamento_codigo=19').body.length, 42);
  assert.ok(llamar('/api/dichos?q=dar%20papaya').body.some((d) => d.id === 'no-dar-papaya'));
});
test('geografía: departamentos, municipios, ríos y mapa encajan', () => {
  const deptos = llamar('/api/departamentos').body;
  const munis = llamar('/api/municipios').body;
  const rios = llamar('/api/rios').body;
  assert.equal(deptos.length, 33);
  assert.equal(llamar('/api/departamentos/cundinamarca').body.capital_codigo, '11001'); // capital: Bogotá, no 25001
  assert.equal(deptos.reduce((s, d) => s + d.poblacion_2026, 0), munis.reduce((s, m) => s + m.poblacion_2026, 0));
  const ids = new Set(deptos.map((d) => d.id));
  assert.ok(munis.every((m) => ids.has(m.departamento)));
  assert.ok(deptos.every((d) => munis.some((m) => m.id === d.capital_codigo && m.capital)));
  assert.ok(rios.every((r) => r.departamentos.every((d) => ids.has(d) && deptos.find((x) => x.id === d).rios.includes(r.id))));
  const mapa = JSON.parse(readFileSync('mapa/colombia.topo.json', 'utf8'));
  assert.deepEqual(new Set(mapa.objects.departamentos.geometries.map((g) => g.properties.id)), ids);
  assert.deepEqual(new Set(mapa.objects.rios.geometries.map((g) => g.properties.id)), new Set(rios.map((r) => r.id)));
});
test('hoy, random y 404', () => {
  assert.ok(llamar('/api/dichos/hoy').body.id);
  assert.ok(llamar('/api/dichos/random').body.id);
  assert.equal(llamar('/api/dichos/no-existe').code, 404);
  assert.equal(llamar('/api/nada').code, 404);
});
test('delDia cambia a medianoche de Colombia', () => {
  const l = [1, 2];
  assert.equal(delDia(l, new Date('2026-11-19T04:59:00Z')), delDia(l, new Date('2026-11-18T12:00:00Z')));
  assert.notEqual(delDia(l, new Date('2026-11-19T05:00:00Z')), delDia(l, new Date('2026-11-18T12:00:00Z')));
});
test('cada item tiene id único', () => {
  for (const f of readdirSync('data')) {
    const ids = JSON.parse(readFileSync(`data/${f}`, 'utf8')).map((x) => x.id);
    assert.ok(ids.every(Boolean), `${f}: falta id`);
    assert.equal(new Set(ids).size, ids.length, `${f}: ids repetidos`);
  }
});
test('cerca: municipio más cercano a unas coordenadas', () => {
  const [bogota] = llamar('/api/municipios?cerca=4.61,-74.08&limit=1').body;
  assert.equal(bogota.id, '11001');
  assert.ok(bogota.distancia_km < 10);
  const chia = llamar('/api/municipios?cerca=4.86,-74.05&departamento=cundinamarca&limit=3').body;
  assert.equal(chia[0].nombre, 'Chía');
  assert.ok(chia.every((m, i) => m.departamento === 'cundinamarca' && (!i || m.distancia_km >= chia[i - 1].distancia_km)));
  for (const malo of ['abc', '4.6', '100,0', '4.6,']) assert.equal(llamar(`/api/municipios?cerca=${malo}`).code, 400);
  assert.deepEqual(llamar('/api/dichos?cerca=4.61,-74.08').body, []); // sin coordenadas, nada que ordenar
});
test('limit y offset paginan y X-Total-Count dice cuántos hay', () => {
  const todos = llamar('/api/municipios').body;
  const r = llamar('/api/municipios?limit=5&offset=10');
  assert.deepEqual(r.body, todos.slice(10, 15));
  assert.equal(r.headers['X-Total-Count'], String(todos.length));
  assert.equal(llamar('/api/municipios?departamento=quindio&limit=2').headers['X-Total-Count'], '12');
  assert.equal(llamar('/api/municipios?offset=1120').body.length, todos.length - 1120);
  assert.equal(llamar('/api/municipios?limit=-1').code, 400);
  assert.equal(llamar('/api/municipios?limit=uno').code, 400);
});
test('tarjeta SVG del dicho', () => {
  const r = llamar('/api/dichos/no-dar-papaya.svg');
  assert.match(r.headers['Content-Type'], /^image\/svg\+xml/);
  assert.match(r.body, /^<svg[^>]+xmlns=/);
  assert.match(r.body, /No dar papaya/);
  assert.match(llamar('/api/dichos/hoy.svg').body, /DICHO DEL DÍA/);
  assert.equal(llamar('/api/dichos/no-existe.svg').code, 404);
  assert.equal(llamar('/api/platos/ajiaco.svg').code, 404); // solo dichos
  for (const d of llamar('/api/dichos').body) assert.doesNotMatch(llamar(`/api/dichos/${d.id}.svg`).body, /&(?!#\d+;)|<(?!\/?(svg|style|clipPath|rect|g|text|tspan)[\s>])/);
});
test('caché: random nunca, hoy hasta medianoche, el resto un día en el CDN', () => {
  assert.equal(llamar('/api/dichos/random').headers['Cache-Control'], 'no-store');
  const hoy = Number(llamar('/api/dichos/hoy').headers['Cache-Control'].match(/s-maxage=(\d+)/)[1]);
  assert.ok(hoy > 0 && hoy <= 86400);
  assert.match(llamar('/api/municipios').headers['Cache-Control'], /s-maxage=86400/);
  assert.equal(llamar('/api/nada').headers['Cache-Control'], undefined);
});
