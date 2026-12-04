import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Cada data/<recurso>.json es un endpoint /api/<recurso>. Agregar platos = crear data/platos.json.
const DATA = join(process.cwd(), 'data');
const recursos = Object.fromEntries(
  readdirSync(DATA)
    .filter((f) => f.endsWith('.json'))
    .map((f) => [f.slice(0, -5), JSON.parse(readFileSync(join(DATA, f), 'utf8'))]),
);

// Sin tildes ni mayúsculas, y espacio = guion = guion bajo: "Valle del Cauca" encuentra valle-del-cauca
const normalizar = (s) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[\s_-]+/g, ' ').trim();

// Parámetros que no son filtros por campo
const ESPECIALES = new Set(['ruta', 'cerca', 'limit', 'offset']);
// Los datos solo cambian con cada deploy, y Vercel estrena caché en cada deploy
const CACHE = 'public, max-age=300, s-maxage=86400';

// Mismo item para todos durante el día, con el día contado en hora de Colombia (UTC-5).
export function delDia(lista, fecha = new Date()) {
  const dia = Math.floor((fecha.getTime() - 5 * 3600e3) / 86400e3);
  return lista[dia % lista.length];
}
const hastaMedianoche = () => 86400 - Math.floor(((Date.now() - 5 * 3600e3) % 86400e3) / 1000);

