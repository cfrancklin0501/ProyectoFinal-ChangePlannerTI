# Bitácora · Semana 7 · Pipeline en verde

**Fecha de cierre:** 29 de noviembre de 2026

## Objetivo de la semana
Que cada cambio al repositorio se pruebe solo antes de llegar a producción: estrategia de pruebas por riesgo, pruebas automatizadas en tres niveles, un pipeline que corre en cada push y pull request con `main` protegida, y un tercer flujo completo mezclado por pull request con sus pruebas.

## Qué hice
- **Estrategia de pruebas** en [docs/pruebas.md](../pruebas.md): cinco focos de riesgo (permisos, reglas del negocio, flujo central, lógica del navegador, auditoría), en qué nivel se prueba cada uno y por qué. La regla: *la regla se prueba donde vive*; como los permisos y las reglas están en PostgreSQL, se prueban en la base.
- **Pruebas unitarias** (`node:test`, sin dependencias) en [tests/unit/](../../tests/unit/): para poder probarla saqué la lógica pura a [js/logica.js](../../js/logica.js) (semana ISO, filtros de búsqueda, etapas, traducción de errores, autocompletado de empleado). `api.js` y `registrados.js` ahora la usan en lugar de tener su propia copia.
- **Pruebas de integración** (pgTAP) en [supabase/tests/](../../supabase/tests/): corren contra PostgreSQL real con las 8 migraciones y la semilla, y cada prueba actúa **como una petición real de la API** (rol `anon` o `authenticated` con el id del usuario).
  - [01_reglas_negocio.sql](../../supabase/tests/01_reglas_negocio.sql): registro, etapas, aprobación semanal, semana cerrada y auditoría.
  - [02_permisos.sql](../../supabase/tests/02_permisos.sql): la matriz de [permisos.md](../permisos.md) rol por rol, incluida la separación de funciones y la cuenta desactivada.
  - [03_buscar_empleado.sql](../../supabase/tests/03_buscar_empleado.sql): el tercer flujo.
- **Pruebas de extremo a extremo** (Playwright) en [tests/e2e/](../../tests/e2e/): el Administrador registra un cambio, lo encuentra por su RFC y lo lleva de *Registrado* a *Ejecutado* (pasando por el error de *Fallido* sin explicación); el Visualizador ve "Sin permiso"; el Aprobador no ve botones de edición; y el autocompletado de empleado.
- **Pipeline** [.github/workflows/pruebas.yml](../../.github/workflows/pruebas.yml) con tres trabajos: *Unitarias (Node)*, *Integración (PostgreSQL + pgTAP)* y *Extremo a extremo (Playwright)*. Levanta un Supabase local en el runner; nunca toca producción.
- **Rama `main` protegida:** pull request obligatorio y los tres checks en verde para mezclar.
- **Tercer flujo completo: completar usuario y área desde el código de empleado** (hallazgo grave **H3** de la prueba con usuarios):
  - Función del servidor `buscar_empleado` ([migración 8](../../supabase/migrations/20261129000008_buscar_empleado.sql)): devuelve solo usuario, área y el código guardado de un empleado activo; exige rol Administrador; la tabla `empleados` sigue cerrada al navegador.
  - En *Registrar cambio*, al salir del campo *Código empleado* se llenan usuario, área e ID de área; si el código no existe aparece "Empleado nuevo: completa usuario y área."; los campos siguen editables.
  - Mezclado por el pull request `feature/autocompletar-empleado` con sus pruebas en los tres niveles.

## Recorrido del tercer flujo en producción
| Paso | Qué hace el usuario | Qué pasa |
|---|---|---|
| 1 | Inicia sesión como Administrador y abre *Registrar cambio* | Ve la ayuda bajo *Código empleado* |
| 2 | Escribe `e1001` y presiona Tab | Se llenan `E1001`, `mrivera`, *Telecomunicaciones* y `A01` |
| 3 | Cambia el área a mano | Se puede; el ID de área se actualiza |
| 4 | Completa actividad y clasificación y registra | "Cambio #N registrado en la etapa 1" a nombre de `mrivera` |
| 5 | Escribe un código que no existe | "Empleado nuevo: completa usuario y área." y llena a mano |

