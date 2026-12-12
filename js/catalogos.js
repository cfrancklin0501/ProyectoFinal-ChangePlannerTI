// Catalogos.html · Áreas que ejecutan cambios y usuarios que los ejecutan (pedido del cliente). Solo Administrador.
// Leer: tabla areas (catálogo) y vista v_ejecutores (filtrada por rol en la base).
// Escribir: admin_guardar_area y admin_guardar_ejecutor (migración 10), que vuelven a comprobar el rol y las reglas.
(function () {
  "use strict";
  const { listar, rpc, mostrarMensaje, ocultarMensaje } = window.CP;
  const L = window.LOGICA;

  const msgAreas = document.getElementById("msg-areas");
  const msgEjec = document.getElementById("msg-ejecutores");
  const fArea = document.getElementById("form-area");
  const fEjec = document.getElementById("form-ejecutor");
  // Semana 9: los formularios viven en ventanas emergentes; sus errores se muestran dentro de la ventana
  const dlgArea = document.getElementById("dlg-area");
  const dlgEjec = document.getElementById("dlg-ejecutor");
  const msgDlgArea = document.getElementById("msg-dlg-area");
  const msgDlgEjec = document.getElementById("msg-dlg-ejecutor");
  const cuerpoAreas = document.querySelector("#tabla-areas tbody");
  const cuerpoEjec = document.querySelector("#tabla-ejecutores tbody");
  const buscar = document.getElementById("f-ejecutor");
  const conteo = document.getElementById("conteo-ejecutores");

  let areas = [];
  let ejecutores = [];

  // ---- Utilidades de tabla ----
  function celda(texto) {
    const td = document.createElement("td");
    td.textContent = texto === null || texto === undefined ? "" : String(texto); // textContent: sin inyección de HTML
    return td;
  }
  function filaMensaje(cuerpo, columnas, texto) {
    const tr = document.createElement("tr");
    const td = celda(texto);
    td.colSpan = columnas;
    tr.append(td);
    cuerpo.replaceChildren(tr);
  }
  function botonEditar(etiqueta, alHacerClic) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn-mini";
    b.textContent = "Editar";
    b.setAttribute("aria-label", "Editar " + etiqueta);
    b.addEventListener("click", alHacerClic);
    const td = document.createElement("td");
    td.className = "acciones";
    td.append(b);
    return td;
  }
  const textoEstado = (activo) => (activo ? "Activo" : "Inactivo");

  // ---- Áreas ----
  function pintarAreas() {
    if (!areas.length) {
      filaMensaje(cuerpoAreas, 4, "Aún no hay áreas.");
      return;
    }
    cuerpoAreas.replaceChildren(...areas.map((a) => {
      const tr = document.createElement("tr");
      if (!a.activa) tr.className = "inactivo";
      tr.append(celda(a.codigo), celda(a.nombre), celda(textoEstado(a.activa)),
        botonEditar("área " + a.nombre, () => editarArea(a)));
      return tr;
    }));
  }

  // Selector de área del formulario de ejecutores: activas, más la actual si está inactiva
  function pintarSelectorAreas(areaActualId) {
    const sel = fEjec.elements.area;
    const valor = areaActualId ? String(areaActualId) : sel.value;
    sel.replaceChildren(new Option("Selecciona un área…", ""));
    for (const a of areas) {
      if (!a.activa && String(a.id) !== valor) continue;
      sel.append(new Option(a.nombre + (a.activa ? "" : " (inactiva)"), a.id));
    }
    sel.value = areas.some((a) => String(a.id) === valor) ? valor : "";
    actualizarNomenclatura();
  }

  function actualizarNomenclatura() {
    const a = areas.find((x) => String(x.id) === fEjec.elements.area.value);
    fEjec.elements.nomenclatura.value = a ? a.codigo : "";
  }

  async function cargarAreas() {
    areas = await listar("areas?select=id,codigo,nombre,activa&order=nombre");
    pintarAreas();
    pintarSelectorAreas();
  }

  function editarArea(a) {
    const e = fArea.elements;
    e.id.value = a.id;
    e.nomenclatura.value = a.codigo;
    e.nombre.value = a.nombre;
    e.estado.value = textoEstado(a.activa);
    document.getElementById("leyenda-area").textContent = "Editar área " + a.nombre;
    document.getElementById("btn-guardar-area").textContent = "Guardar cambios";
    ocultarMensaje(msgAreas);
    ocultarMensaje(msgDlgArea);
    dlgArea.showModal();
    e.nomenclatura.focus();
  }

  function limpiarFormArea() {
    fArea.reset();
    fArea.elements.id.value = "";
    document.getElementById("leyenda-area").textContent = "Nueva área";
    document.getElementById("btn-guardar-area").textContent = "Agregar área";
    ocultarMensaje(msgDlgArea);
  }

  fArea.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const e = fArea.elements;
    const { datos, errores } = L.validarArea({
      nomenclatura: e.nomenclatura.value, nombre: e.nombre.value, activa: e.estado.value === "Activo"
    });
    if (errores.length) {
      mostrarMensaje(msgDlgArea, errores.join(" "), "error");
      return;
    }
    const boton = document.getElementById("btn-guardar-area");
    boton.disabled = true;
    const editando = !!e.id.value;
    try {
      await rpc("admin_guardar_area", {
        p_id: editando ? Number(e.id.value) : null,
        p_nomenclatura: datos.nomenclatura,
        p_nombre: datos.nombre,
        p_activa: datos.activa
      });
      dlgArea.close();
      await cargarAreas();
      await cargarEjecutores(); // el nombre o la nomenclatura del área pudo cambiar
      mostrarMensaje(msgAreas, "Área " + datos.nombre + " (" + datos.nomenclatura + ") " +
        (editando ? "actualizada." : "agregada. Ya aparece para seleccionarla al registrar un cambio."), "ok");
    } catch (err) {
      mostrarMensaje(msgDlgArea, err.message, "error");
    } finally {
      boton.disabled = false;
    }
  });

  document.getElementById("btn-cancelar-area").addEventListener("click", () => dlgArea.close());
  dlgArea.addEventListener("close", limpiarFormArea);
  document.getElementById("btn-nueva-area").addEventListener("click", () => {
    limpiarFormArea();
    ocultarMensaje(msgAreas);
    dlgArea.showModal();
    fArea.elements.nomenclatura.focus();
  });

  // ---- Ejecutores ----
  function pintarEjecutores() {
    const lista = L.filtrarEjecutores(ejecutores, buscar.value);
    conteo.textContent = ejecutores.length
      ? lista.length + " de " + ejecutores.length + (ejecutores.length === 1 ? " usuario." : " usuarios.")
      : "";
    if (!lista.length) {
      filaMensaje(cuerpoEjec, 8, ejecutores.length ? "Ningún usuario coincide con la búsqueda." : "Aún no hay usuarios que ejecuten cambios.");
      return;
    }
    cuerpoEjec.replaceChildren(...lista.map((x) => {
      const tr = document.createElement("tr");
      if (!x.activo) tr.className = "inactivo";
      tr.append(celda(x.usuario_cambio), celda(x.nombre), celda(x.area), celda(x.nomenclatura),
        celda(x.cargo), celda(x.grupo), celda(textoEstado(x.activo)),
        botonEditar("usuario " + x.nombre, () => editarEjecutor(x)));
      return tr;
    }));
  }

  async function cargarEjecutores() {
    ejecutores = await listar("v_ejecutores?select=*&order=nombre");
    pintarEjecutores();
  }

  function editarEjecutor(x) {
    const e = fEjec.elements;
    e.id.value = x.id;
    e.codigo.value = x.usuario_cambio || "";
    e.nombre.value = x.nombre;
    pintarSelectorAreas(x.area_id);
    e.cargo.value = x.cargo || "";
    e.grupo.value = x.grupo || "";
    e.estado.value = textoEstado(x.activo);
    document.getElementById("leyenda-ejecutor").textContent = "Editar usuario " + x.nombre;
    document.getElementById("btn-guardar-ejecutor").textContent = "Guardar cambios";
    ocultarMensaje(msgEjec);
    ocultarMensaje(msgDlgEjec);
    dlgEjec.showModal();
    e.codigo.focus();
  }

  function limpiarFormEjecutor() {
    fEjec.reset();
    fEjec.elements.id.value = "";
    pintarSelectorAreas();
    document.getElementById("leyenda-ejecutor").textContent = "Nuevo usuario";
    document.getElementById("btn-guardar-ejecutor").textContent = "Agregar usuario";
    ocultarMensaje(msgDlgEjec);
  }

  fEjec.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const e = fEjec.elements;
    const { datos, errores } = L.validarEjecutor({
      codigo: e.codigo.value, nombre: e.nombre.value, areaId: e.area.value,
      cargo: e.cargo.value, grupo: e.grupo.value, activo: e.estado.value === "Activo"
    });
    if (errores.length) {
      mostrarMensaje(msgDlgEjec, errores.join(" "), "error");
      return;
    }
    const boton = document.getElementById("btn-guardar-ejecutor");
    boton.disabled = true;
    const editando = !!e.id.value;
    try {
      await rpc("admin_guardar_ejecutor", {
        p_id: editando ? Number(e.id.value) : null,
        p_codigo: datos.codigo,
        p_nombre: datos.nombre,
        p_area_id: datos.areaId,
        p_cargo: datos.cargo,
        p_grupo: datos.grupo,
        p_activo: datos.activo
      });
      dlgEjec.close();
      await cargarEjecutores();
      mostrarMensaje(msgEjec, "Usuario " + datos.nombre + " (" + datos.codigo + ") " +
        (editando ? "actualizado." : "agregado. Ya se puede usar su usuario de cambio al registrar."), "ok");
    } catch (err) {
      mostrarMensaje(msgDlgEjec, err.message, "error");
    } finally {
      boton.disabled = false;
    }
  });

  document.getElementById("btn-cancelar-ejecutor").addEventListener("click", () => dlgEjec.close());
  dlgEjec.addEventListener("close", limpiarFormEjecutor);
  document.getElementById("btn-nuevo-ejecutor").addEventListener("click", () => {
    limpiarFormEjecutor();
    ocultarMensaje(msgEjec);
    dlgEjec.showModal();
    fEjec.elements.codigo.focus();
  });
  fEjec.elements.area.addEventListener("change", actualizarNomenclatura);
  buscar.addEventListener("input", pintarEjecutores);

  // ---- Inicio ----
  window.AUTH.proteger(["Administrador"]).then(async (perfil) => {
    if (!perfil) return;
    try {
      await cargarAreas();
      await cargarEjecutores();
    } catch (e) {
      mostrarMensaje(msgAreas, e.message, "error");
    }
  });
})();
