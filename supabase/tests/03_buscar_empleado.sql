-- Pruebas de integración · H3: buscar_empleado (completar usuario y área desde el código de empleado)
begin;
select plan(9);

select pruebas.crear_usuario('admin.prueba@changeplanner.test', 'Admin de Prueba', 'Administrador') as admin_id \gset
select pruebas.crear_usuario('aprobador.prueba@changeplanner.test', 'Aprobador de Prueba', 'Aprobador') as aprob_id \gset
select pruebas.crear_usuario('visual.prueba@changeplanner.test', 'Visual de Prueba', 'Visualizador') as vis_id \gset
-- Un empleado dado de baja no debe autocompletarse
update empleados set activo = false where codigo_empleado = 'E1008';

select pruebas.como(:'admin_id');

select results_eq(
  $$ select usuario, id_area, area, area_activa from public.buscar_empleado('E1001') $$,
  $$ values ('mrivera'::text, 'A01'::text, 'Redes y Comunicaciones'::text, true) $$,
  'un código existente devuelve el usuario y el área del empleado');

select results_eq(
  $$ select codigo_empleado, usuario from public.buscar_empleado('  e1002 ') $$,
  $$ values ('E1002'::text, 'jcastillo'::text) $$,
  'ignora mayúsculas y espacios, y devuelve el código tal como está guardado');

select is_empty($$ select * from public.buscar_empleado('NO-EXISTE') $$, 'un código que no existe no devuelve filas');
select is_empty($$ select * from public.buscar_empleado('') $$, 'un código vacío no devuelve filas');
select is_empty($$ select * from public.buscar_empleado('E1008') $$, 'un empleado inactivo no se autocompleta');

select is(
  (select count(*)::int from information_schema.columns
    where table_schema = 'public' and table_name = 'empleados' and column_name = 'correo'
      and has_column_privilege('authenticated', 'public.empleados', 'correo', 'select')),
  0, 'la tabla empleados (con correos) sigue cerrada a los usuarios de la API');

select pruebas.como(:'aprob_id');
select throws_ok($$ select * from public.buscar_empleado('E1001') $$, '42501',
  'Tu rol (Aprobador) no tiene permiso para realizar esta acción.', 'el Aprobador no consulta empleados');

select pruebas.como(:'vis_id');
select throws_ok($$ select * from public.buscar_empleado('E1001') $$, '42501',
  'Tu rol (Visualizador) no tiene permiso para realizar esta acción.', 'el Visualizador no consulta empleados');

select pruebas.como_anonimo();
select throws_ok($$ select * from public.buscar_empleado('E1001') $$, '42501', null, 'sin sesión no se consultan empleados');

select * from finish();
rollback;
