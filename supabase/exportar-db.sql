-- ChangePlanner TI · Exportación de la base REAL a docs/db-export.json (formato del módulo 3)
--
-- Cómo usarla:
--   1. En Supabase abre SQL Editor, pega esta consulta completa y presiona Run.
--   2. Copia el valor de la única celda del resultado (columna db_export).
--   3. Pégalo como contenido completo de docs/db-export.json y súbelo al repositorio.
--
-- Solo lee el catálogo de PostgreSQL y cuenta filas: no modifica nada.
-- Incluye solo el esquema public (las tablas del negocio); deja fuera auth, storage y los demás
-- esquemas del servicio. Las relaciones solo cuentan llaves foráneas entre tablas de public.
with t as (
  select c.oid, c.relname as nombre, c.relrowsecurity as rls
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r'
),
fk as (
  select k.*
  from pg_constraint k
  where k.contype = 'f'
    and k.conrelid in (select oid from t)
    and k.confrelid in (select oid from t)
)
select jsonb_pretty(jsonb_build_object(
  'proyecto',          'ChangePlanner TI',
  'generado_at',       to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
  'motor',             'PostgreSQL ' || current_setting('server_version') || ' (Supabase)',
  'esquema',           'public',
  'fuente',            'Base de producción en Supabase, exportada con supabase/exportar-db.sql',
  'control_acceso',    'servidor',
  'verificacion_path', 'supabase/migrations/20261121000006_autenticacion_roles.sql',
  'roles_app',         jsonb_build_array('Visualizador', 'Aprobador', 'Administrador'),
  'resumen', jsonb_build_object(
    'tablas',                (select count(*) from t),
    'tablas_con_pk',         (select count(*) from t where exists
                                (select 1 from pg_index i where i.indrelid = t.oid and i.indisprimary)),
    'relaciones',            (select count(*) from fk),
    'indices',               (select count(*) from pg_index i where i.indrelid in (select oid from t)),
    'tablas_con_datos',      (select count(*) from t
                               where (xpath('/row/n/text()', query_to_xml(
                                 format('select count(*) as n from public.%I', t.nombre), false, true, '')))[1]::text::bigint > 0),
    'tablas_con_rls',        (select count(*) from t where t.rls),
    'tablas_con_politicas',  (select count(distinct p.tablename) from pg_policies p where p.schemaname = 'public')
  ),
  'tablas', (
    select jsonb_agg(jsonb_build_object(
      'nombre', t.nombre,
      'filas',  (xpath('/row/n/text()', query_to_xml(
                  format('select count(*) as n from public.%I', t.nombre), false, true, '')))[1]::text::bigint,
      'rls',    t.rls,
      'llave_primaria', (
        select jsonb_agg(a.attname order by a.attnum)
        from pg_index i
        join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
        where i.indrelid = t.oid and i.indisprimary),
      'columnas', (
        select jsonb_agg(jsonb_build_object(
          'nombre', a.attname,
          'tipo',   format_type(a.atttypid, a.atttypmod),
          'nulo',   not a.attnotnull,
          'pk',     exists (select 1 from pg_index i
                            where i.indrelid = t.oid and i.indisprimary and a.attnum = any (i.indkey))
        ) order by a.attnum)
        from pg_attribute a
        where a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped),
      'indices', (
        select jsonb_agg(jsonb_build_object(
          'nombre',     ic.relname,
          'unico',      i.indisunique,
          'primario',   i.indisprimary,
          'definicion', pg_get_indexdef(i.indexrelid)
        ) order by ic.relname)
        from pg_index i
        join pg_class ic on ic.oid = i.indexrelid
        where i.indrelid = t.oid),
      'relaciones', coalesce((
        select jsonb_agg(jsonb_build_object(
          'nombre',                 fk.conname,
          'columnas',               (select jsonb_agg(a.attname order by x.ord)
                                     from unnest(fk.conkey) with ordinality x(num, ord)
                                     join pg_attribute a on a.attrelid = fk.conrelid and a.attnum = x.num),
          'tabla_referenciada',     rt.relname,
          'columnas_referenciadas', (select jsonb_agg(a.attname order by x.ord)
                                     from unnest(fk.confkey) with ordinality x(num, ord)
                                     join pg_attribute a on a.attrelid = fk.confrelid and a.attnum = x.num),
          'al_borrar', case fk.confdeltype when 'c' then 'cascade' when 'n' then 'set null'
                                           when 'r' then 'restrict' when 'd' then 'set default'
                                           else 'no action' end
        ) order by fk.conname)
        from fk
        join pg_class rt on rt.oid = fk.confrelid
        where fk.conrelid = t.oid), '[]'::jsonb),
      'politicas_rls', coalesce((
        select jsonb_agg(jsonb_build_object(
          'nombre',    p.policyname,
          'comando',   p.cmd,
          'roles',     to_jsonb(p.roles),
          'condicion', p.qual
        ) order by p.policyname)
        from pg_policies p
        where p.schemaname = 'public' and p.tablename = t.nombre), '[]'::jsonb)
    ) order by t.nombre)
    from t)
)) as db_export;
