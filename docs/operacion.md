# Operación · ChangePlanner TI

Cómo se mantiene la app funcionando en producción: cuánto tarda, cómo sabemos si está viva, dónde quedan los registros, cómo se respalda y restaura, y cómo se publica (y se deshace) una versión.

**Producción:** sitio estático en GitHub Pages (`https://cfrancklin0501.github.io/ProyectoFinal-ChangePlannerTI/`) + Supabase (PostgreSQL, Auth y API REST) en el proyecto `xjyjouqvdwrzwsgtevkk`.

---

## 1. Rendimiento: antes y después

Medido en la página de **login** de producción con la API de rendimiento del navegador (`performance.getEntriesByType("navigation" | "resource" | "paint")`), en Chromium de escritorio, conexión de oficina. «Antes» = versión `semana-8` + rediseño (13/12/2026, antes de este PR). «Después» = versión con la PWA (`sw.js`).

| Métrica | Antes | Después | Cambio |
|---|---|---|---|
| Primera visita · tiempo hasta el primer byte (TTFB) | 398 ms | DESPUES_TTFB | |
| Primera visita · DOM listo (DOMContentLoaded) | 1 509 ms | DESPUES_DCL | |
| Primera visita · primer contenido pintado (FCP) | 2 304 ms | DESPUES_FCP | |
| Primera visita · peticiones / transferido | 10 / 72 KB | DESPUES_PET | |
| Segunda visita · FCP | 352 ms (caché HTTP de 10 min de Pages) | DESPUES_FCP2 | |
| Segunda visita · bytes por la red | 0 KB mientras dura la caché HTTP; vuelve a bajar todo cuando vence | DESPUES_RED2 | |
| Sin conexión | No abre (error del navegador) | Abre la app desde la caché; si la página no está guardada, `sin-conexion.html` | ✅ |
| Endpoint de salud | No existía | SALUD_MS | ✅ |

**Qué cambió para mejorar:**
- `sw.js` guarda CSS, JS e imágenes del sitio y los sirve al instante desde la caché (se actualizan en segundo plano). GitHub Pages solo da 10 minutos de caché HTTP (`Cache-Control: max-age=600`) y no permite cambiarlo; el service worker sí.
- Las páginas siguen pidiéndose primero a la red (siempre la última versión) y solo se usan las guardadas si no hay conexión.
- Los datos (Supabase) **nunca** se guardan en la caché: siempre vienen del servidor con el permiso del usuario.

**Cómo repetir la medición:** abrir la página, consola del navegador (F12) y ejecutar:
```js
const n = performance.getEntriesByType("navigation")[0], r = performance.getEntriesByType("resource");
({ ttfb: n.responseStart, dcl: n.domContentLoadedEventEnd, fcp: performance.getEntriesByName("first-contentful-paint")[0]?.startTime,
   peticiones: r.length + 1, kb: (n.transferSize + r.reduce((a, x) => a + x.transferSize, 0)) / 1024 })
```

---

## 2. Los 4 pilares de la operación

### Pilar 1 · Monitoreo (¿está viva la app?)
| Qué | Dónde | Configurado |
|---|---|---|
| **Endpoint de salud** (JSON) | `GET https://xjyjouqvdwrzwsgtevkk.supabase.co/rest/v1/rpc/salud?apikey=<publishable>` · función `public.salud()` ([migración 15](../supabase/migrations/20261215000015_salud.sql)) | Responde `{"estado":"ok","base_de_datos":"ok","version":"semana-9","migracion":15,"hora_servidor":…,"consulta_ms":…}`. Hace una consulta real a la base; si falla devuelve `"degradado"`. No expone datos del negocio. Probado con pgTAP ([10_salud.sql](../supabase/tests/10_salud.sql)) y E2E ([mercado.spec.mjs](../tests/e2e/mercado.spec.mjs)) |
| Estado del sitio estático | [`/salud.json`](../salud.json) en GitHub Pages | Confirma que Pages sirve el sitio y apunta a la salud completa |
| Revisión externa | Cualquier monitor de disponibilidad (p. ej. UptimeRobot, gratuito) contra la URL de salud cada 5 min, con alerta por correo si no responde `"estado":"ok"` | La URL está lista; el monitor se da de alta con la cuenta del responsable |
| Panel de Supabase | *Reports* (API, base, Auth) | Viene activado en el proyecto |

