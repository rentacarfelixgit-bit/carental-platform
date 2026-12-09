// src/app/dashboard/inspeccion-vehiculos/page.tsx
// INSPECCIÓN DE VEHÍCULOS ("Insp. de Veh."): entregas y retornos del día.
//  1. Por entregar        → contratos abiertos y reservas cuya salida es HOY. (Agentes y administradores
//                           ven además las de días anteriores que no se entregaron.)
//                           Al guardar la inspección de salida pasa a "En uso" (aquí se elige el vehículo si no tiene).
//  2. Retornos en fecha   → rentas en uso cuyo regreso acordado es hoy (dentro de las 4 h de tolerancia).
//  3. Retornos fuera de fecha → adelantados, atrasados o sin fecha de retorno que la OFICINA habilitó
//                           (botón "Habilitar recepción" en la renta). Sin habilitar no aparecen.
// La usan auxiliares, agentes de renta, administradores y el propietario (ver @/lib/roles).

import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { rentalFolio } from '@/lib/rentalLabels'
import { isOpenEnded } from '@/lib/openEnded'
import { canHandleVehicles, homeForRole, isLimitedRole } from '@/lib/roles'
import { returnWindow, outOfDateReason } from '@/lib/returnWindow'
import { wallNow } from '@/lib/wallClock'
import { receivedIds } from '@/lib/returnReceived'
import type { CloseRow } from '@/lib/rentalClose'

type One<T> = T | T[] | null
const one = <T,>(v: One<T>): T | null => (Array.isArray(v) ? v[0] ?? null : v)

interface RentalRow {
  id: string
  number: number | null
  origin: string
  start_date: string
  end_date: string
  status: string
  total_amount: number | null
  daily_rate: number | null
  price_breakdown?: unknown
  clients: One<{ full_name: string; phone: string | null }>
  vehicles: One<{ id: string; plates: string; brand: string; model: string; color: string | null; year: number | null }>
}

type Column = 'deliver' | 'on_date' | 'out_of_date'

