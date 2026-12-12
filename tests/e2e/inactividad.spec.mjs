// Prueba de extremo a extremo · cierre de sesión por inactividad (semana 9):
// a los 50 minutos sin uso aparece el aviso de hielo; «Seguir» mantiene la sesión;
// a la hora sin uso la sesión se cierra y el login explica por qué.
// El reloj del navegador se adelanta con page.clock (no se espera una hora de verdad).
import { test, expect } from "@playwright/test";
import { CUENTAS, iniciarSesion } from "./cuentas.mjs";

test("aviso a los 50 minutos sin uso y cierre de sesión a la hora", async ({ page }) => {
  await page.clock.install();
  await iniciarSesion(page, CUENTAS.visualizador, "CambiosSemanal.html");
  await expect(page.locator("header nav")).toContainText("MCI");
  const aviso = page.locator("#aviso-inactividad");

  // 49 minutos: todavía nada
  await page.clock.fastForward("49:00");
  await expect(aviso).toHaveCount(0);

  // 50 minutos: el aviso con la cuenta regresiva
  await page.clock.fastForward("01:30");
  await expect(aviso).toBeVisible();
  await expect(aviso).toContainText("¿Sigues ahí?");
  await expect(aviso.locator(".inactividad-cuenta")).toHaveText(/^[89]:\d\d$/);

  // «Seguir en la sesión» reinicia la hora
  await page.locator("#btn-inactividad-seguir").click();
  await expect(aviso).toBeHidden();
  await page.clock.fastForward("45:00");
  await expect(aviso).toBeHidden();
  await expect(page).toHaveURL(/CambiosSemanal\.html/);

  // Sin tocar nada otra hora: se cierra la sesión y el login lo explica
  await page.clock.fastForward("16:00");
  await page.waitForURL(/login\.html\?motivo=inactividad/);
  await expect(page.locator("#mensaje")).toContainText("1 hora sin actividad");
});
