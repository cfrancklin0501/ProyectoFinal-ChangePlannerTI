// Pruebas unitarias · usuarios locales con acceso por pantallas (js/logica.js, semana 9, migración 13).
// Se ejecutan con: npm run test:unit
"use strict";
const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const L = require("../../js/logica.js");

describe("correoDeIngreso", () => {
  test("un correo se usa tal cual (sin espacios)", () => {
    assert.equal(L.correoDeIngreso("  ana@empresa.com "), "ana@empresa.com");
  });
  test("un usuario se convierte al correo interno en minúsculas", () => {
    assert.equal(L.correoDeIngreso(" JPerez "), "jperez@local.invalid");
  });
  test("vacío queda vacío", () => {
    assert.equal(L.correoDeIngreso(""), "");
    assert.equal(L.correoDeIngreso(null), "");
  });
  test("reconoce el correo interno de una cuenta local", () => {
    assert.equal(L.esCorreoLocal("jperez@LOCAL.invalid"), true);
    assert.equal(L.esCorreoLocal("ana@empresa.com"), false);
  });
});

describe("validarUsuarioLocal y validarContrasenaLocal", () => {
  test("acepta letras, números, punto, guion y guion bajo (3 a 30)", () => {
    for (const u of ["jperez", "J.Perez", "soporte_ti-2", "abc"]) assert.equal(L.validarUsuarioLocal(u), "", u);
  });
  test("rechaza cortos, largos, tildes, espacios y arroba", () => {
    for (const u of ["jo", "a".repeat(31), "josé", "juan perez", "ana@x"]) assert.notEqual(L.validarUsuarioLocal(u), "", u);
  });
  test("la contraseña pide 8 caracteres con letras y números", () => {
    assert.equal(L.validarContrasenaLocal("Clave2026"), "");
    for (const c of ["Cla1", "abcdefgh", "12345678", ""]) assert.notEqual(L.validarContrasenaLocal(c), "", c);
  });
});

describe("puedeUsar", () => {
  const local = { tipo: "local", rol: "Local", pantallas: ["registrar", "semanal"] };
  const admin = { tipo: "correo", rol: "Administrador" };
  test("cuenta local: solo las pantallas marcadas", () => {
    assert.equal(L.puedeUsar(local, "registrar", ["Administrador"]), true);
    assert.equal(L.puedeUsar(local, "usuarios", ["Administrador"]), false);
    assert.equal(L.puedeUsar(local, "inicio", null), false);
  });
  test("cuenta con correo: lo decide el rol, igual que antes", () => {
    assert.equal(L.puedeUsar(admin, "usuarios", ["Administrador"]), true);
    assert.equal(L.puedeUsar({ rol: "Visualizador" }, "usuarios", ["Administrador"]), false);
    assert.equal(L.puedeUsar({ rol: "Visualizador" }, "inicio", null), true);
  });
  test("sin perfil no puede nada", () => {
    assert.equal(L.puedeUsar(null, "inicio", null), false);
  });
});

describe("primeraPagina y resumenPantallas", () => {
  const MENU = [
    { href: "index.html", pantalla: "inicio", roles: null },
    { href: "RegistrarCambio.html", pantalla: "registrar", roles: ["Administrador"] },
    { href: "Usuarios.html", pantalla: "usuarios", roles: ["Administrador"] }
  ];
  test("lleva a la primera pantalla habilitada del menú", () => {
    assert.equal(L.primeraPagina({ tipo: "local", pantallas: ["usuarios", "registrar"] }, MENU), "RegistrarCambio.html");
    assert.equal(L.primeraPagina({ tipo: "local", pantallas: ["aprobar"] }, MENU), null);
  });
  test("resume las pantallas en el orden del menú", () => {
    assert.equal(L.resumenPantallas(["usuarios", "inicio"]), "2 pantallas: Inicio, Usuarios");
    assert.equal(L.resumenPantallas(["semanal"]), "1 pantalla: MCI");
    // «aprobar» ya no se muestra: la aprobación semanal salió de la pantalla (MCI)
    assert.equal(L.resumenPantallas(["aprobar"]), "Sin pantallas");
    assert.equal(L.resumenPantallas([]), "Sin pantallas");
  });
  test("las claves son de la migración 13 (sin «aprobar», que ya no tiene pantalla)", () => {
    assert.deepEqual(L.PANTALLAS.map((p) => p.clave),
      ["inicio", "registrar", "registrados", "semanal", "catalogos", "usuarios", "auditoria"]);
  });
});
