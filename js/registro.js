// RegistrarCambio.html · Registrar cambio (flujo central 1: llama a registrar_cambio en la base real)
// Solo Administrador. La base lo vuelve a comprobar (trigger cambios_permisos).
// Semana 5: el registro es la etapa 1; el resultado queda Pendiente y se documenta después (avanzar_etapa).
// Semana 9: «Consultar o modificar» carga un cambio ya ingresado en el mismo formulario y lo guarda con
// modificar_registro_cambio (migración 12). Un cambio de una semana aprobada no se puede modificar.
(function () {
  "use strict";
  const { listar, rpc, hoy, mostrarMensaje } = window.CP;
  const L = window.LOGICA;

  const form = document.getElementById("form-cambio");
  const msg = document.getElementById("mensaje");
  const boton = form.querySelector('button[type="submit"]');
  const el = form.elements;

  let areas = [];        // todas, también las inactivas (para mostrar el área de un cambio antiguo)
  let ambitos = [];
  let clasificaciones = [];
  let estatus = [];      // catálogo Estatus RFC (migración 14), para la pestaña MCI
  let idPendiente = null;
  let cambioEnEdicion = null; // fila de v_cambios_detalle que se está modificando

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

  const areasActivas = () => areas.filter((a) => a.activa !== false);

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
      const [a, c, r, am, er] = await Promise.all([
        listar("areas?select=id,codigo,nombre,activa&order=nombre"),
        listar("clasificaciones?select=id,nombre,requiere_justificacion&order=id"),
        listar("resultados_cambio?select=id,nombre&order=id"),
        listar("ambitos_rfc?select=id,nombre&order=id"),
        listar("estatus_rfc?select=id,nombre&activo=eq.true&order=orden")
      ]);
      areas = a;
      ambitos = am;
      clasificaciones = c;
      llenar(el.area, areasActivas(), "Selecciona un área…");
      llenar(el.clasificacion, c, "Selecciona una clasificación…");
      const pendiente = r.find((x) => x.nombre === "Pendiente");
      if (!pendiente) throw new Error("Falta el resultado «Pendiente» en el catálogo de resultados.");
      idPendiente = pendiente.id;
      llenar(el.rfcTipo, am);
      estatus = er;
      llenar(el.estatusRfc, er, "Selecciona un estatus…", "En Curso");
      aplicarPorDefecto();
      msg.hidden = true;
      boton.disabled = false;
      btnConsultar.disabled = false;
    } catch (e) {
      mostrarMensaje(msg, e.message, "error");
      boton.disabled = true;
    }
  }

  const numeroOnulo = (v) => (v ? Number(v) : null);

  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (cambioEnEdicion) return guardarModificacion();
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
      // Un cambio nuevo queda «En Curso»; si se eligió otro estatus, se guarda enseguida
      if (el.estatusRfc.value && L.necesitaEstatus(el.estatusRfc.value, estatus, null)) {
        await rpc("cambiar_estatus_rfc", { p_id: id, p_estatus_id: Number(el.estatusRfc.value) });
      }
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
  const cajaAyuda = document.getElementById("caja-ayuda-empleado");
  let temporizadorAyuda = 0;
  // El ícono cambia de color según el resultado y la burbuja se abre unos segundos para que se lea
  function ayudaEstado(estado, abrir) {
    cajaAyuda.classList.remove("ayuda-ok", "ayuda-aviso", "abierta");
    if (estado) cajaAyuda.classList.add("ayuda-" + estado);
    clearTimeout(temporizadorAyuda);
    if (abrir) {
      cajaAyuda.classList.add("abierta");
      temporizadorAyuda = setTimeout(() => cajaAyuda.classList.remove("abierta"), 4500);
    }
  }
  let busquedaEmpleado = 0;

  async function completarDesdeCodigo() {
    const numero = ++busquedaEmpleado;
    const codigo = L.normalizarCodigoEmpleado(el.codigoEmpleado.value);
    if (!codigo) {
      ayudaEmpleado.textContent = AYUDA_EMPLEADO;
      ayudaEstado("");
      return;
    }
    ayudaEmpleado.textContent = "Buscando empleado…";
    ayudaEstado("");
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
      ayudaEstado(r.estado === "encontrado" ? "ok" : "aviso", true);
    } catch (e) {
      if (numero !== busquedaEmpleado) return;
      ayudaEmpleado.textContent = "No se pudo buscar el empleado (" + e.message + "). Completa usuario y área a mano.";
      ayudaEstado("aviso", true);
    }
  }

  el.codigoEmpleado.addEventListener("change", completarDesdeCodigo);
  form.addEventListener("reset", () => {
    busquedaEmpleado++;
    ayudaEmpleado.textContent = AYUDA_EMPLEADO;
    ayudaEstado("");
  });

  // ---- Semana 9: consultar un cambio ingresado y modificarlo ----
  const formConsulta = document.getElementById("form-consulta");
  const inputConsulta = document.getElementById("consulta-texto");
  const btnConsultar = document.getElementById("btn-consultar");
  const estadoConsulta = document.getElementById("consulta-estado");
  const listaConsulta = document.getElementById("consulta-resultados");
  const flotante = document.getElementById("consulta-flotante");
  const cajaConsulta = flotante.parentElement;
  const abrirResultados = () => { flotante.hidden = false; };
  const cerrarResultados = () => { flotante.hidden = true; };
  const avisoEdicion = document.getElementById("modo-edicion");
  const tituloEdicion = document.getElementById("modo-edicion-titulo");
  const detalleEdicion = document.getElementById("modo-edicion-detalle");
  const TEXTO_BOTON = boton.textContent;

  function nodo(tag, clase, texto) {
    const n = document.createElement(tag);
    if (clase) n.className = clase;
    if (texto != null) n.textContent = texto;
    return n;
  }
  const claseDe = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]+/g, "-");
  const fechaCorta = (iso) => {
    if (!iso) return "—";
    const [a, m, d] = String(iso).split("-").map(Number);
    return new Date(a, m - 1, d).toLocaleDateString("es-HN", { day: "2-digit", month: "short", year: "numeric" });
  };

  function avisarConsulta(texto, tipo) {
    estadoConsulta.textContent = texto;
    estadoConsulta.className = "ayuda" + (tipo ? " ayuda-" + tipo : "");
    estadoConsulta.hidden = !texto;
    if (texto) abrirResultados();
  }

  function pintarResultados(filas) {
    listaConsulta.replaceChildren();
    for (const f of filas) {
      const li = nodo("li", "consulta-resultado");
      const datos = nodo("div", "consulta-datos");
      const titulo = nodo("strong", null, "#" + f.id + " · " + (f.usuario || "—") + " · " + fechaCorta(f.fecha_ingreso));
      const codigos = [f.rfc, f.id_solicitud, f.id_rfc_bi].filter(Boolean).join(" · ");
      const resumen = nodo("small", null, (codigos ? codigos + " — " : "") + (f.actividad || ""));
      resumen.title = f.actividad || "";
      const meta = nodo("div", "consulta-meta");
      meta.append(
        nodo("span", "insignia", f.etapa || "Registrado"),
        nodo("span", "insignia estado-" + claseDe(f.estado), f.estado || "—"),
        nodo("span", "insignia", f.area || "—")
      );
      datos.append(titulo, resumen, meta);
      li.append(datos);

      const motivo = L.motivoNoModificable(f);
      if (motivo) {
        const candado = nodo("span", "insignia bloqueado", "Aprobado: no editable");
        candado.title = motivo;
        li.append(candado);
      } else {
        const b = nodo("button", "btn-secundario btn-modificar", "Modificar");
        b.type = "button";
        b.setAttribute("aria-label", "Modificar el cambio #" + f.id);
        b.addEventListener("click", () => { cerrarResultados(); cargarParaModificar(f); });
        li.append(b);
      }
      listaConsulta.append(li);
    }
    listaConsulta.hidden = !filas.length;
  }

  async function consultar(ev) {
    ev.preventDefault();
    const ruta = L.rutaConsultaRegistro(inputConsulta.value);
    if (!ruta) {
      avisarConsulta("Escribe el número del cambio (#1042), un código o un usuario.", "aviso");
      pintarResultados([]);
      inputConsulta.focus();
      return;
    }
    btnConsultar.disabled = true;
    avisarConsulta("Buscando…");
    try {
      const filas = await listar(ruta);
      pintarResultados(filas);
      if (!filas.length) avisarConsulta("No se encontró ningún cambio con «" + inputConsulta.value.trim() + "».", "aviso");
      else if (filas.length >= L.LIMITE_CONSULTA) avisarConsulta("Se muestran los " + filas.length + " más recientes. Escribe un dato más preciso si no ves el que buscas.");
      else avisarConsulta(filas.length === 1 ? "1 cambio encontrado." : filas.length + " cambios encontrados.");
    } catch (e) {
      pintarResultados([]);
      avisarConsulta("No se pudo consultar: " + e.message, "aviso");
    } finally {
      btnConsultar.disabled = false;
    }
  }

  function cargarParaModificar(fila) {
    form.reset();
    // Un área ya desactivada se muestra solo para este cambio (la base la acepta si no cambia)
    llenar(el.area, areasActivas(), "Selecciona un área…");
    const propia = areas.find((a) => a.codigo === fila.id_area);
    if (propia && propia.activa === false) {
      const o = document.createElement("option");
      o.value = propia.id;
      o.textContent = propia.nombre + " (inactiva)";
      el.area.append(o);
    }
    const v = L.valoresDesdeCambio(fila, areas, ambitos);
    for (const [campo, valor] of Object.entries(v)) {
      if (campo === "rfcTipo" && !valor) continue; // sin RFC: se deja el ámbito por defecto
      el[campo].value = valor;
    }
    el.fechaIngreso.max = hoy();
    actualizarIdArea();
    actualizarRequisitoObservaciones();

    cambioEnEdicion = fila;
    form.classList.add("editando");
    tituloEdicion.textContent = "Cambio #" + fila.id + " · " + (fila.usuario || "") + " · " + fechaCorta(fila.fecha_ingreso);
    detalleEdicion.textContent = "Etapa: " + (fila.etapa || "Registrado") + ". Corrige los datos y pulsa «Guardar cambios». " +
      "La etapa, el resultado y las firmas se actualizan en Cambios registrados.";
    avisoEdicion.hidden = false;
    boton.textContent = "Guardar cambios";
    msg.hidden = true;
    avisoEdicion.scrollIntoView({ behavior: "smooth", block: "start" });
    el.fechaIngreso.focus({ preventScroll: true });
  }

  function salirDeEdicion() {
    cambioEnEdicion = null;
    form.classList.remove("editando");
    avisoEdicion.hidden = true;
    boton.textContent = TEXTO_BOTON;
    form.reset();
    llenar(el.area, areasActivas(), "Selecciona un área…");
    aplicarPorDefecto();
  }

  async function guardarModificacion() {
    const id = cambioEnEdicion.id;
    boton.disabled = true;
    mostrarMensaje(msg, "Guardando cambios del #" + id + "…", "info");
    try {
      await rpc("modificar_registro_cambio", {
        p_id: id,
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
        p_observaciones: el.observaciones.value
      });
      if (el.estatusRfc.value && L.necesitaEstatus(el.estatusRfc.value, estatus, cambioEnEdicion.estatus_rfc_id)) {
        await rpc("cambiar_estatus_rfc", { p_id: id, p_estatus_id: Number(el.estatusRfc.value) });
      }
      salirDeEdicion();
      listaConsulta.replaceChildren();
      listaConsulta.hidden = true;
      avisarConsulta("");
      cerrarResultados();
      mostrarMensaje(msg, "Cambio #" + id + " modificado. Puedes registrar uno nuevo o consultar otro.", "ok");
    } catch (e) {
      mostrarMensaje(msg, e.message, "error");
    } finally {
      boton.disabled = false;
    }
  }

  formConsulta.addEventListener("submit", consultar);
  document.getElementById("btn-cerrar-consulta").addEventListener("click", () => { cerrarResultados(); inputConsulta.focus(); });
  // Clic fuera o Esc cierran la lista; al volver al buscador se reabre si ya había resultados
  document.addEventListener("pointerdown", (ev) => { if (!cajaConsulta.contains(ev.target)) cerrarResultados(); });
  cajaConsulta.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && !flotante.hidden) { cerrarResultados(); inputConsulta.focus(); }
  });
  inputConsulta.addEventListener("focus", () => { if (estadoConsulta.textContent) abrirResultados(); });
  document.getElementById("btn-salir-edicion").addEventListener("click", () => {
    salirDeEdicion();
    msg.hidden = true;
  });
  btnConsultar.disabled = true;

  el.area.addEventListener("change", actualizarIdArea);
  el.clasificacion.addEventListener("change", actualizarRequisitoObservaciones);

  boton.disabled = true;
  window.AUTH.proteger(["Administrador"]).then((perfil) => { if (perfil) cargarCatalogos(); });
})();
