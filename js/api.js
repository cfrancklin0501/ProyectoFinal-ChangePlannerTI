// Cliente mínimo para la API REST de Supabase (PostgREST), sin librerías externas.
// Expone window.CP con utilidades compartidas por todas las páginas.
// Desde la semana 4 cada petición va con el token del usuario que inició sesión (js/auth.js).
(function () {
  "use strict";

  const SEPARADOR_CSV = ","; // si tu Excel abre el CSV en una sola columna, cámbialo a ";"

  const L = window.LOGICA; // js/logica.js: funciones puras probadas con node --test

  const COLUMNAS_CAMBIOS = [
    { campo: "fecha_ingreso", titulo: "Fecha de ingreso" },
    { campo: "codigo_empleado", titulo: "Código Empleado" },
    { campo: "usuario", titulo: "Usuario" },
    { campo: "area", titulo: "Área" },
    { campo: "id_area", titulo: "ID Área" },
    { campo: "id_solicitud", titulo: "ID Solicitud" },
    { campo: "rfc", titulo: "RFC" },
    { campo: "rfc_ambito", titulo: "RFC Local / Regional" },
    { campo: "id_rfc_bi", titulo: "ID-RFC-BI" },
    { campo: "actividad", titulo: "Actividad" },
    { campo: "clasificacion", titulo: "Clasificación" },
    { campo: "etapa", titulo: "Etapa" },
    { campo: "fecha_sesion", titulo: "Fecha de sesión" },
    { campo: "fecha_ejecucion", titulo: "Fecha de ejecución" },
    { campo: "resultado", titulo: "Resultado" },
    { campo: "confirmacion", titulo: "Confirmación" },
    { campo: "aprobado_por", titulo: "Aprobado por" },
    { campo: "fecha_aprobacion", titulo: "Fecha de Aprobación" },
    { campo: "firmadas", titulo: "Firmadas" },
    { campo: "observaciones", titulo: "Observaciones" },
    { campo: "estado", titulo: "Aprobación semanal" }
  ];

  function configuracion() {
    const c = window.CONFIG || {};
    if (!c.SUPABASE_URL || c.SUPABASE_URL.includes("TU-PROYECTO") ||
        !c.SUPABASE_ANON_KEY || c.SUPABASE_ANON_KEY.includes("TU-CLAVE")) {
      throw new Error("Falta configurar js/config.js con la URL y la clave pública de Supabase.");
    }
    return c;
  }

  function cabeceras(clave, token) {
    const h = { apikey: clave, "Content-Type": "application/json" };
    if (token) h.Authorization = "Bearer " + token;
    return h;
  }

  function traducirError(datos, estado) {
    console.error("Error de la API:", estado, datos);
    return L.traducirError(datos, estado);
  }

  async function pedir(ruta, opciones) {
    const c = configuracion();
    // Sin internet, obtenerToken lanza un error marcado (sinConexion) y la sesión se conserva
    const token = window.AUTH ? await window.AUTH.obtenerToken() : null;
    if (!token) {
      if (window.AUTH) window.AUTH.irAlLogin();
      throw new Error("Tu sesión terminó. Inicia sesión de nuevo.");
    }
    let resp;
    try {
      resp = await fetch(c.SUPABASE_URL + "/rest/v1/" + ruta, Object.assign({}, opciones, {
        headers: cabeceras(c.SUPABASE_ANON_KEY, token)
      }));
    } catch (e) {
      // Falta de red: banner de hielo (js/auth.js) y un error marcado para no confundirlo con un permiso
      if (window.AUTH && window.AUTH.avisarSinConexion) window.AUTH.avisarSinConexion();
      const sinRed = new Error(L.MENSAJE_SIN_CONEXION);
      sinRed.sinConexion = true;
      throw sinRed;
    }
    if (resp.status === 401) {
      if (window.AUTH) window.AUTH.irAlLogin();
      throw new Error("Tu sesión expiró. Inicia sesión de nuevo.");
    }
    const texto = await resp.text();
    let datos = null;
    try { datos = texto ? JSON.parse(texto) : null; } catch (e) { datos = null; }
    if (!resp.ok) throw new Error(traducirError(datos, resp.status));
    return datos;
  }

  const listar = (ruta) => pedir(ruta, { method: "GET" });
  const rpc = (nombre, argumentos) =>
    pedir("rpc/" + nombre, { method: "POST", body: JSON.stringify(argumentos) });

  // ---- Fechas (siempre en hora LOCAL del usuario, nunca UTC) ----
  const hoy = () => L.fechaIso(new Date());
  const { valorSemana, parseSemana, textoCelda } = L;
  const semanaActual = () => valorSemana(L.semanaIso(new Date()));

  // ---- Interfaz ----
  function mostrarMensaje(elemento, texto, tipo) {
    elemento.textContent = texto;
    elemento.className = "mensaje " + (tipo || "info");
    elemento.hidden = false;
  }
  function ocultarMensaje(elemento) {
    elemento.textContent = "";
    elemento.hidden = true;
  }
  window.CP = {
    SEPARADOR_CSV, COLUMNAS_CAMBIOS,
    listar, rpc, hoy, semanaActual, valorSemana, parseSemana,
    mostrarMensaje, ocultarMensaje, textoCelda
  };
})();
