-- ChangePlanner TI · Semana 9 · Migración 13: usuarios locales con acceso por pantallas
--
-- Pedido del cliente: además de las cuentas con correo y rol (que siguen igual), el administrador crea desde
-- la pantalla Usuarios cuentas LOCALES: entran con un nombre de usuario y contraseña, sin correo ni confirmación,
-- y en lugar de rol tienen casillas con las pantallas a las que pueden entrar.
--
-- Cómo se decide el acceso (en el servidor, no solo en el menú):
--   * Cuenta con correo → igual que antes: lo decide su rol.
--   * Cuenta local     → lo decide la lista de pantallas marcadas. Cada función y vista declara qué roles y qué
--                         pantallas la habilitan con exigir_acceso(roles, pantallas) / acceso(roles, pantallas).
--   * Tener una pantalla da todo lo que esa pantalla hace (como un Administrador dentro de ella). La aprobación
--     semanal es una casilla aparte («aprobar»), porque cambia el estado de toda la semana.
--
-- Pantallas: inicio, registrar, registrados, semanal, aprobar, catalogos, usuarios, auditoria.
-- Las cuentas locales usan internamente el correo <usuario>@local.invalid (dominio reservado que no existe);
-- el usuario nunca lo ve ni lo escribe.
--
-- Las funciones y vistas de las migraciones 6 a 12 se vuelven a crear aquí sin otro cambio que su línea de
-- permiso (exigir_rol → exigir_acceso; mi_rol() → acceso()).
--
-- Requisito: haber ejecutado las migraciones 1 a 12.

-- =====================================================================
-- 1. PERFILES: tipo de cuenta, usuario local y pantallas
-- =====================================================================
alter table public.perfiles
  add column tipo      text   not null default 'correo',
  add column usuario   text,
  add column pantallas text[] not null default '{}';

alter table public.perfiles drop constraint perfiles_rol_valido;
alter table public.perfiles
  add constraint perfiles_rol_valido       check (rol in ('Visualizador', 'Aprobador', 'Administrador', 'Local')),
  add constraint perfiles_tipo_valido      check (tipo in ('correo', 'local')),
  add constraint perfiles_local_coherente  check ((tipo = 'local') = (rol = 'Local')),
  add constraint perfiles_local_usuario    check (tipo <> 'local' or usuario ~ '^[a-z0-9._-]{3,30}$'),
  add constraint perfiles_pantallas_validas
    check (pantallas <@ array['inicio', 'registrar', 'registrados', 'semanal', 'aprobar', 'catalogos', 'usuarios', 'auditoria']);
create unique index perfiles_usuario_unico on public.perfiles (usuario) where usuario is not null;

comment on column public.perfiles.tipo is 'correo: entra con correo y su rol decide el acceso. local: entra con usuario y lo deciden sus pantallas.';
comment on column public.perfiles.pantallas is 'Solo cuentas locales: pantallas habilitadas.';

-- =====================================================================
-- 2. ACCESO POR ROL O POR PANTALLA
-- =====================================================================
create or replace function public.pantallas_validas()
returns text[] language sql immutable as $$
  select array['inicio', 'registrar', 'registrados', 'semanal', 'aprobar', 'catalogos', 'usuarios', 'auditoria']
$$;

-- ¿El usuario de la API puede usar esto? Rol (cuentas con correo) o pantallas (cuentas locales).
-- p_pantallas null = cualquier cuenta local activa.
create or replace function public.acceso(p_roles text[], p_pantallas text[])
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case when p.tipo = 'local' then (p_pantallas is null or p.pantallas && p_pantallas)
                else p.rol = any (p_roles) end
    from public.perfiles p
    where p.id = auth.uid() and p.activo
  ), false)
$$;

-- Igual que exigir_rol (migración 6), pero también acepta cuentas locales con alguna de las pantallas.
create or replace function public.exigir_acceso(p_roles text[], p_pantallas text[])
returns void language plpgsql stable security definer set search_path = public as $$
declare
  v_p perfiles%rowtype;
begin
  if coalesce(auth.role(), '') not in ('anon', 'authenticated') then
    return;
  end if;
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión para realizar esta acción.' using errcode = '42501';
  end if;
  select * into v_p from perfiles where id = auth.uid() and activo;
  if not found then
    raise exception 'Tu cuenta está desactivada. Contacta al administrador.' using errcode = '42501';
  end if;
  if v_p.tipo = 'local' then
    if not (p_pantallas is null or v_p.pantallas && p_pantallas) then
      raise exception 'No tienes acceso a esta pantalla. Pide al administrador que la habilite.' using errcode = '42501';
    end if;
  elsif not (v_p.rol = any (p_roles)) then
    raise exception 'Tu rol (%) no tiene permiso para realizar esta acción.', v_p.rol using errcode = '42501';
  end if;
end $$;

-- Por seguridad, lo que todavía llame a exigir_rol queda cerrado para las cuentas locales.
create or replace function public.exigir_rol(p_roles text[])
returns void language plpgsql stable security definer set search_path = public as $$
begin
  perform public.exigir_acceso(p_roles, '{}'::text[]);
end $$;

-- =====================================================================
-- 3. CUENTAS LOCALES (Administrador o pantalla Usuarios)
-- =====================================================================
create or replace function public.validar_pantallas(p_pantallas text[])
returns text[] language plpgsql immutable as $$
declare
  v_mala text;
begin
  select x into v_mala from unnest(coalesce(p_pantallas, '{}')) x where not (x = any (public.pantallas_validas())) limit 1;
  if v_mala is not null then
    raise exception 'La pantalla «%» no existe.', v_mala;
  end if;
  if cardinality(coalesce(p_pantallas, '{}')) = 0 then
    raise exception 'Marca al menos una pantalla.';
  end if;
  -- En el orden del menú y sin repetidas
  return array(select x from unnest(public.pantallas_validas()) x where x = any (p_pantallas));
end $$;

