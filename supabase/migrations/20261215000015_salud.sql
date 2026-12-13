-- ChangePlanner TI · Semana 9 · Migración 15: endpoint de salud
--
-- Para el monitoreo (docs/operacion.md): una función pública que responde JSON y comprueba que la API
-- y la base de datos contestan. Se llama SIN sesión, con la clave pública en la URL:
--   GET https://xjyjouqvdwrzwsgtevkk.supabase.co/rest/v1/rpc/salud?apikey=<clave publishable>
--
-- No devuelve ningún dato del negocio (ni conteos de cambios ni usuarios): solo el estado, la versión,
-- la hora del servidor y cuánto tardó la consulta de prueba. Es STABLE para que PostgREST la acepte por GET.
--
-- Requisito: haber ejecutado las migraciones 1 a 14.

create or replace function public.salud()
returns json
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_inicio   timestamptz := clock_timestamp();
  v_catalogo int;
  v_migracion int := 15;
begin
  -- Consulta de prueba a una tabla real: si la base no responde o falta el esquema, el estado es «degradado»
  begin
    select count(*)::int into v_catalogo from public.resultados_cambio;
  exception when others then
    v_catalogo := null;
  end;

  return json_build_object(
    'estado',        case when coalesce(v_catalogo, 0) > 0 then 'ok' else 'degradado' end,
    'servicio',      'ChangePlanner TI',
    'version',       'semana-9',
    'migracion',     v_migracion,
    'base_de_datos', case when v_catalogo is null then 'error' when v_catalogo > 0 then 'ok' else 'sin catalogos' end,
    'hora_servidor', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'consulta_ms',   round((extract(epoch from clock_timestamp() - v_inicio) * 1000)::numeric, 2)
  );
end;
$$;

comment on function public.salud() is
  'Endpoint de salud (semana 9): estado de la API y la base, sin datos del negocio. Público (anon).';

revoke all on function public.salud() from public;
grant execute on function public.salud() to anon, authenticated;
