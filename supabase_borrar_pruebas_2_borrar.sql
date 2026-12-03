-- ═══════════════════════════════════════════════════════════════════════════
-- BORRAR PRUEBAS RECIENTES · PASO 2: BORRAR
-- ⚠ NO SE PUEDE DESHACER. Corre antes el PASO 1 (supabase_borrar_pruebas_1_revisar.sql) con la misma hora.
--
-- SE BORRA todo lo creado DESDE la hora indicada:
--   · Reservas y contratos, con sus inspecciones (fotos y daños), cambios de vehículo, cargos,
--     equipo entregado, cambios de fecha, extras y eventos del calendario.
--   · Clientes creados desde esa hora que no tengan rentas anteriores (y su lista negra).
--   · Eventos del calendario creados desde esa hora.
--   · Vehículos creados desde esa hora: SOLO si cambias incluir_vehiculos a true.
--   · La auditoría de ese periodo (incluido el registro de este borrado), si borrar_auditoria = true.
-- DESPUÉS: los vehículos que quedaron "Reservado" o "En uso" sin ninguna renta abierta vuelven a
-- "Disponible", y el equipo que estaba entregado en esas rentas vuelve a "Disponible".
-- NO SE TOCA: lo anterior a esa hora (si en una renta vieja hiciste pruebas, esa renta se queda),
-- usuarios, configuración y el negocio. Los folios siguen desde el último que quede.
-- Las fotos guardadas en Storage de esas rentas quedan sin uso (no estorban).
-- ═══════════════════════════════════════════════════════════════════════════

DO $$
DECLARE
  desde             timestamptz := '2026-12-03 08:00-07';   -- ← LA MISMA HORA QUE EN EL PASO 1
  incluir_vehiculos boolean     := false;                   -- ← true para borrar también vehículos creados desde esa hora
  borrar_auditoria  boolean     := true;                    -- ← false para conservar la auditoría
  n_res int; n_cli int; n_veh int := 0;