### Pilar 2 · Registros y alertas (¿qué pasó y quién lo hizo?)
| Qué | Dónde |
|---|---|
| Bitácora de auditoría del negocio | Tabla `auditoria` (solo agregar, inmutable) y pantalla [Auditoria.html](../Auditoria.html): quién, rol, IP, datos antes/después |
| Registros técnicos | Supabase → *Logs* (API/PostgREST, Postgres, Auth): errores 4xx/5xx, consultas lentas, inicios de sesión fallidos |
| Errores del navegador | `console.error("Error de la API:", …)` en [js/api.js](../js/api.js); la persona ve un mensaje claro y traducido |
| Alertas del pipeline | GitHub Actions avisa por correo al dueño del repo cuando falla *Pruebas* o *Respaldo y restauración* |
| Avisos de negocio | Campana de notificaciones ([js/notificaciones.js](../js/notificaciones.js)): cambios aprobados sin ejecutar, semanas por aprobar, próximo feriado |

### Pilar 3 · Respaldos y restauración
| Qué | Cómo |
|---|---|
| Respaldo de producción | Antes de cada migración y cada viernes: `npx supabase db dump --db-url "$SUPABASE_DB_URL" -f respaldo-AAAA-MM-DD.sql` y otro con `--data-only` (la cadena de conexión se escribe en la terminal, nunca en el repo; el archivo se guarda fuera de Git, en la unidad compartida del área). En planes de pago, Supabase además guarda respaldos diarios en *Database → Backups*. El esquema se exporta con [supabase/exportar-db.sql](../supabase/exportar-db.sql) → [docs/db-export.json](db-export.json) |
| Datos del negocio en Excel | Exportación CSV desde *Cambios registrados* y el reporte del [panel](../Panel.html) |
| Código y esquema | Todo en Git: migraciones versionadas (1 a 15) + semilla; una base nueva se reconstruye ejecutándolas en orden |
| **Prueba de restauración** | Flujo [.github/workflows/respaldo.yml](../.github/workflows/respaldo.yml): levanta la base con las 15 migraciones y la semilla, la respalda con `pg_dump` (formato personalizado, toda la base), la **restaura en una base nueva y vacía**, compara las filas tabla por tabla y comprueba que la copia funciona (endpoint de salud y bitácora inmutable). Corre en cada PR que toca migraciones y cada lunes |

**Restauración de prueba realizada**
| Fecha | Dónde | Resultado |
|---|---|---|
| RESTAURACION_FECHA | RESTAURACION_DONDE | RESTAURACION_RESULTADO |

**Procedimiento si hay que restaurar producción:**
1. Restaurar el último respaldo: `psql "$SUPABASE_DB_URL" -f respaldo-AAAA-MM-DD.sql` (o, en plan de pago, *Database → Backups → Restore*). Es el mismo procedimiento que ensaya cada semana el flujo `respaldo.yml`.
2. Consultar el endpoint de salud: debe responder `"estado":"ok"`.
3. Revisar en *Auditoría* los últimos registros para saber qué cambios se perdieron después del respaldo y volver a cargarlos (o importarlos desde Excel).

### Pilar 4 · Despliegue y reversión
| Qué | Cómo |
|---|---|
| Integración continua | [.github/workflows/pruebas.yml](../.github/workflows/pruebas.yml): unitarias, pgTAP, Playwright, búsqueda de secretos y `npm audit` en cada push y PR |
| Rama protegida | `main` exige los tres trabajos en verde para mezclar |
| Publicación | GitHub Pages publica `main` automáticamente (1–2 min); HTTPS obligatorio con HSTS |
| Versiones | Una etiqueta y un release por semana (`semana-1` … `semana-9`) |
| Caché de la PWA | Al publicar se sube `VERSION` en [sw.js](../sw.js): el service worker nuevo borra las cachés viejas |
| **Reversión** | `git revert` del PR problemático → PR → pipeline → Pages vuelve a la versión anterior en minutos. Las migraciones solo agregan (nunca se edita una ya ejecutada); si una falla se corrige con una migración nueva |
| Dependencias | Dependabot semanal ([.github/dependabot.yml](../.github/dependabot.yml)) |

---

## 3. Limitaciones conocidas
- **robots.txt:** GitHub Pages publica el proyecto en una subcarpeta (`/ProyectoFinal-ChangePlannerTI/`) y los buscadores leen `robots.txt` solo en la raíz del dominio. El archivo existe en la app y declara el `sitemap.xml`; las páginas privadas llevan además `<meta name="robots" content="noindex">`, que sí funciona en cualquier carpeta.
- **Cabeceras:** Pages no permite cabeceras propias (ni `Cache-Control` ni `X-Frame-Options`); se compensa con el service worker (caché) y con la CSP en `<meta>` y la protección contra iframes de [js/auth.js](../js/auth.js) ([seguridad.md](seguridad.md)).
- **Notificaciones del sistema:** se calculan al abrir la app (no hay servidor de *push*); avisan una vez por día por aviso.
