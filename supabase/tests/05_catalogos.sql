-- Pruebas de integración · Áreas y ejecutores administrados desde el portal (migración 10, pedido del cliente)
begin;
select plan(20);

select pruebas.crear_usuario('admin.prueba@changeplanner.test', 'Admin de Prueba', 'Administrador') as admin_id \gset
select pruebas.crear_usuario('aprobador.prueba@changeplanner.test', 'Aprobador de Prueba', 'Aprobador') as aprob_id \gset

select pruebas.como(:'admin_id');

-- ---------------------------------------------------------------------
-- Áreas
-- ---------------------------------------------------------------------
select public.admin_guardar_area(null, ' qa-ti ', '  Área   de Prueba ', true) as area_id \gset

select results_eq(
  format($$ select codigo, nombre, activa from public.areas where id = %s $$, :area_id),
  $$ values ('QA-TI'::text, 'Área de Prueba'::text, true) $$,
  'el Administrador crea un área: nomenclatura en mayúsculas y nombre sin espacios de más');

select ok(exists (select 1 from public.areas where activa and codigo = 'QA-TI'),
  'el área nueva aparece entre las activas (las que se eligen al registrar)');

select throws_ok($$ select public.admin_guardar_area(null, 'qa-ti', 'Otra Área', true) $$,
  'P0001', 'Ya existe un área con la nomenclatura QA-TI.', 'la nomenclatura no se repite');
select throws_ok($$ select public.admin_guardar_area(null, 'OTRA', 'área de prueba', true) $$,
  'P0001', 'Ya existe un área llamada área de prueba.', 'el nombre del área no se repite (sin importar mayúsculas)');
select throws_ok($$ select public.admin_guardar_area(null, 'SEG.TI', 'Seguridad punto', true) $$,
  'P0001', 'La nomenclatura debe tener de 2 a 15 letras o números, sin espacios (ejemplo: SEGTI).',
  'la nomenclatura solo acepta letras, números, guion y guion bajo');
select throws_ok($$ select public.admin_guardar_area(null, 'XY', 'TI', true) $$,
  'P0001', 'El nombre del área debe tener entre 3 y 80 caracteres.', 'el nombre del área tiene al menos 3 caracteres');

select lives_ok(format($$ select public.admin_guardar_area(%s, 'SEGTI2', 'Área de Prueba', true) $$, :area_id),
  'se edita la nomenclatura de un área conservando su nombre');

-- ---------------------------------------------------------------------
-- Ejecutores (estructura del Excel del cliente)
-- ---------------------------------------------------------------------
select public.admin_guardar_ejecutor(null, ' 61166 ', 'Josue  Castillo', :area_id, 'Oficial de Seguridad TI', 'chehn03', true) as ej_id \gset

select results_eq(
  format($$ select usuario_cambio, nombre, nomenclatura, cargo, grupo, activo from public.v_ejecutores where id = %s $$, :ej_id),
  $$ values ('61166'::text, 'Josue Castillo'::text, 'SEGTI2'::text, 'Oficial de Seguridad TI'::text, 'CHEHN03'::text, true) $$,
  'el Administrador agrega un ejecutor con usuario de cambio, nombre, área, cargo, grupo y estado');

select results_eq(
  $$ select usuario, area from public.buscar_empleado('61166') $$,
  $$ values ('Josue Castillo'::text, 'Área de Prueba'::text) $$,
  'su usuario de cambio autocompleta nombre y área al registrar un cambio');

select throws_ok(format($$ select public.admin_guardar_ejecutor(null, '61166', 'Otra Persona', %s, null, null, true) $$, :area_id),
  'P0001', 'Ya existe un ejecutor con el usuario de cambio 61166.', 'el usuario de cambio no se repite');
select throws_ok(format($$ select public.admin_guardar_ejecutor(null, '70000', 'josue castillo', %s, null, null, true) $$, :area_id),
  'P0001', 'Ya existe un ejecutor llamado josue castillo. Agrega un segundo apellido para distinguirlo.',
  'el nombre del ejecutor no se repite');
select throws_ok($$ select public.admin_guardar_ejecutor(null, '', 'Sin Código', 1, null, null, true) $$,
  'P0001', 'El usuario de cambio (código del empleado) es obligatorio, máximo 30 caracteres.', 'el usuario de cambio es obligatorio');
select throws_ok($$ select public.admin_guardar_ejecutor(null, '70001', 'Sin Área', -1, null, null, true) $$,
  'P0001', 'Selecciona un área válida.', 'el área debe existir');

select lives_ok(format($$ select public.admin_guardar_ejecutor(%s, '61166', 'Josue Castillo', %s, 'Oficial de Seguridad TI', 'CHEHN03', false) $$, :ej_id, :area_id),
  'se desactiva un ejecutor');
select is_empty($$ select * from public.buscar_empleado('61166') $$, 'un ejecutor inactivo ya no se autocompleta');

-- Un cambio registrado con el ejecutor queda en su área; desactivar el área impide registrar nuevos en ella
select lives_ok(format($$ select public.admin_guardar_ejecutor(%s, '61166', 'Josue Castillo', %s, null, null, true) $$, :ej_id, :area_id),
  'se reactiva el ejecutor');
select lives_ok(format($$ select public.admin_guardar_area(%s, 'SEGTI2', 'Área de Prueba', false) $$, :area_id), 'se desactiva el área');
select throws_ok(
  format($$ select public.registrar_cambio(current_date, '61166', 'Josue Castillo', %s, null, null, null, null,
            'Cambio en un área desactivada', (select id from clasificaciones where nombre='Normal'),
            (select id from resultados_cambio where nombre='Pendiente'), false, false, null) $$, :area_id),
  'P0001', 'Selecciona un área válida.', 'no se registran cambios en un área desactivada');

-- ---------------------------------------------------------------------
-- Permisos
-- ---------------------------------------------------------------------
select pruebas.como(:'aprob_id');
select throws_ok($$ select public.admin_guardar_area(null, 'NOPE', 'Área no permitida', true) $$, '42501',
  'Tu rol (Aprobador) no tiene permiso para realizar esta acción.', 'solo el Administrador agrega áreas');
select is((select count(*)::int from public.v_ejecutores), 0, 'solo el Administrador ve la lista de ejecutores');

select * from finish();
rollback;
