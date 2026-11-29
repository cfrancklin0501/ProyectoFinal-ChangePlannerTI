// Cuentas de demostración de supabase/cuentas-demo.sql. Solo existen en el Supabase local de pruebas
// y en la base de demostración; no son cuentas reales.
export const CUENTAS = {
  visualizador: { correo: "visualizador.demo@changeplanner.test", contrasena: "Demo-Visual-2026", nombre: "Valeria Visualizadora (demo)", rol: "Visualizador" },
  aprobador:    { correo: "aprobador.demo@changeplanner.test",    contrasena: "Demo-Aprueba-2026", nombre: "Sofía Flores (demo)",          rol: "Aprobador" },
  admin:        { correo: "admin.demo@changeplanner.test",        contrasena: "Demo-Admin-2026",   nombre: "Andrés Admin (demo)",          rol: "Administrador" }
};

export async function iniciarSesion(page, cuenta, volver) {
  await page.goto("login.html" + (volver ? "?volver=" + encodeURIComponent(volver) : ""));
  await page.locator("#entrar-correo").fill(cuenta.correo);
  await page.locator("#entrar-contrasena").fill(cuenta.contrasena);
  await page.locator("#form-entrar").getByRole("button").first().click();
  await page.waitForURL((u) => !u.pathname.endsWith("/login.html"));
}
