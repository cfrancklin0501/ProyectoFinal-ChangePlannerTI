// Pruebas unitarias de js/logica.js (reglas que viven en el navegador).
// Se ejecutan con: npm run test:unit   (usa el runner nativo de Node, sin dependencias)
"use strict";
const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const L = require("../../js/logica.js");

describe("semanaIso: misma semana ISO que PostgreSQL (lunes a domingo)", () => {
  const casos = [
    // fecha local         año ISO, semana
    [new Date(2026, 10, 23), 2026, 48], // lunes
    [new Date(2026, 10, 29), 2026, 48], // domingo: sigue en la semana del lunes 23
    [new Date(2026, 10, 30), 2026, 49], // lunes siguiente
    [new Date(2027, 0, 1), 2026, 53],   // 1 de enero de 2027 cae en la semana 53 de 2026
    [new Date(2024, 11, 30), 2025, 1],  // 30 de diciembre de 2024 ya es la semana 1 de 2025
    [new Date(2021, 0, 3), 2020, 53]
  ];
  for (const [fecha, anio, semana] of casos) {
    test(L.fechaIso(fecha) + " → " + anio + "-W" + semana, () => {
      assert.deepEqual(L.semanaIso(fecha), { anio, semana });
    });
  }
});

describe("valorSemana / parseSemana (input type=week)", () => {
  test("ida y vuelta", () => {
    assert.equal(L.valorSemana({ anio: 2026, semana: 7 }), "2026-W07");
    assert.deepEqual(L.parseSemana("2026-W07"), { anio: 2026, semana: 7 });
  });
  test("rechaza valores mal formados o fuera de rango", () => {
    for (const v of ["", null, undefined, "2026-07", "2026-W7", "2026-W00", "2026-W54", "abc"]) {
      assert.equal(L.parseSemana(v), null, String(v));
    }
  });
});

describe("fechaIso usa la fecha local, no UTC", () => {
  test("23:30 del día sigue siendo ese día", () => {
    assert.equal(L.fechaIso(new Date(2026, 10, 29, 23, 30)), "2026-11-29");
  });
  test("rellena con ceros", () => {
    assert.equal(L.fechaIso(new Date(2026, 0, 5)), "2026-01-05");
  });
});

describe("limpiarTexto: la búsqueda no rompe los filtros de PostgREST", () => {
  test("quita comodines, comillas, paréntesis y comas", () => {
    assert.equal(L.limpiarTexto('RFC-L*(0412),"x"%'), "RFC-L 0412 x");
  });
  test("colapsa espacios y recorta", () => {
    assert.equal(L.limpiarTexto("   mrivera    E1001  "), "mrivera E1001");
  });
  test("máximo 60 caracteres", () => {
    assert.equal(L.limpiarTexto("a".repeat(100)).length, 60);
  });
  test("vacío o nulo da cadena vacía", () => {
    assert.equal(L.limpiarTexto(null), "");
    assert.equal(L.limpiarTexto(""), "");
  });
});

describe("rutaConsulta: filtros que viajan al servidor (decisión 0004)", () => {
  const base = "v_cambios_detalle?select=*&order=fecha_ingreso.desc,id.desc&limit=500";

  test("sin filtros pide los 500 más recientes", () => {
    assert.equal(L.rutaConsulta({}), base);
  });
  test("semana, área y etapa como igualdades", () => {
    const r = L.rutaConsulta({ semana: { anio: 2026, semana: 48 }, area: "A01", etapa: "Aprobado en sesión" });
    assert.equal(r, base + "&semana_anio=eq.2026&semana_num=eq.48&id_area=eq.A01&etapa=eq.Aprobado%20en%20sesi%C3%B3n");
  });
  test("código busca en RFC, ID de solicitud e ID-RFC-BI", () => {
    const r = decodeURIComponent(L.rutaConsulta({ codigo: "RFC-L" }));
    assert.ok(r.endsWith('&and=(or(rfc.ilike."*RFC-L*",id_solicitud.ilike."*RFC-L*",id_rfc_bi.ilike."*RFC-L*"))'), r);
  });
  test("código y usuario se combinan con AND", () => {
    const r = decodeURIComponent(L.rutaConsulta({ codigo: "SOL", usuario: "E1001" }));
    assert.match(r, /&and=\(or\(rfc\.ilike.*\),or\(usuario\.ilike\."\*E1001\*",codigo_empleado\.ilike\."\*E1001\*"\)\)$/);
  });
  test("un área con caracteres especiales se codifica", () => {
    assert.ok(L.rutaConsulta({ area: "A&B" }).includes("id_area=eq.A%26B"));
  });
});

