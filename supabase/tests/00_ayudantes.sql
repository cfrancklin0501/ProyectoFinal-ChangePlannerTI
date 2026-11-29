-- Ayudantes para las pruebas de integración (pgTAP). Se cargan antes que las demás pruebas
-- porque `supabase test db` ejecuta los archivos en orden alfabético.
-- Crean funciones en el esquema "pruebas", que NO existe en producción.
create extension if not exists pgtap with schema extensions;

begin;
select plan(1);

create schema if not exists pruebas;
grant usage on schema pruebas to authenticated, anon;

-- Crea una cuenta de Auth con el rol de la app indicado y devuelve su id.
create or replace function pruebas.crear_usuario(p_correo text, p_nombre text, p_rol text)
returns uuid language plpgsql security definer set search_path = public, auth, extensions as $$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (v_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_correo,
          crypt('Prueba-2026', gen_salt('bf')), now(),
          '{"provider":"email","providers":["email"]}', jsonb_build_object('nombre_completo', p_nombre),
          now(), now());
  -- El trigger al_crear_usuario crea el perfil como Visualizador; aquí se ajusta el rol de la prueba.
  update public.perfiles set rol = p_rol where id = v_id;
  return v_id;
end $$;

-- Actúa como ese usuario, igual que una petición de la API con su token (rol authenticated).
create or replace function pruebas.como(p_id uuid)
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

-- Petición sin sesión (solo la clave pública).
create or replace function pruebas.como_anonimo()
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  execute 'set local role anon';
end $$;

-- Vuelve al usuario de mantenimiento (como el SQL Editor de Supabase).
create or replace function pruebas.como_mantenimiento()
returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;

-- Registra un cambio mínimo válido como el usuario actual y devuelve su id.
create or replace function pruebas.registrar(p_usuario text, p_fecha date default current_date,
                                             p_clasificacion text default 'Normal', p_obs text default null)
returns bigint language sql as $$
  select public.registrar_cambio(
    p_fecha, null, p_usuario, (select id from public.areas where codigo = 'A01'),
    null, null, null, null, 'Cambio de prueba automatizada', (select id from public.clasificaciones where nombre = p_clasificacion),
    (select id from public.resultados_cambio where nombre = 'Pendiente'), false, false, p_obs)
$$;

grant execute on all functions in schema pruebas to authenticated, anon;

select pass('ayudantes de prueba creados');
select * from finish();
commit;