create or replace function public.validar_contrasena_local(p_contrasena text)
returns void language plpgsql immutable as $$
begin
  if char_length(coalesce(p_contrasena, '')) < 8 or p_contrasena !~ '[A-Za-z]' or p_contrasena !~ '[0-9]' then
    raise exception 'La contraseña debe tener al menos 8 caracteres, con letras y números.';
  end if;
end $$;

-- Crea la cuenta ya confirmada (entra al momento) y devuelve su id.
create or replace function public.admin_crear_usuario_local(
  p_usuario    text,
  p_nombre     text,
  p_contrasena text,
  p_pantallas  text[]
) returns uuid
language plpgsql security definer set search_path = public, auth, extensions as $$
declare
  v_usuario text := lower(btrim(coalesce(p_usuario, '')));
  v_nombre  text := btrim(coalesce(p_nombre, ''));
  v_correo  text;
  v_pant    text[];
  v_id      uuid := gen_random_uuid();
begin
  perform public.exigir_acceso(array['Administrador'], array['usuarios']);

  if v_usuario !~ '^[a-z0-9._-]{3,30}$' then
    raise exception 'El usuario debe tener de 3 a 30 caracteres: letras sin tilde, números, punto, guion o guion bajo.';
  end if;
  if char_length(v_nombre) < 3 then
    raise exception 'El nombre debe tener al menos 3 caracteres.';
  end if;
  perform public.validar_contrasena_local(p_contrasena);
  v_pant := public.validar_pantallas(p_pantallas);

  v_correo := v_usuario || '@local.invalid';
  if exists (select 1 from perfiles where usuario = v_usuario) or exists (select 1 from auth.users where lower(email) = v_correo) then
    raise exception 'El usuario «%» ya existe.', v_usuario;
  end if;

  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change)
  values (v_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', v_correo,
          crypt(p_contrasena, gen_salt('bf')), now(),
          '{"provider":"email","providers":["email"]}', jsonb_build_object('nombre_completo', v_nombre),
          now(), now(), '', '', '', '');
  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (v_id::text, v_id, jsonb_build_object('sub', v_id::text, 'email', v_correo, 'email_verified', true),
          'email', now(), now(), now());

  -- El trigger al_crear_usuario ya creó el perfil; aquí pasa a ser local
  update perfiles
     set tipo = 'local', rol = 'Local', usuario = v_usuario, pantallas = v_pant, nombre_completo = v_nombre
   where id = v_id;
  return v_id;
end $$;

