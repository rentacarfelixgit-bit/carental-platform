-- ═══════════════════════════════════════════════════════════════════════════
-- Roles nuevos: Propietario y Auxiliar
--   propietario → El dueño: ve y modifica todo
--   admin       → Administrador / facilitador: mismos permisos que el propietario
--   operator    → "Agente de renta" en pantalla (se conserva el valor para los usuarios existentes)
--   auxiliar    → Entrega y recibe vehículos
-- Ejecutar en Supabase → SQL Editor. Es idempotente: se puede correr varias veces.
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'propietario';
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'auxiliar';

-- Tipo de alerta de mantenimiento nuevo: "Avería"
ALTER TYPE public.alert_type ADD VALUE IF NOT EXISTS 'breakdown';

-- Auditoría: el propietario también puede leerla (igual que el administrador)
DROP POLICY IF EXISTS "audit_admins_read" ON public.audit_events;
CREATE POLICY "audit_admins_read" ON public.audit_events FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.id = public.audit_session_uid()
      AND u.tenant_id = audit_events.tenant_id
      AND u.role::text IN ('admin', 'superadmin', 'propietario')
      AND coalesce(u.active, true)
  )
);

-- Que PostgREST vea los cambios de inmediato
NOTIFY pgrst, 'reload schema';
