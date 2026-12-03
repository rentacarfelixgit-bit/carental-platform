-- ═══════════════════════════════════════════════════════════════════════════
-- BORRAR PRUEBAS RECIENTES · PASO 1: REVISAR (no borra nada)
-- Muestra lo que se creó desde la hora indicada y que el PASO 2 borraría.
--
-- 1) Cambia la hora de abajo (línea "desde"). Formato: 'AAAA-MM-DD HH:MM' + zona horaria.
--    -07 = hora de Hermosillo. Ejemplo: desde hoy 3 de diciembre a las 8:00 a. m. → '2026-12-03 08:00-07'
-- 2) Corre este archivo en Supabase → SQL Editor y revisa la lista.
-- 3) Si todo lo de la lista es de prueba, corre supabase_borrar_pruebas_2_borrar.sql con la MISMA hora.
-- ═══════════════════════════════════════════════════════════════════════════

WITH p AS (SELECT '2026-12-03 08:00-07'::timestamptz AS desde)   -- ← CAMBIA LA HORA AQUÍ
SELECT 'Reserva / contrato' AS que,
       CASE WHEN r.origin = 'walk_in' THEN 'C-' ELSE 'R-' END || lpad(r.number::text, 4, '0') AS folio,
       c.full_name AS detalle, r.status::text AS estado,
       to_char(r.created_at AT TIME ZONE 'America/Hermosillo', 'DD/MM HH24:MI') AS creado_hermosillo
FROM public.reservations r
LEFT JOIN public.clients c ON c.id = r.client_id, p
WHERE r.created_at >= p.desde
UNION ALL
SELECT 'Cliente', '', c.full_name, '',
       to_char(c.created_at AT TIME ZONE 'America/Hermosillo', 'DD/MM HH24:MI')
FROM public.clients c, p
WHERE c.created_at >= p.desde
  AND NOT EXISTS (SELECT 1 FROM public.reservations r WHERE r.client_id = c.id AND r.created_at < p.desde)
UNION ALL
SELECT 'Vehículo (solo si activas incluir_vehiculos en el paso 2)', v.plates, v.brand || ' ' || v.model, v.status::text,
       to_char(v.created_at AT TIME ZONE 'America/Hermosillo', 'DD/MM HH24:MI')
FROM public.vehicles v, p
WHERE v.created_at >= p.desde
UNION ALL
SELECT 'Evento de calendario', '', e.title, '',
       to_char(e.created_at AT TIME ZONE 'America/Hermosillo', 'DD/MM HH24:MI')
FROM public.calendar_events e, p
WHERE e.created_at >= p.desde
ORDER BY 1, 5;