describe("mensajes de la búsqueda", () => {
  test("sin filtros y sin datos", () => {
    assert.equal(L.textoSinResultados({}), "Aún no hay cambios registrados.");
  });
  test("solo semana", () => {
    assert.equal(L.textoSinResultados({ semana: { anio: 2026, semana: 1 } }), "No hay cambios registrados en esa semana.");
  });
  test("semana + otro filtro sugiere ver todas las semanas", () => {
    assert.match(L.textoSinResultados({ semana: { anio: 2026, semana: 1 }, codigo: "x" }), /Ver todas las semanas/);
  });
  test("filtros sin semana", () => {
    assert.equal(L.textoSinResultados({ usuario: "x" }), "No hay cambios que coincidan con la búsqueda.");
  });
  test("conteo en singular y plural", () => {
    assert.equal(L.textoConteo(0, false), "");
    assert.equal(L.textoConteo(1, false), "1 cambio encontrado.");
    assert.equal(L.textoConteo(7, true), "7 cambios encontrados con los filtros aplicados.");
  });
});

describe("etapas del cambio (H1)", () => {
  test("orden Registrado → Aprobado en sesión → Ejecutado", () => {
    assert.equal(L.siguienteEtapa("Registrado"), "Aprobado en sesión");
    assert.equal(L.siguienteEtapa("Aprobado en sesión"), "Ejecutado");
    assert.equal(L.siguienteEtapa("Ejecutado"), null);
    assert.equal(L.siguienteEtapa("Otra"), null);
  });
  test("Fallido y Revertido piden observaciones; Exitoso no", () => {
    assert.equal(L.resultadoPideObservaciones("Fallido"), true);
    assert.equal(L.resultadoPideObservaciones("Revertido"), true);
    assert.equal(L.resultadoPideObservaciones("Exitoso"), false);
  });
});

describe("traducirError: el usuario ve mensajes claros, no códigos", () => {
  test("regla de negocio de la base (P0001) se muestra tal cual", () => {
    const m = "La semana 48 de 2026 ya fue aprobada.";
    assert.equal(L.traducirError({ code: "P0001", message: m }, 400), m);
  });
  test("restricciones conocidas", () => {
    assert.equal(
      L.traducirError({ code: "23505", message: 'duplicate key value violates unique constraint "empleados_codigo_unico"' }, 409),
      "Ya existe un empleado con ese código."
    );
  });
  test("permiso denegado con mensaje de exigir_rol se muestra tal cual", () => {
    const m = "Tu rol (Visualizador) no tiene permiso para realizar esta acción.";
    assert.equal(L.traducirError({ code: "42501", message: m }, 403), m);
  });
  test("permiso denegado genérico", () => {
    assert.equal(L.traducirError({ code: "42501", message: "permission denied for table cambios" }, 403),
      "No tienes permiso para realizar esta acción.");
  });
  test("esquema faltante", () => {
    assert.match(L.traducirError({ code: "PGRST202" }, 404), /migraciones/);
  });
  test("respuesta sin JSON", () => {
    assert.equal(L.traducirError(null, 502), "El servidor respondió con un error (502).");
  });
  test("error desconocido", () => {
    assert.match(L.traducirError({ code: "XX000", message: "boom" }, 500), /Intenta de nuevo/);
  });
});

