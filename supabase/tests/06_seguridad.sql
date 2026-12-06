-- Pruebas de integración · Semana 8 (migración 11): bitácora de auditoría, carga de archivos segura,
-- comentarios, etiquetas y aceptación de la política de privacidad.
begin;
select plan(33);

select pruebas.crear_usuario('admin.seg@changeplanner.test', 'Admin Seguridad', 'Administrador') as admin_id \gset
select pruebas.crear_usuario('aprob.seg@changeplanner.test', 'Aprobador Seguridad', 'Aprobador') as aprob_id \gset
select pruebas.crear_usuario('vis.seg@changeplanner.test', 'Visual Seguridad', 'Visualizador') as vis_id \gset

-- ---------------------------------------------------------------------
-- 21 tablas, todas con RLS
-- ---------------------------------------------------------------------
select ok((select count(*) from pg_tables where schemaname = 'public') >= 21, 'la base tiene al menos 21 tablas');
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity), 0,
  'todas las tablas de public tienen RLS activado');

-- ---------------------------------------------------------------------
-- Bitácora de auditoría
-- ---------------------------------------------------------------------
select pruebas.como(:'admin_id');
select pruebas.registrar('mrivera', current_date, 'Normal', 'auditado') as cambio_id \gset

select pruebas.como_mantenimiento();
select results_eq(
  format($$ select accion, usuario_correo, rol from public.auditoria
            where tabla = 'cambios' and registro_id = '%s' order by id limit 1 $$, :cambio_id),
  $$ values ('INSERT'::text, 'admin.seg@changeplanner.test'::text, 'Administrador'::text) $$,
  'registrar un cambio deja en la bitácora quién lo hizo y con qué rol');

select pruebas.como(:'admin_id');
select public.actualizar_cambio(:cambio_id, 'Actividad corregida por auditoría', (select id from clasificaciones where nombre = 'Normal'),
  (select id from resultados_cambio where nombre = 'Pendiente'), false, false, 'editado');
select pruebas.como_mantenimiento();
select is(
  (select datos_anteriores ->> 'observaciones' || ' -> ' || (datos_nuevos ->> 'observaciones')
     from public.auditoria where tabla = 'cambios' and registro_id = :'cambio_id' and accion = 'UPDATE'
     order by id desc limit 1),
  'auditado -> editado', 'una edición guarda el valor anterior y el nuevo');

select throws_ok($$ update public.auditoria set usuario_correo = 'otro' $$, '42501',
  'La bitácora de auditoría no se puede modificar ni borrar.', 'la bitácora no se edita ni con el usuario de mantenimiento');
select throws_ok($$ delete from public.auditoria $$, '42501',
  'La bitácora de auditoría no se puede modificar ni borrar.', 'la bitácora no se borra');

select pruebas.como(:'admin_id');
select ok((select count(*) from public.v_auditoria) > 0, 'el Administrador lee la bitácora');
select throws_ok($$ select * from public.auditoria $$, '42501', null, 'nadie lee la tabla auditoria directo por la API');
select pruebas.como(:'aprob_id');
select is((select count(*)::int from public.v_auditoria), 0, 'el Aprobador no ve la bitácora');

-- ---------------------------------------------------------------------
-- Carga de archivos segura
-- ---------------------------------------------------------------------
-- PNG mínimo válido (firma + algo de contenido) y otros contenidos de prueba
select encode('\x89504e470d0a1a0a0000000d49484452'::bytea, 'base64') as png \gset
select encode(convert_to('%PDF-1.4 hola', 'UTF8'), 'base64') as pdf \gset
select encode(convert_to('%PDF-1.4 /OpenAction << /S /JavaScript /JS (app.alert(1)) >>', 'UTF8'), 'base64') as pdf_js \gset
select encode(convert_to('<script>alert(1)</script>', 'UTF8'), 'base64') as html \gset
select encode('\x504b0304'::bytea || convert_to('xl/vbaProject.bin', 'UTF8'), 'base64') as xlsx_macro \gset

select pruebas.como(:'admin_id');
select public.subir_adjunto(:cambio_id, 'C:\fakepath\..\evidencia<rfc>.png', :'png') as adj_id \gset
select results_eq(
  format($$ select nombre, extension, tamano from public.v_adjuntos where id = %s $$, :adj_id),
  $$ values ('evidencia_rfc_.png'::text, 'png'::text, 16) $$,
  'el Administrador sube un PNG: se quita la ruta y los caracteres peligrosos del nombre');
select is((select length(sha256) from public.v_adjuntos where id = :adj_id), 64, 'se guarda la huella SHA-256');

select lives_ok(format($$ select public.subir_adjunto(%s, 'acta.pdf', '%s') $$, :cambio_id, :'pdf'), 'se acepta un PDF limpio');
select throws_ok(format($$ select public.subir_adjunto(%s, 'otra-copia.png', '%s') $$, :cambio_id, :'png'),
  'P0001', 'Ese archivo ya está adjunto a este cambio.', 'el mismo contenido no se adjunta dos veces');
