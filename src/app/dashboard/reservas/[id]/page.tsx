// src/app/dashboard/reservas/[id]/page.tsx
// Detalle de reserva — Server Component

import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import StatusBadge from '../StatusBadge'
import ReservationActions from './ReservationActions'
import ContratoButton from './ContratoButton'
import AssignVehicleButton from './AssignVehicleButton'
import ReturnEnableButton from './ReturnEnableButton'
import { loadVehicleDocuments, VEHICLE_DOC_LABELS } from '@/lib/vehicleDocuments'
import { returnWindow, outOfDateReason } from '@/lib/returnWindow'
import { wallNow } from '@/lib/wallClock'
import { receivedAt } from '@/lib/returnReceived'
import type { CloseRow } from '@/lib/rentalClose'
import { isLimitedRole } from '@/lib/roles'
import AuditHistoryLink from '@/components/dashboard/AuditHistoryLink'
import { rentalFolio, rentalSection, rentalTitle } from '@/lib/rentalLabels'
import { BREAKDOWN_SELECT, resolveBreakdown, getReservationPrices, getPriceCatalog, catalogFromBreakdown, mergeCatalog, getDropoffLocations } from '@/lib/reservationPrices'
import { fmtUSD, fmtLocal, fmtRate, fmtPayment, toLocal, paymentToUSD, rentalRate, getCurrencySettings } from '@/lib/currency'
import { parseCalendarReturn, calendarHref } from '@/lib/calendarReturn'
import RentalEvents from '../calendario/RentalEvents'
import ChangeReturnDateButton from './ChangeReturnDateButton'
import { SWAP_REASONS, type SwapReason } from '@/lib/vehicleSwap'
import RentalEquipmentSection, { type RentalEquipmentRow, type RentalChargeRow } from './RentalEquipmentSection'
import { EVENT_PEOPLE_SELECT, eventPeople, type CalendarEventRow, type CalendarEventType } from '@/lib/calendarEvents'
import { isOpenEnded, effectiveEnd } from '@/lib/openEnded'
import { isAdminRole } from '@/lib/roles'

const EXTRA_LABELS: Record<string, string> = {
  gps:          'GPS',
  baby_seat:    'Silla para bebé',
  extra_driver: 'Conductor adicional',
  custom:       'Extra personalizado',
}

interface Props {
  params: Promise<{ id: string }>
  searchParams: Promise<{ cambio?: string; from?: string; mes?: string; dia?: string }>
}