export default async function InspeccionVehiculosPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const { data: profile } = await supabase
    .from('users').select('tenant_id, role').eq('id', user.id).single()
  if (!profile?.tenant_id) redirect('/login')
  if (!canHandleVehicles(profile.role)) redirect(homeForRole(profile.role))

  const { data: tenant } = await supabase.from('tenants').select('timezone').eq('id', profile.tenant_id).single()
  const tz = tenant?.timezone ?? 'UTC'
  // Las fechas de renta son hora de reloj del negocio → se comparan con wallNow y se leen en 'UTC'
  const now = wallNow(tz)
  const dayKey = new Intl.DateTimeFormat('sv-SE', { timeZone: 'UTC' }) // YYYY-MM-DD
  const today = dayKey.format(now)

  const select = `
    id, number, origin, start_date, end_date, status, total_amount, daily_rate, price_breakdown,
    clients ( full_name, phone ),
    vehicles ( id, plates, brand, model, color, year )`

  const [{ data: confirmed }, { data: active }, { data: enabledRows }, { data: swaps }] = await Promise.all([
    supabase.from('reservations').select(select)
      .eq('tenant_id', profile.tenant_id).eq('status', 'confirmed')
      .order('start_date', { ascending: true }),
    supabase.from('reservations').select(select)
      .eq('tenant_id', profile.tenant_id).eq('status', 'active')
      .order('end_date', { ascending: true }),
    // Recepciones habilitadas por la oficina (si aún no existe la columna, no hay ninguna)
    supabase.from('reservations').select('id')
      .eq('tenant_id', profile.tenant_id).eq('status', 'active').not('return_enabled_at', 'is', null),
    supabase.from('reservation_vehicle_swaps')
      .select(`id, reservation_id,
        from_vehicle:vehicles!reservation_vehicle_swaps_from_vehicle_id_fkey ( brand, model, plates ),
        to_vehicle:vehicles!reservation_vehicle_swaps_to_vehicle_id_fkey ( brand, model, plates ),
        reservations ( number, origin, clients ( full_name ) )`)
      .eq('tenant_id', profile.tenant_id).eq('status', 'in_progress'),
  ])

  // 1. Por entregar: salida HOY. Las de días anteriores sin entregar solo las ven agentes y administradores.
  const isAux = isLimitedRole(profile.role)
  const deliver = ((confirmed ?? []) as unknown as RentalRow[])
    .filter(r => {
      const d = dayKey.format(new Date(r.start_date))
      return d === today || (!isAux && d < today)
    })

  // 2 y 3. Retornos
  const enabled = new Set((enabledRows ?? []).map(r => r.id as string))
  // Ya recibidos (inspección de regreso hecha): esperan a que la oficina cierre el contrato
  const received = await receivedIds(supabase, profile.tenant_id, (active ?? []).map(r => (r as { id: string }).id))
  const onDate: RentalRow[] = []
  const outOfDate: RentalRow[] = []
  for (const r of (active ?? []) as unknown as RentalRow[]) {
    if (received.has(r.id)) continue
    if (returnWindow(r as unknown as CloseRow, tz, now) === 'on_date') onDate.push(r)
    else if (enabled.has(r.id)) outOfDate.push(r)
  }

  const swapList = (swaps ?? []) as unknown as {
    id: string; reservation_id: string
    from_vehicle: One<{ brand: string; model: string; plates: string }>
    to_vehicle:   One<{ brand: string; model: string; plates: string }>
    reservations: One<{ number: number | null; origin: string; clients: One<{ full_name: string }> }>
  }[]

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-gray-900">Inspección para Salida / Entrada de Vehículo</h1>
        <p className="text-sm text-gray-500 mt-0.5">
          Entrega y recepción con su inspección (fotos, kilometraje, combustible y daños).
        </p>
      </div>

      {swapList.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-gray-800">Cambios de vehículo en proceso ({swapList.length})</h2>
          <ul className="grid grid-cols-1 lg:grid-cols-2 gap-2">
            {swapList.map(s => {
              const rv = one(s.reservations), fv = one(s.from_vehicle), tv = one(s.to_vehicle)
              return (
                <li key={s.id} className="bg-amber-50 border border-amber-200 rounded-xl p-3 flex items-center gap-3">
                  <div className="flex-1 min-w-0 text-sm">
                    <span className="font-mono text-xs text-gray-500 mr-2">{rentalFolio(rv?.origin, rv?.number)}</span>
                    <span className="text-gray-700">{one(rv?.clients ?? null)?.full_name ?? ''}</span>
                    <p className="text-gray-900 truncate">
                      {fv ? `${fv.brand} ${fv.model} · ${fv.plates}` : '—'} → {tv ? `${tv.brand} ${tv.model} · ${tv.plates}` : '—'}
                    </p>
                  </div>
                  <Link href={`/dashboard/reservas/${s.reservation_id}/cambio-vehiculo`}
                    className="text-sm font-medium px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white whitespace-nowrap">
                    Continuar
                  </Link>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-gray-800">Contratos al día de hoy (Entregas / Retornos)</h2>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          <ColumnBox tone="green" title="Por entregar" count={deliver.length}
            hint="Contratos abiertos y reservas de hoy. Al guardar la inspección pasa a &quot;En uso&quot;."
            empty="No hay vehículos por entregar hoy.">
            {deliver.map(r => <RentalCard key={r.id} r={r} column="deliver" tz={tz} now={now} previousDay={dayKey.format(new Date(r.start_date)) < today} />)}
          </ColumnBox>
          <ColumnBox tone="green" title="Retornos en fecha" count={onDate.length}
            hint="Al guardar la inspección de regreso se cierra."
            empty="No hay retornos en fecha hoy.">
            {onDate.map(r => <RentalCard key={r.id} r={r} column="on_date" tz={tz} now={now} />)}
          </ColumnBox>
          <ColumnBox tone="red" title="Retornos fuera de fecha" count={outOfDate.length}
            hint="Clientes que regresan otro día (o sin fecha de retorno). Habilitadas por Oficina."
            empty="Ninguno habilitado por la oficina.">
            {outOfDate.map(r => <RentalCard key={r.id} r={r} column="out_of_date" tz={tz} now={now} />)}
          </ColumnBox>
        </div>
      </section>
    </div>
  )
}

// ── Componentes ───────────────────────────────────────────────────────────

function ColumnBox({ tone, title, hint, count, empty, children }: {
  tone: 'green' | 'red'; title: string; hint: string; count: number; empty: string; children: React.ReactNode
}) {
  const border = tone === 'red' ? 'border-red-300' : 'border-emerald-300'
  const head = tone === 'red' ? 'bg-red-50 text-red-800' : 'bg-emerald-50 text-emerald-800'
  return (
    <div className={`rounded-xl border-2 ${border} bg-white overflow-hidden`}>
      <div className={`px-4 py-2.5 ${head}`}>
        <h3 className="text-sm font-semibold">{title} <span className="font-normal opacity-70">({count})</span></h3>
        <p className="text-[11px] opacity-80 mt-0.5">{hint}</p>
      </div>
      {count === 0
        ? <p className="px-4 py-8 text-sm text-gray-400 text-center">{empty}</p>
        : <ul className="p-2 space-y-2">{children}</ul>}
    </div>
  )
}

function RentalCard({ r, column, tz, now, previousDay = false }: { r: RentalRow; column: Column; tz: string; now: Date; previousDay?: boolean }) {
  const c = one(r.clients)
  const v = one(r.vehicles)
  const deliver = column === 'deliver'
  const date = deliver ? r.start_date : r.end_date
  const open = !deliver && isOpenEnded(r.end_date)
  const fmtDT = (d: string) => new Date(d).toLocaleString('es-DO', {
    timeZone: 'UTC', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: true,
  })
  const tag = column === 'out_of_date'
    ? { text: outOfDateReason(r as unknown as CloseRow, now), cls: 'bg-red-100 text-red-700' }
    : deliver && previousDay
      ? { text: 'De un día anterior', cls: 'bg-red-100 text-red-700' }
      : deliver && new Date(r.start_date) < now
        ? { text: 'Ya es la hora', cls: 'bg-amber-100 text-amber-800' }
        : null
  return (
    <li className="border border-gray-200 rounded-lg p-3 space-y-2">
      <div className="space-y-0.5 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs text-gray-500">{rentalFolio(r.origin, r.number)}</span>
          <span className="text-[11px] text-gray-400">{r.origin === 'walk_in' ? 'Contrato' : 'Reserva'}</span>
          {tag && <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${tag.cls}`}>{tag.text}</span>}
        </div>
        <p className="text-sm font-semibold text-gray-900 truncate">
          {v
            ? <>{v.brand} {v.model}{v.year ? ` ${v.year}` : ''} <span className="font-normal text-gray-500">· {v.plates}{v.color ? ` · ${v.color}` : ''}</span></>
            : <span className="text-amber-700">Sin vehículo · se elige al entregar</span>}
        </p>
        <p className="text-sm text-gray-600 truncate">
          {c?.full_name ?? 'Sin cliente'}
          {c?.phone && <a href={`tel:${c.phone}`} className="ml-2 text-blue-600 hover:underline">{c.phone}</a>}
        </p>
        <p className="text-xs text-gray-500">
          {deliver ? 'Salida: ' : 'Regreso acordado: '}
          {open ? <span className="text-orange-600">Sin fecha de retorno</span> : fmtDT(date)}
        </p>
      </div>
      <div className="flex gap-2">
        <Link href={`/dashboard/reservas/${r.id}/inspecciones/${deliver ? 'checkout' : 'checkin'}?from=insp`}
          className={`flex-1 text-center text-sm font-medium px-3 py-2 rounded-lg text-white transition-colors ${deliver ? 'bg-green-600 hover:bg-green-700' : column === 'out_of_date' ? 'bg-red-600 hover:bg-red-700' : 'bg-blue-600 hover:bg-blue-700'}`}>
          {deliver ? 'Entregar vehículo' : 'Recibir vehículo'}
        </Link>
        <Link href={`/dashboard/reservas/${r.id}/inspecciones?from=insp`}
          className="text-center text-sm px-3 py-2 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50 transition-colors">
          Inspecciones
        </Link>
      </div>
    </li>
  )
}
