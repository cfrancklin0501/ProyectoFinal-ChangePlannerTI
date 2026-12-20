# Manual de usuario · ChangePlanner TI

ChangePlanner TI registra **quién hace cada cambio en la infraestructura de TI**, en qué etapa va y cómo terminó, y le da a gerencia un resumen semanal (MCI) para revisarlo.

**Dirección de la app:** https://cfrancklin0501.github.io/ProyectoFinal-ChangePlannerTI/

Este manual está organizado **por rol**: lee primero la parte común y luego la de tu rol. Lo que cada rol puede hacer lo comprueba el servidor, no solo el menú; si algo no aparece en tu menú es porque tu rol no lo permite.

| Rol | Quién lo tiene | Pantallas que ve |
|---|---|---|
| **Visualizador** | Toda persona que crea su cuenta sola | Inicio · MCI |
| **Aprobador** | Gerencia (lo asigna un Administrador) | Inicio · Cambios registrados (lectura) · MCI |
| **Administrador** | Responsables de TI (lo asigna otro Administrador) | Todas: Inicio · Registrar cambio · Cambios registrados · MCI · Áreas y ejecutores · Usuarios · Auditoría · Panel |
| **Usuario local** | Cuentas que crea un Administrador con nombre de usuario | Solo las pantallas que el Administrador le marcó |

---

## 1. Para todos

### 1.1 Crear una cuenta
1. Abre la app y elige la pestaña **Crear cuenta**.
2. Escribe tu **nombre completo**, tu **correo corporativo** y una **contraseña** (dos veces).
3. Confirma tu correo con el enlace que te llega.
4. Tu cuenta empieza como **Visualizador**. Si necesitas más permisos, pídeselo a un Administrador.

### 1.2 Iniciar sesión
1. En **Iniciar sesión** escribe tu correo (o tu nombre de usuario si tienes una cuenta local) y tu contraseña.
2. La primera vez se abre la **Política de privacidad**: léela y acéptala para continuar.
3. Entras a la primera pantalla que te permite tu rol (normalmente **Inicio**).

### 1.3 Olvidé mi contraseña
1. En la pantalla de inicio de sesión toca **¿Olvidaste tu contraseña?**.
2. Escribe tu correo corporativo y toca **Enviar enlace**.
3. Abre el enlace del correo, escribe la contraseña nueva dos veces y toca **Guardar contraseña**.

Las cuentas locales no tienen correo: si olvidas tu contraseña, pídele a un Administrador que te asigne una nueva.

### 1.4 La cabecera
- **Menú:** solo muestra las pantallas que puedes usar.
- **Campana:** avisos según tu rol, como tarjetas de notificación. Cada una dice qué pasa, cuándo y, si toca, cuántos cambios agrupa; al tocarla te lleva a la pantalla correspondiente. Abajo puede aparecer **«¿Recibir notificaciones de ChangePlanner TI en este dispositivo?»**: con **Activar** los avisos salen también como notificación del sistema (una vez al día por aviso); con **Ahora no** no se vuelve a preguntar en ese equipo.
- **Botón de cuenta (tus iniciales):** modo noche o día y **Cerrar sesión**.

### 1.5 Cierre de sesión por inactividad
Si no usas la app durante **50 minutos**, aparece un aviso para seguir conectado. Si no respondes, la sesión se cierra a la **hora** y, al volver a entrar, regresas a la misma página.

### 1.6 Sin conexión
Si se cae internet, aparece un aviso con pasos para resolverlo y la app se reconecta sola cuando vuelve la conexión. Los datos de los cambios **no** se guardan en el teléfono: hace falta conexión para verlos.

### 1.7 Instalar la app en el teléfono o la computadora
- **iPhone (Safari):** botón *Compartir* → **Agregar a pantalla de inicio**.
- **Android o computadora (Chrome / Edge):** menú del navegador → **Instalar app**.

Se abre a pantalla completa, con su propio ícono.

---

## 2. Visualizador

### 2.1 Inicio (tablero)
Resumen de los cambios para entender la actividad de TI de un vistazo.
1. Elige el periodo con **Desde / Hasta** o con los atajos **Este mes**, **Este año** o **Todo**. Si quieres, filtra por **Área**.
2. Revisa los indicadores de arriba: total de cambios, ejecutados, exitosos, fallidos, revertidos y pendientes.
3. Debajo están:
   - **Calendario de cambios:** cuántos cambios hubo cada día; cambia de mes con ‹ y ›.
   - **Cambios por semana:** la tendencia.
   - **Cambios por área y resultado**, **Por clasificación** y **Avance de aprobación**.
   - **Tabla dinámica:** los mismos datos en tabla; con **Columnas** eliges qué mostrar.

### 2.2 MCI (Estatus RFC por área)
1. Elige el periodo con **Desde / Hasta** o los atajos **Esta semana**, **Semana anterior** o **Este mes**.
2. La **tabla dinámica** cruza cada área con el estatus de sus RFC y la **gráfica** muestra lo mismo.
3. Con **Exportar imagen** descargas la tabla o la gráfica como imagen para pegarla en una presentación.

