-- Pruebas de integración · Modificar el registro de un cambio (migración 12, modificar_registro_cambio)
-- Desde «Registrar cambio» el Administrador consulta un cambio y corrige todos sus datos de registro.
begin;
select plan(16);

select pruebas.crear_usuario('admin.modif@changeplanner.test', 'Admin Modifica', 'Administrador') as admin_id \gset
select pruebas.crear_usuario('aprob.modif@changeplanner.test', 'Aprobador Modifica', 'Aprobador') as aprob_id \gset

-- Lunes de la semana pasada (la semilla la deja «por aprobar») y de hace dos semanas (aprobada)
select current_date - (extract(isodow from current_date)::int - 1) - 7 as lunes_pasado \gset

select pruebas.como(:'admin_id');
select pruebas.registrar('modif.original', :'lunes_pasado'::date) as id \gset

-- ---------------------------------------------------------------------
-- Corregir todos los campos
-- ---------------------------------------------------------------------
select lives_ok(
  format($$ select public.modificar_registro_cambio(%s, %L, 'M-7788', 'modif.corregido',
              (select id from public.areas where codigo = 'A02'), 'SOL-MOD-1', 'RFC-MOD-1',
              (select id from public.ambitos_rfc where nombre = 'Regional'), 'BI-MOD-1',
              'Actividad corregida desde Registrar cambio',
              (select id from public.clasificaciones where nombre = 'Estándar'), 'Observación corregida') $$,
         :id, (:'lunes_pasado'::date + 1)),
  'el Administrador modifica todos los datos del registro');

select results_eq(
  format($$ select fecha_ingreso, codigo_empleado, usuario, id_area, id_solicitud, rfc, rfc_ambito, id_rfc_bi,
                   actividad, clasificacion, observaciones
            from public.v_cambios_detalle where id = %s $$, :id),
  format($$ values (%L::date, 'M-7788'::text, 'modif.corregido'::text, 'A02'::text, 'SOL-MOD-1'::text, 'RFC-MOD-1'::text,
                    'Regional'::text, 'BI-MOD-1'::text, 'Actividad corregida desde Registrar cambio'::text,
                    'Estándar'::text, 'Observación corregida'::text) $$, (:'lunes_pasado'::date + 1)),
  'el detalle del cambio muestra los datos corregidos');

select is((select etapa from public.v_cambios_detalle where id = :id), 'Registrado',
  'modificar el registro no cambia la etapa');
-- La tabla empleados no se expone a la API: se revisa como mantenimiento
select pruebas.como_mantenimiento();
select is((select count(*)::int from public.empleados where usuario = 'modif.corregido' and codigo_empleado = 'M-7788'), 1,
  'un usuario nuevo se crea como empleado con su código, igual que al registrar');
select pruebas.como(:'admin_id');

select lives_ok(
  format($$ select public.modificar_registro_cambio(%s, %L, null, 'modif.corregido',
              (select id from public.areas where codigo = 'A02'), null, null, null, null,
              'Actividad corregida desde Registrar cambio',
              (select id from public.clasificaciones where nombre = 'Normal'), null) $$, :id, :'lunes_pasado'),
  'se pueden quitar la solicitud y el RFC');
select is((select rfc from public.v_cambios_detalle where id = :id), null, 'el RFC quedó vacío');

-- ---------------------------------------------------------------------
-- Reglas
-- ---------------------------------------------------------------------
select throws_ok(
  format($$ select public.modificar_registro_cambio(%s, %L, null, 'modif.corregido',
              (select id from public.areas where codigo = 'A02'), null, null, null, null, 'Corta',
              (select id from public.clasificaciones where nombre = 'Normal'), null) $$, :id, :'lunes_pasado'),
  'P0001', 'La actividad debe describirse con al menos 10 caracteres.', 'la actividad sigue pidiendo 10 caracteres');

select throws_ok(
  format($$ select public.modificar_registro_cambio(%s, %L, null, 'modif.corregido',
              (select id from public.areas where codigo = 'A02'), null, null, null, null,
              'Actividad corregida desde Registrar cambio',
              (select id from public.clasificaciones where nombre = 'Emergencia'), null) $$, :id, :'lunes_pasado'),
  'P0001', 'Este tipo de cambio requiere una justificación en Observaciones (mínimo 10 caracteres).',
  'una emergencia sigue pidiendo justificación');

