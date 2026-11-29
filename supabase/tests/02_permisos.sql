-- Pruebas de integración · PERMISOS por rol (docs/permisos.md, verificados en el servidor)
-- Cada prueba actúa como una petición real de la API: rol anon (sin sesión) o authenticated con el id del usuario.
begin;
select plan(24);

select pruebas.crear_usuario('visual.prueba@changeplanner.test', 'Visual de Prueba', 'Visualizador') as vis_id \gset
select pruebas.crear_usuario('aprobador.prueba@changeplanner.test', 'Aprobador de Prueba', 'Aprobador') as aprob_id \gset
select pruebas.crear_usuario('admin.prueba@changeplanner.test', 'Admin de Prueba', 'Administrador') as admin_id \gset
select pruebas.crear_usuario('inactivo.prueba@changeplanner.test', 'Inactivo de Prueba', 'Administrador') as inactivo_id \gset
update perfiles set activo = false where id = :'inactivo_id';

-- La semilla deja cambios en la semana actual y la anterior
select count(*) as total_cambios from cambios \gset
select ok(:total_cambios > 0, 'la semilla cargó cambios para probar las lecturas');

-- ---------------------------------------------------------------------
-- Sin sesión (solo la clave pública)
-- ---------------------------------------------------------------------
select pruebas.como_anonimo();
select throws_ok($$ select * from public.cambios $$, '42501', null, 'sin sesión no se lee la tabla cambios');
select throws_ok($$ select * from public.v_cambios_detalle $$, '42501', null, 'sin sesión no se lee el detalle de cambios');
select throws_ok($$ select * from public.areas $$, '42501', null, 'sin sesión no se leen los catálogos');
select throws_ok($$ select pruebas.registrar('anonimo') $$, '42501', null, 'sin sesión no se registra un cambio');

-- ---------------------------------------------------------------------
-- Visualizador
-- ---------------------------------------------------------------------
select pruebas.como(:'vis_id');
select is((select count(*)::int from public.v_cambios_detalle), 0, 'el Visualizador no ve el detalle de los cambios (0 filas)');
select ok((select count(*) from public.v_resumen_semana) > 0, 'el Visualizador sí ve el resumen semanal');
select ok((select count(*) from public.v_tablero) > 0, 'el Visualizador sí ve el tablero');
select throws_ok($$ select pruebas.registrar('vis') $$, '42501',
  'Tu rol (Visualizador) no tiene permiso para realizar esta acción.', 'el Visualizador no registra cambios');
select throws_ok(
  format($$ select public.admin_guardar_usuario('%s', 'Visual de Prueba', 'Administrador', true) $$, :'vis_id'),
  '42501', 'Tu rol (Visualizador) no tiene permiso para realizar esta acción.',
  'el Visualizador no puede darse a sí mismo el rol de Administrador');
select is((select count(*)::int from public.perfiles), 1, 'el Visualizador solo ve su propio perfil');
select throws_ok($$ insert into public.cambios (fecha_ingreso) values (current_date) $$, '42501', null,
  'nadie inserta directo en la tabla cambios');

-- ---------------------------------------------------------------------
-- Aprobador
-- ---------------------------------------------------------------------
select pruebas.como(:'aprob_id');
select is((select count(*)::int from public.v_cambios_detalle), :total_cambios, 'el Aprobador ve todos los cambios');
select throws_ok($$ select pruebas.registrar('aprob') $$, '42501',
  'Tu rol (Aprobador) no tiene permiso para realizar esta acción.', 'el Aprobador no registra cambios');
select throws_ok(
  $$ select public.avanzar_etapa((select id from public.v_cambios_detalle where etapa <> 'Ejecutado' limit 1), current_date, true, null, null, null) $$,
  '42501', 'Tu rol (Aprobador) no tiene permiso para realizar esta acción.', 'el Aprobador no avanza etapas');
select throws_ok(
  $$ select public.eliminar_cambio((select id from public.v_cambios_detalle limit 1), 'Intento del aprobador') $$,
  '42501', 'Tu rol (Aprobador) no tiene permiso para realizar esta acción.', 'el Aprobador no elimina cambios');
select ok((select count(*) from public.listar_aprobadores()) >= 1, 'el Aprobador obtiene la lista de aprobadores');

-- ---------------------------------------------------------------------
-- Administrador
-- ---------------------------------------------------------------------
select pruebas.como(:'admin_id');
select lives_ok($$ select pruebas.registrar('qa_admin') $$, 'el Administrador registra cambios');
select throws_ok(
  $$ select public.aprobar_semana(extract(isoyear from current_date)::int, extract(week from current_date)::int,
                                  'Rechazada', 'Admin de Prueba', current_date, 'Separación de funciones') $$,
  '42501', 'Tu rol (Administrador) no tiene permiso para realizar esta acción.',
  'el Administrador no aprueba ni rechaza semanas (separación de funciones)');
select throws_ok(
  format($$ select public.admin_guardar_usuario('%s', 'Admin de Prueba', 'Visualizador', true) $$, :'admin_id'),
  'P0001', 'No puedes quitarte el rol de Administrador ni desactivar tu propia cuenta.',
  'el Administrador no puede quitarse su propio rol');
select throws_ok(
  format($$ select public.admin_eliminar_usuario('%s') $$, :'admin_id'),
  'P0001', 'No puedes eliminar tu propia cuenta.', 'el Administrador no puede eliminarse a sí mismo');
select lives_ok(
  format($$ select public.admin_guardar_usuario('%s', 'Visual Ascendido', 'Aprobador', true) $$, :'vis_id'),
  'el Administrador cambia el rol de otro usuario');
select ok((select count(*) from public.perfiles) >= 4, 'el Administrador ve todos los perfiles');

-- ---------------------------------------------------------------------
-- Cuenta desactivada
-- ---------------------------------------------------------------------
select pruebas.como(:'inactivo_id');
select throws_ok($$ select pruebas.registrar('inactivo') $$, '42501',
  'Tu cuenta está desactivada. Contacta al administrador.', 'una cuenta desactivada no registra aunque su rol sea Administrador');

select * from finish();
rollback;
