-- La tarifa ya no se captura en Flotilla: se vuelve opcional en vehículos.
-- Seguro de correr varias veces.
ALTER TABLE public.vehicles DROP CONSTRAINT IF EXISTS vehicles_daily_rate_required;
NOTIFY pgrst, 'reload schema';
