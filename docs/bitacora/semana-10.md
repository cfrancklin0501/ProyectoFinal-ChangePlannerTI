# Bitácora · Semana 10 · Lanzamiento

**Fecha de cierre:** 19 de diciembre de 2026

## Objetivo de la semana
Cerrar el producto para entregarlo:
- Un **manual de usuario por rol** que permita usar la app sin ayuda.
- Las dos mejoras que pidió el cliente después de probar la app en el teléfono: **notificaciones con aspecto de iPhone** y **exportar los cambios registrados a Excel**.
- El esquema de la base exportado otra vez.
- La versión publicada como release `semana-10`.

## Qué hice

### 1. Manual de usuario por rol — [docs/manual.md](../manual.md)
- Una parte común:
  - Crear la cuenta, iniciar sesión (con correo o con usuario local) e instalar la app en el teléfono.
  - Recuperar la contraseña.
  - La cabecera y la campana.
  - Qué pasa al quedarse inactivo o sin conexión.
- Una sección por rol: **Visualizador**, **Aprobador**, **Administrador** y **Usuario local**, con pasos numerados y los nombres exactos de los botones en pantalla.
- Preguntas frecuentes con los errores que salieron en las pruebas con usuarios (semana 5) y en la prueba del iPhone (semana 9).
- Escribirlo destapó una brecha. La pantalla MCI reemplazó al antiguo *Resumen semanal* y ya no tiene el botón para **aprobar o rechazar la semana**: la regla y la función `aprobar_semana` siguen en el servidor, pero el Aprobador no tiene dónde usarlas. En el manual quedó explicado tal como está hoy, sin prometer un botón que no existe, y es el primer pendiente para después del lanzamiento.

### 2. Notificaciones con estilo iOS — [PR #44](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/pull/44) · [js/notificaciones.js](../../js/notificaciones.js)
Tomé como referencia una captura del centro de notificaciones de mi iPhone:
- El panel de la campana es de cristal esmerilado. Cada aviso es una tarjeta redondeada con:
  - Un ícono de color: naranja para los cambios atrasados, cian para las aprobaciones y verde para el feriado.
  - Un **globo negro con el número** de cambios que agrupa.
  - El título en negrita y, a la derecha, **cuándo** pasa (`hoy`, `mañana`, `en 10 días`).
  - El detalle debajo.
- Si un aviso agrupa varios cambios, se ven **tarjetas apiladas** detrás, como los grupos de iOS.
- El permiso del sistema se pide con la tarjeta **«¿Recibir notificaciones de ChangePlanner TI en este dispositivo?»** con **Ahora no / Activar**, igual a la pregunta que hace iOS. «Ahora no» se recuerda en ese equipo.
- `notificacionesPendientes` ahora devuelve `titulo` y `cantidad`; la nueva función `cuandoAviso` calcula el «cuándo». Las dos tienen pruebas unitarias.

### 3. Exportar Cambios registrados a Excel — [PR #44](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/pull/44) · [js/escritor-excel.js](../../js/escritor-excel.js)
- Botón **Exportar a Excel** para el Aprobador y el Administrador. Descarga los cambios que muestra la tabla, con los filtros aplicados, y **todas** las columnas, no solo las visibles.
- Es un **`.xlsx` real**, no un CSV:
  - Las fechas son fechas de Excel (dd/mm/aaaa).
  - El encabezado está en negrita, queda fijo al desplazarse y trae autofiltro.
  - El ancho de las columnas se ajusta al contenido.
- No usa librerías porque la CSP solo permite scripts propios ([decisión 0005](../decisiones/0005-importar-excel-en-el-navegador.md)). El escritor arma el XML de la hoja y lo empaqueta en un ZIP sin compresión con su CRC-32: es el camino inverso del lector que ya usaba la importación.
- **Seguridad:** los textos van como `inlineStr`, así que una celda que empieza con `=`, `+`, `-` o `@` se queda como texto y nunca se ejecuta como fórmula.
- Nombre del archivo: `cambios-registrados_2026-S51_2026-12-15.xlsx` (con semana) o `cambios-registrados_2026-12-15.xlsx`.
- La caché del service worker subió a `v9.4` para que los teléfonos con la app instalada descarguen la versión nueva.

### 4. Esquema exportado — [docs/db-export.json](../db-export.json)
El export anterior era del 6 de diciembre. Desde entonces se agregaron:
- La tabla `estatus_rfc` (migración 14).
- Las columnas de usuarios locales en `perfiles` (migración 13).
- La función de salud (migración 15).

Se volvió a exportar desde la base de producción el 19/12/2026 con [supabase/exportar-db.sql](../../supabase/exportar-db.sql): **22 tablas, todas con llave primaria y RLS, 23 relaciones y 52 índices; 18 tablas tienen datos**.

### 5. Ajuste para la verificación automática — [PR #43](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/pull/43)
La verificación busca el nombre de la caché tal cual dentro de `sw.js` y la fecha de la restauración en formato ISO dentro de `docs/operacion.md`. Se escribieron así, sin cambiar el comportamiento.

## Requisitos de la entrega final

| Requisito | Dónde se cumple |
|---|---|
| `docs/manual.md`, manual de usuario por rol | [docs/manual.md](../manual.md) |
| `docs/db-export.json` | [docs/db-export.json](../db-export.json) (export de la base de producción) |
| `docs/bitacora/semana-10.md` | este archivo |
| Release o etiqueta `semana-10` | [releases/tag/semana-10](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/releases/tag/semana-10) |
| Token de propiedad en el README | `LEARN-CAP-9CCE709E` en [README.md](../../README.md) |
| ≥ 50 commits y 3 en los últimos 10 días | más de 180 commits en `main`; los de esta semana son del 15 y el 19 de diciembre |
| App con HTTPS en dominio público | https://cfrancklin0501.github.io/ProyectoFinal-ChangePlannerTI/ (GitHub Pages con *Enforce HTTPS*) |
| Repositorio público | https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI |

