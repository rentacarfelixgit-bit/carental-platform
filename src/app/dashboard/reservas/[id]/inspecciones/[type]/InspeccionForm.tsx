'use client'

// src/app/dashboard/reservas/[id]/inspecciones/[type]/InspeccionForm.tsx

import { useActionState, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { createInspection } from '../actions'
import DamageMap, { type DamagePoint } from './DamageMap'
import PhotoUploader, { type InspectionPhotoInput } from './PhotoUploader'
import { REQUIRED_INSPECTION_ANGLES, angleLabel } from '@/lib/photoAngles'
import Link from 'next/link'
import type { BaselinePhoto } from './page'

const FUEL_LABELS: Record<string, string> = {
  full:            'Lleno (100%)',
  three_quarters:  '3/4 (75%)',
  half:            'Mitad (50%)',
  quarter:         '1/4 (25%)',
  empty:           'Vacío',
}

interface Props {
  reservationId: string
  type: 'checkout' | 'checkin'
  vehicleLabel: string
  tenantId: string
  inspectionId: string          // UUID pre-generado para subir fotos antes del submit
  baselinePhotos: BaselinePhoto[]
  /** De dónde salen las fotos de referencia (p. ej. "Fotos de la entrega del 3/12/2026") */
  baselineLabel?: string
  /** Si la inspección es parte de un cambio de vehículo */
  swapId?: string | null
  /** Recepción final con regreso tardío o sin fecha de retorno: ajuste del total */
  /** Entrega: vehículo asignado, el elegido para entregar y los libres */
  vehicleChoice?: { currentId: string | null; chosenId: string | null; options: { id: string; label: string }[] } | null
  /** Se entró desde Inspección de vehículos: "volver" y "guardar" regresan ahí */
  fromInsp?: boolean
}

export default function InspeccionForm({ reservationId, type, vehicleLabel, tenantId, inspectionId, baselinePhotos, baselineLabel = 'Fotos registradas del vehículo', swapId = null, vehicleChoice = null, fromInsp = false }: Props) {
  const searchParams = useSearchParams()
  const router = useRouter()
  const needsVehicle = !!vehicleChoice && !vehicleChoice.chosenId
  // Cambiar el vehículo recarga la página con sus fotos base (se elige antes de llenar la inspección)
  function chooseVehicle(id: string) {
    const p = new URLSearchParams(searchParams.toString())
    if (id && id !== vehicleChoice?.currentId) p.set('vehiculo', id); else p.delete('vehiculo')
    router.replace(`?${p.toString()}`)
  }
  const preOdometer  = searchParams.get('odometer') ?? ''
  const preFuel      = searchParams.get('fuel') ?? ''

  const boundCreate = createInspection.bind(null, reservationId, inspectionId)
  const [state, action, pending] = useActionState(boundCreate, {})
  const [damagePoints, setDamagePoints] = useState<DamagePoint[]>([])
  const [photos,       setPhotos]       = useState<InspectionPhotoInput[]>([])

  // null = sin respuesta, true = mismo estado, false = hay cambios
  const [sameCondition, setSameCondition] = useState<boolean | null>(null)

  const isCheckout   = type === 'checkout'
  const title        = swapId
    ? (isCheckout ? 'Cambio de vehículo · Entrega del vehículo nuevo' : 'Cambio de vehículo · Recepción del vehículo actual')
    : (isCheckout ? 'Inspección de entrega (checkout)' : 'Inspección de recepción (check-in)')
  const backHref     = swapId ? `/dashboard/reservas/${reservationId}/cambio-vehiculo`
    : fromInsp ? '/dashboard/inspeccion-vehiculos'
    : `/dashboard/reservas/${reservationId}/inspecciones`
  const hasBaseline  = baselinePhotos.length > 0

  // Si hay fotos base y el usuario confirmó mismo estado, no se requieren fotos nuevas
  const needsPhotos = !hasBaseline || sameCondition === false

  // Sin fotos base → juego completo: los 4 ángulos exteriores son obligatorios.
  // Con fotos base y cambios → basta con documentar los cambios (al menos 1 foto).
  const requiredAngles = hasBaseline ? [] : REQUIRED_INSPECTION_ANGLES
  const coveredAngles  = new Set(photos.map(p => p.angle))
  const missingAngles  = requiredAngles.filter(a => !coveredAngles.has(a))
  const photosBlocker  =
    hasBaseline && sameCondition === null ? (isCheckout ? 'Indica si el vehículo está igual que en las fotos.' : 'Indica si el vehículo volvió con los mismos daños.')
    : !needsPhotos ? null
    : missingAngles.length > 0 ? `Faltan fotos: ${missingAngles.map(a => angleLabel(a)).join(', ')}.`
    : photos.length === 0 ? 'Agrega al menos una foto de los cambios detectados.'
    : null

  return (
    <div className="p-6 max-w-4xl mx-auto">
      <div className="mb-6">
        <Link
          href={backHref}
          className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700 mb-4"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 19.5L3 12m0 0l7.5-7.5M3 12h18" />
          </svg>
          {swapId ? 'Cambio de vehículo' : fromInsp ? 'Insp. de Veh.' : 'Inspecciones'}
        </Link>
        <h1 className="text-xl font-semibold text-gray-900">{title}</h1>
        <p className="text-sm text-gray-500 mt-0.5">{vehicleLabel}</p>
      </div>

      {/* Vehículo que se entrega: elegir si no tiene, o cambiarlo por el que de verdad sale */}
      {vehicleChoice && (
        <div className={`mb-6 rounded-xl border p-4 space-y-2 ${needsVehicle ? 'bg-amber-50 border-amber-200' : 'bg-white border-gray-200'}`}>
          <label htmlFor="vehiculo-entrega" className="block text-sm font-medium text-gray-800">
            Vehículo que se entrega {needsVehicle && <span className="text-red-500">*</span>}
          </label>
          <select id="vehiculo-entrega" value={vehicleChoice.chosenId ?? ''} disabled={pending}
            onChange={e => chooseVehicle(e.target.value)}
            className="w-full px-3 py-2 text-sm text-gray-900 border border-gray-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500">
            {!vehicleChoice.currentId && <option value="">Selecciona el vehículo…</option>}
            {vehicleChoice.options.map(o => (
              <option key={o.id} value={o.id}>{o.label}{o.id === vehicleChoice.currentId ? ' (asignado)' : ''}</option>
            ))}
          </select>
          <p className="text-xs text-gray-500">
            {needsVehicle
              ? 'Esta renta no tiene vehículo asignado: elige el que se entrega antes de tomar las fotos.'
              : vehicleChoice.chosenId !== vehicleChoice.currentId
                ? 'Se entregará este vehículo en lugar del asignado. La tarifa de la renta no cambia.'
                : 'Si se entrega otro vehículo, cámbialo aquí antes de tomar las fotos. La tarifa de la renta no cambia.'}
          </p>
          {vehicleChoice.options.length === 0 && <p className="text-xs text-orange-600">No hay vehículos libres en este momento.</p>}
        </div>
      )}

      <form action={action} className="space-y-6">
        {fromInsp && <input type="hidden" name="from" value="insp" />}
        {vehicleChoice?.chosenId && vehicleChoice.chosenId !== vehicleChoice.currentId && (
          <input type="hidden" name="assign_vehicle_id" value={vehicleChoice.chosenId} />
        )}
        {/* Campos ocultos */}
        <input type="hidden" name="type"          value={type} />
        <input type="hidden" name="inspection_id" value={inspectionId} />
        {swapId && <input type="hidden" name="swap_id" value={swapId} />}
        <input type="hidden" name="damage_points" value={JSON.stringify(damagePoints)} />
        <input type="hidden" name="photos"         value={JSON.stringify(photos)} />
        <input type="hidden" name="same_condition" value={sameCondition === null ? '' : String(sameCondition)} />

        {state.error && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
            {state.error}
          </div>
        )}

        {/* Odómetro y combustible */}
        <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
          <h2 className="text-sm font-medium text-gray-700 border-b border-gray-100 pb-3">Estado del vehículo</h2>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">Odómetro (km) *</label>
              <input
                type="number"
                name="odometer"
                disabled={pending}
                placeholder="45000"
                min="0"
                defaultValue={preOdometer}
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 placeholder:text-gray-400 disabled:opacity-50"
              />
              {state.fieldErrors?.odometer && (
                <p className="mt-1 text-xs text-red-600">{state.fieldErrors.odometer[0]}</p>
              )}
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">Nivel de combustible *</label>
              <select
                name="fuel_level"
                disabled={pending}
                defaultValue={preFuel || 'full'}
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white disabled:opacity-50"
              >
                {Object.entries(FUEL_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Diagrama de daños */}
        <div className="bg-white border border-gray-200 rounded-xl p-5">
          <h2 className="text-sm font-medium text-gray-700 border-b border-gray-100 pb-3 mb-4">Daños visibles</h2>
          <DamageMap onChange={setDamagePoints} />
        </div>

        {/* ── Fotos base del vehículo ─────────────────────────────────────── */}
        {hasBaseline && (
          <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
            <div>
              <h2 className="text-sm font-medium text-gray-700 border-b border-gray-100 pb-3">
                {baselineLabel}
              </h2>
              <p className="text-xs text-gray-500 mt-2">
                Las fotos del vehículo se toman una sola vez. Compara el estado actual con estas fotos:
                si está igual, se reutilizan; si hay daños nuevos, solo se fotografían esos.
              </p>
            </div>

            {/* Grid de fotos base */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {baselinePhotos.map(photo => (
                <div key={photo.id} className="relative aspect-[4/3] rounded-lg overflow-hidden bg-gray-100">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={photo.signedUrl}
                    alt={angleLabel(photo.angle) ?? 'Foto'}
                    className="w-full h-full object-cover"
                  />
                  {photo.angle && (
                    <span className="absolute bottom-1 left-1 px-1.5 py-0.5 text-xs font-medium bg-black/60 text-white rounded">
                      {angleLabel(photo.angle) ?? photo.angle}
                    </span>
                  )}
                </div>
              ))}
            </div>

            {/* Pregunta de estado */}
            <div className="border border-gray-200 rounded-lg p-4 bg-gray-50">
              <p className="text-sm font-medium text-gray-800 mb-3">
                {isCheckout ? '¿El vehículo está igual que en las fotos (mismos daños)?' : '¿El vehículo volvió con los mismos daños?'}
              </p>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => { setSameCondition(true); setPhotos([]) }}
                  className={`flex-1 flex items-center justify-center gap-2 py-2 text-sm rounded-lg border transition-colors font-medium ${
                    sameCondition === true
                      ? 'bg-green-600 border-green-600 text-white'
                      : 'border-gray-300 text-gray-700 hover:border-green-500 hover:text-green-700'
                  }`}
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                  </svg>
                  Sí, mismos daños
                </button>
                <button
                  type="button"
                  onClick={() => setSameCondition(false)}
                  className={`flex-1 flex items-center justify-center gap-2 py-2 text-sm rounded-lg border transition-colors font-medium ${
                    sameCondition === false
                      ? 'bg-red-600 border-red-600 text-white'
                      : 'border-gray-300 text-gray-700 hover:border-red-500 hover:text-red-700'
                  }`}
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                  No, tiene daños nuevos
                </button>
              </div>

              {/* Confirmación: mismo estado */}
              {sameCondition === true && (
                <div className="mt-3 flex items-center gap-2 text-green-700 bg-green-50 border border-green-200 rounded-lg px-3 py-2">
                  <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <p className="text-xs">Se reutilizan estas fotos. No hace falta tomar fotos nuevas.</p>
                </div>
              )}

              {/* Aviso: hay cambios */}
              {sameCondition === false && (
                <div className="mt-3 flex items-center gap-2 text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                  </svg>
                  <p className="text-xs">Toma fotos solo de los daños nuevos en la sección de abajo.</p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── Fotos nuevas (condicional) ───────────────────────────────────── */}
        {needsPhotos && (
          <div className="bg-white border border-gray-200 rounded-xl p-5">
            <h2 className="text-sm font-medium text-gray-700 border-b border-gray-100 pb-3 mb-4">
              {sameCondition === false
                ? 'Fotografías de los daños nuevos'
                : 'Fotografías del vehículo (se toman una sola vez)'}
            </h2>
            <PhotoUploader
              inspectionId={inspectionId}
              tenantId={tenantId}
              onChange={setPhotos}
              requiredAngles={requiredAngles}
            />
          </div>
        )}

        {/* Notas */}
        <div className="bg-white border border-gray-200 rounded-xl p-5">
          <label className="block text-sm font-medium text-gray-700 mb-1.5">Notas adicionales</label>
          <textarea
            name="notes"
            rows={3}
            disabled={pending}
            placeholder="Observaciones generales del vehículo al momento de la inspección..."
            className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none placeholder:text-gray-400 disabled:opacity-50"
          />
        </div>

        {/* Acciones */}
        {photosBlocker && (
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">{photosBlocker}</p>
        )}
        <div className="flex gap-3">
          <Link
            href={backHref}
            className="flex-1 text-center py-2.5 text-sm text-gray-600 border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors"
          >
            Cancelar
          </Link>
          <button
            type="submit"
            disabled={pending || !!photosBlocker || needsVehicle}
            className="flex-1 flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium py-2.5 rounded-lg transition-colors disabled:opacity-60"
          >
            {pending ? (
              <>
                <svg className="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
                </svg>
                Guardando...
              </>
            ) : `Guardar ${isCheckout ? 'entrega' : 'recepción'}`}
          </button>
        </div>
      </form>
    </div>
  )
}
