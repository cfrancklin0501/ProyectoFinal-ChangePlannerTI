// Pruebas unitarias · Estatus RFC y pestaña MCI (js/logica.js, semana 9, migración 14).
// Se ejecutan con: npm run test:unit
"use strict";
const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const L = require("../../js/logica.js");

const CATALOGO = [{ id: 1, nombre: "Cancelado" }, { id: 2, nombre: "En Curso" }, { id: 7, nombre: "Ejecutado" }];

describe("necesitaEstatus", () => {
  test("cambio nuevo: solo si no es «En Curso» (el valor inicial)", () => {
    assert.equal(L.necesitaEstatus("2", CATALOGO, null), false);
    assert.equal(L.necesitaEstatus("7", CATALOGO, null), true);
    assert.equal(L.necesitaEstatus("", CATALOGO, null), false);
  });
  test("cambio existente: solo si es distinto al que tenía", () => {
    assert.equal(L.necesitaEstatus("7", CATALOGO, 7), false);
    assert.equal(L.necesitaEstatus("1", CATALOGO, 7), true);
  });
});

describe("rutaMci, semanaDe y tituloMci", () => {
  test("consulta la vista por rango de fechas", () => {
    assert.equal(L.rutaMci("2026-11-19", "2026-11-25"),
      "v_mci?select=area,estatus,estatus_orden,estatus_color,cambios&fecha_ingreso=gte.2026-11-19&fecha_ingreso=lte.2026-11-25");
    assert.equal(L.rutaMci("19/11/2026", "2026-11-25"), null);
  });
  test("la semana va de lunes a domingo", () => {
    assert.deepEqual(L.semanaDe("2026-12-12"), { desde: "2026-12-07", hasta: "2026-12-13" });
    assert.deepEqual(L.semanaDe("2026-12-07"), { desde: "2026-12-07", hasta: "2026-12-13" });
  });
  test("el título se arma como el reporte", () => {
    assert.equal(L.tituloMci("2026-11-19", "2026-11-25"), "Estatus RFC del 19 al 25 de noviembre");
    assert.equal(L.tituloMci("2026-11-28", "2026-12-04"), "Estatus RFC del 28 de noviembre al 4 de diciembre");
    assert.equal(L.tituloMci("2026-12-28", "2027-01-03"), "Estatus RFC del 28 de diciembre de 2026 al 3 de enero de 2027");
    assert.equal(L.tituloMci("2026-12-01", "2026-12-01"), "Estatus RFC del 1 de diciembre");
  });
});

describe("pivoteMci", () => {
  const filas = [
    { area: "Telecomunicaciones", estatus: "Ejecutado", estatus_orden: 7, estatus_color: "#0B2E59", cambios: 3 },
    { area: "Telecomunicaciones", estatus: "Ejecutado", estatus_orden: 7, estatus_color: "#0B2E59", cambios: 2 },
    { area: "Telecomunicaciones", estatus: "Cancelado", estatus_orden: 1, estatus_color: "#FFE699", cambios: 2 },
    { area: "Ciberseguridad", estatus: "Ejecutado", estatus_orden: 7, estatus_color: "#0B2E59", cambios: 1 },
    { area: "Ciberseguridad", estatus: "Fallido", estatus_orden: 8, estatus_color: "#E00000", cambios: 0 }
  ];
  const p = L.pivoteMci(filas);
  test("suma por área y estatus (varios días juntos)", () => {
    assert.equal(p.areas.find((a) => a.nombre === "Telecomunicaciones").celdas.Ejecutado, 5);
    assert.equal(p.total, 8);
    assert.equal(p.maximo, 5);
  });
  test("columnas en el orden del catálogo y sin estatus vacíos", () => {
    assert.deepEqual(p.columnas.map((c) => [c.nombre, c.total]), [["Cancelado", 2], ["Ejecutado", 6]]);
  });
  test("áreas de menos a más cambios", () => {
    assert.deepEqual(p.areas.map((a) => [a.nombre, a.total]), [["Ciberseguridad", 1], ["Telecomunicaciones", 7]]);
  });
  test("sin datos queda vacío", () => {
    assert.deepEqual(L.pivoteMci([]), { columnas: [], areas: [], total: 0, maximo: 0 });
  });
});

describe("escalaMci y archivoMci", () => {
  test("pasos de 0.5 para números chicos, más grandes después", () => {
    assert.deepEqual(L.escalaMci(5), { tope: 5, paso: 0.5, marcas: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5] });
    assert.equal(L.escalaMci(0).tope, 1);
    assert.equal(L.escalaMci(37).paso, 5);
    assert.equal(L.escalaMci(37).tope, 40);
  });
  test("nombre del archivo exportado", () => {
    assert.equal(L.archivoMci("grafica", "2026-11-19", "2026-11-25"), "MCI-grafica-2026-11-19-al-2026-11-25.png");
  });
});
