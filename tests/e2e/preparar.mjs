// Preparación global de las pruebas E2E: crea en el Supabase LOCAL las cuentas de demostración
// de supabase/cuentas-demo.sql (una por rol). Usa la clave service_role local, que solo existe
// en la máquina de pruebas / CI y nunca se usa contra producción.
import { CUENTAS } from "./cuentas.mjs";

export default async function preparar() {
  const url = process.env.SUPABASE_URL;
  const servicio = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !servicio || !process.env.SUPABASE_ANON_KEY) {
    throw new Error("Faltan SUPABASE_URL, SUPABASE_ANON_KEY y SUPABASE_SERVICE_ROLE_KEY del Supabase local (ver docs/pruebas.md).");
  }
  if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url)) {
    throw new Error("Las pruebas E2E solo corren contra un Supabase local, no contra " + url);
  }
  const cabeceras = { apikey: servicio, Authorization: "Bearer " + servicio, "Content-Type": "application/json" };

  for (const c of Object.values(CUENTAS)) {
    const r = await fetch(url + "/auth/v1/admin/users", {
      method: "POST",
      headers: cabeceras,
      body: JSON.stringify({ email: c.correo, password: c.contrasena, email_confirm: true,
                             user_metadata: { nombre_completo: c.nombre } })
    });
    if (!r.ok && r.status !== 422) throw new Error("No se pudo crear " + c.correo + ": " + (await r.text()));

    // El trigger al_crear_usuario lo deja como Visualizador; aquí se le da su rol (como cuentas-demo.sql)
    const p = await fetch(url + "/rest/v1/perfiles?correo=eq." + encodeURIComponent(c.correo), {
      method: "PATCH",
      headers: { ...cabeceras, Prefer: "return=representation" },
      body: JSON.stringify({ rol: c.rol, nombre_completo: c.nombre, activo: true })
    });
    const filas = p.ok ? await p.json() : [];
    if (filas.length !== 1) throw new Error("No se pudo asignar el rol a " + c.correo + ": " + p.status);
  }
}
