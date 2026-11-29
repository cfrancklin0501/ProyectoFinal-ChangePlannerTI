// Prueba de extremo a extremo del FLUJO CENTRAL: el Administrador registra un cambio,
// lo encuentra con la búsqueda y lo lleva por sus tres etapas hasta Ejecutado.
// Corre en un navegador real contra el sitio estático y el Supabase local (docs/pruebas.md).
import { test, expect } from "@playwright/test";
import { CUENTAS, iniciarSesion } from "./cuentas.mjs";

test("registrar un cambio, buscarlo y llevarlo de Registrado a Ejecutado", async ({ page }) => {
  const marca = Date.now().toString(36).toUpperCase();
  const rfc = "RFC-E2E-" + marca;

  await iniciarSesion(page, CUENTAS.admin, "RegistrarCambio.html");
  await expect(page).toHaveURL(/RegistrarCambio\.html/);

  // Etapa 1 · Registro
  const form = page.locator("#form-cambio");
  await expect(form.getByRole("button", { name: "Registrar cambio" })).toBeEnabled();
  await page.locator("#usuario").fill("e2e_" + marca.toLowerCase());
  await page.locator("#area").selectOption({ label: "Redes y Comunicaciones" });
  await expect(page.locator("#idArea")).toHaveValue("A01");
  await page.locator("#idSolicitud").fill("SOL-E2E-" + marca);
  await page.locator("#rfc").fill(rfc);
  await page.locator("#rfcTipo").selectOption({ label: "Local" });
  await page.locator("#actividad").fill("Prueba automatizada: reinicio programado del switch del piso 2");
  await page.locator("#clasificacion").selectOption({ label: "Normal" });
  await form.getByRole("button", { name: "Registrar cambio" }).click();
  await expect(page.locator("#mensaje")).toContainText("registrado en la etapa 1");

  // Búsqueda por código (flujo 2)
  await page.goto("CambiosRegistrados.html");
  await page.locator("#f-codigo").fill(rfc);
  await page.locator("#btn-buscar").click();
  await expect(page.locator("#conteo")).toHaveText("1 cambio encontrado con los filtros aplicados.");
  const fila = page.locator("#cambios tbody tr").filter({ hasText: rfc });
  await expect(fila).toContainText("Registrado");
  await expect(fila).toContainText("Pendiente");

  // Etapa 2 · Aprobado en sesión
  await fila.getByRole("button", { name: "Actualizar etapa" }).click();
  const dialogo = page.locator("#dlg-etapa");
  await expect(dialogo).toBeVisible();
  await expect(page.locator("#dlg-etapa-titulo")).toContainText("2 · Aprobado en sesión");
  await page.locator("#et-firmadas").check();
  await page.locator("#et-guardar").click();
  await expect(page.locator("#mensaje")).toContainText("«Aprobado en sesión»");
  await expect(fila).toContainText("Aprobado en sesión");

  // Etapa 3 · Ejecutado: Fallido sin explicación se rechaza, Exitoso se acepta
  await fila.getByRole("button", { name: "Actualizar etapa" }).click();
  await expect(page.locator("#dlg-etapa-titulo")).toContainText("3 · Ejecutado");
  await page.locator("#et-resultado").selectOption({ label: "Fallido" });
  await expect(page.locator("#et-ayuda-obs")).toBeVisible();
  await page.locator("#et-guardar").click();
  await expect(page.locator("#etapa-mensaje")).toContainText("explica qué pasó");

  await page.locator("#et-resultado").selectOption({ label: "Exitoso" });
  await page.locator("#et-confirmacion").check();
  await page.locator("#et-guardar").click();
  await expect(page.locator("#mensaje")).toContainText("«Ejecutado»");
  await expect(fila).toContainText("Ejecutado");
  await expect(fila).toContainText("Exitoso");
  await expect(fila.getByRole("button", { name: "Actualizar etapa" })).toHaveCount(0);
});

test("un Visualizador no puede entrar a Registrar cambio", async ({ page }) => {
  await iniciarSesion(page, CUENTAS.visualizador, "RegistrarCambio.html");
  await expect(page.getByRole("heading", { name: "Sin permiso" })).toBeVisible();
  await expect(page.locator("#form-cambio")).toHaveCount(0);
  await expect(page.locator("header nav")).not.toContainText("Registrar cambio");
});

test("el Aprobador ve los cambios pero no puede editarlos", async ({ page }) => {
  await iniciarSesion(page, CUENTAS.aprobador, "CambiosRegistrados.html");
  await page.locator("#btn-todas").click();
  await expect(page.locator("#conteo")).toContainText("encontrado");
  await expect(page.getByRole("button", { name: "Actualizar etapa" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Eliminar" })).toHaveCount(0);
});
