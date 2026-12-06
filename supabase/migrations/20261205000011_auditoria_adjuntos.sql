-- ChangePlanner TI · Semana 8 · Migración 11: app protegida
--
-- Qué agrega:
--   * BITÁCORA DE AUDITORÍA (tabla auditoria): cada alta, edición o borrado en las tablas importantes
--     queda registrado con quién, cuándo, desde qué IP y qué datos cambiaron. Solo se agrega:
--     nadie (ni el Administrador) puede editarla ni borrarla por la API, y un trigger lo impide también por SQL.
--   * CARGA DE ARCHIVOS SEGURA (adjuntos): evidencias de un cambio (PDF, PNG, JPG, XLSX, DOCX, máx. 2 MB).
--     El servidor decide el tipo por la extensión Y por la firma del contenido (bytes mágicos), limpia el
--     nombre, rechaza PDF con JavaScript y Office con macros, evita duplicados por SHA-256 y limita 5 por cambio.
--   * Comentarios y etiquetas de un cambio, y el registro de aceptación de la política de privacidad.
--
-- Nuevas tablas (7): auditoria, tipos_adjunto, adjuntos, comentarios, etiquetas, cambio_etiquetas,
--                    consentimientos_privacidad  →  21 tablas en total.
-- Todas las escrituras van por funciones que comprueban el rol con exigir_rol (migración 6).
-- Requisito: haber ejecutado las migraciones 1 a 10.

-- =====================================================================
-- 1. BITÁCORA DE AUDITORÍA
-- =====================================================================
create table public.auditoria (
  id               bigint generated always as identity primary key,
  fecha            timestamptz not null default now(),
  usuario_id       uuid,                      -- sin FK: el registro sobrevive aunque se borre la cuenta
  usuario_correo   text        not null,
  rol              text,
  accion           text        not null,
  tabla            text        not null,
  registro_id      text,
  datos_anteriores jsonb,
  datos_nuevos     jsonb,
  ip               text,
  constraint auditoria_accion_valida check (accion in ('INSERT', 'UPDATE', 'DELETE', 'DESCARGA'))
);
create index auditoria_fecha_idx on public.auditoria (fecha desc);
create index auditoria_tabla_idx on public.auditoria (tabla, registro_id);

-- IP de quien hace la petición (PostgREST pasa las cabeceras HTTP en request.headers)
create or replace function public.ip_peticion()
returns text language sql stable set search_path = public as $$
  select nullif(btrim(split_part(
           coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', ''),
           ',', 1)), '')
$$;

-- Escribe una fila en la bitácora. Uso interno (triggers y funciones); no se expone a la API.
create or replace function public.registrar_auditoria(
  p_accion text, p_tabla text, p_registro text, p_antes jsonb, p_despues jsonb
) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into auditoria (usuario_id, usuario_correo, rol, accion, tabla, registro_id,
                         datos_anteriores, datos_nuevos, ip)
  values (auth.uid(),
          coalesce((select correo from perfiles where id = auth.uid()), session_user::text),
          public.mi_rol(),
          p_accion, p_tabla, p_registro, p_antes, p_despues, public.ip_peticion());
end $$;

-- Trigger genérico: guarda el antes y el después de cada fila (sin el contenido binario de los archivos)
create or replace function public.trg_auditoria()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_antes   jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) - 'contenido' end;
  v_despues jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) - 'contenido' end;
  v_fila    jsonb := coalesce(v_despues, v_antes);
begin
  if tg_op = 'UPDATE' and (v_antes - 'updated_at') = (v_despues - 'updated_at') then
    return null; -- no cambió nada que importe
  end if;
  perform public.registrar_auditoria(
    tg_op, tg_table_name,
    coalesce(v_fila ->> 'id', concat_ws(':', v_fila ->> 'cambio_id', v_fila ->> 'etiqueta_id')),
    v_antes, v_despues);
  return null;
end $$;

