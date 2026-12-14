// Modo día / modo noche · todas las páginas (semana 9).
// Se carga en <head>, antes de pintar, para que la página no parpadee en blanco al abrir en modo noche.
// La elección se guarda en este navegador (localStorage cp_tema); si no hay elección se sigue al sistema.
(function () {
  "use strict";
  const CLAVE = "cp_tema";
  const raiz = document.documentElement;
  const sistema = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;

  function guardado() {
    try { return localStorage.getItem(CLAVE); } catch (e) { return null; }
  }
  function temaInicial() {
    const g = guardado();
    if (g === "noche" || g === "dia") return g;
    return sistema && sistema.matches ? "noche" : "dia";
  }
  function aplicar(tema) {
    raiz.dataset.tema = tema;
    const boton = document.getElementById("btn-tema");
    if (!boton) return;
    const noche = tema === "noche";
    boton.setAttribute("aria-pressed", String(noche));
    boton.setAttribute("aria-label", noche ? "Cambiar a modo día" : "Cambiar a modo noche");
    boton.title = noche ? "Modo día" : "Modo noche";
  }

  aplicar(temaInicial());

  // Si la persona no eligió, seguir los cambios del sistema
  if (sistema && sistema.addEventListener) {
    sistema.addEventListener("change", (ev) => { if (!guardado()) aplicar(ev.matches ? "noche" : "dia"); });
  }
  // Mantener sincronizadas otras pestañas abiertas
  window.addEventListener("storage", (ev) => { if (ev.key === CLAVE && ev.newValue) aplicar(ev.newValue); });

  // Cambia de modo y lo recuerda en este navegador. Lo usan el interruptor flotante (páginas de acceso)
  // y la opción «Cambiar a modo noche/día» del menú de cuenta (js/auth.js).
  function alternar() {
    const nuevo = raiz.dataset.tema === "noche" ? "dia" : "noche";
    try { localStorage.setItem(CLAVE, nuevo); } catch (e) { /* modo privado: solo esta visita */ }
    raiz.classList.add("cambiando-tema");
    aplicar(nuevo);
    window.setTimeout(() => raiz.classList.remove("cambiando-tema"), 450);
    return nuevo;
  }
  window.TEMA = { alternar, actual: () => raiz.dataset.tema };

  // Interruptor de sol y luna: solo en las páginas públicas (login, restablecer, privacidad, 404), flotante.
  // En las páginas con cabecera el modo se cambia desde el menú de cuenta.
  function crearBoton() {
    if (document.getElementById("btn-tema")) return;
    if (document.querySelector("header.cabecera nav")) return; // páginas privadas: está en el menú de cuenta
    const b = document.createElement("button");
    b.type = "button";
    b.id = "btn-tema";
    b.className = "btn-tema";
    // SVG estático (sin datos del usuario)
    b.innerHTML =
      '<span class="tema-pista" aria-hidden="true">' +
        '<svg class="tema-sol" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/>' +
        '<path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>' +
        '<svg class="tema-luna" viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>' +
        '<span class="tema-perilla"></span>' +
      "</span>";
    b.addEventListener("click", alternar);
    b.classList.add("flotante");
    document.body.append(b);
    aplicar(raiz.dataset.tema);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", crearBoton);
  else crearBoton();

  // PWA (semana 9): registra el service worker (sw.js) para instalar la app y abrirla sin conexión.
  // Se registra al terminar de cargar para no competir con la primera pintura.
  // La ruta se arma desde este script (js/tema.js) para que funcione también desde 404.html en cualquier carpeta.
  if ("serviceWorker" in navigator && window.isSecureContext) {
    const raizSitio = new URL("..", document.currentScript ? document.currentScript.src : window.location.href);
    window.addEventListener("load", () => {
      navigator.serviceWorker.register(new URL("sw.js", raizSitio).href, { scope: raizSitio.pathname })
        .catch((e) => console.warn("No se pudo registrar el service worker:", e.message));
    });
  }
})();
