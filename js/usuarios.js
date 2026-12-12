// Usuarios.html · gestión de usuarios y roles (solo Administrador)
// Crear: registro normal de Supabase Auth + admin_guardar_usuario para el rol.
// Leer: tabla perfiles (la política RLS deja ver todos solo al Administrador).
// Actualizar: admin_guardar_usuario desde la ventana «Editar» (semana 9). Eliminar: admin_eliminar_usuario.
(function () {
  "use strict";
  const { listar, rpc, mostrarMensaje, ocultarMensaje } = window.CP;

  const msg = document.getElementById("mensaje");
  const cuerpo = document.querySelector("#tabla-usuarios tbody");
  const fNuevo = document.getElementById("form-nuevo");
  // Semana 9: crear usuario en ventana emergente; los errores se ven dentro de la ventana
  const dlgNuevo = document.getElementById("dlg-nuevo");
  const msgNuevo = document.getElementById("msg-nuevo");
  let yo = null;

  const dlgEditar = document.getElementById("dlg-editar");
  const fEditar = document.getElementById("form-editar");
  const msgEditar = document.getElementById("msg-editar");
  const conteo = document.getElementById("conteo-usuarios");
  let editando = null; // usuario abierto en la ventana de edición

  const el = (etiqueta, clase, texto) => {
    const n = document.createElement(etiqueta);
    if (clase) n.className = clase;
    if (texto !== undefined) n.textContent = texto; // textContent: sin inyección de HTML
    return n;
  };
  function celda(contenido, clase, etiqueta) {
    const td = el("td", clase);
    if (etiqueta) td.dataset.etiqueta = etiqueta;
    if (contenido instanceof Node) td.append(contenido); else td.textContent = contenido;
    return td;
  }
  function iniciales(nombre) {
    // Solo palabras que empiezan con letra: «Andrés Admin (demo)» → AA
    const partes = String(nombre || "?").trim().split(/\s+/).filter((p) => /^\p{L}/u.test(p));
    return ((partes[0] || "?")[0] + (partes.length > 1 ? partes[partes.length - 1][0] : "")).toUpperCase();
  }

  // Botones de la columna Acciones (mismo estilo que Cambios registrados)
  const ICONOS = {
    editar: "M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4",
    eliminar: "M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"
  };
  function icono(nombre) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", ICONOS[nombre]);
    svg.append(path);
    return svg;
  }

  function filaUsuario(u) {
    const tr = el("tr", u.activo ? "" : "inactivo");
    const esYo = u.id === yo.id;

    const quien = el("span", "quien");
    const nombre = el("strong", "", u.nombre_completo);
    if (esYo) nombre.append(" ", el("span", "etiqueta-tu", "Tú"));
    quien.append(nombre, el("small", "correo", u.correo));
    const avatar = el("span", "avatar", iniciales(u.nombre_completo));
    avatar.setAttribute("aria-hidden", "true");
    const tdNombre = el("td", "col-usuario");
    const persona = el("div", "persona");
    persona.append(avatar, quien);
    tdNombre.append(persona);

    const rol = el("span", "insignia rol-" + u.rol.toLowerCase(), u.rol);
    const estado = el("span", "insignia " + (u.activo ? "res-exitoso" : "res-pendiente"), u.activo ? "Activo" : "Inactivo");

    const editar = el("button", "btn-mini btn-con-icono btn-editar-usuario");
    editar.type = "button";
    editar.append(icono("editar"), document.createTextNode("Editar"));
    editar.setAttribute("aria-label", "Editar " + u.correo);
    editar.addEventListener("click", () => abrirEditar(u));

    const acciones = el("div", "acciones");
    acciones.append(editar);
    if (!esYo) {
      const eliminar = el("button", "btn-mini btn-icono-fila btn-peligro");
      eliminar.type = "button";
      eliminar.title = "Eliminar cuenta";
      eliminar.setAttribute("aria-label", "Eliminar la cuenta de " + u.correo);
      eliminar.append(icono("eliminar"));
      eliminar.addEventListener("click", async () => {
        if (!window.confirm("¿Eliminar la cuenta de " + u.correo + "? Esta acción no se puede deshacer.")) return;
        eliminar.disabled = true;
        try {
          await rpc("admin_eliminar_usuario", { p_id: u.id });
          mostrarMensaje(msg, "Cuenta " + u.correo + " eliminada.", "ok");
          await cargar(false);
        } catch (e) {
          mostrarMensaje(msg, e.message, "error");
          eliminar.disabled = false;
        }
      });
      acciones.append(eliminar);
    }

    tr.append(
      tdNombre,
      celda(rol, "", "Rol"),
      celda(estado, "", "Estado"),
      celda(new Date(u.created_at).toLocaleDateString("es"), "", "Registrado"),
      celda(acciones, "col-acciones")
    );
    return tr;
  }

  // ---- Ventana de edición ----
  function abrirEditar(u) {
    editando = u;
    const e = fEditar.elements;
    const esYo = u.id === yo.id;
    e.nombre.value = u.nombre_completo;
    e.correo.value = u.correo;
    e.rol.value = u.rol;
    e.estado.value = u.activo ? "Activo" : "Inactivo";
    // La base no deja quitarse el rol de Administrador ni desactivar la propia cuenta: se avisa antes
    e.rol.disabled = esYo;
    e.estado.disabled = esYo;
    document.getElementById("dlg-editar-titulo").textContent = esYo ? "Editar tu cuenta" : "Editar a " + u.nombre_completo;
    document.getElementById("editar-nota").textContent = esYo
      ? "Es tu cuenta: no puedes quitarte el rol de Administrador ni desactivarla. El correo es el usuario de acceso y no se puede cambiar."
      : "El correo es el usuario de acceso y no se puede cambiar; si cambia, crea una cuenta nueva. Una cuenta inactiva no puede entrar, pero su historial se conserva.";
    document.getElementById("btn-enlace-contrasena").disabled = false;
    ocultarMensaje(msgEditar);
    ocultarMensaje(msg);
    dlgEditar.showModal();
    e.nombre.focus();
  }

  fEditar.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (!editando) return;
    const e = fEditar.elements;
    const nombre = e.nombre.value.trim();
    if (nombre.length < 3) {
      mostrarMensaje(msgEditar, "El nombre debe tener al menos 3 caracteres.", "error");
      return;
    }
    const boton = document.getElementById("btn-guardar-editar");
    boton.disabled = true;
    try {
      await rpc("admin_guardar_usuario", {
        p_id: editando.id, p_nombre: nombre, p_rol: e.rol.value, p_activo: e.estado.value === "Activo"
      });
      const correo = editando.correo;
      dlgEditar.close();
      await cargar(false);
      mostrarMensaje(msg, "Usuario " + correo + " actualizado.", "ok");
    } catch (err) {
      mostrarMensaje(msgEditar, err.message, "error");
    } finally {
      boton.disabled = false;
    }
  });

  document.getElementById("btn-enlace-contrasena").addEventListener("click", async (ev) => {
    if (!editando) return;
    const boton = ev.currentTarget;
    boton.disabled = true;
    try {
      await window.AUTH.recuperarContrasena(editando.correo);
      mostrarMensaje(msgEditar, "Se envió a " + editando.correo + " un enlace para cambiar la contraseña.", "ok");
    } catch (err) {
      mostrarMensaje(msgEditar, err.message, "error");
      boton.disabled = false;
    }
  });

  document.getElementById("btn-cancelar-editar").addEventListener("click", () => dlgEditar.close());
  dlgEditar.addEventListener("close", () => { editando = null; ocultarMensaje(msgEditar); });

  async function cargar(conAviso) {
    if (conAviso !== false) mostrarMensaje(msg, "Cargando usuarios…", "info");
    try {
      const usuarios = await listar("perfiles?select=id,correo,nombre_completo,rol,activo,created_at&order=nombre_completo");
      cuerpo.replaceChildren(...usuarios.map(filaUsuario));
      const activos = usuarios.filter((u) => u.activo).length;
      conteo.textContent = usuarios.length + (usuarios.length === 1 ? " usuario" : " usuarios") + " · " + activos + (activos === 1 ? " activo." : " activos.");
      if (conAviso !== false) ocultarMensaje(msg);
    } catch (e) {
      mostrarMensaje(msg, e.message, "error");
    }
  }

  fNuevo.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const e = fNuevo.elements;
    if (!/[A-Za-z]/.test(e.contrasena.value) || !/\d/.test(e.contrasena.value)) {
      mostrarMensaje(msgNuevo, "La contraseña temporal debe tener letras y números.", "error");
      return;
    }
    const boton = fNuevo.querySelector('button[type="submit"]');
    boton.disabled = true;
    mostrarMensaje(msgNuevo, "Creando usuario…", "info");
    try {
      // guardarSesion:false → el administrador sigue con su propia sesión
      const r = await window.AUTH.registrarse(e.correo.value, e.contrasena.value, e.nombre.value, { guardarSesion: false });
      let texto = "Usuario " + e.correo.value + " creado";
      if (r.usuarioId && e.rol.value !== "Visualizador") {
        await rpc("admin_guardar_usuario", { p_id: r.usuarioId, p_nombre: e.nombre.value, p_rol: e.rol.value, p_activo: true });
        texto += " con rol " + e.rol.value;
      }
      if (r.confirmar) texto += ". Debe confirmar su correo antes de entrar";
      dlgNuevo.close();
      await cargar(false);
      mostrarMensaje(msg, texto + ".", "ok");
    } catch (err) {
      mostrarMensaje(msgNuevo, err.message, "error");
    } finally {
      boton.disabled = false;
    }
  });

  document.getElementById("btn-crear-usuario").addEventListener("click", () => {
    fNuevo.reset();
    ocultarMensaje(msgNuevo);
    dlgNuevo.showModal();
    fNuevo.elements.nombre.focus();
  });
  document.getElementById("btn-cancelar-nuevo").addEventListener("click", () => dlgNuevo.close());
  dlgNuevo.addEventListener("close", () => { fNuevo.reset(); ocultarMensaje(msgNuevo); });

  window.AUTH.proteger(["Administrador"]).then((perfil) => {
    if (!perfil) return;
    yo = perfil;
    cargar();
  });
})();
