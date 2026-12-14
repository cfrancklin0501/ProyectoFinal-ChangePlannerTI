# Bitácora · Semana 9 · App lista para el mercado

**Fecha de cierre:** 13 de diciembre de 2026

## Objetivo de la semana
Dejar el producto listo para usarse fuera del aula: pantallas corregidas con los 5 principios y accesibilidad básica, instalable como PWA, con métricas de rendimiento y los 4 pilares de operación (incluida una restauración de prueba), un panel de administración con su métrica clave, embudo y reportes, el endpoint de salud, lo básico para que los buscadores la encuentren y la muestren bien, y el producto auditado hasta hoy.

## Qué hice

### 1. Pantallas con los 5 principios y accesibilidad básica (11–13 dic)
Rediseño con la línea visual de Seguridad TI ([PR #25](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/pull/25) a [#37](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/pull/37)), revisado con estos principios:
| Principio | Qué cambió |
|---|---|
| **Jerarquía visual** | Un solo título por pantalla con su «ceja» de contexto; los indicadores del tablero y la métrica clave del panel van arriba y grandes |
| **Consistencia** | Misma cabecera (logo, menú en isla, campana, avatar) en todas las páginas privadas; formularios en ventanas emergentes con el mismo diseño; mismos colores para Exitoso/Fallido/Revertido |
| **Retroalimentación** | Mensajes en `role="status"`/`role="alert"`, cargadores mientras llegan los datos, confirmación al cerrar sesión, aviso de inactividad 10 min antes, aviso de feriado al elegir una fecha |
| **Prevención de errores** | Validación en el servidor y en el formulario, fechas máximas (hoy), confirmación antes de eliminar, ayudas flotantes en los campos difíciles |
| **Simplicidad** | Menú según el rol (solo lo que cada quien puede usar), filtros en una fila, acciones secundarias en el menú de cuenta |

Accesibilidad básica: `lang="es"`, etiquetas `<label>` en todos los campos, enlace **«Saltar al contenido»** y `<main id="contenido">` en todas las páginas (nuevo esta semana), foco visible en enlaces y campos, `aria-current` en el menú, `aria-live` en conteos y mensajes, tablas con `<th scope>`, gráficos con texto alternativo y su tabla equivalente, respeto a «reducir movimiento», modo noche y diseño adaptable con `@media` (36 reglas) para teléfono.

### 2. PWA instalable (13 dic)
Los 5 requisitos:
1. **HTTPS:** GitHub Pages con *Enforce HTTPS* (HSTS).
2. **Manifiesto:** [manifest.webmanifest](../../manifest.webmanifest) con `name`, `short_name`, `start_url`, `scope`, `display: standalone`, colores y accesos directos.
3. **Íconos:** 192 y 512 px, uno *maskable* para Android ([img/](../../img/)), y `apple-touch-icon` de 180 px + metas `apple-mobile-web-app-*` para iOS.
4. **Service worker:** [sw.js](../../sw.js), registrado desde [js/tema.js](../../js/tema.js): páginas primero de la red, recursos desde la caché, nunca guarda datos de Supabase.
5. **Funciona sin conexión:** abre desde la caché y, si la página no está guardada, muestra [sin-conexion.html](../../sin-conexion.html).

**Prueba en teléfono real — 13/12/2026, iPhone (iOS) con Safari:**

| Hora | Qué probé | Resultado | Evidencia |
|---|---|---|---|
| 16:58 | Safari → *Compartir* → *Agregar a pantalla de inicio* | ✅ Queda el ícono del chip con el nombre «ChangePlanner» en la pantalla de inicio | [01](../evidencias/semana-9/01-iphone-icono-en-inicio.jpg) |
| 17:57 | Abrirla desde el ícono e iniciar sesión | ✅ Abre a pantalla completa, sin la barra de Safari; tablero con datos reales (19 cambios registrados, 17 ejecutados), modo noche y diseño adaptado al teléfono | [02](../evidencias/semana-9/02-iphone-tablero-instalado.jpg) |
| 17:57 | Campana de notificaciones | ✅ 3 avisos: 2 cambios esperan aprobación en sesión, 2 semanas por aprobar y el próximo feriado (Navidad, 25/12, desde la API externa); botón *Activar avisos del sistema* | [03](../evidencias/semana-9/03-iphone-notificaciones.jpg) |
| 17:59 | Modo avión con la app abierta | ❌ La página mostraba «Sin permiso · Load failed»: el error de red de Safari se trataba como falta de permiso | [04](../evidencias/semana-9/04-iphone-modo-avion-antes-sin-permiso.jpg) |
| 18:17 | Modo avión otra vez, ya con la corrección ([PR #40](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/pull/40)) | ✅ La app abre desde la caché y muestra la tarjeta de hielo «No hay conexión» con 4 pasos; al tocar *Reintentar ahora* dice «Todavía sin conexión. Se reconecta sola al volver internet» | [05](../evidencias/semana-9/05-iphone-modo-avion-despues-aviso-hielo.jpg) |

### 3. Operación — [docs/operacion.md](../operacion.md)
- Rendimiento antes y después (login en producción): primer contenido pintado igual en la primera visita (520 ms), y con la caché HTTP vencida el DOM queda listo en 149 ms en lugar de 777 ms con 10 KB por la red en lugar de 77 KB; además abre sin conexión.
- 4 pilares configurados: **monitoreo** (endpoint de salud), **registros y alertas** (auditoría, logs de Supabase, avisos del pipeline), **respaldos y restauración** y **despliegue y reversión**.
- **Restauración de prueba:** 13/12/2026 en GitHub Actions: respaldo con `pg_dump` de toda la base y restauración en una base nueva; 22 tablas y 156 filas idénticas, y la copia responde el endpoint de salud y mantiene la bitácora inmutable ([corrida](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/actions/runs/49173525846)).

### 4. Panel de administración — [Panel.html](../../Panel.html) · [js/panel.js](../../js/panel.js)
- **Métrica clave: tasa de éxito** = cambios con resultado *Exitoso* / cambios ejecutados con resultado final. Es la que dice si el control de cambios cumple su objetivo (que los cambios en la infraestructura salgan bien).
- **Embudo principal:** Registrado → Aprobado en sesión → Ejecutado → Exitoso, con % del total y % del paso anterior.
- Resultados por área, días promedio de registro a ejecución y cambios en proceso.
- **Exportación de reportes:** CSV para Excel (métrica, embudo, áreas y detalle; las celdas que empiezan con `=`, `+`, `-`, `@` se neutralizan) e impresión / PDF con estilos de impresión.
- Solo Administrador: menú por rol en [js/auth.js](../../js/auth.js) y la vista `v_cambios_detalle` filtra en el servidor.

### 5. Flujos completos (6+)
Ver la tabla «Producto hasta hoy»: 13 flujos en producción, cada uno con pruebas. Los nuevos de esta semana son el **panel con reportes y exportación** (sexto flujo del piso), las **notificaciones** y la **integración externa** de feriados.

### 6. Endpoint de salud y lo básico para compartir y encontrar la app
- **Salud:** función `public.salud()` ([migración 15](../../supabase/migrations/20261215000015_salud.sql)) en `GET https://xjyjouqvdwrzwsgtevkk.supabase.co/rest/v1/rpc/salud?apikey=<publishable>` → JSON con estado, base de datos, versión, hora y tiempo de consulta, sin datos del negocio. Además [/salud.json](../../salud.json) en Pages.
- **Título** único por página, **favicon** (SVG + PNG 32 px), **descripción** (`<meta name="description">`) propia en cada página, **Open Graph** (`og:title`, `og:description`, `og:image` 1200×630, `og:url`, `og:locale`) y `twitter:card`, `link rel="canonical"`.
- [robots.txt](../../robots.txt) + [sitemap.xml](../../sitemap.xml) con las páginas públicas; las privadas llevan `noindex`.
- **Página 404 propia:** [404.html](../../404.html) (GitHub Pages la sirve con estado 404 en cualquier ruta que no existe).

### 7. Notificaciones e integración externa
- **Notificaciones** ([js/notificaciones.js](../../js/notificaciones.js)): campana en la cabecera con avisos según el rol (cambios aprobados que siguen sin ejecutarse, cambios que esperan sesión, semanas por aprobar, próximo feriado). Con permiso, salen también como **notificación del sistema** a través del service worker (una vez por día por aviso; al tocarla abre la página del aviso).
- **Integración externa** ([js/feriados.js](../../js/feriados.js)): API pública **Nager.Date** de feriados oficiales de Honduras (`CONFIG.PAIS_FERIADOS`). Avisa al elegir un feriado como fecha de ingreso, de sesión o de ejecución, y el panel lista los próximos 90 días. Se valida la respuesta, se guarda 7 días, espera 5 s como máximo y, si falla, la app sigue sin el aviso. La CSP solo permite `https://date.nager.at` además de Supabase.

### 8. Ajustes después de probar en el teléfono (13 dic)
- **Aviso sin conexión con efecto hielo** ([PR #40](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/pull/40), [js/auth.js](../../js/auth.js), [js/api.js](../../js/api.js)): una tarjeta con pasos para resolverlo por cuenta propia cuando la página no puede cargar, y un banner estilo notificación de iOS cuando la conexión se cae mientras se usa la app; los dos se reconectan solos. La falta de red ya no se muestra como «Sin permiso», y sin internet ya no se cierra la sesión al renovar el token. Pruebas: [conexion.test.js](../../tests/unit/conexion.test.js) y [sin-conexion.spec.mjs](../../tests/e2e/sin-conexion.spec.mjs).
- **Cabecera** ([PR #41](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/pull/41)): sin el interruptor de modo noche en las páginas privadas (queda en el menú de cuenta), campana y botón de cuenta separados y con efecto hielo; en *Registrar cambio* se quitó la nota de etapas.

## Producto hasta hoy
| Parte | Pantalla | Archivo de código | Pruebas |
|---|---|---|---|
| Registrar cambio y avanzar etapas | RegistrarCambio.html · CambiosRegistrados.html | [js/registro.js](../../js/registro.js) · [js/registrados.js](../../js/registrados.js) | 01_reglas_negocio.sql · flujo-central.spec.mjs |
| Búsqueda, consultar y modificar | CambiosRegistrados.html · RegistrarCambio.html | [js/registrados.js](../../js/registrados.js) · `rutaConsulta` en [js/logica.js](../../js/logica.js) | 07_modificar_registro.sql · consultar.test.js · consultar-modificar.spec.mjs |
| Importar cambios desde Excel | CambiosRegistrados.html | [js/importar.js](../../js/importar.js) · [js/lector-excel.js](../../js/lector-excel.js) | importar.test.js |
| MCI: Estatus RFC por área y aprobación semanal | CambiosSemanal.html | [js/mci.js](../../js/mci.js) | 09_estatus_rfc_mci.sql · mci.test.js |
| Cuentas: login real, registro, recuperación, cierre por inactividad | login.html · restablecer.html | [js/login.js](../../js/login.js) · [js/auth.js](../../js/auth.js) | inactividad.test.js · cuenta.spec.mjs · inactividad.spec.mjs |
| Usuarios, roles y usuarios locales por pantalla | Usuarios.html | [js/usuarios.js](../../js/usuarios.js) | 02_permisos.sql · 08_usuarios_locales.sql · usuarios-locales.spec.mjs |
| Áreas y ejecutores | Catalogos.html | [js/catalogos.js](../../js/catalogos.js) | 04_areas.sql · 05_catalogos.sql · catalogos.spec.mjs |
| Tablero gerencial | index.html | [js/tablero.js](../../js/tablero.js) | logica.test.js · tablero.spec.mjs |
| Carga de archivos con validación | Detalle en CambiosRegistrados.html | `subir_adjunto` (migración 11) | 06_seguridad.sql · seguridad.spec.mjs |
| Bitácora de auditoría | Auditoria.html | [js/auditoria.js](../../js/auditoria.js) · `trg_auditoria` | 06_seguridad.sql · seguridad.spec.mjs |
| **Panel con reportes y exportación** | Panel.html | [js/panel.js](../../js/panel.js) · `metricasPanel`, `embudoCambios`, `reportePanelCsv` en [js/logica.js](../../js/logica.js) | panel.test.js · mercado.spec.mjs |
| **Notificaciones** | Campana en todas las páginas privadas | [js/notificaciones.js](../../js/notificaciones.js) · [sw.js](../../sw.js) | panel.test.js · mercado.spec.mjs |
| **Integración externa (feriados)** | Fechas de registro y etapas · Panel | [js/feriados.js](../../js/feriados.js) | panel.test.js |
| **PWA** | Todas | [manifest.webmanifest](../../manifest.webmanifest) · [sw.js](../../sw.js) · [js/tema.js](../../js/tema.js) | mercado.spec.mjs |
| **Operación (salud y restauración)** | — | [migración 15](../../supabase/migrations/20261215000015_salud.sql) · [respaldo.yml](../../.github/workflows/respaldo.yml) | 10_salud.sql · mercado.spec.mjs · flujo *Respaldo y restauración* |
| Seguridad (CSP, token, privacidad) | Todas | `<meta>` en cada página · [js/auth.js](../../js/auth.js) | seguridad.spec.mjs |

**21 tablas** con RLS, **3 roles** (Visualizador, Aprobador, Administrador) + usuarios locales por pantalla, **15 migraciones**. Pruebas: **151 unitarias**, **176 pgTAP** en 10 archivos y **31 E2E** en 11 archivos, todas en el pipeline.

## Uso de IA
| Para qué | Herramienta | Qué hizo la IA | Qué hice yo / cómo lo verifiqué |
|---|---|---|---|
| Medición de rendimiento | Claude | Midió el login de producción con la API de rendimiento del navegador antes de cambiar nada | Comparé con y sin service worker en Playwright, 3 corridas por caso (en [operacion.md](../operacion.md)) |
| PWA e íconos | Claude | Escribió el manifiesto y `sw.js`; dibujó los íconos y la imagen Open Graph en un `<canvas>` a partir del logo | La E2E comprueba que el service worker controla la página y que abre sin conexión; la instalé en mi iPhone y la probé en modo avión: ahí encontré el error «Sin permiso · Load failed» que la E2E no cubría, y verifiqué la corrección en el mismo teléfono (evidencias 01 a 05) |
| Panel, notificaciones y feriados | Claude | Escribió la lógica con 15 pruebas unitarias, las pantallas y 8 E2E | Elegí la métrica clave (tasa de éxito) y el país de los feriados; revisé los números del panel contra el tablero |
| Endpoint de salud y restauración | Claude | Escribió la migración 15, su prueba pgTAP y el flujo de respaldo y restauración | Revisé el resumen de la restauración en Actions; ejecuté la migración 15 en el SQL Editor de producción y abrí la URL de salud |

**Lo que aprendí usando IA:** la IA puede proponer una funcionalidad completa, pero hay supuestos que solo se comprueban en el entorno real: el navegador integrado de la herramienta no admite service workers, así que la prueba de la PWA tuvo que hacerse en Playwright (pipeline) y en el teléfono. También aprendí a no afirmar cosas que no verifiqué (por ejemplo, qué respaldos incluye el plan de Supabase): se documentó el procedimiento que sí controlo.

## Decisiones y por qué
- **Endpoint de salud como función RPC de Supabase** y no un archivo estático: GitHub Pages solo sirve archivos, y un JSON fijo diría «ok» aunque la base estuviera caída. La función hace una consulta real y es pública sin exponer datos.
- **Páginas primero de la red, recursos desde la caché:** así nunca se queda alguien con una pantalla vieja, pero CSS/JS cargan al instante; los datos nunca se guardan en el teléfono (es información interna).
- **Tasa de éxito como métrica clave:** el objetivo del producto es que los cambios a la infraestructura salgan bien y se puedan auditar; el embudo muestra dónde se atoran.
- **CSV en lugar de Excel nativo** para el reporte: abre en Excel sin librerías externas (la CSP no permite scripts de terceros) y se protegió contra inyección de fórmulas.
- **Nager.Date** para feriados: gratuita, sin clave (nada que proteger en el repo), con CORS y feriados de Honduras.

## Problemas y aprendizajes
- GitHub Pages publica en una subcarpeta: `robots.txt` no queda en la raíz del dominio, por eso las páginas privadas llevan además `noindex` (documentado en [operacion.md](../operacion.md)).
- La página 404 de Pages se sirve en cualquier ruta, así que sus enlaces y estilos van con ruta absoluta (`/ProyectoFinal-ChangePlannerTI/...`); el service worker se registra con una ruta calculada desde `js/tema.js` por la misma razón.
- La API de feriados devuelve los nombres en inglés: se traducen y se valida cada fila antes de usarla (viene de un tercero).
- **La prueba en el teléfono encontró un error que el pipeline no veía:** en modo avión, Safari lanza «Load failed» (Chrome dice «Failed to fetch») y la app lo mostraba como «Sin permiso». Lo corregí reconociendo el error de red de cada navegador y agregué una E2E que corta la conexión de verdad. Probar en el dispositivo real sí importa.
- En el primer pipeline del PR fallaron 2 pruebas E2E nuevas, no la app: el Supabase local solo lee la clave de la cabecera `apikey` (producción también la acepta en la URL) y, cuando alguien sin permiso abre el panel, la app muestra «Sin permiso» en lugar de ocultar `<main>`. Se ajustaron las pruebas y pasaron.

## Evidencias
- Pull request: [#38](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/pull/38) · pipeline en verde: [corrida 49173525894](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/actions/runs/49173525894) (*Unitarias*, *Integración (PostgreSQL + pgTAP)* y *Extremo a extremo (Playwright)*)
- Restauración de prueba: [corrida 49173525846](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/actions/runs/49173525846) del flujo *Respaldo y restauración* (22 tablas, 156 filas, 0 diferencias).
- Salud en producción: `GET https://xjyjouqvdwrzwsgtevkk.supabase.co/rest/v1/rpc/salud?apikey=…` → `{"estado":"ok","base_de_datos":"ok","version":"semana-9","migracion":15,...}` (después de ejecutar la migración 15 en producción)
- 404 propia: https://cfrancklin0501.github.io/ProyectoFinal-ChangePlannerTI/no-existe → estado 404 con la página de la app.
- Prueba en iPhone (13/12/2026): [ícono en inicio](../evidencias/semana-9/01-iphone-icono-en-inicio.jpg) · [tablero instalado](../evidencias/semana-9/02-iphone-tablero-instalado.jpg) · [notificaciones](../evidencias/semana-9/03-iphone-notificaciones.jpg) · [modo avión antes](../evidencias/semana-9/04-iphone-modo-avion-antes-sin-permiso.jpg) · [modo avión después](../evidencias/semana-9/05-iphone-modo-avion-despues-aviso-hielo.jpg)
- Ajustes tras la prueba: [#40 aviso sin conexión](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/pull/40) · [#41 cabecera](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/pull/41), con el pipeline en verde
- Etiqueta y release: [`semana-9`](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/releases/tag/semana-9)

## Próximos pasos
- Dar de alta el monitor externo de disponibilidad contra la URL de salud.
- Notificaciones *push* desde el servidor (hoy se calculan al abrir la app).
- Revisión automática de accesibilidad (axe) en el pipeline.
