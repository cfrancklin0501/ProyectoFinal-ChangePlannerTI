-- Pruebas de integración · Estatus RFC y vista MCI (migración 14)
begin;
select plan(11);

select pruebas.crear_usuario('admin.mci@changeplanner.test', 'Admin MCI', 'Administrador') as admin_id \gset
select pruebas.crear_usuario('visual.mci@changeplanner.test', 'Visual MCI', 'Visualizador') as visual_id \gset

select is((select count(*)::int from public.estatus_rfc where activo), 8, 'el catálogo trae los 8 estatus del reporte');

select pruebas.como(:'admin_id');
select pruebas.registrar('mci.prueba') as cambio_id \gset
select is((select estatus_rfc from public.v_cambios_detalle where id = :cambio_id), 'En Curso',
  'un cambio nuevo empieza «En Curso»');

select id as ejecutado_id from public.estatus_rfc where nombre = 'Ejecutado' \gset
select lives_ok(format($$ select public.cambiar_estatus_rfc(%s, %s) $$, :cambio_id, :ejecutado_id),
  'el Administrador cambia el Estatus RFC');
select is((select estatus_rfc from public.v_cambios_detalle where id = :cambio_id), 'Ejecutado', 'el estatus queda guardado');
select throws_ok(format($$ select public.cambiar_estatus_rfc(%s, -1) $$, :cambio_id),
  'P0001', 'Elige un Estatus RFC válido.', 'solo se aceptan estatus del catálogo');
select throws_ok(format($$ select public.cambiar_estatus_rfc(-1, %s) $$, :ejecutado_id),
  'P0001', 'El cambio no existe.', 'el cambio debe existir');

-- Un cambio aprobado por gerencia sigue aceptando el Estatus RFC, pero no otros datos
select pruebas.como_mantenimiento();
update public.cambios set estado = 'Aprobado' where id = :cambio_id;
select pruebas.como(:'admin_id');
select lives_ok(format($$ select public.cambiar_estatus_rfc(%s, (select id from public.estatus_rfc where nombre = 'Fallido')) $$, :cambio_id),
  'en un cambio aprobado también se actualiza el Estatus RFC');
select pruebas.como_mantenimiento();
select throws_ok(format($$ update public.cambios set observaciones = 'otra' where id = %s $$, :cambio_id),
  'P0001', 'Un cambio aprobado por gerencia no se puede modificar.', 'los demás datos de un cambio aprobado siguen protegidos');
select pruebas.como(:'admin_id');

-- MCI: conteos agregados por área y estatus
select ok((select coalesce(sum(cambios), 0) from public.v_mci where estatus = 'Fallido' and fecha_ingreso = current_date) >= 1,
  'la vista MCI cuenta el cambio en su estatus');

select pruebas.como(:'visual_id');
select ok((select count(*) from public.v_mci) > 0, 'el Visualizador ve MCI');
select throws_ok(format($$ select public.cambiar_estatus_rfc(%s, %s) $$, :cambio_id, :ejecutado_id),
  '42501', null, 'el Visualizador no cambia el estatus');

select * from finish();
rollback;
