# Estrategia de pruebas · ChangePlanner TI

Las pruebas se eligen por **riesgo**: primero lo que más daño haría si fallara en producción, y en el **nivel** más barato donde ese riesgo se puede detectar. Todas corren solas en GitHub Actions ([`.github/workflows/pruebas.yml`](../.github/workflows/pruebas.yml)) en cada push y cada pull request, y la rama `main` está protegida: no se mezcla nada si el pipeline no está en verde.

## Focos de riesgo

| # | Foco de riesgo | Qué pasaría si falla | Impacto | Dónde vive la regla |
|---|---|---|---|---|
| R1 | **Permisos por rol** | Un Visualizador registra o borra cambios, un Administrador aprueba su propia semana, alguien sin sesión lee los cambios | Alto: se pierde la separación de funciones y la auditoría deja de valer | PostgreSQL: `exigir_rol`, vistas filtradas, RLS, trigger `cambios_permisos` |
| R2 | **Reglas del negocio** del cambio y la semana | Se aprueba una semana con cambios sin ejecutar, se edita un cambio ya aprobado, un cambio fallido queda sin explicación | Alto: el resumen que firma gerencia deja de ser confiable | PostgreSQL: `registrar_cambio`, `avanzar_etapa`, `aprobar_semana`, triggers |
| R3 | **Flujo central roto** en el navegador | El administrador no puede registrar ni avanzar etapas aunque la base esté bien (un `id` cambiado, un script que no carga) | Alto: la app no sirve | HTML + `js/*.js` + Supabase |
| R4 | **Lógica del navegador** | La semana ISO sale corrida en diciembre/enero, la búsqueda arma un filtro inválido, el usuario ve un código de error en lugar de un mensaje | Medio | `js/logica.js` |
| R5 | **Auditoría** | No queda quién registró o eliminó un cambio | Medio | `historial_cambios`, `cambios_eliminados` |

**Sobre "dinero":** ChangePlanner TI no maneja montos, pagos ni precios; no hay reglas de dinero que probar. El lugar equivalente de "lo que no se puede equivocar" es la **aprobación semanal** de gerencia (R1 + R2), y por eso es lo que tiene más pruebas.

## Niveles de prueba

| Nivel | Herramienta | Qué cubre | Dónde | Cómo se corre |
|---|---|---|---|---|
| **Unitarias** | `node:test` (sin dependencias) | R4: semana ISO, armado de filtros PostgREST y limpieza de lo que escribe el usuario, etapas, traducción de errores | [`tests/unit/`](../tests/unit/) sobre [`js/logica.js`](../js/logica.js) | `npm run test:unit` |
| **Integración** | pgTAP sobre PostgreSQL real (Supabase local con las 8 migraciones y la semilla) | R1, R2, R5: cada función y trigger se ejecuta **como una petición real de la API** (rol `anon` o `authenticated` con el id del usuario) | [`supabase/tests/`](../supabase/tests/) | `supabase test db` |
| **Extremo a extremo** | Playwright (Chromium) contra el sitio estático + Supabase local (Auth, API y base) | R3: el flujo central completo con clics reales, y que cada rol vea solo lo suyo | [`tests/e2e/`](../tests/e2e/) | `npm run test:e2e` |

La regla general: **la regla se prueba donde vive.** Como los permisos y las reglas del negocio están en la base (decisiones [0002](decisiones/0002-permisos-en-la-base-de-datos.md) y [0003](decisiones/0003-etapas-del-cambio-en-el-servidor.md)), se prueban con integración en la base y no con el navegador; el E2E solo comprueba que el camino feliz y los bloqueos visibles funcionen de punta a punta.

## Qué se prueba, por foco

### R1 · Permisos ([`02_permisos.sql`](../supabase/tests/02_permisos.sql))
- Sin sesión: no se leen tablas, vistas ni catálogos, y no se registra.
- Visualizador: 0 filas en el detalle de cambios, sí ve resumen y tablero, no registra, no puede darse rol de Administrador, solo ve su propio perfil.
- Nadie inserta directo en la tabla `cambios`.
- Aprobador: ve todos los cambios; no registra, no avanza etapas, no elimina.
- Administrador: registra; **no** aprueba ni rechaza semanas (separación de funciones); no puede quitarse su rol ni eliminarse; sí cambia el rol de otros.
- Cuenta desactivada: no registra aunque su rol sea Administrador.
- E2E: el Visualizador ve "Sin permiso" en *Registrar cambio*; el Aprobador no ve botones de edición.

