// Pruebas unitarias · consultar y modificar un cambio desde Registrar cambio (js/logica.js, semana 9).
// Se ejecutan con: npm run test:unit
"use strict";
const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const L = require("../../js/logica.js");

const decodificar = (ruta) => decodeURIComponent(ruta);

describe("rutaConsultaRegistro", () => {
  test("sin texto no hay consulta", () => {
    assert.equal(L.rutaConsultaRegistro(""), null);
    assert.equal(L.rutaConsultaRegistro("   "), null);
    assert.equal(L.rutaConsultaRegistro("#"), null);
  });

  test("un número busca por número de cambio y también dentro de los códigos", () => {
    const r = decodificar(L.rutaConsultaRegistro("#1042"));
    assert.match(r, /or=\(id\.eq\.1042,rfc\.ilike\."\*1042\*"/);
    assert.match(r, /codigo_empleado\.ilike\."\*1042\*"\)$/);
  });

  test("un texto busca en RFC, solicitud, ID-RFC-BI, usuario y código de empleado, sin buscar por número", () => {
    const r = decodificar(L.rutaConsultaRegistro("rfc-2026"));
    assert.doesNotMatch(r, /id\.eq\./);
    for (const c of ["rfc", "id_solicitud", "id_rfc_bi", "usuario", "codigo_empleado"]) {
      assert.ok(r.includes(c + '.ilike."*rfc-2026*"'), c);
    }
  });

  test("limita los resultados y ordena del más reciente al más antiguo", () => {
    const r = L.rutaConsultaRegistro("abc");
    assert.ok(r.startsWith("v_cambios_detalle?select=*&order=fecha_ingreso.desc,id.desc&limit=" + L.LIMITE_CONSULTA));
  });

  test("quita los caracteres con significado en los filtros", () => {
    const r = decodificar(L.rutaConsultaRegistro('a*b"(c),d'));
    assert.ok(r.includes('rfc.ilike."*a b c d*"'));
  });
});

describe("motivoNoModificable", () => {
  test("un cambio de una semana aprobada no se modifica", () => {
    assert.match(L.motivoNoModificable({ id: 7, estado: "Aprobado" }), /#7 .*aprobada por gerencia/);
  });
  test("por aprobar o rechazado sí se modifica", () => {
    assert.equal(L.motivoNoModificable({ id: 7, estado: "Por aprobar" }), "");
    assert.equal(L.motivoNoModificable({ id: 7, estado: "Rechazado" }), "");
  });
  test("sin cambio, avisa", () => {
    assert.ok(L.motivoNoModificable(null));
  });
});

describe("valoresDesdeCambio", () => {
  const areas = [{ id: 4, codigo: "INF", nombre: "Infraestructura" }, { id: 9, codigo: "TEL", nombre: "Telecomunicaciones" }];
  const ambitos = [{ id: 1, nombre: "Local" }, { id: 2, nombre: "Regional" }];

  test("lleva cada dato del cambio a su campo, con los ids de área y ámbito", () => {
    const v = L.valoresDesdeCambio({
      fecha_ingreso: "2026-12-03", codigo_empleado: "E1021", usuario: "jmartinez", id_area: "TEL",
      id_solicitud: "SOL-1", rfc: "RFC-1", rfc_ambito: "Regional", id_rfc_bi: "BI-1",
      actividad: "Reinicio programado", clasificacion_id: 2, observaciones: "Nota"
    }, areas, ambitos);
    assert.deepEqual(v, {
      fechaIngreso: "2026-12-03", codigoEmpleado: "E1021", usuario: "jmartinez", area: "9", idArea: "TEL",
      idSolicitud: "SOL-1", rfc: "RFC-1", rfcTipo: "2", idRfcBi: "BI-1",
      actividad: "Reinicio programado", clasificacion: "2", estatusRfc: "", observaciones: "Nota"
    });
  });

  test("los datos vacíos quedan como texto vacío", () => {
    const v = L.valoresDesdeCambio({ fecha_ingreso: "2026-12-03", usuario: "x", id_area: "INF", clasificacion_id: 1 }, areas, ambitos);
    assert.equal(v.codigoEmpleado, "");
    assert.equal(v.rfc, "");
    assert.equal(v.rfcTipo, "");
    assert.equal(v.observaciones, "");
    assert.equal(v.area, "4");
  });

  test("un área que ya no está en la lista deja el selector vacío pero conserva la nomenclatura", () => {
    const v = L.valoresDesdeCambio({ id_area: "OLD" }, areas, ambitos);
    assert.equal(v.area, "");
    assert.equal(v.idArea, "OLD");
  });
});
