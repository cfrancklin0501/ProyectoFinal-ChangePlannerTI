-- ChangePlanner TI · Semana 9 · Migración 12: modificar todos los datos del registro de un cambio
--
-- Pedido del cliente: desde «Registrar cambio» se consulta un cambio ya ingresado y se corrigen sus datos
-- de registro (etapa 1). Hasta ahora actualizar_cambio solo cambiaba actividad, clasificación y observaciones;
-- la fecha, el solicitante, el área y los códigos quedaban fijos aunque se hubieran escrito mal.
--
-- Reglas (las mismas que al registrar, más las de un cambio que ya existe):
--   * Solo el Administrador (exigir_rol y el trigger cambios_permisos).
--   * Un cambio aprobado por gerencia no se modifica; tampoco se puede mover a una semana aprobada
--     (trigger cambios_antes, que además rechaza fechas futuras).
--   * La fecha de ingreso no puede quedar después de la fecha de sesión ni de la de ejecución.
--   * El área debe estar activa, salvo que sea la misma que ya tenía el cambio.
--   * El empleado se busca por usuario y, si no existe, se crea, igual que en registrar_cambio.
--   * La etapa, el resultado, la confirmación y las firmas no se tocan aquí: siguen en avanzar_etapa.
--   * La bitácora de auditoría (migración 11) registra el antes y el después por su trigger.
--
-- Requisito: haber ejecutado las migraciones 1 a 11.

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
  perform public.exigir_rol(array['Administrador']);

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

comment on function public.modificar_registro_cambio(bigint, date, text, text, bigint, text, text, bigint, text, text, bigint, text) is
  'Corrige los datos de registro (etapa 1) de un cambio no aprobado. Solo Administrador. No cambia la etapa ni el resultado.';

revoke execute on function public.modificar_registro_cambio(bigint, date, text, text, bigint, text, text, bigint, text, text, bigint, text) from public, anon;
grant  execute on function public.modificar_registro_cambio(bigint, date, text, text, bigint, text, text, bigint, text, text, bigint, text) to authenticated;

notify pgrst, 'reload schema';
