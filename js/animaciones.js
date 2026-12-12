// Animaciones de todo el sitio (rediseño semana 9, con la línea gráfica de la presentación de Seguridad TI).
// Solo agrega clases: el movimiento está en Estilos.css (bloque 16) y se apaga si el sistema pide
// menos movimiento (prefers-reduced-motion). Nada de aquí cambia datos ni permisos.
(function () {
  "use strict";
  const raiz = document.documentElement;
  const reducir = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  raiz.classList.add("con-animaciones");
  if (reducir) raiz.classList.add("movimiento-reducido");

  // ---- 1. Aparecer al entrar en pantalla ----
  // Bloques que suben y aparecen, uno tras otro, cuando se ven por primera vez.
  const SELECTOR = [
    "main > section", "main > article", ".seccion-cabecera", ".panel-filtros", ".barra-resultados",
    "main fieldset", "#resumen > ul > li", ".documento > *", ".form-catalogo", "main .tabla-desplazable"
  ].join(",");

  const observador = "IntersectionObserver" in window && !reducir
    ? new IntersectionObserver((entradas) => {
      for (const e of entradas) {
        if (!e.isIntersecting) continue;
        e.target.classList.add("visible");
        observador.unobserve(e.target);
      }
    }, { rootMargin: "0px 0px -6% 0px", threshold: 0.04 })
    : null;

  function preparar(raizBusqueda) {
    if (!observador) return;
    const nodos = raizBusqueda.querySelectorAll(SELECTOR);
    let orden = 0;
    for (const n of nodos) {
      if (n.classList.contains("revelar") || n.closest("dialog") || n.closest(".pagina-tablero #tablero")) continue;
      n.classList.add("revelar");
      n.style.setProperty("--retardo", Math.min(orden++, 6) * 70 + "ms");
      observador.observe(n);
    }
  }

  // ---- 2. Onda al pulsar botones ----
  document.addEventListener("pointerdown", (ev) => {
    if (reducir) return;
    const b = ev.target.closest("button, .boton, nav a");
    if (!b || b.disabled) return;
    const r = b.getBoundingClientRect();
    const onda = document.createElement("span");
    onda.className = "onda";
    const lado = Math.max(r.width, r.height) * 2;
    onda.style.setProperty("--x", ev.clientX - r.left - lado / 2 + "px");
    onda.style.setProperty("--y", ev.clientY - r.top - lado / 2 + "px");
    onda.style.setProperty("--lado", lado + "px");
    b.classList.add("con-onda");
    b.append(onda);
    onda.addEventListener("animationend", () => onda.remove());
  }, { passive: true });

  // ---- 3. Cabecera compacta al bajar ----
  // Dos umbrales (histéresis): al compactarse la cabecera mide ~100 px menos (solo queda el menú) y, como ocupa lugar en la
  // página, el navegador corrige el desplazamiento en esa misma cantidad. Con un solo umbral (40 px) la
  // corrección lo cruzaba de vuelta y la cabecera se encogía y crecía sin parar (temblor). La distancia
  // entre COMPACTAR y EXPANDIR debe ser mayor que esa diferencia de altura.
  const cabecera = document.querySelector("header.cabecera");
  if (cabecera) {
    const COMPACTAR = 180;
    const EXPANDIR = 10;
    let pendiente = false;
    const revisar = () => {
      pendiente = false;
      const y = window.scrollY;
      const compacta = cabecera.classList.contains("compacta");
      if (!compacta && y > COMPACTAR) cabecera.classList.add("compacta");
      else if (compacta && y < EXPANDIR) cabecera.classList.remove("compacta");
    };
    window.addEventListener("scroll", () => {
      if (!pendiente) { pendiente = true; requestAnimationFrame(revisar); }
    }, { passive: true });
    revisar();
  }

  // ---- 4. Números que cuentan al aparecer (Resumen semanal y cualquier [data-contar]) ----
  function contar(nodo) {
    const texto = nodo.textContent.trim();
    const m = /^(\d[\d,.]*)(\s*%?)$/.exec(texto);
    if (!m || reducir) return;
    const destino = Number(m[1].replace(/,/g, ""));
    if (!Number.isFinite(destino) || destino === 0) return;
    const decimales = (m[1].split(".")[1] || "").length;
    const inicio = performance.now();
    const duracion = 700;
    const paso = (t) => {
      const p = Math.min(1, (t - inicio) / duracion);
      const v = destino * (1 - Math.pow(1 - p, 3));
      nodo.textContent = v.toLocaleString("es-HN", { minimumFractionDigits: decimales, maximumFractionDigits: decimales }) + m[2];
      if (p < 1) requestAnimationFrame(paso);
      else nodo.textContent = texto;
    };
    requestAnimationFrame(paso);
  }

  // ---- 5. Contenido que llega después (main se muestra tras validar la sesión, tablas, etc.) ----
  const vistos = new WeakSet();
  const alCambiar = new MutationObserver((cambios) => {
    for (const c of cambios) {
      if (c.type === "attributes" && c.target.tagName === "MAIN" && !c.target.hidden) preparar(c.target);
      for (const n of c.addedNodes) {
        if (n.nodeType !== 1) continue;
        preparar(n.parentNode || document);
        const numeros = n.matches && n.matches("#resumen li strong, [data-contar]") ? [n]
          : n.querySelectorAll ? n.querySelectorAll("#resumen li strong, [data-contar]") : [];
        for (const x of numeros) if (!vistos.has(x)) { vistos.add(x); contar(x); }
      }
      if (c.type === "characterData" || c.type === "childList") {
        const padre = c.target.nodeType === 1 ? c.target : c.target.parentElement;
        if (padre && padre.matches && padre.matches("#resumen li strong") && !padre.dataset.contando) {
          padre.dataset.contando = "1";
          contar(padre);
          setTimeout(() => { delete padre.dataset.contando; }, 800);
        }
      }
    }
  });
  const iniciar = () => {
    preparar(document);
    alCambiar.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
    requestAnimationFrame(() => raiz.classList.add("pagina-lista"));
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar);
  else iniciar();
})();
