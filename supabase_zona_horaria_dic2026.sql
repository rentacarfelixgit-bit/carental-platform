-- Zona horaria del negocio: República Dominicana (UTC-4, sin horario de verano).
-- Con 'UTC' la hora que se llena sola al abrir un contrato salía 4 horas adelantada,
-- y después de las 8 p. m. el sistema creía que ya era el día siguiente.
-- Solo cambia los negocios que siguen en UTC. Seguro de correr varias veces.
UPDATE public.tenants
SET timezone = 'America/Santo_Domingo'
WHERE timezone IS NULL OR timezone = 'UTC';

SELECT name, timezone FROM public.tenants;
