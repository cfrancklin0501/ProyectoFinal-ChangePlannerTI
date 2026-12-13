// Prueba de extremo a extremo · menú de cuenta y confirmación de cierre (semana 9):
// el avatar abre el panel con nombre y rol; «Cerrar sesión» pide confirmar; «Seguir» se queda.
import { test, expect } from "@playwright/test";
import { CUENTAS, iniciarSesion } from "./cuentas.mjs";

test("el menú de cuenta muestra nombre y rol y pide confirmar el cierre de sesión", async ({ page }) => {
  await iniciarSesion(page, CUENTAS.aprobador);
  const avatar = page.locator("#btn-cuenta");
  await expect(avatar).toHaveText("SF");
  await avatar.click();

  const panel = page.locator("#panel-cuenta");
  await expect(panel).toBeVisible();
  await expect(panel).toContainText(CUENTAS.aprobador.nombre);
  await expect(panel).toContainText(CUENTAS.aprobador.correo);
  await expect(panel).toContainText("Aprobador");

  // Escape cierra el panel
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();

  // «Seguir en la sesión» no sale
  await avatar.click();
  await page.locator("#btn-cuenta-salir").click();
  const confirmar = page.locator("#confirmar-salir");
  await expect(confirmar).toBeVisible();
  await expect(confirmar).toContainText(CUENTAS.aprobador.nombre);
  await page.locator("#btn-cancelar-salir").click();
  await expect(confirmar).toBeHidden();
  await expect(page).not.toHaveURL(/login\.html/);

  // «Sí, cerrar sesión» vuelve al login
  await avatar.click();
  await page.locator("#btn-cuenta-salir").click();
  await page.locator("#btn-confirmar-salir").click();
  await page.waitForURL(/login\.html/);
});
