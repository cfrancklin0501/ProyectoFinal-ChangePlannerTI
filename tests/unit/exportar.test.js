// Pruebas unitarias · Exportar Cambios registrados a Excel (js/escritor-excel.js y js/logica.js).
// Se ejecutan con: npm run test:unit
"use strict";
const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const zlib = require("node:zlib");
const E = require("../../js/escritor-excel.js");
const L = require("../../js/logica.js");

// Lee un ZIP almacenado (sin compresión) → Map nombre → texto
function leerZip(b) {
  const u16 = (i) => b[i] | (b[i + 1] << 8);
  const u32 = (i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
  const fin = b.length - 22;
  assert.equal(u32(fin), 0x06054b50);
  const archivos = new Map();
  let p = u32(fin + 16);
  for (let n = 0; n < u16(fin + 10); n++) {
    assert.equal(u32(p), 0x02014b50);
    const tam = u32(p + 20), largo = u16(p + 28), local = u32(p + 42), crc = u32(p + 16);
    const nombre = Buffer.from(b.slice(p + 46, p + 46 + largo)).toString("utf8");
    const inicio = local + 30 + u16(local + 26) + u16(local + 28);
    const datos = b.slice(inicio, inicio + tam);
    assert.equal(zlib.crc32 ? zlib.crc32(datos) : E.crc32(datos), crc, "CRC de " + nombre);
    archivos.set(nombre, Buffer.from(datos).toString("utf8"));
    p += 46 + largo + u16(p + 30) + u16(p + 32);
  }
  return archivos;
}

describe("escritor de Excel", () => {
  test("crc32 conocido", () => {
    assert.equal(E.crc32(new TextEncoder().encode("123456789")), 0xCBF43926);
  });
  test("columnas A, Z, AA, AZ", () => {
    assert.deepEqual([0, 25, 26, 51].map(E.columna), ["A", "Z", "AA", "AZ"]);
  });
  test("fechas a número de serie de Excel", () => {
    assert.equal(E.serieFecha("1900-03-01"), 61);
    assert.equal(E.serieFecha("2026-12-15"), 46371);
    assert.equal(E.serieFecha("2026-02-30"), null);
    assert.equal(E.serieFecha("RFC-2026"), null);
  });
  test("arma un .xlsx con las partes, el encabezado y sin fórmulas", () => {
    const bytes = E.crearXlsx([["N.º", "RFC", "Fecha"], [1, "=CMD()", "2026-12-15"], [2, "A & B <c>", ""]], "Cambios registrados");
    const zip = leerZip(bytes);
    for (const parte of ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/worksheets/sheet1.xml", "xl/styles.xml"]) {
      assert.ok(zip.has(parte), parte);
    }
    const hoja = zip.get("xl/worksheets/sheet1.xml");
    assert.match(hoja, /<c r="A1" t="inlineStr" s="2"><is><t>N\.º<\/t>/);
    assert.match(hoja, /<c r="A2"><v>1<\/v><\/c>/);
    assert.match(hoja, /<c r="C2" s="1"><v>46371<\/v><\/c>/);
    assert.match(hoja, /<t xml:space="preserve">=CMD\(\)<\/t>/);
    assert.doesNotMatch(hoja, /<f>/);
    assert.match(hoja, /A &amp; B &lt;c&gt;/);
    assert.match(hoja, /<autoFilter ref="A1:C3"\/>/);
    assert.match(zip.get("xl/workbook.xml"), /<sheet name="Cambios registrados"/);
  });
  test("nombre de hoja válido", () => {
    assert.equal(E.nombreHoja("a/b:c*d?[e]"), "a b c d  e");
    assert.equal(E.nombreHoja("x".repeat(40)).length, 31);
  });
});

describe("filasExportarCambios y archivoExportarCambios", () => {
  const COLS = [{ campo: "rfc", titulo: "RFC" }, { campo: "firmadas", titulo: "Firmadas" }, { campo: "fecha_aprobacion", titulo: "Fecha de Aprobación" }];
  test("encabezado + todas las columnas, Sí/No y fechas recortadas", () => {
    const filas = L.filasExportarCambios([{ id: "7", rfc: "RFC-1", firmadas: true, fecha_aprobacion: "2026-12-10T15:30:00+00:00" },
      { id: 8, rfc: null, firmadas: false }], COLS);
    assert.deepEqual(filas, [["N.º", "RFC", "Firmadas", "Fecha de Aprobación"], [7, "RFC-1", "Sí", "2026-12-10"], [8, "", "No", ""]]);
  });
  test("nombre del archivo con y sin semana", () => {
    assert.equal(L.archivoExportarCambios({}, "2026-12-15"), "cambios-registrados_2026-12-15.xlsx");
    assert.equal(L.archivoExportarCambios({ semana: { anio: 2026, semana: 5 } }, "2026-12-15"), "cambios-registrados_2026-S05_2026-12-15.xlsx");
  });
});

describe("notificaciones con estilo iOS", () => {
  test("cada aviso trae título y cantidad; cuándo según la fecha", () => {
    const n = L.notificacionesPendientes("Administrador", { cambios: [{ etapa: "Registrado" }, { etapa: "Registrado" }], feriado: { fecha: "2026-12-25", nombre: "Navidad" } }, "2026-12-15");
    assert.deepEqual(n.map((a) => [a.titulo, a.cantidad]), [["Por aprobar en sesión", 2], ["Próximo feriado", 1]]);
    assert.equal(L.cuandoAviso(n[0], "2026-12-15"), "hoy");
    assert.equal(L.cuandoAviso(n[1], "2026-12-15"), "en 10 días");
    assert.equal(L.cuandoAviso(n[1], "2026-12-24"), "mañana");
  });
});
