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

  // ---- Menú de cuenta (semana 9) ----
  // «Francklin Deras» → «FD»; una sola palabra → su primera letra; sin nombre → «?»
  function iniciales(nombre) {
    const partes = String(nombre || "").trim().split(/\s+/).filter((p) => /^\p{L}/u.test(p));
    if (!partes.length) return "?";
    const primera = partes[0].charAt(0);
    const ultima = partes.length > 1 ? partes[partes.length - 1].charAt(0) : "";
    return (primera + ultima).toLocaleUpperCase("es");
  }

  // ---- Cierre de sesión por inactividad (semana 9) ----
  // Tras 1 hora sin uso se cierra la sesión; 10 minutos antes se avisa y se pregunta si se quiere seguir.
  const INACTIVIDAD = { cerrarMs: 60 * 60 * 1000, avisoMs: 50 * 60 * 1000 };

  // fase: «activo», «aviso» (faltan 10 min o menos) o «cerrar». restante: ms hasta el cierre.
  function estadoInactividad(ultima, ahora, limites) {
    const l = limites || INACTIVIDAD;
    const u = Number(ultima);
    if (!u || !Number.isFinite(u)) return { fase: "activo", restante: l.cerrarMs };
    const pasado = Math.max(0, Number(ahora) - u);
    const restante = Math.max(0, l.cerrarMs - pasado);
    const fase = pasado >= l.cerrarMs ? "cerrar" : pasado >= l.avisoMs ? "aviso" : "activo";
    return { fase, restante };
  }

  // 599000 → «9:59»; redondea hacia arriba para no mostrar 0:00 antes de tiempo
  function cuentaRegresiva(ms) {
    const s = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  }

  // ---- Usuarios locales con acceso por pantallas (semana 9, migración 13) ----
  // Las cuentas locales entran con un usuario; por dentro usan el correo <usuario>@local.invalid (dominio que no existe).
  const DOMINIO_LOCAL = "local.invalid";
  const PANTALLAS = [
    { clave: "inicio",      texto: "Inicio",              href: "index.html" },
    { clave: "registrar",   texto: "Registrar cambio",    href: "RegistrarCambio.html" },
    { clave: "registrados", texto: "Cambios registrados", href: "CambiosRegistrados.html" },
    { clave: "semanal",     texto: "MCI",                 href: "CambiosSemanal.html", ayuda: "Tabla y gráfica de Estatus RFC por área" },
    { clave: "catalogos",   texto: "Áreas y ejecutores",  href: "Catalogos.html" },
    { clave: "usuarios",    texto: "Usuarios",            href: "Usuarios.html" },
    { clave: "auditoria",   texto: "Auditoría",           href: "Auditoria.html" }
  ];
  const USUARIO_LOCAL = /^[a-z0-9._-]{3,30}$/;

  // Lo que se escribe en «Correo o usuario»: un correo se usa tal cual; un usuario se convierte al correo interno.
  function correoDeIngreso(entrada) {
    const v = String(entrada || "").trim();
    if (!v || v.includes("@")) return v;
    return v.toLowerCase() + "@" + DOMINIO_LOCAL;
  }
  const esCorreoLocal = (correo) => String(correo || "").toLowerCase().endsWith("@" + DOMINIO_LOCAL);
  const normalizarUsuarioLocal = (v) => String(v || "").trim().toLowerCase();
  function validarUsuarioLocal(v) {
    const u = normalizarUsuarioLocal(v);
    if (!USUARIO_LOCAL.test(u)) return "El usuario debe tener de 3 a 30 caracteres: letras sin tilde, números, punto, guion o guion bajo.";
    return "";
  }
  function validarContrasenaLocal(v) {
    const c = String(v || "");
    if (c.length < 8 || !/[A-Za-z]/.test(c) || !/[0-9]/.test(c)) return "La contraseña debe tener al menos 8 caracteres, con letras y números.";
    return "";
  }

  // ¿El perfil puede usar la pantalla? Cuentas con correo: por rol. Cuentas locales: por sus pantallas.
  function puedeUsar(perfil, pantalla, roles) {
    if (!perfil) return false;
    if (perfil.tipo === "local") return (perfil.pantallas || []).includes(pantalla);
    return !roles || roles.includes(perfil.rol);
  }

  // Primera página del menú que el perfil puede abrir (a dónde llevarlo si no puede ver Inicio).
  function primeraPagina(perfil, menu) {
    const item = (menu || []).find((m) => puedeUsar(perfil, m.pantalla, m.roles));
    return item ? item.href : null;
  }

  // Texto corto para la lista de usuarios: «3 pantallas: Inicio, Registrar cambio…»
  function resumenPantallas(claves) {
    const textos = PANTALLAS.filter((p) => (claves || []).includes(p.clave)).map((p) => p.texto);
    if (!textos.length) return "Sin pantallas";
    return textos.length + (textos.length === 1 ? " pantalla: " : " pantallas: ") + textos.join(", ");
  }

  // ---- Estatus RFC y pestaña MCI (semana 9, migración 14) ----
  // ¿Hay que guardar el estatus elegido? Para un cambio nuevo (actual null) se compara con «En Curso», su valor inicial.
  function necesitaEstatus(elegido, catalogo, actualId) {
    if (!elegido) return false;
    if (actualId !== null && actualId !== undefined) return String(elegido) !== String(actualId);
    const inicial = (catalogo || []).find((e) => e.nombre === "En Curso");
    return !inicial || String(inicial.id) !== String(elegido);
  }

  function rutaMci(desde, hasta) {
    const fecha = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
    if (!fecha.test(desde || "") || !fecha.test(hasta || "")) return null;
    return "v_mci?select=area,estatus,estatus_orden,estatus_color,cambios" +
      "&fecha_ingreso=gte." + desde + "&fecha_ingreso=lte." + hasta;
  }

  // Lunes y domingo de la semana de una fecha (texto aaaa-mm-dd)
  function semanaDe(iso) {
    const d = new Date(iso + "T00:00:00");
    const dia = (d.getDay() + 6) % 7; // lunes = 0
    const lunes = new Date(d); lunes.setDate(d.getDate() - dia);
    const domingo = new Date(lunes); domingo.setDate(lunes.getDate() + 6);
    const t = (x) => x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0");
    return { desde: t(lunes), hasta: t(domingo) };
  }

  const MESES_LARGOS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  // «Estatus RFC del 19 al 25 de noviembre» · «… del 28 de noviembre al 4 de diciembre» · con año si cambia
  function tituloMci(desde, hasta) {
    const [a1, m1, d1] = String(desde).split("-").map(Number);
    const [a2, m2, d2] = String(hasta).split("-").map(Number);
    if (!a1 || !a2) return "Estatus RFC";
    let texto;
    if (a1 !== a2) texto = "del " + d1 + " de " + MESES_LARGOS[m1 - 1] + " de " + a1 + " al " + d2 + " de " + MESES_LARGOS[m2 - 1] + " de " + a2;
    else if (m1 !== m2) texto = "del " + d1 + " de " + MESES_LARGOS[m1 - 1] + " al " + d2 + " de " + MESES_LARGOS[m2 - 1];
    else if (d1 === d2) texto = "del " + d1 + " de " + MESES_LARGOS[m1 - 1];
    else texto = "del " + d1 + " al " + d2 + " de " + MESES_LARGOS[m1 - 1];
    return "Estatus RFC " + texto;
  }

  // Tabla dinámica MCI: filas = áreas, columnas = estatus (solo los que tienen cambios, en el orden del catálogo).
  function pivoteMci(filas) {
    const estatus = new Map();
    const areas = new Map();
    for (const f of filas || []) {
      const n = Number(f.cambios) || 0;
      if (!n) continue;
      if (!estatus.has(f.estatus)) estatus.set(f.estatus, { nombre: f.estatus, color: f.estatus_color || "#5B6B82", orden: Number(f.estatus_orden) || 99, total: 0 });
      estatus.get(f.estatus).total += n;
      if (!areas.has(f.area)) areas.set(f.area, { nombre: f.area, celdas: {}, total: 0 });
      const a = areas.get(f.area);
      a.celdas[f.estatus] = (a.celdas[f.estatus] || 0) + n;
      a.total += n;
    }
    const columnas = [...estatus.values()].sort((x, y) => x.orden - y.orden || x.nombre.localeCompare(y.nombre, "es"));
    // Áreas de menos a más cambios, como el reporte (las más activas quedan al final de la gráfica)
    const lista = [...areas.values()].sort((x, y) => x.total - y.total || x.nombre.localeCompare(y.nombre, "es"));
    const total = lista.reduce((s, a) => s + a.total, 0);
    const maximo = lista.reduce((m, a) => Math.max(m, ...Object.values(a.celdas)), 0);
    return { columnas, areas: lista, total, maximo };
  }

  // Marcas del eje Y: 0, paso, 2·paso… hasta cubrir el máximo (paso 0.5 si el máximo es chico, como el reporte)
  function escalaMci(maximo) {
    const m = Math.max(1, Number(maximo) || 0);
    const pasos = [0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];
    const paso = pasos.find((p) => m / p <= 10) || Math.ceil(m / 10);
    const tope = Math.ceil(m / paso) * paso;
    const marcas = [];
    for (let v = 0; v <= tope + 1e-9; v += paso) marcas.push(Math.round(v * 100) / 100);
    return { tope, paso, marcas };
  }

  // Nombre de archivo para exportar: «MCI-grafica-2026-11-19-al-2026-11-25.png»
  const archivoMci = (tipo, desde, hasta) => "MCI-" + tipo + "-" + desde + "-al-" + hasta + ".png";

  // ---- Consultar un cambio desde Registrar cambio (semana 9) ----
  const LIMITE_CONSULTA = 10;

  // Busca por número de cambio («#123» o «123») o por parte de un código o del usuario.
  // Devuelve la ruta de la vista v_cambios_detalle o null si no hay nada que buscar.
  function rutaConsultaRegistro(entrada) {
    const texto = limpiarTexto(entrada).replace(/^#\s*/, "");
    if (!texto) return null;
    const columnas = ["rfc", "id_solicitud", "id_rfc_bi", "usuario", "codigo_empleado"];
    const partes = columnas.map((c) => c + '.ilike."*' + texto + '*"');
    if (/^\d{1,12}$/.test(texto)) partes.unshift("id.eq." + texto);
    return "v_cambios_detalle?select=*&order=fecha_ingreso.desc,id.desc&limit=" + LIMITE_CONSULTA +
      "&or=" + encodeURIComponent("(" + partes.join(",") + ")");
  }

  // Un cambio de una semana aprobada por gerencia no se modifica (la base también lo impide).
  function motivoNoModificable(fila) {
    if (!fila) return "No se encontró el cambio.";
    if (fila.estado === "Aprobado") return "El cambio #" + fila.id + " está en una semana aprobada por gerencia y no se puede modificar.";
    return "";
  }

  // Lleva una fila de v_cambios_detalle a los valores del formulario de Registrar cambio.
  // La vista trae la nomenclatura del área y el nombre del ámbito; el formulario usa sus ids.
  function valoresDesdeCambio(fila, areas, ambitos) {
    const area = (areas || []).find((a) => a.codigo === fila.id_area);
    const ambito = (ambitos || []).find((a) => a.nombre === fila.rfc_ambito);
    return {
      fechaIngreso: fila.fecha_ingreso || "",
      codigoEmpleado: fila.codigo_empleado || "",
      usuario: fila.usuario || "",
      area: area ? String(area.id) : "",
      idArea: fila.id_area || "",
      idSolicitud: fila.id_solicitud || "",
      rfc: fila.rfc || "",
      rfcTipo: ambito ? String(ambito.id) : "",
      idRfcBi: fila.id_rfc_bi || "",
      actividad: fila.actividad || "",
      clasificacion: fila.clasificacion_id ? String(fila.clasificacion_id) : "",
      estatusRfc: fila.estatus_rfc_id ? String(fila.estatus_rfc_id) : "",
      observaciones: fila.observaciones || ""
    };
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

  // ---- Importar cambios desde Excel o CSV (semana 9) ----
  // Todo lo de aquí es puro: el archivo ya llega convertido en filas (arreglos de textos/números).
  // La validación que manda sigue en la base (registrar_cambio y avanzar_etapa); esto solo da
  // el aviso antes de enviar, fila por fila, con los mismos mensajes.
  const IMPORTAR_MAX_FILAS = 1000;
  const IMPORTAR_TAMANO_MAX = 5 * 1024 * 1024;

  // "Fecha de Ingreso " → "fechadeingreso" (sin tildes, espacios ni signos)
  const normalizarEncabezado = (t) => String(t == null ? "" : t)
    .normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

  // Columnas que entiende la importación. Acepta los títulos del CSV de Resumen semanal y nombres comunes.
  const COLUMNAS_IMPORTACION = [
    { campo: "fecha_ingreso", titulo: "Fecha de ingreso", obligatoria: true, alias: ["fechadeingreso", "fechaingreso", "fecha", "fecharegistro", "fechaderegistro"] },
    { campo: "codigo_empleado", titulo: "Código Empleado", alias: ["codigoempleado", "codigodeempleado", "codempleado", "empleado"] },
    { campo: "usuario", titulo: "Usuario", obligatoria: true, alias: ["usuario", "usuarioejecutor", "ejecutor", "solicitante"] },
    { campo: "area", titulo: "Área", obligatoria: true, alias: ["area", "nombrearea", "idarea", "codigoarea"] },
    { campo: "id_solicitud", titulo: "ID Solicitud", alias: ["idsolicitud", "solicitud", "nsolicitud", "numerosolicitud"] },
    { campo: "rfc", titulo: "RFC", alias: ["rfc", "codigorfc"] },
    { campo: "rfc_ambito", titulo: "RFC Local / Regional", alias: ["rfclocalregional", "localregional", "ambito", "ambitorfc", "tiporfc"] },
    { campo: "id_rfc_bi", titulo: "ID-RFC-BI", alias: ["idrfcbi", "rfcbi"] },
    { campo: "actividad", titulo: "Actividad", obligatoria: true, alias: ["actividad", "descripcion", "descripciondelcambio", "detalle"] },
    { campo: "clasificacion", titulo: "Clasificación", obligatoria: true, alias: ["clasificacion", "tipodecambio", "tipocambio"] },
    { campo: "etapa", titulo: "Etapa", alias: ["etapa"] },
    { campo: "fecha_sesion", titulo: "Fecha de sesión", alias: ["fechadesesion", "fechasesion", "fechacab", "fechadeaprobacionensesion"] },
    { campo: "fecha_ejecucion", titulo: "Fecha de ejecución", alias: ["fechadeejecucion", "fechaejecucion"] },
    { campo: "resultado", titulo: "Resultado", alias: ["resultado", "resultadodelaejecucion"] },
    { campo: "confirmacion", titulo: "Confirmación", alias: ["confirmacion", "confirmaciondelsolicitante"] },
    { campo: "firmadas", titulo: "Firmadas", alias: ["firmadas", "firmada", "firmas"] },
    { campo: "observaciones", titulo: "Observaciones", alias: ["observaciones", "observacion", "comentarios", "justificacion"] }
  ];

  // Encuentra la fila de títulos (la primera, entre las 10 primeras, que tenga columnas obligatorias)
  // y a qué columna del archivo corresponde cada campo.
  function mapearEncabezados(filas) {
    const obligatorias = COLUMNAS_IMPORTACION.filter((c) => c.obligatoria);
    let mejor = null;
    for (let i = 0; i < Math.min(10, filas.length); i++) {
      const titulos = (filas[i] || []).map(normalizarEncabezado);
      const indices = {};
      for (const col of COLUMNAS_IMPORTACION) {
        // primero el título exacto (p. ej. "idarea" no debe ganarle a "area")
        const libre = (k) => !Object.values(indices).includes(k);
        let j = titulos.indexOf(normalizarEncabezado(col.titulo));
        if (j < 0 || !libre(j)) j = titulos.findIndex((t, k) => t && col.alias.includes(t) && libre(k));
        if (j >= 0) indices[col.campo] = j;
      }
      const encontradas = obligatorias.filter((c) => c.campo in indices).length;
      if (!mejor || encontradas > mejor.encontradas) mejor = { fila: i, indices, encontradas };
      if (encontradas === obligatorias.length) break;
    }
    if (!mejor) return { filaTitulos: -1, indices: {}, faltantes: obligatorias.map((c) => c.titulo), ignoradas: [] };
    const usados = new Set(Object.values(mejor.indices));
    const ignoradas = (filas[mejor.fila] || []).filter((t, j) => String(t || "").trim() && !usados.has(j)).map((t) => String(t).trim());
    return {
      filaTitulos: mejor.fila,
      indices: mejor.indices,
      faltantes: obligatorias.filter((c) => !(c.campo in mejor.indices)).map((c) => c.titulo),
      ignoradas
    };
  }

  // Número de serie de Excel (días desde 1899-12-30) → "AAAA-MM-DD"
  function fechaDeSerieExcel(n) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(Number(n)) * 86400000);
    return d.getUTCFullYear() + "-" + dos(d.getUTCMonth() + 1) + "-" + dos(d.getUTCDate());
  }

  function fechaValida(a, m, d) {
    const f = new Date(a, m - 1, d);
    return f.getFullYear() === a && f.getMonth() === m - 1 && f.getDate() === d;
  }

  // Acepta 2026-12-01, 01/12/2026, 1-12-26, 2026/12/01 y números de serie de Excel.
  // Devuelve { valor: "AAAA-MM-DD" | null } o { error }.
  function interpretarFecha(v) {
    if (v === null || v === undefined || String(v).trim() === "") return { valor: null };
    if (typeof v === "number" || /^\d{5}(\.\d+)?$/.test(String(v).trim())) {
      const n = Number(v);
      if (n > 20000 && n < 80000) return { valor: fechaDeSerieExcel(n) };
      return { error: "«" + v + "» no es una fecha" };
    }
    const t = String(v).trim().split(/[ T]/)[0];
    let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t);
    let a, mes, d;
    if (m) { a = +m[1]; mes = +m[2]; d = +m[3]; }
    else if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(t))) {
      d = +m[1]; mes = +m[2]; a = +m[3]; if (a < 100) a += 2000; // día/mes/año, como se escribe en Honduras
    } else return { error: "«" + v + "» no es una fecha (usa DD/MM/AAAA)" };
    if (!fechaValida(a, mes, d)) return { error: "«" + v + "» no es una fecha válida" };
    return { valor: a + "-" + dos(mes) + "-" + dos(d) };
  }

  // Sí / No, x, 1 / 0, verdadero / falso. Vacío = No. Devuelve true, false o null (no se entiende).
  function interpretarSiNo(v) {
    if (v === true || v === false) return v;
    const t = normalizarEncabezado(v);
    if (!t || ["no", "n", "0", "false", "falso"].includes(t)) return false;
    if (["si", "s", "x", "1", "true", "verdadero", "ok"].includes(t)) return true;
    return null;
  }

  // Busca en un catálogo por nombre (o código) sin importar mayúsculas ni tildes
  function buscarEnCatalogo(lista, texto, campos) {
    const t = normalizarEncabezado(texto);
    if (!t) return null;
    return lista.find((x) => (campos || ["nombre"]).some((c) => normalizarEncabezado(x[c]) === t)) || null;
  }

  // Convierte una fila del archivo en los argumentos de registrar_cambio / avanzar_etapa y lista
  // sus problemas. cat = { areas, clasificaciones, resultados, ambitos } tal como vienen de la base.
  function prepararFilaImportada(fila, indices, cat, hoyIso) {
    const celda = (campo) => (campo in indices ? fila[indices[campo]] : undefined);
    const texto = (campo) => { const v = celda(campo); return v === null || v === undefined ? "" : String(v).trim(); };
    const errores = [];
    const fechas = {};
    for (const campo of ["fecha_ingreso", "fecha_sesion", "fecha_ejecucion"]) {
      const r = interpretarFecha(celda(campo));
      const titulo = COLUMNAS_IMPORTACION.find((c) => c.campo === campo).titulo;
      if (r.error) errores.push(titulo + ": " + r.error + ".");
      else if (r.valor && hoyIso && r.valor > hoyIso) errores.push(titulo + " no puede ser futura.");
      fechas[campo] = r.valor || null;
    }
    if (!fechas.fecha_ingreso && !errores.some((e) => e.startsWith("Fecha de ingreso"))) errores.push("Falta la fecha de ingreso.");

    const usuario = normalizarNombre(texto("usuario"));
    if (!usuario) errores.push("Falta el usuario.");
    const actividad = normalizarNombre(texto("actividad"));
    if (actividad.length < 10) errores.push("La actividad debe tener al menos 10 caracteres.");
    const observaciones = texto("observaciones");

    const area = buscarEnCatalogo(cat.areas || [], texto("area"), ["nombre", "codigo"]);
    if (!texto("area")) errores.push("Falta el área.");
    else if (!area || area.activa === false) errores.push("El área «" + texto("area") + "» no existe o está inactiva.");

    const clasif = buscarEnCatalogo(cat.clasificaciones || [], texto("clasificacion"));
    if (!texto("clasificacion")) errores.push("Falta la clasificación.");
    else if (!clasif) errores.push("La clasificación «" + texto("clasificacion") + "» no existe.");
    else if (clasif.requiere_justificacion && observaciones.length < 10) {
      errores.push("Un cambio «" + clasif.nombre + "» requiere justificación en Observaciones (mínimo 10 caracteres).");
    }

    const rfc = texto("rfc");
    let ambito = null;
    if (rfc) {
      ambito = buscarEnCatalogo(cat.ambitos || [], texto("rfc_ambito"));
      if (!ambito) errores.push("Indica si el RFC es Local o Regional.");
    }

    const confirmacion = interpretarSiNo(celda("confirmacion"));
    const firmadas = interpretarSiNo(celda("firmadas"));
    if (confirmacion === null) errores.push("Confirmación: usa Sí o No.");
    if (firmadas === null) errores.push("Firmadas: usa Sí o No.");

    // Etapa: se deduce de las fechas; si el archivo trae la columna, debe coincidir.
    let resultado = null;
    const textoResultado = texto("resultado");
    if (textoResultado && normalizarEncabezado(textoResultado) !== "pendiente") {
      resultado = buscarEnCatalogo(cat.resultados || [], textoResultado);
      if (!resultado || !RESULTADOS_FINALES.includes(resultado.nombre)) {
        errores.push("El resultado «" + textoResultado + "» no es válido: usa Exitoso, Fallido o Revertido.");
        resultado = null;
      }
    }
    if (fechas.fecha_sesion && fechas.fecha_ingreso && fechas.fecha_sesion < fechas.fecha_ingreso) {
      errores.push("La fecha de sesión no puede ser anterior a la fecha de ingreso.");
    }
    if (fechas.fecha_ejecucion) {
      if (!fechas.fecha_sesion) errores.push("Para registrar la ejecución falta la fecha de sesión.");
      else if (fechas.fecha_ejecucion < fechas.fecha_sesion) errores.push("La fecha de ejecución no puede ser anterior a la fecha de sesión.");
      if (!resultado && !errores.some((e) => e.startsWith("El resultado"))) errores.push("Un cambio ejecutado debe tener resultado: Exitoso, Fallido o Revertido.");
    } else if (resultado) {
      errores.push("El resultado «" + resultado.nombre + "» necesita la fecha de ejecución.");
    }
    if (resultado && resultadoPideObservaciones(resultado.nombre) && observaciones.length < 10) {
      errores.push("Si el cambio fue " + resultado.nombre.toLowerCase() + " explica qué pasó en Observaciones (mínimo 10 caracteres).");
    }
    const etapa = fechas.fecha_ejecucion ? "Ejecutado" : fechas.fecha_sesion ? "Aprobado en sesión" : "Registrado";
    const etapaArchivo = texto("etapa");
    if (etapaArchivo && normalizarEncabezado(etapaArchivo) !== normalizarEncabezado(etapa)) {
      errores.push("La etapa «" + etapaArchivo + "» no coincide con las fechas (corresponde «" + etapa + "»).");
    }

    return {
      errores,
      etapa,
      resumen: { fecha: fechas.fecha_ingreso, usuario, area: area ? area.nombre : texto("area"), codigo: rfc || texto("id_solicitud"), actividad },
      registro: {
        p_fecha_ingreso: fechas.fecha_ingreso,
        p_codigo_empleado: normalizarCodigoEmpleado(texto("codigo_empleado")),
        p_usuario: usuario,
        p_area_id: area ? area.id : null,
        p_id_solicitud: texto("id_solicitud"),
        p_rfc: rfc,
        p_ambito_id: ambito ? ambito.id : null,
        p_id_rfc_bi: texto("id_rfc_bi"),
        p_actividad: actividad,
        p_clasificacion_id: clasif ? clasif.id : null,
        p_confirmacion: false,
        p_firmadas: !!firmadas,
        p_observaciones: observaciones
      },
      sesion: fechas.fecha_sesion,
      ejecucion: fechas.fecha_ejecucion ? { fecha: fechas.fecha_ejecucion, resultadoId: resultado && resultado.id, confirmacion: !!confirmacion } : null,
      clave: [fechas.fecha_ingreso, normalizarEncabezado(rfc || texto("id_solicitud")), normalizarEncabezado(actividad)].join("|")
    };
  }

  // Revisa todas las filas: quita las vacías, marca duplicadas dentro del archivo.
  function prepararImportacion(filas, cat, hoyIso) {
    const mapa = mapearEncabezados(filas);
    if (mapa.faltantes.length) return { mapa, filas: [] };
    const vistas = new Map();
    const lista = [];
    for (let i = mapa.filaTitulos + 1; i < filas.length; i++) {
      const fila = filas[i] || [];
      if (!fila.some((v) => v !== null && v !== undefined && String(v).trim() !== "")) continue;
      const p = prepararFilaImportada(fila, mapa.indices, cat, hoyIso);
      p.numero = i + 1; // número de fila como lo ve Excel
      if (vistas.has(p.clave)) p.errores.push("Repetida: es igual a la fila " + vistas.get(p.clave) + ".");
      else vistas.set(p.clave, p.numero);
      lista.push(p);
    }
    return { mapa, filas: lista };
  }

  // Letras de columna de Excel → índice desde 0 ("A" → 0, "AB" → 27)
  function indiceColumna(ref) {
    const letras = /^[A-Z]+/.exec(String(ref || "").toUpperCase());
    if (!letras) return -1;
    let n = 0;
    for (const c of letras[0]) n = n * 26 + (c.charCodeAt(0) - 64);
    return n - 1;
  }

  // CSV → filas. Detecta «,» o «;» (Excel en español suele guardar con «;») y respeta comillas.
  function leerCsv(texto) {
    const t = String(texto || "").replace(/^﻿/, "");
    const primera = t.split(/\r?\n/, 1)[0] || "";
    const sep = (primera.match(/;/g) || []).length > (primera.match(/,/g) || []).length ? ";" : ",";
    const filas = [];
    let fila = [], campo = "", comillas = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (comillas) {
        if (c === '"' && t[i + 1] === '"') { campo += '"'; i++; }
        else if (c === '"') comillas = false;
        else campo += c;
      } else if (c === '"') comillas = true;
      else if (c === sep) { fila.push(campo); campo = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && t[i + 1] === "\n") i++;
        fila.push(campo); filas.push(fila); fila = []; campo = "";
      } else campo += c;
    }
    if (campo !== "" || fila.length) { fila.push(campo); filas.push(fila); }
    return filas;
  }

  // ---- Panel de administración (semana 9 · Panel.html) ----
  // Métrica clave: tasa de éxito = cambios con resultado «Exitoso» / cambios ejecutados con resultado final.
  // Embudo principal: Registrado → Aprobado en sesión → Ejecutado → Exitoso.
  const LIMITE_PANEL = 5000;
  const COLUMNAS_PANEL = "id,fecha_ingreso,area,etapa,resultado,fecha_sesion,fecha_ejecucion,estado,clasificacion,actividad";

  function rutaPanel(desde, hasta) {
    let r = "v_cambios_detalle?select=" + COLUMNAS_PANEL;
    if (desde) r += "&fecha_ingreso=gte." + encodeURIComponent(desde);
    if (hasta) r += "&fecha_ingreso=lte." + encodeURIComponent(hasta);
    return r + "&order=fecha_ingreso.asc&limit=" + LIMITE_PANEL;
  }

  const llegoA = (fila, paso) => {
    const i = ETAPAS.indexOf(fila.etapa);
    if (paso === "Exitoso") return fila.etapa === "Ejecutado" && fila.resultado === "Exitoso";
    return i >= ETAPAS.indexOf(paso);
  };

  function embudoCambios(filas) {
    const lista = filas || [];
    const pasos = ["Registrado", "Aprobado en sesión", "Ejecutado", "Exitoso"];
    let anterior = null;
    return pasos.map((paso) => {
      const cantidad = lista.filter((f) => llegoA(f, paso)).length;
      const r = {
        paso, cantidad,
        delTotal: porcentaje(cantidad, lista.length),
        delAnterior: anterior === null ? null : porcentaje(cantidad, anterior)
      };
      anterior = cantidad;
      return r;
    });
  }

  // Días entre dos fechas ISO (aaaa-mm-dd), sin zona horaria
  function diasEntre(a, b) {
    if (!a || !b) return null;
    const ms = Date.UTC(...b.slice(0, 10).split("-").map((n, i) => Number(n) - (i === 1 ? 1 : 0))) -
               Date.UTC(...a.slice(0, 10).split("-").map((n, i) => Number(n) - (i === 1 ? 1 : 0)));
    return Math.round(ms / 86400000);
  }

  function metricasPanel(filas) {
    const lista = filas || [];
    const finales = lista.filter((f) => f.etapa === "Ejecutado" && RESULTADOS_FINALES.includes(f.resultado));
    const exitosos = finales.filter((f) => f.resultado === "Exitoso").length;
    const dias = lista.filter((f) => f.etapa === "Ejecutado")
      .map((f) => diasEntre(f.fecha_ingreso, f.fecha_ejecucion))
      .filter((d) => d !== null && d >= 0);
    return {
      total: lista.length,
      ejecutados: finales.length,
      exitosos,
      fallidos: finales.filter((f) => f.resultado === "Fallido").length,
      revertidos: finales.filter((f) => f.resultado === "Revertido").length,
      tasaExito: porcentaje(exitosos, finales.length),
      enProceso: lista.filter((f) => f.etapa !== "Ejecutado").length,
      diasPromedio: dias.length ? Math.round((dias.reduce((a, d) => a + d, 0) / dias.length) * 10) / 10 : null
    };
  }

  function porAreaPanel(filas) {
    const mapa = new Map();
    for (const f of filas || []) {
      const k = f.area || "Sin área";
      if (!mapa.has(k)) mapa.set(k, []);
      mapa.get(k).push(f);
    }
    return [...mapa.entries()]
      .map(([area, lista]) => Object.assign({ area }, metricasPanel(lista)))
      .sort((a, b) => b.total - a.total || a.area.localeCompare(b.area, "es"));
  }

  // Celda CSV segura: comillas dobles y sin fórmulas (=, +, -, @ al inicio se neutralizan para Excel)
  function celdaCsv(valor, sep) {
    let t = valor == null ? "" : String(valor);
    if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
    return /["\n\r]/.test(t) || t.includes(sep || ",") ? '"' + t.replace(/"/g, '""') + '"' : t;
  }

  function reportePanelCsv(filas, desde, hasta, sep) {
    const s = sep || ",";
    const linea = (valores) => valores.map((v) => celdaCsv(v, s)).join(s);
    const m = metricasPanel(filas);
    const out = [
      linea(["Reporte del panel · ChangePlanner TI"]),
      linea(["Período", (desde || "inicio") + " a " + (hasta || "hoy")]),
      "",
      linea(["Métrica clave", "Valor"]),
      linea(["Cambios registrados", m.total]),
      linea(["Ejecutados con resultado", m.ejecutados]),
      linea(["Exitosos", m.exitosos]),
      linea(["Tasa de éxito (%)", m.tasaExito == null ? "" : m.tasaExito]),
      linea(["Días promedio de registro a ejecución", m.diasPromedio == null ? "" : m.diasPromedio]),
      "",
      linea(["Embudo", "Cantidad", "% del total", "% del paso anterior"]),
      ...embudoCambios(filas).map((p) => linea([p.paso, p.cantidad, p.delTotal == null ? "" : p.delTotal, p.delAnterior == null ? "" : p.delAnterior])),
      "",
      linea(["Área", "Registrados", "Ejecutados", "Exitosos", "Tasa de éxito (%)"]),
      ...porAreaPanel(filas).map((a) => linea([a.area, a.total, a.ejecutados, a.exitosos, a.tasaExito == null ? "" : a.tasaExito])),
      "",
      linea(["ID", "Fecha de ingreso", "Área", "Etapa", "Resultado", "Fecha de sesión", "Fecha de ejecución", "Aprobación semanal", "Clasificación", "Actividad"]),
      ...(filas || []).map((f) => linea([f.id, f.fecha_ingreso, f.area, f.etapa, f.resultado, f.fecha_sesion, f.fecha_ejecucion, f.estado, f.clasificacion, f.actividad]))
    ];
    return out.join("\r\n");
  }

  const archivoReportePanel = (desde, hasta) => "reporte-panel_" + (desde || "inicio") + "_" + (hasta || "hoy") + ".csv";

  // ---- Integración externa: feriados (API pública Nager.Date, js/feriados.js) ----
  const NOMBRES_FERIADOS = {
    "New Year's Day": "Año Nuevo", "Maundy Thursday": "Jueves Santo", "Holy Thursday": "Jueves Santo",
    "Good Friday": "Viernes Santo", "Holy Saturday": "Sábado Santo", "America's Day": "Día de las Américas",
    "Labour Day": "Día del Trabajo", "Independence Day": "Día de la Independencia",
    "Francisco Morazán's Day/Soldier's Day": "Día de Francisco Morazán", "Columbus Day": "Día de la Raza",
    "Army Day": "Día de las Fuerzas Armadas", "Christmas Day": "Navidad"
  };

  // Deja solo lo que la app necesita y descarta datos mal formados (la respuesta viene de un tercero)
  function normalizarFeriados(datos) {
    if (!Array.isArray(datos)) return [];
    return datos
      .filter((f) => f && typeof f.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(f.date))
      .map((f) => {
        const original = String(f.localName || f.name || "Feriado").slice(0, 80);
        return { fecha: f.date, nombre: NOMBRES_FERIADOS[original] || NOMBRES_FERIADOS[f.name] || original };
      });
  }
  const feriadoEn = (feriados, fecha) => (feriados || []).find((f) => f.fecha === fecha) || null;
  const feriadosEntre = (feriados, desde, hasta) =>
    (feriados || []).filter((f) => f.fecha >= desde && f.fecha <= hasta).sort((a, b) => a.fecha.localeCompare(b.fecha));

  // ---- Notificaciones (semana 9 · js/notificaciones.js) ----
  // Cambios aprobados en sesión cuya fecha de sesión ya pasó y siguen sin ejecutarse.
  function notificacionesPendientes(rol, datos, hoy) {
    const d = datos || {};
    const lista = [];
    if (rol === "Administrador") {
      const atrasados = (d.cambios || []).filter((c) => c.etapa === "Aprobado en sesión" && c.fecha_sesion && c.fecha_sesion < hoy);
      if (atrasados.length) lista.push({
        id: "atrasados", tipo: "aviso", href: "CambiosRegistrados.html", titulo: "Cambios sin ejecutar", cantidad: atrasados.length,
        texto: atrasados.length + (atrasados.length === 1 ? " cambio aprobado sigue sin ejecutarse" : " cambios aprobados siguen sin ejecutarse")
      });
      const sinAprobar = (d.cambios || []).filter((c) => c.etapa === "Registrado").length;
      if (sinAprobar) lista.push({
        id: "registrados", tipo: "info", href: "CambiosRegistrados.html", titulo: "Por aprobar en sesión", cantidad: sinAprobar,
        texto: sinAprobar + (sinAprobar === 1 ? " cambio espera aprobación en sesión" : " cambios esperan aprobación en sesión")
      });
    }
    if (rol === "Administrador" || rol === "Aprobador") {
      // Semana ya terminada, todavía abierta y con cambios: gerencia debe aprobarla o rechazarla
      const semanas = (d.semanas || []).filter((s) => s.estado_semana === "Abierta" && s.fecha_fin && s.fecha_fin < hoy && (s.total_cambios || 0) > 0);
      if (semanas.length) lista.push({
        id: "semanas", tipo: "info", href: "CambiosSemanal.html", titulo: "Aprobación semanal", cantidad: semanas.length,
        texto: semanas.length + (semanas.length === 1 ? " semana con cambios está por aprobar" : " semanas con cambios están por aprobar")
      });
    }
    if (d.feriado) lista.push({
      id: "feriado-" + d.feriado.fecha, tipo: "feriado", href: null, titulo: "Próximo feriado", cantidad: 1, fecha: d.feriado.fecha,
      texto: d.feriado.nombre + " (" + d.feriado.fecha + "). Evita programar cambios ese día."
    });
    return lista;
  }

  // Hora de la tarjeta (estilo iOS): los avisos de cambios son de hoy; el feriado dice cuánto falta.
  function cuandoAviso(aviso, hoy) {
    if (!aviso || !aviso.fecha) return "hoy";
    const n = diasEntre(hoy, aviso.fecha);
    if (n === null) return "";
    if (n <= 0) return "hoy";
    if (n === 1) return "mañana";
    return "en " + n + " días";
  }

  // ---- Exportar Cambios registrados a Excel (js/escritor-excel.js) ----
  // Encabezado + una fila por cambio con TODAS las columnas (no solo las visibles en la tabla).
  // Sí/No para las marcas; números y fechas AAAA-MM-DD quedan tal cual para que Excel los trate como tales.
  function filasExportarCambios(filas, columnas) {
    const cols = columnas || [];
    const encabezado = ["N.º", ...cols.map((c) => c.titulo)];
    const cuerpo = (filas || []).map((f) => [
      f.id === undefined || f.id === null ? "" : Number(f.id),
      ...cols.map((c) => {
        const v = f[c.campo];
        if (v === null || v === undefined) return "";
        if (typeof v === "boolean") return v ? "Sí" : "No";
        if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v)) return v.slice(0, 10);
        return v;
      })
    ]);
    return [encabezado, ...cuerpo];
  }
  // cambios-registrados_2026-12-15.xlsx · con semana filtrada: cambios-registrados_2026-S51_2026-12-15.xlsx
  function archivoExportarCambios(filtros, hoy) {
    const f = filtros || {};
    const semana = f.semana ? "_" + f.semana.anio + "-S" + String(f.semana.semana).padStart(2, "0") : "";
    return "cambios-registrados" + semana + "_" + (hoy || "hoy") + ".xlsx";
  }

  // ---- Sin conexión (aviso de hielo, js/auth.js) ----
  // ¿El error es por falta de red y no por permisos o datos? fetch() lanza TypeError («Failed to fetch» en
  // Chrome, «Load failed» en Safari, «NetworkError…» en Firefox) cuando no llega al servidor.
  const MENSAJE_SIN_CONEXION = "No hay conexión con el servidor. Revisa tu internet e intenta de nuevo.";
  function esErrorDeRed(err, enLinea) {
    if (!err) return false;
    if (err.sinConexion === true || enLinea === false) return true;
    return err.name === "TypeError" && /fetch|network|load failed|conexi/i.test(String(err.message || ""));
  }
  const SEGUNDOS_REINTENTO = 10;
  const textoReintento = (segundos) => (segundos > 0 ? "Reintento automático en " + segundos + " s" : "Reintentando…");

  // ---- Aprobación semanal en MCI (semana 10) ----
  // La decide el Aprobador con aprobar_semana (migración 13), que vuelve a comprobarlo todo en el servidor.
  const LIMITE_SEMANAS_APROBACION = 8;

  // Cambios que no están en Ejecutado, por semana: { "2026-51": 2 } (filas de v_cambios_detalle)
  function contarSinEjecutar(filas) {
    const r = {};
    for (const f of filas || []) {
      if (f.semana_anio == null || f.semana_num == null) continue;
      const k = f.semana_anio + "-" + f.semana_num;
      r[k] = (r[k] || 0) + 1;
    }
    return r;
  }

  // Filas de la tabla «Aprobación semanal»: semanas con cambios, la más reciente primero.
  function semanasAprobacion(filas, sinEjecutar, maximo) {
    return (filas || [])
      .filter((f) => (f.total_cambios || 0) > 0)
      .sort((a, b) => b.anio - a.anio || b.semana - a.semana)
      .slice(0, maximo || LIMITE_SEMANAS_APROBACION)
      .map((f) => {
        const pendientes = (sinEjecutar && sinEjecutar[f.anio + "-" + f.semana]) || 0;
        const estado = f.estado_semana || "Abierta";
        const aprobada = estado === "Aprobada";
        let motivo = "";
        if (aprobada) motivo = "La semana ya está aprobada; sus cambios no se pueden modificar.";
        else if (pendientes) motivo = pendientes + (pendientes === 1 ? " cambio aún no está ejecutado" : " cambios aún no están ejecutados") + ": para aprobar, todos deben estar en Ejecutado.";
        return {
          anio: f.anio, semana: f.semana, etiqueta: valorSemana(f),
          desde: f.fecha_inicio || "", hasta: f.fecha_fin || "",
          total: f.total_cambios || 0, sinEjecutar: pendientes, estado,
          aprobadoPor: f.aprobado_por || "", fechaAprobacion: f.fecha_aprobacion || "",
          puedeAprobar: !aprobada && pendientes === 0,
          puedeRechazar: !aprobada,
          motivo
        };
      });
  }

  // Lo mismo que exige aprobar_semana, para avisar antes de enviar. Devuelve el error o "".
  function validarDecisionSemana(decision, fecha, comentarios, hoy) {
    if (decision !== "Aprobada" && decision !== "Rechazada") return "La decisión debe ser Aprobada o Rechazada.";
    if (!fecha) return "La fecha de la decisión es obligatoria.";
    if (hoy && fecha > hoy) return "La fecha de la decisión no puede ser futura.";
    if (decision === "Rechazada" && String(comentarios || "").trim().length < 5) {
      return "Para rechazar una semana escribe un comentario (mínimo 5 caracteres).";
    }
    return "";
  }

  return {
    MENSAJE_SIN_CONEXION, esErrorDeRed, SEGUNDOS_REINTENTO, textoReintento,
    LIMITE_PANEL, rutaPanel, embudoCambios, diasEntre, metricasPanel, porAreaPanel, celdaCsv, reportePanelCsv, archivoReportePanel,
    normalizarFeriados, feriadoEn, feriadosEntre, notificacionesPendientes, cuandoAviso,
    filasExportarCambios, archivoExportarCambios,
    IMPORTAR_MAX_FILAS, IMPORTAR_TAMANO_MAX, COLUMNAS_IMPORTACION, normalizarEncabezado, mapearEncabezados,
    fechaDeSerieExcel, interpretarFecha, interpretarSiNo, buscarEnCatalogo, prepararFilaImportada, prepararImportacion,
    indiceColumna, leerCsv,
    MENSAJES_RESTRICCION, traducirError,
    fechaIso, semanaIso, valorSemana, parseSemana,
    LIMITE_CAMBIOS, limpiarTexto, contieneEnAlguna, hayFiltros, rutaConsulta, textoSinResultados, textoConteo,
    LIMITE_CONSULTA, rutaConsultaRegistro, motivoNoModificable, valoresDesdeCambio,
    INACTIVIDAD, estadoInactividad, cuentaRegresiva, iniciales,
    DOMINIO_LOCAL, PANTALLAS, correoDeIngreso, esCorreoLocal, normalizarUsuarioLocal, validarUsuarioLocal,
    validarContrasenaLocal, puedeUsar, primeraPagina, resumenPantallas,
    necesitaEstatus, rutaMci, semanaDe, tituloMci, pivoteMci, escalaMci, archivoMci,
    LIMITE_SEMANAS_APROBACION, contarSinEjecutar, semanasAprobacion, validarDecisionSemana,
    ETAPAS, siguienteEtapa, resultadoPideObservaciones,
    MENSAJE_EMPLEADO_NUEVO, normalizarCodigoEmpleado, interpretarEmpleado,
    normalizarNomenclatura, validarArea, validarEjecutor, filtrarEjecutores,
    textoCelda,
    RESULTADOS_FINALES, porcentaje, resumenTablero, sumarPor, serieSemanal, cambiosPorDia, diasDelMes,
    ADJUNTO_TAMANO_MAX, ADJUNTO_MAX_POR_CAMBIO, ADJUNTO_EXTENSIONES, extensionArchivo, validarArchivo, textoTamano,
    LIMITE_AUDITORIA, rutaAuditoria, camposCambiados
  };
});
