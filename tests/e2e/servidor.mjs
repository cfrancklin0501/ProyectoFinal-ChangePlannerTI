// Servidor estático mínimo para las pruebas de extremo a extremo (sin dependencias).
// Sirve la raíz del repo en http://127.0.0.1:4173, igual que GitHub Pages sirve el sitio.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const PUERTO = Number(process.env.PUERTO || 4173);
const TIPOS = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon"
};

// Para las pruebas, js/config.js se reemplaza AL SERVIRLO por uno que apunta al Supabase local.
// El archivo del repo (producción) no se toca.
const CONFIG_PRUEBAS = process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY
  ? "window.CONFIG = " + JSON.stringify({
      SUPABASE_URL: process.env.SUPABASE_URL,
      SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY
    }) + ";\n"
  : null;

createServer(async (req, res) => {
  const ruta = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (CONFIG_PRUEBAS && ruta === "/js/config.js") {
    res.writeHead(200, { "Content-Type": TIPOS[".js"] });
    res.end(CONFIG_PRUEBAS);
    return;
  }
  const archivo = normalize(join(RAIZ, ruta === "/" ? "index.html" : ruta));
  if (!archivo.startsWith(RAIZ)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const cuerpo = await readFile(archivo);
    res.writeHead(200, { "Content-Type": TIPOS[extname(archivo)] || "application/octet-stream" });
    res.end(cuerpo);
  } catch {
    res.writeHead(404).end("No encontrado");
  }
}).listen(PUERTO, "127.0.0.1", () => console.log("Sirviendo " + RAIZ + " en http://127.0.0.1:" + PUERTO));