---

## 3. Aprobador

Tienes todo lo del Visualizador y además:

### 3.1 Cambios registrados (solo lectura)
1. Por defecto ves los cambios de la **semana actual**. Para buscar otros:
   - Escribe parte del **código** (RFC, ID de solicitud o ID-RFC-BI) o del **usuario** y toca **Buscar**.
   - Filtra por **Área**, **Etapa** o **Semana**; con ‹ › pasas de semana y con **Todas las semanas** quitas ese filtro.
   - Cada filtro aplicado sale como una etiqueta: quítalo con su **×** o con **Limpiar filtros**.
2. Con el botón de la izquierda de cada fila se abre la **ficha completa** del cambio.
3. En el detalle del cambio puedes **descargar las evidencias** (PDF, imágenes, Excel o Word) y **comentar**.
4. **Columnas** agrega más datos a la tabla (se recuerda en tu navegador) y **Cómoda / Compacta** cambia la densidad.
5. **Exportar a Excel** descarga un archivo `.xlsx` con los cambios que estás viendo (con los filtros aplicados) y **todas** sus columnas. El nombre del archivo lleva la fecha y, si filtraste una semana, el número de semana.

### 3.2 Aprobación semanal
La campana te avisa cuando una **semana ya terminó y tiene cambios por aprobar**. La regla del sistema:
- Solo un Aprobador puede aprobar o rechazar una semana, y siempre con su propio usuario.
- Para **aprobar**, todos los cambios de la semana deben estar en la etapa **Ejecutado**.
- El Administrador **no** puede aprobar (separación de funciones: quien registra no aprueba).
- Una vez aprobada la semana, sus cambios ya no se pueden editar ni eliminar.

Cómo decidir una semana:
1. Abre **MCI** y baja a la tarjeta **Aprobación semanal**. Ahí están las últimas 8 semanas con cambios: días, total de cambios, cuántos están **sin ejecutar**, el **estado** (*Abierta*, *Aprobada* o *Rechazada*) y la última decisión.
2. Toca **Aprobar** o **Rechazar** en la fila de la semana.
   - **Aprobar** está gris si quedan cambios sin ejecutar o si la semana ya está aprobada; al pasar el puntero se ve el motivo.
   - **Rechazar** está disponible mientras la semana no esté aprobada. Una semana rechazada se puede volver a decidir.
3. Revisa la **fecha de la decisión** (hoy por defecto; no puede ser futura) y escribe **comentarios**: son obligatorios para rechazar (mínimo 5 caracteres).
4. Toca **Confirmar aprobación** o **Confirmar rechazo**. La decisión queda con tu nombre y la tabla se actualiza.

El Administrador ve la misma tarjeta sin los botones; el Visualizador no la ve.

---

## 4. Administrador

Tienes todo lo del Aprobador (salvo aprobar semanas) y además:

### 4.1 Registrar un cambio
1. Abre **Registrar cambio**.
2. En **Datos del solicitante**:
   - Escribe la **fecha de ingreso** (no puede ser futura; si es feriado, la app te avisa).
   - Escribe el **código de empleado**: se completan solos el usuario, el área y el ID de área. Si el empleado no existe, escribe sus datos y se crea al guardar.
3. En **Datos del cambio**:
   - Escribe el **ID de solicitud**, el **RFC**, si es **RFC local o regional** y el **ID-RFC-BI**.
   - Elige la **Clasificación** (las emergencias piden justificación en *Observaciones*) y el **Estatus RFC**, y describe la **Actividad**.
4. Toca **Registrar cambio**. Queda en la etapa **1 · Registrado** con resultado *Pendiente*.

