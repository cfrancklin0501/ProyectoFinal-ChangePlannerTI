// Genera docs/db-export.json a partir de las migraciones versionadas (supabase/migrations).
// Uso: npm run db:export
// Lee cada "create table public.X (...)" y los "alter table public.X add column / add constraint",
// y resume también vistas, funciones de la API, roles y políticas RLS. Sin dependencias.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const CARPETA = "supabase/migrations";
const SALIDA = "docs/db-export.json";

// Divide por comas que no estén dentro de paréntesis ni de comillas
function dividir(texto) {
  const partes = [];
  let nivel = 0, comilla = false, actual = "";
  for (const c of texto) {
    if (c === "'") comilla = !comilla;
    if (!comilla && c === "(") nivel++;
    if (!comilla && c === ")") nivel--;
    if (!comilla && nivel === 0 && c === ",") { partes.push(actual.trim()); actual = ""; continue; }
    actual += c;
  }
  if (actual.trim()) partes.push(actual.trim());
  return partes;
}

// Quita comentarios "--" y guarda el comentario de cada columna como descripción
function sinComentarios(cuerpo) {
  const descripciones = {};
  const limpio = cuerpo.split(/\r?\n/).map((linea) => {
    const i = linea.indexOf("--");
    if (i < 0) return linea;
    const codigo = linea.slice(0, i);
    const nombre = (codigo.trim().match(/^([a-z_][a-z0-9_]*)\s/) || [])[1];
    if (nombre && nombre !== "constraint") descripciones[nombre] = linea.slice(i + 2).trim();
    return codigo;
  }).join("\n");
  return { limpio, descripciones };
}

const TIPOS = /^(bigint|integer|int|smallint|text|boolean|date|timestamptz|timestamp|uuid|jsonb|json|bytea|numeric(\([^)]*\))?|time)\b/i;

function columna(def, descripciones) {
  const m = def.match(/^([a-z_][a-z0-9_]*)\s+(.*)$/is);
  const nombre = m[1];
  let resto = m[2].replace(/\s+/g, " ").trim();
  const tipo = (resto.match(TIPOS) || [resto.split(" ")[0]])[0].toLowerCase();
  const col = {
    nombre,
    tipo,
    nulo: !/\bnot null\b/i.test(resto) && !/\bprimary key\b/i.test(resto),
    pk: /\bprimary key\b/i.test(resto),
    unico: /\bunique\b/i.test(resto)
  };
  if (/generated always as identity/i.test(resto)) col.identidad = true;
  const def_ = resto.match(/\bdefault\s+('[^']*'|[^\s]+(\([^)]*\))?)/i);
  if (def_) col.por_defecto = def_[1];
  const ref = resto.match(/references\s+public\.([a-z_]+)\s*\(([a-z_]+)\)(?:\s+on delete\s+(cascade|restrict|set null|no action))?/i);
  if (ref) col.referencia = { tabla: ref[1], columna: ref[2], al_borrar: (ref[3] || "no action").toLowerCase() };
  else if (/references\s+auth\.users/i.test(resto)) col.referencia = { tabla: "auth.users", columna: "id", al_borrar: "cascade" };
  if (descripciones[nombre]) col.descripcion = descripciones[nombre];
  return col;
}

function restriccion(def) {
  const plano = def.replace(/\s+/g, " ").trim();
  const m = plano.match(/^constraint\s+([a-z0-9_]+)\s+(check|unique|primary key|foreign key)\s*(.*)$/i);
  if (m) return { nombre: m[1], tipo: m[2].toLowerCase(), definicion: m[3] };
  const pk = plano.match(/^primary key\s*\((.*)\)$/i);
  if (pk) return { nombre: null, tipo: "primary key", definicion: "(" + pk[1] + ")" };
  return { nombre: null, tipo: "otra", definicion: plano };
}

const tablas = new Map();
const vistas = new Map();
const funciones = new Map();
const politicas = [];
const rls = new Set();

for (const archivo of readdirSync(CARPETA).filter((f) => f.endsWith(".sql")).sort()) {
  const sql = readFileSync(join(CARPETA, archivo), "utf8");

  for (const m of sql.matchAll(/create table public\.([a-z_]+)\s*\(([\s\S]*?)\n\);/gi)) {
    const { limpio, descripciones } = sinComentarios(m[2]);
    const t = { nombre: m[1], migracion: archivo, columnas: [], restricciones: [] };
    for (const parte of dividir(limpio)) {
      if (/^(constraint|primary key|unique|foreign key|check)\b/i.test(parte)) t.restricciones.push(restriccion(parte));
      else t.columnas.push(columna(parte, descripciones));
    }
    tablas.set(t.nombre, t);
  }

  for (const m of sql.matchAll(/alter table public\.([a-z_]+)\s+((?:add (?:column|constraint)[\s\S]*?))(?=;)/gi)) {
    const t = tablas.get(m[1]);
    if (!t) continue;
    const { limpio } = sinComentarios(m[2]);
    for (const parte of dividir(limpio)) {
      const col = parte.match(/^add column\s+(.*)$/is);
      if (col) t.columnas.push(Object.assign(columna(col[1].trim(), {}), { agregada_en: archivo }));
      const con = parte.match(/^add (constraint[\s\S]*)$/i);
      if (con) t.restricciones.push(Object.assign(restriccion(con[1]), { agregada_en: archivo }));
    }
  }

  for (const m of sql.matchAll(/alter table public\.([a-z_]+)\s+enable row level security/gi)) rls.add(m[1]);
  for (const m of sql.matchAll(/create or replace view public\.([a-z_]+)/gi)) vistas.set(m[1], archivo);
  for (const m of sql.matchAll(/create or replace function public\.([a-z_]+)\s*\(([^)]*)\)/gi)) {
    if (m[1].startsWith("trg_")) continue;
    funciones.set(m[1], { nombre: m[1], parametros: m[2].replace(/\s+/g, " ").trim(), migracion: archivo });
  }
  for (const m of sql.matchAll(/create policy "([^"]+)"\s+on public\.([a-z_]+)/gi)) {
    politicas.push({ nombre: m[1], tabla: m[2], migracion: archivo });
  }
}

