# Seguridad · ChangePlanner TI

Revisión de seguridad de la semana 8: las **5 amenazas** que más le importan a esta app, qué encontré al revisar el código y qué corregí. La regla de siempre sigue valiendo: **la página ayuda, la base decide** ([arquitectura](arquitectura.md), decisiones [0002](decisiones/0002-permisos-en-la-base-de-datos.md) y [0003](decisiones/0003-etapas-del-cambio-en-el-servidor.md)). Todo lo que el navegador valida se vuelve a validar en PostgreSQL.

**Superficie de ataque:** un sitio estático (HTML, CSS y JS sin compilar) publicado en GitHub Pages, que habla con la API REST de Supabase (PostgREST + Supabase Auth) con la **clave pública** y el **token del usuario**. Cualquiera puede saltarse la página y llamar a la API a mano, así que cada control importante está en la base.

| # | Amenaza | Riesgo en esta app | Estado |
|---|---|---|---|
| 1 | Control de acceso roto (escalada de rol, ver datos ajenos) | Alto: hay 3 roles y datos de cambios de infraestructura | Revisado · ya protegido desde la semana 4, ampliado a las tablas nuevas |
| 2 | Inyección (SQL y filtros de PostgREST) | Alto: búsqueda con texto libre y filtros | Revisado · sin hallazgos; nueva consulta de la bitácora parametrizada |
| 3 | XSS y clickjacking | Medio-alto: el token de sesión vive en `localStorage` | **Corregido:** CSP estricta en cada página, HSTS y protección contra iframes |
| 4 | Carga de archivos maliciosos | Alto: nueva función de evidencias | **Nuevo control:** validación completa en el servidor |
| 5 | Secretos expuestos y falta de trazabilidad | Alto: sin bitácora no se puede investigar un incidente | **Corregido:** bitácora de auditoría inmutable, revisión de secretos en el pipeline |

---

## 1. Control de acceso roto

**Qué podría pasar:** un Visualizador se cambia el rol a Administrador desde la consola, un Aprobador borra un cambio, o alguien sin sesión lee la tabla `cambios` con la clave pública que está en `js/config.js`.

**Lo que encontré:**
- Desde la [migración 6](../supabase/migrations/20261121000006_autenticacion_roles.sql) el rol vive en `perfiles` y **solo se cambia con `admin_guardar_usuario`**, que exige Administrador; nadie escribe en `perfiles` directo. Al rol `anon` se le revocaron todos los permisos.
- Cada vista filtra con `mi_rol()` y cada función de escritura llama a `exigir_rol(...)` antes de hacer nada. Está probado rol por rol en [02_permisos.sql](../supabase/tests/02_permisos.sql).
- Las **7 tablas nuevas** de esta semana nacían sin protección (Supabase da permisos por defecto a lo nuevo).

**Lo que corregí:** en la [migración 11](../supabase/migrations/20261205000011_auditoria_adjuntos.sql) las 7 tablas tienen RLS, se revoca todo a `anon` y `authenticated`, y solo se exponen vistas filtradas por rol (`v_adjuntos`, `v_comentarios`, `v_cambio_etiquetas`, `v_auditoria`) y funciones que exigen el rol (`subir_adjunto`, `descargar_adjunto`, `eliminar_adjunto`, `comentar_cambio`, `asignar_etiquetas`, `aceptar_privacidad`). Una prueba nueva comprueba que **todas** las tablas de `public` tienen RLS ([06_seguridad.sql](../supabase/tests/06_seguridad.sql)).

**Dónde verifica el servidor un permiso (ejemplo):** `public.exigir_rol(array['Administrador'])` al inicio de `subir_adjunto`; la matriz completa está en [permisos.md](permisos.md).

## 2. Inyección (SQL y filtros de PostgREST)

**Qué podría pasar:** alguien escribe `'; drop table cambios; --` en el buscador, o mete sintaxis de PostgREST (`),or=(...`) para saltarse un filtro.

**Lo que encontré:**
- El navegador **nunca arma SQL**. Lee con PostgREST, que convierte cada parámetro de la URL en una consulta parametrizada, y escribe llamando a funciones con argumentos tipados (`rpc(...)` con JSON). Dentro de las funciones `plpgsql` las variables van como parámetros; no hay `execute` con SQL dinámico en ninguna migración.
- El texto de la búsqueda pasa por `limpiarTexto` ([js/logica.js](../js/logica.js)), que quita `* % " \ ( ) ,` (los caracteres con significado para PostgREST) y lo codifica con `encodeURIComponent`. Probado en [tests/unit/logica.test.js](../tests/unit/logica.test.js).
- Las validaciones de cada campo (longitudes, fechas, formatos) están en el servidor: restricciones `check` en las tablas y validaciones al inicio de cada función.