select throws_ok(format($$ select public.subir_adjunto(%s, 'pagina.html', '%s') $$, :cambio_id, :'html'),
  'P0001', 'Tipo de archivo no permitido. Formatos aceptados: PDF, PNG, JPG, XLSX y DOCX.', 'no se aceptan extensiones fuera de la lista');
select throws_ok(format($$ select public.subir_adjunto(%s, 'foto.png.exe', '%s') $$, :cambio_id, :'png'),
  'P0001', 'Tipo de archivo no permitido. Formatos aceptados: PDF, PNG, JPG, XLSX y DOCX.', 'la doble extensión cuenta la última');
select throws_ok(format($$ select public.subir_adjunto(%s, 'disfrazado.png', '%s') $$, :cambio_id, :'html'),
  'P0001', 'El contenido no corresponde a un archivo PNG (la extensión no coincide).', 'un HTML renombrado a .png se rechaza por su firma');
select throws_ok(format($$ select public.subir_adjunto(%s, 'malicioso.pdf', '%s') $$, :cambio_id, :'pdf_js'),
  'P0001', 'El PDF contiene acciones o código ejecutable y no se acepta.', 'un PDF con JavaScript se rechaza');
select throws_ok(format($$ select public.subir_adjunto(%s, 'macro.xlsx', '%s') $$, :cambio_id, :'xlsx_macro'),
  'P0001', 'El documento contiene macros y no se acepta.', 'un Excel con macros se rechaza');
select throws_ok(format($$ select public.subir_adjunto(%s, 'vacio.png', '') $$, :cambio_id),
  'P0001', 'El archivo está vacío.', 'un archivo vacío se rechaza');
select throws_ok(format($$ select public.subir_adjunto(%s, 'grande.pdf', '%s') $$, :cambio_id,
                        encode('\x25504446'::bytea || decode(repeat('00', 2097152), 'hex'), 'base64')),
  'P0001', 'El archivo supera el máximo de 2 MB.', 'un archivo de más de 2 MB se rechaza');

select pruebas.como(:'aprob_id');
select is((select nombre from public.descargar_adjunto(:adj_id)), 'evidencia_rfc_.png', 'el Aprobador descarga el archivo');
select throws_ok(format($$ select public.subir_adjunto(%s, 'aprob.pdf', '%s') $$, :cambio_id, :'pdf'), '42501',
  'Tu rol (Aprobador) no tiene permiso para realizar esta acción.', 'el Aprobador no sube archivos');
select pruebas.como(:'vis_id');
select throws_ok(format($$ select * from public.descargar_adjunto(%s) $$, :adj_id), '42501',
  'Tu rol (Visualizador) no tiene permiso para realizar esta acción.', 'el Visualizador no descarga archivos');
select is((select count(*)::int from public.v_adjuntos), 0, 'el Visualizador no ve la lista de archivos');
select throws_ok($$ select * from public.adjuntos $$, '42501', null, 'nadie lee la tabla adjuntos directo');

select pruebas.como_mantenimiento();
select ok(exists (select 1 from public.auditoria where accion = 'DESCARGA' and registro_id = :'adj_id'),
  'cada descarga queda en la bitácora');
select ok((select datos_nuevos ? 'contenido' from public.auditoria
            where tabla = 'adjuntos' and accion = 'INSERT' and registro_id = :'adj_id') is false,
  'la bitácora no copia el contenido binario del archivo');

-- ---------------------------------------------------------------------
-- Comentarios y etiquetas
-- ---------------------------------------------------------------------
select pruebas.como(:'aprob_id');
select lives_ok(format($$ select public.comentar_cambio(%s, '  Revisar la ventana de mantenimiento  ') $$, :cambio_id),
  'el Aprobador comenta un cambio');
select is((select texto from public.v_comentarios where cambio_id = :cambio_id), 'Revisar la ventana de mantenimiento',
  'el comentario se guarda sin espacios de más');
select throws_ok(format($$ select public.asignar_etiquetas(%s, array[1]) $$, :cambio_id), '42501',
  'Tu rol (Aprobador) no tiene permiso para realizar esta acción.', 'el Aprobador no cambia etiquetas');

select pruebas.como(:'admin_id');
select public.asignar_etiquetas(:cambio_id, array(select id from etiquetas where nombre in ('Red', 'Urgente')));
select results_eq(format($$ select nombre from public.v_cambio_etiquetas where cambio_id = %s order by nombre $$, :cambio_id),
  $$ values ('Red'::text), ('Urgente') $$, 'el Administrador etiqueta un cambio');

-- ---------------------------------------------------------------------
-- Política de privacidad
-- ---------------------------------------------------------------------
select pruebas.como(:'vis_id');
select ok(public.privacidad_pendiente(), 'un usuario nuevo tiene la política de privacidad pendiente');
select public.aceptar_privacidad();
select ok(not public.privacidad_pendiente(), 'después de aceptarla ya no está pendiente');

select * from finish();
rollback;
