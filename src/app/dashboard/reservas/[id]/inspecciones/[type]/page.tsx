// src/app/dashboard/reservas/[id]/inspecciones/[type]/page.tsx

import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { randomUUID } from 'crypto'
import InspeccionForm from './InspeccionForm'
import { previewClose, type CloseRow } from '@/lib/rentalClose'
import { listAssignableVehicles } from '@/lib/vehicleAvailability'
import { checkReturnAllowed } from '@/lib/returnGate'
import { auxiliarCanAttend } from '@/lib/auxiliarScope'
import { isLimitedRole } from '@/lib/roles'
import Link from 'next/link'

interface Props {
  params: Promise<{ id: string; type: string }>
  searchParams: Promise<{ swap?: string; vehiculo?: string; from?: string }>
}

export interface BaselinePhoto {
  id: string
  signedUrl: string
  angle: string | null
}

export default async function InspeccionTypePage({ params, searchParams }: Props) {
  const { id, type } = await params
  const { swap: swapParam, vehiculo: vehiculoParam, from } = await searchParams

  if (type !== 'checkout' && type !== 'checkin') redirect(`/dashboard/reservas/${id}/inspecciones`)

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: profile } = await supabase
    .from('users')
    .select('tenant_id, role')
    .eq('id', user.id)
    .single()
  if (!profile?.tenant_id) redirect('/login')
  // El auxiliar solo atiende las rentas de su lista de hoy (no puede abrir otras aunque tenga el enlace)
  if (isLimitedRole(profile.role) && !(await auxiliarCanAttend(supabase, profile.tenant_id, id))) redirect('/dashboard/inspeccion-vehiculos')

  const { data: reservation } = await supabase
    .from('reservations')
    .select('id, status, vehicle_id, start_date, end_date, total_amount, daily_rate, price_breakdown, vehicles ( brand, model, plates )')
    .eq('id', id)
    .eq('tenant_id', profile.tenant_id)
    .single()

  if (!reservation) redirect('/dashboard/reservas')
  if (reservation.status === 'cancelled') redirect(`/dashboard/reservas/${id}/inspecciones`)

  // ── Cambio de vehículo: recepción del actual (checkin) / entrega del nuevo (checkout)
  let swapId: string | null = null
  let inspectedVehicleId = (reservation as unknown as { vehicle_id: string }).vehicle_id
  let v = reservation.vehicles as unknown as { brand: string; model: string; plates: string } | null
  if (swapParam) {
    const { data: swap } = await supabase
      .from('reservation_vehicle_swaps')
      .select(`id, status, from_vehicle_id, to_vehicle_id,
        from_vehicle:vehicles!reservation_vehicle_swaps_from_vehicle_id_fkey ( brand, model, plates ),
        to_vehicle:vehicles!reservation_vehicle_swaps_to_vehicle_id_fkey ( brand, model, plates )`)
      .eq('id', swapParam).eq('reservation_id', id).eq('tenant_id', profile.tenant_id).maybeSingle()
    if (!swap || swap.status !== 'in_progress') redirect(`/dashboard/reservas/${id}/cambio-vehiculo`)
    swapId = swap.id
    inspectedVehicleId = type === 'checkin' ? swap.from_vehicle_id : swap.to_vehicle_id
    const sv = type === 'checkin' ? swap.from_vehicle : swap.to_vehicle
    v = (Array.isArray(sv) ? sv[0] : sv) as typeof v
    // La entrega del nuevo va después de recibir el actual
    if (type === 'checkout') {
      const { data: rec } = await supabase.from('inspections').select('id').eq('swap_id', swapId).eq('type', 'checkin').maybeSingle()
      if (!rec) redirect(`/dashboard/reservas/${id}/cambio-vehiculo`)
    }
  }

  // Verificar que no existe ya esa inspección
  let existingQ = supabase.from('inspections').select('id').eq('reservation_id', id).eq('type', type)
  existingQ = swapId ? existingQ.eq('swap_id', swapId) : existingQ.is('swap_id', null)
  const { data: existing } = await existingQ.maybeSingle()

  if (existing) redirect(swapId ? `/dashboard/reservas/${id}/cambio-vehiculo` : `/dashboard/reservas/${id}/inspecciones`)

  // Recepción final fuera de fecha: tiene que pasar por la oficina (el agente la habilita)
  if (type === 'checkin' && !swapId) {
    const gate = await checkReturnAllowed(supabase, profile.tenant_id, reservation as unknown as CloseRow)
    if (!gate.allowed) {
      return (
        <div className="p-6 max-w-xl mx-auto">
          <div className="rounded-xl border border-red-200 bg-red-50 p-5 space-y-3">
            <h1 className="text-base font-semibold text-red-900">{gate.reason}: debe pasar por la oficina</h1>
            <p className="text-sm text-red-800">
              Hoy no es el día de regreso de esta renta. El cliente pasa con el agente de renta, que habilita la
              recepción en su contrato; después aparece en Inspección de vehículos para recibir el vehículo.
            </p>
            <Link href="/dashboard/inspeccion-vehiculos" className="inline-block text-sm font-medium text-red-700 underline">
              Volver a Inspección de vehículos
            </Link>
          </div>
        </div>
      )
    }
  }

  // ── Entrega normal: el auxiliar elige el vehículo (si no tiene) o lo cambia por el que de verdad sale ──
  let vehicleChoice: { currentId: string | null; chosenId: string | null; options: { id: string; label: string }[] } | null = null
  if (type === 'checkout' && !swapId) {
    const candidates = await listAssignableVehicles(supabase, profile.tenant_id, {
      from: new Date().toISOString(), to: reservation.end_date, excludeReservationId: id,
    })
    const currentId = (reservation as unknown as { vehicle_id: string | null }).vehicle_id
    const options = candidates.map(c => ({ id: c.id, label: `${c.brand} ${c.model} ${c.year} · ${c.color} · ${c.plates}` }))
    // El vehículo asignado siempre aparece como opción, aunque hoy no salga como libre
    if (currentId && v && !options.some(o => o.id === currentId)) {
      options.unshift({ id: currentId, label: `${v.brand} ${v.model} · ${v.plates}` })
    }
    const chosen = vehiculoParam && candidates.find(c => c.id === vehiculoParam)
    const chosenId = chosen ? chosen.id : currentId
    if (chosen && chosen.id !== currentId) {
      inspectedVehicleId = chosen.id
      v = { brand: chosen.brand, model: chosen.model, plates: chosen.plates }
    }
    vehicleChoice = { currentId, chosenId, options }
  }

  const vehicleLabel = v ? `${v.brand} ${v.model} · ${v.plates}` : ''

  // ── Fotos base del vehículo ──────────────────────────────────────────────
  let baselinePhotos: BaselinePhoto[] = []

  const vehicleId = inspectedVehicleId
  if (vehicleId) {
    const { data: vPhotos } = await supabase
      .from('vehicle_photos')
      .select('id, storage_path, angle')
      .eq('vehicle_id', vehicleId)
      .order('created_at', { ascending: true })

    if (vPhotos?.length) {
      const paths = vPhotos.map(p => p.storage_path)
      const { data: signedData } = await supabase.storage
        .from('vehicle-photos')
        .createSignedUrls(paths, 3600)

      baselinePhotos = vPhotos.map((p, i) => ({
        id:        p.id,
        signedUrl: signedData?.[i]?.signedUrl ?? '',
        angle:     p.angle ?? null,
      }))
    }
  }

  // UUID pre-generado: permite subir fotos a Storage antes del submit del form
  const inspectionId = randomUUID()

  return (
    <InspeccionForm
      // Al cambiar el vehículo se reinicia el formulario (fotos e id de la inspección son de ese vehículo)
      key={inspectedVehicleId ?? 'sin-vehiculo'}
      reservationId={id}
      type={type as 'checkout' | 'checkin'}
      vehicleLabel={vehicleLabel}
      tenantId={profile.tenant_id}
      inspectionId={inspectionId}
      baselinePhotos={baselinePhotos}
      swapId={swapId}
      vehicleChoice={vehicleChoice}
      fromInsp={from === 'insp' || isLimitedRole(profile.role)}
      closePreview={(() => {
        // Recepción final: ¿se regresó tarde o no tenía fecha de retorno?
        if (type !== 'checkin' || swapId) return null
        const p = previewClose(reservation as unknown as CloseRow)
        return p.needsAdjust ? p : null
      })()}
    />
  )
}
