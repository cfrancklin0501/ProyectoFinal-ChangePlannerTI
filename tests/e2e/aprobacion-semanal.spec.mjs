// Prueba de extremo a extremo · Aprobación semanal en MCI (semana 10).
// El Aprobador ve las semanas con sus cambios sin ejecutar y decide; el Administrador solo las ve.
// Para no bloquear a las demás pruebas (que registran cambios en la semana actual) aquí no se aprueba
// ninguna semana: se rechaza la semana pasada de la semilla. La regla de aprobar la prueba pgTAP.
import { test, expect } from "@playwright/test";
import { CUENTAS, iniciarSesion } from "./cuentas.mjs";

test("el Administrador ve el estado de las semanas pero no puede decidir", async ({ page }) => {
  await iniciarSesion(page, CUENTAS.admin, "CambiosSemanal.html");
  const tarjeta = page.locator("#aprobacion-semanal");
  await expect(tarjeta).toBeVisible();
  await expect(page.locator("#aprobacion-ayuda")).toContainText("Solo un Aprobador");
  await expect(page.locator("#tabla-semanas tbody tr").first()).toContainText("W");
  await expect(tarjeta.getByRole("button", { name: /Aprobar la semana/ })).toHaveCount(0);
  await expect(tarjeta.getByRole("button", { name: /Rechazar la semana/ })).toHaveCount(0);
});

test("el Visualizador no ve la aprobación semanal", async ({ page }) => {
  await iniciarSesion(page, CUENTAS.visualizador, "CambiosSemanal.html");
  await expect(page.locator("#tabla-mci")).toBeVisible();
  await expect(page.locator("#aprobacion-semanal")).toBeHidden();
});

test("el Aprobador no aprueba con cambios sin ejecutar y rechaza una semana con comentario", async ({ page }) => {
  await iniciarSesion(page, CUENTAS.aprobador, "CambiosSemanal.html");
  const filas = page.locator("#tabla-semanas tbody tr");
  await expect(filas.nth(1)).toBeVisible();

  // Semana actual: tiene cambios sin ejecutar, así que «Aprobar» está deshabilitado y explica por qué
  const actual = filas.first();
  const aprobarActual = actual.getByRole("button", { name: /Aprobar la semana/ });
  await expect(aprobarActual).toBeDisabled();
  await expect(aprobarActual).toHaveAttribute("title", /aún no (está|están) ejecutad/);

  // Semana pasada: se rechaza; sin comentario no se envía
  const pasada = filas.nth(1);
  const etiqueta = (await pasada.locator("th").textContent()).trim();
  await pasada.getByRole("button", { name: "Rechazar la semana " + etiqueta }).click();
  const form = page.locator("#form-decision");
  await expect(form).toBeVisible();
  await expect(page.locator("#decision-titulo")).toContainText("Rechazar la semana " + etiqueta);
  await expect(page.locator("#decision-quien")).toHaveText(CUENTAS.aprobador.nombre);
  await page.locator("#decision-confirmar").click();
  await expect(page.locator("#msg-decision")).toContainText("escribe un comentario");

  await page.locator("#decision-comentarios").fill("Faltan las actas firmadas de dos cambios (prueba E2E).");
  await page.locator("#decision-confirmar").click();
  await expect(page.locator("#msg-aprobacion")).toContainText("Semana " + etiqueta + " rechazada.");
  await expect(form).toBeHidden();
  const fila = page.locator("#tabla-semanas tbody tr").filter({ hasText: etiqueta });
  await expect(fila.locator(".insignia")).toHaveText("Rechazada");
  await expect(fila).toContainText(CUENTAS.aprobador.nombre);
  // Rechazada se puede volver a decidir
  await expect(fila.getByRole("button", { name: "Rechazar la semana " + etiqueta })).toBeEnabled();
});
