// Integración externa (semana 9): feriados oficiales desde la API pública Nager.Date (https://date.nager.at).
// Se usan para avisar cuando un cambio se programa en un día feriado y para mostrar el próximo feriado.
// - Sin clave ni datos del usuario: solo se envía el año y el país (CONFIG.PAIS_FERIADOS, por defecto HN).
// - La respuesta se valida (LOGICA.normalizarFeriados) y se guarda 7 días en este navegador.
// - Si la API no responde en 5 s, la app sigue funcionando sin el aviso (nunca bloquea un registro).
(function () {
  "use strict";
  const API = "https://date.nager.at/api/v3/PublicHolidays/";
  const DIAS_CACHE = 7;
  const ESPERA_MS = 5000;
  const pais = () => ((window.CONFIG && window.CONFIG.PAIS_FERIADOS) || "HN").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 2);

  function leerCache(clave) {
    try {
      const t = localStorage.getItem(clave);
      if (!t) return null;
      const c = JSON.parse(t);
      return Date.now() - c.guardado < DIAS_CACHE * 86400000 ? c.feriados : null;
    } catch (e) { return null; }
  }
  function guardarCache(clave, feriados) {
    try { localStorage.setItem(clave, JSON.stringify({ guardado: Date.now(), feriados })); } catch (e) { /* sin almacenamiento */ }
  }

  const enCurso = {};
  async function delAnio(anio) {
    const a = Number(anio);
    if (!Number.isInteger(a) || a < 2000 || a > 2100) return [];
    const clave = "cp_feriados_" + pais() + "_" + a;
    const guardados = leerCache(clave);
    if (guardados) return guardados;
    if (enCurso[clave]) return enCurso[clave];
    enCurso[clave] = (async () => {
      const control = new AbortController();
      const reloj = setTimeout(() => control.abort(), ESPERA_MS);
      try {
        const resp = await fetch(API + a + "/" + pais(), { signal: control.signal, credentials: "omit", referrerPolicy: "no-referrer" });
        if (!resp.ok) return [];
        const feriados = window.LOGICA.normalizarFeriados(await resp.json());
        guardarCache(clave, feriados);
        return feriados;
      } catch (e) {
        return []; // sin conexión o la API cayó: la app sigue sin el aviso
      } finally {
        clearTimeout(reloj);
        delete enCurso[clave];
      }
    })();
    return enCurso[clave];
  }

  // ¿La fecha (aaaa-mm-dd) es feriado? Devuelve { fecha, nombre } o null
  async function deFecha(fecha) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha || "")) return null;
    return window.LOGICA.feriadoEn(await delAnio(fecha.slice(0, 4)), fecha);
  }

  // Feriados entre dos fechas (puede cruzar de año)
  async function entre(desde, hasta) {
    const anios = [];
    for (let a = Number(desde.slice(0, 4)); a <= Number(hasta.slice(0, 4)); a++) anios.push(a);
    const todos = (await Promise.all(anios.map(delAnio))).flat();
    return window.LOGICA.feriadosEntre(todos, desde, hasta);
  }

  // Campos de fecha con data-feriados: al elegir un feriado aparece un aviso (no impide guardar)
  function vigilar(campo) {
    const aviso = document.createElement("small");
    aviso.className = "aviso-feriado";
    aviso.id = campo.id + "-feriado";
    aviso.setAttribute("role", "status");
    aviso.hidden = true;
    campo.insertAdjacentElement("afterend", aviso);
    const revisar = async () => {
      const valor = campo.value;
      const f = await deFecha(valor);
      if (campo.value !== valor) return; // cambió mientras se consultaba
      aviso.textContent = f ? "Atención: " + f.fecha + " es feriado (" + f.nombre + ")." : "";
      aviso.hidden = !f;
      const ligados = (campo.getAttribute("aria-describedby") || "").split(" ").filter(Boolean);
      if (f && !ligados.includes(aviso.id)) campo.setAttribute("aria-describedby", ligados.concat(aviso.id).join(" "));
    };
    campo.addEventListener("change", revisar);
    campo.addEventListener("input", revisar);
    if (campo.value) revisar();
  }
  function iniciar() { document.querySelectorAll("input[type=date][data-feriados]").forEach(vigilar); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar);
  else iniciar();

  window.FERIADOS = { delAnio, deFecha, entre, pais, vigilar };
})();
