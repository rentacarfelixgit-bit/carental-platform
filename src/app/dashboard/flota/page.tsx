import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import ClearFiltersLink from './ClearFiltersLink'
import { parseSort, sortOrders, applySortParams, type SortState } from '@/lib/tableSort'
import { SortLinkTh } from '@/components/dashboard/SortableTh'
import EditVehicleLink from './EditVehicleLink'
import MaintenanceLink from './MaintenanceLink'
import VehicleStatusSelect from './VehicleStatusSelect'
import ImportarFlota from './ImportarFlota'
import ExportarFlota from './ExportarFlota'
import { isAdminRole } from '@/lib/roles'

const PAGE_SIZE = 20

const STATUS_CONFIG: Record<string, { label: string; className: string }> = {
  available:   { label: 'Disponible',    className: 'bg-green-100 text-green-700' },
  reserved:    { label: 'Reservado',     className: 'bg-blue-100 text-blue-700' },
  in_use:      { label: 'En uso',        className: 'bg-yellow-100 text-yellow-700' },
  maintenance: { label: 'Mantenimiento', className: 'bg-orange-100 text-orange-700' },
  retained:    { label: 'Retenido',      className: 'bg-red-100 text-red-700' },
}

// 'reserved' lo gestiona el sistema automáticamente — no aparece en ningún dropdown manual
const ALL_STATUSES = Object.entries(STATUS_CONFIG)
  .filter(([value]) => value !== 'reserved')
  .map(([value, { label }]) => ({ value, label }))

// Operadores solo pueden marcar mantenimiento o retenido
const OPERATOR_STATUSES = [
  { value: 'maintenance', label: 'Mantenimiento' },
  { value: 'retained',    label: 'Retenido' },
]

function LockBadge() {
  return (
    <span
      className="inline-flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-md bg-purple-100 text-purple-700"
      title="Estado fijado manualmente — no se actualizará automáticamente por el sistema"
    >
      <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
      </svg>
      Fijado
    </span>
  )
}

function getPageNumbers(current: number, total: number): (number | '...')[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1)
  const pages: (number | '...')[] = [1]
  if (current > 3) pages.push('...')
  for (let p = Math.max(2, current - 1); p <= Math.min(total - 1, current + 1); p++) pages.push(p)
  if (current < total - 2) pages.push('...')
  if (total > 1) pages.push(total)
  return pages
}

const SORT_KEYS = ['vehiculo', 'placas', 'estado', 'seguro'] as const
const SORT_COLUMNS: Record<typeof SORT_KEYS[number], readonly string[]> = {
  vehiculo: ['brand', 'model', 'year'],
  placas:   ['plates'],
  estado:   ['status'],          // enum: disponible → reservado → en uso → mantenimiento → retenido
  seguro:   ['insurance_expiry'],
}

interface Props {
  searchParams: Promise<{ q?: string; status?: string; inactivos?: string; page?: string; orden?: string; dir?: string }>
}

