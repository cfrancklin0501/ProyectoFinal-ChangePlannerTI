// CambiosRegistrados.html · lista de cambios leída desde la vista v_cambios_detalle
// Aprobador: solo lectura (por defecto ve la semana actual). Administrador: además actualiza la etapa, edita y elimina.
// Etapas (semana 5): 1 Registrado → 2 Aprobado en sesión → 3 Ejecutado (función avanzar_etapa).
// La base vuelve a comprobar el rol en v_cambios_detalle, actualizar_cambio y eliminar_cambio.
// Búsqueda (semana 6, hallazgo H2): código del cambio, área, usuario, etapa y semana. Los filtros
// viajan como parámetros de PostgREST, así que la base filtra y sigue aplicando el permiso por rol.
(function () {
  "use strict";
  const { listar, rpc, semanaActual, parseSemana, mostrarMensaje, ocultarMensaje, textoCelda, COLUMNAS_CAMBIOS } = window.CP;
  const { LIMITE_CAMBIOS: LIMITE, limpiarTexto, hayFiltros, rutaConsulta, textoSinResultados, textoConteo, resultadoPideObservaciones,
    filasExportarCambios, archivoExportarCambios } = window.LOGICA;

  const tabla = document.querySelector("#cambios table");
  const cabecera = tabla.querySelector("thead");
  const cuerpo = tabla.querySelector("tbody");
  const marco = document.getElementById("marco-tabla");
  const msg = document.getElementById("mensaje");
  const inputSemana = document.getElementById("semana");
  const formFiltros = document.getElementById("form-filtros");
  const inputCodigo = document.getElementById("f-codigo");
  const selectArea = document.getElementById("f-area");
  const inputUsuario = document.getElementById("f-usuario");
  const grupoEtapa = document.getElementById("f-etapa");
  const conteo = document.getElementById("conteo");
  const chips = document.getElementById("filtros-activos");
  let esAdmin = false;
  let consultaActual = 0; // descarta respuestas viejas si el usuario escribe rápido
  let catalogos = null;
  let ultimasFilas = [];

  // ---- Columnas (rediseño semana 9) ----
  // La tabla muestra lo esencial para encontrar un cambio; el resto se agrega desde «Columnas»
  // (se recuerda en este navegador) y siempre está completo en la ficha que se abre en cada fila.
  const titulo = (campo) => (COLUMNAS_CAMBIOS.find((c) => c.campo === campo) || { titulo: campo }).titulo;
  const OPCIONALES = ["rfc_ambito", "fecha_sesion", "fecha_ejecucion", "confirmacion", "firmadas",
    "aprobado_por", "fecha_aprobacion", "observaciones", "estado"];
  const CLAVE_COLUMNAS = "cp_columnas_cambios";
  const CLAVE_DENSIDAD = "cp_densidad_cambios";
  const leerPreferencia = (clave, defecto) => {
    try { const v = JSON.parse(window.localStorage.getItem(clave)); return v == null ? defecto : v; } catch (e) { return defecto; }
  };
  const guardarPreferencia = (clave, valor) => {
    try { window.localStorage.setItem(clave, JSON.stringify(valor)); } catch (e) { /* sin almacenamiento: no se recuerda */ }
  };
  let extra = leerPreferencia(CLAVE_COLUMNAS, []).filter((c) => OPCIONALES.includes(c));

  const ENCABEZADOS = () => ["", "Fecha de ingreso", "Código", "Solicitante", "Área", "Actividad", "Clasificación",
    "Etapa", "Resultado", ...extra.map(titulo), "Acciones"];
  const totalColumnas = () => ENCABEZADOS().length;

  function pintarCabecera() {
    const tr = document.createElement("tr");
    ENCABEZADOS().forEach((t, i) => {
      const th = document.createElement("th");
      th.scope = "col";
      if (i === 0) { th.className = "col-ficha"; th.append(Object.assign(document.createElement("span"), { className: "solo-lectores", textContent: "Ficha" })); }
      else th.textContent = t;
      tr.append(th);
    });
    cabecera.replaceChildren(tr);
  }

  function pintarOpcionesColumnas() {
    const caja = document.getElementById("opciones-columnas");
    caja.replaceChildren(...OPCIONALES.map((campo) => {
      const label = document.createElement("label");
      label.className = "opcion-columna";
      const c = document.createElement("input");
      c.type = "checkbox";
      c.value = campo;
      c.checked = extra.includes(campo);
      c.addEventListener("change", () => {
        extra = OPCIONALES.filter((x) => x === campo ? c.checked : extra.includes(x));
        guardarPreferencia(CLAVE_COLUMNAS, extra);
        pintarCabecera();
        pintarFilas(ultimasFilas);
      });
      label.append(c, " " + titulo(campo));
      return label;
    }));
  }

  function filaVacia(texto, tipo) {
    const tr = document.createElement("tr");
    tr.className = "fila-vacia";
    const td = document.createElement("td");
    td.colSpan = totalColumnas();
    const caja = document.createElement("div");
    caja.className = "estado-vacio " + (tipo || "");
    const p = document.createElement("p");
    p.textContent = texto;
    caja.append(p);
    if (tipo !== "error" && hayFiltros(leerFiltros())) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn-texto";
      b.textContent = "Quitar todos los filtros";
      b.addEventListener("click", limpiarFiltros);
      caja.append(b);
    }
    td.append(caja);
    tr.append(td);
    cuerpo.replaceChildren(tr);
  }

  function botonAccion(texto, clase, alHacerClic) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn-mini " + clase;
    b.textContent = texto;
    b.addEventListener("click", alHacerClic);
    return b;
  }

  // Botón solo con ícono: el nombre accesible y el globo de ayuda dicen qué hace
  const ICONOS = {
    editar: "M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4",
    eliminar: "M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"
  };
  function botonIcono(nombre, clase, icono, alHacerClic) {
    const b = botonAccion("", "btn-icono-fila " + clase, alHacerClic);
    b.setAttribute("aria-label", nombre);
    b.title = nombre;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", ICONOS[icono]);
    svg.append(path);
    b.append(svg);
    return b;
  }

  const el = (etiqueta, clase, texto) => {
    const n = document.createElement(etiqueta);
    if (clase) n.className = clase;
    if (texto !== undefined && texto !== null) n.textContent = texto; // textContent: nunca HTML del usuario
    return n;
  };
  const claseDe = (texto) => String(texto || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z]+/g, "-");
  const fechaCorta = (iso) => {
    if (!iso) return "—";
    const [a, m, d] = String(iso).split("-").map(Number);
    return new Date(a, m - 1, d).toLocaleDateString("es-HN", { day: "2-digit", month: "short", year: "numeric" });
  };

  // Etapa como pasos 1-2-3 (el texto de la etapa sigue visible para leerla y buscarla)
  function celdaEtapa(etapa) {
    const n = Math.max(0, ["Registrado", "Aprobado en sesión", "Ejecutado"].indexOf(etapa)) + 1;
    const caja = el("div", "etapa-pasos etapa-" + n);
    const pasos = el("span", "etapa-barras");
    pasos.setAttribute("aria-hidden", "true");
    for (let i = 1; i <= 3; i++) pasos.append(el("i", i <= n ? "lleno" : ""));
    caja.append(pasos, el("span", "etapa-texto", etapa || "—"));
    return caja;
  }

  function celdaValor(campo, valor) {
    if (campo === "confirmacion" || campo === "firmadas") {
      return el("span", "marca-si-no " + (valor ? "si" : "no"), textoCelda(campo, !!valor));
    }
    if (campo.startsWith("fecha")) return el("span", "fecha", valor ? fechaCorta(valor) : "—");
    if (campo === "estado") return el("span", "insignia estado-" + claseDe(valor), valor || "—");
    const t = textoCelda(campo, valor);
    return el("span", t ? "" : "vacio", t || "—");
  }

  function filaCambio(fila, i) {
    const tr = document.createElement("tr");
    tr.className = "fila-cambio";
    tr.style.setProperty("--i", String(Math.min(i, 20)));
    tr.dataset.id = fila.id;

    const tdFicha = el("td", "col-ficha");
    const btnFicha = el("button", "btn-ficha");
    btnFicha.type = "button";
    btnFicha.setAttribute("aria-expanded", "false");
    btnFicha.setAttribute("aria-label", "Ver ficha del cambio #" + fila.id);
    btnFicha.title = "Ver ficha completa";
    btnFicha.addEventListener("click", () => alternarFicha(tr, fila, btnFicha));
    tdFicha.append(btnFicha);

    const tdFecha = el("td", "col-fecha");
    tdFecha.dataset.etiqueta = "Fecha de ingreso";
    tdFecha.append(el("strong", "", fechaCorta(fila.fecha_ingreso)), el("small", "", "#" + fila.id));

    const tdCodigo = el("td", "col-codigo");
    tdCodigo.dataset.etiqueta = "Código";
    tdCodigo.append(el("strong", "codigo", fila.rfc || fila.id_solicitud || "Sin código"));
    const sub = [fila.rfc && fila.id_solicitud, fila.id_rfc_bi].filter(Boolean).join(" · ");
    if (sub) tdCodigo.append(el("small", "", sub));

    const tdUsuario = el("td", "col-usuario");
    tdUsuario.dataset.etiqueta = "Solicitante";
    const avatar = el("span", "avatar", String(fila.usuario || "?").slice(0, 2).toUpperCase());
    avatar.setAttribute("aria-hidden", "true");
    const quien = el("span", "quien");
    quien.append(el("strong", "", fila.usuario || "—"), el("small", "", fila.codigo_empleado || "Sin código"));
    tdUsuario.append(avatar, quien);

    const tdArea = el("td", "col-area");
    tdArea.dataset.etiqueta = "Área";
    tdArea.append(el("strong", "", fila.area || "—"), el("small", "", fila.id_area || ""));

    const tdActividad = el("td", "col-actividad");
    tdActividad.dataset.etiqueta = "Actividad";
    const act = el("p", "actividad-texto", fila.actividad || "—");
    act.title = fila.actividad || "";
    tdActividad.append(act);

    const tdClas = el("td", "col-clasificacion");
    tdClas.dataset.etiqueta = "Clasificación";
    tdClas.append(el("span", "insignia clas-" + claseDe(fila.clasificacion), fila.clasificacion || "—"));

    const tdEtapa = el("td", "col-etapa");
    tdEtapa.dataset.etiqueta = "Etapa";
    tdEtapa.append(celdaEtapa(fila.etapa));

    const tdResultado = el("td", "col-resultado");
    tdResultado.dataset.etiqueta = "Resultado";
    tdResultado.append(el("span", "insignia res-" + claseDe(fila.resultado), fila.resultado || "Pendiente"));

    tr.append(tdFicha, tdFecha, tdCodigo, tdUsuario, tdArea, tdActividad, tdClas, tdEtapa, tdResultado);
    for (const campo of extra) {
      const td = el("td", "col-extra");
      td.dataset.etiqueta = titulo(campo);
      td.append(celdaValor(campo, fila[campo]));
      tr.append(td);
    }

    const td = el("td", "acciones");
    td.dataset.etiqueta = "Acciones";
    td.append(botonAccion("Detalle", "btn-detalle", () => abrirDetalle(fila)));
    if (esAdmin) {
      if (fila.estado === "Aprobado") {
        const candado = el("span", "insignia bloqueado", "Aprobado: no editable");
        candado.title = "La semana fue aprobada por gerencia";
        td.append(candado);
      } else {
        if (fila.etapa !== "Ejecutado") {
          td.append(botonAccion("Actualizar etapa", "btn-etapa", () => abrirEtapa(fila)));
        }
        td.append(
          botonIcono("Editar", "", "editar", () => abrirEditar(fila)),
          botonIcono("Eliminar", "btn-peligro", "eliminar", () => abrirEliminar(fila))
        );
      }
    }
    tr.append(td);
    return tr;
  }

  // Ficha: todos los campos del cambio debajo de su fila
  function alternarFicha(tr, fila, boton) {
    const abierta = tr.nextElementSibling && tr.nextElementSibling.classList.contains("fila-ficha");
    if (abierta) {
      const ficha = tr.nextElementSibling;
      ficha.classList.add("cerrando");
      boton.setAttribute("aria-expanded", "false");
      tr.classList.remove("con-ficha");
      setTimeout(() => ficha.remove(), 220);
      return;
    }
    const ficha = el("tr", "fila-ficha");
    const td = el("td");
    td.colSpan = totalColumnas();
    const caja = el("div", "ficha");
    const dl = el("dl", "ficha-datos");
    for (const col of COLUMNAS_CAMBIOS) {
      const item = el("div", "ficha-dato" + (["actividad", "observaciones"].includes(col.campo) ? " ancho" : ""));
      item.append(el("dt", "", col.titulo));
      const dd = el("dd");
      dd.append(celdaValor(col.campo, fila[col.campo]));
      item.append(dd);
      dl.append(item);
    }
    caja.append(dl);
    td.append(caja);
    ficha.append(td);
    tr.after(ficha);
    tr.classList.add("con-ficha");
    boton.setAttribute("aria-expanded", "true");
  }

  function pintarFilas(filas) {
    if (!filas.length) return;
    cuerpo.replaceChildren(...filas.map(filaCambio));
    marco.classList.remove("entrando");
    void marco.offsetWidth; // reinicia la animación de entrada de las filas
    marco.classList.add("entrando");
  }

  // ---- Búsqueda y filtros ----
  // limpiarTexto, rutaConsulta y textoSinResultados viven en js/logica.js (pruebas unitarias en tests/unit)
  const etapaElegida = () => (grupoEtapa.querySelector("input:checked") || { value: "" }).value;

  function leerFiltros() {
    return {
      codigo: limpiarTexto(inputCodigo.value),
      area: selectArea.value,
      usuario: limpiarTexto(inputUsuario.value),
      etapa: etapaElegida(),
      semana: parseSemana(inputSemana.value)
    };
  }

  // Chips con los filtros aplicados; cada uno se quita con su ×
  function pintarChips(f) {
    const lista = [];
    const agregar = (texto, quitar) => {
      const li = el("li", "chip");
      li.append(el("span", "", texto));
      const b = el("button", "chip-quitar", "×");
      b.type = "button";
      b.setAttribute("aria-label", "Quitar filtro " + texto);
      b.addEventListener("click", () => { quitar(); cargar(); });
      li.append(b);
      lista.push(li);
    };
    if (f.codigo) agregar("Código: " + f.codigo, () => { inputCodigo.value = ""; });
    if (f.area) agregar("Área: " + selectArea.options[selectArea.selectedIndex].text, () => { selectArea.value = ""; });
    if (f.usuario) agregar("Usuario: " + f.usuario, () => { inputUsuario.value = ""; });
    if (f.etapa) agregar("Etapa: " + f.etapa, () => { grupoEtapa.querySelector('input[value=""]').checked = true; });
    if (f.semana) agregar("Semana " + f.semana.semana + " de " + f.semana.anio, () => { inputSemana.value = ""; });
    chips.replaceChildren(...lista);
  }

  async function cargarAreas() {
    try {
      const areas = await listar("areas?select=codigo,nombre&order=nombre");
      selectArea.append(...areas.map((a) => new Option(a.nombre + " (" + a.codigo + ")", a.codigo)));
    } catch (e) {
      // Sin catálogo de áreas la búsqueda sigue funcionando con los demás filtros
      selectArea.disabled = true;
    }
  }

  async function cargar() {
    const numero = ++consultaActual;
    const f = leerFiltros();
    pintarChips(f);
    marco.classList.add("cargando");
    try {
      const filas = await listar(rutaConsulta(f));
      if (numero !== consultaActual) return; // llegó una búsqueda más nueva
      marco.classList.remove("cargando");
      ultimasFilas = filas;
      btnExportar.disabled = !filas.length;
      conteo.textContent = textoConteo(filas.length, hayFiltros(f));
      if (!filas.length) {
        filaVacia(textoSinResultados(f));
        ocultarMensaje(msg);
        return;
      }
      pintarFilas(filas);
      if (filas.length === LIMITE) {
        mostrarMensaje(msg, "Mostrando los " + LIMITE + " cambios más recientes.", "info");
      } else {
        ocultarMensaje(msg);
      }
    } catch (e) {
      if (numero !== consultaActual) return;
      marco.classList.remove("cargando");
      conteo.textContent = "";
      ultimasFilas = [];
      btnExportar.disabled = true;
      filaVacia("No se pudieron cargar los cambios.", "error");
      mostrarMensaje(msg, e.message, "error");
    }
  }

  // ---- Exportar a Excel (Aprobador y Administrador) ----
  // Descarga los cambios que muestra la tabla (con los filtros aplicados) con todas sus columnas,
  // como un .xlsx real armado en el navegador (js/escritor-excel.js): nada se envía al servidor.
  const btnExportar = document.getElementById("btn-exportar");
  btnExportar.addEventListener("click", () => {
    if (!ultimasFilas.length || !window.ESCRITOR_EXCEL) return;
    try {
      const bytes = window.ESCRITOR_EXCEL.crearXlsx(filasExportarCambios(ultimasFilas, COLUMNAS_CAMBIOS), "Cambios registrados");
      const url = URL.createObjectURL(new Blob([bytes], { type: window.ESCRITOR_EXCEL.TIPO }));
      const a = document.createElement("a");
      a.href = url;
      a.download = archivoExportarCambios(leerFiltros(), window.CP.hoy());
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      mostrarMensaje(msg, "Se exportaron " + ultimasFilas.length + (ultimasFilas.length === 1 ? " cambio" : " cambios") + " a Excel.", "ok");
    } catch (e) {
      mostrarMensaje(msg, "No se pudo crear el archivo de Excel: " + e.message, "error");
    }
  });

  // ---- Edición (Administrador) ----
  const dlgEditar = document.getElementById("dlg-editar");
  const fEditar = document.getElementById("form-editar");
  const msgEditar = document.getElementById("editar-mensaje");
  let cambioEnEdicion = null;

  async function cargarCatalogos() {
    if (catalogos) return catalogos;
    const [c, r] = await Promise.all([
      listar("clasificaciones?select=id,nombre,requiere_justificacion&order=id"),
      listar("resultados_cambio?select=id,nombre&order=id")
    ]);
    catalogos = { clasificaciones: c, resultados: r };
    const llenar = (select, filas) => select.replaceChildren(...filas.map((x) => new Option(x.nombre, x.id)));
    llenar(fEditar.elements.clasificacion, c);
    llenar(document.getElementById("et-resultado"), r.filter((x) => x.nombre !== "Pendiente"));
    return catalogos;
  }

  async function abrirEditar(fila) {
    try {
      await cargarCatalogos();
    } catch (e) {
      mostrarMensaje(msg, e.message, "error");
      return;
    }
    cambioEnEdicion = fila;
    const e = fEditar.elements;
    document.getElementById("editar-resumen").textContent =
      "Cambio #" + fila.id + " · " + fila.fecha_ingreso + " · " + fila.usuario + " · " + fila.area;
    e.actividad.value = fila.actividad || "";
    e.clasificacion.value = String(fila.clasificacion_id);
    e.observaciones.value = fila.observaciones || "";
    msgEditar.hidden = true;
    dlgEditar.showModal();
  }

  fEditar.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (!fEditar.reportValidity()) return;
    const e = fEditar.elements;
    const boton = fEditar.querySelector('button[type="submit"]');
    boton.disabled = true;
    try {
      await rpc("actualizar_cambio", {
        p_id: cambioEnEdicion.id,
        p_actividad: e.actividad.value,
        p_clasificacion_id: Number(e.clasificacion.value),
        // El resultado, la confirmación y las firmas se cambian con "Actualizar etapa"
        p_resultado_id: cambioEnEdicion.resultado_id,
        p_confirmacion: cambioEnEdicion.confirmacion,
        p_firmadas: cambioEnEdicion.firmadas,
        p_observaciones: e.observaciones.value
      });
      dlgEditar.close();
      await cargar();
      mostrarMensaje(msg, "Cambio #" + cambioEnEdicion.id + " actualizado.", "ok");
    } catch (err) {
      msgEditar.textContent = err.message;
      msgEditar.hidden = false;
    } finally {
      boton.disabled = false;
    }
  });

  // ---- Actualizar etapa (Administrador) ----
  const dlgEtapa = document.getElementById("dlg-etapa");
  const fEtapa = document.getElementById("form-etapa");
  const msgEtapa = document.getElementById("etapa-mensaje");
  const SIGUIENTE = { "Registrado": "Aprobado en sesión", "Aprobado en sesión": "Ejecutado" };
  let cambioEtapa = null;

  function ayudaObservaciones() {
    const sel = fEtapa.elements.resultado;
    const texto = sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].text : "";
    const pide = SIGUIENTE[cambioEtapa.etapa] === "Ejecutado" && resultadoPideObservaciones(texto);
    document.getElementById("et-ayuda-obs").hidden = !pide;
  }

  async function abrirEtapa(fila) {
    try {
      await cargarCatalogos();
    } catch (e) {
      mostrarMensaje(msg, e.message, "error");
      return;
    }
    cambioEtapa = fila;
    const siguiente = SIGUIENTE[fila.etapa];
    const ejecucion = siguiente === "Ejecutado";
    const e = fEtapa.elements;
    fEtapa.reset();
    document.getElementById("dlg-etapa-titulo").textContent =
      "Pasar a la etapa " + (ejecucion ? "3 · Ejecutado" : "2 · Aprobado en sesión");
    document.getElementById("etapa-resumen").textContent =
      "Cambio #" + fila.id + " · " + (fila.rfc || fila.id_solicitud || "sin código") + " · " + fila.usuario + " · " + fila.area;
    for (const li of fEtapa.querySelectorAll(".etapas li")) {
      li.classList.toggle("hecha", li.dataset.etapa === fila.etapa || (ejecucion && li.dataset.etapa === "Registrado"));
      li.classList.toggle("siguiente", li.dataset.etapa === siguiente);
    }
    document.getElementById("et-fecha-etiqueta").textContent = ejecucion ? "Fecha de ejecución" : "Fecha de la sesión de aprobación";
    e.fecha.value = window.CP.hoy();
    e.fecha.max = window.CP.hoy();
    e.fecha.min = ejecucion ? (fila.fecha_sesion || fila.fecha_ingreso) : fila.fecha_ingreso;
    document.getElementById("et-campos-ejecucion").hidden = !ejecucion;
    e.resultado.required = ejecucion;
    e.firmadas.checked = !!fila.firmadas;
    e.observaciones.value = fila.observaciones || "";
    msgEtapa.hidden = true;
    ayudaObservaciones();
    dlgEtapa.showModal();
  }

  fEtapa.elements.resultado.addEventListener("change", ayudaObservaciones);

  fEtapa.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (!fEtapa.reportValidity()) return;
    const e = fEtapa.elements;
    const ejecucion = SIGUIENTE[cambioEtapa.etapa] === "Ejecutado";
    const boton = document.getElementById("et-guardar");
    boton.disabled = true;
    try {
      const nueva = await rpc("avanzar_etapa", {
        p_id: cambioEtapa.id,
        p_fecha: e.fecha.value,
        p_firmadas: e.firmadas.checked,
        p_resultado_id: ejecucion ? Number(e.resultado.value) : null,
        p_confirmacion: ejecucion ? e.confirmacion.checked : null,
        p_observaciones: e.observaciones.value
      });
      dlgEtapa.close();
      await cargar();
      mostrarMensaje(msg, "Cambio #" + cambioEtapa.id + " actualizado a la etapa «" + nueva + "».", "ok");
    } catch (err) {
      msgEtapa.textContent = err.message;
      msgEtapa.hidden = false;
    } finally {
      boton.disabled = false;
    }
  });

  // ---- Detalle: evidencias, etiquetas y comentarios (semana 8) ----
  // Todo pasa por funciones de la base que comprueban el rol: subir_adjunto valida tipo, firma,
  // tamaño, macros y JavaScript; descargar_adjunto deja la descarga en la bitácora de auditoría.
  const { validarArchivo, textoTamano } = window.LOGICA;
  const dlgDetalle = document.getElementById("dlg-detalle");
  const listaAdjuntos = document.getElementById("lista-adjuntos");
  const fAdjunto = document.getElementById("form-adjunto");
  const msgAdjuntos = document.getElementById("adjuntos-mensaje");
  const cajaEtiquetas = document.getElementById("etiquetas");
  const listaComentarios = document.getElementById("lista-comentarios");
  const fComentario = document.getElementById("form-comentario");
  const msgComentarios = document.getElementById("comentarios-mensaje");
  let cambioDetalle = null;
  let totalAdjuntos = 0;
  let todasEtiquetas = null;

  const fechaHora = (iso) => new Date(iso).toLocaleString("es-HN", { dateStyle: "medium", timeStyle: "short" });

  function itemVacio(lista, texto) {
    const li = document.createElement("li");
    li.className = "vacio";
    li.textContent = texto;
    lista.replaceChildren(li);
  }

  async function cargarAdjuntos() {
    const filas = await listar("v_adjuntos?select=id,nombre,extension,tamano,subido_por,fecha&cambio_id=eq." +
      cambioDetalle.id + "&order=fecha");
    totalAdjuntos = filas.length;
    if (!filas.length) { itemVacio(listaAdjuntos, "Este cambio no tiene archivos."); return; }
    listaAdjuntos.replaceChildren(...filas.map((a) => {
      const li = document.createElement("li");
      const nombre = document.createElement("span");
      nombre.className = "adjunto-nombre";
      nombre.textContent = a.nombre; // textContent: el nombre nunca se interpreta como HTML
      const meta = document.createElement("small");
      meta.textContent = " · " + a.extension.toUpperCase() + " · " + textoTamano(a.tamano) + " · " + a.subido_por + " · " + fechaHora(a.fecha);
      li.append(nombre, meta, " ", botonAccion("Descargar", "", () => descargar(a)));
      if (esAdmin) li.append(botonAccion("Quitar", "btn-peligro", () => quitarAdjunto(a)));
      return li;
    }));
  }

  async function descargar(a) {
    try {
      const filas = await rpc("descargar_adjunto", { p_id: a.id });
      const f = filas && filas[0];
      if (!f) throw new Error("El archivo no existe.");
      const binario = atob(f.contenido_base64);
      const bytes = new Uint8Array(binario.length);
      for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
      // Siempre como descarga (nunca se abre dentro de la app) y con el tipo que fijó el servidor
      const url = URL.createObjectURL(new Blob([bytes], { type: f.mime }));
      const enlace = document.createElement("a");
      enlace.href = url;
      enlace.download = f.nombre;
      document.body.append(enlace);
      enlace.click();
      enlace.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      mostrarMensaje(msgAdjuntos, e.message, "error");
    }
  }

  async function quitarAdjunto(a) {
    if (!window.confirm("¿Quitar el archivo «" + a.nombre + "» de este cambio?")) return;
    try {
      await rpc("eliminar_adjunto", { p_id: a.id });
      await cargarAdjuntos();
      mostrarMensaje(msgAdjuntos, "Archivo quitado.", "ok");
    } catch (e) {
      mostrarMensaje(msgAdjuntos, e.message, "error");
    }
  }

  function leerArchivo(archivo) {
    return new Promise((resolver, rechazar) => {
      const lector = new FileReader();
      lector.onload = () => resolver(new Uint8Array(lector.result));
      lector.onerror = () => rechazar(new Error("No se pudo leer el archivo."));
      lector.readAsArrayBuffer(archivo);
    });
  }

  function aBase64(bytes) {
    let texto = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      texto += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(texto);
  }

  fAdjunto.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const archivo = fAdjunto.elements.archivo.files[0];
    if (!archivo) return;
    const boton = document.getElementById("btn-subir");
    boton.disabled = true;
    try {
      let problema = validarArchivo(archivo.name, archivo.size, null, totalAdjuntos);
      if (problema) throw new Error(problema);
      const bytes = await leerArchivo(archivo);
      problema = validarArchivo(archivo.name, bytes.length, bytes.subarray(0, 8), totalAdjuntos);
      if (problema) throw new Error(problema);
      mostrarMensaje(msgAdjuntos, "Subiendo «" + archivo.name + "»…", "info");
      await rpc("subir_adjunto", { p_cambio_id: cambioDetalle.id, p_nombre: archivo.name, p_contenido_base64: aBase64(bytes) });
      fAdjunto.reset();
      await cargarAdjuntos();
      mostrarMensaje(msgAdjuntos, "Archivo adjuntado.", "ok");
    } catch (e) {
      mostrarMensaje(msgAdjuntos, e.message, "error");
    } finally {
      boton.disabled = false;
    }
  });

  async function cargarEtiquetas() {
    if (!todasEtiquetas) todasEtiquetas = await listar("etiquetas?select=id,nombre&order=nombre");
    const puestas = await listar("v_cambio_etiquetas?select=etiqueta_id&cambio_id=eq." + cambioDetalle.id);
    const marcadas = new Set(puestas.map((x) => x.etiqueta_id));
    cajaEtiquetas.replaceChildren(...todasEtiquetas.map((e) => {
      const label = document.createElement("label");
      label.className = "etiqueta";
      const caja = document.createElement("input");
      caja.type = "checkbox";
      caja.value = e.id;
      caja.checked = marcadas.has(e.id);
      caja.disabled = !esAdmin;
      label.append(caja, " " + e.nombre);
      return label;
    }));
  }

  document.getElementById("btn-etiquetas").addEventListener("click", async () => {
    const ids = [...cajaEtiquetas.querySelectorAll("input:checked")].map((c) => Number(c.value));
    try {
      await rpc("asignar_etiquetas", { p_cambio_id: cambioDetalle.id, p_etiquetas: ids });
      mostrarMensaje(msgComentarios, "Etiquetas guardadas.", "ok");
    } catch (e) {
      mostrarMensaje(msgComentarios, e.message, "error");
    }
  });

  async function cargarComentarios() {
    const filas = await listar("v_comentarios?select=autor,texto,fecha&cambio_id=eq." + cambioDetalle.id + "&order=fecha");
    if (!filas.length) { itemVacio(listaComentarios, "Todavía no hay comentarios."); return; }
    listaComentarios.replaceChildren(...filas.map((c) => {
      const li = document.createElement("li");
      const quien = document.createElement("strong");
      quien.textContent = c.autor;
      const cuando = document.createElement("small");
      cuando.textContent = " · " + fechaHora(c.fecha);
      const texto = document.createElement("p");
      texto.textContent = c.texto;
      li.append(quien, cuando, texto);
      return li;
    }));
  }

  fComentario.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (!fComentario.reportValidity()) return;
    try {
      await rpc("comentar_cambio", { p_cambio_id: cambioDetalle.id, p_texto: fComentario.elements.comentario.value });
      fComentario.reset();
      await cargarComentarios();
      mostrarMensaje(msgComentarios, "Comentario agregado.", "ok");
    } catch (e) {
      mostrarMensaje(msgComentarios, e.message, "error");
    }
  });

  async function abrirDetalle(fila) {
    cambioDetalle = fila;
    document.getElementById("detalle-resumen").textContent =
      "Cambio #" + fila.id + " · " + (fila.rfc || fila.id_solicitud || "sin código") + " · " + fila.usuario + " · " + fila.area;
    for (const el of dlgDetalle.querySelectorAll(".solo-admin")) el.hidden = !esAdmin;
    fAdjunto.reset();
    fComentario.reset();
    ocultarMensaje(msgAdjuntos);
    ocultarMensaje(msgComentarios);
    itemVacio(listaAdjuntos, "Cargando…");
    itemVacio(listaComentarios, "Cargando…");
    dlgDetalle.showModal();
    try {
      await Promise.all([cargarAdjuntos(), cargarEtiquetas(), cargarComentarios()]);
    } catch (e) {
      mostrarMensaje(msgAdjuntos, e.message, "error");
    }
  }

  // ---- Eliminación (Administrador) ----
  const dlgEliminar = document.getElementById("dlg-eliminar");
  const fEliminar = document.getElementById("form-eliminar");
  const msgEliminar = document.getElementById("eliminar-mensaje");
  let cambioAEliminar = null;

  function abrirEliminar(fila) {
    cambioAEliminar = fila;
    document.getElementById("eliminar-resumen").textContent =
      "¿Eliminar el cambio #" + fila.id + " (" + fila.fecha_ingreso + ", " + fila.usuario + ")? Se guardará una copia con el motivo.";
    fEliminar.reset();
    msgEliminar.hidden = true;
    dlgEliminar.showModal();
  }

  fEliminar.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (!fEliminar.reportValidity()) return;
    const boton = fEliminar.querySelector('button[type="submit"]');
    boton.disabled = true;
    try {
      await rpc("eliminar_cambio", { p_id: cambioAEliminar.id, p_motivo: fEliminar.elements.motivo.value });
      dlgEliminar.close();
      await cargar();
      mostrarMensaje(msg, "Cambio #" + cambioAEliminar.id + " eliminado.", "ok");
    } catch (err) {
      msgEliminar.textContent = err.message;
      msgEliminar.hidden = false;
    } finally {
      boton.disabled = false;
    }
  });

  for (const b of document.querySelectorAll("dialog .btn-cerrar")) {
    b.addEventListener("click", () => b.closest("dialog").close());
  }

  // Buscar: botón o Enter; las listas y la semana buscan al cambiar; el texto, al dejar de escribir.
  let espera = null;
  const buscarEnUnMomento = () => { clearTimeout(espera); espera = setTimeout(cargar, 400); };
  formFiltros.addEventListener("submit", (ev) => { ev.preventDefault(); clearTimeout(espera); cargar(); });
  for (const campo of [inputSemana, selectArea, grupoEtapa]) campo.addEventListener("change", cargar);
  for (const campo of [inputCodigo, inputUsuario]) campo.addEventListener("input", buscarEnUnMomento);
  document.getElementById("btn-todas").addEventListener("click", () => { inputSemana.value = ""; cargar(); });
  function limpiarFiltros() {
    formFiltros.reset(); // deja todos los filtros vacíos, también la semana: se ven todos los cambios
    clearTimeout(espera);
    cargar();
    inputCodigo.focus();
  }
  document.getElementById("btn-limpiar").addEventListener("click", limpiarFiltros);

  // Semana anterior / siguiente sin abrir el calendario
  function moverSemana(dias) {
    const s = parseSemana(inputSemana.value) || parseSemana(semanaActual());
    const lunes = new Date(s.anio, 0, 4); // el 4 de enero siempre cae en la semana 1
    lunes.setDate(lunes.getDate() - ((lunes.getDay() + 6) % 7) + (s.semana - 1) * 7 + dias);
    inputSemana.value = window.CP.valorSemana(window.LOGICA.semanaIso(lunes));
    cargar();
  }
  document.getElementById("semana-anterior").addEventListener("click", () => moverSemana(-7));
  document.getElementById("semana-siguiente").addEventListener("click", () => moverSemana(7));

  // Densidad de la tabla (se recuerda en este navegador)
  const botonesDensidad = document.querySelectorAll("[data-densidad]");
  function aplicarDensidad(valor) {
    marco.classList.toggle("compacta", valor === "compacta");
    for (const b of botonesDensidad) b.setAttribute("aria-pressed", String(b.dataset.densidad === valor));
  }
  for (const b of botonesDensidad) {
    b.addEventListener("click", () => { aplicarDensidad(b.dataset.densidad); guardarPreferencia(CLAVE_DENSIDAD, b.dataset.densidad); });
  }
  aplicarDensidad(leerPreferencia(CLAVE_DENSIDAD, "comoda"));

  // El menú de columnas se cierra al hacer clic fuera o con Escape
  const menuColumnas = document.getElementById("menu-columnas");
  document.addEventListener("click", (ev) => { if (menuColumnas.open && !menuColumnas.contains(ev.target)) menuColumnas.open = false; });
  menuColumnas.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") { menuColumnas.open = false; menuColumnas.querySelector("summary").focus(); }
  });

  pintarCabecera();
  pintarOpcionesColumnas();

  // importar.js recarga la lista al terminar una importación
  window.REGISTRADOS = { recargar: cargar };

  window.AUTH.proteger(["Aprobador", "Administrador"]).then((perfil) => {
    if (!perfil) return;
    // Cuenta local con «Cambios registrados»: puede todo lo de esta pantalla, como un Administrador
    esAdmin = window.AUTH.puede(perfil, "registrados", ["Administrador"]);
    for (const nodo of document.querySelectorAll(".solo-admin")) nodo.hidden = !esAdmin;
    inputSemana.value = semanaActual();
    cargarAreas();
    cargar();
  });
})();