describe("textoCelda", () => {
  test("nulos vacíos y booleanos en español", () => {
    assert.equal(L.textoCelda("x", null), "");
    assert.equal(L.textoCelda("x", undefined), "");
    assert.equal(L.textoCelda("firmadas", true), "Sí");
    assert.equal(L.textoCelda("firmadas", false), "No");
    assert.equal(L.textoCelda("id", 12), "12");
  });
});

describe("código de empleado → usuario y área (H3)", () => {
  const fila = { codigo_empleado: "E1001", usuario: "mrivera", area_id: 1, id_area: "A01", area: "Telecomunicaciones", area_activa: true };

  test("normaliza espacios al inicio y al final", () => {
    assert.equal(L.normalizarCodigoEmpleado("  E1001 "), "E1001");
    assert.equal(L.normalizarCodigoEmpleado(null), "");
  });
  test("código vacío no busca ni muestra aviso", () => {
    assert.deepEqual(L.interpretarEmpleado("   ", []), { estado: "vacio", mensaje: "" });
  });
  test("empleado existente completa usuario y área", () => {
    const r = L.interpretarEmpleado("E1001", [fila]);
    assert.equal(r.estado, "encontrado");
    assert.equal(r.codigo, "E1001");
    assert.equal(r.usuario, "mrivera");
    assert.equal(r.areaId, 1);
    assert.match(r.mensaje, /Puedes corregirlos/);
  });
  test("código que no existe avisa que es un empleado nuevo", () => {
    assert.deepEqual(L.interpretarEmpleado("E9999", []), { estado: "nuevo", mensaje: "Empleado nuevo: completa usuario y área." });
    assert.equal(L.interpretarEmpleado("E9999", null).estado, "nuevo");
  });
  test("si su área está inactiva completa el usuario pero pide elegir otra área", () => {
    const r = L.interpretarEmpleado("E1001", [{ ...fila, area_activa: false }]);
    assert.equal(r.usuario, "mrivera");
    assert.equal(r.areaId, null);
    assert.match(r.mensaje, /inactiva/);
  });
});

describe("catálogo de áreas y ejecutores (pedido del cliente)", () => {
  test("la nomenclatura se guarda en mayúsculas y sin espacios", () => {
    assert.equal(L.normalizarNomenclatura(" seg ti "), "SEGTI");
  });
  test("área válida", () => {
    const r = L.validarArea({ nomenclatura: "segti", nombre: "  Seguridad   TI ", activa: true });
    assert.deepEqual(r, { datos: { nomenclatura: "SEGTI", nombre: "Seguridad TI", activa: true }, errores: [] });
  });
  test("área con nomenclatura o nombre inválidos", () => {
    const r = L.validarArea({ nomenclatura: "S", nombre: "TI" });
    assert.equal(r.errores.length, 2);
    assert.equal(L.validarArea({ nomenclatura: "SEG.TI", nombre: "Seguridad TI" }).errores.length, 1);
    assert.equal(L.validarArea({ nomenclatura: "A".repeat(16), nombre: "Seguridad TI" }).errores.length, 1);
  });
  test("ejecutor con la estructura del Excel del cliente", () => {
    const r = L.validarEjecutor({ codigo: " 61166 ", nombre: "Josue  Castillo", areaId: "2",
                                  cargo: "Oficial de Seguridad TI", grupo: "chehn03" });
    assert.deepEqual(r.errores, []);
    assert.deepEqual(r.datos, { codigo: "61166", nombre: "Josue Castillo", areaId: 2,
                                cargo: "Oficial de Seguridad TI", grupo: "CHEHN03", activo: true });
  });
  test("ejecutor sin código, nombre ni área", () => {
    const r = L.validarEjecutor({ codigo: "", nombre: "", areaId: "" });
    assert.equal(r.errores.length, 3);
  });
  test("cargo y grupo vacíos quedan nulos; estado inactivo se respeta", () => {
    const r = L.validarEjecutor({ codigo: "1", nombre: "Ana Paz", areaId: 1, cargo: " ", grupo: "", activo: false });
    assert.equal(r.datos.cargo, null);
    assert.equal(r.datos.grupo, null);
    assert.equal(r.datos.activo, false);
  });
  test("filtrar ejecutores por cualquier columna", () => {
    const lista = [
      { usuario_cambio: "61166", nombre: "Josue Castillo", area: "Seguridad TI", nomenclatura: "SEGTI", cargo: "Oficial", grupo: "CHEHN03" },
      { usuario_cambio: "E1001", nombre: "María Rivera", area: "Telecomunicaciones", nomenclatura: "A01", cargo: null, grupo: null }
    ];
    assert.equal(L.filtrarEjecutores(lista, "").length, 2);
    assert.equal(L.filtrarEjecutores(lista, "segti")[0].nombre, "Josue Castillo");
    assert.equal(L.filtrarEjecutores(lista, "chehn")[0].usuario_cambio, "61166");
    assert.equal(L.filtrarEjecutores(lista, "rivera")[0].usuario_cambio, "E1001");
    assert.equal(L.filtrarEjecutores(lista, "zzz").length, 0);
  });
});

