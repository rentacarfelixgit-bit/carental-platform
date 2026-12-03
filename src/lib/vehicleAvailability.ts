// src/lib/vehicleAvailability.ts
// Vehículos libres para asignar a una renta (reserva o contrato) que todavía no se entrega.
// Lo usan:
//  - "Asignar / cambiar vehículo" en la ficha de la reserva o contrato (agente / admin)
//  - La entrega (inspección de salida), donde el auxiliar elige o cambia el vehículo
// Un vehículo está libre si: está activo, no está en mantenimiento / retenido / en uso,
// no tiene otra renta abierta que se encime, no tiene un bloqueo encimado y no está apartado
// por un cambio de vehículo en proceso.

import type { SupabaseClient } from '@supabase/supabase-js'

export interface AssignableVehicle {
  id: string; plates: string; brand: string; model: string; year: number; color: string; daily_rate: number | null
}

export async function listAssignableVehicles(
  supabase: SupabaseClient,
  tenantId: string,
  opts: { from: string; to: string; excludeReservationId?: string },
): Promise<AssignableVehicle[]> {
  const { from, to, excludeReservationId } = opts

  let busyQ = supabase.from('reservations').select('vehicle_id')
    .eq('tenant_id', tenantId)
    .not('vehicle_id', 'is', null)
    .not('status', 'in', '("cancelled","completed")')
    .lt('start_date', to).gt('end_date', from)
  if (excludeReservationId) busyQ = busyQ.neq('id', excludeReservationId)

  const [{ data: busy }, { data: openSwaps }, { data: blocks }, { data: vehicles }] = await Promise.all([
    busyQ,
    supabase.from('reservation_vehicle_swaps').select('to_vehicle_id')
      .eq('tenant_id', tenantId).eq('status', 'in_progress'),
    supabase.from('vehicle_blocks').select('vehicle_id')
      .eq('tenant_id', tenantId).lt('start_date', to).gt('end_date', from),
    supabase.from('vehicles')
      .select('id, plates, brand, model, year, color, daily_rate')
      .eq('tenant_id', tenantId).eq('active', true)
      .not('status', 'in', '("maintenance","retained","in_use")')
      .order('brand').order('model'),
  ])

  const exclude = new Set<string>([
    ...(busy ?? []).map(x => x.vehicle_id as string),
    ...(openSwaps ?? []).map(x => x.to_vehicle_id as string),
    ...(blocks ?? []).map(x => x.vehicle_id as string),
  ].filter(Boolean))

  return ((vehicles ?? []) as AssignableVehicle[]).filter(v => !exclude.has(v.id))
}

/**
 * Pone el vehículo en una renta que aún no se entrega (o lo cambia) y ajusta el estado de los vehículos:
 * el nuevo queda "reservado" y el anterior vuelve a "disponible" si no tiene otra renta abierta.
 * La tarifa y el total de la renta NO cambian (se usa la tarifa que se capturó en la renta).
 * Valida que el vehículo esté libre para el período.
 */
export async function assignVehicleToRental(
  supabase: SupabaseClient,
  tenantId: string,
  rental: { id: string; vehicle_id: string | null; start_date: string; end_date: string },
  vehicleId: string,
  opts: { from?: string; markStatus?: 'reserved' | 'none' } = {},
): Promise<{ error?: string }> {
  if (rental.vehicle_id === vehicleId) return {}

  const free = await listAssignableVehicles(supabase, tenantId, {
    from: opts.from ?? rental.start_date, to: rental.end_date, excludeReservationId: rental.id,
  })
  if (!free.some(v => v.id === vehicleId)) return { error: 'Ese vehículo ya no está disponible para el período de la renta.' }

  const { error } = await supabase.from('reservations')
    .update({ vehicle_id: vehicleId, updated_at: new Date().toISOString() })
    .eq('id', rental.id).eq('tenant_id', tenantId)
  if (error) return { error: `No se pudo asignar el vehículo: ${error.message}` }

  const now = new Date().toISOString()
  if (opts.markStatus !== 'none') {
    await supabase.from('vehicles').update({ status: 'reserved', updated_at: now })
      .eq('id', vehicleId).eq('tenant_id', tenantId).eq('status_locked', false)
  }

  // El vehículo anterior queda libre si no tiene otra renta abierta
  if (rental.vehicle_id) {
    const { count } = await supabase.from('reservations').select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId).eq('vehicle_id', rental.vehicle_id).neq('id', rental.id)
      .not('status', 'in', '("cancelled","completed")')
    if (!count) {
      await supabase.from('vehicles').update({ status: 'available', updated_at: now })
        .eq('id', rental.vehicle_id).eq('tenant_id', tenantId).eq('status', 'reserved').eq('status_locked', false)
    }
  }
  return {}
}
