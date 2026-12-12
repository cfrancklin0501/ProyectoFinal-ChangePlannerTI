// login.html · iniciar sesión, crear cuenta y pedir el correo de recuperación
(function () {
  "use strict";
  const AUTH = window.AUTH;
  const msg = document.getElementById("mensaje");

  function mostrar(texto, tipo) {
    msg.textContent = texto;
    msg.className = "mensaje " + (tipo || "info");
    msg.hidden = false;
  }

  // A dónde volver después de entrar (solo páginas del propio sitio)
  function destino() {
    const v = new URLSearchParams(window.location.search).get("volver") || "";
    return /^[A-Za-z0-9_-]+\.html$/.test(v) && v !== "login.html" ? v : "index.html";
  }

  // ---- Pestañas (Iniciar sesión / Crear cuenta) y panel de recuperación ----
  // "tab-recuperar" no es una pestaña visible: se abre con el enlace «¿Olvidaste tu contraseña?».
  const paneles = [
    ["tab-entrar", "form-entrar"],
    ["tab-registro", "form-registro"],
    ["tab-recuperar", "form-recuperar"]
  ];
  const pestanasVisibles = document.querySelector(".pestanas");
  function activar(idTab) {
    for (const [tab, form] of paneles) {
      const activa = tab === idTab;
      const boton = document.getElementById(tab);
      if (boton) boton.setAttribute("aria-selected", String(activa));
      document.getElementById(form).hidden = !activa;
    }
    pestanasVisibles.hidden = idTab === "tab-recuperar";
    msg.hidden = true;
    const primerCampo = document.querySelector("#" + paneles.find(([t]) => t === idTab)[1] + " input");
    if (primerCampo) primerCampo.focus();
  }
  for (const [tab] of paneles) {
    const boton = document.getElementById(tab);
    if (boton) boton.addEventListener("click", () => activar(tab));
  }
  document.getElementById("ir-recuperar").addEventListener("click", () => {
    // Si ya escribió su correo, se copia al formulario de recuperación
    document.getElementById("recuperar-correo").value = document.getElementById("entrar-correo").value;
    activar("tab-recuperar");
  });
  for (const enlace of document.querySelectorAll("[data-ir]")) {
    enlace.addEventListener("click", () => activar(enlace.dataset.ir));
  }

  // Al fallar el inicio de sesión se marcan los campos; se limpia al volver a escribir
  const camposEntrar = ["entrar-correo", "entrar-contrasena"].map((id) => document.getElementById(id));
  function marcarError(activo) {
    for (const c of camposEntrar) {
      if (activo) c.setAttribute("aria-invalid", "true"); else c.removeAttribute("aria-invalid");
    }
  }
  for (const c of camposEntrar) c.addEventListener("input", () => marcarError(false));

  async function conBoton(form, accion) {
    const boton = form.querySelector('button[type="submit"]');
    boton.disabled = true;
    try { await accion(); } catch (e) { mostrar(e.message, "error"); } finally { boton.disabled = false; }
  }

  // ---- Efecto hielo mientras se verifica la cuenta (semana 9) ----
  // Una capa de cristal escarchado cubre la tarjeta con un brillo que la recorre; se quita si hay error.
  const tarjeta = document.getElementById("acceso");
  const hielo = document.createElement("div");
  hielo.className = "hielo-verificando";
  hielo.setAttribute("aria-hidden", "true");
  const giro = document.createElement("span");
  giro.className = "hielo-giro";
  const textoHielo = document.createElement("strong");
  textoHielo.textContent = "Verificando tu cuenta…";
  hielo.append(giro, textoHielo);
  tarjeta.append(hielo);
  const verificando = (activo) => tarjeta.classList.toggle("verificando", activo);

  // ---- Iniciar sesión ----
  const fEntrar = document.getElementById("form-entrar");
  fEntrar.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const boton = fEntrar.querySelector('button[type="submit"]');
    conBoton(fEntrar, async () => {
      mostrar("Verificando…", "info");
      boton.textContent = "Ingresando…";
      verificando(true);
      try {
        await AUTH.iniciarSesion(fEntrar.elements.correo.value, fEntrar.elements.contrasena.value);
      } catch (e) {
        verificando(false);
        marcarError(true);
        boton.textContent = "Iniciar sesión";
        throw e;
      }
      window.location.replace(destino());
    });
  });

  // ---- Crear cuenta ----
  const fRegistro = document.getElementById("form-registro");
  fRegistro.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const e = fRegistro.elements;
    if (e.contrasena.value !== e.confirmar.value) {
      mostrar("Las contraseñas no coinciden.", "error");
      e.confirmar.focus();
      return;
    }
    if (!/[A-Za-z]/.test(e.contrasena.value) || !/\d/.test(e.contrasena.value)) {
      mostrar("La contraseña debe tener letras y números.", "error");
      e.contrasena.focus();
      return;
    }
    conBoton(fRegistro, async () => {
      mostrar("Creando tu cuenta…", "info");
      const r = await AUTH.registrarse(e.correo.value, e.contrasena.value, e.nombre.value);
      if (r.sesion) {
        window.location.replace("index.html");
        return;
      }
      fRegistro.reset();
      activar("tab-entrar");
      mostrar("Cuenta creada. Te enviamos un correo para confirmarla; después podrás iniciar sesión.", "ok");
    });
  });

  // ---- Recuperar contraseña ----
  const fRecuperar = document.getElementById("form-recuperar");
  fRecuperar.addEventListener("submit", (ev) => {
    ev.preventDefault();
    conBoton(fRecuperar, async () => {
      mostrar("Enviando…", "info");
      await AUTH.recuperarContrasena(fRecuperar.elements.correo.value);
      // Mismo mensaje exista o no la cuenta, para no revelar qué correos están registrados
      mostrar("Si el correo está registrado, recibirás un enlace para crear una contraseña nueva.", "ok");
    });
  });

  // ---- Al volver del correo de confirmación ----
  const r = AUTH.leerSesionDeUrl();
  if (r && r.error) {
    mostrar(r.error, "error");
  } else if (r && r.tipo === "recovery") {
    window.location.replace("restablecer.html");
  } else if (r && r.sesion) {
    window.location.replace("index.html");
  } else if (AUTH.leerSesion()) {
    // Ya hay sesión abierta
    window.location.replace(destino());
  } else if (new URLSearchParams(window.location.search).get("motivo") === "inactividad") {
    // Semana 9: la sesión se cerró sola tras 1 hora sin uso
    mostrar("Tu sesión se cerró por seguridad después de 1 hora sin actividad. Inicia sesión de nuevo para continuar donde estabas.", "info");
  }
})();
