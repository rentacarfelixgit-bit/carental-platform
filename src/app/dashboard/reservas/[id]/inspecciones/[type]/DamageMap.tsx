'use client'

// src/app/dashboard/reservas/[id]/inspecciones/[type]/DamageMap.tsx
// Hoja de inspección con las 5 vistas del vehículo (public/inspeccion/*.webp).
// El usuario elige el tipo de daño y hace clic sobre la vista para marcarlo.
// Cada punto guarda la vista como `zone` y la posición (x_pct, y_pct) relativa a esa imagen.

import { useState } from 'react'
import Image from 'next/image'

export type VehicleZone = 'front' | 'rear' | 'left' | 'right' | 'top' | 'interior'
export type DamageSeverity = 'scratch' | 'dent' | 'crack' | 'missing' | 'other'

export interface DamagePoint {
  id: string
  x_pct: number
  y_pct: number
  zone: VehicleZone
  severity: DamageSeverity
  description: string
}

const SEVERITY_LABELS: Record<DamageSeverity, string> = {
  scratch: 'Rayón',
  dent:    'Abolladura',
  crack:   'Grieta',
  missing: 'Pieza faltante',
  other:   'Otro',
}

const SEVERITY_COLORS: Record<DamageSeverity, string> = {
  scratch: '#f59e0b',
  dent:    '#ef4444',
  crack:   '#8b5cf6',
  missing: '#ec4899',
  other:   '#6b7280',
}

const ZONE_LABELS: Record<VehicleZone, string> = {
  front:    'Frente',
  rear:     'Trasera',
  left:     'Lado izquierdo',
  right:    'Lado derecho',
  top:      'Arriba (techo/cofre)',
  interior: 'Interior',
}

type View = { zone: VehicleZone; src: string; w: number; h: number }

const VIEWS: Record<'right' | 'left' | 'rear' | 'front' | 'top', View> = {
  right: { zone: 'right', src: '/inspeccion/derecha.webp',   w: 1200, h: 470 },
  left:  { zone: 'left',  src: '/inspeccion/izquierda.webp', w: 1200, h: 462 },
  rear:  { zone: 'rear',  src: '/inspeccion/trasera.webp',   w: 1200, h: 1034 },
  front: { zone: 'front', src: '/inspeccion/frente.webp',    w: 1200, h: 976 },
  top:   { zone: 'top',   src: '/inspeccion/arriba.webp',    w: 573,  h: 1200 },
}

interface Props {
  onChange: (points: DamagePoint[]) => void
}

