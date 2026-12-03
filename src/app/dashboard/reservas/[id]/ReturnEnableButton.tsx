'use client'

// src/app/dashboard/reservas/[id]/ReturnEnableButton.tsx
// Habilitar / quitar la recepción de un regreso fuera de fecha (lo hace la oficina).

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { setReturnEnabled } from './vehicleActions'

export default function ReturnEnableButton({ reservationId, enabled }: { reservationId: string; enabled: boolean }) {
  const router = useRouter()
  const [pending, start] = useTransition()

  function toggle() {
    if (enabled && !confirm('¿Quitar la habilitación? La renta dejará de aparecer en Insp. de Veh.')) return
    start(async () => {
      const res = await setReturnEnabled(reservationId, !enabled)
      if (res.error) { alert(res.error); return }
      router.refresh()
    })
  }

  return (
    <button type="button" onClick={toggle} disabled={pending}
      className={enabled
        ? 'text-sm px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50'
        : 'text-sm font-medium px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white disabled:opacity-50'}>
      {pending ? 'Guardando…' : enabled ? 'Quitar habilitación' : 'Habilitar recepción'}
    </button>
  )
}
