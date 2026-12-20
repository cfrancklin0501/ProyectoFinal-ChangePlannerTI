// Inicio de sesión con Supabase Auth (API REST, sin librerías externas).
// Expone window.AUTH: sesión, registro, recuperación de contraseña, protección de páginas y menú por rol.
//
// IMPORTANTE: ocultar menús o páginas en el navegador es solo comodidad.
// La seguridad real está en la base de datos (supabase/migrations/...0006_autenticacion_roles.sql):
// cada vista y cada función comprueba el rol del usuario que hace la petición.
(function () {
  "use strict";

  // Contra clickjacking: GitHub Pages no permite enviar X-Frame-Options ni frame-ancestors
  // (en un <meta> no funcionan), así que si otra página nos mete en un <iframe>, la app sale de él.
  if (window.top !== window.self) {
    document.documentElement.hidden = true;
    try { window.top.location.replace(window.location.href); } catch (e) { /* el navegador lo bloqueó: sigue oculta */ }
  }

  const CLAVE_SESION = "cp_sesion";
  // Última vez que se usó la app (ms). Compartida entre pestañas: usar una mantiene viva la sesión en todas.
  const CLAVE_ACTIVIDAD = "cp_ultima_actividad";

  // Páginas del menú y roles que las ven
  // roles: cuentas con correo. pantalla: cuentas locales (migración 13), según las casillas marcadas.
  const MENU = [
    { href: "index.html",              texto: "Inicio",              pantalla: "inicio",      roles: ["Visualizador", "Aprobador", "Administrador"] },
    { href: "RegistrarCambio.html",    texto: "Registrar cambio",    pantalla: "registrar",   roles: ["Administrador"] },
    { href: "CambiosRegistrados.html", texto: "Cambios registrados", pantalla: "registrados", roles: ["Aprobador", "Administrador"] },
    { href: "CambiosSemanal.html",     texto: "MCI",                 pantalla: "semanal",     roles: ["Visualizador", "Aprobador", "Administrador"] },
    { href: "Catalogos.html",          texto: "Áreas y ejecutores",  pantalla: "catalogos",   roles: ["Administrador"] },
    { href: "Usuarios.html",           texto: "Usuarios",            pantalla: "usuarios",    roles: ["Administrador"] },
    { href: "Auditoria.html",          texto: "Auditoría",           pantalla: "auditoria",   roles: ["Administrador"] },
    { href: "Panel.html",              texto: "Panel",               pantalla: "panel",       roles: ["Administrador"] }
  ];

  // ¿El perfil puede usar la pantalla? (js/logica.js, con pruebas unitarias)
  function puede(perfil, pantalla, roles) {
    if (window.LOGICA) return window.LOGICA.puedeUsar(perfil, pantalla, roles);
    return perfil.tipo !== "local" && (!roles || roles.includes(perfil.rol));
  }
  const paginaActual = () => (window.location.pathname.split("/").pop() || "index.html").toLowerCase();

  const MENSAJES_AUTH = {
    invalid_credentials: "Correo o contraseña incorrectos.",
    email_not_confirmed: "Todavía no confirmas tu correo. Revisa tu bandeja de entrada (y la de spam).",
    user_already_exists: "Ya existe una cuenta con ese correo. Inicia sesión o recupera tu contraseña.",
    email_exists: "Ya existe una cuenta con ese correo. Inicia sesión o recupera tu contraseña.",
    weak_password: "La contraseña es muy débil. Usa al menos 8 caracteres, con letras y números.",
    same_password: "La nueva contraseña debe ser distinta de la anterior.",
    over_email_send_rate_limit: "Se enviaron demasiados correos. Espera unos minutos e intenta de nuevo.",
    over_request_rate_limit: "Demasiados intentos. Espera unos minutos e intenta de nuevo.",
    email_address_invalid: "El correo no es válido.",
    validation_failed: "Revisa los datos: el correo o la contraseña no son válidos.",
    signup_disabled: "El registro de cuentas nuevas está desactivado.",
    user_banned: "Tu cuenta está bloqueada. Contacta al administrador."
  };

  // ---- Almacenamiento (localStorage puede no estar disponible) ----
  let enMemoria = null;
  function leerSesion() {
    try {
      const t = window.localStorage.getItem(CLAVE_SESION);
      return t ? JSON.parse(t) : null;
    } catch (e) {
      return enMemoria;
    }
  }
  function guardarSesion(s) {
    enMemoria = s;
    try {
      if (s) {
        window.localStorage.setItem(CLAVE_SESION, JSON.stringify(s));
        window.localStorage.setItem(CLAVE_ACTIVIDAD, String(Date.now())); // al entrar empieza a contar la hora
      } else {
        window.localStorage.removeItem(CLAVE_SESION);
        window.localStorage.removeItem(CLAVE_ACTIVIDAD);
      }
    } catch (e) { /* sin almacenamiento: queda en memoria */ }
  }

  function config() {
    const c = window.CONFIG || {};
    if (!c.SUPABASE_URL || !c.SUPABASE_ANON_KEY) {
      throw new Error("Falta configurar js/config.js con la URL y la clave pública de Supabase.");
    }
    return c;
  }

  // Lee el contenido (payload) de un JWT sin validarlo: solo para saber el id del usuario
  function contenidoJwt(token) {
    try {
      const parte = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      const json = decodeURIComponent(atob(parte).split("").map(
        (c) => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2)).join(""));
      return JSON.parse(json);
    } catch (e) {
      return {};
    }
  }

  function sesionDesdeRespuesta(d) {
    const ahora = Math.floor(Date.now() / 1000);
    const expira = Number(d.expires_at) || ahora + (Number(d.expires_in) || 3600);
    const jwt = contenidoJwt(d.access_token);
    return {
      access_token: d.access_token,
      refresh_token: d.refresh_token,
      expires_at: expira,
      user_id: (d.user && d.user.id) || jwt.sub,
      email: (d.user && d.user.email) || jwt.email || ""
    };
  }

  function traducirErrorAuth(d, estado) {
    console.error("Error de autenticación:", estado, d);
    if (d && typeof d === "object") {
      const codigo = d.error_code || d.code || d.error;
      if (codigo && MENSAJES_AUTH[codigo]) return MENSAJES_AUTH[codigo];
      const texto = String(d.msg || d.message || d.error_description || "");
      if (/invalid login credentials/i.test(texto)) return MENSAJES_AUTH.invalid_credentials;
      if (/email not confirmed/i.test(texto)) return MENSAJES_AUTH.email_not_confirmed;
      if (/already registered/i.test(texto)) return MENSAJES_AUTH.user_already_exists;
      if (/password should be at least/i.test(texto)) return "La contraseña debe tener al menos 8 caracteres.";
      if (/rate limit/i.test(texto)) return MENSAJES_AUTH.over_request_rate_limit;
    }
    if (estado === 429) return MENSAJES_AUTH.over_request_rate_limit;
    return "No se pudo completar la operación (" + estado + "). Intenta de nuevo.";
  }

  async function pedirAuth(ruta, opciones, token) {
    const c = config();
    const headers = { apikey: c.SUPABASE_ANON_KEY, "Content-Type": "application/json" };
    if (token) headers.Authorization = "Bearer " + token;
    let resp;
    resp = await pedirRed(c.SUPABASE_URL + "/auth/v1/" + ruta, Object.assign({}, opciones, { headers }));
    const texto = await resp.text();
    let datos = null;
    try { datos = texto ? JSON.parse(texto) : null; } catch (e) { datos = null; }
    if (!resp.ok) throw new Error(traducirErrorAuth(datos, resp.status));
    return datos;
  }

  // URL absoluta de otra página del sitio (para los enlaces de los correos)
  function urlPagina(pagina) {
    return new URL(pagina, window.location.href).href.split("#")[0].split("?")[0];
  }

  // ---- Sin conexión: un fallo de red se marca (sinConexion) para no confundirlo con falta de permiso ----
  function errorDeRed() {
    const e = new Error(window.LOGICA ? window.LOGICA.MENSAJE_SIN_CONEXION : "No hay conexión con el servidor.");
    e.sinConexion = true;
    return e;
  }
  async function pedirRed(url, opciones) {
    try {
      return await fetch(url, opciones);
    } catch (e) {
      avisarSinConexion();
      throw errorDeRed();
    }
  }
  const esDeRed = (e) => (window.LOGICA ? window.LOGICA.esErrorDeRed(e, navigator.onLine) : !!(e && e.sinConexion));

  // ---- Acciones de autenticación ----
  // «correo» puede ser un correo o el usuario de una cuenta local (se convierte a su correo interno)
  async function iniciarSesion(correo, contrasena) {
    const email = window.LOGICA ? window.LOGICA.correoDeIngreso(correo) : correo.trim();
    const d = await pedirAuth("token?grant_type=password", {
      method: "POST",
      body: JSON.stringify({ email, password: contrasena })
    });
    const s = sesionDesdeRespuesta(d);
    guardarSesion(s);
    return s;
  }

  // Devuelve { sesion } si el proyecto no pide confirmar el correo, o { confirmar: true } si se envió un correo.
  async function registrarse(correo, contrasena, nombre, opciones) {
    const guardar = !opciones || opciones.guardarSesion !== false;
    const d = await pedirAuth("signup?redirect_to=" + encodeURIComponent(urlPagina("login.html")), {
      method: "POST",
      body: JSON.stringify({ email: correo.trim(), password: contrasena, data: { nombre_completo: nombre.trim() } })
    });
    if (d && d.access_token) {
      const s = sesionDesdeRespuesta(d);
      if (guardar) guardarSesion(s);
      return { sesion: s, usuarioId: s.user_id };
    }
    const usuario = (d && d.user) || d || {};
    return { confirmar: true, usuarioId: usuario.id || null };
  }

  async function recuperarContrasena(correo) {
    const v = String(correo || "").trim();
    if (!v.includes("@") || (window.LOGICA && window.LOGICA.esCorreoLocal(v))) {
      throw new Error("Las cuentas locales no recuperan la contraseña por correo. Pide al administrador que te asigne una nueva.");
    }
    await pedirAuth("recover?redirect_to=" + encodeURIComponent(urlPagina("restablecer.html")), {
      method: "POST",
      body: JSON.stringify({ email: correo.trim() })
    });
  }

  async function cambiarContrasena(contrasena) {
    const token = await obtenerToken();
    if (!token) throw new Error("El enlace expiró. Solicita uno nuevo desde «¿Olvidaste tu contraseña?».");
    await pedirAuth("user", { method: "PUT", body: JSON.stringify({ password: contrasena }) }, token);
  }

  // motivo «inactividad»: el login lo explica y, al volver a entrar, regresa a la misma página
  async function cerrarSesion(motivo) {
    const s = leerSesion();
    guardarSesion(null);
    if (s && s.access_token) {
      try { await pedirAuth("logout", { method: "POST" }, s.access_token); } catch (e) { /* ya no importa */ }
    }
    if (motivo === "inactividad") {
      const pagina = window.location.pathname.split("/").pop() || "index.html";
      window.location.replace("login.html?motivo=inactividad&volver=" + encodeURIComponent(pagina));
      return;
    }
    window.location.replace("login.html");
  }

  // Renueva el token cuando le queda menos de un minuto (una sola renovación a la vez)
  let renovando = null;
  async function obtenerToken() {
    const s = leerSesion();
    if (!s || !s.access_token) return null;
    const ahora = Math.floor(Date.now() / 1000);
    if (s.expires_at - ahora > 60) return s.access_token;
    if (!s.refresh_token) { guardarSesion(null); return null; }
    if (!renovando) {
      renovando = pedirAuth("token?grant_type=refresh_token", {
        method: "POST",
        body: JSON.stringify({ refresh_token: s.refresh_token })
      }).then((d) => {
        const nueva = sesionDesdeRespuesta(d);
        guardarSesion(nueva);
        return nueva.access_token;
      }).catch((e) => {
        if (e && e.sinConexion) throw e; // sin internet NO se cierra la sesión: se reintenta al volver la conexión
        guardarSesion(null);
        return null;
      }).finally(() => { renovando = null; });
    }
    return renovando;
  }

  // Los enlaces de los correos (confirmación y recuperación) vuelven con la sesión en el #hash
  function leerSesionDeUrl() {
    const hash = window.location.hash.replace(/^#/, "");
    if (!hash) return null;
    const p = new URLSearchParams(hash);
    if (p.get("error") || p.get("error_description")) {
      history.replaceState(null, "", window.location.pathname + window.location.search);
      const codigo = p.get("error_code");
      if (codigo === "otp_expired") return { error: "El enlace del correo expiró o ya se usó. Solicita uno nuevo." };
      return { error: "El enlace del correo no es válido: " + (p.get("error_description") || "").replace(/\+/g, " ") };
    }
    if (!p.get("access_token")) return null;
    const s = sesionDesdeRespuesta({
      access_token: p.get("access_token"),
      refresh_token: p.get("refresh_token"),
      expires_at: p.get("expires_at"),
      expires_in: p.get("expires_in")
    });
    guardarSesion(s);
    history.replaceState(null, "", window.location.pathname + window.location.search);
    return { sesion: s, tipo: p.get("type") };
  }

  // ---- Perfil y protección de páginas ----
  async function cargarPerfil(s) {
    const c = config();
    const token = await obtenerToken();
    if (!token) return null;
    const resp = await pedirRed(
      c.SUPABASE_URL + "/rest/v1/perfiles?select=id,correo,nombre_completo,rol,activo,tipo,usuario,pantallas&id=eq." + encodeURIComponent(s.user_id),
      { headers: { apikey: c.SUPABASE_ANON_KEY, Authorization: "Bearer " + token } }
    );
    if (resp.status === 401) { guardarSesion(null); return null; }
    if (!resp.ok) throw new Error("No se pudo cargar tu perfil (" + resp.status + "). ¿Ya se ejecutó la migración 6?");
    const filas = await resp.json();
    return filas[0] || null;
  }

  function irAlLogin() {
    const pagina = window.location.pathname.split("/").pop() || "index.html";
    window.location.replace("login.html?volver=" + encodeURIComponent(pagina));
  }

  function pintarMenu(perfil) {
    const nav = document.querySelector("header nav");
    const actual = paginaActual();
    if (nav) {
      nav.replaceChildren();
      for (const item of MENU) {
        if (!puede(perfil, item.pantalla, item.roles)) continue;
        const a = document.createElement("a");
        a.href = item.href;
        a.textContent = item.texto;
        if (item.href.toLowerCase() === actual) a.setAttribute("aria-current", "page");
        nav.append(a);
      }
    }
    const header = document.querySelector("header");
    if (header && !document.getElementById("sesion")) {
      const caja = document.createElement("div");
      caja.id = "sesion";
      caja.className = "sesion";
      caja.append(crearMenuCuenta(perfil));
      header.prepend(caja);
    }
  }

  // Pie con la política de privacidad (todas las páginas con sesión)
  function pintarPie() {
    if (document.querySelector("footer.pie")) return;
    const pie = document.createElement("footer");
    pie.className = "pie";
    const a = document.createElement("a");
    a.href = "privacidad.html";
    a.textContent = "Política de privacidad";
    pie.append("ChangePlanner TI · ", a);
    document.body.append(pie);
  }

  // Llama a una función de la base con el token del usuario (sin depender de api.js)
  async function rpcSesion(nombre, argumentos) {
    const c = config();
    const token = await obtenerToken();
    if (!token) return null;
    const resp = await pedirRed(c.SUPABASE_URL + "/rest/v1/rpc/" + nombre, {
      method: "POST",
      headers: { apikey: c.SUPABASE_ANON_KEY, Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify(argumentos || {})
    });
    if (!resp.ok) throw new Error("No se pudo completar la operación (" + resp.status + ").");
    const texto = await resp.text();
    return texto ? JSON.parse(texto) : null;
  }

  // Si el usuario no aceptó la versión vigente de la política de privacidad, se le muestra un aviso.
  // La aceptación queda en consentimientos_privacidad y en la bitácora de auditoría (migración 11).
  // Ventana emergente con el detalle de la política (efecto hielo y fondo desenfocado). Hay que aceptarla para seguir.
  async function avisoPrivacidad() {
    let pendiente = false;
    try { pendiente = await rpcSesion("privacidad_pendiente"); } catch (e) { return; }
    if (!pendiente || document.getElementById("aviso-privacidad")) return;
    const crear = (etiqueta, clase, texto) => {
      const n = document.createElement(etiqueta);
      if (clase) n.className = clase;
      if (texto !== undefined) n.textContent = texto;
      return n;
    };
    const dlg = crear("dialog", "dialogo-privacidad");
    dlg.id = "aviso-privacidad";
    dlg.setAttribute("aria-labelledby", "privacidad-titulo");
    dlg.setAttribute("aria-describedby", "privacidad-intro");

    const cab = crear("div", "privacidad-cabecera");
    const icono = crear("span", "privacidad-icono");
    icono.setAttribute("aria-hidden", "true");
    const escudo = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    escudo.setAttribute("viewBox", "0 0 24 24");
    const trazo = document.createElementNS("http://www.w3.org/2000/svg", "path");
    trazo.setAttribute("d", "M12 3 5 6v5c0 4.4 3 8.3 7 9.5 4-1.2 7-5.1 7-9.5V6l-7-3zm-3 9 2 2 4-4");
    escudo.append(trazo);
    icono.append(escudo);
    const titulos = crear("div");
    titulos.append(crear("p", "ceja", "Antes de continuar"), crear("h2", "", "Política de privacidad"));
    titulos.lastChild.id = "privacidad-titulo";
    cab.append(icono, titulos);

    const intro = crear("p", "privacidad-intro", "ChangePlanner TI guarda algunos datos tuyos para controlar los cambios en la infraestructura de TI. Esto es lo que debes saber:");
    intro.id = "privacidad-intro";
    const PUNTOS = [
      ["Qué guardamos", "Tu nombre, correo o usuario, tu rol o pantallas, y los cambios que registras, comentas o adjuntas."],
      ["Bitácora", "Cada acción (alta, edición, eliminación, descarga) queda registrada con fecha, hora y dirección IP."],
      ["Para qué", "Darte acceso, llevar el control de los cambios y su reporte a gerencia, y responder auditorías internas."],
      ["Quién lo ve", "Solo las personas con el rol o las pantallas que corresponden; el servidor lo comprueba en cada operación."],
      ["Cuánto tiempo", "Mientras sea necesario para el control de cambios y las auditorías (como referencia, cinco años)."],
      ["Tus derechos", "Puedes pedir al Administrador ver, corregir o eliminar tus datos de cuenta."]
    ];
    const lista = crear("ul", "privacidad-puntos");
    PUNTOS.forEach(([titulo, texto], k) => {
      const li = crear("li");
      li.style.setProperty("--i", k);
      li.append(crear("strong", "", titulo), crear("span", "", texto));
      lista.append(li);
    });
    const enlace = crear("a", "", "Leer la política de privacidad completa");
    enlace.href = "privacidad.html";
    enlace.target = "_blank";
    enlace.rel = "noopener";
    const nota = crear("p", "privacidad-nota");
    nota.append(enlace, ". No usamos cookies de publicidad ni analítica.");
    const error = crear("p", "mensaje error");
    error.hidden = true;
    error.setAttribute("role", "alert");

    const boton = crear("button", "", "Entendido, acepto");
    boton.type = "button";
    boton.id = "btn-aceptar-privacidad";
    boton.addEventListener("click", async () => {
      boton.disabled = true;
      try {
        await rpcSesion("aceptar_privacidad");
        dlg.classList.add("cerrando");
        setTimeout(() => { dlg.close(); dlg.remove(); }, 220);
      } catch (e) {
        boton.disabled = false;
        error.textContent = e.message;
        error.hidden = false;
      }
    });
    const pie = crear("div", "privacidad-pie");
    pie.append(boton);

    dlg.append(cab, intro, lista, nota, error, pie);
    // Hay que aceptarla: Escape no la cierra
    dlg.addEventListener("cancel", (ev) => ev.preventDefault());
    document.body.append(dlg);
    dlg.showModal();
    boton.focus();
  }

  // ---- Menú de cuenta y confirmación de cierre (semana 9) ----
  // En la cabecera queda solo el avatar con las iniciales. Al pulsarlo se abre un panel de hielo con
  // el nombre, el correo (o el usuario local), el rol y tres acciones: cambiar contraseña, tema y cerrar sesión.
  // «Cerrar sesión» pide confirmación en una ventana con el fondo desenfocado.
  const SVG_NS = "http://www.w3.org/2000/svg";
  const ICONOS = {
    llave: ["M7 15a4 4 0 1 1 3.9-5H21v3h-2v3h-3v-3h-5.1A4 4 0 0 1 7 15z", "M7 11.5v.01"],
    luna: ["M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"],
    sol: ["M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8z", "M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"],
    salir: ["M14 8V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2v-2", "M9 12h12M18 9l3 3-3 3"],
    cerrar: ["M6 6l12 12M18 6L6 18"]
  };
  function icono(nombre) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", "icono-cuenta");
    for (const d of ICONOS[nombre]) {
      const p = document.createElementNS(SVG_NS, "path");
      p.setAttribute("d", d);
      svg.append(p);
    }
    return svg;
  }
  function nodo(etiqueta, clase, texto) {
    const n = document.createElement(etiqueta);
    if (clase) n.className = clase;
    if (texto !== undefined) n.textContent = texto;
    return n;
  }
  function datosCuenta(perfil) {
    const local = perfil.tipo === "local";
    // Las cuentas con rol que entran con usuario (correo interno @local.invalid) muestran su usuario, no ese correo
    const conUsuario = local || (!!perfil.usuario && window.LOGICA && window.LOGICA.esCorreoLocal(perfil.correo));
    return {
      nombre: perfil.nombre_completo || (conUsuario ? perfil.usuario : perfil.correo) || "Usuario",
      contacto: conUsuario ? "Usuario: " + (perfil.usuario || "") : (perfil.correo || ""),
      rol: local ? "Usuario local" : (perfil.rol || "")
    };
  }
  function avatar(nombre, clase) {
    const a = nodo("span", "avatar-cuenta " + clase, window.LOGICA ? window.LOGICA.iniciales(nombre) : "?");
    a.setAttribute("aria-hidden", "true");
    return a;
  }

  function crearMenuCuenta(perfil) {
    const d = datosCuenta(perfil);
    const boton = nodo("button", "btn-cuenta");
    boton.type = "button";
    boton.id = "btn-cuenta";
    boton.setAttribute("aria-haspopup", "dialog");
    boton.setAttribute("aria-expanded", "false");
    boton.setAttribute("aria-controls", "panel-cuenta");
    boton.setAttribute("aria-label", "Cuenta de " + d.nombre + " (" + d.rol + ")");
    boton.title = d.nombre + " · " + d.rol;
    boton.append(avatar(d.nombre, "avatar-chico"));

    const panel = nodo("div", "panel-cuenta");
    panel.id = "panel-cuenta";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Tu cuenta");
    panel.hidden = true;

    const cerrar = nodo("button", "panel-cuenta-cerrar");
    cerrar.type = "button";
    cerrar.setAttribute("aria-label", "Cerrar el menú de cuenta");
    cerrar.append(icono("cerrar"));

    const tarjeta = nodo("div", "cuenta-tarjeta");
    const ficha = nodo("div", "cuenta-ficha");
    const textos = nodo("div", "cuenta-textos");
    textos.append(nodo("strong", "cuenta-nombre", d.nombre), nodo("span", "cuenta-contacto", d.contacto), nodo("span", "cuenta-rol", d.rol));
    ficha.append(avatar(d.nombre, "avatar-grande"), textos);

    const fila = (id, nombreIcono, texto) => {
      const b = nodo("button", "cuenta-fila");
      b.type = "button";
      b.id = id;
      b.append(icono(nombreIcono), nodo("span", "", texto));
      return b;
    };
    const contrasena = fila("btn-cuenta-contrasena", "llave", "Cambiar contraseña");
    contrasena.addEventListener("click", () => { window.location.href = "restablecer.html"; });
    const tema = fila("btn-cuenta-tema", "luna", "");
    const pintarTema = () => {
      const noche = document.documentElement.dataset.tema === "noche";
      tema.replaceChildren(icono(noche ? "sol" : "luna"), nodo("span", "", noche ? "Cambiar a modo día" : "Cambiar a modo noche"));
    };
    pintarTema();
    tema.addEventListener("click", () => {
      if (window.TEMA) window.TEMA.alternar();
      pintarTema();
    });
    const salir = fila("btn-cuenta-salir", "salir", "Cerrar sesión");
    salir.classList.add("cuenta-salir");
    salir.addEventListener("click", () => { cerrarPanel(false); confirmarCierre(perfil); });

    tarjeta.append(ficha, contrasena, tema, salir);
    panel.append(cerrar, tarjeta);
    document.body.append(panel);

    // El panel va en <body> (posición fija bajo el avatar) para que su desenfoque tome toda la página
    // Se alinea con el borde del avatar más cercano (a la derecha en escritorio, a la izquierda en teléfonos)
    function ubicar() {
      const r = boton.getBoundingClientRect();
      const ancho = panel.offsetWidth;
      const izquierda = r.left + r.width / 2 < window.innerWidth / 2;
      const x = izquierda ? r.left : r.right - ancho;
      panel.style.setProperty("--panel-top", Math.round(r.bottom + 10) + "px");
      panel.style.setProperty("--panel-izquierda", Math.round(Math.min(Math.max(8, x), window.innerWidth - ancho - 8)) + "px");
      panel.classList.toggle("desde-izquierda", izquierda);
    }
    function abrirPanel() {
      pintarTema();
      panel.hidden = false;
      ubicar();
      panel.classList.remove("cerrando");
      boton.setAttribute("aria-expanded", "true");
      contrasena.focus();
    }
    function cerrarPanel(devolverFoco) {
      if (panel.hidden) return;
      boton.setAttribute("aria-expanded", "false");
      panel.classList.add("cerrando");
      setTimeout(() => { if (panel.classList.contains("cerrando")) panel.hidden = true; }, 180);
      if (devolverFoco) boton.focus();
    }
    boton.addEventListener("click", () => (panel.hidden || panel.classList.contains("cerrando") ? abrirPanel() : cerrarPanel(true)));
    cerrar.addEventListener("click", () => cerrarPanel(true));
    document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && !panel.hidden) cerrarPanel(true); });
    document.addEventListener("pointerdown", (ev) => {
      if (!panel.hidden && !panel.contains(ev.target) && !boton.contains(ev.target)) cerrarPanel(false);
    });
    window.addEventListener("resize", () => { if (!panel.hidden) ubicar(); });
    window.addEventListener("scroll", () => { if (!panel.hidden) ubicar(); }, { passive: true });
    return boton;
  }

  let dlgSalir = null;
  function confirmarCierre(perfil) {
    if (!dlgSalir) {
      const d = datosCuenta(perfil);
      dlgSalir = nodo("dialog", "dialogo-hielo dialogo-salir");
      dlgSalir.id = "confirmar-salir";
      dlgSalir.setAttribute("aria-labelledby", "salir-titulo");
      const marca = nodo("div", "salir-icono");
      marca.append(icono("salir"));
      const titulo = nodo("h2", "", "¿Deseas cerrar tu sesión?");
      titulo.id = "salir-titulo";
      const quien = nodo("div", "salir-quien");
      const textos = nodo("div", "cuenta-textos");
      textos.append(nodo("strong", "cuenta-nombre", d.nombre), nodo("span", "cuenta-rol", d.rol));
      quien.append(avatar(d.nombre, "avatar-mediano"), textos);
      const texto = nodo("p", "salir-texto", "Tendrás que iniciar sesión de nuevo para volver a ChangePlanner TI.");
      const si = nodo("button", "", "Sí, cerrar sesión");
      si.type = "button";
      si.id = "btn-confirmar-salir";
      si.addEventListener("click", () => { si.disabled = true; cerrarSesion(); });
      const no = nodo("button", "btn-texto", "Seguir en la sesión");
      no.type = "button";
      no.id = "btn-cancelar-salir";
      const cerrarDialogo = () => {
        dlgSalir.classList.add("cerrando");
        setTimeout(() => { dlgSalir.classList.remove("cerrando"); dlgSalir.close(); document.getElementById("btn-cuenta").focus(); }, 200);
      };
      no.addEventListener("click", cerrarDialogo);
      dlgSalir.addEventListener("cancel", (ev) => { ev.preventDefault(); cerrarDialogo(); });
      const pie = nodo("div", "salir-pie");
      pie.append(si, no);
      dlgSalir.append(marca, titulo, quien, texto, pie);
      document.body.append(dlgSalir);
    }
    dlgSalir.showModal();
    document.getElementById("btn-cancelar-salir").focus();
  }

  // ---- Cierre de sesión por inactividad (semana 9) ----
  // 1 hora sin usar la app (en ninguna pestaña) cierra la sesión. A los 50 minutos aparece una ventana de hielo
  // con la cuenta regresiva para seguir o salir. Se revisa cada segundo y al volver a la pestaña o de la suspensión.
  let vigilando = false;
  let dlgInactividad = null;
  let cerrandoPorInactividad = false;

  function ultimaActividad() {
    try { return Number(window.localStorage.getItem(CLAVE_ACTIVIDAD)) || 0; } catch (e) { return 0; }
  }
  function marcarActividad() {
    try { window.localStorage.setItem(CLAVE_ACTIVIDAD, String(Date.now())); } catch (e) { /* sin almacenamiento */ }
  }

  function crearAvisoInactividad() {
    const crear = (etiqueta, clase, texto) => {
      const n = document.createElement(etiqueta);
      if (clase) n.className = clase;
      if (texto !== undefined) n.textContent = texto;
      return n;
    };
    const dlg = crear("dialog", "dialogo-hielo dialogo-inactividad");
    dlg.id = "aviso-inactividad";
    dlg.setAttribute("aria-labelledby", "inactividad-titulo");
    dlg.setAttribute("aria-describedby", "inactividad-texto");

    const reloj = crear("div", "inactividad-reloj");
    reloj.setAttribute("aria-hidden", "true");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 120 120");
    const pista = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    pista.setAttribute("class", "inactividad-pista");
    const arco = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    arco.setAttribute("class", "inactividad-arco");
    for (const c of [pista, arco]) { c.setAttribute("cx", "60"); c.setAttribute("cy", "60"); c.setAttribute("r", "52"); }
    svg.append(pista, arco);
    const cuenta = crear("strong", "inactividad-cuenta", "10:00");
    reloj.append(svg, cuenta);

    const titulo = crear("h2", "", "¿Sigues ahí?");
    titulo.id = "inactividad-titulo";
    const texto = crear("p", "inactividad-texto");
    texto.id = "inactividad-texto";
    const restanteTexto = crear("strong", "", "10:00");
    texto.append("No hemos detectado actividad. Por seguridad, tu sesión se cerrará en ", restanteTexto, " minutos.");
    const vivo = crear("p", "solo-lectores");
    vivo.setAttribute("aria-live", "polite");

    const salir = crear("button", "btn-texto", "Cerrar sesión");
    salir.type = "button";
    salir.id = "btn-inactividad-salir";
    salir.addEventListener("click", () => cerrarSesion());
    const seguir = crear("button", "", "Seguir en la sesión");
    seguir.type = "button";
    seguir.id = "btn-inactividad-seguir";
    seguir.addEventListener("click", () => { marcarActividad(); ocultarAvisoInactividad(); });
    const pie = crear("div", "inactividad-pie");
    pie.append(salir, seguir);

    dlg.append(reloj, titulo, texto, vivo, pie);
    // Escape también cuenta como «sigo aquí»
    dlg.addEventListener("cancel", (ev) => { ev.preventDefault(); marcarActividad(); ocultarAvisoInactividad(); });
    dlg.actualizar = (restante, total) => {
      const t = window.LOGICA.cuentaRegresiva(restante);
      cuenta.textContent = t;
      restanteTexto.textContent = t;
      arco.style.setProperty("--avance", String(Math.max(0, Math.min(1, restante / total))));
      dlg.classList.toggle("urgente", restante <= 60 * 1000);
      // Para lectores de pantalla, solo cada minuto (no cada segundo)
      const minutos = Math.ceil(restante / 60000);
      if (vivo.dataset.minutos !== String(minutos)) {
        vivo.dataset.minutos = String(minutos);
        vivo.textContent = "La sesión se cerrará en " + minutos + (minutos === 1 ? " minuto." : " minutos.");
      }
    };
    document.body.append(dlg);
    return dlg;
  }

  function mostrarAvisoInactividad(restante) {
    if (!dlgInactividad) dlgInactividad = crearAvisoInactividad();
    const total = window.LOGICA.INACTIVIDAD.cerrarMs - window.LOGICA.INACTIVIDAD.avisoMs;
    dlgInactividad.actualizar(restante, total);
    if (!dlgInactividad.open) {
      // Si la ventana de privacidad está abierta, el aviso queda encima
      dlgInactividad.classList.remove("cerrando");
      dlgInactividad.showModal();
      document.getElementById("btn-inactividad-seguir").focus();
    }
  }

  function ocultarAvisoInactividad() {
    if (!dlgInactividad || !dlgInactividad.open) return;
    dlgInactividad.classList.add("cerrando");
    setTimeout(() => { if (dlgInactividad.classList.contains("cerrando")) dlgInactividad.close(); }, 220);
  }

  function revisarInactividad() {
    if (cerrandoPorInactividad || !window.LOGICA) return;
    if (!leerSesion()) return; // se cerró en otra pestaña: lo maneja el evento storage
    const e = window.LOGICA.estadoInactividad(ultimaActividad(), Date.now());
    if (e.fase === "cerrar") {
      cerrandoPorInactividad = true;
      cerrarSesion("inactividad");
    } else if (e.fase === "aviso") {
      mostrarAvisoInactividad(e.restante);
    } else {
      ocultarAvisoInactividad();
    }
  }

  function vigilarInactividad() {
    if (vigilando || !window.LOGICA) return;
    vigilando = true;
    if (!ultimaActividad()) marcarActividad();
    revisarInactividad();
    // Cualquier uso de la página cuenta (se guarda como mucho cada 5 s). Con el aviso abierto hay que elegir un botón.
    let guardado = 0;
    const registrar = () => {
      if (dlgInactividad && dlgInactividad.open) return;
      const ahora = Date.now();
      if (ahora - guardado < 5000) return;
      guardado = ahora;
      marcarActividad();
    };
    for (const ev of ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "scroll"]) {
      window.addEventListener(ev, registrar, { passive: true, capture: true });
    }
    window.setInterval(revisarInactividad, 1000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) revisarInactividad(); });
    window.addEventListener("storage", (ev) => {
      if (ev.key === CLAVE_SESION && !ev.newValue) { window.location.replace("login.html"); return; }
      if (ev.key === CLAVE_ACTIVIDAD) revisarInactividad(); // se siguió en otra pestaña: se quita el aviso aquí
    });
  }

  function mostrarSinPermiso(texto) {
    const main = document.querySelector("main");
    const seccion = document.createElement("section");
    const h2 = document.createElement("h2");
    h2.textContent = "Sin permiso";
    const p = document.createElement("p");
    p.textContent = texto;
    const a = document.createElement("a");
    a.href = "index.html";
    a.textContent = "Volver al inicio";
    seccion.append(h2, p, a);
    main.replaceChildren(seccion);
    main.hidden = false;
  }

  // Cada página la llama al empezar. Devuelve el perfil si el usuario puede ver la página; si no, null.
  // ---- Aviso sin conexión (semana 9) · estilo notificación de iOS con efecto hielo ----
  // B · Tarjeta: la página no pudo cargar. Explica qué pasó, qué revisar y se reconecta sola.
  // A · Banner: la conexión se cae mientras se usa la app. Baja desde arriba y se va solo al volver internet.
  // La conexión se comprueba contra el endpoint de salud (rpc/salud), no solo con navigator.onLine,
  // porque el teléfono puede tener wifi sin internet o el servidor puede estar en mantenimiento.
  const SVG_NS_RED = "http://www.w3.org/2000/svg";
  function iconoSinRed(clase) {
    const svg = document.createElementNS(SVG_NS_RED, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", clase);
    for (const d of ["M12 18h.01", "M9.2 15.2a4 4 0 0 1 5.6 0", "M6.3 12.3a8 8 0 0 1 4-2.1", "M17.7 12.3a8 8 0 0 0-2-1.4",
      "M3.5 9.4a12 12 0 0 1 3.6-2.3", "M20.5 9.4A12 12 0 0 0 11 6.1", "M3 3l18 18"]) {
      const p = document.createElementNS(SVG_NS_RED, "path");
      p.setAttribute("d", d);
      svg.append(p);
    }
    return svg;
  }
  function elemento(etiqueta, clase, texto) {
    const n = document.createElement(etiqueta);
    if (clase) n.className = clase;
    if (texto !== undefined) n.textContent = texto;
    return n;
  }

  async function hayConexion() {
    if (navigator.onLine === false) return false;
    try {
      const c = config();
      const resp = await fetch(c.SUPABASE_URL + "/rest/v1/rpc/salud?apikey=" + encodeURIComponent(c.SUPABASE_ANON_KEY), { cache: "no-store" });
      return resp.status < 500; // 200 (o 404 si aún no existe la función): el servidor respondió
    } catch (e) {
      return false;
    }
  }

  let tarjetaSinConexion = false;
  function mostrarSinConexion() {
    tarjetaSinConexion = true;
    ocultarBanner(true);
    const main = document.querySelector("main");
    if (!main) return;
    const tarjeta = elemento("section", "sin-conexion-tarjeta");
    tarjeta.id = "sin-conexion";
    tarjeta.setAttribute("role", "alert");
    tarjeta.setAttribute("aria-labelledby", "sin-conexion-titulo");
    const marca = elemento("span", "sin-conexion-icono");
    marca.append(iconoSinRed("icono-sin-red"));
    const titulo = elemento("h2", "", "No hay conexión");
    titulo.id = "sin-conexion-titulo";
    const texto = elemento("p", "sin-conexion-texto", "No pudimos comunicarnos con el servidor. Lo que ya guardaste no se pierde.");
    const pasos = elemento("ul", "sin-conexion-pasos");
    pasos.setAttribute("aria-label", "Qué puedes revisar");
    for (const t of ["Activa el wifi o los datos móviles", "Quita el modo avión", "Abre otra página web para probar tu internet",
      "Si tu internet funciona, el servicio puede estar en mantenimiento: intenta en unos minutos"]) {
      pasos.append(elemento("li", "", t));
    }
    const boton = elemento("button", "sin-conexion-reintentar", "Reintentar ahora");
    boton.type = "button";
    const estado = elemento("p", "sin-conexion-estado", "Se reconecta sola al volver internet");
    estado.setAttribute("aria-live", "polite");
    tarjeta.append(marca, titulo, texto, pasos, boton, estado);
    main.replaceChildren(tarjeta);
    main.hidden = false;

    let probando = false;
    async function reintentar() {
      if (probando) return;
      probando = true;
      estado.textContent = "Comprobando la conexión…";
      if (await hayConexion()) {
        estado.textContent = "Conexión restablecida. Cargando…";
        window.location.reload();
        return;
      }
      estado.textContent = "Todavía sin conexión. Se reconecta sola al volver internet";
      probando = false;
    }
    boton.addEventListener("click", reintentar);
    window.addEventListener("online", reintentar);
    window.setInterval(() => { if (navigator.onLine !== false) reintentar(); }, 15000);
    boton.focus({ preventScroll: true });
  }

  let banner = null, relojBanner = null;
  function crearBanner() {
    banner = elemento("div", "banner-conexion");
    banner.id = "banner-conexion";
    banner.setAttribute("role", "status");
    banner.setAttribute("aria-live", "polite");
    banner.hidden = true;
    const marca = elemento("span", "banner-conexion-icono");
    marca.append(iconoSinRed("icono-sin-red"));
    const cuerpo = elemento("div", "banner-conexion-cuerpo");
    const titulo = elemento("strong", "banner-conexion-titulo", "Sin conexión a internet");
    const texto = elemento("span", "banner-conexion-texto", "Tus datos están seguros. Revisa el wifi o los datos móviles.");
    const fila = elemento("span", "banner-conexion-fila");
    const boton = elemento("button", "banner-conexion-reintentar", "Reintentar");
    boton.type = "button";
    const cuenta = elemento("small", "banner-conexion-cuenta", "");
    fila.append(boton, cuenta);
    cuerpo.append(titulo, texto, fila);
    banner.append(marca, cuerpo);
    document.body.append(banner);
    boton.addEventListener("click", () => probarBanner());
  }
  async function probarBanner() {
    if (!banner || banner.hidden) return;
    const cuenta = banner.querySelector(".banner-conexion-cuenta");
    cuenta.textContent = window.LOGICA ? window.LOGICA.textoReintento(0) : "Reintentando…";
    if (await hayConexion()) {
      window.clearInterval(relojBanner);
      banner.classList.add("restablecida");
      banner.querySelector(".banner-conexion-titulo").textContent = "Conexión restablecida";
      banner.querySelector(".banner-conexion-texto").textContent = "Ya puedes seguir trabajando.";
      cuenta.textContent = "";
      window.setTimeout(() => ocultarBanner(false), 2500);
      return;
    }
    contarBanner();
  }
  function contarBanner() {
    const cuenta = banner.querySelector(".banner-conexion-cuenta");
    let restante = window.LOGICA ? window.LOGICA.SEGUNDOS_REINTENTO : 10;
    const pintar = () => { cuenta.textContent = window.LOGICA ? window.LOGICA.textoReintento(restante) : ""; };
    window.clearInterval(relojBanner);
    pintar();
    relojBanner = window.setInterval(() => {
      restante -= 1;
      pintar();
      if (restante <= 0) { window.clearInterval(relojBanner); probarBanner(); }
    }, 1000);
  }
  function avisarSinConexion() {
    if (tarjetaSinConexion || !document.body) return;
    if (!banner) crearBanner();
    if (!banner.hidden && !banner.classList.contains("restablecida")) return;
    banner.classList.remove("restablecida", "saliendo");
    banner.querySelector(".banner-conexion-titulo").textContent = "Sin conexión a internet";
    banner.querySelector(".banner-conexion-texto").textContent = "Tus datos están seguros. Revisa el wifi o los datos móviles.";
    banner.hidden = false;
    contarBanner();
  }
  function ocultarBanner(inmediato) {
    if (!banner || banner.hidden) return;
    window.clearInterval(relojBanner);
    if (inmediato) { banner.hidden = true; return; }
    banner.classList.add("saliendo");
    window.setTimeout(() => { banner.hidden = true; banner.classList.remove("saliendo", "restablecida"); }, 300);
  }
  window.addEventListener("offline", avisarSinConexion);
  window.addEventListener("online", () => probarBanner());
  function revisarAlCargar() { if (navigator.onLine === false) avisarSinConexion(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", revisarAlCargar);
  else revisarAlCargar();

  async function proteger(rolesPermitidos) {
    const desdeUrl = leerSesionDeUrl();
    const s = (desdeUrl && desdeUrl.sesion) || leerSesion();
    if (!s) { irAlLogin(); return null; }
    let perfil;
    try {
      perfil = await cargarPerfil(s);
    } catch (e) {
      if (esDeRed(e)) mostrarSinConexion();
      else mostrarSinPermiso(e.message);
      return null;
    }
    if (!perfil) { irAlLogin(); return null; }
    if (!perfil.activo) {
      guardarSesion(null);
      mostrarSinPermiso("Tu cuenta está desactivada. Contacta al administrador.");
      return null;
    }
    pintarMenu(perfil);
    pintarPie();
    avisoPrivacidad();
    vigilarInactividad();
    if (perfil.tipo === "local") {
      // Cuenta local: entra solo a las pantallas marcadas. Si no tiene Inicio, va a la primera que sí tenga.
      const item = MENU.find((m) => m.href.toLowerCase() === paginaActual());
      if (item && !puede(perfil, item.pantalla, item.roles)) {
        const otra = window.LOGICA && window.LOGICA.primeraPagina(perfil, MENU);
        if (item.pantalla === "inicio" && otra) { window.location.replace(otra); return null; }
        mostrarSinPermiso("No tienes acceso a esta pantalla. Pide al administrador que la habilite.");
        return null;
      }
    } else if (rolesPermitidos && !rolesPermitidos.includes(perfil.rol)) {
      mostrarSinPermiso("Tu rol (" + perfil.rol + ") no tiene acceso a esta página.");
      return null;
    }
    const main = document.querySelector("main");
    if (main) main.hidden = false;
    // Avisa a js/notificaciones.js (campana) que ya hay sesión y perfil
    document.dispatchEvent(new CustomEvent("cp:sesion", { detail: perfil }));
    return perfil;
  }

  window.AUTH = {
    MENU, puede,
    leerSesion, obtenerToken, contenidoJwt, leerSesionDeUrl, cargarPerfil,
    iniciarSesion, registrarse, recuperarContrasena, cambiarContrasena, cerrarSesion,
    proteger, irAlLogin, avisarSinConexion, hayConexion
  };
})();
