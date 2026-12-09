'use client'

// src/app/dashboard/reservas/[id]/ReservationActions.tsx
// Botones de cambio de estado según el estado actual y el rol del usuario.
// La ENTREGA ("En uso") y la RECEPCIÓN (cierre) ya no se hacen aquí: las hace el auxiliar desde
// la sección Inspección de vehículos con su inspección, y el estado cambia solo al guardarla.
// Aquí quedan: confirmar y cancelar.

import { useTransition } from 'react'
import { changeReservationStatus } from '../actions'

type AllowedStatus = 'confirmed' | 'active' | 'completed' | 'cancelled'

interface Action {
  label: string
  status: AllowedStatus
  className: string
  confirm?: string
}

// Solo aparece cuando el vehículo ya se recibió (inspección de regreso hecha)
const CLOSE_ACTION: Action = {
  label: 'Cerrar contrato', status: 'completed', className: 'bg-green-600 hover:bg-green-700 text-white',
  confirm: '¿Cerrar este contrato? Se ajustan la fecha de regreso y el total con la hora en que se recibió el vehículo, y el vehículo queda disponible.',
}

const ACTIONS_BY_STATUS: Record<string, Action[]> = {
  pending: [
    { label: 'Confirmar reserva', status: 'confirmed', className: 'bg-blue-600 hover:bg-blue-700 text-white', confirm: '¿Confirmar esta reserva?' },
    { label: 'Cancelar reserva',  status: 'cancelled', className: 'border border-red-200 text-red-600 hover:bg-red-50', confirm: '¿Cancelar esta reserva?' },
  ],
  confirmed: [
    { label: 'Cancelar reserva', status: 'cancelled', className: 'border border-red-200 text-red-600 hover:bg-red-50', confirm: '¿Cancelar esta reserva?' },
  ],
  active: [CLOSE_ACTION],
}

// Contrato de mostrador: nace en "confirmed" (abierto, por entregar)
const CONTRACT_ACTIONS_BY_STATUS: Record<string, Action[]> = {
  confirmed: [
    { label: 'Cancelar contrato', status: 'cancelled', className: 'border border-red-200 text-red-600 hover:bg-red-50', confirm: '¿Cancelar este contrato? El vehículo quedará disponible.' },
  ],
  active: [CLOSE_ACTION],
}

interface Props {
  reservationId: string
  currentStatus: string
  /** reservation | walk_in */
  origin?: string
  isAdmin: boolean
  /** Vehículo recibido y el usuario puede cerrar (agente de renta / administrador) */
  canClose?: boolean
}

export default function ReservationActions({
  reservationId,
  currentStatus,
  origin = 'reservation',
  isAdmin,
  canClose = false,
}: Props) {
  const [pending, startTransition] = useTransition()

  const actions = (origin === 'walk_in' ? CONTRACT_ACTIONS_BY_STATUS : ACTIONS_BY_STATUS)[currentStatus] ?? []

  // Confirmar requiere admin
  const visibleActions = (isAdmin ? actions : actions.filter(a => a.status !== 'confirmed'))
    .filter(a => a.status !== 'completed' || canClose)

  if (visibleActions.length === 0) return null

  function handleAction(action: Action) {
    if (action.confirm && !confirm(action.confirm)) return

    startTransition(async () => {
      const result = await changeReservationStatus(reservationId, action.status)
      if (result?.error) alert(result.error)
    })
  }

  return (
    <div className="flex flex-wrap gap-2">
        {visibleActions.map(a => (
          <button
            key={a.status}
            onClick={() => handleAction(a)}
            disabled={pending}
            className={`text-sm px-4 py-2 rounded-lg transition-colors disabled:opacity-50 ${a.className}`}
          >
            {pending ? 'Procesando...' : a.label}
          </button>
        ))}
    </div>
  )
}
