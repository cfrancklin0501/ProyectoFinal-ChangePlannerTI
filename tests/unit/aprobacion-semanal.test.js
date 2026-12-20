// Pruebas unitarias · Aprobación semanal en MCI (js/logica.js, semana 10).
// Se ejecutan con: npm run test:unit
"use strict";
const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const L = require("../../js/logica.js");

const RESUMEN = [
  { anio: 2026, semana: 49, fecha_inicio: "2026-11-30", fecha_fin: "2026-12-06", estado_semana: "Aprobada", total_cambios: 6, aprobado_por: "Sofía Flores", fecha_aprobacion: "2026-12-04" },
  { anio: 2026, semana: 51, fecha_inicio: "2026-12-14", fecha_fin: "2026-12-20", estado_semana: "Abierta", total_cambios: 4 },
  { anio: 2026, semana: 50, fecha_inicio: "2026-12-07", fecha_fin: "2026-12-13", estado_semana: "Rechazada", total_cambios: 7, aprobado_por: "Sofía Flores", fecha_aprobacion: "2026-12-15" },
  { anio: 2026, semana: 48, fecha_inicio: "2026-11-23", fecha_fin: "2026-11-29", estado_semana: "Abierta", total_cambios: 0 }
];

describe("contarSinEjecutar", () => {
  test("cuenta los cambios por año y semana", () => {
    assert.deepEqual(L.contarSinEjecutar([
      { semana_anio: 2026, semana_num: 51 }, { semana_anio: 2026, semana_num: 51 }, { semana_anio: 2026, semana_num: 50 }
    ]), { "2026-51": 2, "2026-50": 1 });
  });
  test("sin filas o con filas incompletas devuelve vacío", () => {
    assert.deepEqual(L.contarSinEjecutar(null), {});
    assert.deepEqual(L.contarSinEjecutar([{ semana_anio: null, semana_num: 3 }]), {});
  });
});

describe("semanasAprobacion", () => {
  const filas = L.semanasAprobacion(RESUMEN, { "2026-51": 2 });

  test("solo semanas con cambios, la más reciente primero", () => {
    assert.deepEqual(filas.map((f) => f.etiqueta), ["2026-W51", "2026-W50", "2026-W49"]);
  });
  test("con cambios sin ejecutar no se puede aprobar, pero sí rechazar", () => {
    const f = filas[0];
    assert.equal(f.sinEjecutar, 2);
    assert.equal(f.puedeAprobar, false);
    assert.equal(f.puedeRechazar, true);
    assert.match(f.motivo, /2 cambios aún no están ejecutados/);
  });
  test("una semana rechazada se puede volver a decidir", () => {
    const f = filas[1];
    assert.equal(f.estado, "Rechazada");
    assert.equal(f.puedeAprobar, true);
    assert.equal(f.puedeRechazar, true);
    assert.equal(f.aprobadoPor, "Sofía Flores");
  });
  test("una semana aprobada ya no admite decisión", () => {
    const f = filas[2];
    assert.equal(f.puedeAprobar, false);
    assert.equal(f.puedeRechazar, false);
    assert.match(f.motivo, /ya está aprobada/);
  });
  test("un solo cambio pendiente va en singular", () => {
    const [f] = L.semanasAprobacion([RESUMEN[1]], { "2026-51": 1 });
    assert.match(f.motivo, /^1 cambio aún no está ejecutado/);
  });
  test("respeta el máximo de semanas", () => {
    assert.equal(L.semanasAprobacion(RESUMEN, {}, 1).length, 1);
    assert.equal(L.LIMITE_SEMANAS_APROBACION, 8);
  });
});

describe("validarDecisionSemana", () => {
  const HOY = "2026-12-20";
  test("aprobar solo pide la fecha, que no sea futura", () => {
    assert.equal(L.validarDecisionSemana("Aprobada", "2026-12-20", "", HOY), "");
    assert.match(L.validarDecisionSemana("Aprobada", "", "", HOY), /obligatoria/);
    assert.match(L.validarDecisionSemana("Aprobada", "2026-12-21", "", HOY), /futura/);
  });
  test("rechazar pide un comentario de al menos 5 caracteres", () => {
    assert.match(L.validarDecisionSemana("Rechazada", HOY, "  no ", HOY), /comentario/);
    assert.equal(L.validarDecisionSemana("Rechazada", HOY, "Faltan evidencias", HOY), "");
  });
  test("otra decisión no se acepta", () => {
    assert.match(L.validarDecisionSemana("Pendiente", HOY, "", HOY), /Aprobada o Rechazada/);
  });
});
