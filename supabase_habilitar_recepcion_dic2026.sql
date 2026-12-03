-- ═══════════════════════════════════════════════════════════════════════════
-- Inspección de vehículos: recepción "fuera de fecha" habilitada por la oficina
-- Un regreso adelantado, atrasado o sin fecha de retorno debe pasar por la oficina:
-- el agente de renta lo habilita y entonces aparece en "Insp. de Veh." para recibirlo.
-- Ejecutar en Supabase → SQL Editor. Es idempotente: se puede correr varias veces.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS return_enabled_at timestamptz;
ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS return_enabled_by uuid REFERENCES public.users(id);

-- Que PostgREST vea las columnas nuevas de inmediato
NOTIFY pgrst, 'reload schema';
