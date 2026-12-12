// index.html · Bienvenida: tablero gerencial animado
// Indicadores, calendario, tendencia semanal, barras por área, clasificación, avance de aprobación y tabla dinámica.
// Lee la vista v_tablero (conteos agregados). La ven los tres roles.
// Los cálculos viven en js/logica.js (con pruebas unitarias); aquí solo se dibuja y se anima.
(function () {
  "use strict";
  const { listar, hoy, mostrarMensaje, ocultarMensaje } = window.CP;
  const L = window.LOGICA;
  const META_EXITO_MCI = 97; // % de cambios exitosos sobre los ejecutados (MCI 1 propuesto para 2027)

  // Orden fijo y color por resultado, con la paleta de la marca (siempre con leyenda y etiqueta, nunca solos)
  const RESULTADOS = [
    { nombre: "Exitoso",   color: "#01C2D4" },  // azul innovación
    { nombre: "Fallido",   color: "#FFB91D" },  // naranja
    { nombre: "Revertido", color: "var(--serie-revertido, #013864)" },  // azul oscuro (más claro en modo noche)
    { nombre: "Pendiente", color: "#A8A79E" }   // gris neutro
  ];
  const ORDEN_COLUMNAS = {
    resultado: RESULTADOS.map((r) => r.nombre),
    clasificacion: ["Estándar", "Normal", "Emergencia"],
    estado: ["Por aprobar", "Aprobado", "Rechazado"]
  };
  const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto",
                 "Septiembre", "Octubre", "Noviembre", "Diciembre"];
  const SEMANAS_EN_GRAFICO = 12;

  const seccion = document.getElementById("tablero");
  const f = document.getElementById("filtros").elements;
  const msg = document.getElementById("mensaje");
  const grafico = document.getElementById("grafico");
  const tooltip = document.getElementById("tooltip");
  const selColumnas = document.getElementById("pivote-columnas");

  let filas = [];          // filas de v_tablero ya filtradas por fecha
  let mesVisible = null;   // { anio, mes } del calendario
  const nf = new Intl.NumberFormat("es");
  const nf1 = new Intl.NumberFormat("es", { maximumFractionDigits: 1 });
  const pct = (a, b) => { const p = L.porcentaje(a, b); return p === null ? "–" : nf1.format(p) + " %"; };
  const sinMovimiento = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---- Animaciones ----
  // Cuenta desde el valor que se ve ahora hasta el nuevo (también al cambiar filtros)
  function animarNumero(el, valor, esPorcentaje) {
    if (valor === null || valor === undefined) { el.textContent = "–"; el.dataset.valor = ""; return; }
    const formato = (v) => (esPorcentaje ? nf1.format(Math.round(v * 10) / 10) + " %" : nf.format(Math.round(v)));
    const desde = Number(el.dataset.valor) || 0;
    el.dataset.valor = valor;
    if (sinMovimiento || desde === valor) { el.textContent = formato(valor); return; }
    const inicio = performance.now();
    const duracion = 900;
    function paso(ahora) {
      const t = Math.min(1, (ahora - inicio) / duracion);
      const suave = 1 - Math.pow(1 - t, 3);
      el.textContent = formato(desde + (valor - desde) * suave);
      if (t < 1 && el.dataset.valor === String(valor)) requestAnimationFrame(paso);
    }
    requestAnimationFrame(paso);
  }

  // Aplica estilos finales en el siguiente cuadro para que la transición CSS arranque desde cero
  const despues = (fn) => requestAnimationFrame(() => requestAnimationFrame(fn));

  // ---- Períodos rápidos ----
  function periodo(tipo) {
    const h = hoy();
    f.hasta.value = h;
    if (tipo === "mes") f.desde.value = h.slice(0, 8) + "01";
    else if (tipo === "anio") f.desde.value = h.slice(0, 5) + "01-01";
    else f.desde.value = "2000-01-01";
  }

  // ---- Datos ----
  async function cargar() {
    if (!f.desde.value || !f.hasta.value) return;
    if (f.desde.value > f.hasta.value) {
      mostrarMensaje(msg, "La fecha «Desde» no puede ser posterior a «Hasta».", "error");
      return;
    }
    seccion.classList.add("actualizando");
    try {
      filas = await listar(
        "v_tablero?select=*&fecha_ingreso=gte." + f.desde.value + "&fecha_ingreso=lte." + f.hasta.value
      );
      mesVisible = { anio: Number(f.hasta.value.slice(0, 4)), mes: Number(f.hasta.value.slice(5, 7)) };
      llenarAreas();
      if (!filas.length) mostrarMensaje(msg, "No hay cambios registrados en ese período.", "info");
      else ocultarMensaje(msg);
    } catch (e) {
      filas = [];
      mostrarMensaje(msg, e.message, "error");
    }
    seccion.classList.remove("cargando", "actualizando");
    seccion.classList.add("listo");
    pintar();
  }

  function llenarAreas() {
    const elegida = f.area.value;
    const areas = [...new Set(filas.map((x) => x.area))].sort((a, b) => a.localeCompare(b, "es"));
    f.area.replaceChildren(new Option("Todas las áreas", ""));
    for (const a of areas) f.area.append(new Option(a, a));
    f.area.value = areas.includes(elegida) ? elegida : "";
  }

  const visibles = () => (f.area.value ? filas.filter((x) => x.area === f.area.value) : filas);

  // ---- Indicadores ----
  function pintarKpis(r) {
    animarNumero(document.getElementById("kpi-total"), r.total);
    animarNumero(document.getElementById("kpi-ejecutado"), r.ejecutado);
    animarNumero(document.getElementById("kpi-exito"), r.tasaExito, true);
    animarNumero(document.getElementById("kpi-fallo"), r.tasaFallo, true);
    animarNumero(document.getElementById("kpi-pendiente"), r.pendientes);
    const det = (n) => (r.ejecutado ? nf.format(n) + " de " + nf.format(r.ejecutado) + " ejecutados" : "Sin cambios ejecutados");
    document.getElementById("kpi-exito-det").textContent = det(r.exitos);
    document.getElementById("kpi-fallo-det").textContent = det(r.fallos);
    // Meta MCI de Seguridad TI (presentación de estadísticas 2026, propuesta 2027): 97 % de éxito en cambios aplicados
    const meta = document.getElementById("kpi-exito-meta");
    meta.className = "kpi-meta";
    meta.textContent = "";
    if (r.tasaExito !== null) {
      const cumple = r.tasaExito >= META_EXITO_MCI;
      meta.classList.add(cumple ? "cumple" : "no-cumple");
      meta.textContent = (cumple ? "Cumple" : "Bajo") + " la meta MCI de " + META_EXITO_MCI + " %";
    }
  }

  // ---- Calendario del mes: intensidad según los cambios del día ----
  function pintarCalendario(lista) {
    if (!mesVisible) return;
    const { anio, mes } = mesVisible;
    document.getElementById("cal-mes").textContent = MESES[mes - 1] + " " + anio;
    const porDia = L.cambiosPorDia(lista);
    const dias = L.diasDelMes(anio, mes);
    const maximo = Math.max(1, ...dias.filter(Boolean).map((d) => porDia[d] || 0));
    const hoyIso = hoy();
    const cal = document.getElementById("calendario");
    const cabecera = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"].map((t) => {
      const s = document.createElement("span");
      s.className = "cal-dia-semana";
      s.textContent = t;
      return s;
    });
    const celdas = dias.map((iso, i) => {
      const c = document.createElement("span");
      c.style.setProperty("--d", i);
      if (!iso) { c.className = "cal-vacio"; return c; }
      const n = porDia[iso] || 0;
      const nivel = n ? Math.max(1, Math.ceil((n / maximo) * 4)) : 0;
      c.className = "cal-dia nivel-" + nivel + (iso === hoyIso ? " cal-hoy" : "");
      c.setAttribute("role", "gridcell");
      c.textContent = Number(iso.slice(8));
      c.title = Number(iso.slice(8)) + " de " + MESES[mes - 1].toLowerCase() + ": " +
        (n ? nf.format(n) + (n === 1 ? " cambio" : " cambios") : "sin cambios");
      return c;
    });
    cal.replaceChildren(...cabecera, ...celdas);
  }

  function moverMes(delta) {
    if (!mesVisible) return;
    let { anio, mes } = mesVisible;
    mes += delta;
    if (mes < 1) { mes = 12; anio--; }
    if (mes > 12) { mes = 1; anio++; }
    mesVisible = { anio, mes };
    pintarCalendario(visibles());
  }

  // ---- Tendencia semanal (gráfico de área en SVG, sin librerías) ----
  const SVG = "http://www.w3.org/2000/svg";
  function nodo(tipo, attrs) {
    const n = document.createElementNS(SVG, tipo);
    for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v);
    return n;
  }

  // Curva suave que pasa por todos los puntos (Catmull-Rom convertida a Bézier)
  function curva(puntos) {
    if (puntos.length === 1) return "M" + puntos[0].join(",");
    let d = "M" + puntos[0].join(",");
    for (let i = 0; i < puntos.length - 1; i++) {
      const p0 = puntos[i - 1] || puntos[i];
      const p1 = puntos[i];
      const p2 = puntos[i + 1];
      const p3 = puntos[i + 2] || p2;
      const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
      const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
      d += " C" + c1.map(Math.round).join(",") + " " + c2.map(Math.round).join(",") + " " + p2.join(",");
    }
    return d;
  }

  function pintarTendencia(lista) {
    const cont = document.getElementById("tendencia");
    const serie = L.serieSemanal(lista, SEMANAS_EN_GRAFICO);
    if (!serie.length) {
      const p = document.createElement("p");
      p.className = "ayuda";
      p.textContent = "Sin datos para mostrar.";
      cont.replaceChildren(p);
      return;
    }
    // Ancho real de la tarjeta, para que el texto del SVG no se encoja
    const W = Math.max(320, Math.round(cont.clientWidth) || 600), H = 230, izq = 34, der = 12, arr = 12, aba = 26;
    const maximo = Math.max(4, ...serie.map((s) => s.total));
    const tope = Math.ceil(maximo / 4) * 4;   // 4 divisiones con números enteros
    const x = (i) => (serie.length === 1 ? (izq + W - der) / 2 : izq + (i * (W - izq - der)) / (serie.length - 1));
    const y = (v) => Math.round(arr + (1 - v / tope) * (H - arr - aba));

    const svg = nodo("svg", { viewBox: "0 0 " + W + " " + H, class: "tendencia-svg" });
    // Líneas guía y eje Y
    const guias = nodo("g", { class: "guias" });
    for (let k = 0; k <= 4; k++) {
      const v = (tope / 4) * k;
      guias.append(nodo("line", { x1: izq, x2: W - der, y1: y(v), y2: y(v) }));
      const t = nodo("text", { x: izq - 6, y: y(v) + 4, "text-anchor": "end" });
      t.textContent = nf.format(Math.round(v));
      guias.append(t);
    }
    // Etiquetas del eje X (S48…), saltando algunas si no caben
    const cada = Math.ceil(serie.length / 8);
    serie.forEach((s, i) => {
      if (i % cada && i !== serie.length - 1) return;
      const t = nodo("text", { x: x(i), y: H - 6, "text-anchor": "middle" });
      t.textContent = "S" + s.semana;
      guias.append(t);
    });
    svg.append(guias);

    // Áreas y líneas, que se revelan de izquierda a derecha
    const dibujo = nodo("g", { class: "tendencia-dibujo" });
    for (const [campo, clase] of [["total", "serie-total"], ["exitos", "serie-exito"]]) {
      const pts = serie.map((s, i) => [Math.round(x(i)), y(s[campo])]);
      const linea = curva(pts);
      if (pts.length > 1) {
        dibujo.append(nodo("path", { d: linea + " L" + pts.at(-1)[0] + "," + y(0) + " L" + pts[0][0] + "," + y(0) + " Z", class: "area " + clase }));
      }
      dibujo.append(nodo("path", { d: linea, class: "linea " + clase }));
      pts.forEach((p, i) => {
        const c = nodo("circle", { cx: p[0], cy: p[1], r: 4, class: "punto " + clase });
        const titulo = nodo("title");
        titulo.textContent = "Semana " + serie[i].semana + " de " + serie[i].anio + ": " +
          nf.format(serie[i][campo]) + (campo === "total" ? " registrados" : " exitosos");
        c.append(titulo);
        dibujo.append(c);
      });
    }
    svg.append(dibujo);
    cont.replaceChildren(svg);
    despues(() => dibujo.classList.add("visible"));
  }

  // ---- Barras apiladas por área ----
  function pintarLeyenda() {
    const leyenda = document.getElementById("leyenda");
    leyenda.replaceChildren(...RESULTADOS.map((r) => {
      const s = document.createElement("span");
      const m = document.createElement("i");
      m.style.background = r.color;
      s.append(m, document.createTextNode(r.nombre));
      return s;
    }));
  }

  function pintarGrafico(lista) {
    const porArea = new Map();
    for (const x of lista) {
      if (!porArea.has(x.area)) porArea.set(x.area, { total: 0 });
      const a = porArea.get(x.area);
      a.total += x.cambios;
      a[x.resultado] = (a[x.resultado] || 0) + x.cambios;
    }
    const areas = [...porArea.entries()].sort((a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0], "es"));
    if (!areas.length) {
      const p = document.createElement("p");
      p.className = "ayuda";
      p.textContent = "Sin datos para mostrar.";
      grafico.replaceChildren(p);
      return;
    }
    const maximo = areas[0][1].total;
    const barras = [];
    grafico.replaceChildren(...areas.map(([area, datos], i) => {
      const fila = document.createElement("div");
      fila.className = "barra-fila";
      const etiqueta = document.createElement("span");
      etiqueta.className = "barra-etiqueta";
      etiqueta.textContent = area;
      const pista = document.createElement("div");
      pista.className = "barra-pista";
      const barra = document.createElement("div");
      barra.className = "barra";
      barra.style.width = "0";
      barra.style.transitionDelay = i * 70 + "ms";
      barras.push([barra, (datos.total / maximo) * 100 + "%"]);
      for (const r of RESULTADOS) {
        const n = datos[r.nombre] || 0;
        if (!n) continue;
        const seg = document.createElement("div");
        seg.className = "segmento";
        seg.style.flexGrow = n;
        seg.style.background = r.color;
        seg.dataset.texto = area + " · " + r.nombre + ": " + nf.format(n) + " (" + pct(n, datos.total) + ")";
        barra.append(seg);
      }
      const total = document.createElement("span");
      total.className = "barra-total";
      total.textContent = nf.format(datos.total);
      pista.append(barra, total);
      fila.append(etiqueta, pista);
      return fila;
    }));
    despues(() => { for (const [b, ancho] of barras) b.style.width = ancho; });
  }

  // Tooltip por segmento (zona de contacto: toda la altura de la fila)
  grafico.addEventListener("mousemove", (ev) => {
    const seg = ev.target.closest(".segmento");
    if (!seg) { tooltip.hidden = true; return; }
    tooltip.textContent = seg.dataset.texto;
    tooltip.hidden = false;
    const caja = tooltip.offsetParent.getBoundingClientRect();
    tooltip.style.left = Math.min(ev.clientX - caja.left + 12, caja.width - tooltip.offsetWidth - 8) + "px";
    tooltip.style.top = ev.clientY - caja.top - 40 + "px";
  });
  grafico.addEventListener("mouseleave", () => { tooltip.hidden = true; });

  // ---- Barras de progreso por clasificación ----
  function pintarClasificacion(lista, total) {
    const ul = document.getElementById("clasificacion");
    const datos = L.sumarPor(lista, "clasificacion");
    if (!datos.length) {
      const li = document.createElement("li");
      li.className = "ayuda";
      li.textContent = "Sin datos para mostrar.";
      ul.replaceChildren(li);
      return;
    }
    const barras = [];
    ul.replaceChildren(...datos.map((d, i) => {
      const li = document.createElement("li");
      const titulo = document.createElement("span");
      titulo.className = "progreso-titulo";
      const nombre = document.createElement("strong");
      nombre.textContent = d.nombre;
      const valor = document.createElement("span");
      valor.textContent = nf.format(d.cambios) + " · " + pct(d.cambios, total);
      titulo.append(nombre, valor);
      const pista = document.createElement("span");
      pista.className = "progreso-pista";
      const barra = document.createElement("span");
      barra.className = "progreso-barra" + (d.nombre === "Emergencia" ? " es-emergencia" : "");
      barra.style.transitionDelay = 150 + i * 120 + "ms";
      pista.append(barra);
      barras.push([barra, (d.cambios / total) * 100 + "%"]);
      li.append(titulo, pista);
      return li;
    }));
    despues(() => { for (const [b, ancho] of barras) b.style.width = ancho; });
  }

  // ---- Anillo: avance de aprobación ----
  function pintarAnillo(r) {
    const circulo = document.getElementById("anillo-valor");
    const largo = 2 * Math.PI * 52;
    circulo.style.strokeDasharray = largo;
    const p = r.avanceAprobacion || 0;
    despues(() => { circulo.style.strokeDashoffset = largo * (1 - p / 100); });
    animarNumero(document.getElementById("anillo-texto"), r.avanceAprobacion, true);
    document.getElementById("anillo-det").textContent = r.total
      ? nf.format(r.aprobados) + " aprobados · " + nf.format(r.porAprobar) + " por aprobar · " + nf.format(r.rechazados) + " rechazados"
      : "Sin cambios en el período";
  }

  // ---- Tabla dinámica: filas = área, columnas = resultado / clasificación / estado ----
  function pintarPivote(lista) {
    const campo = selColumnas.value;
    const presentes = new Set(lista.map((x) => x[campo]));
    const columnas = ORDEN_COLUMNAS[campo].filter((c) => presentes.has(c))
      .concat([...presentes].filter((c) => !ORDEN_COLUMNAS[campo].includes(c)).sort());
    const conExito = campo === "resultado";

    const cabecera = ["Área", ...columnas, "Total"].concat(conExito ? ["Tasa de éxito"] : []);
    const trh = document.createElement("tr");
    for (const t of cabecera) {
      const th = document.createElement("th");
      th.scope = "col";
      th.textContent = t;
      trh.append(th);
    }
    const tabla = document.getElementById("pivote");
    tabla.tHead.replaceChildren(trh);

    const matriz = new Map();
    for (const x of lista) {
      if (!matriz.has(x.area)) matriz.set(x.area, {});
      const m = matriz.get(x.area);
      m[x[campo]] = (m[x[campo]] || 0) + x.cambios;
    }
    const areas = [...matriz.keys()].sort((a, b) => a.localeCompare(b, "es"));
    const cuerpo = tabla.tBodies[0];
    if (!areas.length) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = cabecera.length;
      td.textContent = "Sin datos para el período elegido.";
      tr.append(td);
      cuerpo.replaceChildren(tr);
      return;
    }

    function fila(nombre, valores, esTotal) {
      const tr = document.createElement("tr");
      if (esTotal) tr.className = "fila-total";
      const th = document.createElement("th");
      th.scope = "row";
      th.textContent = nombre;
      tr.append(th);
      let total = 0;
      for (const c of columnas) {
        const n = valores[c] || 0;
        total += n;
        const td = document.createElement("td");
        td.className = "num";
        td.textContent = n ? nf.format(n) : "–";
        tr.append(td);
      }
      const tdT = document.createElement("td");
      tdT.className = "num";
      tdT.textContent = nf.format(total);
      tr.append(tdT);
      if (conExito) {
        const ejec = L.RESULTADOS_FINALES.reduce((t, c) => t + (valores[c] || 0), 0);
        const td = document.createElement("td");
        td.className = "num";
        td.textContent = pct(valores.Exitoso || 0, ejec);
        tr.append(td);
      }
      return tr;
    }

    const totales = {};
    for (const m of matriz.values()) for (const [k, v] of Object.entries(m)) totales[k] = (totales[k] || 0) + v;
    cuerpo.replaceChildren(...areas.map((a) => fila(a, matriz.get(a), false)), fila("Total", totales, true));
  }

  function pintar() {
    const lista = visibles();
    const r = L.resumenTablero(lista);
    pintarKpis(r);
    pintarCalendario(lista);
    pintarTendencia(lista);
    pintarGrafico(lista);
    pintarClasificacion(lista, r.total);
    pintarAnillo(r);
    pintarPivote(lista);
  }

  // ---- Eventos ----
  f.desde.addEventListener("change", cargar);
  f.hasta.addEventListener("change", cargar);
  f.area.addEventListener("change", pintar);
  selColumnas.addEventListener("change", () => pintarPivote(visibles()));
  document.getElementById("cal-anterior").addEventListener("click", () => moverMes(-1));
  document.getElementById("cal-siguiente").addEventListener("click", () => moverMes(1));
  // Al cambiar el tamaño de la ventana, la tendencia se vuelve a dibujar con el ancho nuevo
  let esperaResize;
  window.addEventListener("resize", () => {
    clearTimeout(esperaResize);
    esperaResize = setTimeout(() => { if (filas.length) pintarTendencia(visibles()); }, 200);
  });
  for (const b of document.querySelectorAll("[data-periodo]")) {
    b.addEventListener("click", () => { periodo(b.dataset.periodo); cargar(); });
  }

  // ---- Saludo según la hora y fecha de hoy (semana 9) ----
  const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
  function saludar(perfil) {
    const ahora = new Date();
    const h = ahora.getHours();
    const saludo = document.getElementById("saludo");
    const nombre = document.createElement("span");
    nombre.className = "saludo-nombre";
    nombre.textContent = perfil.nombre_completo;
    saludo.replaceChildren((h < 12 ? "Buenos días" : h < 19 ? "Buenas tardes" : "Buenas noches") + ", ", nombre);
    let fecha = document.getElementById("saludo-fecha");
    if (!fecha) {
      fecha = document.createElement("p");
      fecha.id = "saludo-fecha";
      fecha.className = "saludo-fecha";
      saludo.after(fecha);
    }
    const dia = DIAS[ahora.getDay()];
    fecha.textContent = dia[0].toUpperCase() + dia.slice(1) + ", " + ahora.getDate() + " de " + MESES[ahora.getMonth()].toLowerCase() + " de " + ahora.getFullYear();
  }

  // ---- Tarjetas que se inclinan y brillan siguiendo el puntero (vidrio, semana 9) ----
  // Solo con mouse y si el sistema no pide menos movimiento. Las variables CSS se fijan por CSSOM (la CSP lo permite).
  function inclinarTarjetas() {
    const puede = window.matchMedia("(hover: hover) and (pointer: fine)").matches &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!puede) return;
    for (const t of document.querySelectorAll("#tablero .tarjeta")) {
      const maximo = t.closest(".kpis") ? 7 : 2.2; // las tarjetas grandes se inclinan menos
      t.addEventListener("pointermove", (ev) => {
        const r = t.getBoundingClientRect();
        const x = (ev.clientX - r.left) / r.width;
        const y = (ev.clientY - r.top) / r.height;
        t.style.setProperty("--mx", (x * 100).toFixed(1) + "%");
        t.style.setProperty("--my", (y * 100).toFixed(1) + "%");
        t.style.setProperty("--ry", ((x - 0.5) * maximo).toFixed(2) + "deg");
        t.style.setProperty("--rx", ((0.5 - y) * maximo).toFixed(2) + "deg");
      });
      t.addEventListener("pointerleave", () => {
        t.style.setProperty("--rx", "0deg");
        t.style.setProperty("--ry", "0deg");
      });
    }
  }

  window.AUTH.proteger(null).then((perfil) => {
    if (!perfil) return;
    saludar(perfil);
    inclinarTarjetas();
    pintarLeyenda();
    periodo("anio");
    cargar();
  });
})();
