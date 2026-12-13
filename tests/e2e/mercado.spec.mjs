// Pruebas de extremo a extremo · Semana 9: app lista para el mercado.
// PWA (manifiesto, íconos, service worker y modo sin conexión), SEO (descripción, Open Graph, favicon,
// robots.txt, sitemap y 404 propia), endpoint de salud, panel de administración con exportación
// y notificaciones.
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { CUENTAS, iniciarSesion } from "./cuentas.mjs";

const PAGINAS = ["index.html", "login.html", "privacidad.html", "restablecer.html", "RegistrarCambio.html",
  "CambiosRegistrados.html", "CambiosSemanal.html", "Catalogos.html", "Usuarios.html", "Auditoria.html", "Panel.html"];

test("cada página trae descripción, Open Graph, favicon, manifiesto y enlace para saltar al contenido", async ({ request }) => {
  for (const p of PAGINAS) {
    const html = await (await request.get(p)).text();
    expect(html, p).toMatch(/<meta name="description" content="[^"]{40,}">/);
    expect(html, p).toMatch(/<meta property="og:title" content="[^"]+">/);
    expect(html, p).toMatch(/<meta property="og:description" content="[^"]+">/);
    expect(html, p).toContain('<meta property="og:image" content="https://cfrancklin0501.github.io/ProyectoFinal-ChangePlannerTI/img/og-imagen.png">');
    expect(html, p).toContain('<link rel="icon" href="img/logo-chip.svg" type="image/svg+xml">');
    expect(html, p).toContain('<link rel="apple-touch-icon" href="img/apple-touch-icon.png">');
    expect(html, p).toContain('<link rel="manifest" href="manifest.webmanifest">');
    expect(html, p).toContain('<meta name="viewport" content="width=device-width, initial-scale=1">');
    expect(html, p).toContain('href="#contenido">Saltar al contenido</a>');
    expect(html, p).toMatch(/<main id="contenido"/);
  }
});

test("el manifiesto cumple lo que pide la instalación y sus íconos existen", async ({ request }) => {
  const resp = await request.get("manifest.webmanifest");
  expect(resp.ok()).toBe(true);
  const m = await resp.json();
  expect(m.name).toBe("ChangePlanner TI");
  expect(m.short_name).toBeTruthy();
  expect(m.display).toBe("standalone");
  expect(m.start_url).toContain("index.html");
  const tamanos = m.icons.map((i) => i.sizes);
  expect(tamanos).toEqual(expect.arrayContaining(["192x192", "512x512"]));
  expect(m.icons.some((i) => i.purpose === "maskable")).toBe(true);
  for (const i of m.icons) {
    const img = await request.get(i.src);
    expect(img.ok(), i.src).toBe(true);
    expect(img.headers()["content-type"]).toContain("image/png");
  }
  expect((await request.get("img/apple-touch-icon.png")).ok()).toBe(true);
  expect((await request.get("sw.js")).ok()).toBe(true);
});

test("robots.txt, sitemap.xml y una página 404 propia", async ({ request, page }) => {
  const robots = await (await request.get("robots.txt")).text();
  expect(robots).toContain("User-agent: *");
  expect(robots).toContain("Sitemap: https://cfrancklin0501.github.io/ProyectoFinal-ChangePlannerTI/sitemap.xml");
  const sitemap = await (await request.get("sitemap.xml")).text();
  expect(sitemap).toContain("<loc>https://cfrancklin0501.github.io/ProyectoFinal-ChangePlannerTI/login.html</loc>");

  const resp = await page.goto("no-existe-esta-pagina.html");
  expect(resp.status()).toBe(404);
  await expect(page.locator("h1")).toHaveText("Esta página no existe");
  await expect(page.getByRole("link", { name: "Ir al inicio" })).toBeVisible();
});

test("el service worker se instala y la app abre sin conexión", async ({ page, context }) => {
  await page.goto("login.html");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload(); // la página queda controlada por el service worker
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("#entrar-correo")).toBeVisible(); // la página sale de la caché
  await page.goto("Panel.html").catch(() => null);
  await expect(page.locator("body")).toBeVisible();
  await context.setOffline(false);
});

test("el endpoint de salud responde JSON sin sesión y sin datos del negocio", async ({ request }) => {
  const url = process.env.SUPABASE_URL;
  const clave = process.env.SUPABASE_ANON_KEY;
  test.skip(!url || !clave, "solo con Supabase local");
  // En producción la clave va en la URL (?apikey=); el gateway del Supabase local solo la lee de la cabecera
  const resp = await request.get(url + "/rest/v1/rpc/salud", { headers: { apikey: clave } });
  expect(resp.status(), await resp.text()).toBe(200);
  expect(resp.headers()["content-type"]).toContain("application/json");
  const salud = await resp.json();
  expect(salud.estado).toBe("ok");
  expect(salud.base_de_datos).toBe("ok");
  expect(Object.keys(salud).sort()).toEqual(["base_de_datos", "consulta_ms", "estado", "hora_servidor", "migracion", "servicio", "version"]);
});

test("el Administrador ve la métrica clave, el embudo y exporta el reporte", async ({ page }) => {
  await iniciarSesion(page, CUENTAS.admin, "Panel.html");
  await expect(page.locator("header nav a", { hasText: "Panel" })).toHaveAttribute("aria-current", "page");
  await page.locator("[data-periodo=anio]").click();
  await expect(page.locator("#panel")).not.toHaveClass(/cargando/);
  await expect(page.locator("#m-tasa")).toHaveText(/%|–/);
  await expect(page.locator("#embudo li")).toHaveCount(4);
  await expect(page.locator("#embudo li").first()).toContainText("Registrado");
  await expect(page.locator("#embudo li").last()).toContainText("Exitoso");

  const descarga = page.waitForEvent("download");
  await page.locator("#btn-csv").click();
  const archivo = await descarga;
  expect(archivo.suggestedFilename()).toMatch(/^reporte-panel_\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.csv$/);
  const contenido = readFileSync(await archivo.path(), "utf8");
  expect(contenido).toContain("Tasa de éxito (%)");
  expect(contenido).toContain("Embudo");
  await expect(page.locator("#reporte-estado")).toContainText("Reporte descargado");
});

test("el Visualizador no ve el panel ni en el menú ni por la dirección", async ({ page }) => {
  await iniciarSesion(page, CUENTAS.visualizador, "index.html");
  await expect(page.locator("header nav a", { hasText: "Panel" })).toHaveCount(0);
  await page.goto("Panel.html");
  await expect(page.getByRole("heading", { name: "Sin permiso" })).toBeVisible();
  await expect(page.locator("#embudo")).toHaveCount(0);
  await expect(page.locator("#btn-csv")).toHaveCount(0);
});

test("la campana de notificaciones muestra los avisos del rol", async ({ page }) => {
  await iniciarSesion(page, CUENTAS.admin, "index.html");
  const campana = page.locator("#btn-notificaciones");
  await expect(campana).toBeVisible();
  await expect(campana).toHaveAttribute("aria-label", /Notificaciones: /);
  await campana.click();
  await expect(page.locator("#panel-notificaciones")).toBeVisible();
  await expect(page.locator("#panel-notificaciones li").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#panel-notificaciones")).toBeHidden();
});