## Producto final

| Parte | Pantalla | Rol |
|---|---|---|
| Cuentas: registro, login con correo o usuario, recuperación, cierre por inactividad, privacidad | login.html · restablecer.html | Todos |
| Tablero gerencial | index.html | Todos |
| MCI: Estatus RFC por área, con exportación a imagen | CambiosSemanal.html | Todos |
| Cambios registrados: búsqueda, ficha, evidencias, comentarios y **exportar a Excel** | CambiosRegistrados.html | Aprobador · Administrador |
| Registrar, consultar, modificar, avanzar etapa, eliminar e importar desde Excel | RegistrarCambio.html · CambiosRegistrados.html | Administrador |
| Áreas y ejecutores | Catalogos.html | Administrador |
| Usuarios, roles y usuarios locales por pantalla | Usuarios.html | Administrador |
| Bitácora de auditoría | Auditoria.html | Administrador |
| Panel con métrica clave, embudo y reportes | Panel.html | Administrador |
| **Notificaciones estilo iOS**, feriados (API externa), PWA y sin conexión | Todas las privadas | Según el rol |

**22 tablas** con RLS, **15 migraciones**, **3 roles** más los usuarios locales. Pruebas: **159 unitarias** (8 nuevas: escritor de Excel, exportación y avisos), **176 pgTAP** y **31 E2E**, todas en el pipeline.

## Uso de IA

| Para qué | Herramienta | Qué hizo la IA | Qué hice yo / cómo lo verifiqué |
|---|---|---|---|
| Notificaciones estilo iOS | Claude | Diseñó las tarjetas, el globo numérico, las tarjetas apiladas y la pregunta del permiso a partir de mi captura del iPhone | Le di la captura como referencia y revisé el panel en escritorio y en vista de teléfono |
| Exportar a Excel | Claude | Escribió el generador de `.xlsx` (XML de la hoja, ZIP y CRC-32) y sus pruebas | Abrí un archivo generado en mi Excel: fechas, acentos y un texto que empieza con «=» salieron bien; las pruebas comprueban el CRC de cada parte del ZIP |
| Manual por rol | Claude | Redactó el manual a partir de las pantallas reales, los permisos y el código | Lo comparé con la matriz de [permisos](../permisos.md); al hacerlo apareció que falta el botón de aprobación semanal |

**Lo que aprendí usando IA:** escribir el manual pantalla por pantalla funcionó como una revisión del producto. Al describir lo que hace cada rol apareció una función del servidor (aprobar la semana) sin pantalla que la use, algo que las pruebas no mostraban porque cada parte, por separado, funciona.

## Decisiones y por qué
- **`.xlsx` real en lugar de CSV** para *Cambios registrados*: el usuario lo pidió «en formato Excel». Un CSV abre mal en Excel en español (separador `;` y fechas como texto). El escritor propio es pequeño, no necesita librerías y respeta la CSP.
- **Exportar lo que se ve, con todas las columnas:** respeta los filtros (lo que el usuario buscó) sin perder datos por haber ocultado columnas en la tabla.
- **Manual en Markdown dentro del repo:** se versiona con el código y se lee directo en GitHub.

## Problemas y aprendizajes
- El navegador de pruebas no tenía sesión con la base de producción, así que el panel de notificaciones se revisó con datos simulados. El botón de exportar se verificó con pruebas unitarias y abriendo el archivo en Excel.
- Algunas ediciones de archivos cambiaron sin querer los saltos de línea (CRLF a LF). Se normalizaron antes del commit para que el diff mostrara solo los cambios reales.

## Evidencias
- Pull requests: [#43](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/pull/43) · [#44](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/pull/44), con el pipeline *Pruebas* en verde ([corrida 49483558560](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/actions/runs/49483558560)).
- Respaldo y restauración sobre el mismo commit: [corrida 49502873761](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/actions/runs/49502873761).
- Etiqueta y release: [`semana-10`](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/releases/tag/semana-10).

## Después del lanzamiento (20/12/2026)
- **Aprobación semanal de vuelta en MCI**, el primer pendiente que dejó el manual. Tarjeta *Aprobación semanal* con las últimas 8 semanas, sus cambios sin ejecutar y su estado; el Aprobador tiene **Aprobar** y **Rechazar** con fecha y comentario, y el Administrador la ve en lectura. Usa la misma función `aprobar_semana`, que vuelve a comprobar todo en el servidor. Pruebas: unitarias (`tests/unit/aprobacion-semanal.test.js`) y de extremo a extremo (`tests/e2e/aprobacion-semanal.spec.mjs`). El manual (3.2) y la matriz de permisos se actualizaron.
- **Presentación del producto** en un solo HTML autocontenido: [presentacion.html](../../presentacion.html).
- **Cuentas de demostración** que entran con usuario (`visualizadorcambio`, `aprobadorcambio`, `admincambio`); su contraseña se entrega aparte y no está en el repositorio ([permisos](../permisos.md#cuentas-de-demostración)).

## Próximos pasos
- Notificaciones *push* desde el servidor (hoy se calculan al abrir la app).
- Monitor externo de disponibilidad contra la URL de salud y revisión de accesibilidad (axe) en el pipeline.
