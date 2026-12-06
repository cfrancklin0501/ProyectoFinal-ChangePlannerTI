// Auditoria.html · bitácora de auditoría (semana 8). Solo Administrador: la vista v_auditoria
// devuelve 0 filas a cualquier otro rol, aunque alguien llame a la API a mano.
// Los filtros viajan como parámetros de PostgREST (consultas parametrizadas, nunca SQL armado en el navegador).
(function () {
  "use strict";
  const { listar, mostrarMensaje, ocultarMensaje } = window.CP;
  const { limpiarTexto, rutaAuditoria, camposCambiados, LIMITE_AUDITORIA } = window.LOGICA;

  const form = document.getElementById("form-filtros");
  const cuerpo = document.querySelector("#tabla-auditoria tbody");
  const msg = document.getElementById("mensaje");
  const conteo = document.getElementById("conteo");
  const ACCIONES = { INSERT: "Alta", UPDATE: "Edición", DELETE: "Eliminación", DESCARGA: "Descarga" };
  const TABLAS = Object.fromEntries([...document.getElementById("f-tabla").options].map((o) => [o.value, o.text]));

  function celda(texto) {
    const td = document.createElement("td");
    td.textContent = texto == null || texto === "" ? "—" : String(texto); // textContent: sin inyección de HTML
    return td;
  }

  async function cargar() {
    const e = form.elements;
    const filtros = {
      tabla: e.tabla.value, accion: e.accion.value, usuario: limpiarTexto(e.usuario.value),
      desde: e.desde.value, hasta: e.hasta.value
    };
    mostrarMensaje(msg, "Cargando la bitácora…", "info");
    try {
      const filas = await listar(rutaAuditoria(filtros));
      conteo.textContent = filas.length + (filas.length === 1 ? " registro" : " registros") +
        (filas.length === LIMITE_AUDITORIA ? " (los más recientes)" : "");
      if (!filas.length) {
        const tr = document.createElement("tr");
        const td = celda("No hay registros con esos filtros.");
        td.colSpan = 8;
        tr.append(td);
        cuerpo.replaceChildren(tr);
      } else {
        cuerpo.replaceChildren(...filas.map((f) => {
          const tr = document.createElement("tr");
          tr.append(
            celda(new Date(f.fecha).toLocaleString("es-HN", { dateStyle: "medium", timeStyle: "medium" })),
            celda(f.usuario_correo), celda(f.rol),
            celda(ACCIONES[f.accion] || f.accion), celda(TABLAS[f.tabla] || f.tabla),
            celda(f.registro_id), celda(camposCambiados(f.datos_anteriores, f.datos_nuevos).join(", ")),
            celda(f.ip)
          );
          return tr;
        }));
      }
      ocultarMensaje(msg);
    } catch (err) {
      conteo.textContent = "";
      mostrarMensaje(msg, err.message, "error");
    }
  }

  form.addEventListener("submit", (ev) => { ev.preventDefault(); cargar(); });
  for (const n of ["tabla", "accion", "desde", "hasta"]) form.elements[n].addEventListener("change", cargar);
  document.getElementById("btn-limpiar").addEventListener("click", () => { form.reset(); cargar(); });

  window.AUTH.proteger(["Administrador"]).then((perfil) => { if (perfil) cargar(); });
})();
