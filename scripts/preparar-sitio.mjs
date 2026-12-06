// Copia a sitio/ solo lo que se publica: páginas, estilos, scripts del navegador, el token de
// verificación y las cabeceras. Así docs/, supabase/, tests/ y node_modules no quedan servidos.
import { cpSync, mkdirSync, readdirSync, rmSync } from "node:fs";

const DESTINO = "sitio";
rmSync(DESTINO, { recursive: true, force: true });
mkdirSync(DESTINO);

const archivos = readdirSync(".").filter((f) => f.endsWith(".html"))
  .concat(["Estilos.css", "verificacion.txt", "_headers"]);
for (const f of archivos) cpSync(f, DESTINO + "/" + f);
cpSync("js", DESTINO + "/js", { recursive: true });

console.log("Sitio listo en " + DESTINO + "/: " + archivos.length + " archivos y la carpeta js/");
