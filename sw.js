// Service worker de ChangePlanner TI (semana 9 · PWA).
// Estrategias:
// - Páginas (HTML): primero la red; si no hay conexión, la copia guardada; si tampoco, sin-conexion.html.
// - CSS, JS e imágenes del sitio: se sirven al instante desde la caché y se actualizan en segundo plano.
// - Supabase, la API de feriados y cualquier otro dominio: NO se tocan ni se guardan (datos y sesión
//   siempre vienen del servidor; nunca quedan datos de cambios en la caché del teléfono).
// Al publicar una versión nueva se cambia el número del nombre de la caché: el service worker nuevo
// borra las cachés anteriores (las que empiezan con «changeplanner-»).
const CACHE = "changeplanner-cp-v9.4";

const ESENCIALES = [
  "./", "index.html", "login.html", "privacidad.html", "restablecer.html", "sin-conexion.html", "404.html",
  "RegistrarCambio.html", "CambiosRegistrados.html", "CambiosSemanal.html", "Catalogos.html",
  "Usuarios.html", "Auditoria.html", "Panel.html",
  "Estilos.css", "manifest.webmanifest",
  "js/tema.js", "js/config.js", "js/auth.js", "js/logica.js", "js/api.js", "js/acceso.js", "js/login.js",
  "js/restablecer.js", "js/animaciones.js", "js/tablero.js", "js/registro.js", "js/registrados.js",
  "js/lector-excel.js", "js/escritor-excel.js", "js/importar.js", "js/mci.js", "js/catalogos.js", "js/usuarios.js", "js/auditoria.js",
  "js/panel.js", "js/feriados.js", "js/notificaciones.js",
  "img/logo-chip.svg", "img/fondo-login.svg", "img/motivo-lineas.svg",
  "img/icono-192.png", "img/favicon-32.png", "img/apple-touch-icon.png"
];

self.addEventListener("install", (ev) => {
  ev.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(ESENCIALES.map((u) => new Request(u, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (ev) => {
  ev.waitUntil(
    caches.keys()
      .then((claves) => Promise.all(claves.filter((k) => k.startsWith("changeplanner-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function paginaConRespaldo(peticion) {
  const cache = await caches.open(CACHE);
  try {
    const resp = await fetch(peticion);
    if (resp.ok) cache.put(peticion, resp.clone());
    return resp;
  } catch (e) {
    return (await cache.match(peticion, { ignoreSearch: true })) ||
           (await cache.match("sin-conexion.html")) ||
           new Response("Sin conexión", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
}

async function recursoDesdeCache(peticion, ev) {
  const cache = await caches.open(CACHE);
  const guardado = await cache.match(peticion, { ignoreSearch: true });
  const deRed = fetch(peticion)
    .then((resp) => { if (resp.ok) cache.put(peticion, resp.clone()); return resp; })
    .catch(() => null);
  if (guardado) {
    ev.waitUntil(deRed); // se actualiza para la próxima visita
    return guardado;
  }
  return (await deRed) || new Response("", { status: 504 });
}

self.addEventListener("fetch", (ev) => {
  const req = ev.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Supabase, feriados, etc.: directo a la red
  if (req.mode === "navigate") { ev.respondWith(paginaConRespaldo(req)); return; }
  if (/\.(css|js|svg|png|webmanifest)$/.test(url.pathname)) ev.respondWith(recursoDesdeCache(req, ev));
});

// Clic en una notificación del sistema (js/notificaciones.js): abre o enfoca la app en la página del aviso
self.addEventListener("notificationclick", (ev) => {
  ev.notification.close();
  const destino = new URL((ev.notification.data && ev.notification.data.url) || "index.html", self.registration.scope).href;
  ev.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((ventanas) => {
      const abierta = ventanas.find((v) => v.url.startsWith(self.registration.scope));
      if (abierta) return abierta.navigate(destino).then((v) => (v || abierta).focus());
      return self.clients.openWindow(destino);
    })
  );
});