-- La bitácora es de solo agregar
create or replace function public.trg_auditoria_inmutable()
returns trigger language plpgsql as $$
begin
  raise exception 'La bitácora de auditoría no se puede modificar ni borrar.' using errcode = '42501';
end $$;

create trigger auditoria_inmutable before update or delete on public.auditoria
  for each row execute function public.trg_auditoria_inmutable();
create trigger auditoria_sin_truncate before truncate on public.auditoria
  for each statement execute function public.trg_auditoria_inmutable();

-- Tablas que ya existían y quedan auditadas
create trigger auditoria_cambios after insert or update or delete on public.cambios
  for each row execute function public.trg_auditoria();
create trigger auditoria_cambios_eliminados after insert on public.cambios_eliminados
  for each row execute function public.trg_auditoria();
create trigger auditoria_perfiles after insert or update or delete on public.perfiles
  for each row execute function public.trg_auditoria();
create trigger auditoria_aprobaciones after insert or update or delete on public.aprobaciones_semanales
  for each row execute function public.trg_auditoria();
create trigger auditoria_areas after insert or update or delete on public.areas
  for each row execute function public.trg_auditoria();
create trigger auditoria_empleados after insert or update or delete on public.empleados
  for each row execute function public.trg_auditoria();

-- Solo el Administrador lee la bitácora
create or replace view public.v_auditoria as
select a.id, a.fecha, a.usuario_correo, a.rol, a.accion, a.tabla, a.registro_id,
       a.datos_anteriores, a.datos_nuevos, a.ip
from public.auditoria a
where public.mi_rol() = 'Administrador';

-- =====================================================================
-- 2. CARGA DE ARCHIVOS SEGURA
-- =====================================================================
-- Lista blanca de tipos: extensión, MIME que se devuelve al descargar y firma (primeros bytes)
create table public.tipos_adjunto (
  id         bigint generated always as identity primary key,
  extension  text    not null unique,
  mime       text    not null,
  firma      bytea   not null,
  tamano_max integer not null default 2097152,
  constraint tipos_adjunto_extension_formato check (extension ~ '^[a-z0-9]{2,5}$'),
  constraint tipos_adjunto_tamano check (tamano_max between 1 and 2097152)
);

