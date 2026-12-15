// Escritor mínimo de Excel (.xlsx) sin librerías externas (la CSP solo permite 'self'; ver decisión 0005).
// Un .xlsx es un ZIP con XML: aquí se arma el XML de una hoja y se empaqueta en un ZIP «almacenado»
// (sin compresión, con su CRC-32), que Excel, LibreOffice y Numbers abren sin problema.
// - Los textos van como «inlineStr»: nunca se interpretan como fórmula (sin inyección de fórmulas).
// - Las fechas AAAA-MM-DD van como fecha real de Excel (número de serie con formato de fecha).
// - Encabezado en negrita, fijo al desplazar y con autofiltro.
// En el navegador queda en window.ESCRITOR_EXCEL; en Node se importa con require (pruebas unitarias).
(function (raiz, fabrica) {
  "use strict";
  const modulo = fabrica();
  if (typeof module === "object" && module.exports) module.exports = modulo;
  else raiz.ESCRITOR_EXCEL = modulo;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // ---- CRC-32 (lo exige el formato ZIP) ----
  const TABLA_CRC = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = TABLA_CRC[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  // ---- ZIP sin compresión ----
  function zip(archivos) {
    const codificador = new TextEncoder();
    const partes = [];
    const central = [];
    let desplazamiento = 0;
    const u16 = (v) => [v & 0xFF, (v >>> 8) & 0xFF];
    const u32 = (v) => [v & 0xFF, (v >>> 8) & 0xFF, (v >>> 16) & 0xFF, (v >>> 24) & 0xFF];
    for (const { nombre, contenido } of archivos) {
      const n = codificador.encode(nombre);
      const datos = typeof contenido === "string" ? codificador.encode(contenido) : contenido;
      const crc = crc32(datos);
      // versión 20, bandera 0x0800 (nombres UTF-8), método 0 (almacenado), fecha fija 1980-01-01
      const comun = [...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(datos.length), ...u32(datos.length), ...u16(n.length), ...u16(0)];
      const local = Uint8Array.from([...u32(0x04034b50), ...comun]);
      partes.push(local, n, datos);
      central.push(Uint8Array.from([...u32(0x02014b50), ...u16(20), ...comun, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(desplazamiento)]), n);
      desplazamiento += local.length + n.length + datos.length;
    }
    const tamCentral = central.reduce((s, b) => s + b.length, 0);
    const fin = Uint8Array.from([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(archivos.length), ...u16(archivos.length),
      ...u32(tamCentral), ...u32(desplazamiento), ...u16(0)]);
    const todo = [...partes, ...central, fin];
    const salida = new Uint8Array(todo.reduce((s, b) => s + b.length, 0));
    let p = 0;
    for (const b of todo) { salida.set(b, p); p += b.length; }
    return salida;
  }

  // ---- Hoja de cálculo ----
  // Quita caracteres de control que el XML no admite y escapa los especiales
  const xml = (v) => String(v)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  // A1, B1 … Z1, AA1 …
  function columna(i) {
    let s = "";
    for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
    return s;
  }

  // «2026-12-15» → número de serie de Excel (días desde 1899-12-30); otra cosa → null
  function serieFecha(texto) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(texto));
    if (!m) return null;
    const ms = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    const d = new Date(ms);
    if (d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null;
    return Math.round((ms - Date.UTC(1899, 11, 30)) / 86400000);
  }

  // Estilos: 0 normal · 1 fecha dd/mm/aaaa · 2 encabezado en negrita con fondo
  const ESTILOS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts>' +
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>' +
    '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FF013864"/><bgColor indexed="64"/></patternFill></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

  function celda(ref, valor, encabezado) {
    if (valor === null || valor === undefined || valor === "") return "";
    if (encabezado) return '<c r="' + ref + '" t="inlineStr" s="2"><is><t>' + xml(valor) + "</t></is></c>";
    if (typeof valor === "number" && Number.isFinite(valor)) return '<c r="' + ref + '"><v>' + valor + "</v></c>";
    if (typeof valor === "boolean") return '<c r="' + ref + '" t="inlineStr"><is><t>' + (valor ? "Sí" : "No") + "</t></is></c>";
    const serie = serieFecha(valor);
    if (serie !== null) return '<c r="' + ref + '" s="1"><v>' + serie + "</v></c>";
    return '<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' + xml(valor) + "</t></is></c>";
  }

  // Ancho de cada columna según su texto más largo (entre 8 y 60 caracteres)
  function anchos(filas) {
    const total = Math.max(0, ...filas.map((f) => f.length));
    const lista = [];
    for (let c = 0; c < total; c++) {
      const largo = Math.max(...filas.map((f) => {
        const v = f[c];
        return v === null || v === undefined ? 0 : serieFecha(v) !== null ? 10 : String(v).length;
      }));
      lista.push(Math.min(60, Math.max(8, largo + 2)));
    }
    return lista;
  }

  function hojaXml(filas) {
    const columnas = anchos(filas);
    const ultima = columna(Math.max(0, columnas.length - 1)) + Math.max(1, filas.length);
    const cols = columnas.length
      ? "<cols>" + columnas.map((w, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>').join("") + "</cols>"
      : "";
    const datos = filas.map((f, r) =>
      '<row r="' + (r + 1) + '">' + f.map((v, c) => celda(columna(c) + (r + 1), v, r === 0)).join("") + "</row>").join("");
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<dimension ref="A1:' + ultima + '"/>' +
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
      cols + "<sheetData>" + datos + "</sheetData>" +
      (filas.length && columnas.length ? '<autoFilter ref="A1:' + ultima + '"/>' : "") +
      "</worksheet>";
  }

  // Nombre de hoja válido para Excel: máximo 31 caracteres y sin : \ / ? * [ ]
  const nombreHoja = (n) => (String(n || "Hoja1").replace(/[:\\/?*[\]]/g, " ").trim().slice(0, 31) || "Hoja1");

  // filas: [[encabezado…], [valor…], …] → bytes del .xlsx (Uint8Array)
  function crearXlsx(filas, hoja) {
    const nombre = nombreHoja(hoja);
    return zip([
      { nombre: "[Content_Types].xml", contenido: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        "</Types>" },
      { nombre: "_rels/.rels", contenido: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        "</Relationships>" },
      { nombre: "xl/workbook.xml", contenido: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        '<sheets><sheet name="' + xml(nombre) + '" sheetId="1" r:id="rId1"/></sheets>' +
        (filas.length ? '<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">\'' +
          xml(nombre.replace(/'/g, "''")) + "'!$A$1:$" + columna(Math.max(0, filas[0].length - 1)) + "$" + filas.length + "</definedName></definedNames>" : "") +
        "</workbook>" },
      { nombre: "xl/_rels/workbook.xml.rels", contenido: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
        "</Relationships>" },
      { nombre: "xl/worksheets/sheet1.xml", contenido: hojaXml(filas) },
      { nombre: "xl/styles.xml", contenido: ESTILOS }
    ]);
  }

  return { crearXlsx, crc32, columna, serieFecha, nombreHoja, TIPO: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
});
