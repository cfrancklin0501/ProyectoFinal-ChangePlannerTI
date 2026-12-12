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
    { href: "Auditoria.html",          texto: "Auditoría",           pantalla: "auditoria",   roles: ["Administrador"] }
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
    try {
      resp = await fetch(c.SUPABASE_URL + "/auth/v1/" + ruta, Object.assign({}, opciones, { headers }));
    } catch (e) {
      throw new Error("No hay conexión con el servidor. Revisa tu internet e intenta de nuevo.");
    }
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
      }).catch(() => {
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
    const resp = await fetch(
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
      const quien = document.createElement("span");
      quien.className = "sesion-quien"; // se despliega al pasar el cursor sobre «Cerrar sesión»
      quien.textContent = perfil.nombre_completo + " · ";
      const rol = document.createElement("strong");
      rol.className = "rol";
      rol.textContent = perfil.tipo === "local" ? "Usuario local" : perfil.rol;
      quien.append(rol);
      const salir = document.createElement("button");
      salir.type = "button";
      salir.className = "btn-salir";
      salir.textContent = "Cerrar sesión";
      salir.addEventListener("click", () => cerrarSesion());
      caja.append(quien, salir);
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
    const resp = await fetch(c.SUPABASE_URL + "/rest/v1/rpc/" + nombre, {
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
  async function proteger(rolesPermitidos) {
    const desdeUrl = leerSesionDeUrl();
    const s = (desdeUrl && desdeUrl.sesion) || leerSesion();
    if (!s) { irAlLogin(); return null; }
    let perfil;
    try {
      perfil = await cargarPerfil(s);
    } catch (e) {
      mostrarSinPermiso(e.message);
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
    return perfil;
  }

  window.AUTH = {
    MENU, puede,
    leerSesion, obtenerToken, contenidoJwt, leerSesionDeUrl, cargarPerfil,
    iniciarSesion, registrarse, recuperarContrasena, cambiarContrasena, cerrarSesion,
    proteger, irAlLogin
  };
})();
