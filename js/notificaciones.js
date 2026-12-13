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
        await reg.showNotification("ChangePlanner TI", {
          body: a.texto, tag: "cp-" + a.id, icon: "img/icono-192.png", badge: "img/favicon-32.png",
          data: { url: a.href || "index.html" }
        });
        vistos.ids.push(a.id);
      }
      localStorage.setItem(CLAVE_VISTOS, JSON.stringify(vistos));
    } catch (e) { /* sin service worker activo todavía: quedan en la campana */ }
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
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    for (const d of ["M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9", "M10.3 21a1.94 1.94 0 0 0 3.4 0"]) {
      const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p.setAttribute("d", d);
      svg.append(p);
    }
    const globo = nodo("span", "campana-globo");
    globo.hidden = true;
    globo.setAttribute("aria-hidden", "true");
    boton.append(svg, globo);

    const panel = nodo("div", "panel-notificaciones");
    panel.id = "panel-notificaciones";
    panel.hidden = true;
    const titulo = nodo("h2", "notif-titulo", "Notificaciones");
    const lista = nodo("ul", "notif-lista");
    lista.setAttribute("aria-live", "polite");
    const activar = nodo("button", "notif-activar", "Activar avisos del sistema");
    activar.type = "button";
    activar.hidden = !soportaSistema() || Notification.permission !== "default";
    panel.append(titulo, lista, activar);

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
        lista.append(nodo("li", "notif-vacia", "No tienes avisos pendientes."));
      }
      for (const a of avisos) {
        const li = nodo("li", "notif-item notif-" + a.tipo);
        if (a.href) {
          const enlace = nodo("a", "", a.texto);
          enlace.href = a.href;
          li.append(enlace);
        } else {
          li.textContent = a.texto;
        }
        lista.append(li);
      }
      globo.textContent = avisos.length > 9 ? "9+" : String(avisos.length);
      globo.hidden = !avisos.length;
      boton.setAttribute("aria-label", avisos.length ? "Notificaciones: " + avisos.length + " pendientes" : "Notificaciones: sin avisos");
    }

    return { pintar, activar };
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
      campana.activar.hidden = permiso !== "default";
      if (permiso === "granted") avisarAlSistema(avisos);
    });
    avisarAlSistema(avisos);
  }

  document.addEventListener("cp:sesion", (ev) => { iniciar(ev.detail); });
  window.NOTIFICACIONES = { iniciar };
})();
