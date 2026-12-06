# Bitácora · Semana 8 · App protegida

**Fecha de cierre:** `[COMPLETAR: fecha]`

## Objetivo de la semana
Proteger la app: revisar las 5 amenazas que más le importan y corregir lo encontrado, validar todas las entradas en el servidor, agregar una carga de archivos segura, sacar los secretos del repo, publicar con cabeceras de seguridad, tener una bitácora de auditoría y una política de privacidad, y dejar el producto auditado hasta hoy (21 tablas, 3 roles, flujos completos con sus pruebas).

## Qué hice
- **Revisión de seguridad** en [docs/seguridad.md](../seguridad.md): control de acceso, inyección, XSS y clickjacking, carga de archivos maliciosos, y secretos y trazabilidad. Para cada una: qué podría pasar, qué encontré y qué corregí, con el archivo y la prueba que lo demuestran.
- **Migración 11** ([20261205000011_auditoria_adjuntos.sql](../../supabase/migrations/20261205000011_auditoria_adjuntos.sql)), 7 tablas nuevas → **21 tablas**, todas con RLS:
  - `auditoria`: bitácora de solo agregar con triggers en cambios, roles, aprobaciones, catálogos, adjuntos, comentarios y etiquetas; guarda usuario, rol, IP y datos antes/después. Un trigger impide editarla o borrarla.
  - `tipos_adjunto` y `adjuntos`: evidencias de un cambio validadas en el servidor (lista blanca, firma del contenido, 2 MB, PDF sin JavaScript, Office sin macros, nombre limpio, SHA-256, máximo 5).
  - `comentarios`, `etiquetas`, `cambio_etiquetas` y `consentimientos_privacidad`.
- **Pantallas nuevas:**
  - *Detalle del cambio* en [CambiosRegistrados.html](../../CambiosRegistrados.html) ([js/registrados.js](../../js/registrados.js)): evidencias, etiquetas y comentarios.
  - [Auditoria.html](../../Auditoria.html) ([js/auditoria.js](../../js/auditoria.js)): bitácora con filtros, solo Administrador.
  - [privacidad.html](../../privacidad.html): política pública; aceptación al crear cuenta y aviso al iniciar sesión ([js/auth.js](../../js/auth.js)).
- **Seguridad del navegador en GitHub Pages:** Pages envía `Strict-Transport-Security`; agregué la CSP y la `Referrer-Policy` en un `<meta>` de cada página y una protección contra iframes en [js/auth.js](../../js/auth.js). Quité los `style="..."` en línea del tablero para que la CSP no los bloquee.
- **Token de propiedad en la app:** `<meta name="ownership-token" content="LEARN-CAP-9CCE709E">` en todas las páginas y [/verificacion.txt](../../verificacion.txt).
- **Esquema exportado:** [docs/db-export.json](../db-export.json) generado desde las migraciones con `npm run db:export`; el pipeline falla si queda desactualizado.
- **Pipeline:** además de las tres capas de pruebas, revisa que no haya secretos y que `npm audit` no tenga vulnerabilidades críticas. Dependabot semanal.
- **Pruebas nuevas:** 33 pgTAP ([06_seguridad.sql](../../supabase/tests/06_seguridad.sql)), 11 unitarias (63 en total, en verde) y 5 E2E ([seguridad.spec.mjs](../../tests/e2e/seguridad.spec.mjs)).

## Producto hasta hoy
| Parte | Pantalla | Archivo de código | Pruebas |
|---|---|---|---|
| Registrar cambio y avanzar etapas | RegistrarCambio.html · CambiosRegistrados.html | [js/registro.js](../../js/registro.js) · [js/registrados.js](../../js/registrados.js) | 01_reglas_negocio.sql · flujo-central.spec.mjs |
| Búsqueda y filtros | CambiosRegistrados.html | [js/registrados.js](../../js/registrados.js) · `rutaConsulta` en [js/logica.js](../../js/logica.js) | logica.test.js · flujo-central.spec.mjs |
| Resumen semanal y aprobación | CambiosSemanal.html | [js/semanal.js](../../js/semanal.js) | 01_reglas_negocio.sql · 02_permisos.sql |
| Cuentas (login real con contraseña, registro, recuperación) | login.html · restablecer.html | [js/login.js](../../js/login.js) · [js/auth.js](../../js/auth.js) | todas las E2E inician sesión |
| Usuarios y roles | Usuarios.html | [js/usuarios.js](../../js/usuarios.js) | 02_permisos.sql |
| Autocompletar empleado | RegistrarCambio.html | [js/registro.js](../../js/registro.js) | 03_buscar_empleado.sql · autocompletar-empleado.spec.mjs |
| Áreas y ejecutores | Catalogos.html | [js/catalogos.js](../../js/catalogos.js) | 05_catalogos.sql · catalogos.spec.mjs |
| Tablero | index.html | [js/tablero.js](../../js/tablero.js) | tablero.spec.mjs |
| **Carga de archivos con validación** | Detalle en CambiosRegistrados.html | [js/registrados.js](../../js/registrados.js) · `subir_adjunto` (migración 11) | 06_seguridad.sql · seguridad.spec.mjs |
| **Bitácora de auditoría** | Auditoria.html | [js/auditoria.js](../../js/auditoria.js) · `trg_auditoria` (migración 11) | 06_seguridad.sql · seguridad.spec.mjs |
| **Política de privacidad** | privacidad.html | [js/auth.js](../../js/auth.js) · `aceptar_privacidad` | 06_seguridad.sql · seguridad.spec.mjs |

