'use client'

// src/app/dashboard/flota/[id]/editar/VehiclePhotos.tsx
// FOTOS DEL VEHÍCULO (juego actual): una foto por vista + fotos de daños.
//  · Se suben aquí o en la inspección (entrega / recepción); siempre se muestran las más recientes.
//  · Al cambiar la foto de una vista, la anterior se guarda solo para comparar (y las más viejas se descartan).
//  · Las inspecciones usan este mismo juego como referencia ("¿el vehículo volvió con los mismos daños?").

import { useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import {
  addVehiclePhotos, loadVehiclePhotos, removeVehiclePhoto, signVehiclePhotos, VIEW_ANGLES,
  type VehiclePhotoRow,
} from '@/lib/vehiclePhotoSet'

const LABELS: Record<string, string> = {
  front: 'Frente', rear: 'Trasera', left: 'Lateral izq.', right: 'Lateral der.', interior: 'Interior', other: 'Daño / otra',
}
const REQUIRED = ['front', 'rear', 'left', 'right']

async function compressImage(file: File): Promise<Blob> {
  return new Promise(resolve => {
    const MAX_PX = 1600, QUALITY = 0.8
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      URL.revokeObjectURL(url)
      let { width, height } = img
      if (width > MAX_PX || height > MAX_PX) {
        if (width > height) { height = Math.round(height * MAX_PX / width); width = MAX_PX }
        else { width = Math.round(width * MAX_PX / height); height = MAX_PX }
      }
      const canvas = document.createElement('canvas')
      canvas.width = width; canvas.height = height
      canvas.getContext('2d')!.drawImage(img, 0, 0, width, height)
      canvas.toBlob(blob => resolve(blob ?? file), 'image/jpeg', QUALITY)
    }
    img.onerror = () => resolve(file)
    img.src = url
  })
}

const fmtDate = (d: string) => new Date(d).toLocaleDateString('es-DO', { day: '2-digit', month: '2-digit', year: 'numeric' })