insert into public.tipos_adjunto (extension, mime, firma) values
  ('pdf',  'application/pdf', '\x25504446'),                                   -- %PDF
  ('png',  'image/png',       '\x89504e470d0a1a0a'),
  ('jpg',  'image/jpeg',      '\xffd8ff'),
  ('jpeg', 'image/jpeg',      '\xffd8ff'),
  ('xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '\x504b0304'),   -- ZIP
  ('docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '\x504b0304');

create table public.adjuntos (
  id                bigint generated always as identity primary key,
  cambio_id         bigint      not null references public.cambios (id) on delete cascade,
  tipo_id           bigint      not null references public.tipos_adjunto (id) on delete restrict,
  nombre            text        not null,
  tamano            integer     not null,
  sha256            text        not null,
  contenido         bytea       not null,
  subido_por        uuid        references public.perfiles (id) on delete set null,
  subido_por_correo text        not null,
  fecha             timestamptz not null default now(),
  constraint adjuntos_nombre_longitud check (char_length(nombre) between 1 and 100),
  constraint adjuntos_tamano_rango    check (tamano between 1 and 2097152 and tamano = octet_length(contenido)),
  constraint adjuntos_sin_duplicados  unique (cambio_id, sha256)
);
create index adjuntos_cambio_idx on public.adjuntos (cambio_id);

create trigger auditoria_adjuntos after insert or update or delete on public.adjuntos
  for each row execute function public.trg_auditoria();

-- Deja solo un nombre de archivo seguro: sin carpetas, sin caracteres de control ni símbolos raros.
create or replace function public.limpiar_nombre_archivo(p_nombre text)
returns text language sql immutable as $$
  select left(btrim(regexp_replace(regexp_replace(
           regexp_replace(coalesce(p_nombre, ''), '^.*[\\/]', ''),          -- quita la ruta
           '[^A-Za-z0-9 ._()áéíóúÁÉÍÓÚñÑüÜ-]', '_', 'g'),                    -- solo caracteres conocidos
           '\s+', ' ', 'g'), ' .'), 100)
$$;

-- Sube una evidencia. El navegador manda el nombre y el contenido en base64; el servidor valida todo.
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
  perform public.exigir_rol(array['Administrador']);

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

-- Descarga: Aprobador y Administrador. Cada descarga queda en la bitácora.
create or replace function public.descargar_adjunto(p_id bigint)
returns table (nombre text, mime text, contenido_base64 text)
language plpgsql security definer set search_path = public as $$
begin
  perform public.exigir_rol(array['Aprobador', 'Administrador']);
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

create or replace function public.eliminar_adjunto(p_id bigint)
returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.exigir_rol(array['Administrador']);
  delete from adjuntos where id = p_id;
  if not found then
    raise exception 'El archivo no existe.';
  end if;
end $$;

-- Lista sin el contenido
create or replace view public.v_adjuntos as
select a.id, a.cambio_id, a.nombre, t.extension, a.tamano, a.sha256,
       coalesce(p.nombre_completo, a.subido_por_correo) as subido_por, a.fecha
from public.adjuntos a
join public.tipos_adjunto t on t.id = a.tipo_id
left join public.perfiles p on p.id = a.subido_por
where public.mi_rol() in ('Aprobador', 'Administrador');

-- =====================================================================
-- 3. COMENTARIOS Y ETIQUETAS DE UN CAMBIO
-- =====================================================================
create table public.comentarios (
  id          bigint generated always as identity primary key,
  cambio_id   bigint      not null references public.cambios (id) on delete cascade,
  autor_id    uuid        references public.perfiles (id) on delete set null,
  autor       text        not null,
  texto       text        not null,
  fecha       timestamptz not null default now(),
  constraint comentarios_texto_longitud check (char_length(texto) between 3 and 1000)
);
create index comentarios_cambio_idx on public.comentarios (cambio_id);
create trigger auditoria_comentarios after insert or update or delete on public.comentarios
  for each row execute function public.trg_auditoria();

create or replace function public.comentar_cambio(p_cambio_id bigint, p_texto text)
returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_texto text := btrim(regexp_replace(coalesce(p_texto, ''), '[[:cntrl:]]', ' ', 'g'));
  v_id    bigint;
begin
  perform public.exigir_rol(array['Aprobador', 'Administrador']);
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

create or replace view public.v_comentarios as
select c.id, c.cambio_id, c.autor, c.texto, c.fecha
from public.comentarios c
where public.mi_rol() in ('Aprobador', 'Administrador');

create table public.etiquetas (
  id     bigint generated always as identity primary key,
  nombre text not null unique,
  constraint etiquetas_nombre_longitud check (char_length(btrim(nombre)) between 2 and 40)
);
insert into public.etiquetas (nombre) values
  ('Seguridad'), ('Red'), ('Servidores'), ('Base de datos'), ('Aplicaciones'), ('Urgente');

create table public.cambio_etiquetas (
  cambio_id   bigint not null references public.cambios (id) on delete cascade,
  etiqueta_id bigint not null references public.etiquetas (id) on delete restrict,
  primary key (cambio_id, etiqueta_id)
);
create trigger auditoria_cambio_etiquetas after insert or delete on public.cambio_etiquetas
  for each row execute function public.trg_auditoria();

-- Deja al cambio exactamente con las etiquetas indicadas
create or replace function public.asignar_etiquetas(p_cambio_id bigint, p_etiquetas bigint[])
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_ids bigint[] := coalesce(p_etiquetas, '{}');
begin
  perform public.exigir_rol(array['Administrador']);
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

create or replace view public.v_cambio_etiquetas as
select ce.cambio_id, e.id as etiqueta_id, e.nombre
from public.cambio_etiquetas ce
join public.etiquetas e on e.id = ce.etiqueta_id
where public.mi_rol() in ('Aprobador', 'Administrador');

-- =====================================================================
-- 4. POLÍTICA DE PRIVACIDAD: quién la aceptó y cuándo
-- =====================================================================
create table public.consentimientos_privacidad (
  id         bigint generated always as identity primary key,
  usuario_id uuid        not null references public.perfiles (id) on delete cascade,
  version    text        not null,
  fecha      timestamptz not null default now(),
  constraint consentimientos_unico unique (usuario_id, version)
);
create trigger auditoria_consentimientos after insert on public.consentimientos_privacidad
  for each row execute function public.trg_auditoria();

-- Versión vigente de privacidad.html (cambiarla obliga a todos a aceptarla de nuevo)
create or replace function public.version_privacidad()
returns text language sql immutable as $$ select '2026-12' $$;

create or replace function public.privacidad_pendiente()
returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then
    return false;
  end if;
  return not exists (select 1 from consentimientos_privacidad
                     where usuario_id = auth.uid() and version = public.version_privacidad());
end $$;

create or replace function public.aceptar_privacidad()
returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.exigir_rol(array['Visualizador', 'Aprobador', 'Administrador']);
  insert into consentimientos_privacidad (usuario_id, version)
  values (auth.uid(), public.version_privacidad())
  on conflict do nothing;
end $$;

-- =====================================================================
-- 5. RLS Y PERMISOS
-- =====================================================================
alter table public.auditoria                  enable row level security;
alter table public.tipos_adjunto              enable row level security;
alter table public.adjuntos                   enable row level security;
alter table public.comentarios                enable row level security;
alter table public.etiquetas                  enable row level security;
alter table public.cambio_etiquetas           enable row level security;
alter table public.consentimientos_privacidad enable row level security;

-- Catálogos de solo lectura para usuarios con sesión
create policy "tipos_adjunto_lectura" on public.tipos_adjunto for select to authenticated using (true);
create policy "etiquetas_lectura"     on public.etiquetas     for select to authenticated using (true);

-- Nada directo sobre las tablas nuevas; solo vistas y funciones
revoke all on public.auditoria, public.tipos_adjunto, public.adjuntos, public.comentarios,
              public.etiquetas, public.cambio_etiquetas, public.consentimientos_privacidad
  from anon, authenticated;
revoke all on public.v_auditoria, public.v_adjuntos, public.v_comentarios, public.v_cambio_etiquetas
  from anon, authenticated;

grant select on public.tipos_adjunto, public.etiquetas to authenticated;
grant select on public.v_auditoria, public.v_adjuntos, public.v_comentarios, public.v_cambio_etiquetas
  to authenticated;

revoke execute on function
  public.ip_peticion(),
  public.registrar_auditoria(text, text, text, jsonb, jsonb),
  public.trg_auditoria(),
  public.trg_auditoria_inmutable(),
  public.limpiar_nombre_archivo(text),
  public.subir_adjunto(bigint, text, text),
  public.descargar_adjunto(bigint),
  public.eliminar_adjunto(bigint),
  public.comentar_cambio(bigint, text),
  public.asignar_etiquetas(bigint, bigint[]),
  public.version_privacidad(),
  public.privacidad_pendiente(),
  public.aceptar_privacidad()
  from public, anon, authenticated;

-- Vías de escritura y lectura (cada una comprueba el rol por dentro)
grant execute on function
  public.subir_adjunto(bigint, text, text),
  public.descargar_adjunto(bigint),
  public.eliminar_adjunto(bigint),
  public.comentar_cambio(bigint, text),
  public.asignar_etiquetas(bigint, bigint[]),
  public.version_privacidad(),
  public.privacidad_pendiente(),
  public.aceptar_privacidad()
  to authenticated;

notify pgrst, 'reload schema';