**Lo que agregué:** la consulta de la bitácora (`rutaAuditoria`) sigue el mismo patrón: filtros `eq.` codificados, fechas solo si cumplen `AAAA-MM-DD`, y una prueba unitaria que intenta inyectar `),or=(rol.eq.Admin`.

## 3. XSS y clickjacking

**Qué podría pasar:** un texto guardado (actividad, comentario, nombre de archivo) con `<script>` se ejecuta en el navegador del Aprobador y roba el token de `localStorage`; o la app se carga dentro de un `<iframe>` de otro sitio para engañar clics.

**Lo que encontré:**
- Todo lo que viene de la base se pinta con `textContent` o `new Option(...)`, nunca con `innerHTML` (el único `innerHTML` de [semanal.js](../js/semanal.js) es `= ""` para vaciar una tabla).
- GitHub Pages solo envía `Strict-Transport-Security` (comprobado con `curl -I`) y **no permite agregar cabeceras propias**. No había CSP: un solo descuido con `innerHTML` bastaba para ejecutar código. Y la app podía cargarse dentro de un `<iframe>` de otro sitio.
- [index.html](../index.html) usaba atributos `style="--i:N"`, que una CSP estricta bloquea.

**Lo que corregí:**
- Se mantiene **GitHub Pages**. Lo que la app tiene hoy:
  - **`Strict-Transport-Security`** (cabecera HTTP que envía GitHub Pages): el navegador solo usa HTTPS.
  - **`Content-Security-Policy`** en un `<meta http-equiv>` al inicio de cada página (el navegador la aplica igual que la cabecera): solo scripts, estilos e imágenes del propio sitio; `connect-src` solo hacia el proyecto de Supabase; `object-src 'none'`, `base-uri 'self'` y `form-action 'self'`.
  - **`Referrer-Policy`** en un `<meta name="referrer">`.
  - **Clickjacking:** `frame-ancestors` y `X-Frame-Options` no funcionan desde un `<meta>`, así que [js/auth.js](../js/auth.js) detecta si la página está dentro de un `<iframe>`, se oculta e intenta salir de él.
- Los `style="--i:N"` pasaron a `data-orden="N"` con reglas en [Estilos.css](../Estilos.css).
- Las pruebas E2E usan la misma CSP que producción (el servidor de pruebas [tests/e2e/servidor.mjs](../tests/e2e/servidor.mjs) solo cambia la URL de Supabase por la local). [seguridad.spec.mjs](../tests/e2e/seguridad.spec.mjs) comprueba que cada página trae su CSP, que la app no se deja usar en un iframe y que la CSP no bloquea nada en ninguna página.
- **Limitación conocida:** `X-Content-Type-Options: nosniff` y `X-Frame-Options` solo pueden ser cabeceras HTTP, y GitHub Pages no las permite. Para tenerlas habría que publicar en un hosting que acepte cabeceras propias (Netlify, Cloudflare Pages); se descartó para esta entrega.

## 4. Carga de archivos maliciosos

**Qué podría pasar:** subir un `.html` o un `.exe` renombrado a `.png`, un PDF con JavaScript, un Excel con macros, un archivo enorme para llenar la base, o un nombre como `../../index.html` o `<img onerror=...>.pdf`.

**Lo que hice (todo en `subir_adjunto`, [migración 11](../supabase/migrations/20261205000011_auditoria_adjuntos.sql)):**
1. **Solo Administrador** sube; Aprobador y Administrador descargan; el Visualizador ni ve la lista.
2. **Lista blanca** en la tabla `tipos_adjunto`: PDF, PNG, JPG, XLSX y DOCX. La extensión se toma del final (`foto.png.exe` es `exe` → rechazado).
3. **Firma del contenido (bytes mágicos):** el inicio del archivo tiene que coincidir con el tipo (`%PDF`, `\x89PNG`, `\xFF\xD8\xFF`, `PK\x03\x04`). Un HTML renombrado a `.png` se rechaza. El MIME que manda el navegador se ignora: el tipo lo decide el servidor.
4. **Contenido activo:** PDF con `/JavaScript` o `/Launch` y Office con `vbaProject.bin` (macros) se rechazan.
5. **Tamaño:** máximo 2 MB (se corta antes de decodificar), no vacío, y máximo 5 archivos por cambio.
6. **Nombre seguro:** se quita la ruta y todo carácter fuera de letras, números, espacio y `._()-`; máximo 100 caracteres.
7. **Duplicados:** huella SHA-256; el mismo archivo no se adjunta dos veces al mismo cambio.
8. **Descarga segura:** el archivo nunca se abre dentro de la app; se descarga con el nombre limpio y el MIME de la lista blanca que fija el servidor. Cada descarga queda en la bitácora.

