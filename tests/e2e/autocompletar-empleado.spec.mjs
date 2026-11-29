// Prueba de extremo a extremo del TERCER FLUJO (semana 7, hallazgo H3):
// el código de empleado completa usuario y área, se pueden corregir, y el cambio se registra.
import { test, expect } from "@playwright/test";
import { CUENTAS, iniciarSesion } from "./cuentas.mjs";

test.beforeEach(async ({ page }) => {
  await iniciarSesion(page, CUENTAS.admin, "RegistrarCambio.html");
  await expect(page.locator("#form-cambio").getByRole("button", { name: "Registrar cambio" })).toBeEnabled();
});

test("un código existente completa usuario y área, y el cambio se registra con ellos", async ({ page }) => {
  await page.locator("#codigoEmpleado").fill(" e1001 "); // en minúsculas y con espacios
  await page.locator("#codigoEmpleado").press("Tab");

  await expect(page.locator("#ayuda-empleado")).toContainText("Datos de mrivera");
  await expect(page.locator("#codigoEmpleado")).toHaveValue("E1001"); // queda como está guardado
  await expect(page.locator("#usuario")).toHaveValue("mrivera");
  await expect(page.locator("#area option:checked")).toHaveText("Redes y Comunicaciones");
  await expect(page.locator("#idArea")).toHaveValue("A01");

  // Los campos siguen editables
  await page.locator("#area").selectOption({ label: "Seguridad Informática" });
  await expect(page.locator("#idArea")).toHaveValue("A02");
  await page.locator("#area").selectOption({ label: "Redes y Comunicaciones" });

  const rfc = "RFC-H3-" + Date.now().toString(36).toUpperCase();
  await page.locator("#rfc").fill(rfc);
  await page.locator("#actividad").fill("Prueba H3: cambio registrado con datos autocompletados");
  await page.locator("#clasificacion").selectOption({ label: "Estándar" });
  await page.locator("#form-cambio").getByRole("button", { name: "Registrar cambio" }).click();
  await expect(page.locator("#mensaje")).toContainText("registrado en la etapa 1");
  await expect(page.locator("#ayuda-empleado")).toContainText("Escribe el código");

  // Quedó a nombre del empleado correcto
  await page.goto("CambiosRegistrados.html");
  await page.locator("#f-codigo").fill(rfc);
  await page.locator("#btn-buscar").click();
  const fila = page.locator("#cambios tbody tr").filter({ hasText: rfc });
  await expect(fila).toContainText("E1001");
  await expect(fila).toContainText("mrivera");
  await expect(fila).toContainText("Redes y Comunicaciones");
});

test("un código que no existe avisa que es un empleado nuevo y deja llenar a mano", async ({ page }) => {
  await page.locator("#codigoEmpleado").fill("NUEVO-" + Date.now());
  await page.locator("#codigoEmpleado").press("Tab");
  await expect(page.locator("#ayuda-empleado")).toHaveText("Empleado nuevo: completa usuario y área.");
  await expect(page.locator("#usuario")).toHaveValue("");
  await expect(page.locator("#usuario")).toBeEditable();
  await expect(page.locator("#area")).toBeEnabled();
});
