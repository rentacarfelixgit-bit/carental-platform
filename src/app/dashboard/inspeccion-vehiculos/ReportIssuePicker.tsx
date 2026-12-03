'use client'

// src/app/dashboard/auxiliares/ReportIssuePicker.tsx
// Elegir un vehículo e ir a su página de mantenimiento para reportar una avería o mantenimiento.

import { useState } from 'react'
import { useRouter } from 'next/navigation'

export default function ReportIssuePicker({ vehicles }: { vehicles: { id: string; label: string }[] }) {
  const router = useRouter()
  const [vehicleId, setVehicleId] = useState('')

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4 flex flex-col sm:flex-row gap-2">
      <select value={vehicleId} onChange={e => setVehicleId(e.target.value)} aria-label="Vehículo"
        className="flex-1 min-w-0 px-3 py-2 text-sm text-gray-900 border border-gray-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500">
        <option value="">Selecciona un vehículo…</option>
        {vehicles.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
      </select>
      <button type="button" disabled={!vehicleId}
        onClick={() => router.push(`/dashboard/flota/${vehicleId}/mantenimiento`)}
        className="text-sm font-medium px-4 py-2 rounded-lg bg-gray-800 hover:bg-gray-900 text-white disabled:opacity-40 sm:w-44">
        Reportar
      </button>
    </div>
  )
}
