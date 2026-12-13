// Pruebas unitarias · cierre de sesión por inactividad (js/logica.js, semana 9).
// Se ejecutan con: npm run test:unit
"use strict";
const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const L = require("../../js/logica.js");

const MIN = 60 * 1000;
const T0 = Date.UTC(2026, 11, 12, 8, 0, 0);

describe("estadoInactividad", () => {
  test("los límites son 1 hora para cerrar y aviso 10 minutos antes", () => {
    assert.equal(L.INACTIVIDAD.cerrarMs, 60 * MIN);
    assert.equal(L.INACTIVIDAD.cerrarMs - L.INACTIVIDAD.avisoMs, 10 * MIN);
  });
  test("activo antes de los 50 minutos", () => {
    assert.deepEqual(L.estadoInactividad(T0, T0 + 49 * MIN), { fase: "activo", restante: 11 * MIN });
  });
  test("aviso desde los 50 minutos", () => {
    assert.deepEqual(L.estadoInactividad(T0, T0 + 50 * MIN), { fase: "aviso", restante: 10 * MIN });
    assert.equal(L.estadoInactividad(T0, T0 + 59 * MIN + 59000).fase, "aviso");
  });
  test("cerrar a la hora o después (por ejemplo, al volver de la suspensión)", () => {
    assert.deepEqual(L.estadoInactividad(T0, T0 + 60 * MIN), { fase: "cerrar", restante: 0 });
    assert.equal(L.estadoInactividad(T0, T0 + 5 * 60 * MIN).fase, "cerrar");
  });
  test("sin registro de actividad se considera activo", () => {
    assert.equal(L.estadoInactividad(null, T0).fase, "activo");
    assert.equal(L.estadoInactividad("abc", T0).fase, "activo");
  });
  test("acepta límites propios", () => {
    assert.equal(L.estadoInactividad(T0, T0 + 3000, { cerrarMs: 5000, avisoMs: 2000 }).fase, "aviso");
  });
});

describe("cuentaRegresiva", () => {
  test("minutos y segundos", () => {
    assert.equal(L.cuentaRegresiva(10 * MIN), "10:00");
    assert.equal(L.cuentaRegresiva(599000), "9:59");
    assert.equal(L.cuentaRegresiva(65000), "1:05");
  });
  test("redondea hacia arriba y nunca es negativa", () => {
    assert.equal(L.cuentaRegresiva(500), "0:01");
    assert.equal(L.cuentaRegresiva(-3000), "0:00");
  });
});

describe("iniciales (menú de cuenta)", () => {
  test("primera letra del primer y del último nombre", () => {
    assert.equal(L.iniciales("Francklin Deras"), "FD");
    assert.equal(L.iniciales("  andrés   admin  (demo) "), "AA");
    assert.equal(L.iniciales("Ángel"), "Á");
  });
  test("sin nombre", () => {
    assert.equal(L.iniciales(""), "?");
    assert.equal(L.iniciales(null), "?");
    assert.equal(L.iniciales("(demo)"), "?");
  });
});