El navegador hace un primer filtro igual (`validarArchivo` en [logica.js](../js/logica.js)) solo para dar un mensaje rápido. Pruebas: 13 casos en [06_seguridad.sql](../supabase/tests/06_seguridad.sql), unitarias en [logica.test.js](../tests/unit/logica.test.js) y el recorrido en [seguridad.spec.mjs](../tests/e2e/seguridad.spec.mjs).

## 5. Secretos expuestos y falta de trazabilidad

**Qué podría pasar:** la clave `service_role` o la contraseña de la base terminan en el repositorio público; o alguien con un rol alto borra o cambia algo y no queda rastro.

**Lo que encontré:**
- En el repositorio (y en todo su historial de git) solo está la **clave pública** (`sb_publishable_...`), que está hecha para estar en el navegador: sin sesión no puede leer nada (amenaza 1). La `service_role` local de las pruebas solo existe dentro del runner de CI y [preparar.mjs](../tests/e2e/preparar.mjs) se niega a usarla contra algo que no sea `127.0.0.1`. `.gitignore` excluye `*.env`.
- `historial_cambios` registraba ediciones de cambios, pero **se borraba en cascada** al eliminar el cambio, no registraba cambios de rol, ni aprobaciones, ni catálogos, y nadie podía consultarlo desde la app.
- La configuración local de Auth aceptaba contraseñas de 6 caracteres, aunque la app pide 8.

**Lo que corregí:**
- **Bitácora de auditoría** (`auditoria`): triggers en `cambios`, `cambios_eliminados`, `perfiles` (roles y desactivaciones), `aprobaciones_semanales`, `areas`, `empleados`, `adjuntos`, `comentarios`, `cambio_etiquetas` y `consentimientos_privacidad`. Guarda quién (id, correo, rol), cuándo, desde qué IP, la acción y los datos antes y después (sin el binario de los archivos). Es **de solo agregar**: no tiene permisos de escritura por la API y un trigger rechaza `update`, `delete` y `truncate` incluso desde el SQL Editor. El Administrador la consulta en [Auditoria.html](../Auditoria.html).
- El pipeline revisa en cada push que no haya claves secretas (`sb_secret_`, JWT de `service_role`, llaves privadas) y que `npm audit` no tenga vulnerabilidades críticas; Dependabot revisa dependencias y acciones cada semana ([dependabot.yml](../.github/dependabot.yml)).
- `minimum_password_length = 8` y `password_requirements = letters_digits` en [supabase/config.jsonc](../supabase/config.jsonc). En producción hay que poner lo mismo en *Authentication → Sign In / Providers → Email* (ver *Pendientes*).

---

## Privacidad
- [privacidad.html](../privacidad.html) es pública y explica qué datos se guardan, para qué, quién los ve, cuánto tiempo y cómo pedir cambios.
- Crear cuenta exige marcar *Acepto la política de privacidad*; al iniciar sesión, quien no aceptó la versión vigente ve un aviso, y su aceptación queda en `consentimientos_privacidad` y en la bitácora.
- Minimización: `buscar_empleado` y las vistas no devuelven correos; la bitácora no guarda contenido de archivos.

## Dependencias
Solo hay una dependencia de desarrollo (`@playwright/test`); el sitio no carga ninguna librería externa. `npm audit` al 5 de diciembre de 2026: **0 vulnerabilidades**.

## Pendientes (configuración en paneles, no en el código)
- [ ] Supabase → *Authentication → Sign In / Providers → Email*: *Minimum password length* = 8 y *Password requirements* = letras y números; activar *Leaked password protection* si el plan lo permite.
- [ ] Ejecutar la migración 11 en el SQL Editor de producción.
- [ ] Comprobar en producción: `curl -I https://cfrancklin0501.github.io/ProyectoFinal-ChangePlannerTI/` (HSTS) y, en el navegador, que la consola no muestre bloqueos de la CSP.
