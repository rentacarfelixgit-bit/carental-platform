// src/lib/returnReceived.ts
// Recepción del vehículo ≠ cierre del contrato.
// Al guardar la inspección de regreso (checkin) el vehículo queda RECIBIDO, pero la renta sigue
// "En uso" hasta que el agente de renta presiona "Cerrar contrato" en la oficina.

import type { SupabaseClient } from '@supabase/supabase-js'

/** Cuándo se recibió el vehículo (inspección de regreso principal, no la de un cambio de vehículo). */
export async function receivedAt(supabase: SupabaseClient, tenantId: string, reservationId: string): Promise<string | null> {
  const { data } = await supabase.from('inspections').select('completed_at')
    .eq('tenant_id', tenantId).eq('reservation_id', reservationId)
    .eq('type', 'checkin').is('swap_id', null)
    .order('completed_at', { ascending: false }).limit(1).maybeSingle()
  return (data as { completed_at?: string | null } | null)?.completed_at ?? null
}

/** De estas rentas, cuáles ya tienen el vehículo recibido. */
export async function receivedIds(supabase: SupabaseClient, tenantId: string, reservationIds: string[]): Promise<Set<string>> {
  if (reservationIds.length === 0) return new Set()
  const { data } = await supabase.from('inspections').select('reservation_id')
    .eq('tenant_id', tenantId).eq('type', 'checkin').is('swap_id', null)
    .in('reservation_id', reservationIds)
  return new Set((data ?? []).map(r => (r as { reservation_id: string }).reservation_id))
}
