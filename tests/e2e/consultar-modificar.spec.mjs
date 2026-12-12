// Prueba de extremo a extremo · Semana 9: desde Registrar cambio el Administrador consulta un cambio
// ya ingresado, lo carga en el formulario y corrige sus datos (función modificar_registro_cambio).
import { test, expect } from "@playwright/test";
import { CUENTAS, iniciarSesion } from "./cuentas.mjs";

test("consultar un cambio desde Registrar cambio y modificar sus datos", async ({ page }) => {
  const marca = Date.now().toString(36).toUpperCase();
  const rfc = "RFC-MOD-" + marca;

  await iniciarSesion(page, CUENTAS.admin, "RegistrarCambio.html");
  const form = page.locator("#form-cambio");
  await expect(form.getByRole("button", { name: "Registrar cambio" })).toBeEnabled();

  // Registrar uno nuevo para tener qué consultar
  await page.locator("#usuario").fill("e2e_mod_" + marca.toLowerCase());
  await page.locator("#area").selectOption({ label: "Telecomunicaciones" });
  await page.locator("#rfc").fill(rfc);
  await page.locator("#rfcTipo").selectOption({ label: "Local" });
  await page.locator("#actividad").fill("Prueba automatizada: cambio que luego se corrige");
  await page.locator("#clasificacion").selectOption({ label: "Normal" });
  await form.getByRole("button", { name: "Registrar cambio" }).click();
  await expect(page.locator("#mensaje")).toContainText("registrado en la etapa 1");

  // Consultarlo por su RFC y abrirlo en el formulario
  await page.locator("#consulta-texto").fill(rfc);
  await page.locator("#btn-consultar").click();
  const resultado = page.locator(".consulta-resultado").filter({ hasText: rfc });
  await expect(resultado).toHaveCount(1);
  await resultado.getByRole("button", { name: /Modificar el cambio/ }).click();

  await expect(page.locator("#modo-edicion")).toBeVisible();
  await expect(page.locator("#rfc")).toHaveValue(rfc);
  await expect(page.locator("#idArea")).toHaveValue("A01");

  // Corregir área, solicitud, ámbito y actividad
  await page.locator("#area").selectOption({ label: "Infraestructura" });
  await page.locator("#idSolicitud").fill("SOL-MOD-" + marca);
  await page.locator("#rfcTipo").selectOption({ label: "Regional" });
  await page.locator("#actividad").fill("Prueba automatizada: actividad corregida desde Registrar cambio");
  await form.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.locator("#mensaje")).toContainText("modificado");
  await expect(page.locator("#modo-edicion")).toBeHidden();
  await expect(form.getByRole("button", { name: "Registrar cambio" })).toBeVisible();

  // La consulta muestra los datos corregidos
  await page.locator("#consulta-texto").fill("SOL-MOD-" + marca);
  await page.locator("#btn-consultar").click();
  const corregido = page.locator(".consulta-resultado").filter({ hasText: rfc });
  await expect(corregido).toContainText("actividad corregida");
  await expect(corregido).toContainText("Infraestructura");
});
