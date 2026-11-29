// RegistrarCambio.html · Registrar cambio (flujo central 1: llama a registrar_cambio en la base real)
// Solo Administrador. La base lo vuelve a comprobar (trigger cambios_permisos).
// Semana 5: el registro es la etapa 1; el resultado queda Pendiente y se documenta después (avanzar_etapa).
(function () {
  "use strict";
  const { listar, rpc, hoy, mostrarMensaje } = window.CP;
  const L = window.LOGICA;

  const form = document.getElementById("form-cambio");
  const msg = document.getElementById("mensaje");
  const boton = form.querySelector('button[type="submit"]');
  const el = form.elements;

  let areas = [];
  let clasificaciones = [];
  let idPendiente = null;

  function llenar(select, filas, placeholder, nombreDefecto) {
    select.replaceChildren();
    if (placeholder) {
      const o = document.createElement("option");
      o.value = "";
      o.textContent = placeholder;
      select.append(o);
    }
    for (const f of filas) {
      const o = document.createElement("option");
      o.value = f.id;
      o.textContent = f.nombre;
      if (nombreDefecto && f.nombre === nombreDefecto) o.defaultSelected = true;
      select.append(o);
    }
  }

  function aplicarPorDefecto() {
    el.fechaIngreso.value = hoy();
    el.fechaIngreso.max = hoy();
    actualizarIdArea();
    actualizarRequisitoObservaciones();
  }

  function actualizarIdArea() {
    const a = areas.find((x) => String(x.id) === el.area.value);
    el.idArea.value = a ? a.codigo : "";
  }

  function actualizarRequisitoObservaciones() {
    const c = clasificaciones.find((x) => String(x.id) === el.clasificacion.value);
    const requerida = !!(c && c.requiere_justificacion);
    el.observaciones.required = requerida;
    el.observaciones.minLength = requerida ? 10 : 0;
    document.getElementById("ayuda-observaciones").hidden = !requerida;
  }

  async function cargarCatalogos() {
    mostrarMensaje(msg, "Cargando catálogos…", "info");
    try {
      const [a, c, r, am] = await Promise.all([
        listar("areas?select=id,codigo,nombre&activa=eq.true&order=nombre"),
        listar("clasificaciones?select=id,nombre,requiere_justificacion&order=id"),
        listar("resultados_cambio?select=id,nombre&order=id"),
        listar("ambitos_rfc?select=id,nombre&order=id")
      ]);
      areas = a;
      clasificaciones = c;
      llenar(el.area, a, "Selecciona un área…");
      llenar(el.clasificacion, c, "Selecciona una clasificación…");
      const pendiente = r.find((x) => x.nombre === "Pendiente");
      if (!pendiente) throw new Error("Falta el resultado «Pendiente» en el catálogo de resultados.");
      idPendiente = pendiente.id;
      llenar(el.rfcTipo, am);
      aplicarPorDefecto();
      msg.hidden = true;
      boton.disabled = false;
    } catch (e) {
      mostrarMensaje(msg, e.message, "error");
      boton.disabled = true;
    }
  }

  const numeroOnulo = (v) => (v ? Number(v) : null);

  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    boton.disabled = true;
    mostrarMensaje(msg, "Guardando…", "info");
    try {
      const id = await rpc("registrar_cambio", {
        p_fecha_ingreso: el.fechaIngreso.value,
        p_codigo_empleado: el.codigoEmpleado.value,
        p_usuario: el.usuario.value,
        p_area_id: numeroOnulo(el.area.value),
        p_id_solicitud: el.idSolicitud.value,
        p_rfc: el.rfc.value,
        p_ambito_id: numeroOnulo(el.rfcTipo.value),
        p_id_rfc_bi: el.idRfcBi.value,
        p_actividad: el.actividad.value,
        p_clasificacion_id: numeroOnulo(el.clasificacion.value),
        p_resultado_id: idPendiente,
        p_confirmacion: false,
        p_firmadas: false,
        p_observaciones: el.observaciones.value
      });
      form.reset();
      aplicarPorDefecto();
      mostrarMensaje(msg, "Cambio #" + id + " registrado en la etapa 1. Cuando se apruebe en sesión, actualiza su etapa en Cambios registrados.", "ok");
    } catch (e) {
      mostrarMensaje(msg, e.message, "error");
    } finally {
      boton.disabled = false;
    }
  });

  // ---- Semana 7 (H3): el código de empleado completa usuario y área ----
  // La consulta la resuelve la función buscar_empleado en el servidor (exige Administrador);
  // los campos siguen editables por si hay que corregir algo antes de guardar.
  const ayudaEmpleado = document.getElementById("ayuda-empleado");
  const AYUDA_EMPLEADO = ayudaEmpleado.textContent;
  let busquedaEmpleado = 0;

  async function completarDesdeCodigo() {
    const numero = ++busquedaEmpleado;
    const codigo = L.normalizarCodigoEmpleado(el.codigoEmpleado.value);
    if (!codigo) {
      ayudaEmpleado.textContent = AYUDA_EMPLEADO;
      ayudaEmpleado.className = "ayuda";
      return;
    }
    ayudaEmpleado.textContent = "Buscando empleado…";
    ayudaEmpleado.className = "ayuda";
    try {
      const filas = await rpc("buscar_empleado", { p_codigo: codigo });
      if (numero !== busquedaEmpleado) return; // el usuario ya escribió otro código
      const r = L.interpretarEmpleado(codigo, filas);
      if (r.estado === "encontrado") {
        el.codigoEmpleado.value = r.codigo; // tal como está guardado (registrar_cambio lo compara exacto)
        el.usuario.value = r.usuario;
        el.area.value = r.areaId ? String(r.areaId) : "";
        actualizarIdArea();
      }
      ayudaEmpleado.textContent = r.mensaje;
      ayudaEmpleado.className = "ayuda " + (r.estado === "encontrado" ? "ayuda-ok" : "ayuda-aviso");
    } catch (e) {
      if (numero !== busquedaEmpleado) return;
      ayudaEmpleado.textContent = "No se pudo buscar el empleado (" + e.message + "). Completa usuario y área a mano.";
      ayudaEmpleado.className = "ayuda ayuda-aviso";
    }
  }

  el.codigoEmpleado.addEventListener("change", completarDesdeCodigo);
  form.addEventListener("reset", () => {
    busquedaEmpleado++;
    ayudaEmpleado.textContent = AYUDA_EMPLEADO;
    ayudaEmpleado.className = "ayuda";
  });

  el.area.addEventListener("change", actualizarIdArea);
  el.clasificacion.addEventListener("change", actualizarRequisitoObservaciones);

  boton.disabled = true;
  window.AUTH.proteger(["Administrador"]).then((perfil) => { if (perfil) cargarCatalogos(); });
})();
