'use server'

// src/app/dashboard/reservas/[id]/vehicleActions.ts
// Asignar o cambiar el vehículo de una reserva / contrato que todavía no se entrega.
// (Con el vehículo ya entregado se usa "Cambiar vehículo", que lleva inspecciones.)
// La tarifa y el total no cambian: se respeta la tarifa capturada en la renta.

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { canHandleVehicles, isLimitedRole } from '@/lib/roles'
import { listAssignableVehicles, assignVehicleToRental, type AssignableVehicle } from '@/lib/vehicleAvailability'

const NOT_DELIVERED = ['pending', 'confirmed']

async function ctxFor(reservationId: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data: profile } = await supabase.from('users').select('tenant_id, role').eq('id', user.id).single()
  if (!profile?.tenant_id) return null
  // Desde la ficha: agentes y administradores (el auxiliar elige el vehículo al entregar)
  if (!canHandleVehicles(profile.role) || isLimitedRole(profile.role)) return null
  const { data: rental } = await supabase.from('reservations')
    .select('id, status, vehicle_id, start_date, end_date')
    .eq('id', reservationId).eq('tenant_id', profile.tenant_id).maybeSingle()
  if (!rental) return null
  return { supabase, tenantId: profile.tenant_id as string, rental }
}

/** Vehículos libres para el período de la renta */
export async function listVehiclesForRental(reservationId: string): Promise<AssignableVehicle[]> {
  const ctx = await ctxFor(reservationId)
  if (!ctx || !NOT_DELIVERED.includes(ctx.rental.status)) return []
  return listAssignableVehicles(ctx.supabase, ctx.tenantId, {
    from: ctx.rental.start_date, to: ctx.rental.end_date, excludeReservationId: ctx.rental.id,
  })
}

export async function assignVehicle(reservationId: string, vehicleId: string): Promise<{ success?: boolean; error?: string }> {
  const ctx = await ctxFor(reservationId)
  if (!ctx) return { error: 'No autorizado' }
  if (!NOT_DELIVERED.includes(ctx.rental.status))
    return { error: 'El vehículo ya se entregó. Para cambiarlo usa "Cambiar vehículo".' }
  if (!/^[0-9a-f-]{36}$/i.test(vehicleId)) return { error: 'Vehículo inválido' }

  const res = await assignVehicleToRental(ctx.supabase, ctx.tenantId, ctx.rental, vehicleId)
  if (res.error) return res

  revalidatePath(`/dashboard/reservas/${reservationId}`)
  revalidatePath('/dashboard/reservas')
  revalidatePath('/dashboard/contratos')
  revalidatePath('/dashboard/inspeccion-vehiculos')
  revalidatePath('/dashboard/flota')
  return { success: true }
}

/**
 * Habilitar (o quitar) la recepción de un regreso FUERA DE FECHA: adelantado, atrasado o sin fecha
 * de retorno. Lo hace el agente de renta en la oficina; entonces la renta aparece en
 * "Insp. de Veh." → "Retornos fuera de fecha" para que el agente o el auxiliar reciba el vehículo.
 */
export async function setReturnEnabled(reservationId: string, enabled: boolean): Promise<{ success?: boolean; error?: string }> {
  const ctx = await ctxFor(reservationId)
  if (!ctx) return { error: 'No autorizado' }
  if (ctx.rental.status !== 'active') return { error: 'Solo se puede habilitar la recepción de una renta en uso.' }
  const { data: { user } } = await ctx.supabase.auth.getUser()

  const { error } = await ctx.supabase.from('reservations')
    .update(enabled
      ? { return_enabled_at: new Date().toISOString(), return_enabled_by: user?.id ?? null }
      : { return_enabled_at: null, return_enabled_by: null })
    .eq('id', reservationId).eq('tenant_id', ctx.tenantId)
  if (error) {
    if (/return_enabled/.test(error.message)) return { error: 'Falta correr supabase_habilitar_recepcion_dic2026.sql en Supabase.' }
    return { error: error.message }
  }
  revalidatePath(`/dashboard/reservas/${reservationId}`)
  revalidatePath('/dashboard/inspeccion-vehiculos')
  return { success: true }
}