3 roles (Visualizador, Aprobador, Administrador) con su matriz en [permisos.md](../permisos.md); el servidor verifica el permiso en `exigir_rol` y `mi_rol` ([migración 6](../../supabase/migrations/20261121000006_autenticacion_roles.sql)).

## Uso de IA
| Para qué | Herramienta | Qué hizo la IA | Qué hice yo / cómo lo verifiqué |
|---|---|---|---|
| Revisión de amenazas | Claude | Revisó migraciones, scripts y configuración y propuso las 5 amenazas con lo encontrado | `[COMPLETAR: revisé cada hallazgo y confirmé que aplica a mi app]` |
| Migración 11 y pruebas pgTAP | Claude | Escribió la bitácora, la validación de archivos y 33 pruebas | `[COMPLETAR: corrida en verde del pipeline]` · `[COMPLETAR: ejecuté la migración 11 en Supabase]` |
| Pantallas y E2E | Claude | Escribió el detalle del cambio, la página de auditoría, la política y las pruebas de Playwright | `[COMPLETAR: probé subir, descargar y ver la bitácora en producción]` |
| Cabeceras de seguridad | Claude | Revisó con `curl -I` qué cabeceras envía GitHub Pages (solo HSTS), puso la CSP en `<meta>` y la protección contra iframes | `[COMPLETAR: revisé en producción que la consola no muestre bloqueos de la CSP]` |
| Exportación del esquema | Claude | Escribió `scripts/exportar-db.mjs` | Revisé que `docs/db-export.json` tenga las 21 tablas con sus columnas y relaciones |

**Lo que aprendí usando IA:** `[COMPLETAR]`

## Decisiones y por qué
- **Seguir en GitHub Pages:** se evaluó Netlify para tener todas las cabeceras HTTP, pero se descartó en esta entrega. Pages ya da HTTPS con HSTS; la CSP en `<meta>` la aplica el navegador igual, y el clickjacking se cubre desde `js/auth.js`. Queda como limitación que `nosniff` y `X-Frame-Options` no se pueden enviar.
- **Archivos en PostgreSQL (`bytea`) y no en Supabase Storage:** con 2 MB por archivo y 5 por cambio el volumen es pequeño, toda la validación (firma, macros, tamaño, rol) queda en una sola función probada con pgTAP, y la bitácora registra la subida en la misma transacción. Si el volumen crece, se pasa a Storage.
- **El tipo lo decide el servidor:** se ignora el MIME que manda el navegador; se usan la extensión y los primeros bytes.
- **Bitácora con triggers y no desde cada función:** así se registra por cualquier camino (funciones, SQL Editor, triggers), y un trigger la hace inmutable.
- **Exportar el esquema desde las migraciones:** las migraciones son la fuente de verdad; el JSON se regenera y el pipeline comprueba que coincidan.

## Problemas y aprendizajes
- Al activar la CSP, los atributos `style="--i:N"` del tablero se iban a bloquear; se cambiaron por `data-orden` y reglas en el CSS. La prueba E2E de CSP recorre todas las páginas para detectar algo así.
- `historial_cambios` se borraba en cascada con el cambio y no cubría roles ni aprobaciones: por eso la bitácora nueva no tiene llave foránea hacia lo que audita.
- `[COMPLETAR: lo que pase al correr el pipeline]`

## Evidencias (completar)
- `docs/seguridad.md` y `docs/db-export.json` (21 tablas) en el repositorio.
- Pipeline en verde con las pruebas de seguridad: `[COMPLETAR: enlace a la corrida]`
- Seguridad en producción: `[COMPLETAR: captura de curl -I con Strict-Transport-Security y de la CSP en el código fuente de la página]`
- Token en la app: `[COMPLETAR: URL]/verificacion.txt`
- Pull request mezclado: `[COMPLETAR]`
- Etiqueta y release: `semana-8`

## Próximos pasos
- Segunda ronda de pruebas con un Aprobador, midiendo el tiempo de revisar y aprobar la semana.
- Revisión automática de accesibilidad en el pipeline.
