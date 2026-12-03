-- ═══════════════════════════════════════════════════════════════════════════
-- Reservas y contratos sin vehículo asignado
-- El vehículo se puede asignar después: desde la reserva / contrato abierto (agente o admin)
-- o al entregar (auxiliar, en la inspección de salida).
-- Ejecutar en Supabase → SQL Editor. Es idempotente: se puede correr varias veces.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE public.reservations ALTER COLUMN vehicle_id DROP NOT NULL;

-- Que PostgREST vea el cambio de inmediato
NOTIFY pgrst, 'reload schema';
