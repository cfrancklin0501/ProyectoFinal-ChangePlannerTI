# 0005 · Los cambios se importan desde Excel leyendo el archivo en el navegador

- **Estado:** Aceptada
- **Fecha:** 2026-12-11 (semana 9)
- **Relacionado:** `js/lector-excel.js`, `js/importar.js`, `prepararImportacion()` en `js/logica.js`, `tests/unit/importar.test.js`

## Contexto
- El equipo de Seguridad TI lleva el histórico de cambios en hojas de Excel y necesita cargarlo sin escribir cada cambio a mano en *Registrar cambio*.
- La CSP solo permite scripts propios (`script-src 'self'`): no se puede cargar una librería de Excel desde un CDN, y el proyecto no usa empaquetador (decisión [0001](0001-sitio-estatico-con-supabase.md)).
- Las reglas de un cambio (área activa, justificación de emergencias, ámbito del RFC, fechas, resultado) ya viven en `registrar_cambio` y `avanzar_etapa`, y las etapas las controla el servidor (decisión [0003](0003-etapas-del-cambio-en-el-servidor.md)).

## Decisión
- El archivo (.xlsx o .csv, máximo 5 MB y 1 000 filas) se lee **en el navegador** con un lector propio: índice del ZIP, `DecompressionStream("deflate-raw")` y `DOMParser`. Solo se leen valores; se rechazan `.xlsm`/`.xls` y libros con macros.
- Antes de enviar nada se muestra una **vista previa** fila por fila con las mismas reglas que la base (`prepararImportacion`), y las filas con problemas no se importan.
- Al confirmar, cada fila válida llama a `registrar_cambio` y, si trae fecha de sesión o de ejecución, a `avanzar_etapa` una o dos veces. No hay función nueva en la base: la validación, el rol Administrador y la auditoría siguen donde ya estaban.

## Alternativas consideradas
- **Librería de Excel (SheetJS u otra) copiada al repositorio:** cientos de KB de código ajeno que habría que mantener y revisar por seguridad, para leer solo una hoja.
- **Función `importar_cambios(jsonb)` en SQL, todo en una transacción:** todo o nada es más limpio, pero exige migración, duplicaría las reglas de `registrar_cambio` y un solo error frenaría el lote entero. Se puede adoptar si los lotes crecen.
- **Solo CSV:** más simple, pero el usuario tendría que convertir cada archivo y Excel en español guarda con «;» y fechas como texto. Se acepta CSV además del .xlsx.

## Consecuencias
- ✅ Sin dependencias nuevas ni cambios en la base; la CSP no cambia.
- ✅ Cada fila importada pasa por las mismas validaciones y queda en la bitácora de auditoría igual que un cambio registrado a mano.
- ✅ La lógica de columnas, fechas y reglas es pura y tiene pruebas unitarias.
- ⚠️ No es transaccional: si una fila se crea pero no puede avanzar de etapa, queda registrada y el resultado lo informa («se creó el cambio #N pero no avanzó de etapa») para corregirla a mano.
- ⚠️ Se lee solo la primera hoja del libro y se necesita un navegador con `DecompressionStream` (Chrome/Edge 80+, Firefox 113+, Safari 16.4+); si no lo hay, el mensaje pide guardar como CSV.
