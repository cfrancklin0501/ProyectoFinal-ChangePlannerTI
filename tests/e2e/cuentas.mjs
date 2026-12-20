// Cuentas de las pruebas de extremo a extremo. Solo existen en el Supabase local de pruebas (las crea
// preparar.mjs); no son las cuentas de demostración de producción (supabase/cuentas-demo.sql).
export const CUENTAS = {
  visualizador: { correo: "visualizador.demo@changeplanner.test", contrasena: "Demo-Visual-2026", nombre: "Valeria Visualizadora (demo)", rol: "Visualizador" },
  aprobador:    { correo: "aprobador.demo@changeplanner.test",    contrasena: "Demo-Aprueba-2026", nombre: "Sofía Flores (demo)",          rol: "Aprobador" },
  admin:        { correo: "admin.demo@changeplanner.test",        contrasena: "Demo-Admin-2026",   nombre: "Andrés Admin (demo)",          rol: "Administrador" }
};

// La política de privacidad sale en una ventana modal que bloquea la página hasta aceptarla (semana 9).
// Por defecto se acepta al entrar; la prueba de privacidad pasa { aceptarPrivacidad: false } para revisarla.
export async function iniciarSesion(page, cuenta, volver, opciones) {
  const aceptar = !opciones || opciones.aceptarPrivacidad !== false;
  await page.goto("login.html" + (volver ? "?volver=" + encodeURIComponent(volver) : ""));
  await page.locator("#entrar-correo").fill(cuenta.correo);
  await page.locator("#entrar-contrasena").fill(cuenta.contrasena);
  const consulta = aceptar
    ? page.waitForResponse((r) => r.url().includes("/rpc/privacidad_pendiente"), { timeout: 15000 }).catch(() => null)
    : null;
  await page.locator('#form-entrar button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.endsWith("/login.html"));
  const r = consulta && await consulta;
  if (!r) return;
  let pendiente;
  try {
    pendiente = r.ok() && (await r.json()) === true;
  } catch (e) {
    pendiente = true; // la página redirigió (cuenta local sin Inicio): se revisa si la ventana aparece en la nueva
  }
  if (!pendiente) return;
  const aviso = page.locator("#aviso-privacidad");
  try {
    await aviso.waitFor({ state: "visible", timeout: 8000 });
  } catch (e) {
    return; // ya estaba aceptada
  }
  await page.locator("#btn-aceptar-privacidad").click();
  await aviso.waitFor({ state: "detached" });
}
