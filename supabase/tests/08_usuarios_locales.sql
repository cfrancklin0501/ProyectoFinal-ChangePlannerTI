-- Pruebas de integración · Usuarios locales con acceso por pantallas (migración 13)
-- Las cuentas con correo siguen con su rol (lo prueban 02_permisos y las demás); aquí se prueban las locales.
begin;
select plan(27);

select pruebas.crear_usuario('admin.locales@changeplanner.test', 'Admin Locales', 'Administrador') as admin_id \gset
select pruebas.crear_usuario('aprob.locales@changeplanner.test', 'Aprobador Locales', 'Aprobador') as aprob_id \gset

-- ---------------------------------------------------------------------
-- Crear la cuenta local
-- ---------------------------------------------------------------------
select pruebas.como(:'admin_id');
select lives_ok(
  $$ select public.admin_crear_usuario_local('Loc.Prueba', 'Local de Prueba', 'Clave-2026', array['registrar']) $$,
  'el Administrador crea una cuenta local con usuario, contraseña y pantallas');

select pruebas.como_mantenimiento();
select id as local_id from public.perfiles where usuario = 'loc.prueba' \gset
select results_eq(
  format($$ select tipo, rol, pantallas, nombre_completo from public.perfiles where id = '%s' $$, :'local_id'),
  $$ values ('local'::text, 'Local'::text, array['registrar']::text[], 'Local de Prueba'::text) $$,
  'el perfil queda local, sin rol de correo y con sus pantallas (el usuario se guarda en minúsculas)');
select ok(
  (select email = 'loc.prueba@local.invalid' and email_confirmed_at is not null
          and encrypted_password = crypt('Clave-2026', encrypted_password)
   from auth.users where id = :'local_id'),
  'la cuenta queda confirmada (entra al momento) con la contraseña cifrada');
select is((select count(*)::int from auth.identities where user_id = :'local_id' and provider = 'email'), 1,
  'tiene su identidad de correo para poder iniciar sesión');

select pruebas.como(:'admin_id');
select throws_ok($$ select public.admin_crear_usuario_local('loc.prueba', 'Otro Nombre', 'Clave-2026', array['inicio']) $$,
  'P0001', 'El usuario «loc.prueba» ya existe.', 'no se repite un usuario');
select throws_ok($$ select public.admin_crear_usuario_local('jo', 'Nombre Corto', 'Clave-2026', array['inicio']) $$,
  'P0001', null, 'el usuario debe tener al menos 3 caracteres válidos');
select throws_ok($$ select public.admin_crear_usuario_local('josé.pérez', 'José Pérez', 'Clave-2026', array['inicio']) $$,
  'P0001', null, 'el usuario no lleva tildes ni espacios');
select throws_ok($$ select public.admin_crear_usuario_local('nuevo.local', 'Nuevo Local', 'corta', array['inicio']) $$,
  'P0001', 'La contraseña debe tener al menos 8 caracteres, con letras y números.', 'la contraseña pide 8 caracteres con letras y números');
select throws_ok($$ select public.admin_crear_usuario_local('nuevo.local', 'Nuevo Local', 'Clave-2026', array['finanzas']) $$,
  'P0001', 'La pantalla «finanzas» no existe.', 'solo se aceptan pantallas que existen');
select throws_ok($$ select public.admin_crear_usuario_local('nuevo.local', 'Nuevo Local', 'Clave-2026', array[]::text[]) $$,
  'P0001', 'Marca al menos una pantalla.', 'hay que marcar al menos una pantalla');
select throws_ok(
  format($$ select public.admin_guardar_usuario('%s', 'Local de Prueba', 'Administrador', true) $$, :'local_id'),
  'P0001', 'Es un usuario local: se edita con sus pantallas, no con un rol.', 'a una cuenta local no se le asigna un rol');

select pruebas.como(:'aprob_id');
select throws_ok($$ select public.admin_crear_usuario_local('del.aprobador', 'Del Aprobador', 'Clave-2026', array['inicio']) $$,
  '42501', 'Tu rol (Aprobador) no tiene permiso para realizar esta acción.', 'el Aprobador no crea cuentas locales');

-- ---------------------------------------------------------------------
-- Con la pantalla «registrar» solamente
-- ---------------------------------------------------------------------
select pruebas.como(:'local_id');
select lives_ok($$ select pruebas.registrar('local.registra') $$, 'con «registrar» registra cambios');
select id as cambio_id from public.v_cambios_detalle where usuario = 'local.registra' \gset
select ok(:'cambio_id' is not null, 'con «registrar» consulta los cambios ingresados');
select throws_ok(format($$ select public.avanzar_etapa(%s, current_date, true, null, null, null) $$, :cambio_id),
  '42501', 'No tienes acceso a esta pantalla. Pide al administrador que la habilite.', 'sin «registrados» no avanza etapas');
select is((select count(*)::int from public.v_auditoria), 0, 'sin «auditoria» no ve la bitácora');
select is((select count(*)::int from public.v_tablero), 0, 'sin «inicio» ni «semanal» no ve el tablero');
select is((select count(*)::int from public.perfiles), 1, 'sin «usuarios» solo ve su propio perfil');
select throws_ok($$ select public.admin_crear_usuario_local('otro.local', 'Otro Local', 'Clave-2026', array['inicio']) $$,
  '42501', 'No tienes acceso a esta pantalla. Pide al administrador que la habilite.', 'sin «usuarios» no crea cuentas');

-- ---------------------------------------------------------------------
-- El administrador le cambia las pantallas
-- ---------------------------------------------------------------------
select pruebas.como(:'admin_id');
select lives_ok(
  format($$ select public.admin_guardar_usuario_local('%s', 'Local de Prueba', array['registrados', 'inicio', 'inicio'], true) $$, :'local_id'),
  'el Administrador cambia las pantallas de la cuenta local');

select pruebas.como(:'local_id');
select is((select pantallas from public.perfiles where id = :'local_id'), array['inicio', 'registrados']::text[],
  'las pantallas quedan en el orden del menú y sin repetir');
select lives_ok(format($$ select public.avanzar_etapa(%s, current_date, true, null, null, null) $$, :cambio_id),
  'con «registrados» ya avanza etapas');
select lives_ok($$ select pruebas.registrar('local.importa') $$, 'con «registrados» también ingresa cambios (importar desde Excel)');
select ok((select count(*) from public.v_tablero) > 0, 'con «inicio» ve el tablero');

-- ---------------------------------------------------------------------
-- Aprobadores locales, contraseña y desactivar
-- ---------------------------------------------------------------------
select pruebas.como(:'admin_id');
select public.admin_guardar_usuario_local(:'local_id', 'Local de Prueba', array['semanal', 'aprobar'], true);
select ok((select count(*) from public.listar_aprobadores() where id = :'local_id') = 1,
  'con «aprobar» aparece en la lista de aprobadores');
select public.admin_cambiar_contrasena_local(:'local_id', 'Nueva-2027');
select pruebas.como_mantenimiento();
select ok((select encrypted_password = crypt('Nueva-2027', encrypted_password) from auth.users where id = :'local_id'),
  'el Administrador le pone una contraseña nueva');

select pruebas.como(:'admin_id');
select public.admin_guardar_usuario_local(:'local_id', 'Local de Prueba', array['semanal'], false);
select pruebas.como(:'local_id');
select is((select count(*)::int from public.v_resumen_semana), 0, 'una cuenta local desactivada no ve nada');

select * from finish();
rollback;