BEGIN
  CREATE TEMP TABLE _res  ON COMMIT DROP AS SELECT id FROM public.reservations WHERE created_at >= desde;
  CREATE TEMP TABLE _insp ON COMMIT DROP AS SELECT id FROM public.inspections WHERE reservation_id IN (SELECT id FROM _res);
  CREATE TEMP TABLE _req  ON COMMIT DROP AS SELECT id, equipment_id FROM public.rental_equipment WHERE reservation_id IN (SELECT id FROM _res);
  SELECT count(*) INTO n_res FROM _res;

  -- Inspecciones (fotos y puntos de daño primero)
  DELETE FROM public.inspection_photos        WHERE inspection_id IN (SELECT id FROM _insp);
  DELETE FROM public.inspection_damage_points WHERE inspection_id IN (SELECT id FROM _insp);
  DELETE FROM public.inspections              WHERE id IN (SELECT id FROM _insp);

  -- Todo lo que cuelga de esas rentas
  DELETE FROM public.reservation_vehicle_swaps WHERE reservation_id IN (SELECT id FROM _res);
  DELETE FROM public.rental_charges            WHERE reservation_id IN (SELECT id FROM _res);
  DELETE FROM public.calendar_events           WHERE reservation_id IN (SELECT id FROM _res)
                                                  OR rental_equipment_id IN (SELECT id FROM _req)
                                                  OR created_at >= desde;
  DELETE FROM public.rental_equipment          WHERE id IN (SELECT id FROM _req);
  UPDATE public.equipment_items SET status = 'available'
   WHERE id IN (SELECT equipment_id FROM _req) AND status = 'assigned'
     AND NOT EXISTS (SELECT 1 FROM public.rental_equipment x WHERE x.equipment_id = equipment_items.id AND x.returned_at IS NULL);
  DELETE FROM public.reservation_changes       WHERE reservation_id IN (SELECT id FROM _res);
  DELETE FROM public.reservation_extras        WHERE reservation_id IN (SELECT id FROM _res);
  IF to_regclass('public.contracts') IS NOT NULL THEN
    DELETE FROM public.contracts WHERE reservation_id IN (SELECT id FROM _res);
  END IF;
  DELETE FROM public.reservations              WHERE id IN (SELECT id FROM _res);

  -- Clientes nuevos que ya no tienen ninguna renta
  CREATE TEMP TABLE _cli ON COMMIT DROP AS
    SELECT id FROM public.clients c
    WHERE c.created_at >= desde AND NOT EXISTS (SELECT 1 FROM public.reservations r WHERE r.client_id = c.id);
  SELECT count(*) INTO n_cli FROM _cli;
  DELETE FROM public.client_blacklist WHERE client_id IN (SELECT id FROM _cli);
  DELETE FROM public.clients          WHERE id IN (SELECT id FROM _cli);

  -- Vehículos nuevos (opcional) que no están en ninguna renta
  IF incluir_vehiculos THEN
    CREATE TEMP TABLE _veh ON COMMIT DROP AS
      SELECT id FROM public.vehicles v
      WHERE v.created_at >= desde
        AND NOT EXISTS (SELECT 1 FROM public.reservations r WHERE r.vehicle_id = v.id OR r.replacement_vehicle_id = v.id)
        AND NOT EXISTS (SELECT 1 FROM public.inspections i WHERE i.vehicle_id = v.id)
        AND NOT EXISTS (SELECT 1 FROM public.reservation_vehicle_swaps s WHERE s.from_vehicle_id = v.id OR s.to_vehicle_id = v.id);
    SELECT count(*) INTO n_veh FROM _veh;
    IF to_regclass('public.vehicle_photos')    IS NOT NULL THEN DELETE FROM public.vehicle_photos    WHERE vehicle_id IN (SELECT id FROM _veh); END IF;
    IF to_regclass('public.vehicle_documents') IS NOT NULL THEN DELETE FROM public.vehicle_documents WHERE vehicle_id IN (SELECT id FROM _veh); END IF;
    DELETE FROM public.vehicle_maintenance_alerts WHERE vehicle_id IN (SELECT id FROM _veh);
    DELETE FROM public.vehicle_blocks             WHERE vehicle_id IN (SELECT id FROM _veh);
    DELETE FROM public.vehicles                   WHERE id IN (SELECT id FROM _veh);
  END IF;

  -- Vehículos que quedaron "Reservado" / "En uso" sin renta abierta → Disponible
  UPDATE public.vehicles v SET status = 'available', updated_at = now()
   WHERE v.status IN ('reserved', 'in_use') AND coalesce(v.status_locked, false) = false
     AND NOT EXISTS (SELECT 1 FROM public.reservations r
                     WHERE r.vehicle_id = v.id AND r.status NOT IN ('cancelled', 'completed'));

  -- Auditoría del periodo (la tabla está protegida: se desbloquea solo para este borrado)
  IF borrar_auditoria AND to_regclass('public.audit_events') IS NOT NULL THEN
    ALTER TABLE public.audit_events DISABLE TRIGGER audit_events_no_update;
    DELETE FROM public.audit_events WHERE occurred_at >= desde;
    ALTER TABLE public.audit_events ENABLE TRIGGER audit_events_no_update;
  END IF;

  RAISE NOTICE 'Borrado: % rentas, % clientes, % vehículos (desde %)', n_res, n_cli, n_veh, desde;
END $$;

-- Verificación: lo que queda creado desde esa hora (debe salir en 0, salvo vehículos si no los incluiste)
WITH p AS (SELECT '2026-12-03 08:00-07'::timestamptz AS desde)   -- ← LA MISMA HORA
SELECT 'reservas' AS tabla, count(*) FROM public.reservations, p WHERE created_at >= p.desde
UNION ALL SELECT 'clientes',  count(*) FROM public.clients,  p WHERE created_at >= p.desde
UNION ALL SELECT 'vehículos', count(*) FROM public.vehicles, p WHERE created_at >= p.desde;
