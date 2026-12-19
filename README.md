# ChangePlanner TI

Aplicación web para registrar qué persona realiza cambios en la infraestructura de TI de la empresa, con un resumen semanal para gerencia y aprobación posterior.

**App en producción:** https://cfrancklin0501.github.io/ProyectoFinal-ChangePlannerTI/

Cada cambio pasa por tres etapas: **Registrado → Aprobado en sesión → Ejecutado**.

Se instala como app (PWA) en el teléfono o la computadora: en Android/Chrome, menú **Instalar app**; en iPhone/Safari, **Compartir → Agregar a inicio**.

### URLs para la verificación
| Qué | URL |
|---|---|
| Inicio | https://cfrancklin0501.github.io/ProyectoFinal-ChangePlannerTI/ |
| Login | https://cfrancklin0501.github.io/ProyectoFinal-ChangePlannerTI/login.html |
| Ruta privada | https://cfrancklin0501.github.io/ProyectoFinal-ChangePlannerTI/Panel.html (solo Administrador) |
| Endpoint de salud (JSON) | https://xjyjouqvdwrzwsgtevkk.supabase.co/rest/v1/rpc/salud?apikey=sb_publishable_mKrreg_su8by8mJ2V9H7CQ_Yh_kpeiy |

La clave de la URL de salud es la **publishable** (pública por diseño, la misma que lleva `js/config.js`); la función solo devuelve el estado, nunca datos ([docs/operacion.md](docs/operacion.md)).

**Token de propiedad:** LEARN-CAP-9CCE709E

[![Pruebas](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/actions/workflows/pruebas.yml/badge.svg)](https://github.com/cfrancklin0501/ProyectoFinal-ChangePlannerTI/actions/workflows/pruebas.yml)

## Tecnologías
- HTML, CSS y JavaScript (sin frameworks).
- Supabase: PostgreSQL como base de datos y Supabase Auth para las cuentas, consumidos por su API REST.
- Pruebas: `node:test`, pgTAP y Playwright, en GitHub Actions ([estrategia](docs/pruebas.md)).

## Roles
| Rol | Puede |
|---|---|
| Visualizador (por defecto al registrarse) | Ver el tablero de bienvenida y el resumen semanal |
| Aprobador | Además, ver el detalle de los cambios y aprobar o rechazar la semana |
| Administrador | Registrar cambios, actualizar su etapa, editarlos y eliminarlos; gestionar usuarios y roles; agregar áreas y usuarios que ejecutan cambios |

Los permisos se verifican en el servidor. Detalle y cuentas de demostración en [docs/permisos.md](docs/permisos.md).

## Estructura
```
index.html                 Inicio: tablero gerencial animado (todos los roles)
Panel.html                 Panel de administración: métrica clave, embudo y reportes exportables (Administrador)
404.html, sin-conexion.html Página 404 propia y página sin conexión de la PWA
manifest.webmanifest, sw.js PWA: manifiesto y service worker (caché del sitio, sin datos)
robots.txt, sitemap.xml    Qué indexan los buscadores
salud.json                 Estado del sitio estático (la salud completa es la función salud())
login.html                 Iniciar sesión, crear cuenta, recuperar contraseña
restablecer.html           Nueva contraseña (enlace del correo de recuperación)
RegistrarCambio.html       Registrar cambio (Administrador)
CambiosRegistrados.html    Buscar y ver cambios; detalle con evidencias, comentarios y etiquetas
CambiosSemanal.html        MCI: tabla y gráfica de Estatus RFC por área (exportables como imagen)
Catalogos.html             Áreas que ejecutan cambios y usuarios que los ejecutan (Administrador)
Usuarios.html              Usuarios y roles (Administrador)
Auditoria.html             Bitácora de auditoría (Administrador)
privacidad.html            Política de privacidad (pública)
verificacion.txt           Token de propiedad
supabase/exportar-db.sql   Consulta que exporta la base real a docs/db-export.json
Estilos.css                Estilos compartidos
js/                        config.js, auth.js, api.js y un script por página
supabase/migrations/       Esquema versionado (ejecutar en orden)
supabase/tests/            Pruebas de integración (pgTAP): reglas del negocio y permisos
tests/unit/, tests/e2e/    Pruebas unitarias (node:test) y de extremo a extremo (Playwright)
.github/workflows/         Pipeline de CI: corre todas las pruebas en cada push y pull request
supabase/seed.sql          Datos de ejemplo para desarrollo
supabase/cuentas-demo.sql  Roles de las cuentas de demostración
docs/                      Documentación
```

## Puesta en marcha
1. En Supabase, abre **SQL Editor** y ejecuta en orden los archivos de `supabase/migrations/` (1 a 15).
2. (Solo desarrollo) Ejecuta `supabase/seed.sql` para cargar datos de ejemplo.
3. En **Authentication → URL Configuration** pon la URL pública del sitio en *Site URL* y agrega `https://TU-SITIO/login.html` y `https://TU-SITIO/restablecer.html` en *Redirect URLs*.
4. Crea las cuentas de demostración y ejecuta `supabase/cuentas-demo.sql`. Para tu propia cuenta, regístrate en la app y dale el rol Administrador desde el SQL Editor (está el ejemplo al final de ese archivo).
5. Copia la **URL del proyecto** y el identificador **publishable** del panel de Supabase en `js/config.js`. Ningún dato privado del proyecto va en el repositorio ([docs/seguridad.md](docs/seguridad.md), amenaza 5).
6. Publica en **GitHub Pages** (rama `main`, raíz) con *Enforce HTTPS*. Pages envía `Strict-Transport-Security`; la política de seguridad de contenido (CSP) va en un `<meta>` de cada página ([docs/seguridad.md](docs/seguridad.md)).
7. En Supabase → *Authentication → Sign In / Providers → Email* pon *Minimum password length* = 8 y *Password requirements* = letras y números (no es *Database → Policies*, que son las políticas RLS).

## Documentación
- **[Manual de usuario por rol](docs/manual.md)**
- [Visión del proyecto](docs/vision.md)
- [Mapa de historias](docs/mapa-historias.md) · [Backlog](docs/backlog-historias.md) · [Plan](docs/plan.md)
- [Modelo de datos](docs/modelo-datos.md)
- [Permisos](docs/permisos.md)
- [Seguridad: 5 amenazas revisadas](docs/seguridad.md) · [Esquema exportado (22 tablas)](docs/db-export.json)
- [Política de privacidad](privacidad.html)
- [Arquitectura](docs/arquitectura.md) · [Decisiones](docs/decisiones/)
- [Operación: rendimiento, monitoreo, registros, respaldos y despliegue](docs/operacion.md)
- [Estrategia de pruebas](docs/pruebas.md) · [Pruebas con usuarios](docs/pruebas-usuarios.md) · [Issues de la prueba](docs/issues-semana-5.md)
- Bitácoras: [semana 1](docs/bitacora/semana-1.md) · [semana 2](docs/bitacora/semana-2.md) · [semana 3](docs/bitacora/semana-3.md) · [semana 4](docs/bitacora/semana-4.md) · [semana 5](docs/bitacora/semana-5.md) · [semana 6](docs/bitacora/semana-6.md) · [semana 7](docs/bitacora/semana-7.md) · [semana 8](docs/bitacora/semana-8.md) · [semana 9](docs/bitacora/semana-9.md) · [semana 10](docs/bitacora/semana-10.md)