describe("tablero de inicio: indicadores, series y calendario", () => {
  const filas = [
    { fecha_ingreso: "2026-11-23", semana_anio: 2026, semana_num: 48, area: "Seguridad TI", clasificacion: "Normal", resultado: "Exitoso", estado: "Aprobado", cambios: 6 },
    { fecha_ingreso: "2026-11-24", semana_anio: 2026, semana_num: 48, area: "Infraestructura", clasificacion: "Emergencia", resultado: "Fallido", estado: "Aprobado", cambios: 2 },
    { fecha_ingreso: "2026-11-24", semana_anio: 2026, semana_num: 48, area: "Infraestructura", clasificacion: "Estándar", resultado: "Pendiente", estado: "Por aprobar", cambios: 3 },
    { fecha_ingreso: "2026-11-17", semana_anio: 2026, semana_num: 47, area: "Seguridad TI", clasificacion: "Normal", resultado: "Revertido", estado: "Rechazado", cambios: 1 },
    { fecha_ingreso: "2025-12-29", semana_anio: 2026, semana_num: 1, area: "Seguridad TI", clasificacion: "Normal", resultado: "Exitoso", estado: "Aprobado", cambios: 4 }
  ];

  test("resumenTablero cuenta ejecutados, tasas y avance de aprobación", () => {
    const r = L.resumenTablero(filas);
    assert.equal(r.total, 16);
    assert.equal(r.ejecutado, 13);
    assert.equal(r.exitos, 10);
    assert.equal(r.fallos, 2);
    assert.equal(r.pendientes, 3);
    assert.equal(r.tasaExito, 76.9);
    assert.equal(r.tasaFallo, 15.4);
    assert.equal(r.aprobados, 12);
    assert.equal(r.avanceAprobacion, 75);
  });
  test("sin cambios ejecutados las tasas quedan en null (se muestra «–»)", () => {
    const r = L.resumenTablero([]);
    assert.equal(r.total, 0);
    assert.equal(r.tasaExito, null);
    assert.equal(r.avanceAprobacion, null);
  });
  test("sumarPor agrupa y ordena de mayor a menor", () => {
    assert.deepEqual(L.sumarPor(filas, "area"), [
      { nombre: "Seguridad TI", cambios: 11 },
      { nombre: "Infraestructura", cambios: 5 }
    ]);
  });
  test("serieSemanal ordena por semana ISO aunque cruce de año y recorta a las últimas", () => {
    const s = L.serieSemanal(filas);
    assert.deepEqual(s.map((x) => x.clave), ["2026-W01", "2026-W47", "2026-W48"]);
    assert.deepEqual(s[2], { clave: "2026-W48", anio: 2026, semana: 48, total: 11, exitos: 6 });
    assert.deepEqual(L.serieSemanal(filas, 2).map((x) => x.clave), ["2026-W47", "2026-W48"]);
  });
  test("cambiosPorDia suma las filas del mismo día", () => {
    assert.equal(L.cambiosPorDia(filas)["2026-11-24"], 5);
  });
  test("diasDelMes empieza en lunes", () => {
    const nov = L.diasDelMes(2026, 11);  // 1 de noviembre de 2026 es domingo
    assert.equal(nov.length, 6 + 30);
    assert.equal(nov[5], null);
    assert.equal(nov[6], "2026-11-01");
    assert.equal(nov.at(-1), "2026-11-30");
    assert.equal(L.diasDelMes(2026, 6)[0], "2026-06-01");  // lunes: sin huecos
    assert.equal(L.diasDelMes(2028, 2).filter(Boolean).length, 29);  // bisiesto
  });
});

