-- Pruebas de integración · REGLAS DEL NEGOCIO (registro, etapas, aprobación semanal, auditoría)
-- Corren contra la base real con las 7 migraciones y la semilla aplicadas. Todo se deshace al final (rollback).
-- Se usa una semana de hace 5 semanas, que la semilla deja vacía.
begin;
select plan(26);

select pruebas.crear_usuario('admin.prueba@changeplanner.test', 'Admin de Prueba', 'Administrador') as admin_id \gset
select pruebas.crear_usuario('aprobador.prueba@changeplanner.test', 'Aprobador de Prueba', 'Aprobador') as aprob_id \gset
select (current_date - 35) as dia \gset
select extract(isoyear from date :'dia')::int as anio, extract(week from date :'dia')::int as sem \gset

-- ---------------------------------------------------------------------
-- 1. Registrar un cambio (etapa 1)
-- ---------------------------------------------------------------------
select pruebas.como(:'admin_id');

select throws_ok(
  $$ select public.registrar_cambio(current_date, null, 'qa_usuario', (select id from areas where codigo='A01'), null, null, null, null,
       'corta', (select id from clasificaciones where nombre='Normal'), (select id from resultados_cambio where nombre='Pendiente'), false, false, null) $$,
  'P0001', 'La actividad debe describirse con al menos 10 caracteres.',
  'la actividad exige al menos 10 caracteres');

select throws_ok(
  $$ select pruebas.registrar('qa_usuario', current_date + 1) $$,
  'P0001', 'La fecha de ingreso no puede ser futura.',
  'no se registran cambios con fecha futura');

select throws_ok(
  $$ select pruebas.registrar('qa_usuario', current_date, 'Emergencia', 'corta') $$,
  'P0001', 'Este tipo de cambio requiere una justificación en Observaciones (mínimo 10 caracteres).',
  'un cambio de emergencia exige justificación');

select lives_ok(
  $$ select pruebas.registrar('qa_usuario', current_date, 'Emergencia', 'Caída del enlace principal de la sede') $$,
  'un cambio de emergencia con justificación se registra');

select throws_ok(
  $$ select public.registrar_cambio(current_date, null, 'qa_usuario', (select id from areas where codigo='A01'), null, null, null, null,
       'Actividad suficientemente larga', (select id from clasificaciones where nombre='Normal'),
       (select id from resultados_cambio where nombre='Exitoso'), true, true, null) $$,
  'P0001', 'Al registrar un cambio el resultado queda Pendiente. El resultado se documenta en la etapa 3 (Ejecutado).',
  'por la API no se puede registrar un cambio ya ejecutado');

select pruebas.registrar('qa_usuario', date :'dia') as c1 \gset

-- Lecturas directas de tablas: como mantenimiento (por la API no hay acceso a las tablas)
select pruebas.como_mantenimiento();

select results_eq(
  format($$ select etapa, (select nombre from resultados_cambio r where r.id = resultado_id), confirmacion, firmadas, estado
            from cambios where id = %s $$, :c1),
  $$ values ('Registrado'::text, 'Pendiente'::text, false, false, 'Por aprobar'::text) $$,
  'un cambio nuevo queda Registrado, Pendiente, sin confirmación ni firmas y Por aprobar');

select is(
  (select semana_id from cambios where id = :c1),
  (select id from semanas where anio = :anio and semana = :sem),
  'el cambio se asigna a la semana ISO de su fecha de ingreso');

select is(
  (select ejecutado_por from historial_cambios where cambio_id = :c1 and accion = 'INSERT'),
  'admin.prueba@changeplanner.test',
  'el historial guarda el correo de quien registró el cambio');

select pruebas.como(:'admin_id');

-- Código de empleado: no puede cambiar de dueño
select lives_ok(
  $$ select public.registrar_cambio(current_date, 'QA-1', 'qa_codigo', (select id from areas where codigo='A02'), null, null, null, null,
       'Cambio con código de empleado', (select id from clasificaciones where nombre='Normal'), (select id from resultados_cambio where nombre='Pendiente'), false, false, null) $$,
  'el empleado nuevo se crea con su código');
select throws_ok(
  $$ select public.registrar_cambio(current_date, 'QA-1', 'otro_usuario', (select id from areas where codigo='A02'), null, null, null, null,
       'Cambio con código ajeno', (select id from clasificaciones where nombre='Normal'), (select id from resultados_cambio where nombre='Pendiente'), false, false, null) $$,
  'P0001', 'El código de empleado QA-1 ya pertenece a otro usuario.',
  'un código de empleado no se puede reutilizar para otro usuario');

-- ---------------------------------------------------------------------
-- 2. Etapas: Registrado → Aprobado en sesión → Ejecutado
-- ---------------------------------------------------------------------
select throws_ok(
  format($$ select public.avanzar_etapa(%s, date '%s' - 1, true, null, null, null) $$, :c1, :'dia'),
  'P0001', null, 'la fecha de sesión no puede ser anterior a la fecha de ingreso');