export default function DamageMap({ onChange }: Props) {
  const [points, setPoints] = useState<DamagePoint[]>([])
  const [activeSeverity, setActiveSeverity] = useState<DamageSeverity>('scratch')

  function commit(updated: DamagePoint[]) {
    setPoints(updated)
    onChange(updated)
  }

  function addPoint(zone: VehicleZone, e: React.MouseEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    const xPct = ((e.clientX - rect.left) / rect.width) * 100
    const yPct = ((e.clientY - rect.top) / rect.height) * 100
    if (xPct < 0 || xPct > 100 || yPct < 0 || yPct > 100) return
    commit([
      ...points,
      {
        id:          crypto.randomUUID(),
        x_pct:       Math.round(xPct * 10) / 10,
        y_pct:       Math.round(yPct * 10) / 10,
        zone,
        severity:    activeSeverity,
        description: '',
      },
    ])
  }

  const removePoint = (id: string) => commit(points.filter(p => p.id !== id))
  const updatePoint = (id: string, patch: Partial<DamagePoint>) =>
    commit(points.map(p => (p.id === id ? { ...p, ...patch } : p)))

  function renderView(view: View) {
    return (
      <div
        role="button"
        tabIndex={-1}
        aria-label={`Marcar daño en ${ZONE_LABELS[view.zone]}`}
        onClick={e => addPoint(view.zone, e)}
        className="relative w-full cursor-crosshair select-none"
      >
        <Image
          src={view.src}
          alt={ZONE_LABELS[view.zone]}
          width={view.w}
          height={view.h}
          draggable={false}
          className="w-full h-auto pointer-events-none"
          priority
        />
        {points.map((p, i) =>
          p.zone !== view.zone ? null : (
            <button
              key={p.id}
              type="button"
              title={`${i + 1}. ${SEVERITY_LABELS[p.severity]} — clic para quitar`}
              onClick={e => { e.stopPropagation(); removePoint(p.id) }}
              className="absolute -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full border-2 border-white shadow flex items-center justify-center text-[11px] font-bold text-white"
              style={{ left: `${p.x_pct}%`, top: `${p.y_pct}%`, backgroundColor: SEVERITY_COLORS[p.severity] }}
            >
              {i + 1}
            </button>
          ),
        )}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* Tipo de daño activo */}
      <div>
        <p className="text-xs font-medium text-gray-500 mb-2">Tipo de daño a marcar</p>
        <div className="flex flex-wrap gap-2">
          {(Object.entries(SEVERITY_LABELS) as [DamageSeverity, string][]).map(([sev, label]) => (
            <button
              key={sev}
              type="button"
              onClick={() => setActiveSeverity(sev)}
              className={`text-xs px-3 py-1.5 rounded-lg border transition-colors flex items-center gap-1.5 ${
                activeSeverity === sev ? 'text-white border-transparent' : 'border-gray-200 text-gray-600 hover:bg-gray-50'
              }`}
              style={activeSeverity === sev ? { backgroundColor: SEVERITY_COLORS[sev] } : {}}
            >
              {activeSeverity !== sev && (
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: SEVERITY_COLORS[sev] }} />
              )}
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Hoja de inspección: laterales | trasera/frente | arriba */}
      <div>
        <p className="text-xs text-gray-400 mb-2 text-center">
          Haz clic sobre el vehículo para marcar el daño · clic en un punto para quitarlo
        </p>
        <div className="border border-gray-200 rounded-xl bg-white p-3">
          <div className="grid grid-cols-2 sm:grid-cols-[2.2fr_1fr_0.75fr] gap-3 items-center">
            <div className="col-span-2 sm:col-span-1 flex flex-col gap-4 sm:border-r sm:border-gray-200 sm:pr-3">
              {renderView(VIEWS.right)}
              {renderView(VIEWS.left)}
            </div>
            <div className="flex flex-col gap-4 sm:border-r sm:border-gray-200 sm:pr-3">
              {renderView(VIEWS.rear)}
              {renderView(VIEWS.front)}
            </div>
            <div className="flex items-center justify-center">
              <div className="w-full max-w-[180px] sm:max-w-none">{renderView(VIEWS.top)}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Lista de puntos marcados */}
      {points.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-gray-500">
            {points.length} punto{points.length !== 1 ? 's' : ''} de daño
          </p>
          {points.map((p, i) => (
            <div key={p.id} className="p-3 bg-gray-50 border border-gray-200 rounded-lg space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span
                    className="w-5 h-5 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0"
                    style={{ backgroundColor: SEVERITY_COLORS[p.severity] }}
                  >
                    {i + 1}
                  </span>
                  <span className="text-xs text-gray-600">{ZONE_LABELS[p.zone]}</span>
                </div>
                <button type="button" onClick={() => removePoint(p.id)} className="text-xs text-red-400 hover:text-red-600">
                  Eliminar
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={p.severity}
                  onChange={e => updatePoint(p.id, { severity: e.target.value as DamageSeverity })}
                  className="text-xs px-2 py-1 border border-gray-300 rounded-lg bg-white"
                >
                  {(Object.entries(SEVERITY_LABELS) as [DamageSeverity, string][]).map(([sev, label]) => (
                    <option key={sev} value={sev}>{label}</option>
                  ))}
                </select>
                <input
                  type="text"
                  placeholder="Descripción (opcional)"
                  value={p.description}
                  onChange={e => updatePoint(p.id, { description: e.target.value })}
                  className="text-xs px-2 py-1 border border-gray-300 rounded-lg"
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
