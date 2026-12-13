// Pruebas unitarias · Panel de administración, feriados y notificaciones (js/logica.js, semana 9).
// Se ejecutan con: npm run test:unit
"use strict";
const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const L = require("../../js/logica.js");

const FILAS = [
  { id: 1, fecha_ingreso: "2026-12-01", area: "Redes", etapa: "Registrado", resultado: "Pendiente" },
  { id: 2, fecha_ingreso: "2026-12-01", area: "Redes", etapa: "Aprobado en sesión", resultado: "Pendiente", fecha_sesion: "2026-12-02" },
  { id: 3, fecha_ingreso: "2026-12-02", area: "Seguridad", etapa: "Ejecutado", resultado: "Exitoso", fecha_ejecucion: "2026-12-05" },
  { id: 4, fecha_ingreso: "2026-12-03", area: "Seguridad", etapa: "Ejecutado", resultado: "Fallido", fecha_ejecucion: "2026-12-04" },
  { id: 5, fecha_ingreso: "2026-12-03", area: "Redes", etapa: "Ejecutado", resultado: "Exitoso", fecha_ejecucion: "2026-12-03" }
];

describe("rutaPanel", () => {
  test("filtra por fecha de ingreso y limita las filas", () => {
    const r = L.rutaPanel("2026-12-01", "2026-12-31");
    assert.match(r, /^v_cambios_detalle\?select=/);
    assert.match(r, /fecha_ingreso=gte\.2026-12-01/);
    assert.match(r, /fecha_ingreso=lte\.2026-12-31/);
    assert.match(r, /limit=5000$/);
  });
  test("sin fechas no agrega filtros", () => {
    assert.doesNotMatch(L.rutaPanel("", ""), /fecha_ingreso=/);
  });
});

describe("embudoCambios", () => {
  test("cuenta cuántos llegaron a cada paso", () => {
    const e = L.embudoCambios(FILAS);
    assert.deepEqual(e.map((p) => p.cantidad), [5, 4, 3, 2]);
    assert.equal(e[0].delTotal, 100);
    assert.equal(e[0].delAnterior, null);
    assert.equal(e[1].delAnterior, 80);
    assert.equal(e[3].delAnterior, 66.7);
  });
  test("sin datos no divide entre cero", () => {
    const e = L.embudoCambios([]);
    assert.deepEqual(e.map((p) => p.cantidad), [0, 0, 0, 0]);
    assert.equal(e[2].delTotal, null);
  });
});

describe("metricasPanel", () => {
  test("tasa de éxito sobre los ejecutados con resultado final", () => {
    const m = L.metricasPanel(FILAS);
    assert.equal(m.total, 5);
    assert.equal(m.ejecutados, 3);
    assert.equal(m.exitosos, 2);
    assert.equal(m.fallidos, 1);
    assert.equal(m.tasaExito, 66.7);
    assert.equal(m.enProceso, 2);
    assert.equal(m.diasPromedio, 1.3); // (3 + 1 + 0) / 3
  });
  test("diasEntre cuenta días de calendario", () => {
    assert.equal(L.diasEntre("2026-12-30", "2027-01-02"), 3);
    assert.equal(L.diasEntre(null, "2027-01-02"), null);
  });
  test("por área, de más cambios a menos", () => {
    const a = L.porAreaPanel(FILAS);
    assert.deepEqual(a.map((x) => x.area), ["Redes", "Seguridad"]);
    assert.equal(a[1].tasaExito, 50);
  });
});

describe("reporte CSV", () => {
  test("incluye métrica, embudo, áreas y detalle", () => {
    const csv = L.reportePanelCsv(FILAS, "2026-12-01", "2026-12-31");
    assert.match(csv, /Tasa de éxito \(%\),66\.7/);
    assert.match(csv, /Aprobado en sesión,4,80,80/);
    assert.match(csv, /Seguridad,2,2,1,50/);
    assert.equal(csv.split("\r\n").filter((l) => /^\d+,2026-/.test(l)).length, 5);
  });
  test("neutraliza fórmulas y escapa comillas", () => {
    assert.equal(L.celdaCsv("=HYPERLINK(\"x\")"), "\"'=HYPERLINK(\"\"x\"\")\"");
    assert.equal(L.celdaCsv("a,b"), "\"a,b\"");
    assert.equal(L.celdaCsv("a,b", ";"), "a,b");
    assert.equal(L.celdaCsv(null), "");
  });
  test("nombre de archivo con el período", () => {
    assert.equal(L.archivoReportePanel("2026-12-01", "2026-12-31"), "reporte-panel_2026-12-01_2026-12-31.csv");
  });
});

describe("feriados (integración externa)", () => {
  const API = [
    { date: "2026-12-25", localName: "Navidad", name: "Christmas Day" },
    { date: "2026-09-15", localName: "Independence Day", name: "Independence Day" },
    { date: "fecha-mala", localName: "x" },
    null
  ];
  test("normaliza, traduce y descarta datos mal formados", () => {
    const f = L.normalizarFeriados(API);
    assert.deepEqual(f, [
      { fecha: "2026-12-25", nombre: "Navidad" },
      { fecha: "2026-09-15", nombre: "Día de la Independencia" }
    ]);
    assert.deepEqual(L.normalizarFeriados({ error: "x" }), []);
  });
  test("busca un feriado por fecha y en un rango", () => {
    const f = L.normalizarFeriados(API);
    assert.equal(L.feriadoEn(f, "2026-12-25").nombre, "Navidad");
    assert.equal(L.feriadoEn(f, "2026-12-24"), null);
    assert.deepEqual(L.feriadosEntre(f, "2026-09-01", "2026-12-31").map((x) => x.fecha), ["2026-09-15", "2026-12-25"]);
  });
});

describe("notificacionesPendientes", () => {
  const datos = {
    cambios: [
      { etapa: "Aprobado en sesión", fecha_sesion: "2026-12-01" },
      { etapa: "Aprobado en sesión", fecha_sesion: "2026-12-20" },
      { etapa: "Registrado" }
    ],
    semanas: [
      { estado_semana: "Abierta", fecha_fin: "2026-12-06", total_cambios: 3 },
      { estado_semana: "Abierta", fecha_fin: "2026-12-20", total_cambios: 2 },
      { estado_semana: "Aprobada", fecha_fin: "2026-11-29", total_cambios: 4 }
    ]
  };
  test("Administrador: atrasados, por aprobar en sesión y semanas", () => {
    const n = L.notificacionesPendientes("Administrador", datos, "2026-12-13");
    assert.deepEqual(n.map((x) => x.id), ["atrasados", "registrados", "semanas"]);
    assert.equal(n[0].texto, "1 cambio aprobado sigue sin ejecutarse");
  });
  test("Aprobador: solo las semanas por aprobar", () => {
    const n = L.notificacionesPendientes("Aprobador", datos, "2026-12-13");
    assert.deepEqual(n.map((x) => x.id), ["semanas"]);
  });
  test("Visualizador: solo el próximo feriado", () => {
    assert.deepEqual(L.notificacionesPendientes("Visualizador", datos, "2026-12-13"), []);
    const n = L.notificacionesPendientes("Visualizador", { feriado: { fecha: "2026-12-25", nombre: "Navidad" } }, "2026-12-13");
    assert.equal(n[0].id, "feriado-2026-12-25");
  });
});
