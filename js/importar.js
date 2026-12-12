// CambiosRegistrados.html · Importar cambios desde Excel o CSV (solo Administrador · semana 9)
// 1. Se lee el archivo en el navegador (js/lector-excel.js); nada se envía todavía.
// 2. Cada fila se revisa con las mismas reglas que el formulario (LOGICA.prepararImportacion)
//    y se muestra una vista previa con los problemas, fila por fila.
// 3. Al confirmar, cada fila válida pasa por registrar_cambio y, si trae fechas, por avanzar_etapa.
//    La base vuelve a validar todo y exige el rol Administrador; cada alta queda en la auditoría.
(function () {
  "use strict";
  const { listar, rpc, hoy, mostrarMensaje, ocultarMensaje, SEPARADOR_CSV } = window.CP;
  const L = window.LOGICA;

  const dlg = document.getElementById("dlg-importar");
  const abrir = document.getElementById("btn-importar");
  if (!dlg || !abrir) return;

  const pasos = [1, 2, 3].map((n) => document.getElementById("importar-paso-" + n));
  const indicadores = dlg.querySelectorAll(".pasos-importar li");
  const entrada = document.getElementById("archivo-importar");
  const zona = document.getElementById("zona-archivo");
  const msg = document.getElementById("importar-mensaje");
  const resumen = document.getElementById("resumen-importar");
  const cuerpoPrevia = document.querySelector("#tabla-previa tbody");
  const btnConfirmar = document.getElementById("btn-importar-confirmar");
  const btnVolver = document.getElementById("btn-importar-volver");
  const btnCerrar = document.getElementById("btn-importar-cerrar");
  const barra = document.getElementById("progreso-barra");
  const progreso = document.getElementById("progreso-importar");
  const textoProgreso = document.getElementById("progreso-texto");
  const listaResultado = document.getElementById("resultado-importar");

  let catalogos = null;
  let preparadas = [];
  let importando = false;
  let huboAltas = false;

  const el = (etiqueta, clase, texto) => {
    const n = document.createElement(etiqueta);
    if (clase) n.className = clase;
    if (texto !== undefined) n.textContent = texto;
    return n;
  };

  function irAPaso(n) {
    pasos.forEach((p, i) => { p.hidden = i !== n - 1; });
    indicadores.forEach((li) => {
      const k = Number(li.dataset.paso);
      li.classList.toggle("activo", k === n);
      li.classList.toggle("hecho", k < n);
    });
    btnVolver.hidden = n !== 2;
    btnConfirmar.hidden = n !== 2;
    btnCerrar.textContent = n === 3 ? "Cerrar" : "Cancelar";
  }

  async function cargarCatalogos() {
    if (catalogos) return catalogos;
    const [areas, clasificaciones, resultados, ambitos] = await Promise.all([
      listar("areas?select=id,codigo,nombre,activa&order=nombre"),
      listar("clasificaciones?select=id,nombre,requiere_justificacion&order=id"),
      listar("resultados_cambio?select=id,nombre&order=id"),
      listar("ambitos_rfc?select=id,nombre&order=id")
    ]);
    catalogos = { areas, clasificaciones, resultados, ambitos };
    return catalogos;
  }

  function reiniciar() {
    preparadas = [];
    huboAltas = false;
    entrada.value = "";
    cuerpoPrevia.replaceChildren();
    resumen.replaceChildren();
    listaResultado.replaceChildren();
    ocultarMensaje(msg);
    irAPaso(1);
  }

  abrir.addEventListener("click", () => {
    reiniciar();
    dlg.showModal();
  });

  dlg.addEventListener("cancel", (ev) => { if (importando) ev.preventDefault(); });
  dlg.addEventListener("close", () => { if (huboAltas && window.REGISTRADOS) window.REGISTRADOS.recargar(); });
  btnVolver.addEventListener("click", reiniciar);

  // ---- Paso 1: elegir o soltar el archivo ----
  entrada.addEventListener("change", () => { if (entrada.files[0]) procesar(entrada.files[0]); });
  for (const tipo of ["dragenter", "dragover"]) {
    zona.addEventListener(tipo, (ev) => { ev.preventDefault(); zona.classList.add("encima"); });
  }
  for (const tipo of ["dragleave", "drop"]) {
    zona.addEventListener(tipo, () => zona.classList.remove("encima"));
  }
  zona.addEventListener("drop", (ev) => {
    ev.preventDefault();
    const archivo = ev.dataTransfer && ev.dataTransfer.files[0];
    if (archivo) procesar(archivo);
  });

  async function procesar(archivo) {
    mostrarMensaje(msg, "Leyendo «" + archivo.name + "»…", "info");
    zona.classList.add("leyendo");
    try {
      const [libro, cat] = await Promise.all([window.LECTOR_EXCEL.leer(archivo), cargarCatalogos()]);
      const r = L.prepararImportacion(libro.filas, cat, hoy());
      if (r.mapa.faltantes.length) {
        throw new Error("No se encontraron las columnas obligatorias: " + r.mapa.faltantes.join(", ") +
          ". Revisa que la primera fila tenga los títulos (puedes descargar la plantilla).");
      }
      if (!r.filas.length) throw new Error("El archivo no tiene filas con datos debajo de los títulos.");
      if (r.filas.length > L.IMPORTAR_MAX_FILAS) {
        throw new Error("El archivo tiene " + r.filas.length + " filas. Importa como máximo " + L.IMPORTAR_MAX_FILAS + " por vez.");
      }
      preparadas = r.filas;
      document.getElementById("archivo-elegido").textContent =
        archivo.name + " · hoja «" + libro.hoja + "» · " + r.filas.length + (r.filas.length === 1 ? " fila" : " filas") +
        (r.mapa.ignoradas.length ? " · columnas que no se usan: " + r.mapa.ignoradas.join(", ") : "");
      pintarPrevia("todas");
      ocultarMensaje(msg);
      irAPaso(2);
    } catch (e) {
      mostrarMensaje(msg, e.message, "error");
      entrada.value = "";
    } finally {
      zona.classList.remove("leyendo");
    }
  }

  // ---- Paso 2: revisión ----
  const validas = () => preparadas.filter((p) => !p.errores.length);

  function pintarResumen() {
    const ok = validas().length;
    const mal = preparadas.length - ok;
    const porEtapa = (e) => validas().filter((p) => p.etapa === e).length;
    const items = [
      ["listas", ok, ok === 1 ? "lista para importar" : "listas para importar"],
      ["problemas", mal, mal === 1 ? "con problemas (no se importa)" : "con problemas (no se importan)"],
      ["", porEtapa("Registrado"), "quedan Registrado"],
      ["", porEtapa("Aprobado en sesión"), "quedan Aprobado en sesión"],
      ["", porEtapa("Ejecutado"), "quedan Ejecutado"]
    ];
    resumen.replaceChildren(...items.map(([clase, n, texto]) => {
      const li = el("li", clase);
      li.append(el("strong", "", String(n)), el("span", "", texto));
      return li;
    }));
    btnConfirmar.disabled = ok === 0;
    btnConfirmar.textContent = ok ? "Importar " + ok + (ok === 1 ? " cambio" : " cambios") : "Nada que importar";
  }

  function pintarPrevia(ver) {
    pintarResumen();
    for (const b of dlg.querySelectorAll("[data-ver]")) b.setAttribute("aria-pressed", String(b.dataset.ver === ver));
    const lista = ver === "errores" ? preparadas.filter((p) => p.errores.length) : preparadas;
    if (!lista.length) {
      const tr = el("tr");
      const td = el("td", "", "Ninguna fila tiene problemas.");
      td.colSpan = 8;
      tr.append(td);
      cuerpoPrevia.replaceChildren(tr);
      return;
    }
    cuerpoPrevia.replaceChildren(...lista.map((p) => {
      const tr = el("tr", p.errores.length ? "previa-error" : "previa-ok");
      const estado = el("span", "insignia " + (p.errores.length ? "res-fallido" : "res-exitoso"), p.errores.length ? "Revisar" : "Lista");
      const celdas = [String(p.numero), estado, p.resumen.fecha || "—", p.resumen.usuario || "—", p.resumen.area || "—",
        p.resumen.codigo || "—", p.etapa];
      for (const c of celdas) {
        const td = el("td");
        if (typeof c === "string") td.textContent = c; else td.append(c);
        tr.append(td);
      }
      const det = el("td", "previa-detalle");
      if (p.errores.length) {
        const ul = el("ul", "previa-errores");
        for (const e of p.errores) ul.append(el("li", "", e));
        det.append(ul);
      } else {
        det.textContent = p.resumen.actividad;
      }
      tr.append(det);
      return tr;
    }));
  }

  for (const b of dlg.querySelectorAll("[data-ver]")) b.addEventListener("click", () => pintarPrevia(b.dataset.ver));

  // ---- Paso 3: importar, una fila tras otra ----
  btnConfirmar.addEventListener("click", async () => {
    const lista = validas();
    if (!lista.length || importando) return;
    importando = true;
    btnCerrar.disabled = true;
    irAPaso(3);
    let altas = 0;
    let fallos = 0;
    const filasResultado = [];
    for (let i = 0; i < lista.length; i++) {
      const p = lista[i];
      textoProgreso.textContent = "Importando fila " + p.numero + " (" + (i + 1) + " de " + lista.length + ")…";
      let id = null;
      try {
        id = await rpc("registrar_cambio", Object.assign({ p_resultado_id: pendienteId() }, p.registro));
        huboAltas = true;
        const notas = { firmadas: p.registro.p_firmadas, obs: p.registro.p_observaciones };
        if (p.sesion) {
          await rpc("avanzar_etapa", { p_id: id, p_fecha: p.sesion, p_firmadas: notas.firmadas, p_resultado_id: null, p_confirmacion: null, p_observaciones: notas.obs });
        }
        if (p.ejecucion) {
          await rpc("avanzar_etapa", { p_id: id, p_fecha: p.ejecucion.fecha, p_firmadas: notas.firmadas, p_resultado_id: p.ejecucion.resultadoId, p_confirmacion: p.ejecucion.confirmacion, p_observaciones: notas.obs });
        }
        altas++;
        filasResultado.push(["ok", "Fila " + p.numero + " → cambio #" + id + " (" + p.etapa + ")"]);
      } catch (e) {
        fallos++;
        filasResultado.push(["error", "Fila " + p.numero + (id ? " → se creó el cambio #" + id + " pero no avanzó de etapa: " : ": ") + e.message]);
      }
      const pct = Math.round(((i + 1) / lista.length) * 100);
      barra.style.width = pct + "%";
      progreso.setAttribute("aria-valuenow", String(pct));
    }
    importando = false;
    btnCerrar.disabled = false;
    textoProgreso.textContent = altas + (altas === 1 ? " cambio importado" : " cambios importados") +
      (fallos ? " · " + fallos + (fallos === 1 ? " fila con error" : " filas con error") : " sin errores") + ".";
    progreso.classList.add(fallos ? "con-errores" : "completo");
    listaResultado.replaceChildren(...filasResultado.map(([tipo, texto]) => el("li", tipo, texto)));
    mostrarMensaje(msg, fallos ? "Revisa las filas con error, corrígelas en el archivo e impórtalas de nuevo." : "Listo. La lista de cambios se actualiza al cerrar.", fallos ? "error" : "ok");
  });

  function pendienteId() {
    const p = (catalogos.resultados || []).find((r) => r.nombre === "Pendiente");
    if (!p) throw new Error("Falta el resultado «Pendiente» en el catálogo de resultados.");
    return p.id;
  }

  // ---- Plantilla CSV (se abre en Excel) ----
  document.getElementById("btn-plantilla").addEventListener("click", () => {
    const celda = (v) => (/[",;\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
    const titulos = L.COLUMNAS_IMPORTACION.map((c) => c.titulo);
    const ejemplo = {
      "Fecha de ingreso": "02/12/2026", "Código Empleado": "E1001", "Usuario": "mrivera", "Área": "Telecomunicaciones",
      "ID Solicitud": "SOL-12345", "RFC": "RFC-2026-001", "RFC Local / Regional": "Local", "ID-RFC-BI": "BI-001",
      "Actividad": "Actualización de firmware en firewall perimetral", "Clasificación": "Estándar", "Etapa": "Ejecutado",
      "Fecha de sesión": "03/12/2026", "Fecha de ejecución": "04/12/2026", "Resultado": "Exitoso",
      "Confirmación": "Sí", "Firmadas": "Sí", "Observaciones": ""
    };
    const lineas = [titulos.map(celda).join(SEPARADOR_CSV), titulos.map((t) => celda(ejemplo[t] || "")).join(SEPARADOR_CSV)];
    const url = URL.createObjectURL(new Blob(["﻿" + lineas.join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "plantilla-importar-cambios.csv";
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
})();
