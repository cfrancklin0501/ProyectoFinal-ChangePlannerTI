// Pruebas de extremo a extremo · Aviso sin conexión con efecto hielo (js/auth.js, semana 9)
// B · si la página no puede hablar con el servidor, explica qué pasó y qué revisar (nunca «Sin permiso»).
// A · si la conexión se cae mientras se usa la app, baja un banner y se va solo al volver internet.
import { test, expect } from "@playwright/test";
import { CUENTAS, iniciarSesion } from "./cuentas.mjs";

async function esperarServiceWorker(page) {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
}

test("sin internet, una página privada explica qué pasó y se recupera sola al volver la conexión", async ({ page, context }) => {
  await iniciarSesion(page, CUENTAS.admin, "Panel.html");
  await expect(page.locator("#embudo")).toBeVisible();
  await esperarServiceWorker(page);

  await context.setOffline(true);
  await page.reload(); // la página sale de la caché del service worker, pero el servidor no responde
  const tarjeta = page.locator("#sin-conexion");
  await expect(tarjeta).toBeVisible();
  await expect(tarjeta.getByRole("heading", { name: "No hay conexión" })).toBeVisible();
  await expect(tarjeta).toContainText("Lo que ya guardaste no se pierde");
  await expect(tarjeta.locator("li")).toHaveCount(4);
  await expect(page.getByText("Sin permiso")).toHaveCount(0);
  await expect(page.getByText("Failed to fetch")).toHaveCount(0);
  await expect(page.locator("#banner-conexion")).toBeHidden(); // con la tarjeta no se repite el banner

  await tarjeta.getByRole("button", { name: "Reintentar ahora" }).click();
  await expect(tarjeta.locator(".sin-conexion-estado")).toContainText("Todavía sin conexión");

  // Vuelve internet: se reconecta sola y la sesión sigue abierta
  await context.setOffline(false);
  await expect(page.locator("#embudo")).toBeVisible({ timeout: 15000 });
  await expect(page).toHaveURL(/Panel\.html/);
});

test("si la conexión se cae mientras se usa la app, baja un banner y se va solo al volver", async ({ page, context }) => {
  await iniciarSesion(page, CUENTAS.admin, "index.html");
  await expect(page.locator("#tablero")).toHaveClass(/listo/);

  await context.setOffline(true);
  const banner = page.locator("#banner-conexion");
  await expect(banner).toBeVisible();
  await expect(banner).toContainText("Sin conexión a internet");
  await expect(banner).toContainText("Tus datos están seguros");
  await expect(banner.locator(".banner-conexion-cuenta")).toContainText(/Reintento automático en \d+ s|Reintentando/);

  await context.setOffline(false);
  await expect(banner).toContainText("Conexión restablecida");
  await expect(banner).toBeHidden({ timeout: 8000 });
  await expect(page).toHaveURL(/index\.html/); // no se cerró la sesión
});
