// Pruebas unitarias de la importación de cambios desde Excel/CSV (js/logica.js, semana 9).
// Se ejecutan con: npm run test:unit
"use strict";
const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const L = require("../../js/logica.js");

const CAT = {
  areas: [
    { id: 1, codigo: "TEL", nombre: "Telecomunicaciones", activa: true },
    { id: 2, codigo: "INF", nombre: "Infraestructura", activa: true },
    { id: 3, codigo: "OLD", nombre: "Área cerrada", activa: false }
  ],
  clasificaciones: [
    { id: 1, nombre: "Normal", requiere_justificacion: false },
    { id: 2, nombre: "Estándar", requiere_justificacion: false },
    { id: 3, nombre: "Emergencia", requiere_justificacion: true }
  ],
  resultados: [{ id: 1, nombre: "Pendiente" }, { id: 2, nombre: "Exitoso" }, { id: 3, nombre: "Fallido" }, { id: 4, nombre: "Revertido" }],
  ambitos: [{ id: 1, nombre: "Local" }, { id: 2, nombre: "Regional" }]
};
const HOY = "2026-12-11";
const TITULOS = ["Fecha de ingreso", "Usuario", "Área", "Actividad", "Clasificación", "RFC", "RFC Local / Regional",
  "Fecha de sesión", "Fecha de ejecución", "Resultado", "Confirmación", "Firmadas", "Observaciones"];
const fila = (o) => TITULOS.map((t) => (t in o ? o[t] : ""));
const BASE = { "Fecha de ingreso": "01/12/2026", "Usuario": "mrivera", "Área": "Telecomunicaciones",
  "Actividad": "Actualización de firmware en firewall", "Clasificación": "Estándar" };
const preparar = (o) => L.prepararImportacion([TITULOS, fila(Object.assign({}, BASE, o))], CAT, HOY).filas[0];

describe("interpretarFecha", () => {
  const casos = [
    ["2026-12-01", "2026-12-01"], ["01/12/2026", "2026-12-01"], ["1-12-26", "2026-12-01"],
    ["2026/12/1", "2026-12-01"], [46357, "2026-12-01"], ["46357", "2026-12-01"], ["", null], [null, null]
  ];
  for (const [entrada, esperado] of casos) {
    test(JSON.stringify(entrada) + " → " + esperado, () => assert.deepEqual(L.interpretarFecha(entrada), { valor: esperado }));
  }
  test("rechaza fechas imposibles y textos", () => {
    assert.ok(L.interpretarFecha("31/02/2026").error);
    assert.ok(L.interpretarFecha("mañana").error);
    assert.ok(L.interpretarFecha(12).error);
  });
});

describe("interpretarSiNo", () => {
  test("acepta Sí/No y variantes", () => {
    for (const v of ["Sí", "si", "S", "x", "1", "TRUE", true]) assert.equal(L.interpretarSiNo(v), true, String(v));
    for (const v of ["No", "n", "0", "", null, undefined, false]) assert.equal(L.interpretarSiNo(v), false, String(v));
  });
  test("devuelve null si no se entiende", () => assert.equal(L.interpretarSiNo("tal vez"), null));
});

describe("mapearEncabezados", () => {
  test("encuentra los títulos aunque haya filas antes y cambien tildes y mayúsculas", () => {
    const m = L.mapearEncabezados([["Reporte de diciembre"], [], ["FECHA DE INGRESO", "usuario", "Area", "ID Área", "Descripción", "Clasificacion", "Otra"]]);
    assert.equal(m.filaTitulos, 2);
    assert.deepEqual(m.faltantes, []);
    assert.equal(m.indices.area, 2); // «Área» le gana a «ID Área»
    assert.equal(m.indices.actividad, 4); // alias «Descripción»
    assert.deepEqual(m.ignoradas, ["ID Área", "Otra"]);
  });
  test("si solo viene «ID Área» se usa como área", () => {
    const m = L.mapearEncabezados([["Fecha", "Usuario", "ID Área", "Actividad", "Clasificación"]]);
    assert.equal(m.indices.area, 2);
  });
  test("lista las columnas obligatorias que faltan", () => {
    const m = L.mapearEncabezados([["Fecha de ingreso", "Usuario"]]);
    assert.deepEqual(m.faltantes, ["Área", "Actividad", "Clasificación"]);
  });
});

