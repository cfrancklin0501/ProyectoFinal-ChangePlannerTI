// Lógica pura de ChangePlanner TI: sin DOM ni red, para poder probarla con `node --test`.
// En el navegador queda en window.LOGICA (la cargan las páginas antes de api.js);
// en Node se importa con require("../js/logica.js"). Ver docs/pruebas.md.
(function (raiz, fabrica) {
  "use strict";
  const modulo = fabrica();
  if (typeof module === "object" && module.exports) module.exports = modulo;
  else raiz.LOGICA = modulo;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // ---- Errores de la API → mensajes para el usuario ----
  const MENSAJES_RESTRICCION = {
    empleados_usuario_unico: "Ya existe un empleado con ese usuario.",
    empleados_codigo_unico: "Ya existe un empleado con ese código.",
    empleados_correo_formato: "El correo no tiene un formato válido.",
    cambios_actividad_longitud: "La actividad debe tener al menos 10 caracteres."
  };

  function traducirError(datos, estado) {
    if (!datos || typeof datos !== "object") {
      return "El servidor respondió con un error (" + estado + ").";
    }
    if (datos.code === "P0001" && datos.message) return datos.message; // reglas de negocio de la base
    const texto = datos.message || "";
    for (const [nombre, mensaje] of Object.entries(MENSAJES_RESTRICCION)) {
      if (texto.includes(nombre)) return mensaje;
    }
    if (datos.code === "23503") return "No se puede completar: el registro está relacionado con otros datos.";
    if (datos.code === "42501") {
      // Mensajes de exigir_rol() en la base ("Tu rol (...) no tiene permiso...") se muestran tal cual
      if (/^(Tu rol|Tu cuenta|Debes iniciar)/.test(texto)) return texto;
      return "No tienes permiso para realizar esta acción.";
    }
    if (datos.code === "PGRST202" || datos.code === "PGRST205" || datos.code === "42P01") {
      return "La base de datos no tiene el esquema esperado. ¿Ya se ejecutaron las migraciones?";
    }
    return "No se pudo completar la operación. Intenta de nuevo o avisa al administrador.";
  }

  // ---- Fechas (siempre en hora LOCAL del usuario, nunca UTC) ----
  const dos = (n) => String(n).padStart(2, "0");

  function fechaIso(d) {
    return d.getFullYear() + "-" + dos(d.getMonth() + 1) + "-" + dos(d.getDate());
  }

  // Semana ISO 8601 (lunes a domingo), la misma que calcula PostgreSQL con isoyear / week
  function semanaIso(fecha) {
    const d = new Date(Date.UTC(fecha.getFullYear(), fecha.getMonth(), fecha.getDate()));
    const dia = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dia);
    const inicioAnio = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    return { anio: d.getUTCFullYear(), semana: Math.ceil(((d - inicioAnio) / 86400000 + 1) / 7) };
  }
  const valorSemana = (s) => s.anio + "-W" + dos(s.semana);
  function parseSemana(valor) {
    const m = /^(\d{4})-W(\d{2})$/.exec(valor || "");
    if (!m) return null;
    const semana = Number(m[2]);
    if (semana < 1 || semana > 53) return null;
    return { anio: Number(m[1]), semana };
  }

  // ---- Búsqueda de cambios (semana 6, hallazgo H2) ----
  const LIMITE_CAMBIOS = 500;

  // Quita los caracteres que tienen significado en los filtros de PostgREST (comodines, comillas, paréntesis).
  const limpiarTexto = (v) => (v || "").replace(/[*%"\\(),]/g, " ").trim().replace(/\s+/g, " ").slice(0, 60);

  // Condición "contiene" sobre varias columnas, para usar dentro de and=(...)
  const contieneEnAlguna = (columnas, texto) =>
    "or(" + columnas.map((c) => c + '.ilike."*' + texto + '*"').join(",") + ")";

  const hayFiltros = (f) => !!(f.codigo || f.area || f.usuario || f.etapa || f.semana);

  function rutaConsulta(f) {
    let ruta = "v_cambios_detalle?select=*&order=fecha_ingreso.desc,id.desc&limit=" + LIMITE_CAMBIOS;
    if (f.semana) ruta += "&semana_anio=eq." + f.semana.anio + "&semana_num=eq." + f.semana.semana;
    if (f.area) ruta += "&id_area=eq." + encodeURIComponent(f.area);
    if (f.etapa) ruta += "&etapa=eq." + encodeURIComponent(f.etapa);
    const condiciones = [];
    if (f.codigo) condiciones.push(contieneEnAlguna(["rfc", "id_solicitud", "id_rfc_bi"], f.codigo));
    if (f.usuario) condiciones.push(contieneEnAlguna(["usuario", "codigo_empleado"], f.usuario));
    if (condiciones.length) ruta += "&and=" + encodeURIComponent("(" + condiciones.join(",") + ")");
    return ruta;
  }

  function textoSinResultados(f) {
    if (!hayFiltros(f)) return "Aún no hay cambios registrados.";
    if (f.semana && (f.codigo || f.area || f.usuario || f.etapa)) {
      return "No hay cambios que coincidan con la búsqueda en la semana elegida. Prueba con «Ver todas las semanas».";
    }
    if (f.semana) return "No hay cambios registrados en esa semana.";
    return "No hay cambios que coincidan con la búsqueda.";
  }

  function textoConteo(total, conFiltros) {
    if (!total) return "";
    return (total === 1 ? "1 cambio encontrado" : total + " cambios encontrados") +
      (conFiltros ? " con los filtros aplicados." : ".");
  }

  // ---- Etapas del cambio (semana 5, hallazgo H1) ----
  const ETAPAS = ["Registrado", "Aprobado en sesión", "Ejecutado"];
  const siguienteEtapa = (etapa) => {
    const i = ETAPAS.indexOf(etapa);
    return i >= 0 && i < ETAPAS.length - 1 ? ETAPAS[i + 1] : null;
  };
  // En la etapa 3 un resultado Fallido o Revertido exige explicar qué pasó (mismo criterio que avanzar_etapa)
  const resultadoPideObservaciones = (resultado) => resultado === "Fallido" || resultado === "Revertido";

  // ---- Código de empleado → usuario y área (semana 7, hallazgo H3) ----
  const MENSAJE_EMPLEADO_NUEVO = "Empleado nuevo: completa usuario y área.";
  const normalizarCodigoEmpleado = (v) => (v || "").trim().slice(0, 30);

  // filas: respuesta de rpc/buscar_empleado. Devuelve qué hacer con el formulario.
  function interpretarEmpleado(codigo, filas) {
    if (!normalizarCodigoEmpleado(codigo)) return { estado: "vacio", mensaje: "" };
    const e = Array.isArray(filas) ? filas[0] : null;
    if (!e) return { estado: "nuevo", mensaje: MENSAJE_EMPLEADO_NUEVO };
    if (e.area_activa === false) {
      return {
        estado: "encontrado", codigo: e.codigo_empleado, usuario: e.usuario, areaId: null,
        mensaje: "Se completó el usuario " + e.usuario + ". Su área (" + e.area + ") está inactiva: elige otra."
      };
    }
    return {
      estado: "encontrado", codigo: e.codigo_empleado, usuario: e.usuario, areaId: e.area_id,
      mensaje: "Datos de " + e.usuario + " (" + e.area + ") completados desde su código. Puedes corregirlos antes de guardar."
    };
  }

  // ---- Catálogo de áreas y ejecutores (pedido del cliente) ----
  // Mismas reglas que admin_guardar_area / admin_guardar_ejecutor en el servidor (migración 10);
  // aquí solo sirven para avisar antes de enviar. El servidor vuelve a validar.
  const normalizarNomenclatura = (v) => (v || "").replace(/\s/g, "").toUpperCase();
  const normalizarNombre = (v) => (v || "").trim().replace(/\s+/g, " ");

  // Devuelve { datos, errores[] } listos para rpc/admin_guardar_area
  function validarArea(entrada) {
    const nomenclatura = normalizarNomenclatura(entrada.nomenclatura);
    const nombre = normalizarNombre(entrada.nombre);
    const errores = [];
    if (!/^[A-Z0-9_-]{2,15}$/.test(nomenclatura)) {
      errores.push("La nomenclatura debe tener de 2 a 15 letras o números, sin espacios (ejemplo: SEGTI).");
    }
    if (nombre.length < 3 || nombre.length > 80) errores.push("El nombre del área debe tener entre 3 y 80 caracteres.");
    return { datos: { nomenclatura, nombre, activa: entrada.activa !== false }, errores };
  }

  // Devuelve { datos, errores[] } listos para rpc/admin_guardar_ejecutor
  function validarEjecutor(entrada) {
    const codigo = normalizarCodigoEmpleado(entrada.codigo);
    const nombre = normalizarNombre(entrada.nombre);
    const areaId = entrada.areaId ? Number(entrada.areaId) : null;
    const errores = [];
    if (!codigo) errores.push("El usuario de cambio (código del empleado) es obligatorio.");
    if (nombre.length < 3 || nombre.length > 80) errores.push("El nombre debe tener entre 3 y 80 caracteres.");
    if (!areaId) errores.push("Selecciona el área del ejecutor.");
    return {
      datos: {
        codigo, nombre, areaId,
        cargo: normalizarNombre(entrada.cargo) || null,
        grupo: normalizarNombre(entrada.grupo).toUpperCase() || null,
        activo: entrada.activo !== false
      },
      errores
    };
  }

  // Filtra la lista de ejecutores por texto (código, nombre, área, nomenclatura, cargo o grupo)
  function filtrarEjecutores(lista, texto) {
    const t = normalizarNombre(texto).toLowerCase();
    if (!t) return lista;
    return lista.filter((e) =>
      [e.usuario_cambio, e.nombre, e.area, e.nomenclatura, e.cargo, e.grupo]
        .some((v) => v && String(v).toLowerCase().includes(t)));
  }

  // ---- Interfaz ----
  function textoCelda(campo, valor) {
    if (valor === null || valor === undefined) return "";
    if (typeof valor === "boolean") return valor ? "Sí" : "No";
    return String(valor);
  }

  // ---- Tablero (index.html): cálculos sobre las filas agregadas de v_tablero ----
  const RESULTADOS_FINALES = ["Exitoso", "Fallido", "Revertido"];

  function porcentaje(parte, total) {
    return total ? Math.round((parte / total) * 1000) / 10 : null;
  }

  function resumenTablero(filas) {
    const r = { total: 0, ejecutado: 0, exitos: 0, fallos: 0, revertidos: 0, pendientes: 0, aprobados: 0, rechazados: 0, porAprobar: 0 };
    for (const x of filas) {
      const n = x.cambios || 0;
      r.total += n;
      if (RESULTADOS_FINALES.includes(x.resultado)) r.ejecutado += n;
      if (x.resultado === "Exitoso") r.exitos += n;
      if (x.resultado === "Fallido") r.fallos += n;
      if (x.resultado === "Revertido") r.revertidos += n;
      if (x.estado === "Aprobado") r.aprobados += n;
      if (x.estado === "Rechazado") r.rechazados += n;
      if (x.estado === "Por aprobar") r.porAprobar += n;
    }
    r.pendientes = r.total - r.ejecutado;
    r.tasaExito = porcentaje(r.exitos, r.ejecutado);
    r.tasaFallo = porcentaje(r.fallos, r.ejecutado);
    r.avanceAprobacion = porcentaje(r.aprobados, r.total);
    return r;
  }

  // Suma de cambios por un campo (área, clasificación…), de mayor a menor
  function sumarPor(filas, campo) {
    const m = new Map();
    for (const x of filas) m.set(x[campo], (m.get(x[campo]) || 0) + (x.cambios || 0));
    return [...m.entries()]
      .map(([nombre, cambios]) => ({ nombre, cambios }))
      .sort((a, b) => b.cambios - a.cambios || String(a.nombre).localeCompare(String(b.nombre), "es"));
  }

  // Cambios por semana ISO (total y exitosos), en orden; solo las últimas `maximo` semanas con datos
  function serieSemanal(filas, maximo) {
    const m = new Map();
    for (const x of filas) {
      const clave = x.semana_anio + "-W" + dos(x.semana_num);
      if (!m.has(clave)) m.set(clave, { clave, anio: x.semana_anio, semana: x.semana_num, total: 0, exitos: 0 });
      const s = m.get(clave);
      s.total += x.cambios || 0;
      if (x.resultado === "Exitoso") s.exitos += x.cambios || 0;
    }
    const serie = [...m.values()].sort((a, b) => a.clave.localeCompare(b.clave));
    return maximo ? serie.slice(-maximo) : serie;
  }

  // Cambios por día ("2026-11-29" → n)
  function cambiosPorDia(filas) {
    const m = {};
    for (const x of filas) m[x.fecha_ingreso] = (m[x.fecha_ingreso] || 0) + (x.cambios || 0);
    return m;
  }

  // Cuadrícula de un mes que empieza en lunes: null en los huecos, "AAAA-MM-DD" en los días. mes = 1..12
  function diasDelMes(anio, mes) {
    const primero = new Date(anio, mes - 1, 1);
    const huecos = (primero.getDay() + 6) % 7;
    const total = new Date(anio, mes, 0).getDate();
    const celdas = Array(huecos).fill(null);
    for (let d = 1; d <= total; d++) celdas.push(anio + "-" + dos(mes) + "-" + dos(d));
    return celdas;
  }

  // ---- Bitácora de auditoría (semana 8) ----
  const LIMITE_AUDITORIA = 200;

  // Ruta de PostgREST para v_auditoria. Cada valor va codificado como parámetro: no se arma SQL.
  function rutaAuditoria(f) {
    const p = ["select=id,fecha,usuario_correo,rol,accion,tabla,registro_id,datos_anteriores,datos_nuevos,ip"];
    if (f.tabla) p.push("tabla=eq." + encodeURIComponent(f.tabla));
    if (f.accion) p.push("accion=eq." + encodeURIComponent(f.accion));
    const u = limpiarTexto(f.usuario || "").replace(/[*,()]/g, "");
    if (u) p.push("usuario_correo=ilike." + encodeURIComponent("*" + u + "*"));
    if (/^\d{4}-\d{2}-\d{2}$/.test(f.desde || "")) p.push("fecha=gte." + f.desde);
    if (/^\d{4}-\d{2}-\d{2}$/.test(f.hasta || "")) p.push("fecha=lt." + fechaIso(new Date(Number(f.hasta.slice(0, 4)), Number(f.hasta.slice(5, 7)) - 1, Number(f.hasta.slice(8, 10)) + 1)));
    p.push("order=fecha.desc,id.desc", "limit=" + LIMITE_AUDITORIA);
    return "v_auditoria?" + p.join("&");
  }

  // Nombres de los campos que cambiaron entre el antes y el después (sin fechas técnicas)
  function camposCambiados(antes, despues) {
    if (!antes || !despues) return [];
    const ignorar = new Set(["updated_at", "created_at"]);
    const claves = new Set([...Object.keys(antes), ...Object.keys(despues)]);
    return [...claves].filter((k) => !ignorar.has(k) && JSON.stringify(antes[k]) !== JSON.stringify(despues[k])).sort();
  }

  // ---- Archivos adjuntos (semana 8) ----
  // Primer filtro en el navegador para dar un mensaje rápido. La validación que manda está en
  // subir_adjunto (migración 11): extensión, firma del contenido, tamaño, macros y JavaScript.
  const ADJUNTO_TAMANO_MAX = 2 * 1024 * 1024;
  const ADJUNTO_MAX_POR_CAMBIO = 5;
  const ADJUNTO_EXTENSIONES = ["pdf", "png", "jpg", "jpeg", "xlsx", "docx"];
  const ADJUNTO_FIRMAS = {
    pdf: [0x25, 0x50, 0x44, 0x46], png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    jpg: [0xff, 0xd8, 0xff], jpeg: [0xff, 0xd8, 0xff],
    xlsx: [0x50, 0x4b, 0x03, 0x04], docx: [0x50, 0x4b, 0x03, 0x04]
  };

  function extensionArchivo(nombre) {
    const m = /\.([A-Za-z0-9]+)$/.exec(String(nombre || "").trim());
    return m ? m[1].toLowerCase() : "";
  }

  // Devuelve null si el archivo puede intentarse subir, o el mensaje del problema.
  // primerosBytes: Uint8Array/array con al menos los primeros 8 bytes (opcional).
  function validarArchivo(nombre, tamano, primerosBytes, yaAdjuntos) {
    const ext = extensionArchivo(nombre);
    if (!ext || !ADJUNTO_EXTENSIONES.includes(ext)) {
      return "Tipo de archivo no permitido. Formatos aceptados: PDF, PNG, JPG, XLSX y DOCX.";
    }
    if (!tamano) return "El archivo está vacío.";
    if (tamano > ADJUNTO_TAMANO_MAX) return "El archivo supera el máximo de 2 MB.";
    if ((yaAdjuntos || 0) >= ADJUNTO_MAX_POR_CAMBIO) return "Un cambio admite como máximo 5 archivos adjuntos.";
    if (primerosBytes) {
      const firma = ADJUNTO_FIRMAS[ext];
      const coincide = firma.every((b, i) => primerosBytes[i] === b);
      if (!coincide) return "El contenido no corresponde a un archivo " + ext.toUpperCase() + " (la extensión no coincide).";
    }
    return null;
  }

  function textoTamano(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1).replace(".", ",") + " KB";
    return (n / 1024 / 1024).toFixed(1).replace(".", ",") + " MB";
  }

  return {
    MENSAJES_RESTRICCION, traducirError,
    fechaIso, semanaIso, valorSemana, parseSemana,
    LIMITE_CAMBIOS, limpiarTexto, contieneEnAlguna, hayFiltros, rutaConsulta, textoSinResultados, textoConteo,
    ETAPAS, siguienteEtapa, resultadoPideObservaciones,
    MENSAJE_EMPLEADO_NUEVO, normalizarCodigoEmpleado, interpretarEmpleado,
    normalizarNomenclatura, validarArea, validarEjecutor, filtrarEjecutores,
    textoCelda,
    RESULTADOS_FINALES, porcentaje, resumenTablero, sumarPor, serieSemanal, cambiosPorDia, diasDelMes,
    ADJUNTO_TAMANO_MAX, ADJUNTO_MAX_POR_CAMBIO, ADJUNTO_EXTENSIONES, extensionArchivo, validarArchivo, textoTamano,
    LIMITE_AUDITORIA, rutaAuditoria, camposCambiados
  };
});
