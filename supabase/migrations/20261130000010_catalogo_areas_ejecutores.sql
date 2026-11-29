-- ChangePlanner TI · Pedido del cliente · Migración 10: administrar áreas y ejecutores desde el portal
--
-- El cliente necesita una página para:
--   * agregar áreas nuevas que ejecutan cambios (y que aparezcan para seleccionarlas al registrar);
--   * agregar a los usuarios que ejecutan los cambios, con la estructura de su Excel:
--       usuario de cambio (código, ej. 61166) · Nombre · Área · Nomenclatura · Cargo · Grupo · Estado
--
-- Decisiones:
--   * La NOMENCLATURA del área (ej. SEGTI) es su "ID Área": se guarda en areas.codigo.
--   * El "usuario de cambio" es el código de empleado (empleados.codigo_empleado). Al escribirlo en
--     Registrar cambio se completan nombre y área (función buscar_empleado, migración 8).
--   * El nombre del ejecutor es su "usuario" en la app (empleados.usuario y nombre_completo).
--   * Nada se borra: áreas y ejecutores se desactivan (Estado), así los cambios ya registrados no se pierden.
--   * Solo el Administrador escribe, y siempre por funciones que comprueban su rol en el servidor.
--
-- Requisito: haber ejecutado las migraciones 1 a 9.

-- =====================================================================
-- 1. COLUMNAS NUEVAS Y REGLAS
-- =====================================================================
alter table public.empleados
  add column cargo text,
  add column grupo text;

-- Nomenclatura: mayúsculas, números, guion o guion bajo (2 a 15). Las actuales A01…A08 cumplen.
alter table public.areas
  add constraint areas_nomenclatura_formato check (codigo ~ '^[A-Z0-9_-]{2,15}$');

-- =====================================================================
-- 2. ÁREAS
-- =====================================================================
-- Crea (p_id null) o actualiza un área. Devuelve su id.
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
  perform public.exigir_rol(array['Administrador']);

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

-- =====================================================================
-- 3. EJECUTORES (empleados que realizan los cambios)
-- =====================================================================
-- Crea (p_id null) o actualiza un ejecutor. Devuelve su id.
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
  perform public.exigir_rol(array['Administrador']);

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

-- Lista de ejecutores para la página (sin correos). Solo Administrador.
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
where public.mi_rol() = 'Administrador';

-- =====================================================================
-- 4. PERMISOS
-- =====================================================================
revoke execute on function public.admin_guardar_area(bigint, text, text, boolean) from public, anon;
revoke execute on function public.admin_guardar_ejecutor(bigint, text, text, bigint, text, text, boolean) from public, anon;
grant  execute on function public.admin_guardar_area(bigint, text, text, boolean) to authenticated;
grant  execute on function public.admin_guardar_ejecutor(bigint, text, text, bigint, text, text, boolean) to authenticated;
revoke all on public.v_ejecutores from anon;
grant  select on public.v_ejecutores to authenticated;

notify pgrst, 'reload schema';
