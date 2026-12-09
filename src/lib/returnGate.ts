// src/lib/returnGate.ts
// Regla de la recepción final: un regreso FUERA DE FECHA solo se recibe si la oficina lo habilitó.
// (Se usa en la página y en la acción de la inspección de regreso.)

import type { SupabaseClient } from '@supabase/supabase-js'
import { returnWindow, outOfDateReason } from './returnWindow'
import type { CloseRow } from './rentalClose'
import { wallNow } from './wallClock'

export async function checkReturnAllowed(
  supabase: SupabaseClient, tenantId: string, r: CloseRow,
): Promise<{ allowed: true } | { allowed: false; reason: string }> {
  const { data: tenant } = await supabase.from('tenants').select('timezone').eq('id', tenantId).single()
  const tz = (tenant as { timezone?: string } | null)?.timezone ?? 'UTC'
  if (returnWindow(r, tz) === 'on_date') return { allowed: true }
  // Si la columna aún no existe (script SQL pendiente), no se bloquea
  const { data, error } = await supabase.from('reservations').select('return_enabled_at').eq('id', r.id).maybeSingle()
  if (error) return { allowed: true }
  if ((data as { return_enabled_at?: string | null } | null)?.return_enabled_at) return { allowed: true }
  return { allowed: false, reason: outOfDateReason(r, wallNow(tz)) }
}
