'use client'

// src/components/ui/DateTimeField.tsx
// Fecha y hora fáciles de capturar (en lugar del reloj del navegador):
//   [ calendario del día ]  [ hora escrita, p. ej. 4:30 ]  [ AM | PM ]
// El valor es el mismo formato de <input type="datetime-local">: "AAAA-MM-DDTHH:MM" (24 h) o '' si
// está incompleto. Acepta la hora como 4, 4:30, 430, 16:30 (si es mayor a 12 se pasa a PM solo).
// Uso controlado (value + onChange) o libre dentro de un <form> (defaultValue + name).

import { useState } from 'react'

type Ampm = 'AM' | 'PM'

function split(v: string): { date: string; time: string; ampm: Ampm } {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(v || '')
  if (!m) return { date: '', time: '', ampm: 'AM' }
  const h24 = Number(m[2])
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12
  return { date: m[1], time: `${h12}:${m[3]}`, ampm: h24 >= 12 ? 'PM' : 'AM' }
}

/** Hora escrita → { h (1-12), mm, forcePm } o null si no es válida */
function parseTime(raw: string): { h: number; mm: number; forced?: Ampm } | null {
  const t = raw.trim().replace(/\s+/g, '').replace('.', ':')
  if (!t) return null
  let h: number, mm: number
  const colon = /^(\d{1,2}):(\d{1,2})$/.exec(t)
  if (colon) { h = Number(colon[1]); mm = Number(colon[2]) }
  else if (/^\d{1,2}$/.test(t)) { h = Number(t); mm = 0 }
  else if (/^\d{3,4}$/.test(t)) { h = Number(t.slice(0, -2)); mm = Number(t.slice(-2)) }
  else return null
  if (mm > 59 || h > 23) return null
  if (h === 0) return { h: 12, mm, forced: 'AM' }
  if (h > 12) return { h: h - 12, mm, forced: 'PM' }
  return { h, mm }
}

function join(date: string, time: string, ampm: Ampm): string {
  const t = parseTime(time)
  if (!date || !t) return ''
  const ap = t.forced ?? ampm
  const h24 = ap === 'PM' ? (t.h % 12) + 12 : t.h % 12
  return `${date}T${String(h24).padStart(2, '0')}:${String(t.mm).padStart(2, '0')}`
}

export default function DateTimeField({
  value, defaultValue = '', onChange, name, id, disabled, required, invalid,
}: {
  value?: string
  defaultValue?: string
  onChange?: (v: string) => void
  /** Si se da, el valor viaja en el formulario con este nombre */
  name?: string
  id?: string
  disabled?: boolean
  required?: boolean
  /** Marca el campo en rojo (error del formulario) */
  invalid?: boolean
}) {
  const initial = split(value ?? defaultValue)
  const [date, setDate] = useState(initial.date)
  const [time, setTime] = useState(initial.time)
  const [ampm, setAmpm] = useState<Ampm>(initial.ampm)
  const [touched, setTouched] = useState(false)
  // Si el valor cambia desde fuera (p. ej. "cargar última renta"), se actualizan las casillas
  const [synced, setSynced] = useState(value ?? defaultValue)
  if (value !== undefined && value !== synced) {
    const p = split(value)
    setSynced(value); setDate(p.date); setTime(p.time); setAmpm(p.ampm)
  }

  function emit(d: string, t: string, ap: Ampm) {
    const v = join(d, t, ap)
    setSynced(v)
    onChange?.(v)
  }

  const timeOk = !time.trim() || !!parseTime(time)
  const current = join(date, time, ampm)
  const box = 'px-3 py-2 text-sm border rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50'

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-stretch gap-2">
        <input
          id={id} type="date" value={date} disabled={disabled} required={required}
          onChange={e => { setDate(e.target.value); emit(e.target.value, time, ampm) }}
          className={`flex-1 min-w-[9.5rem] ${box} ${invalid ? 'border-red-400' : 'border-gray-300'}`}
          aria-label="Fecha"
        />
        <input
          type="text" inputMode="numeric" placeholder="4:30" value={time} disabled={disabled} required={required}
          onChange={e => {
            const v = e.target.value.replace(/[^\d:.\s]/g, '').slice(0, 5)
            setTime(v)
            const t = parseTime(v)
            const ap = t?.forced ?? ampm
            if (t?.forced) setAmpm(t.forced)
            emit(date, v, ap)
          }}
          onBlur={() => {
            setTouched(true)
            const t = parseTime(time)
            if (t) { const f = `${t.h}:${String(t.mm).padStart(2, '0')}`; setTime(f); if (t.forced) setAmpm(t.forced) }
          }}
          className={`w-20 text-center ${box} ${(!timeOk && touched) || invalid ? 'border-red-400' : 'border-gray-300'}`}
          aria-label="Hora (por ejemplo 4:30)"
        />
        <div className="inline-flex rounded-lg border border-gray-300 bg-white p-0.5" role="radiogroup" aria-label="AM o PM">
          {(['AM', 'PM'] as Ampm[]).map(ap => (
            <button
              key={ap} type="button" role="radio" aria-checked={ampm === ap} disabled={disabled}
              onClick={() => { setAmpm(ap); emit(date, time, ap) }}
              className={`px-3 text-sm rounded-md transition-colors disabled:opacity-50 ${ampm === ap ? 'bg-blue-600 text-white font-medium' : 'text-gray-600 hover:bg-gray-50'}`}
            >
              {ap}
            </button>
          ))}
        </div>
      </div>
      {!timeOk && touched && <p className="text-xs text-red-600">Escribe la hora así: 4:30 (y elige AM o PM).</p>}
      {name && <input type="hidden" name={name} value={current} />}
    </div>
  )
}
