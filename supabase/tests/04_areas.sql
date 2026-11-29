-- Pruebas de integración · Catálogo de áreas (migración 9): las 8 áreas reales que ejecutan cambios
begin;
select plan(3);

select results_eq(
  $$ select nombre from public.areas where activa order by nombre $$,
  $$ values ('Banca Moderna'::text), ('Infraestructura'), ('Medios de Pago'), ('Plataformas Distribuidas'),
            ('Seguridad de la Información'), ('Seguridad TI'), ('Sistemas Centrales'), ('Telecomunicaciones') $$,
  'las áreas activas son exactamente las 8 áreas reales');

select is((select nombre from public.areas where codigo = 'A01'), 'Telecomunicaciones',
  'las áreas existentes conservan su código al renombrarse');

select is(
  (select count(*)::int from public.empleados e left join public.areas a on a.id = e.area_id where a.id is null), 0,
  'ningún empleado quedó sin área');

select * from finish();
rollback;
