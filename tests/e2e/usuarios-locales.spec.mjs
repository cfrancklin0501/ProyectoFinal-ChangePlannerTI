// Prueba de extremo a extremo · Usuarios locales (pedido del cliente, semana 9):
// el Administrador crea una cuenta local con casillas de pantallas, y esa cuenta entra con su
// usuario (sin correo) y solo ve y abre las pantallas marcadas.
import { test, expect } from "@playwright/test";
import { CUENTAS, iniciarSesion } from "./cuentas.mjs";

test("crear un usuario local con pantallas y entrar con su usuario", async ({ page, browser }) => {
  const usuario = "e2e." + Date.now().toString(36).slice(-6);
  const contrasena = "Local-E2E-2026";

  await iniciarSesion(page, CUENTAS.admin, "Usuarios.html");
  await page.locator("#btn-crear-local").click();
  await expect(page.locator("#dlg-local")).toBeVisible();
  await page.locator("#local-usuario").fill(usuario.toUpperCase());
  await page.locator("#local-nombre").fill("Local E2E " + usuario);
  await page.locator("#local-contrasena").fill(contrasena);
  await page.getByRole("checkbox", { name: /Registrar cambio/ }).check();
  await page.getByRole("checkbox", { name: /Resumen semanal/ }).check();
  await page.locator("#btn-guardar-local").click();
  await expect(page.locator("#mensaje")).toContainText("Usuario local " + usuario + " creado");
  const fila = page.locator("#tabla-usuarios tbody tr").filter({ hasText: "Usuario: " + usuario });
  await expect(fila).toContainText("Local");
  await expect(fila).toContainText("2 pantallas: Registrar cambio, Resumen semanal");

  // La cuenta local entra con su usuario, en otra sesión del navegador
  const contexto = await browser.newContext();
  const otra = await contexto.newPage();
  await iniciarSesion(otra, { correo: usuario, contrasena });
  // Sin «Inicio» la lleva a su primera pantalla
  await expect(otra).toHaveURL(/RegistrarCambio\.html/);
  const menu = otra.locator("header nav");
  await expect(menu).toContainText("Registrar cambio");
  await expect(menu).toContainText("Resumen semanal");
  await expect(menu).not.toContainText("Usuarios");
  await expect(menu).not.toContainText("Cambios registrados");

  // Una pantalla no marcada no se abre, aunque escriba la dirección
  await otra.goto("Usuarios.html");
  await expect(otra.getByText("No tienes acceso a esta pantalla")).toBeVisible();
  await contexto.close();
});
