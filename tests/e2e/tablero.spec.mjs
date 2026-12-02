// Prueba de extremo a extremo · Tablero animado de inicio (pedido del cliente):
// al entrar se ve el cargador, luego aparecen las tarjetas con indicadores, calendario,
// tendencia semanal, barras por área, clasificación, anillo de aprobación y tabla dinámica.
// Las cifras deben cuadrar entre los indicadores y la fila "Total" de la tabla dinámica.
import { test, expect } from "@playwright/test";
import { CUENTAS, iniciarSesion } from "./cuentas.mjs";

const numero = (texto) => Number(texto.replace(/\D/g, "")) || 0;

test("el tablero carga con animación y sus cifras cuadran con la tabla dinámica", async ({ page }) => {
  await iniciarSesion(page, CUENTAS.visualizador, "index.html");
  await expect(page.locator("body")).toHaveClass(/pagina-tablero/);
  await expect(page.locator("#saludo")).toContainText(CUENTAS.visualizador.nombre);

  // Al terminar de cargar: sin cargador y con las tarjetas visibles
  await page.locator("[data-periodo=todo]").click();
  await expect(page.locator("#tablero")).toHaveClass(/listo/);
  await expect(page.locator("#cargador")).toBeHidden();
  await expect(page.locator(".tarjeta").last()).toHaveCSS("opacity", "1");

  // Calendario: encabezado de días y el mes elegido
  await expect(page.locator("#calendario .cal-dia-semana")).toHaveCount(7);
  await expect(page.locator("#cal-mes")).not.toBeEmpty();
  const mes = await page.locator("#cal-mes").textContent();
  await page.locator("#cal-anterior").click();
  await expect(page.locator("#cal-mes")).not.toHaveText(mes);

  // Las cifras dejan de contar y coinciden con la fila Total de la tabla dinámica
  if (await page.locator("#pivote tr.fila-total").count()) {
    // Con columnas = Resultado, la fila Total termina en "Total" y "Tasa de éxito"
    const celdas = await page.locator("#pivote tr.fila-total td").allTextContents();
    const esperado = numero(celdas.at(-2));
    await expect.poll(async () => numero(await page.locator("#kpi-total").textContent())).toBe(esperado);
    await expect(page.locator("#tendencia svg")).toBeVisible();
    await expect(page.locator("#grafico .barra-fila").first()).toBeVisible();
    await expect(page.locator("#clasificacion li").first()).toBeVisible();
    await expect(page.locator("#anillo-texto")).toHaveText(/%|–/);
  } else {
    await expect(page.locator("#mensaje")).toContainText("No hay cambios registrados");
  }
});

test.describe("con «reducir movimiento» activado en el sistema", () => {
  test.use({ reducedMotion: "reduce" });

  test("el tablero aparece de inmediato, sin animar", async ({ page }) => {
    await iniciarSesion(page, CUENTAS.visualizador, "index.html");
    await expect(page.locator("#tablero")).toHaveClass(/listo/);
    await expect(page.locator(".tarjeta").first()).toHaveCSS("opacity", "1");
    await expect(page.locator(".tarjeta").first()).toHaveCSS("animation-name", "none");
  });
});