select throws_ok(
  format($$ select public.modificar_registro_cambio(%s, %L, null, 'modif.corregido',
              (select id from public.areas where codigo = 'A02'), null, 'RFC-SIN-AMBITO', null, null,
              'Actividad corregida desde Registrar cambio',
              (select id from public.clasificaciones where nombre = 'Normal'), null) $$, :id, :'lunes_pasado'),
  'P0001', 'Indica si el RFC es Local o Regional.', 'un RFC sigue pidiendo si es Local o Regional');

select throws_ok(
  format($$ select public.modificar_registro_cambio(%s, %L, null, 'modif.corregido',
              (select id from public.areas where codigo = 'A02'), null, null, null, null,
              'Actividad corregida desde Registrar cambio',
              (select id from public.clasificaciones where nombre = 'Normal'), null) $$, :id, current_date + 1),
  'P0001', 'La fecha de ingreso no puede ser futura.', 'la fecha de ingreso no puede ser futura');

select throws_ok(
  format($$ select public.modificar_registro_cambio(%s, %L, null, 'modif.corregido',
              (select id from public.areas where codigo = 'A02'), null, null, null, null,
              'Actividad corregida desde Registrar cambio',
              (select id from public.clasificaciones where nombre = 'Normal'), null) $$, :id, (:'lunes_pasado'::date - 7)),
  'P0001', null, 'no se puede mover un cambio a una semana aprobada por gerencia');

-- Con fecha de sesión, la fecha de ingreso no puede quedar después de ella
select public.avanzar_etapa(:id, (:'lunes_pasado'::date + 2), true, null, null, null);
select throws_ok(
  format($$ select public.modificar_registro_cambio(%s, %L, null, 'modif.corregido',
              (select id from public.areas where codigo = 'A02'), null, null, null, null,
              'Actividad corregida desde Registrar cambio',
              (select id from public.clasificaciones where nombre = 'Normal'), null) $$, :id, (:'lunes_pasado'::date + 3)),
  'P0001', null, 'la fecha de ingreso no puede quedar después de la fecha de sesión');

-- Un área inactiva solo se acepta si es la que ya tenía el cambio
select pruebas.como_mantenimiento();
update public.areas set activa = false where codigo = 'A02';
select pruebas.como(:'admin_id');
select lives_ok(
  format($$ select public.modificar_registro_cambio(%s, %L, null, 'modif.corregido',
              (select id from public.areas where codigo = 'A02'), null, null, null, null,
              'Actividad corregida otra vez, área inactiva',
              (select id from public.clasificaciones where nombre = 'Normal'), null) $$, :id, :'lunes_pasado'),
  'se puede corregir un cambio que conserva su área aunque esté inactiva');
select id as otro_id, fecha_ingreso as otro_fecha
  from public.v_cambios_detalle where id_area <> 'A02' and estado <> 'Aprobado' order by id limit 1 \gset
select throws_ok(
  format($$ select public.modificar_registro_cambio(%s, %L, null, 'modif.corregido',
              (select id from public.areas where codigo = 'A02'), null, null, null, null,
              'Actividad corregida desde Registrar cambio',
              (select id from public.clasificaciones where nombre = 'Normal'), null) $$, :otro_id, :'otro_fecha'),
  'P0001', 'Selecciona un área válida.', 'no se puede pasar un cambio a un área inactiva');

-- Un cambio aprobado por gerencia no se modifica
select throws_ok(
  format($$ select public.modificar_registro_cambio(%s, current_date, null, 'alguien',
              (select id from public.areas where codigo = 'A01'), null, null, null, null,
              'Intento de modificar un cambio aprobado',
              (select id from public.clasificaciones where nombre = 'Normal'), null) $$,
         (select id from public.v_cambios_detalle where estado = 'Aprobado' limit 1)),
  'P0001', null, 'un cambio aprobado por gerencia no se puede modificar');

-- Solo el Administrador
select pruebas.como(:'aprob_id');
select throws_ok(
  format($$ select public.modificar_registro_cambio(%s, %L, null, 'modif.corregido',
              (select id from public.areas where codigo = 'A01'), null, null, null, null,
              'Intento del aprobador de modificar',
              (select id from public.clasificaciones where nombre = 'Normal'), null) $$, :id, :'lunes_pasado'),
  '42501', 'Tu rol (Aprobador) no tiene permiso para realizar esta acción.', 'el Aprobador no modifica cambios');

select * from finish();
rollback;
