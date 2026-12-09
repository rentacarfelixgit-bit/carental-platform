// src/lib/auxiliarScope.ts
// Qué rentas puede ver y atender el AUXILIAR en "Insp. de Veh." (y solo esas, aunque escriba el enlace):
//  - Por entregar: rentas confirmadas cuya salida es HOY.
//  - Retornos en fecha: rentas en uso cuyo regreso acordado es HOY (dentro de las 4 h de tolerancia).
//  - Retornos habilitados: rentas en uso fuera de fecha que el agente habilitó en la oficina.
//  - Cambios de vehículo en proceso.
// Los agentes, administradores y el propietario pueden atender cualquier renta.

import type { SupabaseClient } from '@supabase/supabase-js'
import { returnWindow } from './returnWindow'
import { wallNow, wallDay } from './wallClock'
import { receivedAt } from './returnReceived'
import type { CloseRow } from './rentalClose'

type ScopeRow = CloseRow & { status: string }

export function isDeliveryToday(startDate: string, tz: string, now: Date = wallNow(tz)) {
  return wallDay(startDate) === wallDay(now)
}

/** ¿Esta renta está en la lista del auxiliar hoy? */
export async function auxiliarCanAttend(supabase: SupabaseClient, tenantId: string, rentalId: string): Promise<boolean> {
  const [{ data: r }, { data: tenant }, { count: swaps }] = await Promise.all([
    supabase.from('reservations').select('id, status, start_date, end_date, total_amount, daily_rate, price_breakdown')
      .eq('id', rentalId).eq('tenant_id', tenantId).maybeSingle(),
    supabase.from('tenants').select('timezone').eq('id', tenantId).single(),
    supabase.from('reservation_vehicle_swaps').select('id', { count: 'exact', head: true })
      .eq('reservation_id', rentalId).eq('tenant_id', tenantId).eq('status', 'in_progress'),
  ])
  if (!r) return false
  if ((swaps ?? 0) > 0) return true
  const row = r as unknown as ScopeRow
  const tz = (tenant as { timezone?: string } | null)?.timezone ?? 'UTC'
  if (row.status === 'confirmed') return isDeliveryToday(row.start_date, tz)
  if (row.status !== 'active') return false
  if (await receivedAt(supabase, tenantId, rentalId)) return false
  if (returnWindow(row, tz) === 'on_date') return true
  const { data: en, error } = await supabase.from('reservations').select('return_enabled_at').eq('id', rentalId).maybeSingle()
  return !error && !!(en as { return_enabled_at?: string | null } | null)?.return_enabled_at
}