describe("prepararFilaImportada", () => {
  test("fila mínima válida queda en etapa Registrado", () => {
    const p = preparar({});
    assert.deepEqual(p.errores, []);
    assert.equal(p.etapa, "Registrado");
    assert.equal(p.registro.p_area_id, 1);
    assert.equal(p.registro.p_clasificacion_id, 2);
    assert.equal(p.sesion, null);
    assert.equal(p.ejecucion, null);
  });
  test("el área se encuentra por nombre o por código, sin importar tildes", () => {
    assert.equal(preparar({ "Área": "inf" }).registro.p_area_id, 2);
    assert.equal(preparar({ "Área": "TELECOMUNICACIONES" }).registro.p_area_id, 1);
  });
  test("área inexistente o inactiva", () => {
    assert.match(preparar({ "Área": "Marte" }).errores.join(), /no existe o está inactiva/);
    assert.match(preparar({ "Área": "Área cerrada" }).errores.join(), /no existe o está inactiva/);
  });
  test("con fechas de sesión y ejecución termina Ejecutado", () => {
    const p = preparar({ "Fecha de sesión": "02/12/2026", "Fecha de ejecución": "03/12/2026", "Resultado": "Exitoso", "Confirmación": "Sí" });
    assert.deepEqual(p.errores, []);
    assert.equal(p.etapa, "Ejecutado");
    assert.equal(p.sesion, "2026-12-02");
    assert.deepEqual(p.ejecucion, { fecha: "2026-12-03", resultadoId: 2, confirmacion: true });
  });
  test("reglas de la base: justificación, ámbito del RFC, fechas y resultado", () => {
    assert.match(preparar({ "Clasificación": "Emergencia" }).errores.join(), /requiere justificación/);
    assert.match(preparar({ "RFC": "RFC-1" }).errores.join(), /Local o Regional/);
    assert.deepEqual(preparar({ "RFC": "RFC-1", "RFC Local / Regional": "regional" }).errores, []);
    assert.match(preparar({ "Fecha de ingreso": "12/12/2026" }).errores.join(), /no puede ser futura/);
    assert.match(preparar({ "Fecha de sesión": "30/11/2026" }).errores.join(), /anterior a la fecha de ingreso/);
    assert.match(preparar({ "Fecha de ejecución": "03/12/2026", "Resultado": "Exitoso" }).errores.join(), /falta la fecha de sesión/);
    assert.match(preparar({ "Fecha de sesión": "02/12/2026", "Fecha de ejecución": "03/12/2026" }).errores.join(), /debe tener resultado/);
    assert.match(preparar({ "Resultado": "Exitoso" }).errores.join(), /necesita la fecha de ejecución/);
    assert.match(preparar({ "Fecha de sesión": "02/12/2026", "Fecha de ejecución": "03/12/2026", "Resultado": "Fallido" }).errores.join(), /explica qué pasó/);
    assert.match(preparar({ "Actividad": "corto" }).errores.join(), /al menos 10 caracteres/);
    assert.match(preparar({ "Firmadas": "quizá" }).errores.join(), /Firmadas: usa Sí o No/);
  });
});

describe("prepararImportacion", () => {
  test("salta filas vacías, numera como Excel y marca repetidas", () => {
    const r = L.prepararImportacion([TITULOS, fila(BASE), [], fila(BASE), fila(Object.assign({}, BASE, { "Usuario": "" }))], CAT, HOY);
    assert.equal(r.filas.length, 3);
    assert.deepEqual(r.filas.map((p) => p.numero), [2, 4, 5]);
    assert.match(r.filas[1].errores.join(), /Repetida: es igual a la fila 2/);
    assert.match(r.filas[2].errores.join(), /Falta el usuario/);
  });
  test("sin columnas obligatorias no prepara filas", () => {
    const r = L.prepararImportacion([["Hola", "Mundo"], ["a", "b"]], CAT, HOY);
    assert.equal(r.filas.length, 0);
    assert.ok(r.mapa.faltantes.length);
  });
});

describe("leerCsv e indiceColumna", () => {
  test("separador «;», comillas y saltos de línea dentro de una celda", () => {
    const filas = L.leerCsv('\ufeffA;B;C\r\n1;"dos; con ""comillas""";"línea\nnueva"\r\n');
    assert.deepEqual(filas, [["A", "B", "C"], ["1", 'dos; con "comillas"', "línea\nnueva"]]);
  });
  test("separador «,»", () => assert.deepEqual(L.leerCsv("a,b\n1,2"), [["a", "b"], ["1", "2"]]));
  test("letras de columna", () => {
    assert.equal(L.indiceColumna("A1"), 0);
    assert.equal(L.indiceColumna("Z9"), 25);
    assert.equal(L.indiceColumna("AB12"), 27);
    assert.equal(L.indiceColumna(""), -1);
  });
});