// Funciones que la API expone (grant execute ... to authenticated) en la última migración que las menciona
const expuestas = new Set();
for (const archivo of readdirSync(CARPETA).filter((f) => f.endsWith(".sql"))) {
  const sql = readFileSync(join(CARPETA, archivo), "utf8");
  for (const g of sql.matchAll(/grant\s+execute\s+on\s+function([\s\S]*?)\s+to\s+[a-z, ]*authenticated/gi)) {
    for (const f of g[1].matchAll(/public\.([a-z_]+)\s*\(/gi)) expuestas.add(f[1]);
  }
}

const lista = [...tablas.values()].map((t) => {
  const relaciones = t.columnas.filter((c) => c.referencia)
    .map((c) => ({ columna: c.nombre, tabla: c.referencia.tabla, al_borrar: c.referencia.al_borrar }));
  return { ...t, rls: rls.has(t.nombre), relaciones };
});

const exportacion = {
  proyecto: "ChangePlanner TI",
  descripcion: "Esquema de la base de datos (PostgreSQL en Supabase) generado desde las migraciones versionadas.",
  ultima_migracion: readdirSync(CARPETA).filter((f) => f.endsWith(".sql")).sort().at(-1),
  fuente: CARPETA,
  comando: "npm run db:export",
  motor: "PostgreSQL 17 (Supabase)",
  resumen: {
    tablas: lista.length,
    tablas_con_rls: lista.filter((t) => t.rls).length,
    relaciones: lista.reduce((n, t) => n + t.relaciones.length, 0),
    vistas: vistas.size,
    funciones_api: [...funciones.keys()].filter((f) => expuestas.has(f)).length,
    roles_de_la_app: 3
  },
  roles: [
    { nombre: "Visualizador", descripcion: "Rol por defecto al registrarse: tablero y resumen semanal." },
    { nombre: "Aprobador", descripcion: "Además ve el detalle de los cambios, descarga evidencias, comenta y aprueba o rechaza la semana." },
    { nombre: "Administrador", descripcion: "Registra, edita, avanza y elimina cambios; sube evidencias; gestiona usuarios, catálogos y lee la bitácora de auditoría." }
  ],
  verificacion_de_permisos: "public.exigir_rol(text[]) en cada función de escritura y public.mi_rol() en cada vista (supabase/migrations/20261121000006_autenticacion_roles.sql)",
  tablas: lista,
  vistas: [...vistas.entries()].map(([nombre, migracion]) => ({ nombre, migracion })),
  funciones: [...funciones.values()].map((f) => ({ ...f, expuesta_en_api: expuestas.has(f.nombre) })),
  politicas_rls: politicas
};

writeFileSync(SALIDA, JSON.stringify(exportacion, null, 2) + "\n");
console.log(SALIDA + ": " + lista.length + " tablas, " + exportacion.resumen.relaciones + " relaciones, " +
  vistas.size + " vistas, " + funciones.size + " funciones");