**Consultar o corregir uno ya ingresado:** en **Buscar un cambio ingresado** escribe el número (#), el código o el usuario y toca **Consultar**. El formulario se llena con ese cambio y ahí lo corriges. Con **Cancelar y registrar uno nuevo** vuelves al formulario vacío.

### 4.2 Avanzar la etapa de un cambio
Las etapas son **1 Registrado → 2 Aprobado en sesión → 3 Ejecutado** y no se pueden saltar.
1. En **Cambios registrados** toca la acción de etapa de la fila.
2. Para **Aprobado en sesión** indica la fecha de la sesión.
3. Para **Ejecutado** indica la fecha de ejecución y el **resultado**: *Exitoso*, *Fallido* o *Revertido*. Los resultados *Fallido* y *Revertido* piden observaciones.
4. Toca **Guardar etapa**.

### 4.3 Editar o eliminar un cambio
- **Editar** (ícono de lápiz): corrige los datos y toca **Guardar cambios**.
- **Eliminar** (ícono de papelera): escribe el motivo y confirma. El cambio queda copiado con su motivo y tu usuario.
- Los cambios de una semana **ya aprobada** por gerencia no se pueden editar ni eliminar.

### 4.4 Evidencias y etiquetas
En el detalle de cada cambio puedes:
- **Subir archivos**: PDF, PNG, JPG, XLSX o DOCX, de hasta 2 MB cada uno.
- Quitarlos.
- Ponerle **etiquetas** y tocar **Guardar etiquetas**.

### 4.5 Importar cambios desde Excel
1. En **Cambios registrados** toca **Importar desde Excel**.
2. Arrastra o elige un archivo `.xlsx` o `.csv` (máximo 5 MB y 1 000 filas). Si no tienes el formato, usa **Descargar plantilla**.
3. Revisa la **vista previa**: cada fila dice si está bien o qué le falta. Con **Solo con problemas** ves solo las filas que fallan.
4. Toca **Importar**. Las filas válidas se registran y, si traen fechas de sesión o ejecución, avanzan de etapa. Las filas con problemas no se importan: corrígelas en el archivo y vuelve a importarlas.

### 4.6 Exportar a Excel
Igual que el Aprobador (sección 3.1): **Exportar a Excel** descarga los cambios filtrados en un `.xlsx`, con encabezado fijo y autofiltro. Las fechas quedan como fechas de Excel y los textos nunca se ejecutan como fórmulas.

### 4.7 Áreas y ejecutores
- **Nueva área:** escribe la nomenclatura (ID de área), el nombre y el estado, y toca **Agregar área**. Las áreas inactivas ya no aparecen al registrar cambios.
- **Nuevo usuario que ejecuta cambios:** escribe el usuario de cambio, el nombre, el área, el cargo, el grupo y el estado, y toca **Agregar usuario**. Usa **Buscar** para encontrarlo en la lista.

### 4.8 Usuarios y roles
- **Crear usuario (con correo):**
  1. Escribe el nombre completo, el correo, una contraseña temporal y el **rol**.
  2. Toca **Crear usuario**.
- **Crear usuario local:**
  1. Escribe el nombre de usuario, el nombre completo, una contraseña y el estado.
  2. Marca las **pantallas** a las que tendrá acceso (con **Marcar todas** o **Quitar todas** vas más rápido). Dentro de cada pantalla marcada puede hacer todo lo que hace un Administrador; aprobar semanas es una casilla aparte.
  3. Toca **Crear usuario local**.
- **Editar usuario:** cambia el nombre, el rol o el estado (activo o inactivo). Con **Enviar enlace** le mandas un correo para que cree una contraseña nueva.
- **Reglas de seguridad:**
  - No puedes quitarte tu propio rol, desactivarte ni eliminarte.
  - Siempre debe quedar al menos un Administrador activo.

### 4.9 Bitácora de auditoría
Muestra quién hizo qué y cuándo: altas, ediciones, eliminaciones, descargas y cambios de rol, con los datos de antes y después.
1. Filtra por **Qué** (tabla), **Acción**, **Usuario (correo)** y el rango de fechas **Desde / Hasta**.
2. Toca **Buscar**.

La bitácora no se puede modificar ni borrar, ni siquiera un Administrador.

### 4.10 Panel de administración
1. Elige el periodo con **Desde / Hasta** o con **Este mes**, **Últimos 90 días** o **Este año**.
2. Revisa:
   - La métrica clave, la **tasa de éxito**: cambios *Exitosos* entre los cambios ejecutados con resultado final.
   - El **embudo principal**: Registrado → Aprobado en sesión → Ejecutado → Exitoso.
   - Los **resultados por área** y los **próximos feriados**.
3. En **Exportar reporte** tienes **Descargar CSV (Excel)** o **Imprimir o guardar PDF**.

---

## 5. Usuario local
Entras con el **nombre de usuario** que te dio el Administrador, no con un correo, en la misma pantalla de inicio de sesión. Tu menú muestra **solo las pantallas que te marcaron**, y en cada una funcionas como está descrito arriba para el Administrador. Si necesitas otra pantalla o una contraseña nueva, pídeselo a un Administrador.

---

## 6. Preguntas frecuentes

| Problema | Qué hacer |
|---|---|
| «Sin permiso» al abrir una página | Tu rol no la incluye. Pide el cambio de rol a un Administrador. |
| No llega el correo de confirmación o de recuperación | Revisa la carpeta de spam; el enlace vence en poco tiempo, así que pide uno nuevo si pasó mucho. |
| No puedo editar un cambio | Su semana ya fue aprobada por gerencia. |
| No puedo pasar un cambio a *Ejecutado* | Primero debe estar en *Aprobado en sesión*; las etapas no se saltan. |
| El botón **Exportar a Excel** está gris | La búsqueda no devolvió cambios; ajusta los filtros. |
| La importación rechaza filas | La vista previa dice por qué: área inactiva, falta la justificación de una emergencia, fecha futura, etc. |
| La campana no muestra notificaciones del sistema | En el panel de la campana toca **Activar**. Si antes elegiste *Bloquear*, actívalas en la configuración del navegador o del teléfono. |

Más detalle técnico: [permisos](permisos.md) · [operación](operacion.md) · [seguridad](seguridad.md).
