'use client'

// src/app/dashboard/reservas/[id]/AssignVehicleButton.tsx
// "Asignar vehículo" / "Cambiar vehículo" en una reserva o contrato que aún no se entrega.

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import VehiclePicker, { type PickerVehicle } from '../nueva/VehiclePicker'
import { listVehiclesForRental, assignVehicle } from './vehicleActions'

export default function AssignVehicleButton({ reservationId, hasVehicle, dailyRate }: {
  reservationId: string
  hasVehicle: boolean
  /** Tarifa de la renta (se mantiene al asignar) */
  dailyRate: number | null
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [vehicles, setVehicles] = useState<PickerVehicle[] | null>(null)
  const [selected, setSelected] = useState<PickerVehicle | null>(null)
  const [error, setError] = useState('')
  const [loading, startLoading] = useTransition()
  const [saving, startSaving] = useTransition()

  function openModal() {
    setOpen(true); setSelected(null); setError(''); setVehicles(null)
    startLoading(async () => setVehicles((await listVehiclesForRental(reservationId)) as PickerVehicle[]))
  }

  function save() {
    if (!selected) return
    setError('')
    startSaving(async () => {
      const res = await assignVehicle(reservationId, selected.id)
      if (res.error) { setError(res.error); return }
      setOpen(false)
      router.refresh()
    })
  }

  return (
    <>
      <button type="button" onClick={openModal}
        className={hasVehicle
          ? 'text-xs text-blue-600 hover:text-blue-700 font-medium'
          : 'text-sm font-medium px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white'}>
        {hasVehicle ? 'Cambiar' : 'Asignar vehículo'}
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center p-4 sm:pt-24 bg-gray-900/60 backdrop-blur-sm"
          onClick={e => { if (e.target === e.currentTarget && !saving) setOpen(false) }}>
          <div role="dialog" aria-modal="true" aria-labelledby="assign-veh-title" className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-5 space-y-4">
            <div>
              <h2 id="assign-veh-title" className="text-base font-semibold text-gray-900">{hasVehicle ? 'Cambiar vehículo' : 'Asignar vehículo'}</h2>
              <p className="text-xs text-gray-500 mt-0.5">
                Vehículos libres para el período de la renta. La tarifa y el total no cambian
                {dailyRate ? ` (US$${Number(dailyRate).toFixed(2)}/día)` : ''}.
              </p>
            </div>
            {loading || !vehicles ? (
              <div className="flex items-center gap-2 text-sm text-gray-400">
                <div className="animate-spin w-4 h-4 border-2 border-blue-500 border-t-transparent rounded-full" /> Buscando vehículos…
              </div>
            ) : vehicles.length === 0 ? (
              <p className="text-sm text-orange-600">No hay vehículos libres para ese período.</p>
            ) : (
              <VehiclePicker vehicles={vehicles} value={selected} onChange={setSelected} disabled={saving} name="assign_vehicle_id" />
            )}
            {error && <p className="text-sm text-red-600">{error}</p>}
            <div className="flex gap-3">
              <button type="button" onClick={() => setOpen(false)} disabled={saving}
                className="flex-1 py-2 text-sm text-gray-600 border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50">Cancelar</button>
              <button type="button" onClick={save} disabled={!selected || saving}
                className="flex-1 py-2 text-sm font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-lg disabled:opacity-50">
                {saving ? 'Guardando…' : 'Guardar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