export default function VehiclePhotos({ vehicleId, tenantId }: { vehicleId: string; tenantId: string }) {
  const [supabase] = useState(() => createClient())
  const [current, setCurrent] = useState<VehiclePhotoRow[]>([])
  const [previous, setPrevious] = useState<VehiclePhotoRow[]>([])
  const [urls, setUrls] = useState<Map<string, string>>(new Map())
  const [loading, setLoading] = useState(true)
  const [needsSql, setNeedsSql] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)   // vista subiendo o id borrando
  const [error, setError] = useState('')
  const [showPrevious, setShowPrevious] = useState(false)
  const target = useRef<string>('front')                   // vista a la que va la próxima foto
  const cameraRef = useRef<HTMLInputElement>(null)
  const galleryRef = useRef<HTMLInputElement>(null)

  async function fetchAll() {
    const res = await loadVehiclePhotos(supabase, vehicleId)
    const signed = await signVehiclePhotos(supabase, [...res.current, ...res.previous])
    return { ...res, signed }
  }
  async function reload() {
    const r = await fetchAll()
    setCurrent(r.current); setPrevious(r.previous); setUrls(r.signed); setNeedsSql(!!r.needsSql)
  }
  useEffect(() => {
    let alive = true
    fetchAll().then(r => {
      if (!alive) return
      setCurrent(r.current); setPrevious(r.previous); setUrls(r.signed); setNeedsSql(!!r.needsSql); setLoading(false)
    })
    return () => { alive = false }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vehicleId])

  function pick(angle: string, mode: 'camera' | 'gallery') {
    target.current = angle
    ;(mode === 'camera' ? cameraRef : galleryRef).current?.click()
  }

  async function upload(files: FileList | null) {
    if (!files?.length) return
    const angle = target.current
    setBusy(angle); setError('')
    // Una vista lleva una sola foto (la última elegida); en "Daño / otra" se pueden subir varias
    const list = angle === 'other' ? Array.from(files) : [files[files.length - 1]]
    const uploaded: { storage_path: string; angle: string }[] = []
    for (const file of list) {
      const blob = await compressImage(file)
      const path = `${tenantId}/${vehicleId}/${angle}_${crypto.randomUUID()}.jpg`
      const { error: upErr } = await supabase.storage.from('vehicle-photos').upload(path, blob, { contentType: 'image/jpeg', upsert: false })
      if (upErr) { setError(`No se pudo subir la foto: ${upErr.message}`); continue }
      uploaded.push({ storage_path: path, angle })
    }
    if (uploaded.length) {
      const res = await addVehiclePhotos(supabase, { tenantId, vehicleId, bucket: 'vehicle-photos', photos: uploaded })
      if (res.error) {
        await supabase.storage.from('vehicle-photos').remove(uploaded.map(u => u.storage_path))
        setError(/superseded_at|bucket|inspection_id/.test(res.error)
          ? 'Falta correr supabase_fotos_vehiculo_dic2026.sql en Supabase.'
          : `No se pudo guardar la foto: ${res.error}`)
      }
    }
    if (cameraRef.current) cameraRef.current.value = ''
    if (galleryRef.current) galleryRef.current.value = ''
    await reload()
    setBusy(null)
  }

  async function remove(photo: VehiclePhotoRow) {
    const isViewPhoto = (VIEW_ANGLES as readonly string[]).includes(photo.angle ?? '')
    const hasPrev = previous.some(p => p.angle === photo.angle)
    if (!confirm(isViewPhoto && hasPrev
      ? `¿Quitar esta foto de ${LABELS[photo.angle!]}? Vuelve a quedar la foto anterior.`
      : '¿Quitar esta foto?')) return
    setBusy(photo.id); setError('')
    const res = await removeVehiclePhoto(supabase, vehicleId, photo)
    if (res.error) setError(res.error)
    await reload()
    setBusy(null)
  }

  const origin = (p: VehiclePhotoRow) => `${p.inspection_id ? 'Inspección' : 'Flotilla'} · ${fmtDate(p.created_at)}`
  const others = current.filter(p => !(VIEW_ANGLES as readonly string[]).includes(p.angle ?? ''))
  const missing = REQUIRED.filter(a => !current.some(p => p.angle === a))

  const Img = ({ p, small = false }: { p: VehiclePhotoRow; small?: boolean }) => (
    <a href={urls.get(p.id) || '#'} target="_blank" rel="noopener noreferrer" className={`block ${small ? 'aspect-[4/3]' : 'aspect-[4/3]'} bg-gray-100 rounded-lg overflow-hidden`}>
      {urls.get(p.id)
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={urls.get(p.id)} alt={LABELS[p.angle ?? 'other']} className="w-full h-full object-cover" />
        : <div className="w-full h-full" />}
    </a>
  )

  return (
    <div className="mx-6 mb-6 bg-white border border-gray-200 rounded-xl overflow-hidden">
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => upload(e.target.files)} />
      <input ref={galleryRef} type="file" accept="image/*" multiple className="hidden" onChange={e => upload(e.target.files)} />

      <div className="px-5 py-4 border-b border-gray-100 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-medium text-gray-700">Fotos del vehículo</h2>
          <p className="text-xs text-gray-400 mt-0.5">
            Una foto por vista, siempre la más reciente (de aquí o de la última inspección). Al cambiar una, la anterior se guarda solo para comparar.
          </p>
        </div>
        {previous.length > 0 && (
          <button type="button" onClick={() => setShowPrevious(v => !v)} className="text-xs font-medium text-blue-600 hover:text-blue-700">
            {showPrevious ? 'Ocultar fotos anteriores' : `Comparar con las anteriores (${previous.length})`}
          </button>
        )}
      </div>

      {needsSql && <p className="mx-5 mt-4 text-sm rounded-lg px-3 py-2 bg-amber-50 border border-amber-200 text-amber-800">Falta correr supabase_fotos_vehiculo_dic2026.sql en Supabase para que las fotos se manejen por vista.</p>}
      {error && <p className="mx-5 mt-4 text-sm rounded-lg px-3 py-2 bg-red-50 border border-red-200 text-red-700">{error}</p>}
      {!loading && missing.length > 0 && (
        <p className="mx-5 mt-4 text-xs rounded-lg px-3 py-2 bg-amber-50 border border-amber-200 text-amber-800">
          Faltan: {missing.map(a => LABELS[a]).join(', ')}. Se pueden tomar aquí o en la primera entrega.
        </p>
      )}

      {loading ? (
        <div className="py-10 flex justify-center"><div className="animate-spin w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full" /></div>
      ) : (
        <div className="p-5 space-y-6">
          {/* Una tarjeta por vista */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {VIEW_ANGLES.map(angle => {
              const photo = current.find(p => p.angle === angle)
              const prev = previous.filter(p => p.angle === angle)
              return (
                <div key={angle} className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-gray-700">{LABELS[angle]}</span>
                    {!photo && REQUIRED.includes(angle) && <span className="text-[10px] font-medium text-amber-700">Falta</span>}
                  </div>
                  {photo ? (
                    <>
                      <Img p={photo} />
                      <p className="text-[10px] text-gray-400">{origin(photo)}</p>
                    </>
                  ) : (
                    <div className="aspect-[4/3] rounded-lg border border-dashed border-gray-300 flex items-center justify-center text-xs text-gray-400">
                      {busy === angle ? 'Subiendo…' : 'Sin foto'}
                    </div>
                  )}
                  <div className="flex gap-1 text-[11px]">
                    <button type="button" onClick={() => pick(angle, 'camera')} disabled={!!busy}
                      className="flex-1 py-1 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-50">
                      {busy === angle ? '…' : photo ? 'Cambiar' : 'Tomar'}
                    </button>
                    <button type="button" onClick={() => pick(angle, 'gallery')} disabled={!!busy}
                      className="flex-1 py-1 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-50">Galería</button>
                    {photo && (
                      <button type="button" onClick={() => remove(photo)} disabled={!!busy} title="Quitar"
                        className="px-2 py-1 rounded border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50">✕</button>
                    )}
                  </div>
                  {showPrevious && prev.map(p => (
                    <div key={p.id} className="pt-1 opacity-80">
                      <p className="text-[10px] font-medium text-gray-500">Anterior</p>
                      <Img p={p} small />
                      <p className="text-[10px] text-gray-400">{origin(p)}</p>
                    </div>
                  ))}
                </div>
              )
            })}
          </div>

          {/* Daños / otras fotos */}
          <div className="border-t border-gray-100 pt-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-medium text-gray-700">Daños y otras fotos ({others.length})</h3>
                <p className="text-[11px] text-gray-400">Rayones, golpes, etc. Se quedan hasta que los quites (por ejemplo, cuando se reparen).</p>
              </div>
              <div className="flex gap-1 text-[11px]">
                <button type="button" onClick={() => pick('other', 'camera')} disabled={!!busy}
                  className="px-2 py-1 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-50">{busy === 'other' ? 'Subiendo…' : '+ Tomar'}</button>
                <button type="button" onClick={() => pick('other', 'gallery')} disabled={!!busy}
                  className="px-2 py-1 rounded border border-gray-200 text-gray-600 hover:bg-gray-50 disabled:opacity-50">+ Galería</button>
              </div>
            </div>
            {others.length > 0 && (
              <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-6 gap-2">
                {others.map(p => (
                  <div key={p.id} className="space-y-1">
                    <Img p={p} small />
                    <div className="flex items-center justify-between gap-1">
                      <p className="text-[10px] text-gray-400 truncate">{origin(p)}</p>
                      <button type="button" onClick={() => remove(p)} disabled={!!busy} title="Quitar"
                        className="text-[11px] text-red-600 hover:text-red-700 disabled:opacity-50">✕</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
