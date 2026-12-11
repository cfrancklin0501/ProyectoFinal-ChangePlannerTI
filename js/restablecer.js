// restablecer.html · llega desde el enlace del correo de recuperación (la sesión temporal viene en el #hash)
(function () {
  "use strict";
  const AUTH = window.AUTH;
  const form = document.getElementById("form-restablecer");
  const msg = document.getElementById("mensaje");
  const boton = form.querySelector('button[type="submit"]');

  function mostrar(texto, tipo) {
    msg.textContent = texto;
    msg.className = "mensaje " + (tipo || "info");
    msg.hidden = false;
  }

  const r = AUTH.leerSesionDeUrl();
  if (r && r.error) {
    mostrar(r.error, "error");
    boton.disabled = true;
  } else if (!AUTH.leerSesion()) {
    mostrar("Abre esta página desde el enlace que te enviamos por correo. Si expiró, pide uno nuevo en «¿Olvidaste tu contraseña?».", "error");
    boton.disabled = true;
  }

  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const e = form.elements;
    if (e.contrasena.value !== e.confirmar.value) { mostrar("Las contraseñas no coinciden.", "error"); return; }
    if (!/[A-Za-z]/.test(e.contrasena.value) || !/\d/.test(e.contrasena.value)) {
      mostrar("La contraseña debe tener letras y números.", "error");
      return;
    }
    boton.disabled = true;
    mostrar("Guardando…", "info");
    try {
      await AUTH.cambiarContrasena(e.contrasena.value);
      form.reset();
      form.hidden = true;
      mostrar("Contraseña actualizada. Ya puedes usar la aplicación.", "ok");
      const a = document.createElement("a");
      a.href = "index.html";
      a.textContent = "Ir al inicio";
      a.className = "boton-acceso enlace-boton";
      msg.after(a);
    } catch (err) {
      mostrar(err.message, "error");
      boton.disabled = false;
    }
  });
})();
