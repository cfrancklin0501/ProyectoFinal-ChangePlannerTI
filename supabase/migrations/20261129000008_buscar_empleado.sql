-- ChangePlanner TI · Semana 7 · Migración 8: completar usuario y área desde el código de empleado
--
-- Hallazgo grave H3 de la prueba con usuarios (docs/pruebas-usuarios.md):
-- al registrar un cambio había que escribir el usuario y elegir el área aunque el empleado ya existía.
-- Esta función devuelve SOLO el usuario y el área de UN empleado a partir de su código, para que el
-- formulario los complete (y su código tal como está guardado, para que el registro coincida). La tabla empleados sigue cerrada al navegador (no hay select directo).
--
-- Requisito: haber ejecutado las migraciones 1 a 7.

create or replace function public.buscar_empleado(p_codigo text)
returns table (codigo_empleado text, usuario text, area_id bigint, id_area text, area text, area_activa boolean)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_codigo text := btrim(coalesce(p_codigo, ''));
begin
  -- Solo quien registra cambios (Administrador) necesita esta consulta
  perform public.exigir_rol(array['Administrador']);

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

comment on function public.buscar_empleado(text) is
  'H3: usuario y área de un empleado por su código (sin correo ni otros datos). Exige rol Administrador.';

revoke execute on function public.buscar_empleado(text) from public, anon;
grant  execute on function public.buscar_empleado(text) to authenticated;

notify pgrst, 'reload schema';
