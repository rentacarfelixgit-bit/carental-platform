'use client'

// src/app/dashboard/flota/[id]/editar/VehicleDocuments.tsx
// Documentos del vehículo: MATRÍCULA y SEGURO (foto o PDF; varios archivos por tipo, p. ej. frente y reverso).
// Todos pueden verlos, descargarlos y compartirlos con un cliente; subir y quitar: administradores.

import { useCallback, useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import {
  VEHICLE_DOC_BUCKET, VEHICLE_DOC_LABELS, loadVehicleDocuments,
  type VehicleDocFile, type VehicleDocType,
} from '@/lib/vehicleDocuments'

const SHARE_LINK_SECONDS = 7 * 24 * 3600 // enlace para el cliente: 7 días

/** Comprime fotos de documentos sin perder legibilidad (lado mayor 2000 px) */
async function compressDocImage(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) return file
  return new Promise(resolve => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      URL.revokeObjectURL(url)
      const MAX = 2000
      let { width, height } = img
      if (width > MAX || height > MAX) {
        if (width > height) { height = Math.round(height * MAX / width); width = MAX }
        else { width = Math.round(width * MAX / height); height = MAX }
      }
      const canvas = document.createElement('canvas')
      canvas.width = width; canvas.height = height
      canvas.getContext('2d')!.drawImage(img, 0, 0, width, height)
      canvas.toBlob(b => resolve(b ?? file), 'image/jpeg', 0.88)
    }
    img.onerror = () => resolve(file)
    img.src = url
  })
}

