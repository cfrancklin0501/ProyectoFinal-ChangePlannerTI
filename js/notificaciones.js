// Notificaciones (semana 9): campana en la cabecera de las páginas privadas.
// Qué avisa (LOGICA.notificacionesPendientes, con pruebas unitarias):
// - Administrador: cambios aprobados en sesión que siguen sin ejecutarse y cambios que esperan sesión.
// - Aprobador y Administrador: semanas terminadas con cambios que siguen por aprobar.
// - Todos: el próximo feriado de los siguientes 14 días (integración externa, js/feriados.js).
// Si la persona lo permite, los avisos nuevos también salen como notificación del sistema
// (a través del service worker, sw.js), una sola vez por aviso y por día.
(function () {
  "use strict";
  const L = window.LOGICA;
  const CLAVE_VISTOS = "cp_avisos_vistos";

  function nodo(etiqueta, clase, texto) {
    const n = document.createElement(etiqueta);
    if (clase) n.className = clase;
    if (texto !== undefined) n.textContent = texto;
    return n;
  }

  async function reunirDatos(perfil) {
    const rol = perfil.tipo === "local" ? null : perfil.rol;
    const hoy = window.CP.hoy();
    const datos = {};
    const pedidos = [];
    if (rol === "Administrador") {
      pedidos.push(window.CP.listar("v_cambios_detalle?select=etapa,fecha_sesion&etapa=neq.Ejecutado&limit=2000")
        .then((f) => { datos.cambios = f || []; }).catch(() => { datos.cambios = []; }));
    }
    if (rol === "Administrador" || rol === "Aprobador") {
      pedidos.push(window.CP.listar("v_resumen_semana?select=estado_semana,fecha_fin,total_cambios&estado_semana=eq.Abierta")
        .then((f) => { datos.semanas = f || []; }).catch(() => { datos.semanas = []; }));
    }
    if (window.FERIADOS) {
      const limite = L.fechaIso(new Date(Date.now() + 14 * 86400000));
      pedidos.push(window.FERIADOS.entre(hoy, limite).then((f) => { datos.feriado = f[0] || null; }));
    }
    await Promise.all(pedidos);
    return L.notificacionesPendientes(rol, datos, hoy);
  }

  // ---- Notificaciones del sistema (Notification API + service worker) ----
  const soportaSistema = () => "Notification" in window && "serviceWorker" in navigator;

  function vistosHoy() {
    try {
      const v = JSON.parse(localStorage.getItem(CLAVE_VISTOS) || "{}");
      return v.dia === window.CP.hoy() ? v : { dia: window.CP.hoy(), ids: [] };
    } catch (e) { return { dia: window.CP.hoy(), ids: [] }; }
  }

  async function avisarAlSistema(avisos) {
    if (!soportaSistema() || Notification.permission !== "granted") return;
    const vistos = vistosHoy();
    const nuevos = avisos.filter((a) => !vistos.ids.includes(a.id));
    if (!nuevos.length) return;
    try {
      const reg = await navigator.serviceWorker.ready;
      for (const a of nuevos) {
        await reg.showNotification(a.titulo ? "ChangePlanner TI · " + a.titulo : "ChangePlanner TI", {
          body: a.texto, tag: "cp-" + a.id, icon: "img/icono-192.png", badge: "img/favicon-32.png",
          data: { url: a.href || "index.html" }
        });
        vistos.ids.push(a.id);
      }
      localStorage.setItem(CLAVE_VISTOS, JSON.stringify(vistos));
    } catch (e) { /* sin service worker activo todavía: quedan en la campana */ }
  }

  // ---- Centro de notificaciones con estilo iOS (semana 9) ----
  // Cada aviso es una tarjeta de cristal: ícono con globo numérico, título, cuándo y el detalle;
  // si agrupa varios cambios se ven tarjetas «apiladas» detrás. El permiso del sistema se pide
  // con una tarjeta de pregunta (Ahora no / Activar), como iOS al preguntar por una app.
  const SVG_NS = "http://www.w3.org/2000/svg";
  const CLAVE_NO_PREGUNTAR = "cp_avisos_no_preguntar";
  const ICONOS_AVISO = {
    aviso: ["M12 3 2 21h20L12 3z", "M12 10v5", "M12 18h.01"],
    info: ["M4 5h16v14H4z", "M8 10l2.5 2.5L16 7", "M8 16h8"],
    feriado: ["M4 6h16v14H4z", "M4 10h16", "M8 3v5M16 3v5", "M12 14h.01"]
  };

  function icono(trazos, clase) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    if (clase) svg.setAttribute("class", clase);
    for (const d of trazos) {
      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute("d", d);
      svg.append(path);
    }
    return svg;
  }

  const noPreguntar = () => { try { return localStorage.getItem(CLAVE_NO_PREGUNTAR) === "1"; } catch (e) { return false; } };

  function tarjetaAviso(a) {
    const li = nodo("li", "notif-grupo notif-" + a.tipo);
    const cantidad = Number(a.cantidad) || 1;
    if (cantidad > 1) li.classList.add(cantidad > 2 ? "apilada-2" : "apilada-1");
    const tarjeta = nodo(a.href ? "a" : "div", "notif-tarjeta");
    if (a.href) tarjeta.href = a.href;

    const app = nodo("span", "notif-app");
    app.append(icono(ICONOS_AVISO[a.tipo] || ICONOS_AVISO.info));
    if (cantidad > 1 || a.tipo === "aviso") {
      const globo = nodo("span", "notif-app-globo", cantidad > 99 ? "99+" : String(cantidad));
      globo.setAttribute("aria-hidden", "true");
      app.append(globo);
    }

    const cuerpo = nodo("span", "notif-cuerpo");
    const fila = nodo("span", "notif-fila");
    fila.append(nodo("strong", "notif-nombre", a.titulo || "ChangePlanner TI"),
      nodo("span", "notif-cuando", L.cuandoAviso ? L.cuandoAviso(a, window.CP.hoy()) : "hoy"));
    cuerpo.append(fila, nodo("span", "notif-texto", a.texto));
    tarjeta.append(app, cuerpo);
    li.append(tarjeta);
    return li;
  }

  function crearCampana(caja) {
    const boton = nodo("button", "btn-campana");
    boton.type = "button";
    boton.id = "btn-notificaciones";
    boton.setAttribute("aria-haspopup", "true");
    boton.setAttribute("aria-expanded", "false");
    boton.setAttribute("aria-controls", "panel-notificaciones");
    boton.setAttribute("aria-label", "Notificaciones");
    boton.title = "Notificaciones";
    boton.append(icono(["M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9", "M10.3 21a1.94 1.94 0 0 0 3.4 0"]));
    const globo = nodo("span", "campana-globo");
    globo.hidden = true;
    globo.setAttribute("aria-hidden", "true");
    boton.append(globo);

    const panel = nodo("div", "panel-notificaciones");
    panel.id = "panel-notificaciones";
    panel.hidden = true;
    panel.setAttribute("role", "region");
    panel.setAttribute("aria-labelledby", "notif-titulo");
    const encabezado = nodo("div", "notif-encabezado");
    const titulo = nodo("h2", "notif-titulo", "Notificaciones");
    titulo.id = "notif-titulo";
    const resumen = nodo("span", "notif-resumen");
    encabezado.append(titulo, resumen);
    const lista = nodo("ul", "notif-lista");
    lista.setAttribute("aria-live", "polite");

    // Pregunta del permiso del sistema (estilo «¿Seguir recibiendo notificaciones…?» de iOS)
    const pregunta = nodo("div", "notif-pregunta");
    const preguntaTexto = nodo("p", "", "¿Recibir notificaciones de ChangePlanner TI en este dispositivo?");
    const preguntaBotones = nodo("div", "notif-pregunta-botones");
    const ahoraNo = nodo("button", "notif-pregunta-btn", "Ahora no");
    ahoraNo.type = "button";
    const activar = nodo("button", "notif-pregunta-btn notif-activar", "Activar");
    activar.type = "button";
    preguntaBotones.append(ahoraNo, activar);
    pregunta.append(preguntaTexto, preguntaBotones);
    pregunta.hidden = !soportaSistema() || Notification.permission !== "default" || noPreguntar();
    ahoraNo.addEventListener("click", () => {
      pregunta.hidden = true;
      try { localStorage.setItem(CLAVE_NO_PREGUNTAR, "1"); } catch (e) { /* sin almacenamiento */ }
    });

    panel.append(encabezado, lista, pregunta);
    caja.prepend(boton);
    document.body.append(panel);

    function ubicar() {
      const r = boton.getBoundingClientRect();
      const ancho = panel.offsetWidth;
      panel.style.setProperty("--panel-top", Math.round(r.bottom + 10) + "px");
      panel.style.setProperty("--panel-izquierda", Math.round(Math.min(Math.max(8, r.right - ancho), window.innerWidth - ancho - 8)) + "px");
    }
    const abrir = () => { panel.hidden = false; ubicar(); boton.setAttribute("aria-expanded", "true"); };
    const cerrar = (foco) => { panel.hidden = true; boton.setAttribute("aria-expanded", "false"); if (foco) boton.focus(); };
    boton.addEventListener("click", () => (panel.hidden ? abrir() : cerrar(true)));
    document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && !panel.hidden) cerrar(true); });
    document.addEventListener("pointerdown", (ev) => {
      if (!panel.hidden && !panel.contains(ev.target) && !boton.contains(ev.target)) cerrar(false);
    });
    window.addEventListener("resize", () => { if (!panel.hidden) ubicar(); });

    function pintar(avisos) {
      lista.replaceChildren();
      if (!avisos.length) {
        const vacia = nodo("li", "notif-vacia");
        vacia.append(icono(["M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9", "M10.3 21a1.94 1.94 0 0 0 3.4 0"]),
          nodo("span", "", "Sin notificaciones pendientes"));
        lista.append(vacia);
      }
      avisos.forEach((a, i) => {
        const li = tarjetaAviso(a);
        li.style.setProperty("--i", String(i));
        lista.append(li);
      });
      resumen.textContent = avisos.length ? avisos.length + (avisos.length === 1 ? " aviso" : " avisos") : "";
      globo.textContent = avisos.length > 9 ? "9+" : String(avisos.length);
      globo.hidden = !avisos.length;
      boton.setAttribute("aria-label", avisos.length ? "Notificaciones: " + avisos.length + " pendientes" : "Notificaciones: sin avisos");
    }

    return { pintar, activar, pregunta };
  }

  async function iniciar(perfil) {
    const caja = document.getElementById("sesion");
    if (!caja || document.getElementById("btn-notificaciones")) return;
    const campana = crearCampana(caja);
    let avisos = [];
    try { avisos = await reunirDatos(perfil); } catch (e) { avisos = []; }
    campana.pintar(avisos);
    campana.activar.addEventListener("click", async () => {
      const permiso = await Notification.requestPermission();
      campana.pregunta.hidden = permiso !== "default";
      if (permiso === "granted") avisarAlSistema(avisos);
    });
    avisarAlSistema(avisos);
  }

  document.addEventListener("cp:sesion", (ev) => { iniciar(ev.detail); });
  window.NOTIFICACIONES = { iniciar };
})();