export default async function ReservaDetailPage({ params, searchParams }: Props) {
  const { id } = await params
  const sp = await searchParams
  const { cambio } = sp
  const fromCalendar = parseCalendarReturn(sp)

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: profile } = await supabase
    .from('users')
    .select('tenant_id, role')
    .eq('id', user.id)
    .single()

  if (!profile?.tenant_id) redirect('/login')

  const isAdmin = isAdminRole(profile.role)

  const [
    { data: reservationRaw, error: reservationError, missingColumns },
    { data: rawEvents },
    { data: changes },
    { data: rawEquipment },
    { data: rawCharges },
    { data: openSwap },
    { data: tenantRow },
  ] = await Promise.all([
    (async () => {
      const base = `
        id, number, origin, start_date, end_date, status, notes, internal_notes, created_at, confirmed_at,
        total_amount, daily_rate, cash_payment, card_payment, payment_method,
        clients ( id, full_name, id_number, phone, email, license_number, passport_number, address, city, state, zip_code, local_phone, local_address ),
        vehicles ( id, plates, brand, model, year, color ),
        reservation_extras ( id, extra_type, description )`
      const contractCols = `${BREAKDOWN_SELECT},
        folio, approval_number, prepared_by, driver_age, client_has_pets, insurance_deductible,
        additional_driver_license, additional_driver_phone, additional_driver2_license, additional_driver2_phone,
        exchange_rate, cash_payment_currency, card_payment_currency`
      const q = (cols: string) => supabase.from('reservations').select(cols)
        .eq('id', id).eq('tenant_id', profile.tenant_id).single()
      const full = await q(`${base}, ${contractCols}`)
      // Si aún no se aplicó el script SQL (columna inexistente), abrir igual con las columnas de siempre
      if (full.error && (full.error.code === '42703' || /does not exist/i.test(full.error.message))) {
        const fallback = await q(base)
        return { ...fallback, missingColumns: full.error.message }
      }
      return { ...full, missingColumns: null as string | null }
    })(),
    supabase
      .from('calendar_events')
      .select(`id, type, title, notes, event_date, event_time, reservation_id, done, ${EVENT_PEOPLE_SELECT}`)
      .eq('reservation_id', id)
      .eq('tenant_id', profile.tenant_id)
      .order('event_date')
      .order('event_time', { ascending: true, nullsFirst: true }),
    supabase
      .from('reservation_changes')
      .select('id, type, old_end_date, new_end_date, old_total, suggested_total, new_total, reason, details, created_at, creator:users!reservation_changes_created_by_fkey ( full_name )')
      .eq('reservation_id', id)
      .eq('tenant_id', profile.tenant_id)
      .order('created_at', { ascending: false }),
    supabase
      .from('rental_equipment')
      .select(`id, assigned_at, returned_at, return_condition, return_notes,
        equipment_items ( code, type, name ),
        assigner:users!rental_equipment_assigned_by_fkey ( full_name ),
        returner:users!rental_equipment_returned_by_fkey ( full_name )`)
      .eq('reservation_id', id)
      .eq('tenant_id', profile.tenant_id)
      .order('assigned_at'),
    supabase
      .from('rental_charges')
      .select('id, concept, amount, reason, photo_paths, created_at, creator:users!rental_charges_created_by_fkey ( full_name )')
      .eq('reservation_id', id)
      .eq('tenant_id', profile.tenant_id)
      .order('created_at'),
    supabase
      .from('reservation_vehicle_swaps')
      .select('id, to_vehicle:vehicles!reservation_vehicle_swaps_to_vehicle_id_fkey ( brand, model, plates )')
      .eq('reservation_id', id)
      .eq('tenant_id', profile.tenant_id)
      .eq('status', 'in_progress')
      .maybeSingle(),
    supabase.from('tenants').select('settings, timezone').eq('id', profile.tenant_id).single(),
  ])

  // Una columna que falta en la BD hace fallar la consulta: mostrarlo en lugar de redirigir en silencio
  if (reservationError && reservationError.code !== 'PGRST116') {
    return (
      <div className="p-6 max-w-2xl mx-auto">
        <div className="bg-red-50 border border-red-200 rounded-xl p-5 text-sm text-red-800 space-y-2">
          <p className="font-semibold">No se pudo cargar la renta.</p>
          <p className="font-mono text-xs break-words">{reservationError.message}</p>
          {/column .* does not exist/i.test(reservationError.message) && (
            <p>Falta aplicar en Supabase (SQL Editor) el script <b>supabase_contrato_desglose_oct2026.sql</b> de la raíz del proyecto.</p>
          )}
        </div>
      </div>
    )
  }
  if (!reservationRaw) redirect('/dashboard/reservas')
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const reservation = reservationRaw as any

  // Idioma del contrato (consulta aparte: si aún no existe la columna, queda en español)
  const { data: langRow } = await supabase.from('reservations').select('contract_lang')
    .eq('id', id).eq('tenant_id', profile.tenant_id).maybeSingle()
  const savedContractLang: 'es' | 'en' = (langRow as { contract_lang?: string } | null)?.contract_lang === 'en' ? 'en' : 'es'

  // Recepción: ¿en fecha o fuera de fecha (debe habilitarla la oficina)? (consulta aparte, tolera columna inexistente)
  const { data: retRow } = await supabase.from('reservations')
    .select('return_enabled_at, enabler:users!reservations_return_enabled_by_fkey ( full_name )')
    .eq('id', id).eq('tenant_id', profile.tenant_id).maybeSingle()
  const returnEnabledAt = (retRow as { return_enabled_at?: string | null } | null)?.return_enabled_at ?? null
  // Vehículo ya recibido (inspección de regreso) → el contrato espera a que se cierre en la oficina
  const vehicleReceivedAt = reservation.status === 'active' ? await receivedAt(supabase, profile.tenant_id, id) : null
  const returnEnabler = (() => {
    const e = (retRow as { enabler?: { full_name: string } | { full_name: string }[] | null } | null)?.enabler
    return (Array.isArray(e) ? e[0] : e)?.full_name ?? null
  })()
  const tenantTz = (tenantRow as { timezone?: string } | null)?.timezone ?? 'UTC'

  // Documentos del vehículo (matrícula y seguro) para enviarlos al cliente
  const vehicleIdForDocs = (reservation.vehicles as { id?: string } | null)?.id
  const vehicleDocs = vehicleIdForDocs ? await loadVehicleDocuments(supabase, vehicleIdForDocs) : []

  const client  = reservation.clients  as unknown as {
    id: string; full_name: string; id_number: string; phone: string | null; email: string | null;
    license_number: string | null; passport_number: string | null;
    address: string | null; city: string | null; state: string | null;
    zip_code: string | null; local_phone: string | null; local_address: string | null;
  } | null
  const vehicle = reservation.vehicles as unknown as { id: string; plates: string; brand: string; model: string; year: number; color: string } | null
  const extras  = (reservation.reservation_extras ?? []) as { id: string; extra_type: string; description: string | null }[]

  const section = rentalSection(reservation.origin)
  const rentalLabel = [rentalFolio(reservation.origin, reservation.number), client?.full_name, vehicle ? `${vehicle.brand} ${vehicle.model} ${vehicle.plates}` : null]
    .filter(Boolean).join(' · ')
  const linkedEvents: CalendarEventRow[] = (rawEvents ?? []).map(e => ({
    id: e.id, title: e.title, notes: e.notes, event_date: e.event_date, event_time: e.event_time,
    reservation_id: e.reservation_id, done: e.done,
    ...eventPeople(e as unknown as Record<string, unknown>),
    type: e.type as CalendarEventType, rental_label: rentalLabel,
  }))
  const todayStr = wallNow(tenantTz).toISOString().slice(0, 10)

  // ── Equipo entregado y cargos adicionales ───────────────────────────────
  const personName = (v: unknown) => {
    const o = (Array.isArray(v) ? v[0] : v) as { full_name?: string } | null
    return o?.full_name ?? null
  }
  const equipmentRows: RentalEquipmentRow[] = (rawEquipment ?? []).map(r => {
    const it = (Array.isArray(r.equipment_items) ? r.equipment_items[0] : r.equipment_items) as unknown as { code: string; type: string; name: string | null } | null
    return {
      id: r.id, code: it?.code ?? '—', type: it?.type ?? 'other', name: it?.name ?? null,
      assignedAt: r.assigned_at, assignedBy: personName(r.assigner),
      returnedAt: r.returned_at, returnedBy: personName(r.returner),
      condition: r.return_condition, returnNotes: r.return_notes,
    }
  })
  const chargePaths = (rawCharges ?? []).flatMap(c => (c.photo_paths ?? []) as string[])
  const signed: Record<string, string> = {}
  if (chargePaths.length) {
    const { data: urls } = await supabase.storage.from('inspection-photos').createSignedUrls(chargePaths, 3600)
    urls?.forEach(u => { if (u.path && u.signedUrl) signed[u.path] = u.signedUrl })
  }
  const chargeRows: RentalChargeRow[] = (rawCharges ?? []).map(c => ({
    id: c.id, concept: c.concept, amount: Number(c.amount), reason: c.reason,
    createdAt: c.created_at, createdBy: personName(c.creator),
    photos: ((c.photo_paths ?? []) as string[]).map(p => signed[p]).filter(Boolean),
  }))
  const chargesTotal = chargeRows.reduce((s, c) => s + c.amount, 0)
  const isContract = reservation.origin === 'walk_in'

  const nights = Math.ceil(
    (new Date(effectiveEnd(reservation.start_date, reservation.end_date)).getTime() - new Date(reservation.start_date).getTime()) / (1000 * 60 * 60 * 24)
  )

  return (
    <div className="p-6 max-w-3xl mx-auto">
      {missingColumns && (
        <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800">
          Falta aplicar en Supabase (SQL Editor) el script <b>supabase_contrato_desglose_oct2026.sql</b>.
          Mientras tanto la renta se muestra, pero el contrato no guardará el desglose ni los datos del modal.
          <span className="block mt-1 font-mono opacity-70 break-words">{missingColumns}</span>
        </div>
      )}
      {/* Encabezado */}
      <div className="mb-6">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mb-4">
          {fromCalendar && (
            <Link href={calendarHref(fromCalendar)} className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:text-blue-700">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 19.5L3 12m0 0l7.5-7.5M3 12h18" />
              </svg>
              Calendario
              <span className="font-normal text-gray-500">
                · {new Date(`${fromCalendar.mes}-${String(fromCalendar.dia ?? 1).padStart(2, '0')}T12:00:00`)
                    .toLocaleDateString('es-MX', fromCalendar.dia ? { day: 'numeric', month: 'long', year: 'numeric' } : { month: 'long', year: 'numeric' })}
              </span>
            </Link>
          )}
          <Link href={section.href} className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700">
            {!fromCalendar && (
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 19.5L3 12m0 0l7.5-7.5M3 12h18" />
              </svg>
            )}
            {fromCalendar ? `Ver todas las ${section.label.toLowerCase()}` : section.label}
          </Link>
        </div>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-gray-900">
              {rentalTitle(reservation.origin, reservation.status)}
              <span className="ml-2 font-mono text-base text-gray-500">{rentalFolio(reservation.origin, reservation.number)}</span>
            </h1>
            {reservation.status === 'confirmed' && (
              <p className="text-sm text-gray-500 mt-0.5">
                Se entrega desde <Link href="/dashboard/inspeccion-vehiculos" className="text-blue-600 hover:underline">Inspección de vehículos</Link>; al guardar la inspección de salida pasa a &quot;En uso&quot;.
              </p>
            )}
          </div>
          <StatusBadge status={reservation.status} origin={reservation.origin} />
        </div>
      </div>

      {/* Recepción: en fecha (aparece sola en Insp. de Veh.) o fuera de fecha (la oficina la habilita) */}
      {reservation.status === 'active' && vehicleReceivedAt && (
        <div className="mb-4 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          <span className="font-medium">Vehículo recibido</span> el {new Date(vehicleReceivedAt).toLocaleString('es-DO', { timeZone: tenantTz, dateStyle: 'short', timeStyle: 'short' })}.
          {' '}El contrato sigue abierto: revisa cargos y pagos y presiona <span className="font-medium">Cerrar contrato</span>.
        </div>
      )}
      {reservation.status === 'active' && !vehicleReceivedAt && (() => {
        const row = reservation as unknown as CloseRow
        if (returnWindow(row, tenantTz) === 'on_date') {
          return (
            <div className="mb-4 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
              Regreso en fecha: <Link href="/dashboard/inspeccion-vehiculos" className="font-medium underline">Inspección de vehículos</Link> para recibir el vehículo.
            </div>
          )
        }
        const canEnable = !isLimitedRole(profile.role)
        return returnEnabledAt ? (
          <div className="mb-4 rounded-xl border border-green-200 bg-green-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-sm text-green-800">
              <span className="font-medium">{outOfDateReason(row, wallNow(tenantTz))}</span> · recepción habilitada
              {returnEnabler ? ` por ${returnEnabler}` : ''} el {new Date(returnEnabledAt).toLocaleString('es-DO', { timeZone: tenantTz, dateStyle: 'short', timeStyle: 'short' })} 
              <strong> </strong> <Link href="/dashboard/inspeccion-vehiculos" className="font-medium underline">Inspección de vehículos</Link>.
            </p>
            {canEnable && <ReturnEnableButton reservationId={reservation.id} enabled />}
          </div>
        ) : (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-sm text-red-800">
              <span className="font-medium">{outOfDateReason(row, wallNow(tenantTz))}</span>: habilita la recepción.
            </p>
             {canEnable && <ReturnEnableButton reservationId={reservation.id} enabled={false} />}
          </div>
        )
      })()}

      {/* Cambio de vehículo: terminado / en proceso */}
      {cambio === 'ok' && !openSwap && (
        <div className="mb-4 p-3 rounded-lg border border-green-200 bg-green-50 text-sm text-green-800">
          Cambio de vehículo completado. La renta ya está con {vehicle ? `${vehicle.brand} ${vehicle.model} · ${vehicle.plates}` : 'el vehículo nuevo'}.
        </div>
      )}
      {openSwap && (() => {
        const tv = (Array.isArray(openSwap.to_vehicle) ? openSwap.to_vehicle[0] : openSwap.to_vehicle) as { brand: string; model: string; plates: string } | null
        return (
          <div className="mb-4 p-3 rounded-lg border border-blue-200 bg-blue-50 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-blue-900">
              <span className="font-medium">Cambio de vehículo en proceso</span>
              {tv && <> → {tv.brand} {tv.model} · {tv.plates}</>}. Faltan las inspecciones.
            </p>
            <Link href={`/dashboard/reservas/${id}/cambio-vehiculo`} className="text-sm px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium">
              Continuar
            </Link>
          </div>
        )
      })()}

      {/* Acciones de estado */}
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <ReservationActions
          reservationId={reservation.id}
          currentStatus={reservation.status}
          origin={reservation.origin}
          isAdmin={isAdmin}
          canClose={!!vehicleReceivedAt && !isLimitedRole(profile.role)}
        />
        {reservation.status === 'active' && !openSwap && !vehicleReceivedAt && (
          <Link
            href={`/dashboard/reservas/${reservation.id}/cambio-vehiculo`}
            className="inline-flex items-center gap-1.5 text-sm px-3 py-2 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 21L3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5" />
            </svg>
            Cambiar vehículo
          </Link>
        )}
        {['pending', 'confirmed', 'active'].includes(reservation.status) && (
          <ChangeReturnDateButton
            reservationId={reservation.id}
            endDate={reservation.end_date}
            kindLabel={isContract ? 'renta' : 'reserva'}
          />
        )}
        {(isAdminRole(profile.role)) && <AuditHistoryLink recordId={reservation.id} />}
        <ContratoButton
          reservationId={reservation.id}
          defaultPrices={getReservationPrices(tenantRow?.settings)}
          currency={getCurrencySettings(tenantRow?.settings)}
          dropoffLocations={getDropoffLocations(tenantRow?.settings)}
          catalog={mergeCatalog(
            // Conceptos tal como se eligieron en esta renta + los que el negocio tenga ahora
            catalogFromBreakdown(resolveBreakdown(reservation).breakdown),
            getPriceCatalog(tenantRow?.settings).all,
          )}
          contract={(() => {
            const pr = resolveBreakdown(reservation)
            return {
              days:              pr.days,
              total_amount:      reservation.total_amount != null ? Number(reservation.total_amount) : null,
              breakdown:         pr.breakdown,
              hasSavedBreakdown: pr.hasSavedBreakdown,
              payment_method:    reservation.payment_method,
              folio:             reservation.folio,
              approval_number:   reservation.approval_number,
              prepared_by:       reservation.prepared_by,
              d1_lic:            reservation.additional_driver_license,
              d1_tel:            reservation.additional_driver_phone,
              d2_lic:            reservation.additional_driver2_license,
              d2_tel:            reservation.additional_driver2_phone,
              driver_age:        reservation.driver_age,
              pets:              !!reservation.client_has_pets,
              deductible:        reservation.insurance_deductible != null ? Number(reservation.insurance_deductible) : null,
              exchange_rate:     Number(reservation.exchange_rate) > 0 ? Number(reservation.exchange_rate) : null,
              contract_lang:     savedContractLang,
            }
          })()}
          client={client ? {
            id:              client.id,
            full_name:       client.full_name,
            license_number:  client.license_number,
            passport_number: client.passport_number,
            phone:           client.phone,
            address:         client.address,
            city:            client.city,
            state:           client.state,
            zip_code:        client.zip_code,
            local_phone:     client.local_phone,
            local_address:   client.local_address,
          } : null}
        />
      </div>

      <div className="space-y-4">
        {/* Periodo */}
        <div className="bg-white border border-gray-200 rounded-xl p-5">
          <h2 className="text-sm font-medium text-gray-700 border-b border-gray-100 pb-3 mb-3">Periodo</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <p className="text-xs text-gray-400 mb-0.5">Salida</p>
              <p className="font-medium text-gray-900">{new Date(reservation.start_date).toLocaleString('es-MX')}</p>
            </div>
            <div>
              <p className="text-xs text-gray-400 mb-0.5">Regreso</p>
              <p className="font-medium text-gray-900">{isOpenEnded(reservation.end_date) ? <span className="text-amber-700">Sin fecha de retorno</span> : new Date(reservation.end_date).toLocaleString('es-MX')}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-end justify-between gap-3 mt-3">
            <p className="text-xs text-gray-500">{nights} día{nights !== 1 ? 's' : ''}</p>
            {reservation.total_amount != null && (
              <div className="text-right">
                {(() => {
                  // Todo en US$; la moneda local solo al final (tasa congelada de esta renta)
                  const cur      = getCurrencySettings(tenantRow?.settings)
                  const rate     = rentalRate(reservation.exchange_rate, cur)
                  // Sin fecha de retorno: total estimado a la fecha (días transcurridos)
                  const prNow    = resolveBreakdown(reservation)
                  const base     = prNow.openEnded ? prNow.total : Number(reservation.total_amount)
                  const grand    = base + chargesTotal
                  const cash     = Number(reservation.cash_payment) || 0
                  const card     = Number(reservation.card_payment) || 0
                  const paid     = paymentToUSD(cash, reservation.cash_payment_currency, rate) + paymentToUSD(card, reservation.card_payment_currency, rate)
                  const local    = toLocal(grand, rate)
                  return (
                    <>
                      <p className="text-xs text-gray-400">{prNow.openEnded ? `Total estimado a hoy (${prNow.days} día${prNow.days !== 1 ? 's' : ''})` : 'Total'}</p>
                      <p className="text-base font-semibold text-gray-900">{fmtUSD(base)}</p>
                      {chargesTotal > 0 && (
                        <p className="text-xs text-gray-600">
                          + cargos {fmtUSD(chargesTotal)} = <span className="font-semibold text-gray-900">{fmtUSD(grand)}</span>
                        </p>
                      )}
                      <div className="mt-1.5 pt-1.5 border-t border-dashed border-gray-200 text-xs">
                        <p className="text-gray-400">{fmtRate(rate, cur.localSymbol)}{!(Number(reservation.exchange_rate) > 0) && rate > 0 ? ' (de Configuración)' : ''}</p>
                        <p className="font-semibold text-gray-800">{local != null ? fmtLocal(local, cur.localSymbol) : `Total en ${cur.localSymbol}: sin tasa`}</p>
                      </div>
                      {(cash > 0 || card > 0) && (
                        <div className="mt-1 text-xs text-gray-500 space-y-0.5">
                          <p>
                            Abonos:
                            {cash > 0 && <> efectivo {fmtPayment(cash, reservation.cash_payment_currency, cur)}</>}
                            {cash > 0 && card > 0 && ' ·'}
                            {card > 0 && <> tarjeta {fmtPayment(card, reservation.card_payment_currency, cur)}</>}
                          </p>
                          <p className="font-medium text-gray-700">
                            Balance {fmtUSD(grand - paid)}
                            {rate > 0 && <span className="text-gray-500 font-normal"> · {fmtLocal(toLocal(grand - paid, rate), cur.localSymbol)}</span>}
                          </p>
                        </div>
                      )}
                    </>
                  )
                })()}
              </div>
            )}
          </div>
        </div>

        {/* Historial de cambios (extensiones / adelantos del regreso) */}
        {changes && changes.length > 0 && (
          <div className="bg-white border border-gray-200 rounded-xl p-5">
            <h2 className="text-sm font-medium text-gray-700 border-b border-gray-100 pb-3 mb-3">Historial de cambios</h2>
            <ul className="space-y-3">
              {changes.map(ch => {
                const who = (Array.isArray(ch.creator) ? ch.creator[0] : ch.creator) as { full_name: string } | null
                const det = (ch.details ?? {}) as { old_days?: number; new_days?: number; manually_adjusted?: boolean; kind?: string; swap_reason?: string; keep_price?: boolean; days_used?: number; days_remaining?: number }
                const fmtD = (d: string | null) => !d ? '—' : isOpenEnded(d) ? 'Sin fecha de retorno' : new Date(d).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })
                const fmtM = (n: number | string | null) => fmtUSD(n)
                if (ch.type === 'vehicle_change') {
                  return (
                    <li key={ch.id} className="text-sm border-l-2 border-indigo-200 pl-3">
                      <p className="font-medium text-gray-900">
                        Cambio de vehículo
                        <span className="ml-2 text-xs font-normal text-gray-500">
                          {SWAP_REASONS[det.swap_reason as SwapReason]?.label ?? ''}
                        </span>
                      </p>
                      <p className="text-xs text-gray-600">
                        {det.keep_price
                          ? <>Sin alterar precio ({fmtM(ch.old_total)})</>
                          : <>{det.days_used} día(s) con el anterior · {det.days_remaining} con el nuevo · total {fmtM(ch.old_total)} → <span className="font-medium text-gray-900">{fmtM(ch.new_total)}</span></>}
                      </p>
                      {ch.reason && <p className="text-xs text-gray-500 italic">Notas: {ch.reason}</p>}
                      <p className="text-[11px] text-gray-400 mt-0.5">{who?.full_name ?? '—'} · {fmtD(ch.created_at)}</p>
                    </li>
                  )
                }
                return (
                  <li key={ch.id} className="text-sm border-l-2 border-blue-200 pl-3">
                    <p className="font-medium text-gray-900">
                      {det.kind === 'early_return' ? 'Regreso adelantado' : 'Regreso extendido'}
                      <span className="ml-2 text-xs font-normal text-gray-500">{det.old_days} → {det.new_days} días</span>
                    </p>
                    <p className="text-xs text-gray-600">{fmtD(ch.old_end_date)} → {fmtD(ch.new_end_date)}</p>
                    <p className="text-xs text-gray-600">
                      Total {fmtM(ch.old_total)} → <span className="font-medium text-gray-900">{fmtM(ch.new_total)}</span>
                      {det.manually_adjusted && <span className="ml-1 text-amber-700">(sugerido {fmtM(ch.suggested_total)}, ajustado a mano)</span>}
                    </p>
                    {ch.reason && <p className="text-xs text-gray-500 italic">Motivo: {ch.reason}</p>}
                    <p className="text-[11px] text-gray-400 mt-0.5">{who?.full_name ?? '—'} · {fmtD(ch.created_at)}</p>
                  </li>
                )
              })}
            </ul>
          </div>
        )}

        {/* Cliente */}
        <div className="bg-white border border-gray-200 rounded-xl p-5">
          <div className="flex items-center justify-between border-b border-gray-100 pb-3 mb-3">
            <h2 className="text-sm font-medium text-gray-700">Cliente</h2>
            {client && (
              <Link href={`/dashboard/clientes/${client.id}/editar`} className="text-xs text-blue-600 hover:underline">
                Ver perfil
              </Link>
            )}
          </div>
          {client ? (
            <div className="text-sm space-y-1">
              <p className="font-medium text-gray-900">{client.full_name}</p>
              <p className="text-gray-500 font-mono text-xs">{client.id_number}</p>
              {client.phone && <p className="text-gray-600">{client.phone}</p>}
              {client.email && <p className="text-gray-600 text-xs">{client.email}</p>}
            </div>
          ) : <p className="text-sm text-gray-400">—</p>}
        </div>

        {/* Vehículo */}
        <div className="bg-white border border-gray-200 rounded-xl p-5">
          <div className="flex items-center justify-between border-b border-gray-100 pb-3 mb-3">
            <h2 className="text-sm font-medium text-gray-700">Vehículo</h2>
            <div className="flex items-center gap-3">
              {vehicle && (
                <Link href={`/dashboard/flota/${vehicle.id}/editar`} className="text-xs text-blue-600 hover:underline">
                  Ver en flota
                </Link>
              )}
              {/* Asignar / cambiar mientras no se entrega (después: "Cambiar vehículo" con inspecciones) */}
              {vehicle && ['pending', 'confirmed'].includes(reservation.status) && (
                <AssignVehicleButton reservationId={reservation.id} hasVehicle dailyRate={reservation.daily_rate != null ? Number(reservation.daily_rate) : null} />
              )}
            </div>
          </div>
          {vehicle ? (
            <div className="text-sm space-y-0.5">
              <p className="font-medium text-gray-900">{vehicle.brand} {vehicle.model} {vehicle.year}</p>
              <p className="font-mono text-gray-500">{vehicle.plates}</p>
              <p className="text-gray-400 text-xs">{vehicle.color}</p>
              {/* Documentos para enviar al cliente */}
              <div className="pt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                <span className="text-gray-500">Documentos:</span>
                {(['registration', 'insurance'] as const).map(t => {
                  const files = vehicleDocs.filter(d => d.doc_type === t && d.url)
                  return files.length === 0
                    ? <span key={t} className="text-amber-700">{VEHICLE_DOC_LABELS[t]}: falta</span>
                    : files.map((d, i) => (
                        <a key={d.id} href={d.url!} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">
                          {VEHICLE_DOC_LABELS[t]}{files.length > 1 ? ` ${i + 1}` : ''}
                        </a>
                      ))
                })}
                <Link href={`/dashboard/flota/${vehicle.id}/editar`} className="text-gray-400 hover:text-gray-600">Compartir…</Link>
              </div>
            </div>
          ) : ['pending', 'confirmed'].includes(reservation.status) ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-sm text-amber-700">Sin vehículo asignado. Asígnalo ahora o el auxiliar lo elige al entregar.</p>
              <AssignVehicleButton reservationId={reservation.id} hasVehicle={false} dailyRate={reservation.daily_rate != null ? Number(reservation.daily_rate) : null} />
            </div>
          ) : <p className="text-sm text-gray-400">Sin vehículo asignado</p>}
        </div>

        {/* Equipo entregado y cargos adicionales */}
        <RentalEquipmentSection
          reservationId={reservation.id}
          tenantId={profile.tenant_id}
          status={reservation.status}
          equipment={equipmentRows}
          charges={chargeRows}
        />

        {/* Agenda: eventos ligados a esta renta */}
        <RentalEvents
          reservationId={reservation.id}
          rentalLabel={rentalLabel}
          events={linkedEvents}
          defaultDate={reservation.status === 'active' && !isOpenEnded(reservation.end_date) ? reservation.end_date.slice(0, 10) : todayStr}
        />

        {/* Extras */}
        {extras.length > 0 && (
          <div className="bg-white border border-gray-200 rounded-xl p-5">
            <h2 className="text-sm font-medium text-gray-700 border-b border-gray-100 pb-3 mb-3">Extras</h2>
            <div className="flex flex-wrap gap-2">
              {extras.map(e => (
                <span key={e.id} className="inline-flex items-center px-2.5 py-1 text-xs bg-blue-50 text-blue-700 rounded-lg">
                  {EXTRA_LABELS[e.extra_type] ?? e.extra_type}
                  {e.description && ` — ${e.description}`}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Notas */}
        {reservation.notes && (
          <div className="bg-white border border-gray-200 rounded-xl p-5">
            <h2 className="text-sm font-medium text-gray-700 border-b border-gray-100 pb-3 mb-3">Observaciones</h2>
            <p className="text-sm text-gray-600 whitespace-pre-line">{reservation.notes}</p>
          </div>
        )}
        {reservation.internal_notes && (
          <div className="bg-amber-50/50 border border-amber-200 rounded-xl p-5">
            <h2 className="text-sm font-medium text-amber-800 border-b border-amber-100 pb-3 mb-3">Notas internas</h2>
            <p className="text-sm text-gray-700 whitespace-pre-line">{reservation.internal_notes}</p>
          </div>
        )}

        {/* Metadatos */}
        <div className="text-xs text-gray-400 space-y-0.5 pb-2">
          <p>{isContract ? 'Abierto' : 'Creada'} el {new Date(reservation.created_at).toLocaleString('es-MX')}</p>
          {!isContract && reservation.confirmed_at && (
            <p>Confirmada el {new Date(reservation.confirmed_at).toLocaleString('es-MX')}</p>
          )}
        </div>
      </div>
    </div>
  )
}
