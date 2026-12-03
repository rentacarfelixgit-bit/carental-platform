// src/lib/returnWindow.ts
// ¿El vehículo se puede recibir directamente en "Insp. de Veh." o debe pasar por la oficina?
//  - EN FECHA: el regreso acordado es hoy (o ya pasó pero dentro de las 4 h de tolerancia)
//    y no cambia lo que se cobra → aparece solo en "Retornos en fecha".
//  - FUERA DE FECHA: adelantado (antes del día acordado), atrasado (más de 4 h) o sin fecha de
//    retorno → el agente de renta lo habilita en la oficina y aparece en "Retornos fuera de fecha".

import { previewClose, type CloseRow } from './rentalClose'
import { isOpenEnded } from './openEnded'

export type ReturnWindow = 'on_date' | 'out_of_date'

export function returnWindow(r: CloseRow, tz: string, now: Date = new Date()): ReturnWindow {
  if (isOpenEnded(r.end_date)) return 'out_of_date'
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: tz }) // YYYY-MM-DD
  const dueDayReached = day.format(new Date(r.end_date)) <= day.format(now)
  return dueDayReached && previewClose(r, now).kind === 'none' ? 'on_date' : 'out_of_date'
}

/** Texto corto del motivo por el que está fuera de fecha */
export function outOfDateReason(r: CloseRow, now: Date = new Date()): string {
  const k = previewClose(r, now).kind
  return k === 'open' ? 'Sin fecha de retorno' : k === 'late' ? 'Regreso atrasado' : 'Regreso adelantado'
}
