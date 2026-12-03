-- ═══════════════════════════════════════════════════════════════════════════
-- Idioma del contrato impreso (Español / English)
-- Se elige al crear la reserva / contrato y en "Preparar contrato".
-- Ejecutar en Supabase → SQL Editor. Es idempotente: se puede correr varias veces.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS contract_lang text NOT NULL DEFAULT 'es';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reservations_contract_lang_check') THEN
    ALTER TABLE public.reservations
      ADD CONSTRAINT reservations_contract_lang_check CHECK (contract_lang IN ('es', 'en'));
  END IF;
END $$;

-- Que PostgREST vea la columna nueva de inmediato
NOTIFY pgrst, 'reload schema';
