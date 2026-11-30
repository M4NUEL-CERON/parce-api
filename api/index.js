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
const ESPECIALES = new Set(['ruta', 'limit', 'offset']);
// Los datos solo cambian con cada deploy, y Vercel estrena caché en cada deploy
const CACHE = 'public, max-age=300, s-maxage=86400';

// Mismo item para todos durante el día, con el día contado en hora de Colombia (UTC-5).
export function delDia(lista, fecha = new Date()) {
  const dia = Math.floor((fecha.getTime() - 5 * 3600e3) / 86400e3);
  return lista[dia % lista.length];
}
const hastaMedianoche = () => 86400 - Math.floor(((Date.now() - 5 * 3600e3) % 86400e3) / 1000);

// "12" → 12, ausente → undefined, cualquier otra cosa → NaN
const entero = (v) => (v === null ? undefined : /^\d+$/.test(v) ? Number(v) : NaN);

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
      const exactos = campo === 'q' ? [] : resultado.filter((x) => texto(x) === v);
      resultado = exactos.length ? exactos : resultado.filter((x) => texto(x).includes(v));
    }

    const offset = entero(url.searchParams.get('offset')), limit = entero(url.searchParams.get('limit'));
    if (Number.isNaN(offset) || Number.isNaN(limit)) return res.status(400).json({ error: 'limit y offset son números enteros, ej. ?limit=10&offset=20' });
    res.setHeader('X-Total-Count', String(resultado.length));
    const desde = offset ?? 0;
    resultado = resultado.slice(desde, limit === undefined ? undefined : desde + limit);
    res.setHeader('Cache-Control', CACHE);
    return res.status(200).json(resultado);
  }

  const id = accion;
  const item = id === 'hoy' ? delDia(lista) : id === 'random' ? lista[Math.floor(Math.random() * lista.length)] : lista.find((x) => x.id === id);
  if (!item) return res.status(404).json({ error: `No encontré "${accion}"` });

  res.setHeader('Cache-Control', id === 'random' ? 'no-store' : id === 'hoy' ? `public, max-age=0, s-maxage=${hastaMedianoche()}` : CACHE);
  return res.status(200).json(item);
}
