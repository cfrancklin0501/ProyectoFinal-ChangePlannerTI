-- ChangePlanner TI · Semana 9 · Migración 14: Estatus RFC y pestaña MCI
--
-- Pedido del cliente: la pestaña «Resumen semanal» pasa a llamarse «MCI» y muestra, para un rango de fechas,
-- una tabla dinámica y una gráfica de los cambios por Área y «Estatus RFC» (como el reporte que se presenta
-- a gerencia). El Estatus RFC es un catálogo nuevo que se elige al registrar o modificar un cambio.
--
-- Requisito: haber ejecutado las migraciones 1 a 13.

-- =====================================================================
-- 1. CATÁLOGO ESTATUS RFC
-- =====================================================================
create table public.estatus_rfc (
  id     bigint generated always as identity primary key,
  nombre text    not null unique,
  orden  int     not null,
  color  text    not null,
  activo boolean not null default true,
  constraint estatus_rfc_color_valido check (color ~ '^#[0-9A-Fa-f]{6}$')
);
comment on table public.estatus_rfc is 'Estatus del RFC para el reporte MCI (tabla dinámica y gráfica por área). color: el de la gráfica.';

insert into public.estatus_rfc (nombre, orden, color) values
  ('Cancelado',                           1, '#FFE699'),
  ('En Curso',                            2, '#DDEBF7'),
  ('Pendiente de Aprobación Local HN',    3, '#FFC000'),
  ('Pendiente de Aprobación Regional BI', 4, '#8CF0F5'),
  ('Pendiente de Ejecución',              5, '#2F8FEF'),
  ('Pendiente de Aprobación Técnica BI',  6, '#00B4C8'),
  ('Ejecutado',                           7, '#0B2E59'),
  ('Fallido',                             8, '#E00000');

alter table public.estatus_rfc enable row level security;
create policy "catalogo_estatus_rfc_lectura" on public.estatus_rfc for select to authenticated using (true);
grant select on public.estatus_rfc to authenticated;

-- =====================================================================
-- 2. ESTATUS EN CADA CAMBIO
-- =====================================================================
alter table public.cambios add column estatus_rfc_id bigint references public.estatus_rfc (id);
create index cambios_estatus_rfc_idx on public.cambios (estatus_rfc_id);

-- Igual que en la migración 3, pero el Estatus RFC se puede actualizar también en un cambio ya aprobado
-- (el seguimiento del RFC sigue después de la aprobación de gerencia).
create or replace function public.trg_cambios_antes()
returns trigger language plpgsql as $$
declare
  v_sem semanas%rowtype;
begin
  if tg_op = 'INSERT' or new.fecha_ingreso is distinct from old.fecha_ingreso then
    if new.fecha_ingreso > current_date then
      raise exception 'La fecha de ingreso no puede ser futura.';
    end if;
    new.semana_id := public.obtener_o_crear_semana(new.fecha_ingreso);
    select * into v_sem from public.semanas where id = new.semana_id;
    if v_sem.estado = 'Aprobada' then
      raise exception 'La semana % de % ya fue aprobada por gerencia; no se pueden registrar más cambios en ella.',
        v_sem.semana, v_sem.anio;
    end if;
  end if;

  if tg_op = 'UPDATE' then
    if old.estado = 'Aprobado' and new.estado = 'Aprobado'
       and (to_jsonb(new) - 'estatus_rfc_id' - 'updated_at') <> (to_jsonb(old) - 'estatus_rfc_id' - 'updated_at') then
      raise exception 'Un cambio aprobado por gerencia no se puede modificar.';
    end if;
    new.updated_at := now();
  end if;
  return new;
end $$;

-- Cambios que ya existían: el estatus que corresponde a su etapa y resultado
update public.cambios c
   set estatus_rfc_id = (select id from public.estatus_rfc where nombre =
     case
       when rc.nombre in ('Fallido', 'Revertido') then 'Fallido'
       when c.etapa = 'Ejecutado'                 then 'Ejecutado'
       when c.etapa = 'Aprobado en sesión'        then 'Pendiente de Ejecución'
       else 'En Curso'
     end)
  from public.resultados_cambio rc
 where rc.id = c.resultado_id;

-- Un cambio nuevo sin estatus empieza «En Curso»
create or replace function public.trg_estatus_rfc_inicial()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.estatus_rfc_id is null then
    select id into new.estatus_rfc_id from estatus_rfc where nombre = 'En Curso';
  end if;
  return new;
end $$;
create trigger cambios_estatus_rfc_inicial before insert on public.cambios
  for each row execute function public.trg_estatus_rfc_inicial();

-- Cambiar el estatus (Registrar cambio y Cambios registrados). El trigger de permisos de cambios también lo exige.
create or replace function public.cambiar_estatus_rfc(p_id bigint, p_estatus_id bigint)
returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.exigir_acceso(array['Administrador'], array['registrar', 'registrados']);
  if not exists (select 1 from estatus_rfc where id = p_estatus_id and activo) then
    raise exception 'Elige un Estatus RFC válido.';
  end if;
  update cambios set estatus_rfc_id = p_estatus_id where id = p_id;
  if not found then
    raise exception 'El cambio no existe.';
  end if;
end $$;
revoke execute on function public.cambiar_estatus_rfc(bigint, bigint) from public, anon;
grant execute on function public.cambiar_estatus_rfc(bigint, bigint) to authenticated;

-- =====================================================================
-- 3. VISTAS
-- =====================================================================
-- Detalle: se agregan estatus_rfc_id y estatus_rfc al final (el resto igual que en la migración 13)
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
  c.fecha_ejecucion,
  c.estatus_rfc_id,
  er.nombre            as estatus_rfc
from public.cambios c
join public.semanas s            on s.id  = c.semana_id
join public.empleados e          on e.id  = c.empleado_id
join public.areas a              on a.id  = c.area_id
join public.clasificaciones cl   on cl.id = c.clasificacion_id
join public.resultados_cambio rc on rc.id = c.resultado_id
left join public.solicitudes sol on sol.id = c.solicitud_id
left join public.rfcs r          on r.id  = c.rfc_id
left join public.ambitos_rfc am  on am.id = r.ambito_id
left join public.estatus_rfc er  on er.id = c.estatus_rfc_id
left join lateral (
  select x.aprobado_por, x.fecha_aprobacion
  from public.aprobaciones_semanales x
  where x.semana_id = c.semana_id
  order by x.id desc
  limit 1
) ap on c.estado in ('Aprobado', 'Rechazado')
where public.acceso(array['Aprobador', 'Administrador'], array['registrar', 'registrados', 'semanal']);;

-- MCI: conteo por día, área y estatus (datos agregados, sin actividades ni personas)
create or replace view public.v_mci as
select
  c.fecha_ingreso,
  a.nombre  as area,
  er.nombre as estatus,
  er.orden  as estatus_orden,
  er.color  as estatus_color,
  count(*)::int as cambios
from public.cambios c
join public.areas a        on a.id  = c.area_id
join public.estatus_rfc er on er.id = c.estatus_rfc_id
where public.acceso(array['Visualizador', 'Aprobador', 'Administrador'], array['semanal'])
group by c.fecha_ingreso, a.nombre, er.nombre, er.orden, er.color;
grant select on public.v_mci to authenticated;

notify pgrst, 'reload schema';
