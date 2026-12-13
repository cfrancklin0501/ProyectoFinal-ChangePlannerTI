// Pruebas de extremo a extremo · Semana 8 (app protegida):
// cabeceras de seguridad y token, carga de archivos con validación, bitácora de auditoría,
// aviso de política de privacidad y que la CSP no rompe ninguna página.
import { test, expect } from "@playwright/test";
import { CUENTAS, iniciarSesion } from "./cuentas.mjs";

// PNG mínimo: firma real + bytes distintos en cada corrida (el servidor rechaza duplicados por SHA-256)
const pngUnico = () => Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from("evidencia-" + Date.now())
]);

const PAGINAS = ["index.html", "login.html", "restablecer.html", "RegistrarCambio.html", "CambiosRegistrados.html",
  "CambiosSemanal.html", "Catalogos.html", "Usuarios.html", "Auditoria.html", "privacidad.html", "Panel.html", "404.html", "sin-conexion.html"];

test("cada página trae su CSP y el token de propiedad", async ({ request }) => {
  for (const p of PAGINAS) {
    const html = await (await request.get(p)).text();
    expect(html, p).toMatch(/<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self';[^"]*object-src 'none'/);
    expect(html, p).toContain('<meta name="ownership-token" content="LEARN-CAP-9CCE709E">');
  }
  const v = await request.get("verificacion.txt");
  expect((await v.text()).trim()).toBe("LEARN-CAP-9CCE709E");
});

test("la app no se deja usar dentro de un iframe de otro sitio (clickjacking)", async ({ page, baseURL }) => {
  await page.setContent('<iframe src="' + baseURL + '/login.html" width="800" height="600"></iframe>');
  // O la app saca al sitio atacante (navega la ventana principal) o, si el navegador lo impide, queda oculta
  await expect.poll(async () => {
    if (page.url().endsWith("/login.html")) return "fuera del iframe";
    const marco = page.frames().find((f) => f.url().endsWith("/login.html"));
    if (!marco) return "cargando";
    return (await marco.evaluate(() => document.documentElement.hidden)) ? "oculta" : "visible";
  }).toMatch(/fuera del iframe|oculta/);
});

test("la política de privacidad es pública y se acepta una sola vez", async ({ page }) => {
  await page.goto("privacidad.html");
  await expect(page.getByRole("heading", { name: "Política de privacidad" })).toBeVisible();

  const consulta = page.waitForResponse((r) => r.url().includes("/rpc/privacidad_pendiente"));
  await iniciarSesion(page, CUENTAS.visualizador, null, { aceptarPrivacidad: false });
  const pendiente = await (await consulta).json();
  const aviso = page.locator("#aviso-privacidad");
  if (pendiente) {                          // en un reintento ya puede estar aceptada
    // Ventana modal con el detalle (semana 9)
    await expect(aviso).toBeVisible();
    await expect(aviso).toContainText("política de privacidad");
    await expect(aviso).toContainText("Bitácora");
    await page.locator("#btn-aceptar-privacidad").click();
    await expect(aviso).toHaveCount(0);
  }
  await page.reload();
  await expect(page.locator("header nav")).toContainText("Inicio");
  await expect(page.locator("#aviso-privacidad")).toHaveCount(0);
  await expect(page.locator("footer.pie")).toContainText("Política de privacidad");
});

test("el Administrador adjunta una evidencia, comenta y lo ve en la auditoría", async ({ page }) => {
  const nombre = "evidencia-e2e-" + Date.now() + ".png";
  await iniciarSesion(page, CUENTAS.admin, "CambiosRegistrados.html");
  await page.locator("#btn-todas").click();
  await page.locator("#cambios tbody tr").first().getByRole("button", { name: "Detalle" }).click();
  const dialogo = page.locator("#dlg-detalle");
  await expect(dialogo).toBeVisible();

  // Un HTML disfrazado de PNG se rechaza antes de enviarlo (y el servidor también lo rechazaría)
  await page.locator("#archivo").setInputFiles({ name: "disfrazado.png", mimeType: "image/png", buffer: Buffer.from("<script>alert(1)</script>") });
  await page.locator("#btn-subir").click();
  await expect(page.locator("#adjuntos-mensaje")).toContainText("la extensión no coincide");

  // Un tipo fuera de la lista
  await page.locator("#archivo").setInputFiles({ name: "pagina.html", mimeType: "text/html", buffer: Buffer.from("<h1>x</h1>") });
  await page.locator("#btn-subir").click();
  await expect(page.locator("#adjuntos-mensaje")).toContainText("Tipo de archivo no permitido");

  // Un PNG real
  await page.locator("#archivo").setInputFiles({ name: nombre, mimeType: "image/png", buffer: pngUnico() });
  await page.locator("#btn-subir").click();
  await expect(page.locator("#adjuntos-mensaje")).toContainText("Archivo adjuntado");
  await expect(page.locator("#lista-adjuntos")).toContainText(nombre);

  // Descarga: el navegador recibe el archivo con su nombre
  const [descarga] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#lista-adjuntos li").filter({ hasText: nombre }).getByRole("button", { name: "Descargar" }).click()
  ]);
  expect(descarga.suggestedFilename()).toBe(nombre);

  // Comentario
  await page.locator("#comentario").fill("Evidencia revisada en la prueba E2E");
  await page.locator("#form-comentario").getByRole("button", { name: "Comentar" }).click();
  await expect(page.locator("#lista-comentarios")).toContainText("Evidencia revisada en la prueba E2E");
  await dialogo.getByRole("button", { name: "Cerrar" }).click();

  // Bitácora de auditoría
  await page.goto("Auditoria.html");
  await expect(page.getByRole("heading", { name: "Bitácora de auditoría" })).toBeVisible();
  await page.locator("#f-tabla").selectOption("adjuntos");
  const filas = page.locator("#tabla-auditoria tbody tr");
  await expect(filas.filter({ hasText: "Alta" }).first()).toContainText(CUENTAS.admin.correo);
  await expect(filas.filter({ hasText: "Descarga" }).first()).toBeVisible();
});

test("el Aprobador descarga pero no sube archivos ni entra a la auditoría", async ({ page }) => {
  await iniciarSesion(page, CUENTAS.aprobador, "CambiosRegistrados.html");
  await page.locator("#btn-todas").click();
  await page.locator("#cambios tbody tr").first().getByRole("button", { name: "Detalle" }).click();
  await expect(page.locator("#dlg-detalle")).toBeVisible();
  await expect(page.locator("#form-adjunto")).toBeHidden();
  await expect(page.locator("#form-comentario")).toBeVisible();
  await expect(page.locator("header nav")).not.toContainText("Auditoría");

  await page.goto("Auditoria.html");
  await expect(page.getByRole("heading", { name: "Sin permiso" })).toBeVisible();
});

test("la política de seguridad de contenido (CSP) no bloquea nada de la app", async ({ page }) => {
  const bloqueos = [];
  page.on("console", (m) => { if (/Content Security Policy/i.test(m.text())) bloqueos.push(m.text()); });
  await iniciarSesion(page, CUENTAS.admin);
  for (const pagina of ["index.html", "RegistrarCambio.html", "CambiosRegistrados.html", "CambiosSemanal.html",
                        "Catalogos.html", "Usuarios.html", "Auditoria.html", "privacidad.html"]) {
    await page.goto(pagina);
    await page.waitForLoadState("networkidle");
  }
  expect(bloqueos).toEqual([]);
});
