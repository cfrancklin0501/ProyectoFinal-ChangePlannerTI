// CambiosSemanal.html · MCI (semana 9, migración 14; reemplaza al Resumen semanal)
// Tabla dinámica y gráfica de barras de los cambios por Área y Estatus RFC en un rango de días.
// Lee la vista v_mci (conteos agregados). Cada una se exporta como imagen PNG para presentarla a gerencia.
// Todo se dibuja sin librerías: la gráfica en SVG y la imagen de la tabla en un canvas (la CSP no deja cargar nada externo).
(function () {
  "use strict";
  const { listar, rpc, hoy, mostrarMensaje, ocultarMensaje } = window.CP;
  const L = window.LOGICA;
  const SVG = "http://www.w3.org/2000/svg";
  const FUENTE = "Segoe UI, Calibri, Arial, sans-serif";
  // Colores de la marca para textos y líneas de la lámina (la imagen sale igual en modo día y noche)
  const C = { titulo: "#013864", texto: "#1F5F99", linea: "#D6E6F0", eje: "#9DB8CC", fondo: "#FFFFFF", cabecera: "#BDD7EE", raya: "#F3F8FC" };

  const form = document.getElementById("filtros-mci");
  const desde = document.getElementById("mci-desde");
  const hasta = document.getElementById("mci-hasta");
  const msg = document.getElementById("mensaje");
  const tabla = document.getElementById("tabla-mci");
  const resumen = document.getElementById("mci-resumen");
  const lienzo = document.getElementById("grafica-mci");
  const btnTabla = document.getElementById("btn-imagen-tabla");
  const btnGrafica = document.getElementById("btn-imagen-grafica");
  let pivote = null;
  let consulta = 0;

  const el = (etiqueta, clase, texto) => {
    const n = document.createElement(etiqueta);
    if (clase) n.className = clase;
    if (texto !== undefined) n.textContent = texto;
    return n;
  };
  function svg(etiqueta, atributos, texto) {
    const n = document.createElementNS(SVG, etiqueta);
    for (const [k, v] of Object.entries(atributos || {})) n.setAttribute(k, v);
    if (texto !== undefined) n.textContent = texto;
    return n;
  }
  const numero = (v) => String(v);

  // Aclara (+) u oscurece (−) un color #RRGGBB, para las caras de la barra en 3D
  function tono(hex, cantidad) {
    const n = parseInt(hex.slice(1), 16);
    const canal = (c) => Math.max(0, Math.min(255, Math.round(cantidad > 0 ? c + (255 - c) * cantidad : c * (1 + cantidad))));
    const r = canal(n >> 16), g = canal((n >> 8) & 255), b = canal(n & 255);
    return "#" + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
  }

  // ---- Tabla dinámica ----
  function pintarTabla(p) {
    const filaCab = el("tr");
    filaCab.append(el("th", "", "Área"));
    for (const c of p.columnas) {
      const th = el("th");
      th.scope = "col";
      const chip = el("i", "chip-estatus");
      chip.style.setProperty("--color", c.color);
      th.append(chip, document.createTextNode(c.nombre));
      filaCab.append(th);
    }
    filaCab.append(el("th", "col-total", "Total general"));
    filaCab.firstChild.scope = "col";

    const cuerpo = el("tbody");
    if (!p.areas.length) {
      const td = el("td", "vacio", "No hay cambios registrados en este rango de días.");
      td.colSpan = p.columnas.length + 2;
      const tr = el("tr");
      tr.append(td);
      cuerpo.append(tr);
    }
    p.areas.forEach((a, i) => {
      const tr = el("tr");
      tr.style.setProperty("--i", i);
      const th = el("th", "", a.nombre);
      th.scope = "row";
      tr.append(th);
      for (const c of p.columnas) tr.append(el("td", "", a.celdas[c.nombre] ? String(a.celdas[c.nombre]) : ""));
      tr.append(el("td", "col-total", String(a.total)));
      cuerpo.append(tr);
    });

    const pie = el("tfoot");
    if (p.areas.length) {
      const tr = el("tr");
      const th = el("th", "", "Total general");
      th.scope = "row";
      tr.append(th);
      for (const c of p.columnas) tr.append(el("td", "", String(c.total)));
      tr.append(el("td", "col-total", String(p.total)));
      pie.append(tr);
    }
    const cab = el("thead");
    cab.append(filaCab);
    tabla.replaceChildren(cab, cuerpo, pie);
  }

  // ---- Gráfica de barras en 3D (como la del reporte) ----
  function crearGrafica(p, titulo) {
    const W = 1100;
    const izq = 64, der = W - 34, arriba = 92, abajo = 470;
    const columnasLeyenda = 3;
    const filasLeyenda = Math.max(1, Math.ceil(p.columnas.length / columnasLeyenda));
    const H = abajo + 66 + filasLeyenda * 30 + 18;
    const raiz = svg("svg", { viewBox: "0 0 " + W + " " + H, xmlns: SVG, "font-family": FUENTE, class: "svg-mci" });
    raiz.append(svg("title", {}, titulo));
    raiz.append(svg("rect", { x: 0, y: 0, width: W, height: H, rx: 14, fill: C.fondo }));
    raiz.append(svg("text", { x: W / 2, y: 50, "text-anchor": "middle", "font-size": 26, "font-weight": 700, fill: C.titulo }, titulo));

    const escala = L.escalaMci(p.maximo);
    const alto = abajo - arriba;
    const y = (v) => abajo - (v / escala.tope) * alto;
    const ejes = svg("g", { class: "mci-ejes" });
    for (const m of escala.marcas) {
      ejes.append(svg("line", { x1: izq, x2: der, y1: y(m), y2: y(m), stroke: m === 0 ? C.eje : C.linea, "stroke-width": 1 }));
      ejes.append(svg("text", { x: izq - 12, y: y(m) + 5, "text-anchor": "end", "font-size": 14, fill: C.texto }, numero(m)));
    }
    raiz.append(ejes);

    const ancho = (der - izq) / Math.max(1, p.areas.length);
    const barras = svg("g", { class: "mci-barras" });
    let orden = 0;
    p.areas.forEach((a, ia) => {
      const presentes = p.columnas.filter((c) => a.celdas[c.nombre]);
      const separacion = 5;
      const bw = Math.min(30, (ancho * 0.8 - separacion * (presentes.length - 1)) / Math.max(1, presentes.length));
      const prof = Math.max(4, Math.min(9, bw * 0.32));
      const contenido = presentes.length * bw + (presentes.length - 1) * separacion;
      let x = izq + ia * ancho + (ancho - contenido) / 2;
      for (const c of presentes) {
        const v = a.celdas[c.nombre];
        const yv = y(v);
        const h = abajo - yv;
        const g = svg("g", { class: "barra-mci" });
        g.style.setProperty("--i", orden++);
        g.append(svg("title", {}, a.nombre + " · " + c.nombre + ": " + v));
        g.append(svg("polygon", { points: [x + bw, abajo, x + bw + prof, abajo - prof, x + bw + prof, yv - prof, x + bw, yv].join(" "), fill: tono(c.color, -0.28) }));
        g.append(svg("rect", { x, y: yv, width: bw, height: h, fill: c.color }));
        g.append(svg("polygon", { points: [x, yv, x + prof, yv - prof, x + bw + prof, yv - prof, x + bw, yv].join(" "), fill: tono(c.color, 0.35) }));
        g.append(svg("text", { x: x + (bw + prof) / 2, y: yv - prof - 7, "text-anchor": "middle", "font-size": 15, "font-weight": 700, fill: c.nombre === "Fallido" ? "#B00000" : C.texto }, String(v)));
        barras.append(g);
        x += bw + separacion;
      }
      const etiqueta = svg("text", { x: izq + ia * ancho + ancho / 2, y: abajo + 28, "text-anchor": "middle", "font-size": 15, "font-weight": 600, fill: C.texto }, a.nombre);
      barras.append(etiqueta);
    });
    raiz.append(barras);

    // Leyenda en tres columnas
    const leyenda = svg("g", { class: "mci-leyenda" });
    const colAncho = (der - izq) / columnasLeyenda;
    p.columnas.forEach((c, i) => {
      const lx = izq + (i % columnasLeyenda) * colAncho;
      const ly = abajo + 66 + Math.floor(i / columnasLeyenda) * 30;
      leyenda.append(svg("rect", { x: lx, y: ly - 12, width: 14, height: 14, rx: 2, fill: c.color, stroke: tono(c.color, -0.25), "stroke-width": 1 }));
      leyenda.append(svg("text", { x: lx + 22, y: ly, "font-size": 15, "font-weight": 600, fill: C.texto }, c.nombre));
    });
    raiz.append(leyenda);
    return raiz;
  }

  function pintarGrafica(p) {
    if (!p.areas.length) {
      lienzo.replaceChildren(el("p", "vacio", "No hay cambios registrados en este rango de días."));
      return;
    }
    lienzo.replaceChildren(crearGrafica(p, L.tituloMci(desde.value, hasta.value)));
  }

  // ---- Cargar ----
  async function cargar() {
    const ruta = L.rutaMci(desde.value, hasta.value);
    if (!ruta) return;
    if (desde.value > hasta.value) {
      mostrarMensaje(msg, "La fecha «Desde» no puede ser posterior a «Hasta».", "error");
      return;
    }
    const mia = ++consulta;
    mostrarMensaje(msg, "Cargando…", "info");
    btnTabla.disabled = btnGrafica.disabled = true;
    try {
      const filas = await listar(ruta);
      if (mia !== consulta) return; // llegó otra consulta más nueva
      pivote = L.pivoteMci(filas);
      pintarTabla(pivote);
      pintarGrafica(pivote);
      resumen.textContent = L.tituloMci(desde.value, hasta.value) + " · " + pivote.total +
        (pivote.total === 1 ? " cambio" : " cambios") + " en " + pivote.areas.length + (pivote.areas.length === 1 ? " área." : " áreas.");
      btnTabla.disabled = btnGrafica.disabled = !pivote.areas.length;
      ocultarMensaje(msg);
    } catch (e) {
      if (mia === consulta) mostrarMensaje(msg, e.message, "error");
    }
  }

  // ---- Exportar como imagen (PNG al doble de resolución, para proyectar o pegar en una presentación) ----
  function descargar(blob, nombre) {
    const url = URL.createObjectURL(blob);
    const a = el("a");
    a.href = url;
    a.download = nombre;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  const aPng = (canvas) => new Promise((ok, mal) => canvas.toBlob((b) => (b ? ok(b) : mal(new Error("No se pudo crear la imagen."))), "image/png"));

  async function exportarGrafica() {
    const titulo = L.tituloMci(desde.value, hasta.value);
    const copia = crearGrafica(pivote, titulo); // sin animación: la imagen sale con las barras completas
    const [, , W, H] = copia.getAttribute("viewBox").split(" ").map(Number);
    const escala = 2;
    copia.setAttribute("width", W * escala);
    copia.setAttribute("height", H * escala);
    const texto = new XMLSerializer().serializeToString(copia);
    const url = URL.createObjectURL(new Blob([texto], { type: "image/svg+xml;charset=utf-8" }));
    try {
      const img = new Image();
      await new Promise((ok, mal) => { img.onload = ok; img.onerror = () => mal(new Error("No se pudo dibujar la gráfica.")); img.src = url; });
      const canvas = el("canvas");
      canvas.width = W * escala;
      canvas.height = H * escala;
      canvas.getContext("2d").drawImage(img, 0, 0);
      descargar(await aPng(canvas), L.archivoMci("grafica", desde.value, hasta.value));
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function exportarTabla() {
    const p = pivote;
    const titulo = L.tituloMci(desde.value, hasta.value) + " · Tabla dinámica";
    const escala = 2, pad = 28, altoFila = 34, altoLinea = 19, maxEncabezado = 128;
    const medir = el("canvas").getContext("2d");
    const ancho = (t, peso) => { medir.font = peso + " 15px " + FUENTE; return medir.measureText(t).width; };
    // Encabezados largos en varias líneas («Pendiente de / Aprobación / Local HN»), como en la pantalla
    function partir(texto) {
      const lineas = [];
      for (const palabra of texto.split(" ")) {
        const ultima = lineas[lineas.length - 1];
        if (ultima && ancho(ultima + " " + palabra, 700) <= maxEncabezado) lineas[lineas.length - 1] = ultima + " " + palabra;
        else lineas.push(palabra);
      }
      return lineas;
    }
    const cols = [{ lineas: ["Área"], w: Math.max(...p.areas.map((a) => ancho(a.nombre, 600)), ancho("Total general", 700)) + 36 }]
      .concat(p.columnas.map((c) => { const lineas = partir(c.nombre); return { lineas, w: Math.max(...lineas.map((l) => ancho(l, 700))) + 46 }; }))
      .concat([{ lineas: ["Total", "general"], w: ancho("general", 700) + 40 }]);
    const altoCab = 18 + Math.max(...cols.map((c) => c.lineas.length)) * altoLinea;
    const anchoTabla = cols.reduce((s, c) => s + c.w, 0);
    medir.font = "700 20px " + FUENTE;
    const W = Math.max(anchoTabla, medir.measureText(titulo).width) + pad * 2;
    const H = pad + 44 + altoCab + (p.areas.length + 1) * altoFila + pad;
    const canvas = el("canvas");
    canvas.width = W * escala;
    canvas.height = H * escala;
    const g = canvas.getContext("2d");
    g.scale(escala, escala);
    g.fillStyle = C.fondo;
    g.fillRect(0, 0, W, H);
    g.fillStyle = C.titulo;
    g.font = "700 20px " + FUENTE;
    g.textBaseline = "middle";
    g.fillText(titulo, pad, pad + 14);

    let y = pad + 44;
    const x0 = pad;
    // Cabecera
    g.fillStyle = C.cabecera;
    g.fillRect(x0, y, anchoTabla, altoCab);
    let x = x0;
    g.font = "700 15px " + FUENTE;
    cols.forEach((c, i) => {
      // Alineado abajo, como una tabla dinámica de Excel
      const yPrimera = y + altoCab - 9 - (c.lineas.length - 0.5) * altoLinea;
      const conChip = i > 0 && i < cols.length - 1;
      if (conChip) {
        g.fillStyle = p.columnas[i - 1].color;
        g.fillRect(x + 12, yPrimera - 5, 10, 10);
        g.strokeStyle = "rgba(0,0,0,0.2)";
        g.strokeRect(x + 12, yPrimera - 5, 10, 10);
      }
      g.fillStyle = C.titulo;
      g.textAlign = "left";
      c.lineas.forEach((l, k) => g.fillText(l, x + (conChip ? 28 : 12), yPrimera + k * altoLinea));
      x += c.w;
    });
    y += altoCab;

    const fila = (celdas, fondo, peso) => {
      g.fillStyle = fondo;
      g.fillRect(x0, y, anchoTabla, altoFila);
      g.strokeStyle = C.linea;
      g.beginPath(); g.moveTo(x0, y + altoFila); g.lineTo(x0 + anchoTabla, y + altoFila); g.stroke();
      let cx = x0;
      celdas.forEach((t, i) => {
        g.font = (i === 0 || i === celdas.length - 1 ? 700 : peso) + " 15px " + FUENTE;
        g.fillStyle = C.titulo;
        g.textAlign = i === 0 ? "left" : "center";
        g.fillText(t, i === 0 ? cx + 12 : cx + cols[i].w / 2, y + altoFila / 2);
        cx += cols[i].w;
      });
      y += altoFila;
    };
    p.areas.forEach((a, i) => fila([a.nombre, ...p.columnas.map((c) => (a.celdas[c.nombre] ? String(a.celdas[c.nombre]) : "")), String(a.total)], i % 2 ? C.raya : C.fondo, 500));
    fila(["Total general", ...p.columnas.map((c) => String(c.total)), String(p.total)], C.cabecera, 700);
    descargar(await aPng(canvas), L.archivoMci("tabla", desde.value, hasta.value));
  }

  function conBoton(boton, accion) {
    boton.addEventListener("click", async () => {
      if (!pivote || !pivote.areas.length) return;
      boton.disabled = true;
      try {
        await accion();
        mostrarMensaje(msg, "Imagen descargada. Puedes pegarla en tu presentación.", "ok");
      } catch (e) {
        mostrarMensaje(msg, e.message, "error");
      } finally {
        boton.disabled = false;
      }
    });
  }
  conBoton(btnTabla, exportarTabla);
  conBoton(btnGrafica, exportarGrafica);

  // ---- Rango de días ----
  function fijarRango(r) {
    desde.value = r.desde;
    hasta.value = r.hasta;
    cargar();
  }
  form.addEventListener("click", (ev) => {
    const b = ev.target.closest("button[data-rango]");
    if (!b) return;
    const h = hoy();
    if (b.dataset.rango === "semana") fijarRango(L.semanaDe(h));
    if (b.dataset.rango === "anterior") {
      const d = new Date(h + "T00:00:00");
      d.setDate(d.getDate() - 7);
      fijarRango(L.semanaDe(d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0")));
    }
    if (b.dataset.rango === "mes") {
      const [a, m] = h.split("-").map(Number);
      const ultimo = new Date(a, m, 0).getDate();
      fijarRango({ desde: h.slice(0, 8) + "01", hasta: h.slice(0, 8) + String(ultimo).padStart(2, "0") });
    }
  });
  desde.addEventListener("change", cargar);
  hasta.addEventListener("change", cargar);
  form.addEventListener("submit", (ev) => { ev.preventDefault(); cargar(); });

  // ---- Aprobación semanal (semana 10) ----
  // El Aprobador (o la cuenta local con «Aprobar semanas») aprueba o rechaza; el Administrador la ve en lectura.
  // aprobar_semana vuelve a comprobar el rol, el usuario, la fecha y que todos los cambios estén ejecutados.
  const tarjetaAprob = document.getElementById("aprobacion-semanal");
  const tablaSemanas = document.getElementById("tabla-semanas");
  const ayudaAprob = document.getElementById("aprobacion-ayuda");
  const msgAprob = document.getElementById("msg-aprobacion");
  const formDecision = document.getElementById("form-decision");
  const msgDecision = document.getElementById("msg-decision");
  const btnConfirmar = document.getElementById("decision-confirmar");
  let decide = false;
  let miNombre = "";
  let eleccion = null; // { fila, decision }

  const fechaCorta = (iso) => (iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) : "");
  const CLASE_ESTADO = { Abierta: "estado-abierta", Aprobada: "estado-aprobado", Rechazada: "estado-rechazado" };

  function cerrarDecision() {
    eleccion = null;
    formDecision.hidden = true;
    msgDecision.hidden = true;
    for (const tr of tablaSemanas.tBodies[0].rows) tr.classList.remove("elegida");
  }

  function abrirDecision(fila, decision, tr) {
    cerrarDecision();
    eleccion = { fila, decision };
    tr.classList.add("elegida");
    const aprobar = decision === "Aprobada";
    document.getElementById("decision-titulo").textContent =
      (aprobar ? "Aprobar" : "Rechazar") + " la semana " + fila.etiqueta + " (" + fechaCorta(fila.desde) + " al " + fechaCorta(fila.hasta) + ")";
    document.getElementById("decision-quien").textContent = miNombre;
    document.getElementById("decision-obligatorio").textContent = aprobar ? "(opcional)" : "(obligatorio para rechazar, mínimo 5 caracteres)";
    document.getElementById("decision-efecto").textContent = aprobar
      ? "Al aprobarla, sus " + fila.total + " cambios quedan cerrados: ya no se podrán registrar, editar ni eliminar cambios en esa semana."
      : "Al rechazarla, sus cambios quedan marcados como rechazados y la semana se puede revisar y decidir de nuevo.";
    formDecision.elements.fecha.value = hoy();
    formDecision.elements.fecha.max = hoy();
    formDecision.elements.comentarios.value = "";
    btnConfirmar.textContent = aprobar ? "Confirmar aprobación" : "Confirmar rechazo";
    btnConfirmar.className = aprobar ? "" : "btn-peligro";
    formDecision.hidden = false;
    formDecision.elements.comentarios.focus();
  }

  function pintarSemanas(filas) {
    const cuerpo = el("tbody");
    tablaSemanas.querySelector("th.col-acciones").hidden = !decide;
    if (!filas.length) {
      const td = el("td", "vacio", "Todavía no hay semanas con cambios registrados.");
      td.colSpan = 7;
      const tr = el("tr");
      tr.append(td);
      cuerpo.append(tr);
    }
    filas.forEach((f, i) => {
      const tr = el("tr");
      tr.style.setProperty("--i", i);
      const th = el("th", "", f.etiqueta);
      th.scope = "row";
      const estado = el("td");
      estado.append(el("span", "insignia " + (CLASE_ESTADO[f.estado] || ""), f.estado));
      const decision = el("td", "decision", f.aprobadoPor ? f.aprobadoPor + " · " + fechaCorta(f.fechaAprobacion) : "—");
      tr.append(th, el("td", "", fechaCorta(f.desde) + " al " + fechaCorta(f.hasta)), el("td", "", String(f.total)),
        el("td", f.sinEjecutar ? "con-pendientes" : "", String(f.sinEjecutar)), estado, decision);
      if (decide) {
        const td = el("td");
        const caja = el("div", "acciones-semana");
        const bAprobar = el("button", "btn-mini", "Aprobar");
        bAprobar.type = "button";
        bAprobar.disabled = !f.puedeAprobar;
        bAprobar.setAttribute("aria-label", "Aprobar la semana " + f.etiqueta);
        if (f.motivo) bAprobar.title = f.motivo;
        bAprobar.addEventListener("click", () => abrirDecision(f, "Aprobada", tr));
        const bRechazar = el("button", "btn-mini btn-peligro", "Rechazar");
        bRechazar.type = "button";
        bRechazar.disabled = !f.puedeRechazar;
        bRechazar.setAttribute("aria-label", "Rechazar la semana " + f.etiqueta);
        bRechazar.addEventListener("click", () => abrirDecision(f, "Rechazada", tr));
        caja.append(bAprobar, bRechazar);
        td.append(caja);
        tr.append(td);
      }
      cuerpo.append(tr);
    });
    tablaSemanas.tBodies[0].replaceWith(cuerpo);
  }

  async function cargarSemanas() {
    cerrarDecision();
    try {
      const [resumenes, pendientes] = await Promise.all([
        listar("v_resumen_semana?select=anio,semana,fecha_inicio,fecha_fin,estado_semana,total_cambios,aprobado_por,fecha_aprobacion" +
          "&total_cambios=gt.0&order=anio.desc,semana.desc&limit=" + L.LIMITE_SEMANAS_APROBACION),
        listar("v_cambios_detalle?select=semana_anio,semana_num&etapa=neq.Ejecutado&limit=5000")
      ]);
      pintarSemanas(L.semanasAprobacion(resumenes, L.contarSinEjecutar(pendientes)));
    } catch (e) {
      mostrarMensaje(msgAprob, e.message, "error");
    }
  }

  formDecision.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (!eleccion) return;
    const { fila, decision } = eleccion;
    const fecha = formDecision.elements.fecha.value;
    const comentarios = formDecision.elements.comentarios.value;
    const error = L.validarDecisionSemana(decision, fecha, comentarios, hoy());
    if (error) {
      mostrarMensaje(msgDecision, error, "error");
      return;
    }
    btnConfirmar.disabled = true;
    try {
      await rpc("aprobar_semana", {
        p_anio: fila.anio, p_semana: fila.semana, p_decision: decision,
        p_aprobado_por: miNombre, p_fecha_aprobacion: fecha, p_comentarios: comentarios
      });
      await cargarSemanas();
      mostrarMensaje(msgAprob, "Semana " + fila.etiqueta + (decision === "Aprobada" ? " aprobada." : " rechazada."), "ok");
    } catch (e) {
      mostrarMensaje(msgDecision, e.message, "error");
    } finally {
      btnConfirmar.disabled = false;
    }
  });
  document.getElementById("decision-cancelar").addEventListener("click", cerrarDecision);

  function iniciarAprobacion(perfil) {
    decide = window.AUTH.puede(perfil, "aprobar", ["Aprobador"]);
    const ve = decide || (perfil.tipo !== "local" && perfil.rol === "Administrador");
    if (!ve) return;
    miNombre = perfil.nombre_completo || "";
    ayudaAprob.textContent = decide
      ? "Aprueba la semana cuando todos sus cambios estén en Ejecutado, o recházala con un comentario. Una semana aprobada ya no admite cambios."
      : "Solo un Aprobador puede aprobar o rechazar las semanas (quien registra no aprueba). Aquí ves su estado.";
    tarjetaAprob.hidden = false;
    cargarSemanas();
  }

  window.AUTH.proteger(null).then((perfil) => {
    if (!perfil) return;
    iniciarAprobacion(perfil);
    const semana = L.semanaDe(hoy());
    desde.value = semana.desde;
    hasta.value = semana.hasta;
    cargar();
  });
})();
