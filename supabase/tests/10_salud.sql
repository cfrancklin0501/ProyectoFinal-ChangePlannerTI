-- Pruebas de integración · Endpoint de salud (migración 15)
begin;
select plan(6);

select has_function('public', 'salud', 'existe la función salud()');
select is((select provolatile from pg_proc where proname = 'salud' and pronamespace = 'public'::regnamespace), 's',
  'es STABLE: PostgREST la acepta por GET');

-- Se llama sin sesión, solo con la clave pública
select pruebas.como_anonimo();
select lives_ok($$ select public.salud() $$, 'un visitante sin sesión puede consultar la salud');
select is((public.salud() ->> 'estado'), 'ok', 'con la base en orden el estado es «ok»');
select is((public.salud() ->> 'base_de_datos'), 'ok', 'la consulta de prueba a la base responde');
select ok((select array_agg(k order by k) from json_object_keys(public.salud()) k)
          = array['base_de_datos', 'consulta_ms', 'estado', 'hora_servidor', 'migracion', 'servicio', 'version'],
  'no expone nada más que el estado: sin datos del negocio');

select * from finish();
rollback;