select is(
  public.avanzar_etapa(:c1, date :'dia' + 1, true, null, null, null),
  'Aprobado en sesión', 'etapa 1 → 2 con fecha de sesión');

select throws_ok(
  format($$ select public.avanzar_etapa(%s, date '%s' + 2, null, (select id from resultados_cambio where nombre='Pendiente'), true, null) $$, :c1, :'dia'),
  'P0001', 'Indica el resultado de la ejecución: Exitoso, Fallido o Revertido.',
  'para ejecutar hace falta un resultado final');

select throws_ok(
  format($$ select public.avanzar_etapa(%s, date '%s' + 2, null, (select id from resultados_cambio where nombre='Fallido'), true, null) $$, :c1, :'dia'),
  'P0001', 'Si el cambio fue fallido explica qué pasó en Observaciones (mínimo 10 caracteres).',
  'un resultado Fallido exige explicar qué pasó');

select is(
  public.avanzar_etapa(:c1, date :'dia' + 2, null, (select id from resultados_cambio where nombre='Exitoso'), true, null),
  'Ejecutado', 'etapa 2 → 3 con resultado Exitoso');

select throws_ok(
  format($$ select public.avanzar_etapa(%s, current_date, null, null, null, null) $$, :c1),
  'P0001', format('El cambio #%s ya está en la última etapa (Ejecutado).', :c1),
  'no se avanza más allá de Ejecutado');

-- ---------------------------------------------------------------------
-- 3. Aprobación semanal (Aprobador)
-- ---------------------------------------------------------------------
-- c2 queda sin ejecutar (etapa 1)
select pruebas.registrar('qa_usuario', date :'dia') as c2 \gset

select pruebas.como(:'aprob_id');

select throws_ok(
  format($$ select public.aprobar_semana(%s, %s, 'Aprobada', 'Aprobador de Prueba', current_date, null) $$, :anio, :sem),
  'P0001', 'No se puede aprobar todavía: 1 de 2 cambios de la semana aún no están ejecutados (etapa 1 o 2).',
  'no se aprueba una semana con cambios sin ejecutar');

select throws_ok(
  format($$ select public.aprobar_semana(%s, %s, 'Rechazada', 'Aprobador de Prueba', current_date, 'no') $$, :anio, :sem),
  'P0001', 'Para rechazar una semana debes escribir un comentario (mínimo 5 caracteres).',
  'rechazar exige un comentario');

select throws_ok(
  format($$ select public.aprobar_semana(%s, %s, 'Aprobada', 'Otra Persona', current_date, null) $$, :anio, :sem),
  'P0001', 'Solo puedes registrar la decisión con tu propio usuario (Aprobador de Prueba).',
  'solo se aprueba con el propio usuario');

select throws_ok(
  format($$ select public.aprobar_semana(%s, %s, 'Aprobada', 'Aprobador de Prueba', current_date + 1, null) $$, :anio, :sem),
  'P0001', 'La fecha de aprobación no puede ser futura.',
  'la fecha de aprobación no puede ser futura');

-- El administrador elimina el cambio pendiente para que la semana quede completa
select pruebas.como(:'admin_id');
select lives_ok(format($$ select public.eliminar_cambio(%s, 'Duplicado en la prueba') $$, :c2), 'se elimina un cambio no aprobado con motivo');
select pruebas.como_mantenimiento();
select is((select motivo from cambios_eliminados where cambio_id = :c2), 'Duplicado en la prueba', 'el cambio eliminado queda copiado con su motivo');

select pruebas.como(:'aprob_id');
select lives_ok(
  format($$ select public.aprobar_semana(%s, %s, 'Aprobada', 'aprobador de prueba', current_date, null) $$, :anio, :sem),
  'con todos los cambios ejecutados la semana se aprueba');

-- ---------------------------------------------------------------------
-- 4. Una semana aprobada queda cerrada
-- ---------------------------------------------------------------------
select pruebas.como(:'admin_id');

select throws_ok(
  format($$ select pruebas.registrar('qa_usuario', date '%s') $$, :'dia'),
  'P0001', format('La semana %s de %s ya fue aprobada por gerencia; no se pueden registrar más cambios en ella.', :sem, :anio),
  'no se registran cambios en una semana aprobada');

select throws_ok(
  format($$ select public.actualizar_cambio(%s, 'Intento de editar un cambio aprobado', (select id from clasificaciones where nombre='Normal'),
            (select id from resultados_cambio where nombre='Exitoso'), true, true, null) $$, :c1),
  'P0001', 'Un cambio aprobado por gerencia no se puede modificar.',
  'un cambio aprobado no se edita');

select throws_ok(
  format($$ select public.eliminar_cambio(%s, 'Intento de borrar') $$, :c1),
  'P0001', 'Un cambio aprobado por gerencia no se puede eliminar.',
  'un cambio aprobado no se elimina');

select * from finish();
rollback;