## Uso de IA
| Para qué | Herramienta | Qué hizo la IA | Qué hice yo / cómo lo verifiqué |
|---|---|---|---|
| Estrategia de pruebas | Claude | Propuso los focos de riesgo a partir de las migraciones, `permisos.md` y las decisiones | `[COMPLETAR: revisé que los focos y su prioridad fueran los míos]` |
| Pruebas unitarias | Claude | Extrajo la lógica pura a `js/logica.js` y escribió 39 pruebas | Las corrí con `npm run test:unit` (39/39 en verde) |
| Pruebas pgTAP y E2E | Claude | Escribió los ayudantes para actuar como cada rol, las pruebas de reglas y permisos, y los recorridos de Playwright | Se verificaron en el pipeline de GitHub Actions: [corrida en verde de `main`](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/actions/runs/46234064881) |
| Workflow | Claude | Escribió el pipeline con Supabase local | Revisé los tres checks en verde en los pull requests [#7](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/pull/7) y [#8](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/pull/8). La primera corrida falló por un comentario después de `gset` en una prueba pgTAP y por un límite de peticiones al instalar la CLI; se corrigieron antes de mezclar |
| H3 | Claude | Escribió la migración 8, el autocompletado y sus pruebas; encontró que un código en minúsculas encontraba al empleado pero fallaba al registrar, y lo corrigió devolviendo el código guardado | `[COMPLETAR: ejecuté la migración 8 en Supabase y probé en producción]` |

**Lo que aprendí usando IA:** las pruebas sirvieron para encontrar un error antes de que llegara a producción (el código en minúsculas). También que la IA no puede ver si el pipeline queda en verde hasta que se sube: la verificación final es la corrida en GitHub.

## Decisiones y por qué
- **Probar reglas y permisos en la base y no en el navegador:** ahí viven (decisiones 0002 y 0003). Una prueba en el navegador no detecta a alguien que llama a la API a mano.
- **Supabase local en CI y no la base de producción:** las pruebas crean y borran datos; contra producción ensuciarían el resumen semanal y necesitarían claves secretas en GitHub.
- **`buscar_empleado` como función y no `select` sobre `empleados`:** la tabla tiene correos; la función devuelve solo lo que el formulario necesita.
- **Dos pull requests:** primero el pipeline y las pruebas, después H3, para que el tercer flujo se mezclara ya con la rama protegida y los checks en verde.

## Problemas y aprendizajes
- La búsqueda del empleado ignoraba mayúsculas, pero `registrar_cambio` compara el código exacto: con `e1001` el registro fallaba. Se corrigió escribiendo en el campo el código tal como está guardado, y quedó cubierto por una prueba unitaria, una de integración y una E2E.
- Las vistas y funciones de la app revocan todo a `anon` y `authenticated`; las pruebas tienen que leer las tablas como usuario de mantenimiento y llamar a las funciones como el rol que se prueba.

## Evidencias (completar)
- Pipeline en verde en `main`: [corrida 46234064881](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/actions/runs/46234064881) con *Unitarias (Node)*, *Integración (PostgreSQL + pgTAP)* y *Extremo a extremo (Playwright)* en verde. `[COMPLETAR: captura de Actions]`
- Regla de protección de `main`: pull request obligatorio y los tres checks requeridos (confirmado con la API de GitHub: `protected: true`). `[COMPLETAR: captura de Settings → Branches]`
- Pull requests mezclados: [#7 pipeline y pruebas](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/pull/7) · [#8 autocompletar empleado](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/pull/8)
- Issue cerrado: [#3 H3](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/issues/3)
- Tercer flujo en producción: `[COMPLETAR: captura del formulario autocompletado]`
- Etiqueta: [`semana-7`](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/releases/tag/semana-7) sobre el merge del PR #8

## Ajuste posterior: nombres reales de las áreas
Las 6 áreas de la semana 3 tenían nombres de ejemplo. La [migración 9](../../supabase/migrations/20261129000009_nombres_areas.sql) las renombra conservando su código (así los cambios ya registrados no se tocan) y agrega las 2 que faltaban: Banca Moderna, Infraestructura, Medios de Pago, Plataformas Distribuidas, Seguridad de la Información, Seguridad TI, Sistemas Centrales y Telecomunicaciones. Las pruebas se actualizaron y se agregó [`04_areas.sql`](../../supabase/tests/04_areas.sql).

## Próximos pasos
- Semana 8: segunda ronda de pruebas con un Aprobador, midiendo el tiempo de revisar y aprobar la semana.
- Agregar al pipeline una revisión automática de accesibilidad.
