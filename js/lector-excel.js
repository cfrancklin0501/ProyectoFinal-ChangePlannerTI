// Lector mínimo de Excel (.xlsx) y CSV en el navegador, sin librerías externas (la CSP solo permite 'self').
// Un .xlsx es un ZIP con XML: se lee el índice del ZIP, se descomprime cada parte con
// DecompressionStream("deflate-raw") y se interpreta el XML con DOMParser. Solo se LEEN valores:
// nada del archivo se ejecuta ni se inserta como HTML. Las macros (.xlsm) no se aceptan.
// Expone window.LECTOR_EXCEL.leer(archivo) → { hoja, filas: [[valor, …], …] }
(function () {
  "use strict";
  const L = window.LOGICA;
  const LIMITE_DESCOMPRIMIDO = 40 * 1024 * 1024; // freno contra "bombas ZIP"

  const u16 = (b, i) => b[i] | (b[i + 1] << 8);
  const u32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;

  // Índice del ZIP (directorio central) → Map nombre → { metodo, tamano, real, inicio }
  function leerIndiceZip(b) {
    let fin = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
      if (u32(b, i) === 0x06054b50) { fin = i; break; }
    }
    if (fin < 0) throw new Error("El archivo no es un Excel válido (.xlsx).");
    const total = u16(b, fin + 10);
    let p = u32(b, fin + 16);
    const entradas = new Map();
    for (let n = 0; n < total; n++) {
      if (u32(b, p) !== 0x02014b50) throw new Error("El archivo de Excel está dañado.");
      const metodo = u16(b, p + 10);
      const tamano = u32(b, p + 20);
      const real = u32(b, p + 24);
      const largoNombre = u16(b, p + 28);
      const largoExtra = u16(b, p + 30);
      const largoComentario = u16(b, p + 32);
      const local = u32(b, p + 42);
      const nombre = new TextDecoder().decode(b.subarray(p + 46, p + 46 + largoNombre));
      entradas.set(nombre, { metodo, tamano, real, local });
      p += 46 + largoNombre + largoExtra + largoComentario;
    }
    return entradas;
  }

  async function leerParte(b, entradas, nombre) {
    const e = entradas.get(nombre);
    if (!e) return null;
    if (e.real > LIMITE_DESCOMPRIMIDO) throw new Error("El archivo de Excel es demasiado grande para importarlo.");
    const inicio = e.local + 30 + u16(b, e.local + 26) + u16(b, e.local + 28);
    const datos = b.subarray(inicio, inicio + e.tamano);
    let bytes;
    if (e.metodo === 0) bytes = datos;
    else if (e.metodo === 8) {
      if (typeof DecompressionStream !== "function") {
        throw new Error("Tu navegador no puede leer archivos .xlsx. Guarda el Excel como CSV e impórtalo así.");
      }
      const flujo = new Blob([datos]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      bytes = new Uint8Array(await new Response(flujo).arrayBuffer());
    } else throw new Error("El archivo de Excel usa una compresión que no se puede leer.");
    return new DOMParser().parseFromString(new TextDecoder().decode(bytes), "application/xml");
  }

  const hijos = (nodo, nombre) => (nodo ? [...nodo.getElementsByTagNameNS("*", nombre)] : []);

  // Formatos de número que son fechas (los integrados 14–22 y 45–47, o los personalizados con d/m/a)
  function formatosFecha(estilos) {
    const propios = {};
    for (const f of hijos(estilos, "numFmt")) propios[f.getAttribute("numFmtId")] = f.getAttribute("formatCode") || "";
    const xfs = hijos(hijos(estilos, "cellXfs")[0], "xf");
    return xfs.map((xf) => {
      const id = Number(xf.getAttribute("numFmtId") || 0);
      if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47)) return true;
      const codigo = (propios[id] || "").replace(/"[^"]*"|\[[^\]]*\]/g, "").toLowerCase();
      return /[dy]/.test(codigo) || /m.*[dy]|[dy].*m/.test(codigo);
    });
  }

  async function leerXlsx(buffer) {
    const b = new Uint8Array(buffer);
    if (u32(b, 0) !== 0x04034b50) throw new Error("El archivo no es un Excel .xlsx (ni un CSV).");
    const entradas = leerIndiceZip(b);
    if (entradas.has("xl/vbaProject.bin")) throw new Error("El archivo trae macros. Guárdalo como .xlsx normal (sin macros) e inténtalo de nuevo.");

    // Primera hoja según el libro y sus relaciones
    const libro = await leerParte(b, entradas, "xl/workbook.xml");
    if (!libro) throw new Error("El archivo no es un libro de Excel.");
    const hoja = hijos(libro, "sheet")[0];
    if (!hoja) throw new Error("El libro de Excel no tiene hojas.");
    const nombreHoja = hoja.getAttribute("name") || "Hoja 1";
    const rid = hoja.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id") || hoja.getAttribute("r:id");
    let ruta = "xl/worksheets/sheet1.xml";
    const rels = await leerParte(b, entradas, "xl/_rels/workbook.xml.rels");
    const rel = hijos(rels, "Relationship").find((r) => r.getAttribute("Id") === rid);
    if (rel) {
      const destino = rel.getAttribute("Target") || "";
      ruta = destino.startsWith("/") ? destino.slice(1) : "xl/" + destino.replace(/^\.\//, "");
    }

    const compartidos = hijos(await leerParte(b, entradas, "xl/sharedStrings.xml"), "si")
      .map((si) => hijos(si, "t").map((t) => t.textContent).join(""));
    const esFecha = formatosFecha(await leerParte(b, entradas, "xl/styles.xml"));

    const xml = await leerParte(b, entradas, ruta);
    if (!xml) throw new Error("No se encontró la hoja «" + nombreHoja + "» dentro del archivo.");
    const filas = [];
    for (const r of hijos(xml, "row")) {
      const numero = Number(r.getAttribute("r")) || filas.length + 1;
      if (numero > L.IMPORTAR_MAX_FILAS + 20) break;
      const fila = [];
      for (const c of hijos(r, "c")) {
        const col = L.indiceColumna(c.getAttribute("r")) >= 0 ? L.indiceColumna(c.getAttribute("r")) : fila.length;
        const tipo = c.getAttribute("t");
        const v = hijos(c, "v")[0];
        let valor = v ? v.textContent : "";
        if (tipo === "s") valor = compartidos[Number(valor)] || "";
        else if (tipo === "inlineStr") valor = hijos(c, "t").map((t) => t.textContent).join("");
        else if (tipo === "b") valor = valor === "1";
        else if (tipo === "str" || tipo === "e") valor = String(valor);
        else if (valor !== "") {
          const n = Number(valor);
          valor = esFecha[Number(c.getAttribute("s") || 0)] && n > 1 ? L.fechaDeSerieExcel(n) : n;
        }
        fila[col] = valor;
      }
      filas[numero - 1] = fila;
    }
    for (let i = 0; i < filas.length; i++) if (!filas[i]) filas[i] = [];
    return { hoja: nombreHoja, filas };
  }

  async function leer(archivo) {
    const nombre = String(archivo.name || "").toLowerCase();
    if (archivo.size > L.IMPORTAR_TAMANO_MAX) throw new Error("El archivo supera el máximo de 5 MB.");
    if (!archivo.size) throw new Error("El archivo está vacío.");
    if (nombre.endsWith(".csv") || nombre.endsWith(".txt")) {
      return { hoja: archivo.name, filas: L.leerCsv(await archivo.text()) };
    }
    if (nombre.endsWith(".xlsm") || nombre.endsWith(".xls")) {
      throw new Error("Formato no admitido. Guarda el archivo como Libro de Excel (.xlsx) o CSV.");
    }
    if (!nombre.endsWith(".xlsx")) throw new Error("Usa un archivo .xlsx o .csv.");
    return leerXlsx(await archivo.arrayBuffer());
  }

  window.LECTOR_EXCEL = { leer };
})();