export default async function FlotaPage({ searchParams }: Props) {
  const { q = '', status = '', inactivos = '', page: pageParam = '1', orden, dir } = await searchParams
  const sort = parseSort(orden, dir, SORT_KEYS)
  const page = Math.max(1, Number(pageParam) || 1)
  const from = (page - 1) * PAGE_SIZE
  const to   = from + PAGE_SIZE - 1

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

  // Construir query con filtros + paginación
  let query = supabase
    .from('vehicles')
    .select('id, plates, brand, model, year, color, status, status_locked, active, insurance_expiry, permit_expiry', { count: 'exact' })
    .eq('tenant_id', profile.tenant_id)
    .range(from, to)
  for (const o of sortOrders(sort, SORT_COLUMNS, [['created_at', false]])) {
    query = query.order(o.column, { ascending: o.ascending, nullsFirst: false })
  }

  if (!inactivos) query = query.eq('active', true)
  if (status)     query = query.eq('status', status)
  if (q)          query = query.or(`plates.ilike.%${q}%,brand.ilike.%${q}%,model.ilike.%${q}%`)

  const [{ data: vehicles, count }, { data: openAlerts }, { count: inactivosCount }] = await Promise.all([
    query,
    // IDs de vehículos con alertas abiertas en este tenant
    supabase
      .from('vehicle_maintenance_alerts')
      .select('vehicle_id')
      .eq('tenant_id', profile.tenant_id)
      .eq('resolved', false),
    // Conteo de vehículos inactivos (solo si NO estamos ya viendo inactivos)
    !inactivos
      ? supabase.from('vehicles').select('id', { count: 'exact', head: true }).eq('tenant_id', profile.tenant_id).eq('active', false)
      : Promise.resolve({ count: 0 }),
  ])

  const alertVehicleIds = new Set((openAlerts ?? []).map(a => a.vehicle_id))

  const total      = count ?? 0
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  // Helpers para construir URLs de paginación preservando filtros
  const filterParams = new URLSearchParams()
  if (q)         filterParams.set('q', q)
  if (status)    filterParams.set('status', status)
  if (inactivos) filterParams.set('inactivos', inactivos)

  function pageUrl(p: number, so: SortState | null = sort) {
    const params = applySortParams(new URLSearchParams(filterParams), so)
    if (p > 1) params.set('page', String(p))
    const str = params.toString()
    return `/dashboard/flota${str ? `?${str}` : ''}`
  }
  const sortHref = (next: SortState | null) => pageUrl(1, next)

  const pageNumbers = getPageNumbers(page, totalPages)

  return (
    <div className="p-6 max-w-6xl mx-auto">
      {/* Encabezado */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-6">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">Flota</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {total} vehículo{total !== 1 ? 's' : ''}
            {totalPages > 1 && ` · Página ${page} de ${totalPages}`}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <ExportarFlota />
          <ImportarFlota />
          <Link
            href="/dashboard/flota/bloqueos"
            className="inline-flex items-center gap-2 bg-white border border-gray-300 hover:bg-gray-50 text-gray-700 text-sm font-medium px-4 py-2 rounded-lg transition-colors"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
            </svg>
            Bloqueos
          </Link>
          <Link
            href="/dashboard/flota/nuevo"
            className="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-2 rounded-lg transition-colors"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
            </svg>
            Agregar vehículo
          </Link>
        </div>
      </div>

      {/* Aviso de vehículos dados de baja */}
      {!inactivos && (inactivosCount ?? 0) > 0 && (
        <div className="mb-4 flex items-center gap-3 bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-sm text-gray-600">
          <svg className="w-4 h-4 flex-shrink-0 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M3.98 8.223A10.477 10.477 0 001.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.45 10.45 0 0112 4.5c4.756 0 8.773 3.162 10.065 7.498a10.523 10.523 0 01-4.293 5.774M6.228 6.228L3 3m3.228 3.228l3.65 3.65m7.894 7.894L21 21m-3.228-3.228l-3.65-3.65m0 0a3 3 0 10-4.243-4.243m4.242 4.242L9.88 9.88" />
          </svg>
          <span>
            {inactivosCount} vehículo{inactivosCount !== 1 ? 's' : ''} dado{inactivosCount !== 1 ? 's' : ''} de baja (oculto{inactivosCount !== 1 ? 's' : ''}).{' '}
            <a href="/dashboard/flota?inactivos=1" className="text-blue-600 hover:underline font-medium">Ver inactivos</a>
          </span>
        </div>
      )}

      {/* Filtros */}
      <form method="GET" className="flex flex-wrap gap-3 mb-5">
        {/* Conserva el orden de la tabla al filtrar */}
        {sort && <input type="hidden" name="orden" value={sort.key} />}
        {sort && <input type="hidden" name="dir" value={sort.dir} />}
        <input
          name="q"
          defaultValue={q}
          placeholder="Buscar por placas, marca o modelo..."
          className="flex-1 min-w-48 px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <select
          name="status"
          defaultValue={status}
          className="px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
        >
          <option value="">Todos los estados</option>
          {ALL_STATUSES.map(s => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
          <input type="checkbox" name="inactivos" value="1" defaultChecked={!!inactivos} className="rounded" />
          Ver inactivos
        </label>
        <button
          type="submit"
          className="px-4 py-2 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors"
        >
          Filtrar
        </button>
        {(q || status || inactivos) && (
          <ClearFiltersLink />
        )}
      </form>

      {/* Lista / Tabla */}
      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        {vehicles && vehicles.length > 0 ? (
          <>
            {/* ── MÓVIL: Tarjetas ───────────────────────────────────── */}
            <div className="md:hidden divide-y divide-gray-100">
              {vehicles.map((v) => {
                const insuranceExpired = v.insurance_expiry && new Date(v.insurance_expiry) < new Date()
                const hasOpenAlerts    = alertVehicleIds.has(v.id)
                const statusCfg        = STATUS_CONFIG[v.status] ?? { label: v.status, className: 'bg-gray-100 text-gray-600' }
                return (
                  <div key={v.id} className={`p-4 ${!v.active ? 'opacity-50' : ''}`}>
                    <div className="flex items-start justify-between gap-3 mb-3">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <p className="font-semibold text-gray-900">{v.brand} {v.model}</p>
                          {hasOpenAlerts && (
                            <span className="text-orange-500" title="Alertas de mantenimiento abiertas">
                              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M11.42 15.17L17.25 21A2.652 2.652 0 0021 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 11-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 004.486-6.336l-3.276 3.277a3.004 3.004 0 01-2.25-2.25l3.276-3.276a4.5 4.5 0 00-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085m-1.745 1.437L5.909 7.5H4.5L2.25 3.75l1.5-1.5L7.5 4.5v1.409l4.26 4.26m-1.745 1.437l1.745-1.437m6.615 8.206L15.75 15.75M4.867 19.125h.008v.008h-.008v-.008z" />
                              </svg>
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-gray-500">{v.year} · {v.color}</p>
                        <p className="font-mono text-sm text-gray-700 mt-0.5">{v.plates}</p>
                      </div>
                      <span className={`flex-shrink-0 text-xs font-medium px-2 py-1 rounded-lg ${statusCfg.className}`}>
                        {statusCfg.label}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <VehicleStatusSelect
                        vehicleId={v.id}
                        currentStatus={v.status}
                        statuses={isAdmin ? ALL_STATUSES : OPERATOR_STATUSES}
                        statusConfig={STATUS_CONFIG}
                        isAdmin={isAdmin}
                      />
                      {(v as { status_locked?: boolean }).status_locked && (
                        <LockBadge />
                      )}
                      <MaintenanceLink vehicleId={v.id} hasOpenAlerts={hasOpenAlerts} />
                      <EditVehicleLink vehicleId={v.id} />
                    </div>
                    {v.insurance_expiry && insuranceExpired && (
                      <p className="text-xs text-red-600 mt-2">⚠ Seguro vencido: {new Date(v.insurance_expiry).toLocaleDateString('es-MX')}</p>
                    )}
                  </div>
                )
              })}
            </div>

            {/* ── DESKTOP: Tabla ────────────────────────────────────── */}
            <table className="hidden md:table w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50">
                  <SortLinkTh label="Vehículo" sortKey="vehiculo" sort={sort} href={sortHref} />
                  <SortLinkTh label="Placas" sortKey="placas" sort={sort} href={sortHref} />
                  <SortLinkTh label="Estado" sortKey="estado" sort={sort} href={sortHref} />
                  <SortLinkTh label="Seguro" sortKey="seguro" sort={sort} href={sortHref} />
                  <th className="text-right text-xs font-medium text-gray-500 px-4 py-3">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {vehicles.map((v) => {
                  const insuranceExpired = v.insurance_expiry && new Date(v.insurance_expiry) < new Date()
                  const hasOpenAlerts    = alertVehicleIds.has(v.id)
                  return (
                    <tr key={v.id} className={`hover:bg-gray-50 transition-colors ${!v.active ? 'opacity-50' : ''}`}>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <div>
                            <p className="font-medium text-gray-900">{v.brand} {v.model}</p>
                            <p className="text-xs text-gray-500">{v.year} · {v.color}</p>
                          </div>
                          {hasOpenAlerts && (
                            <span title="Alertas de mantenimiento abiertas" className="text-orange-500">
                              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                <path strokeLinecap="round" strokeLinejoin="round" d="M11.42 15.17L17.25 21A2.652 2.652 0 0021 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 11-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 004.486-6.336l-3.276 3.277a3.004 3.004 0 01-2.25-2.25l3.276-3.276a4.5 4.5 0 00-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085m-1.745 1.437L5.909 7.5H4.5L2.25 3.75l1.5-1.5L7.5 4.5v1.409l4.26 4.26m-1.745 1.437l1.745-1.437m6.615 8.206L15.75 15.75M4.867 19.125h.008v.008h-.008v-.008z" />
                              </svg>
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-sm text-gray-700">{v.plates}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <VehicleStatusSelect
                            vehicleId={v.id}
                            currentStatus={v.status}
                            statuses={isAdmin ? ALL_STATUSES : OPERATOR_STATUSES}
                            statusConfig={STATUS_CONFIG}
                            isAdmin={isAdmin}
                          />
                          {(v as { status_locked?: boolean }).status_locked && (
                            <LockBadge />
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {v.insurance_expiry ? (
                          <span className={`text-xs ${insuranceExpired ? 'text-red-600 font-medium' : 'text-gray-500'}`}>
                            {insuranceExpired ? '⚠ ' : ''}{new Date(v.insurance_expiry).toLocaleDateString('es-MX')}
                          </span>
                        ) : (
                          <span className="text-xs text-gray-300">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-2">
                          <MaintenanceLink vehicleId={v.id} hasOpenAlerts={hasOpenAlerts} />
                          <EditVehicleLink vehicleId={v.id} />
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>

            {/* Paginación */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100 bg-gray-50/50">
                <p className="text-xs text-gray-500">
                  {from + 1}–{Math.min(to + 1, total)} de {total} vehículos
                </p>

                <div className="flex items-center gap-1">
                  {/* Anterior */}
                  {page > 1 ? (
                    <Link
                      href={pageUrl(page - 1)}
                      className="px-3 py-1.5 text-xs rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-100 transition-colors"
                    >
                      ← Anterior
                    </Link>
                  ) : (
                    <span className="px-3 py-1.5 text-xs rounded-lg border border-gray-100 text-gray-300 select-none">
                      ← Anterior
                    </span>
                  )}

                  {/* Números de página */}
                  {pageNumbers.map((p, i) =>
                    p === '...' ? (
                      <span key={`ellipsis-${i}`} className="px-2 text-xs text-gray-400 select-none">…</span>
                    ) : (
                      <Link
                        key={p}
                        href={pageUrl(p)}
                        className={`w-8 h-8 flex items-center justify-center text-xs rounded-lg border transition-colors ${
                          p === page
                            ? 'bg-blue-600 border-blue-600 text-white font-medium'
                            : 'border-gray-200 text-gray-600 hover:bg-gray-100'
                        }`}
                      >
                        {p}
                      </Link>
                    )
                  )}

                  {/* Siguiente */}
                  {page < totalPages ? (
                    <Link
                      href={pageUrl(page + 1)}
                      className="px-3 py-1.5 text-xs rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-100 transition-colors"
                    >
                      Siguiente →
                    </Link>
                  ) : (
                    <span className="px-3 py-1.5 text-xs rounded-lg border border-gray-100 text-gray-300 select-none">
                      Siguiente →
                    </span>
                  )}
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="text-center py-16 text-gray-400">
            <svg className="w-10 h-10 mx-auto mb-3 opacity-40" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 18.75a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 01-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 01-3 0m3 0a1.5 1.5 0 00-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 00-3.213-9.193 2.056 2.056 0 00-1.58-.86H14.25M16.5 18.75h-2.25m0-11.177v-.958c0-.568-.422-1.048-.987-1.106a48.554 48.554 0 00-10.026 0 1.106 1.106 0 00-.987 1.106v7.635m12-6.677v6.677m0 4.5v-4.5m0 0h-12" />
            </svg>
            <p className="text-sm">
              {q || status ? 'Sin resultados para esa búsqueda.' : 'No hay vehículos registrados aún.'}
            </p>
            {!q && !status && (
              <Link href="/dashboard/flota/nuevo" className="text-sm text-blue-600 hover:underline mt-1 inline-block">
                Agregar el primero
              </Link>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