### R2 y R5 · Reglas del negocio y auditoría ([`01_reglas_negocio.sql`](../supabase/tests/01_reglas_negocio.sql))
- Registro: actividad mínima, fecha no futura, emergencia exige justificación, por la API un cambio nuevo siempre queda *Registrado / Pendiente* sin confirmación ni firmas, se asigna a su semana ISO, un código de empleado no se reutiliza.
- Etapas: no se salta el orden, la fecha de sesión no es anterior al ingreso, ejecutar exige resultado final, *Fallido* exige explicación, no se avanza después de *Ejecutado*.
- Aprobación semanal: no se aprueba con cambios sin ejecutar (indica cuántos faltan), rechazar exige comentario, solo se aprueba con el propio usuario, fecha no futura.
- Semana aprobada: no admite cambios nuevos, ni edición, ni eliminación.
- Auditoría: el historial guarda el correo de quien registró; un cambio eliminado queda copiado con su motivo.

### R3 · Flujo central ([`flujo-central.spec.mjs`](../tests/e2e/flujo-central.spec.mjs))
Administrador inicia sesión → registra un cambio → lo encuentra buscando por su RFC → lo pasa a *Aprobado en sesión* → intenta *Fallido* sin explicación y ve el error → lo pasa a *Ejecutado* con *Exitoso*.

### Tercer flujo · Código de empleado → usuario y área (H3, semana 7)
- Unitarias: código vacío no busca; existente completa usuario, área y código guardado; inexistente avisa "Empleado nuevo: completa usuario y área."; área inactiva pide elegir otra.
- Integración ([`03_buscar_empleado.sql`](../supabase/tests/03_buscar_empleado.sql)): encuentra por código ignorando mayúsculas y espacios, no devuelve inactivos ni códigos inexistentes, solo el Administrador puede consultarla y la tabla `empleados` (con correos) sigue cerrada.
- Integración ([`04_areas.sql`](../supabase/tests/04_areas.sql)): el catálogo tiene exactamente las 8 áreas reales y ningún empleado quedó sin área.
- E2E ([`autocompletar-empleado.spec.mjs`](../tests/e2e/autocompletar-empleado.spec.mjs)): escribir ` e1001 ` completa `E1001`, `mrivera` y *Telecomunicaciones*, los campos se pueden corregir, el cambio se registra a nombre de ese empleado; un código nuevo muestra el aviso y deja llenar a mano.

### Áreas y ejecutores (pedido del cliente)
- Unitarias: nomenclatura en mayúsculas y sin espacios, validación de área y de ejecutor con la estructura del Excel, búsqueda en la lista.
- Integración ([`05_catalogos.sql`](../supabase/tests/05_catalogos.sql)): crear y editar áreas y ejecutores, nomenclatura y usuario de cambio sin repetir, un ejecutor inactivo no se autocompleta, un área desactivada no admite cambios, solo el Administrador escribe y ve la lista.
- E2E ([`catalogos.spec.mjs`](../tests/e2e/catalogos.spec.mjs)): agregar área y ejecutor y usarlos en Registrar cambio; desactivar un área la quita del formulario; el Aprobador ve "Sin permiso".

### Tablero animado de inicio (pedido del cliente)
- Unitarias: `resumenTablero` (ejecutados, tasas y avance de aprobación; sin datos devuelve `null` y se muestra «–»), `sumarPor`, `serieSemanal` ordenada por semana ISO aunque cruce de año, `cambiosPorDia` y `diasDelMes` (empieza en lunes, años bisiestos).
- E2E ([`tablero.spec.mjs`](../tests/e2e/tablero.spec.mjs)): al terminar de cargar desaparece el cargador y se ven las tarjetas; el calendario cambia de mes; el indicador de cambios registrados termina de contar en el mismo número que la fila Total de la tabla dinámica; con «reducir movimiento» el tablero aparece sin animar.

