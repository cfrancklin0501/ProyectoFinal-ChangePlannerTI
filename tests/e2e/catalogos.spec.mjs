// Prueba de extremo a extremo · Áreas y ejecutores (pedido del cliente):
// el Administrador agrega un área y un usuario que ejecuta cambios, y al registrar un cambio
// el área aparece para seleccionarla y el usuario de cambio completa nombre y área.
import { test, expect } from "@playwright/test";
import { CUENTAS, iniciarSesion } from "./cuentas.mjs";

test("agregar un área y un ejecutor, y usarlos al registrar un cambio", async ({ page }) => {
  const marca = Date.now().toString(36).toUpperCase().slice(-6);
  const nomenclatura = "QA" + marca;
  const area = "Área E2E " + marca;
  const codigo = "9" + Date.now().toString().slice(-6);
  const nombre = "Ejecutor E2E " + marca;

  await iniciarSesion(page, CUENTAS.admin, "Catalogos.html");
  await expect(page.getByRole("heading", { name: "Áreas que ejecutan cambios" })).toBeVisible();
  await expect(page.locator("header nav")).toContainText("Áreas y ejecutores");

  // Área nueva (ventana emergente desde la semana 9)
  await page.locator("#btn-nueva-area").click();
  await expect(page.locator("#dlg-area")).toBeVisible();
  await page.locator("#area-nomenclatura").fill(nomenclatura.toLowerCase());
  await page.locator("#area-nombre").fill(area);
  await page.locator("#btn-guardar-area").click();
  await expect(page.locator("#msg-areas")).toContainText("agregada");
  await expect(page.locator("#dlg-area")).toBeHidden();
  await expect(page.locator("#tabla-areas tbody tr").filter({ hasText: area })).toContainText(nomenclatura);

  // Ejecutor nuevo en esa área
  await page.locator("#btn-nuevo-ejecutor").click();
  await page.locator("#ej-codigo").fill(codigo);
  await page.locator("#ej-nombre").fill(nombre);
  await page.locator("#ej-area").selectOption({ label: area });
  await expect(page.locator("#ej-nomenclatura")).toHaveValue(nomenclatura);
  await page.locator("#ej-cargo").fill("Oficial de Seguridad TI");
  await page.locator("#ej-grupo").fill("chehn03");
  await page.locator("#btn-guardar-ejecutor").click();
  await expect(page.locator("#msg-ejecutores")).toContainText("agregado");
  const fila = page.locator("#tabla-ejecutores tbody tr").filter({ hasText: codigo });
  await expect(fila).toContainText(nombre);
  await expect(fila).toContainText("CHEHN03");
  await expect(fila).toContainText("Activo");

  // Buscar en la lista
  await page.locator("#f-ejecutor").fill(nomenclatura);
  await expect(page.locator("#tabla-ejecutores tbody tr")).toHaveCount(1);

  // Un código repetido se rechaza con un mensaje claro, dentro de la ventana
  await page.locator("#btn-nuevo-ejecutor").click();
  await page.locator("#ej-codigo").fill(codigo);
  await page.locator("#ej-nombre").fill("Otra Persona " + marca);
  await page.locator("#ej-area").selectOption({ label: area });
  await page.locator("#btn-guardar-ejecutor").click();
  await expect(page.locator("#msg-dlg-ejecutor")).toContainText("Ya existe un ejecutor con el usuario de cambio");
  await expect(page.locator("#dlg-ejecutor")).toBeVisible();
  await page.locator("#btn-cancelar-ejecutor").click();

  // Registrar cambio: el área aparece y el usuario de cambio autocompleta
  await page.goto("RegistrarCambio.html");
  await expect(page.locator("#area option", { hasText: area })).toHaveCount(1);
  await page.locator("#codigoEmpleado").fill(codigo);
  await page.locator("#codigoEmpleado").press("Tab");
  await expect(page.locator("#usuario")).toHaveValue(nombre);
  await expect(page.locator("#area option:checked")).toHaveText(area);
  await expect(page.locator("#idArea")).toHaveValue(nomenclatura);
});

test("al desactivar un área deja de aparecer para registrar", async ({ page }) => {
  const marca = Date.now().toString(36).toUpperCase().slice(-6);
  const area = "Área Inactiva " + marca;

  await iniciarSesion(page, CUENTAS.admin, "Catalogos.html");
  await page.locator("#btn-nueva-area").click();
  await page.locator("#area-nomenclatura").fill("IN" + marca);
  await page.locator("#area-nombre").fill(area);
  await page.locator("#btn-guardar-area").click();
  await expect(page.locator("#msg-areas")).toContainText("agregada");

  await page.locator("#tabla-areas tbody tr").filter({ hasText: area }).getByRole("button", { name: "Editar" }).click();
  await page.locator("#area-estado").selectOption("Inactivo");
  await page.locator("#btn-guardar-area").click();
  await expect(page.locator("#msg-areas")).toContainText("actualizada");
  await expect(page.locator("#tabla-areas tbody tr").filter({ hasText: area })).toContainText("Inactivo");

  await page.goto("RegistrarCambio.html");
  await expect(page.locator("#form-cambio").getByRole("button", { name: "Registrar cambio" })).toBeEnabled();
  await expect(page.locator("#area option", { hasText: area })).toHaveCount(0);
});

test("el Aprobador no puede entrar a Áreas y ejecutores", async ({ page }) => {
  await iniciarSesion(page, CUENTAS.aprobador, "Catalogos.html");
  await expect(page.getByRole("heading", { name: "Sin permiso" })).toBeVisible();
  await expect(page.locator("header nav")).not.toContainText("Áreas y ejecutores");
});
