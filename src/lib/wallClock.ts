// src/lib/wallClock.ts
// Las fechas de las rentas (salida y regreso) se guardan como "hora de reloj" del negocio
// (lo que se escribe en el formulario, sin convertir). Para compararlas con "ahora" hay que usar
// la hora de reloj actual del negocio expresada igual, no la hora UTC real del servidor.

import type { SupabaseClient } from '@supabase/supabase-js'

/** "Ahora" como hora de reloj del negocio, comparable con start_date / end_date. */
export function wallNow(tz: string, at: Date = new Date()): Date {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(at)
    const g = (t: string) => Number(parts.find(p => p.type === t)?.value ?? 0)
    return new Date(Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')))
  } catch {
    return at
  }
}

/** Día (YYYY-MM-DD) de una fecha de renta o de wallNow. */
export function wallDay(d: Date | string): string {
  return new Date(d).toISOString().slice(0, 10)
}

export async function tenantWallNow(supabase: SupabaseClient, tenantId: string): Promise<Date> {
  const { data } = await supabase.from('tenants').select('timezone').eq('id', tenantId).single()
  return wallNow((data as { timezone?: string } | null)?.timezone ?? 'UTC')
}