export default function VehicleDocuments({ vehicleId, tenantId, canEdit, vehicleLabel }: {
  vehicleId: string; tenantId: string; canEdit: boolean; vehicleLabel: string
}) {
  const [supabase] = useState(() => createClient())
  const [docs, setDocs] = useState<VehicleDocFile[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null) // tipo subiendo o id borrando/compartiendo
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const inputs = { registration: useRef<HTMLInputElement>(null), insurance: useRef<HTMLInputElement>(null) }

  const load = useCallback(async () => {
    setDocs(await loadVehicleDocuments(supabase, vehicleId))
  }, [supabase, vehicleId])
  useEffect(() => {
    let alive = true
    loadVehicleDocuments(supabase, vehicleId).then(d => { if (alive) { setDocs(d); setLoading(false) } })
    return () => { alive = false }
  }, [supabase, vehicleId])

  async function upload(type: VehicleDocType, files: FileList | null) {
    if (!files?.length) return
    setBusy(type); setMsg(null)
    const { data: { user } } = await supabase.auth.getUser()
    for (const file of Array.from(files)) {
      const isPdf = file.type === 'application/pdf'
      if (!isPdf && !file.type.startsWith('image/')) { setMsg({ kind: 'error', text: `${file.name}: solo fotos o PDF.` }); continue }
      const body = await compressDocImage(file)
      const ext = isPdf ? 'pdf' : 'jpg'
      const path = `${tenantId}/${vehicleId}/${type}_${crypto.randomUUID()}.${ext}`
      const contentType = isPdf ? 'application/pdf' : 'image/jpeg'
      const { error: upErr } = await supabase.storage.from(VEHICLE_DOC_BUCKET).upload(path, body, { contentType, upsert: false })
      if (upErr) {
        setMsg({ kind: 'error', text: /bucket not found/i.test(upErr.message)
          ? 'Falta correr supabase_documentos_vehiculo_dic2026.sql en Supabase.'
          : `No se pudo subir ${file.name}: ${upErr.message}` })
        continue
      }
      const { error: dbErr } = await supabase.from('vehicle_documents').insert({
        vehicle_id: vehicleId, tenant_id: tenantId, doc_type: type, storage_path: path,
        file_name: file.name, mime_type: contentType, created_by: user?.id ?? null,
      })
      if (dbErr) {
        await supabase.storage.from(VEHICLE_DOC_BUCKET).remove([path])
        setMsg({ kind: 'error', text: `No se pudo guardar ${file.name}: ${dbErr.message}` })
      }
    }
    if (inputs[type].current) inputs[type].current.value = ''
    setBusy(null)
    await load()
  }

  async function remove(d: VehicleDocFile) {
    if (!confirm(`¿Quitar este archivo de ${VEHICLE_DOC_LABELS[d.doc_type].toLowerCase()}?`)) return
    setBusy(d.id); setMsg(null)
    await supabase.storage.from(VEHICLE_DOC_BUCKET).remove([d.storage_path])
    await supabase.from('vehicle_documents').delete().eq('id', d.id)
    setDocs(prev => prev.filter(x => x.id !== d.id))
    setBusy(null)
  }

  /** Compartir con el cliente: en el celular abre WhatsApp, correo, etc. con el archivo; si no, copia un enlace de 7 días */
  async function share(d: VehicleDocFile) {
    setBusy(d.id); setMsg(null)
    const title = `${VEHICLE_DOC_LABELS[d.doc_type]} — ${vehicleLabel}`
    try {
      const { data: signed } = await supabase.storage.from(VEHICLE_DOC_BUCKET).createSignedUrl(d.storage_path, SHARE_LINK_SECONDS)
      const link = signed?.signedUrl
      if (!link) throw new Error('No se pudo crear el enlace')
      const isPdf = d.mime_type === 'application/pdf'
      const file = await fetch(link).then(r => r.blob())
        .then(b => new File([b], `${VEHICLE_DOC_LABELS[d.doc_type]} ${vehicleLabel}.${isPdf ? 'pdf' : 'jpg'}`, { type: b.type }))
        .catch(() => null)
      if (file && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title })
      } else {
        await navigator.clipboard.writeText(link)
        setMsg({ kind: 'ok', text: `Enlace de ${VEHICLE_DOC_LABELS[d.doc_type].toLowerCase()} copiado (vale 7 días). Pégalo en WhatsApp o en un correo para el cliente.` })
      }
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') setMsg({ kind: 'error', text: 'No se pudo compartir el archivo.' })
    }
    setBusy(null)
  }

  return (
    <div className="mx-6 mb-6 bg-white border border-gray-200 rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-gray-100">
        <h2 className="text-sm font-medium text-gray-700">Documentos del vehículo</h2>
        <p className="text-xs text-gray-400 mt-0.5">
          Foto o PDF de la matrícula y del seguro, a la mano para enviarlos a un cliente cuando haga falta.
        </p>
      </div>

      {msg && (
        <p className={`mx-5 mt-4 text-sm rounded-lg px-3 py-2 ${msg.kind === 'ok' ? 'bg-green-50 text-green-800 border border-green-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
          {msg.text}
        </p>
      )}

      <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
        {(['registration', 'insurance'] as VehicleDocType[]).map(type => {
          const list = docs.filter(d => d.doc_type === type)
          return (
            <section key={type} className="border border-gray-200 rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-gray-800">{VEHICLE_DOC_LABELS[type]}</h3>
                {!loading && list.length === 0 && <span className="text-[11px] font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-0.5">Falta</span>}
              </div>

              {loading ? (
                <div className="h-24 flex items-center justify-center"><div className="animate-spin w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full" /></div>
              ) : list.length === 0 ? (
                <p className="text-xs text-gray-400">Sin archivos todavía.</p>
              ) : (
                <ul className="grid grid-cols-2 gap-2">
                  {list.map(d => {
                    const isPdf = d.mime_type === 'application/pdf'
                    return (
                      <li key={d.id} className="border border-gray-200 rounded-lg overflow-hidden">
                        <a href={d.url ?? '#'} target="_blank" rel="noopener noreferrer" className="block aspect-[4/3] bg-gray-50" title="Ver / descargar">
                          {isPdf || !d.url ? (
                            <div className="w-full h-full flex flex-col items-center justify-center text-gray-500">
                              <span className="text-xs font-semibold border border-gray-300 rounded px-1.5 py-0.5">PDF</span>
                              <span className="text-[11px] mt-1 px-2 truncate max-w-full">{d.file_name ?? 'Documento'}</span>
                            </div>
                          ) : (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={d.url} alt={VEHICLE_DOC_LABELS[type]} className="w-full h-full object-cover" />
                          )}
                        </a>
                        <div className="flex divide-x divide-gray-100 border-t border-gray-100 text-xs">
                          <button type="button" onClick={() => share(d)} disabled={busy === d.id}
                            className="flex-1 py-1.5 text-blue-600 hover:bg-blue-50 disabled:opacity-50">
                            {busy === d.id ? '…' : 'Compartir'}
                          </button>
                          {canEdit && (
                            <button type="button" onClick={() => remove(d)} disabled={busy === d.id}
                              className="flex-1 py-1.5 text-red-600 hover:bg-red-50 disabled:opacity-50">Quitar</button>
                          )}
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}

              {canEdit && (
                <>
                  <input ref={inputs[type]} type="file" accept="image/*,application/pdf" multiple className="hidden"
                    onChange={e => upload(type, e.target.files)} />
                  <button type="button" onClick={() => inputs[type].current?.click()} disabled={busy === type}
                    className="w-full text-sm font-medium px-3 py-2 rounded-lg border border-dashed border-gray-300 text-gray-700 hover:border-blue-400 hover:text-blue-600 disabled:opacity-50">
                    {busy === type ? 'Subiendo…' : `+ Subir ${VEHICLE_DOC_LABELS[type].toLowerCase()} (foto o PDF)`}
                  </button>
                </>
              )}
            </section>
          )
        })}
      </div>
    </div>
  )
}
