-- ═══════════════════════════════════════════════════════════════════════════
-- Fotos del vehículo: UN juego actual por vehículo (una foto por vista + fotos de daños)
--  · Las fotos se suben en Flotilla o en la inspección (entrega / recepción).
--  · Por cada vista (frente, trasera, laterales, interior) solo hay UNA foto actual; al subir una
--    nueva, la anterior queda como "anterior" (solo para comparar) y la más vieja se descarta.
--  · Las fotos de daños ("Otro") se suman hasta que se eliminen en Flotilla.
-- Ejecutar completo en Supabase → SQL Editor. Es idempotente: se puede correr varias veces.
-- ═══════════════════════════════════════════════════════════════════════════

-- 1. Columnas nuevas
ALTER TABLE public.vehicle_photos ADD COLUMN IF NOT EXISTS bucket        text NOT NULL DEFAULT 'vehicle-photos';
ALTER TABLE public.vehicle_photos ADD COLUMN IF NOT EXISTS inspection_id uuid REFERENCES public.inspections(id) ON DELETE SET NULL;
ALTER TABLE public.vehicle_photos ADD COLUMN IF NOT EXISTS superseded_at timestamptz;   -- null = foto actual
CREATE INDEX IF NOT EXISTS idx_vehicle_photos_current ON public.vehicle_photos(vehicle_id) WHERE superseded_at IS NULL;

-- 2. Si ya había varias fotos de la misma vista, solo la más reciente queda como actual
UPDATE public.vehicle_photos vp SET superseded_at = now()
 WHERE vp.superseded_at IS NULL
   AND vp.angle IN ('front', 'rear', 'left', 'right', 'interior')
   AND EXISTS (SELECT 1 FROM public.vehicle_photos x
               WHERE x.vehicle_id = vp.vehicle_id AND x.angle = vp.angle AND x.superseded_at IS NULL
                 AND (x.created_at > vp.created_at OR (x.created_at = vp.created_at AND x.id > vp.id)));

-- 3. Vehículos sin fotos en Flotilla: toman las de su última inspección con fotos
INSERT INTO public.vehicle_photos (vehicle_id, tenant_id, storage_path, angle, bucket, inspection_id, created_at)
SELECT i.vehicle_id, i.tenant_id, ip.storage_path, ip.angle, 'inspection-photos', i.id, coalesce(ip.uploaded_at, i.completed_at)
FROM public.inspections i
JOIN public.inspection_photos ip ON ip.inspection_id = i.id
WHERE i.vehicle_id IS NOT NULL
  AND i.id = (SELECT i2.id FROM public.inspections i2
              WHERE i2.vehicle_id = i.vehicle_id
                AND EXISTS (SELECT 1 FROM public.inspection_photos p2 WHERE p2.inspection_id = i2.id)
              ORDER BY i2.completed_at DESC LIMIT 1)
  AND NOT EXISTS (SELECT 1 FROM public.vehicle_photos vp WHERE vp.vehicle_id = i.vehicle_id);

NOTIFY pgrst, 'reload schema';
