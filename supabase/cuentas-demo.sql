-- ChangePlanner TI · Cuentas de demostración (una por rol), que entran con nombre de usuario
--
--     Visualizador   visualizadorcambio
--     Aprobador      aprobadorcambio
--     Administrador  admincambio
--
-- Son cuentas con ROL (tipo 'correo'), no cuentas locales por pantallas: su rol decide el acceso igual que
-- cualquier cuenta con correo. Supabase Auth exige un correo para entrar con contraseña, así que en auth.users
-- usan el correo interno <usuario>@local.invalid y en el inicio de sesión basta con escribir el usuario
-- (js/logica.js · correoDeIngreso). En su perfil (lo que muestra la app y lo que guarda la auditoría) queda
-- solo el usuario, sin ese dominio.
--
-- La contraseña NO va en el repositorio (es público): se entrega aparte. Antes de ejecutar este archivo en el
-- SQL Editor de Supabase, reemplaza CAMBIA-ESTA-CLAVE (abajo, en v_clave) por la contraseña de demostración.
--
-- Qué hace (se puede volver a ejecutar sin problema):
--   * Si existe la cuenta antigua <rol>.demo@changeplanner.test, la renombra al usuario nuevo (conserva su historial).
--   * Si ya existe la cuenta nueva, solo le vuelve a poner la contraseña, el nombre y el rol.
--   * Si no existe ninguna, la crea ya confirmada.
-- (Desde el SQL Editor no aplica exigir_rol, por eso aquí sí se puede asignar el rol directo.)

do $$
declare
  v_clave text := 'CAMBIA-ESTA-CLAVE';
  c record;
  v_id uuid;
  v_correo text;
begin
  if v_clave = 'CAMBIA-' || 'ESTA-CLAVE' or char_length(v_clave) < 8 or v_clave !~ '[A-Za-z]' or v_clave !~ '[0-9]' then
    raise exception 'Pon en v_clave la contraseña de demostración (mínimo 8 caracteres, con letras y números).';
  end if;

  for c in
    select * from (values
      ('visualizador.demo@changeplanner.test', 'visualizadorcambio', 'Valeria Visualizadora (demo)', 'Visualizador'),
      ('aprobador.demo@changeplanner.test',    'aprobadorcambio',    'Sofía Flores (demo)',          'Aprobador'),
      ('admin.demo@changeplanner.test',        'admincambio',        'Andrés Admin (demo)',          'Administrador')
    ) as t(correo_antiguo, usuario, nombre, rol)
  loop
    v_correo := c.usuario || '@local.invalid';

    select id into v_id from auth.users where lower(email) = v_correo;
    if v_id is null then
      select id into v_id from auth.users where lower(email) = c.correo_antiguo;
    end if;

    if v_id is null then
      v_id := gen_random_uuid();
      insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                              raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                              confirmation_token, recovery_token, email_change_token_new, email_change)
      values (v_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', v_correo,
              extensions.crypt(v_clave, extensions.gen_salt('bf')), now(),
              '{"provider":"email","providers":["email"]}', jsonb_build_object('nombre_completo', c.nombre),
              now(), now(), '', '', '', '');
      insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values (v_id::text, v_id, jsonb_build_object('sub', v_id::text, 'email', v_correo, 'email_verified', true),
              'email', now(), now(), now());
    else
      -- El trigger al_cambiar_correo copia el correo interno a perfiles; abajo se deja solo el usuario
      update auth.users
         set email = v_correo,
             encrypted_password = extensions.crypt(v_clave, extensions.gen_salt('bf')),
             email_confirmed_at = coalesce(email_confirmed_at, now()),
             updated_at = now()
       where id = v_id;
      update auth.identities
         set identity_data = identity_data || jsonb_build_object('email', v_correo, 'email_verified', true),
             updated_at = now()
       where user_id = v_id and provider = 'email';
    end if;

    update public.perfiles
       set correo = c.usuario, usuario = c.usuario, nombre_completo = c.nombre,
           tipo = 'correo', rol = c.rol, pantallas = '{}', activo = true
     where id = v_id;
  end loop;
end $$;

-- Comprobación: deben salir las tres cuentas con su usuario y su rol
select usuario, correo, nombre_completo, rol, tipo, activo
from public.perfiles
where usuario in ('visualizadorcambio', 'aprobadorcambio', 'admincambio')
order by rol;

-- Para hacer Administrador a tu cuenta real (cámbiala por tu correo):
-- update public.perfiles set rol = 'Administrador' where lower(correo) = 'tu-correo@ejemplo.com';