describe("validarArchivo: primer filtro de la carga de archivos (la base valida de nuevo)", () => {
  const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  test("acepta un PNG con su firma", () => {
    assert.equal(L.validarArchivo("evidencia.PNG", 1200, PNG, 0), null);
  });
  test("la extensión se toma del final (doble extensión)", () => {
    assert.equal(L.extensionArchivo("foto.png.exe"), "exe");
    assert.match(L.validarArchivo("foto.png.exe", 10, null, 0), /no permitido/);
  });
  test("rechaza tipos fuera de la lista", () => {
    for (const n of ["pagina.html", "script.js", "macro.xlsm", "sin-extension"]) {
      assert.match(L.validarArchivo(n, 10, null, 0), /no permitido/, n);
    }
  });
  test("rechaza vacío, más de 2 MB y más de 5 por cambio", () => {
    assert.equal(L.validarArchivo("a.pdf", 0, null, 0), "El archivo está vacío.");
    assert.equal(L.validarArchivo("a.pdf", L.ADJUNTO_TAMANO_MAX + 1, null, 0), "El archivo supera el máximo de 2 MB.");
    assert.match(L.validarArchivo("a.pdf", 10, null, 5), /máximo 5/);
  });
  test("rechaza un archivo cuyo contenido no coincide con la extensión", () => {
    const html = [...Buffer.from("<script>")];
    assert.equal(L.validarArchivo("disfrazado.png", 8, html, 0),
      "El contenido no corresponde a un archivo PNG (la extensión no coincide).");
  });
  test("textoTamano", () => {
    assert.equal(L.textoTamano(512), "512 B");
    assert.equal(L.textoTamano(1536), "1,5 KB");
    assert.equal(L.textoTamano(2 * 1024 * 1024), "2,0 MB");
  });
});

describe("Bitácora de auditoría: filtros como parámetros de PostgREST", () => {
  test("sin filtros pide los 200 más recientes", () => {
    const r = L.rutaAuditoria({});
    assert.match(r, /^v_auditoria\?select=/);
    assert.match(r, /order=fecha\.desc,id\.desc&limit=200$/);
  });
  test("combina tabla, acción, usuario y fechas (hasta incluye el día completo)", () => {
    const r = L.rutaAuditoria({ tabla: "cambios", accion: "DELETE", usuario: "admin", desde: "2026-12-01", hasta: "2026-12-31" });
    assert.ok(r.includes("tabla=eq.cambios"));
    assert.ok(r.includes("accion=eq.DELETE"));
    assert.ok(r.includes("usuario_correo=ilike." + encodeURIComponent("*admin*")));
    assert.ok(r.includes("fecha=gte.2026-12-01"));
    assert.ok(r.includes("fecha=lt.2027-01-01"));
  });
  test("un texto con sintaxis de PostgREST no rompe la consulta", () => {
    const r = L.rutaAuditoria({ usuario: "x),or=(rol.eq.Admin" });
    assert.ok(!r.includes("or=("));
    assert.ok(!/[()]/.test(decodeURIComponent(r.split("usuario_correo=ilike.")[1].split("&")[0])));
  });
  test("ignora fechas mal formadas", () => {
    assert.ok(!L.rutaAuditoria({ desde: "1;drop" }).includes("fecha="));
  });
  test("camposCambiados lista solo lo que cambió", () => {
    assert.deepEqual(L.camposCambiados({ a: 1, b: "x", updated_at: 1 }, { a: 2, b: "x", updated_at: 2 }), ["a"]);
    assert.deepEqual(L.camposCambiados(null, { a: 1 }), []);
  });
});
