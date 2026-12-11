// login.html y restablecer.html · ayudas de la pantalla de acceso
// - Botón de ojo para mostrar u ocultar la contraseña (.ver-contrasena con aria-controls)
// - Aviso cuando las mayúsculas están activadas (.aviso-mayus dentro del mismo .campo)
(function () {
  "use strict";

  for (const boton of document.querySelectorAll(".ver-contrasena")) {
    const campo = document.getElementById(boton.getAttribute("aria-controls"));
    if (!campo) continue;
    boton.addEventListener("click", () => {
      const mostrar = campo.type === "password";
      campo.type = mostrar ? "text" : "password";
      boton.setAttribute("aria-pressed", String(mostrar));
      boton.setAttribute("aria-label", mostrar ? "Ocultar contraseña" : "Mostrar contraseña");
      campo.focus();
    });
  }

  for (const aviso of document.querySelectorAll(".aviso-mayus")) {
    const campo = aviso.closest(".campo").querySelector("input");
    const revisar = (ev) => {
      if (typeof ev.getModifierState === "function") aviso.hidden = !ev.getModifierState("CapsLock");
    };
    campo.addEventListener("keydown", revisar);
    campo.addEventListener("keyup", revisar);
    campo.addEventListener("blur", () => { aviso.hidden = true; });
  }
})();