create or replace function public.admin_guardar_usuario_local(
  p_id        uuid,
  p_nombre    text,
  p_pantallas text[],
  p_activo    boolean
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_nombre text := btrim(coalesce(p_nombre, ''));
  v_pant   text[];
begin
  perform public.exigir_acceso(array['Administrador'], array['usuarios']);

  if not exists (select 1 from perfiles where id = p_id and tipo = 'local') then
    raise exception 'El usuario local no existe.';
  end if;
  if char_length(v_nombre) < 3 then
    raise exception 'El nombre debe tener al menos 3 caracteres.';
  end if;
  v_pant := public.validar_pantallas(p_pantallas);
  if p_id = auth.uid() and (not ('usuarios' = any (v_pant)) or not coalesce(p_activo, true)) then
    raise exception 'No puedes quitarte la pantalla Usuarios ni desactivar tu propia cuenta.';
  end if;

  update perfiles
     set nombre_completo = v_nombre, pantallas = v_pant, activo = coalesce(p_activo, true)
   where id = p_id;
end $$;

-- Las cuentas locales no reciben correos: si olvidan la contraseña, el administrador pone una nueva.
create or replace function public.admin_cambiar_contrasena_local(p_id uuid, p_contrasena text)
returns void
language plpgsql security definer set search_path = public, auth, extensions as $$
begin
  perform public.exigir_acceso(array['Administrador'], array['usuarios']);
  if not exists (select 1 from perfiles where id = p_id and tipo = 'local') then
    raise exception 'El usuario local no existe.';
  end if;
  perform public.validar_contrasena_local(p_contrasena);
  update auth.users set encrypted_password = crypt(p_contrasena, gen_salt('bf')), updated_at = now() where id = p_id;
end $$;

-- =====================================================================
-- 4. FUNCIONES Y VISTAS EXISTENTES CON ACCESO POR ROL O PANTALLA
-- =====================================================================
-- trg_cambios_permisos (de 20261121000006_autenticacion_roles.sql)
create or replace function public.trg_cambios_permisos()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE'
     and (to_jsonb(new) - 'estado' - 'updated_at') = (to_jsonb(old) - 'estado' - 'updated_at') then
    return new;
  end if;
  perform public.exigir_acceso(array['Administrador'], array['registrar', 'registrados']);
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end $$;

-- actualizar_cambio (de 20261121000006_autenticacion_roles.sql)
create or replace function public.actualizar_cambio(
  p_id               bigint,
  p_actividad        text,
  p_clasificacion_id bigint,
  p_resultado_id     bigint,
  p_confirmacion     boolean,
  p_firmadas         boolean,
  p_observaciones    text
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_actividad text := btrim(coalesce(p_actividad, ''));
  v_obs       text := nullif(btrim(coalesce(p_observaciones, '')), '');
  v_requiere  boolean;
begin
  perform public.exigir_acceso(array['Administrador'], array['registrados']);

  if not exists (select 1 from cambios where id = p_id) then
    raise exception 'El cambio #% no existe.', p_id;
  end if;
  if char_length(v_actividad) < 10 then
    raise exception 'La actividad debe describirse con al menos 10 caracteres.';
  end if;
  select requiere_justificacion into v_requiere from clasificaciones where id = p_clasificacion_id;
  if not found then raise exception 'Selecciona una clasificación válida.'; end if;
  if not exists (select 1 from resultados_cambio where id = p_resultado_id) then
    raise exception 'Selecciona un resultado válido.';
  end if;
  if v_requiere and char_length(coalesce(v_obs, '')) < 10 then
    raise exception 'Este tipo de cambio requiere una justificación en Observaciones (mínimo 10 caracteres).';
  end if;

  update cambios
     set actividad        = v_actividad,
         clasificacion_id = p_clasificacion_id,
         resultado_id     = p_resultado_id,
         confirmacion     = coalesce(p_confirmacion, false),
         firmadas         = coalesce(p_firmadas, false),
         observaciones    = v_obs
   where id = p_id;
end $$;

-- eliminar_cambio (de 20261121000006_autenticacion_roles.sql)
create or replace function public.eliminar_cambio(p_id bigint, p_motivo text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_cambio cambios%rowtype;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_quien  text := coalesce((select correo from public.perfiles where id = auth.uid()), session_user::text);
begin
  perform public.exigir_acceso(array['Administrador'], array['registrados']);

  select * into v_cambio from cambios where id = p_id for update;
  if not found then raise exception 'El cambio #% no existe.', p_id; end if;
  if v_cambio.estado = 'Aprobado' then
    raise exception 'Un cambio aprobado por gerencia no se puede eliminar.';
  end if;
  if char_length(v_motivo) < 5 then
    raise exception 'Indica el motivo de la eliminación (mínimo 5 caracteres).';
  end if;

  insert into cambios_eliminados (cambio_id, datos, motivo, eliminado_por, eliminado_por_id)
  values (v_cambio.id, to_jsonb(v_cambio), v_motivo, v_quien, auth.uid());

  delete from cambios where id = p_id;
end $$;

-- aprobar_semana (de 20261128000007_etapas_cambio.sql)
create or replace function public.aprobar_semana(
  p_anio             int,
  p_semana           int,
  p_decision         text,
  p_aprobado_por     text,
  p_fecha_aprobacion date,
  p_comentarios      text
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_sem       semanas%rowtype;
  v_por       text := btrim(coalesce(p_aprobado_por, ''));
  v_com       text := nullif(btrim(coalesce(p_comentarios, '')), '');
  v_total     int;
  v_sin_ejec  int;
  v_perfil    perfiles%rowtype;
begin
  perform public.exigir_acceso(array['Aprobador'], array['aprobar']);

  if auth.uid() is not null then
    select * into v_perfil from perfiles where id = auth.uid();
    if lower(v_por) <> lower(v_perfil.nombre_completo) then
      raise exception 'Solo puedes registrar la decisión con tu propio usuario (%).', v_perfil.nombre_completo;
    end if;
    v_por := v_perfil.nombre_completo;
  end if;

  if p_decision not in ('Aprobada', 'Rechazada') then
    raise exception 'La decisión debe ser Aprobada o Rechazada.';
  end if;
  if char_length(v_por) < 3 then raise exception 'Indica quién aprueba (mínimo 3 caracteres).'; end if;
  if p_fecha_aprobacion is null then raise exception 'La fecha de aprobación es obligatoria.'; end if;
  if p_fecha_aprobacion > current_date then raise exception 'La fecha de aprobación no puede ser futura.'; end if;
  if p_decision = 'Rechazada' and char_length(coalesce(v_com, '')) < 5 then
    raise exception 'Para rechazar una semana debes escribir un comentario (mínimo 5 caracteres).';
  end if;

  select * into v_sem from semanas where anio = p_anio and semana = p_semana for update;
  if not found then
    raise exception 'La semana % de % no tiene cambios registrados.', p_semana, p_anio;
  end if;
  if v_sem.estado = 'Aprobada' then
    raise exception 'La semana % de % ya fue aprobada.', p_semana, p_anio;
  end if;

  select count(*), count(*) filter (where etapa <> 'Ejecutado')
    into v_total, v_sin_ejec
    from cambios where semana_id = v_sem.id;
  if v_total = 0 then raise exception 'La semana no tiene cambios para aprobar.'; end if;
  if p_decision = 'Aprobada' and v_sin_ejec > 0 then
    raise exception 'No se puede aprobar todavía: % de % cambios de la semana aún no están ejecutados (etapa 1 o 2).',
      v_sin_ejec, v_total;
  end if;

  insert into aprobaciones_semanales (semana_id, decision, aprobado_por, fecha_aprobacion, comentarios, aprobado_por_id)
  values (v_sem.id, p_decision, v_por, p_fecha_aprobacion, v_com, auth.uid());

  update semanas set estado = p_decision where id = v_sem.id;
  update cambios
     set estado = case p_decision when 'Aprobada' then 'Aprobado' else 'Rechazado' end
   where semana_id = v_sem.id;
end $$;

-- admin_guardar_usuario (de 20261121000006_autenticacion_roles.sql)
create or replace function public.admin_guardar_usuario(
  p_id     uuid,
  p_nombre text,
  p_rol    text,
  p_activo boolean
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_nombre text := btrim(coalesce(p_nombre, ''));
  v_admins int;
begin
  perform public.exigir_acceso(array['Administrador'], array['usuarios']);

  if not exists (select 1 from perfiles where id = p_id) then
    raise exception 'El usuario no existe.';
  end if;
  if exists (select 1 from perfiles where id = p_id and tipo = 'local') then
    raise exception 'Es un usuario local: se edita con sus pantallas, no con un rol.';
  end if;
  if char_length(v_nombre) < 3 then
    raise exception 'El nombre debe tener al menos 3 caracteres.';
  end if;
  if p_rol not in ('Visualizador', 'Aprobador', 'Administrador') then
    raise exception 'El rol debe ser Visualizador, Aprobador o Administrador.';
  end if;
  if p_id = auth.uid() and (p_rol <> 'Administrador' or not coalesce(p_activo, true)) then
    raise exception 'No puedes quitarte el rol de Administrador ni desactivar tu propia cuenta.';
  end if;

  update perfiles
     set nombre_completo = v_nombre,
         rol             = p_rol,
         activo          = coalesce(p_activo, true)
   where id = p_id;

  select count(*) into v_admins from perfiles where rol = 'Administrador' and activo;
  if v_admins = 0 then
    raise exception 'Debe quedar al menos un Administrador activo.';
  end if;
end $$;

-- admin_eliminar_usuario (de 20261121000006_autenticacion_roles.sql)
create or replace function public.admin_eliminar_usuario(p_id uuid)
returns void
language plpgsql security definer set search_path = public, auth as $$
declare
  v_admins int;
begin
  perform public.exigir_acceso(array['Administrador'], array['usuarios']);

  if p_id = auth.uid() then
    raise exception 'No puedes eliminar tu propia cuenta.';
  end if;
  if not exists (select 1 from perfiles where id = p_id) then
    raise exception 'El usuario no existe.';
  end if;

  delete from auth.users where id = p_id;

  select count(*) into v_admins from perfiles where rol = 'Administrador' and activo;
  if v_admins = 0 then
    raise exception 'Debe quedar al menos un Administrador activo.';
  end if;
end $$;

-- avanzar_etapa (de 20261128000007_etapas_cambio.sql)
create or replace function public.avanzar_etapa(
  p_id            bigint,
  p_fecha         date,
  p_firmadas      boolean,
  p_resultado_id  bigint,
  p_confirmacion  boolean,
  p_observaciones text
) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_c         cambios%rowtype;
  v_resultado text;
  v_obs       text := nullif(btrim(coalesce(p_observaciones, '')), '');
begin
  perform public.exigir_acceso(array['Administrador'], array['registrados']);

  select * into v_c from cambios where id = p_id for update;
  if not found then raise exception 'El cambio #% no existe.', p_id; end if;
  if v_c.estado = 'Aprobado' then
    raise exception 'El cambio #% pertenece a una semana aprobada por gerencia y ya no se modifica.', p_id;
  end if;
  if p_fecha is null then raise exception 'Indica la fecha.'; end if;
  if p_fecha > current_date then raise exception 'La fecha no puede ser futura.'; end if;

  if v_c.etapa = 'Registrado' then
    if p_fecha < v_c.fecha_ingreso then
      raise exception 'La fecha de la sesión no puede ser anterior a la fecha de ingreso (%).', v_c.fecha_ingreso;
    end if;
    update cambios
       set etapa         = 'Aprobado en sesión',
           fecha_sesion  = p_fecha,
           firmadas      = coalesce(p_firmadas, firmadas),
           observaciones = coalesce(v_obs, observaciones)
     where id = p_id;
    return 'Aprobado en sesión';

  elsif v_c.etapa = 'Aprobado en sesión' then
    if p_fecha < v_c.fecha_sesion then
      raise exception 'La fecha de ejecución no puede ser anterior a la fecha de la sesión (%).', v_c.fecha_sesion;
    end if;
    select nombre into v_resultado from resultados_cambio where id = p_resultado_id;
    if not found or v_resultado = 'Pendiente' then
      raise exception 'Indica el resultado de la ejecución: Exitoso, Fallido o Revertido.';
    end if;
    if v_resultado in ('Fallido', 'Revertido') and char_length(coalesce(v_obs, v_c.observaciones, '')) < 10 then
      raise exception 'Si el cambio fue % explica qué pasó en Observaciones (mínimo 10 caracteres).', lower(v_resultado);
    end if;
    update cambios
       set etapa           = 'Ejecutado',
           fecha_ejecucion = p_fecha,
           resultado_id    = p_resultado_id,
           confirmacion    = coalesce(p_confirmacion, false),
           firmadas        = coalesce(p_firmadas, firmadas),
           observaciones   = coalesce(v_obs, observaciones)
     where id = p_id;
    return 'Ejecutado';

  else
    raise exception 'El cambio #% ya está en la última etapa (Ejecutado).', p_id;
  end if;
end $$;

-- buscar_empleado (de 20261129000008_buscar_empleado.sql)
create or replace function public.buscar_empleado(p_codigo text)
returns table (codigo_empleado text, usuario text, area_id bigint, id_area text, area text, area_activa boolean)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_codigo text := btrim(coalesce(p_codigo, ''));
begin
  -- Solo quien registra cambios (Administrador) necesita esta consulta
  perform public.exigir_acceso(array['Administrador'], array['registrar']);

  if v_codigo = '' then
    return;
  end if;

  return query
    select e.codigo_empleado, e.usuario, a.id, a.codigo, a.nombre, a.activa
    from public.empleados e
    join public.areas a on a.id = e.area_id
    where upper(e.codigo_empleado) = upper(v_codigo)
      and e.activo
    limit 1;
end $$;

-- admin_guardar_area (de 20261130000010_catalogo_areas_ejecutores.sql)
create or replace function public.admin_guardar_area(
  p_id           bigint,
  p_nomenclatura text,
  p_nombre       text,
  p_activa       boolean
) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_codigo text := upper(regexp_replace(coalesce(p_nomenclatura, ''), '\s', '', 'g'));
  v_nombre text := btrim(regexp_replace(coalesce(p_nombre, ''), '\s+', ' ', 'g'));
  v_id     bigint;
begin
  perform public.exigir_acceso(array['Administrador'], array['catalogos']);

  if v_codigo !~ '^[A-Z0-9_-]{2,15}$' then
    raise exception 'La nomenclatura debe tener de 2 a 15 letras o números, sin espacios (ejemplo: SEGTI).';
  end if;
  if char_length(v_nombre) < 3 or char_length(v_nombre) > 80 then
    raise exception 'El nombre del área debe tener entre 3 y 80 caracteres.';
  end if;
  if exists (select 1 from areas where upper(codigo) = v_codigo and id is distinct from p_id) then
    raise exception 'Ya existe un área con la nomenclatura %.', v_codigo;
  end if;
  if exists (select 1 from areas where lower(nombre) = lower(v_nombre) and id is distinct from p_id) then
    raise exception 'Ya existe un área llamada %.', v_nombre;
  end if;

  if p_id is null then
    insert into areas (codigo, nombre, activa)
    values (v_codigo, v_nombre, coalesce(p_activa, true))
    returning id into v_id;
  else
    update areas
       set codigo = v_codigo, nombre = v_nombre, activa = coalesce(p_activa, true)
     where id = p_id
    returning id into v_id;
    if v_id is null then raise exception 'El área no existe.'; end if;
  end if;
  return v_id;
end $$;

-- admin_guardar_ejecutor (de 20261130000010_catalogo_areas_ejecutores.sql)
create or replace function public.admin_guardar_ejecutor(
  p_id      bigint,
  p_codigo  text,
  p_nombre  text,
  p_area_id bigint,
  p_cargo   text,
  p_grupo   text,
  p_activo  boolean
) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_codigo text := btrim(coalesce(p_codigo, ''));
  v_nombre text := btrim(regexp_replace(coalesce(p_nombre, ''), '\s+', ' ', 'g'));
  v_cargo  text := nullif(btrim(coalesce(p_cargo, '')), '');
  v_grupo  text := nullif(upper(btrim(coalesce(p_grupo, ''))), '');
  v_id     bigint;
begin
  perform public.exigir_acceso(array['Administrador'], array['catalogos']);

  if v_codigo = '' or char_length(v_codigo) > 30 then
    raise exception 'El usuario de cambio (código del empleado) es obligatorio, máximo 30 caracteres.';
  end if;
  if char_length(v_nombre) < 3 or char_length(v_nombre) > 80 then
    raise exception 'El nombre debe tener entre 3 y 80 caracteres.';
  end if;
  if not exists (select 1 from areas where id = p_area_id) then
    raise exception 'Selecciona un área válida.';
  end if;
  if exists (select 1 from empleados where upper(codigo_empleado) = upper(v_codigo) and id is distinct from p_id) then
    raise exception 'Ya existe un ejecutor con el usuario de cambio %.', v_codigo;
  end if;
  if exists (select 1 from empleados where lower(usuario) = lower(v_nombre) and id is distinct from p_id) then
    raise exception 'Ya existe un ejecutor llamado %. Agrega un segundo apellido para distinguirlo.', v_nombre;
  end if;

  if p_id is null then
    insert into empleados (codigo_empleado, usuario, nombre_completo, area_id, rol_id, cargo, grupo, activo)
    values (v_codigo, v_nombre, v_nombre, p_area_id, (select id from roles where nombre = 'Ejecutor'),
            v_cargo, v_grupo, coalesce(p_activo, true))
    returning id into v_id;
  else
    update empleados
       set codigo_empleado = v_codigo, usuario = v_nombre, nombre_completo = v_nombre,
           area_id = p_area_id, cargo = v_cargo, grupo = v_grupo, activo = coalesce(p_activo, true)
     where id = p_id
    returning id into v_id;
    if v_id is null then raise exception 'El ejecutor no existe.'; end if;
  end if;
  return v_id;
end $$;

-- subir_adjunto (de 20261205000011_auditoria_adjuntos.sql)
create or replace function public.subir_adjunto(p_cambio_id bigint, p_nombre text, p_contenido_base64 text)
returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_nombre    text := public.limpiar_nombre_archivo(p_nombre);
  v_extension text;
  v_tipo      tipos_adjunto%rowtype;
  v_bytes     bytea;
  v_sha       text;
  v_id        bigint;
begin
  perform public.exigir_acceso(array['Administrador'], array['registrados']);

  if not exists (select 1 from cambios where id = p_cambio_id) then
    raise exception 'El cambio no existe.';
  end if;
  if (select count(*) from adjuntos where cambio_id = p_cambio_id) >= 5 then
    raise exception 'Un cambio admite como máximo 5 archivos adjuntos.';
  end if;

  v_extension := lower(substring(v_nombre from '\.([A-Za-z0-9]+)$'));
  if v_nombre = '' or left(v_nombre, 1) = '.' or v_extension is null then
    raise exception 'El nombre del archivo no es válido.';
  end if;
  select * into v_tipo from tipos_adjunto where extension = v_extension;
  if not found then
    raise exception 'Tipo de archivo no permitido. Formatos aceptados: PDF, PNG, JPG, XLSX y DOCX.';
  end if;

  -- Corta antes de decodificar: 2 MB en base64 son ~2,8 millones de caracteres
  if p_contenido_base64 is null or char_length(p_contenido_base64) > 2800000 then
    raise exception 'El archivo supera el máximo de 2 MB.';
  end if;
  begin
    v_bytes := decode(p_contenido_base64, 'base64');
  exception when others then
    raise exception 'No se pudo leer el archivo.';
  end;
  if octet_length(v_bytes) = 0 then
    raise exception 'El archivo está vacío.';
  end if;
  if octet_length(v_bytes) > v_tipo.tamano_max then
    raise exception 'El archivo supera el máximo de 2 MB.';
  end if;

  -- El contenido tiene que ser de verdad lo que dice la extensión
  if substring(v_bytes from 1 for octet_length(v_tipo.firma)) <> v_tipo.firma then
    raise exception 'El contenido no corresponde a un archivo % (la extensión no coincide).', upper(v_extension);
  end if;
  if v_extension = 'pdf' and (position(convert_to('/JavaScript', 'UTF8') in v_bytes) > 0
                              or position(convert_to('/Launch', 'UTF8') in v_bytes) > 0) then
    raise exception 'El PDF contiene acciones o código ejecutable y no se acepta.';
  end if;
  if v_extension in ('xlsx', 'docx') and position(convert_to('vbaProject.bin', 'UTF8') in v_bytes) > 0 then
    raise exception 'El documento contiene macros y no se acepta.';
  end if;

  v_sha := encode(sha256(v_bytes), 'hex');
  if exists (select 1 from adjuntos where cambio_id = p_cambio_id and sha256 = v_sha) then
    raise exception 'Ese archivo ya está adjunto a este cambio.';
  end if;

  insert into adjuntos (cambio_id, tipo_id, nombre, tamano, sha256, contenido, subido_por, subido_por_correo)
  values (p_cambio_id, v_tipo.id, v_nombre, octet_length(v_bytes), v_sha, v_bytes, auth.uid(),
          coalesce((select correo from perfiles where id = auth.uid()), session_user::text))
  returning id into v_id;
  return v_id;
end $$;

-- descargar_adjunto (de 20261205000011_auditoria_adjuntos.sql)
create or replace function public.descargar_adjunto(p_id bigint)
returns table (nombre text, mime text, contenido_base64 text)
language plpgsql security definer set search_path = public as $$
begin
  perform public.exigir_acceso(array['Aprobador', 'Administrador'], array['registrados', 'semanal']);
  if not exists (select 1 from adjuntos where id = p_id) then
    raise exception 'El archivo no existe.';
  end if;
  perform public.registrar_auditoria('DESCARGA', 'adjuntos', p_id::text, null,
    (select jsonb_build_object('cambio_id', a.cambio_id, 'nombre', a.nombre, 'sha256', a.sha256)
       from adjuntos a where a.id = p_id));
  return query
    select a.nombre, t.mime, replace(encode(a.contenido, 'base64'), E'\n', '')
    from adjuntos a join tipos_adjunto t on t.id = a.tipo_id
    where a.id = p_id;
end $$;

-- eliminar_adjunto (de 20261205000011_auditoria_adjuntos.sql)
create or replace function public.eliminar_adjunto(p_id bigint)
returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.exigir_acceso(array['Administrador'], array['registrados']);
  delete from adjuntos where id = p_id;
  if not found then
    raise exception 'El archivo no existe.';
  end if;
end $$;

-- comentar_cambio (de 20261205000011_auditoria_adjuntos.sql)
create or replace function public.comentar_cambio(p_cambio_id bigint, p_texto text)
returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_texto text := btrim(regexp_replace(coalesce(p_texto, ''), '[[:cntrl:]]', ' ', 'g'));
  v_id    bigint;
begin
  perform public.exigir_acceso(array['Aprobador', 'Administrador'], array['registrados', 'semanal']);
  if not exists (select 1 from cambios where id = p_cambio_id) then
    raise exception 'El cambio no existe.';
  end if;
  if char_length(v_texto) < 3 or char_length(v_texto) > 1000 then
    raise exception 'El comentario debe tener entre 3 y 1000 caracteres.';
  end if;
  insert into comentarios (cambio_id, autor_id, autor, texto)
  values (p_cambio_id, auth.uid(),
          coalesce((select nombre_completo from perfiles where id = auth.uid()), session_user::text), v_texto)
  returning id into v_id;
  return v_id;
end $$;

-- asignar_etiquetas (de 20261205000011_auditoria_adjuntos.sql)
create or replace function public.asignar_etiquetas(p_cambio_id bigint, p_etiquetas bigint[])
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_ids bigint[] := coalesce(p_etiquetas, '{}');
begin
  perform public.exigir_acceso(array['Administrador'], array['registrados']);
  if not exists (select 1 from cambios where id = p_cambio_id) then
    raise exception 'El cambio no existe.';
  end if;
  if exists (select 1 from unnest(v_ids) x where x not in (select id from etiquetas)) then
    raise exception 'Alguna etiqueta no existe.';
  end if;
  delete from cambio_etiquetas where cambio_id = p_cambio_id and etiqueta_id <> all (v_ids);
  insert into cambio_etiquetas (cambio_id, etiqueta_id)
  select p_cambio_id, x from unnest(v_ids) x
  on conflict do nothing;
end $$;

-- aceptar_privacidad (de 20261205000011_auditoria_adjuntos.sql)
create or replace function public.aceptar_privacidad()
returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.exigir_acceso(array['Visualizador', 'Aprobador', 'Administrador'], null);
  insert into consentimientos_privacidad (usuario_id, version)
  values (auth.uid(), public.version_privacidad())
  on conflict do nothing;
end $$;

-- modificar_registro_cambio (de 20261212000012_modificar_registro.sql)
create or replace function public.modificar_registro_cambio(
  p_id               bigint,
  p_fecha_ingreso    date,
  p_codigo_empleado  text,
  p_usuario          text,
  p_area_id          bigint,
  p_id_solicitud     text,
  p_rfc              text,
  p_ambito_id        bigint,
  p_id_rfc_bi        text,
  p_actividad        text,
  p_clasificacion_id bigint,
  p_observaciones    text
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_c          cambios%rowtype;
  v_usuario    text := btrim(coalesce(p_usuario, ''));
  v_codigo     text := nullif(btrim(coalesce(p_codigo_empleado, '')), '');
  v_solicitud  text := nullif(btrim(coalesce(p_id_solicitud, '')), '');
  v_rfc        text := nullif(btrim(coalesce(p_rfc, '')), '');
  v_bi         text := nullif(btrim(coalesce(p_id_rfc_bi, '')), '');
  v_actividad  text := btrim(coalesce(p_actividad, ''));
  v_obs        text := nullif(btrim(coalesce(p_observaciones, '')), '');
  v_requiere   boolean;
  v_emp_id     bigint;
  v_emp_codigo text;
  v_sol_id     bigint;
  v_rfc_id     bigint;
begin
  perform public.exigir_acceso(array['Administrador'], array['registrar']);

  select * into v_c from cambios where id = p_id for update;
  if not found then raise exception 'El cambio #% no existe.', p_id; end if;
  if v_c.estado = 'Aprobado' then
    raise exception 'El cambio #% está en una semana aprobada por gerencia y no se puede modificar.', p_id;
  end if;

  if p_fecha_ingreso is null then raise exception 'La fecha de ingreso es obligatoria.'; end if;
  if v_c.fecha_sesion is not null and p_fecha_ingreso > v_c.fecha_sesion then
    raise exception 'La fecha de ingreso no puede ser posterior a la fecha de sesión (%).', to_char(v_c.fecha_sesion, 'DD/MM/YYYY');
  end if;
  if v_c.fecha_ejecucion is not null and p_fecha_ingreso > v_c.fecha_ejecucion then
    raise exception 'La fecha de ingreso no puede ser posterior a la fecha de ejecución (%).', to_char(v_c.fecha_ejecucion, 'DD/MM/YYYY');
  end if;
  if v_usuario = '' then raise exception 'El usuario es obligatorio.'; end if;
  if char_length(v_actividad) < 10 then
    raise exception 'La actividad debe describirse con al menos 10 caracteres.';
  end if;
  if not exists (select 1 from areas where id = p_area_id and (activa or id = v_c.area_id)) then
    raise exception 'Selecciona un área válida.';
  end if;

  select requiere_justificacion into v_requiere from clasificaciones where id = p_clasificacion_id;
  if not found then raise exception 'Selecciona una clasificación válida.'; end if;
  if v_requiere and char_length(coalesce(v_obs, '')) < 10 then
    raise exception 'Este tipo de cambio requiere una justificación en Observaciones (mínimo 10 caracteres).';
  end if;
  if v_rfc is not null and not exists (select 1 from ambitos_rfc where id = p_ambito_id) then
    raise exception 'Indica si el RFC es Local o Regional.';
  end if;

  -- Empleado: igual que en registrar_cambio
  select id, codigo_empleado into v_emp_id, v_emp_codigo from empleados where lower(usuario) = lower(v_usuario);
  if v_emp_id is null then
    if v_codigo is not null and exists (select 1 from empleados where codigo_empleado = v_codigo) then
      raise exception 'El código de empleado % ya pertenece a otro usuario.', v_codigo;
    end if;
    insert into empleados (codigo_empleado, usuario, area_id, rol_id)
    values (v_codigo, v_usuario, p_area_id, (select id from roles where nombre = 'Ejecutor'))
    returning id into v_emp_id;
  elsif v_codigo is not null then
    if v_emp_codigo is null then
      if exists (select 1 from empleados where codigo_empleado = v_codigo) then
        raise exception 'El código de empleado % ya pertenece a otro usuario.', v_codigo;
      end if;
      update empleados set codigo_empleado = v_codigo where id = v_emp_id;
    elsif v_emp_codigo <> v_codigo then
      raise exception 'El código de empleado no coincide con el registrado para el usuario %.', v_usuario;
    end if;
  end if;

  if v_solicitud is not null then
    insert into solicitudes (codigo_solicitud) values (v_solicitud)
    on conflict (codigo_solicitud) do update set codigo_solicitud = excluded.codigo_solicitud
    returning id into v_sol_id;
  end if;

  if v_rfc is not null then
    insert into rfcs (codigo_rfc, ambito_id, id_rfc_bi) values (v_rfc, p_ambito_id, v_bi)
    on conflict (codigo_rfc) do update
      set ambito_id = excluded.ambito_id,
          id_rfc_bi = coalesce(excluded.id_rfc_bi, rfcs.id_rfc_bi)
    returning id into v_rfc_id;
  end if;

  update cambios
     set fecha_ingreso    = p_fecha_ingreso,
         empleado_id      = v_emp_id,
         area_id          = p_area_id,
         solicitud_id     = v_sol_id,
         rfc_id           = v_rfc_id,
         actividad        = v_actividad,
         clasificacion_id = p_clasificacion_id,
         observaciones    = v_obs
   where id = p_id;
end $$;

-- v_resumen_semana (de 20261121000006_autenticacion_roles.sql)
create or replace view public.v_resumen_semana as
select
  s.id as semana_id,
  s.anio,
  s.semana,
  s.fecha_inicio,
  s.fecha_fin,
  s.estado as estado_semana,
  count(c.id)::int                                                    as total_cambios,
  (count(*) filter (where c.estado = 'Por aprobar'))::int             as total_pendientes,
  (count(*) filter (where c.estado = 'Aprobado'))::int                as total_aprobados,
  (count(*) filter (where c.estado = 'Rechazado'))::int               as total_rechazados,
  (count(*) filter (where c.id is not null and not c.firmadas))::int  as total_sin_firmar,
  (select x.aprobado_por     from public.aprobaciones_semanales x where x.semana_id = s.id order by x.id desc limit 1) as aprobado_por,
  (select x.fecha_aprobacion from public.aprobaciones_semanales x where x.semana_id = s.id order by x.id desc limit 1) as fecha_aprobacion
from public.semanas s
left join public.cambios c on c.semana_id = s.id
where public.acceso(array['Visualizador', 'Aprobador', 'Administrador'], array['inicio', 'semanal'])
group by s.id;

-- v_cambios_por_usuario (de 20261121000006_autenticacion_roles.sql)
create or replace view public.v_cambios_por_usuario as
select
  s.anio,
  s.semana,
  e.usuario,
  a.nombre as area,
  count(*)::int as cambios
from public.cambios c
join public.semanas s   on s.id = c.semana_id
join public.empleados e on e.id = c.empleado_id
join public.areas a     on a.id = c.area_id
where public.acceso(array['Visualizador', 'Aprobador', 'Administrador'], array['inicio', 'semanal'])
group by s.anio, s.semana, e.id, e.usuario, a.id, a.nombre;

-- v_tablero (de 20261121000006_autenticacion_roles.sql)
create or replace view public.v_tablero as
select
  c.fecha_ingreso,
  s.anio    as semana_anio,
  s.semana  as semana_num,
  a.nombre  as area,
  cl.nombre as clasificacion,
  rc.nombre as resultado,
  c.estado,
  count(*)::int as cambios
from public.cambios c
join public.semanas s            on s.id  = c.semana_id
join public.areas a              on a.id  = c.area_id
join public.clasificaciones cl   on cl.id = c.clasificacion_id
join public.resultados_cambio rc on rc.id = c.resultado_id
where public.acceso(array['Visualizador', 'Aprobador', 'Administrador'], array['inicio', 'semanal'])
group by c.fecha_ingreso, s.anio, s.semana, a.nombre, cl.nombre, rc.nombre, c.estado;

-- v_cambios_detalle (de 20261128000007_etapas_cambio.sql)
create or replace view public.v_cambios_detalle as
select
  c.id,
  s.anio               as semana_anio,
  s.semana             as semana_num,
  c.fecha_ingreso,
  e.codigo_empleado,
  e.usuario,
  a.nombre             as area,
  a.codigo             as id_area,
  sol.codigo_solicitud as id_solicitud,
  r.codigo_rfc         as rfc,
  am.nombre            as rfc_ambito,
  r.id_rfc_bi,
  c.actividad,
  cl.nombre            as clasificacion,
  rc.nombre            as resultado,
  c.confirmacion,
  ap.aprobado_por,
  ap.fecha_aprobacion,
  c.firmadas,
  c.observaciones,
  c.estado,
  c.clasificacion_id,
  c.resultado_id,
  c.etapa,
  c.fecha_sesion,
  c.fecha_ejecucion
from public.cambios c
join public.semanas s            on s.id  = c.semana_id
join public.empleados e          on e.id  = c.empleado_id
join public.areas a              on a.id  = c.area_id
join public.clasificaciones cl   on cl.id = c.clasificacion_id
join public.resultados_cambio rc on rc.id = c.resultado_id
left join public.solicitudes sol on sol.id = c.solicitud_id
left join public.rfcs r          on r.id  = c.rfc_id
left join public.ambitos_rfc am  on am.id = r.ambito_id
left join lateral (
  select x.aprobado_por, x.fecha_aprobacion
  from public.aprobaciones_semanales x
  where x.semana_id = c.semana_id
  order by x.id desc
  limit 1
) ap on c.estado in ('Aprobado', 'Rechazado')
where public.acceso(array['Aprobador', 'Administrador'], array['registrar', 'registrados', 'semanal']);

-- v_ejecutores (de 20261130000010_catalogo_areas_ejecutores.sql)
create or replace view public.v_ejecutores as
select
  e.id,
  e.codigo_empleado as usuario_cambio,
  coalesce(e.nombre_completo, e.usuario) as nombre,
  a.id      as area_id,
  a.nombre  as area,
  a.codigo  as nomenclatura,
  e.cargo,
  e.grupo,
  e.activo
from public.empleados e
join public.areas a on a.id = e.area_id
where public.acceso(array['Administrador'], array['catalogos']);

-- v_auditoria (de 20261205000011_auditoria_adjuntos.sql)
create or replace view public.v_auditoria as
select a.id, a.fecha, a.usuario_correo, a.rol, a.accion, a.tabla, a.registro_id,
       a.datos_anteriores, a.datos_nuevos, a.ip
from public.auditoria a
where public.acceso(array['Administrador'], array['auditoria']);

-- v_adjuntos (de 20261205000011_auditoria_adjuntos.sql)
create or replace view public.v_adjuntos as
select a.id, a.cambio_id, a.nombre, t.extension, a.tamano, a.sha256,
       coalesce(p.nombre_completo, a.subido_por_correo) as subido_por, a.fecha
from public.adjuntos a
join public.tipos_adjunto t on t.id = a.tipo_id
left join public.perfiles p on p.id = a.subido_por
where public.acceso(array['Aprobador', 'Administrador'], array['registrados', 'semanal']);

-- v_comentarios (de 20261205000011_auditoria_adjuntos.sql)
create or replace view public.v_comentarios as
select c.id, c.cambio_id, c.autor, c.texto, c.fecha
from public.comentarios c
where public.acceso(array['Aprobador', 'Administrador'], array['registrados', 'semanal']);

-- v_cambio_etiquetas (de 20261205000011_auditoria_adjuntos.sql)
create or replace view public.v_cambio_etiquetas as
select ce.cambio_id, e.id as etiqueta_id, e.nombre
from public.cambio_etiquetas ce
join public.etiquetas e on e.id = ce.etiqueta_id
where public.acceso(array['Aprobador', 'Administrador'], array['registrados', 'semanal']);

-- Los aprobadores locales también aparecen en el selector «Aprobado por»
create or replace function public.listar_aprobadores()
returns table (id uuid, nombre_completo text)
language sql stable security definer set search_path = public as $$
  select p.id, p.nombre_completo
  from public.perfiles p
  where (p.rol = 'Aprobador' or (p.tipo = 'local' and 'aprobar' = any (p.pantallas)))
    and p.activo and public.mi_rol() is not null
  order by p.nombre_completo
$$;

-- Cada usuario lee su propio perfil; quien administra usuarios lee todos
drop policy "perfiles_lectura" on public.perfiles;
create policy "perfiles_lectura" on public.perfiles
  for select to authenticated
  using (id = auth.uid() or public.acceso(array['Administrador'], array['usuarios']));

-- =====================================================================
-- 5. PERMISOS DE LAS FUNCIONES NUEVAS
-- =====================================================================
revoke execute on function public.pantallas_validas() from public, anon;
revoke execute on function public.acceso(text[], text[]) from public, anon;
revoke execute on function public.exigir_acceso(text[], text[]) from public, anon, authenticated;
revoke execute on function public.validar_pantallas(text[]) from public, anon, authenticated;
revoke execute on function public.validar_contrasena_local(text) from public, anon, authenticated;
revoke execute on function public.admin_crear_usuario_local(text, text, text, text[]) from public, anon;
revoke execute on function public.admin_guardar_usuario_local(uuid, text, text[], boolean) from public, anon;
revoke execute on function public.admin_cambiar_contrasena_local(uuid, text) from public, anon;
grant execute on function public.pantallas_validas() to authenticated;
grant execute on function public.acceso(text[], text[]) to authenticated;
grant execute on function public.admin_crear_usuario_local(text, text, text, text[]) to authenticated;
grant execute on function public.admin_guardar_usuario_local(uuid, text, text[], boolean) to authenticated;
grant execute on function public.admin_cambiar_contrasena_local(uuid, text) to authenticated;

notify pgrst, 'reload schema';
