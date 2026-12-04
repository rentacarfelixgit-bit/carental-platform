-- ═══════════════════════════════════════════════════════════════════════════
-- BORRAR TODO MENOS LOS CLIENTES Y LOS VEHÍCULOS
-- ⚠ NO SE PUEDE DESHACER. Recomendado antes: Supabase → Database → Backups, confirmar que hay un respaldo reciente.
-- Correr completo en Supabase → SQL Editor.
--
-- SE BORRA: reservas y contratos (folios vuelven a R-0001 y C-0001), inspecciones con fotos y daños,
--           cambios de vehículo, cargos, equipo entregado, inventario de equipo, cambios de fecha,
--           eventos del calendario, alertas de mantenimiento y bloqueos de vehículos,
--           lista negra y la auditoría.
-- SE CONSERVA: los CLIENTES (todos sus datos), los VEHÍCULOS de la flotilla con sus fotos de
--              carrocería y sus documentos (matrícula y seguro), y lo indispensable para entrar al
--              sistema: el negocio (tenants) con su Configuración, funciones activas y los usuarios.
-- Todos los vehículos quedan "Disponible" (sin rentas no puede haber reservados ni en uso).
-- Las fotos de inspecciones guardadas en Storage quedan sin uso: se pueden vaciar desde
-- Supabase → Storage (bucket inspection-photos). NO vacíes vehicle-photos ni vehicle-documents.
-- ═══════════════════════════════════════════════════════════════════════════

DO $$
DECLARE
  targets text[] := ARRAY[
    'reservation_vehicle_swaps','rental_charges','rental_equipment','equipment_items',
    'reservation_changes','calendar_events','inspection_photos','inspection_damage_points',
    'inspections','contracts','reservation_extras','reservations','client_blacklist',
    'vehicle_blocks','vehicle_maintenance_alerts',
    'audit_logs','audit_events'];
  protect text[] := ARRAY['clients','vehicles','vehicle_photos','vehicle_documents','tenants','tenant_features','users'];
  added   text[];
BEGIN
  -- Solo las que existen en esta base
  SELECT array_agg(x) INTO targets FROM unnest(targets) x WHERE to_regclass('public.' || x) IS NOT NULL;

  -- Agregar en cadena las tablas que dependen de alguna de la lista (llaves foráneas)
  LOOP
    SELECT array_agg(DISTINCT src.relname::text) INTO added
    FROM pg_constraint c
    JOIN pg_class src ON src.oid = c.conrelid
    JOIN pg_class dst ON dst.oid = c.confrelid
    JOIN pg_namespace ns ON ns.oid = src.relnamespace AND ns.nspname = 'public'
    WHERE c.contype = 'f' AND dst.relname = ANY (targets) AND NOT (src.relname = ANY (targets));
    EXIT WHEN added IS NULL;
    targets := targets || added;
  END LOOP;

  -- Seguridad: si clientes, vehículos, usuarios o el negocio quedaran en la lista, se detiene sin borrar nada
  IF targets && protect THEN
    RAISE EXCEPTION 'Se detuvo sin borrar nada: una tabla que se conserva quedó en la lista (%)', targets;
  END IF;

  -- La auditoría está protegida contra borrado: se desbloquea solo durante esta limpieza
  IF to_regclass('public.audit_events') IS NOT NULL THEN
    ALTER TABLE public.audit_events DISABLE TRIGGER audit_events_no_truncate;
  END IF;

  RAISE NOTICE 'Tablas que se vacían: %', array_to_string(targets, ', ');
  EXECUTE 'TRUNCATE TABLE ' ||
    (SELECT string_agg(format('public.%I', x), ', ') FROM unnest(targets) x) ||
    ' RESTART IDENTITY';

  IF to_regclass('public.audit_events') IS NOT NULL THEN
    ALTER TABLE public.audit_events ENABLE TRIGGER audit_events_no_truncate;
  END IF;

  -- Vehículos: sin rentas, todos quedan Disponibles (y sin estado fijado a mano)
  UPDATE public.vehicles SET status = 'available', status_locked = false, updated_at = now();
END $$;

-- ── Verificación: todo en 0 menos clientes, vehículos, negocio y usuarios ─────
SELECT 'reservas y contratos' AS tabla, COUNT(*) FROM public.reservations
UNION ALL SELECT 'inspecciones',         COUNT(*) FROM public.inspections
UNION ALL SELECT 'eventos calendario',   COUNT(*) FROM public.calendar_events
UNION ALL SELECT 'inventario de equipo', COUNT(*) FROM public.equipment_items
UNION ALL SELECT 'lista negra',          COUNT(*) FROM public.client_blacklist
UNION ALL SELECT 'alertas de mantenimiento', COUNT(*) FROM public.vehicle_maintenance_alerts
UNION ALL SELECT '(se conserva) CLIENTES', COUNT(*) FROM public.clients
UNION ALL SELECT '(se conserva) VEHÍCULOS', COUNT(*) FROM public.vehicles
UNION ALL SELECT '(se conserva) usuarios', COUNT(*) FROM public.users
UNION ALL SELECT '(se conserva) negocio',  COUNT(*) FROM public.tenants;
