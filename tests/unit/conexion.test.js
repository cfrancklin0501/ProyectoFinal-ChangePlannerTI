// Pruebas unitarias · Aviso sin conexión (js/logica.js, usado por js/auth.js y js/api.js)
// Se ejecutan con: npm run test:unit
"use strict";
const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const L = require("../../js/logica.js");

describe("esErrorDeRed", () => {
  test("reconoce el error de red de cada navegador", () => {
    assert.equal(L.esErrorDeRed(new TypeError("Failed to fetch")), true);                         // Chrome
    assert.equal(L.esErrorDeRed(new TypeError("Load failed")), true);                             // Safari / iPhone
    assert.equal(L.esErrorDeRed(new TypeError("NetworkError when attempting to fetch resource.")), true); // Firefox
  });
  test("reconoce los errores marcados por la app y el navegador sin red", () => {
    const e = new Error(L.MENSAJE_SIN_CONEXION);
    e.sinConexion = true;
    assert.equal(L.esErrorDeRed(e), true);
    assert.equal(L.esErrorDeRed(new Error("cualquier cosa"), false), true);
  });
  test("no confunde permisos ni errores del servidor con falta de red", () => {
    assert.equal(L.esErrorDeRed(new Error("No se pudo cargar tu perfil (403).")), false);
    assert.equal(L.esErrorDeRed(new TypeError("x is not a function")), false);
    assert.equal(L.esErrorDeRed(null), false);
  });
});

describe("textoReintento", () => {
  test("cuenta hacia atrás y avisa cuando reintenta", () => {
    assert.equal(L.textoReintento(8), "Reintento automático en 8 s");
    assert.equal(L.textoReintento(0), "Reintentando…");
  });
});