// Distancia en km sobre la Tierra entre dos puntos (haversine)
function km(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

// "12" → 12, ausente → undefined, cualquier otra cosa → NaN
const entero = (v) => (v === null ? undefined : /^\d+$/.test(v) ? Number(v) : NaN);

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
function envolver(texto, max) {
  const lineas = [];
  for (const p of texto.split(' ')) {
    const u = lineas.length - 1;
    if (u >= 0 && (lineas[u] + ' ' + p).length <= max) lineas[u] += ' ' + p;
    else lineas.push(p);
  }
  return lineas;
}

// Tarjeta SVG del dicho para pegar en un README: <img src=".../api/dichos/hoy.svg">
export function tarjeta(d, chip) {
  const titulo = envolver(d.dicho, 38), texto = envolver(d.significado, 64);
  const yTexto = 110 + titulo.length * 36, alto = yTexto + texto.length * 24 + 52;
  const lineas = (ls, x, y, paso) => ls.map((l, i) => `<tspan x="${x}" y="${y + i * paso}">${esc(l)}</tspan>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="${alto}" viewBox="0 0 600 ${alto}" role="img" aria-label="${esc(d.dicho)}: ${esc(d.significado)}">
<style>
.fondo{fill:#fff8e7;stroke:#1a1714}.titulo{fill:#1a1714}.texto,.pie{fill:#6e655a}
@media (prefers-color-scheme:dark){.fondo{fill:#1e1b17;stroke:#f6efe0}.titulo{fill:#f6efe0}.texto,.pie{fill:#a89f8e}}
text{font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
</style>
<clipPath id="r"><rect x="1.5" y="1.5" width="597" height="${alto - 3}" rx="22"/></clipPath>
<rect class="fondo" x="1.5" y="1.5" width="597" height="${alto - 3}" rx="22" stroke-width="3"/>
<g clip-path="url(#r)"><rect width="300" height="10" fill="#ffcd00"/><rect x="300" width="150" height="10" fill="#0b3d91"/><rect x="450" width="150" height="10" fill="#d7263d"/></g>
<rect x="32" y="34" width="${Math.round(chip.length * 10.5) + 30}" height="26" rx="13" fill="#d7263d"/>
<text x="46" y="52" fill="#fff" font-size="12" font-weight="800" letter-spacing="1.4">${esc(chip.toUpperCase())}</text>
<text class="titulo" font-size="30" font-weight="800">${lineas(titulo, 32, 104, 36)}</text>
<text class="texto" font-size="17">${lineas(texto, 32, yTexto, 24)}</text>
<text class="pie" x="32" y="${alto - 24}" font-size="13">🦜 parce-api.vercel.app</text>
</svg>`;
}

export default function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Expose-Headers', 'X-Total-Count');
  const url = new URL(req.url, 'http://localhost');
  // vercel.json reescribe /api/<ruta> a /api?ruta=<ruta>
  const ruta = url.searchParams.get('ruta') ?? url.pathname.replace(/^\/api\/?/, '');
  const [nombre, accion] = ruta.split('/').filter(Boolean);

  if (!nombre) {
    res.setHeader('Cache-Control', CACHE);
    return res.status(200).json({ recursos: Object.keys(recursos).map((r) => `/api/${r}`) });
  }
  const lista = recursos[nombre];
  if (!lista) return res.status(404).json({ error: `No existe /api/${nombre}, parce` });

  if (!accion) {
    let resultado = lista;
    for (const [campo, valor] of url.searchParams) {
      if (ESPECIALES.has(campo)) continue;
      const v = normalizar(valor);
      const texto = (x) => normalizar(campo === 'q' ? JSON.stringify(x) : String(x[campo] ?? ''));
      // ?q= busca en todo el item; cualquier otro parámetro filtra por ese campo (ej. ?region=tolima).
      // Si hay coincidencias exactas mandan: ?departamento=santander no trae Norte de Santander.
      // "Valle del Cauca, Nariño y Tolima" cuenta como exacta para cada una de sus partes.
      const partes = (t) => t.replace(/\(.*?\)/g, '').split(/,| y /).map((p) => p.trim());
      const exactos = campo === 'q' ? [] : resultado.filter((x) => texto(x) === v || partes(texto(x)).includes(v));
      resultado = exactos.length ? exactos : resultado.filter((x) => texto(x).includes(v));
    }

    // ?cerca=lat,lon ordena del más cercano al más lejano y agrega distancia_km
    const cerca = url.searchParams.get('cerca');
    if (cerca !== null) {
      const [lat, lon] = cerca.split(',').map((n) => (n.trim() ? Number(n) : NaN));
      if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return res.status(400).json({ error: 'Use ?cerca=lat,lon, ej. ?cerca=4.61,-74.08' });
      resultado = resultado
        .filter((x) => typeof x.lat === 'number')
        .map((x) => ({ ...x, distancia_km: Math.round(km(lat, lon, x.lat, x.lon) * 10) / 10 }))
        .sort((a, b) => a.distancia_km - b.distancia_km);
    }

    const offset = entero(url.searchParams.get('offset')), limit = entero(url.searchParams.get('limit'));
    if (Number.isNaN(offset) || Number.isNaN(limit)) return res.status(400).json({ error: 'limit y offset son números enteros, ej. ?limit=10&offset=20' });
    res.setHeader('X-Total-Count', String(resultado.length));
    const desde = offset ?? 0;
    resultado = resultado.slice(desde, limit === undefined ? undefined : desde + limit);
    res.setHeader('Cache-Control', CACHE);
    return res.status(200).json(resultado);
  }

  const svg = nombre === 'dichos' && accion.endsWith('.svg');
  const id = svg ? accion.slice(0, -4) : accion;
  const item = id === 'hoy' ? delDia(lista) : id === 'random' ? lista[Math.floor(Math.random() * lista.length)] : lista.find((x) => x.id === id);
  if (!item) return res.status(404).json({ error: `No encontré "${accion}"` });

  res.setHeader('Cache-Control', id === 'random' ? 'no-store' : id === 'hoy' ? `public, max-age=0, s-maxage=${hastaMedianoche()}` : CACHE);
  if (svg) {
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    return res.status(200).send(tarjeta(item, id === 'hoy' ? 'Dicho del día' : id === 'random' ? 'Dicho al azar' : 'Dicho colombiano'));
  }
  return res.status(200).json(item);
}