### Seguridad (semana 8, [seguridad.md](seguridad.md))
- Integración ([`06_seguridad.sql`](../supabase/tests/06_seguridad.sql), 33 pruebas): todas las tablas con RLS; la bitácora registra quién y con qué rol, guarda el antes y el después, no se edita ni se borra y solo la lee el Administrador; carga de archivos (nombre limpio, SHA-256, duplicados, extensión fuera de la lista, doble extensión, HTML disfrazado de PNG, PDF con JavaScript, Excel con macros, vacío, más de 2 MB) y permisos por rol; cada descarga queda auditada sin copiar el binario; comentarios, etiquetas y aceptación de la política de privacidad.
- Unitarias: `validarArchivo`, `rutaAuditoria` (incluido un intento de inyectar sintaxis de PostgREST) y `camposCambiados`.
- E2E ([`seguridad.spec.mjs`](../tests/e2e/seguridad.spec.mjs)): cada página trae su CSP y el token; la app no se deja usar dentro de un iframe; política de privacidad pública y aceptada una vez; el Administrador adjunta, descarga y comenta y lo ve en la bitácora; el Aprobador no sube ni entra a la auditoría; la CSP no bloquea nada en ninguna página. El servidor de pruebas solo cambia la URL de Supabase dentro de la CSP por la local, así las pruebas usan la misma CSP que producción.
- Pipeline: `docs/db-export.json` al día con las migraciones, sin secretos en el repositorio y `npm audit --audit-level=critical`.

### R4 · Lógica del navegador ([`logica.test.js`](../tests/unit/logica.test.js))
Semana ISO en los bordes del año (53 de 2026, 1 de 2025), `fechaIso` en hora local, `parseSemana` rechaza valores inválidos, `limpiarTexto` neutraliza `* % " ( ) ,`, la ruta de búsqueda combina filtros con AND, mensajes de "sin resultados" y conteo, y la traducción de errores de la API.

## Cómo correr las pruebas en tu máquina

Requisitos: Node 20+, Docker y la CLI de Supabase (`npx supabase`).

```bash
npm install
npm run test:unit                 # unitarias: no necesitan nada más

npx supabase start                # base, Auth y API locales con migraciones y semilla
npx supabase test db              # integración

# E2E: exporta la URL y las claves del Supabase LOCAL (las imprime `npx supabase status`)
export SUPABASE_URL=http://127.0.0.1:54321
export SUPABASE_ANON_KEY=...       # anon key local
export SUPABASE_SERVICE_ROLE_KEY=... # service_role local: solo para crear las cuentas demo de prueba
npx playwright install chromium
npm run test:e2e
```

Las pruebas **nunca** tocan producción: la integración corre en la base local y el E2E se niega a correr si `SUPABASE_URL` no es `localhost`/`127.0.0.1`. El servidor de pruebas ([`tests/e2e/servidor.mjs`](../tests/e2e/servidor.mjs)) entrega un `js/config.js` que apunta al Supabase local sin modificar el archivo del repositorio.

## Pipeline y rama protegida

| Trabajo | Qué hace | Tiempo aprox. |
|---|---|---|
| `Unitarias (Node)` | Revisa la sintaxis de `js/*.js` y corre las unitarias | < 1 min |
| `Integración (PostgreSQL + pgTAP)` | `supabase db start` (migraciones + semilla) y `supabase test db` | 2–3 min |
| `Extremo a extremo (Playwright)` | `supabase start`, sirve el sitio y corre Playwright; si falla sube el reporte con capturas | 4–6 min |

Protección de `main` (Settings → Branches → Branch protection rule):
- Requerir pull request antes de mezclar.
- Requerir que pasen los checks **Unitarias (Node)**, **Integración (PostgreSQL + pgTAP)** y **Extremo a extremo (Playwright)**.
- Requerir que la rama esté al día con `main`.

## Qué falta o queda fuera
- Pruebas visuales y de accesibilidad automatizadas (hoy se revisan a mano).
- La recuperación de contraseña por correo no se prueba de punta a punta (depende del correo real).
- Rendimiento con muchos cambios: queda como riesgo bajo mientras la tabla sea pequeña (decisión 0004).
