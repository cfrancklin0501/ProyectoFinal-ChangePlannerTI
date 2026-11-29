-- ChangePlanner TI · Pedido del cliente · Migración 9: nombres reales de las áreas que ejecutan los cambios
--
-- Las 6 áreas de la migración 1 tenían nombres de ejemplo. Las áreas reales son 8:
--   Banca Moderna, Infraestructura, Medios de Pago, Plataformas Distribuidas,
--   Seguridad de la Información, Seguridad TI, Sistemas Centrales, Telecomunicaciones.
--
-- Se RENOMBRAN las 6 existentes (se conserva su id y su código), así los empleados y los cambios
-- ya registrados siguen apuntando a su área sin tocar la tabla cambios. Se agregan las 2 que faltan.
--
-- Requisito: haber ejecutado las migraciones 1 a 8.

update public.areas a
   set nombre = v.nombre
  from (values
    ('A01', 'Telecomunicaciones'),           -- antes: Redes y Comunicaciones
    ('A02', 'Seguridad TI'),                 -- antes: Seguridad Informática
    ('A03', 'Infraestructura'),              -- antes: Servidores e Infraestructura
    ('A04', 'Sistemas Centrales'),           -- antes: Bases de Datos
    ('A05', 'Plataformas Distribuidas'),     -- antes: Soporte Técnico
    ('A06', 'Seguridad de la Información')   -- antes: Telefonía y Colaboración
  ) as v(codigo, nombre)
 where a.codigo = v.codigo;

insert into public.areas (codigo, nombre) values
  ('A07', 'Banca Moderna'),
  ('A08', 'Medios de Pago')
on conflict (codigo) do update set nombre = excluded.nombre, activa = true;

-- Las 8 áreas quedan activas
update public.areas set activa = true
 where codigo in ('A01', 'A02', 'A03', 'A04', 'A05', 'A06', 'A07', 'A08');

notify pgrst, 'reload schema';
