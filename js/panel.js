// Panel.html · panel de administración (semana 9). Solo Administrador.
// - Métrica clave: tasa de éxito de los cambios ejecutados (LOGICA.metricasPanel).
// - Embudo principal: Registrado → Aprobado en sesión → Ejecutado → Exitoso (LOGICA.embudoCambios).
// - Exportación: reporte CSV para Excel (LOGICA.reportePanelCsv) e impresión / PDF.
// - Próximos feriados (integración externa, js/feriados.js).
// La vista v_cambios_detalle solo devuelve filas a Aprobador y Administrador: el permiso lo pone el servidor.
(function () {
  "use strict";
  const { listar, mostrarMensaje, ocultarMensaje, hoy, SEPARADOR_CSV } = window.CP;
  const L = window.LOGICA;

  const form = document.getElementById("filtros-panel");
  const msg = document.getElementById("mensaje");
  const seccion = document.getElementById("panel");
  let filas = [];

  const formato = (n) => (n == null ? "–" : String(n).replace(".", ","));
  const pct = (n) => (n == null ? "–" : formato(n) + " %");
  function texto(id, valor) { document.getElementById(id).textContent = valor; }

  function periodo(tipo) {
    const h = new Date();
    if (tipo === "mes") return [L.fechaIso(new Date(h.getFullYear(), h.getMonth(), 1)), hoy()];
    if (tipo === "anio") return [h.getFullYear() + "-01-01", hoy()];
    return [L.fechaIso(new Date(Date.now() - 89 * 86400000)), hoy()];
  }

  function pintarMetricas() {
    const m = L.metricasPanel(filas);
    texto("m-tasa", pct(m.tasaExito));
    texto("m-tasa-det", m.ejecutados ? m.exitosos + " exitosos de " + m.ejecutados + " ejecutados" : "Aún no hay cambios ejecutados");
    texto("m-total", m.total);
    texto("m-ejecutados", m.ejecutados);
    texto("m-ejecutados-det", m.fallidos + " fallidos · " + m.revertidos + " revertidos");
    texto("m-proceso", m.enProceso);
    texto("m-dias", formato(m.diasPromedio));
  }

  function pintarEmbudo() {
    const lista = document.getElementById("embudo");
    lista.replaceChildren(...L.embudoCambios(filas).map((p) => {
      const li = document.createElement("li");
      li.className = "embudo-paso";
      const barra = document.createElement("span");
      barra.className = "embudo-barra";
      // Ancho de la barra: atributo de datos + clase, sin estilos en línea (la CSP los bloquea)
      barra.dataset.ancho = String(Math.round((p.delTotal || 0) / 5) * 5);
      const nombre = document.createElement("strong");
      nombre.textContent = p.paso;
      const valor = document.createElement("span");
      valor.className = "embudo-valor";
      valor.textContent = p.cantidad + " · " + pct(p.delTotal) +
        (p.delAnterior == null ? "" : " (" + pct(p.delAnterior) + " del paso anterior)");
      li.append(barra, nombre, valor);
      return li;
    }));
  }

  function pintarAreas() {
    const cuerpo = document.querySelector("#tabla-areas tbody");
    const areas = L.porAreaPanel(filas);
    if (!areas.length) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = 5;
      td.textContent = "No hay cambios en el período.";
      tr.append(td);
      cuerpo.replaceChildren(tr);
      return;
    }
    cuerpo.replaceChildren(...areas.map((a) => {
      const tr = document.createElement("tr");
      for (const v of [a.area, a.total, a.ejecutados, a.exitosos, pct(a.tasaExito)]) {
        const td = document.createElement("td");
        td.textContent = String(v);
        tr.append(td);
      }
      return tr;
    }));
  }

  async function pintarFeriados() {
    const ul = document.getElementById("feriados");
    const desde = hoy();
    const hasta = L.fechaIso(new Date(Date.now() + 90 * 86400000));
    const lista = window.FERIADOS ? await window.FERIADOS.entre(desde, hasta) : [];
    ul.replaceChildren(...(lista.length ? lista : [null]).map((f) => {
      const li = document.createElement("li");
      li.textContent = f ? f.fecha + " · " + f.nombre : "Sin feriados en los próximos 90 días (o el servicio no respondió).";
      return li;
    }));
  }

  async function cargar() {
    const e = form.elements;
    if (!e.desde.value || !e.hasta.value || e.desde.value > e.hasta.value) {
      mostrarMensaje(msg, "Elige un período válido: «Desde» no puede ser después de «Hasta».", "error");
      return;
    }
    seccion.classList.add("cargando");
    mostrarMensaje(msg, "Cargando el panel…", "info");
    try {
      filas = (await listar(L.rutaPanel(e.desde.value, e.hasta.value))) || [];
      pintarMetricas();
      pintarEmbudo();
      pintarAreas();
      if (filas.length === L.LIMITE_PANEL) mostrarMensaje(msg, "Se muestran los primeros " + L.LIMITE_PANEL + " cambios: acorta el período.", "info");
      else ocultarMensaje(msg);
    } catch (err) {
      mostrarMensaje(msg, err.message, "error");
    } finally {
      seccion.classList.remove("cargando");
    }
  }

  function descargarCsv() {
    const e = form.elements;
    const contenido = L.reportePanelCsv(filas, e.desde.value, e.hasta.value, SEPARADOR_CSV);
    const url = URL.createObjectURL(new Blob(["﻿" + contenido], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = L.archivoReportePanel(e.desde.value, e.hasta.value);
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    texto("reporte-estado", "Reporte descargado: " + filas.length + " cambios.");
  }

  for (const b of form.querySelectorAll("[data-periodo]")) {
    b.addEventListener("click", () => {
      const [d, h] = periodo(b.dataset.periodo);
      form.elements.desde.value = d;
      form.elements.hasta.value = h;
      cargar();
    });
  }
  form.addEventListener("change", cargar);
  form.addEventListener("submit", (ev) => { ev.preventDefault(); cargar(); });
  document.getElementById("btn-csv").addEventListener("click", descargarCsv);
  document.getElementById("btn-imprimir").addEventListener("click", () => window.print());

  window.AUTH.proteger(["Administrador"]).then((perfil) => {
    if (!perfil) return;
    const [d, h] = periodo("trimestre");
    form.elements.desde.value = d;
    form.elements.hasta.value = h;
    cargar();
    pintarFeriados();
  });
})();
