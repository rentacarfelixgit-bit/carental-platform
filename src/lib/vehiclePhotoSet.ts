// src/lib/vehiclePhotoSet.ts
// FOTOS DEL VEHÍCULO: un solo juego ACTUAL por vehículo.
//  · Vistas (frente, trasera, lateral izq., lateral der., interior): UNA foto actual por vista.
//    Al subir una nueva (desde Flotilla o desde una inspección), la anterior pasa a "anterior"
//    (solo para comparar) y las más viejas se descartan → no se acumulan fotos.
//  · Daños / otras ("Otro"): se suman al juego actual hasta que se quiten en Flotilla.
// Tabla vehicle_photos (supabase_fotos_vehiculo_dic2026.sql):
//   superseded_at = null → actual · bucket = dónde está el archivo · inspection_id = de qué inspección salió.
// Funciona con el cliente del navegador (Flotilla) y con el del servidor (inspecciones).

import type { SupabaseClient } from '@supabase/supabase-js'

export const VIEW_ANGLES = ['front', 'rear', 'left', 'right', 'interior'] as const
export type PhotoBucket = 'vehicle-photos' | 'inspection-photos'
/** Fotos anteriores que se guardan por vista (para comparar) */
const KEEP_PREVIOUS_PER_VIEW = 1

export interface VehiclePhotoRow {
  id: string
  storage_path: string
  angle: string | null
  bucket: PhotoBucket
  inspection_id: string | null
  created_at: string
  superseded_at: string | null
}

export const isView = (angle: string | null | undefined) => (VIEW_ANGLES as readonly string[]).includes(angle ?? '')

/** Agrega fotos nuevas al juego del vehículo (reemplaza la vista si ya tenía una) */
export async function addVehiclePhotos(
  supabase: SupabaseClient,
  p: { tenantId: string; vehicleId: string; photos: { storage_path: string; angle: string | null }[]; bucket: PhotoBucket; inspectionId?: string | null },
): Promise<{ error?: string }> {
  const now = new Date().toISOString()
  const views = [...new Set(p.photos.map(f => f.angle).filter(isView))] as string[]
  if (views.length) {
    const { error } = await supabase.from('vehicle_photos').update({ superseded_at: now })
      .eq('vehicle_id', p.vehicleId).is('superseded_at', null).in('angle', views)
    if (error) return { error: error.message }
  }
  // Si llegan dos fotos de la misma vista, la última es la actual
  const lastIdx = new Map<string, number>()
  p.photos.forEach((f, i) => { if (isView(f.angle)) lastIdx.set(f.angle!, i) })
  const { error } = await supabase.from('vehicle_photos').insert(p.photos.map((f, i) => ({
    vehicle_id: p.vehicleId, tenant_id: p.tenantId, storage_path: f.storage_path,
    angle: f.angle ?? 'other', bucket: p.bucket, inspection_id: p.inspectionId ?? null,
    superseded_at: isView(f.angle) && lastIdx.get(f.angle!) !== i ? now : null,
  })))
  if (error) return { error: error.message }
  await prunePrevious(supabase, p.vehicleId, views)
  return {}
}

/** Deja solo KEEP_PREVIOUS_PER_VIEW fotos anteriores por vista; borra los archivos de Flotilla que sobran */
export async function prunePrevious(supabase: SupabaseClient, vehicleId: string, views: string[] = [...VIEW_ANGLES]) {
  if (!views.length) return
  const { data } = await supabase.from('vehicle_photos')
    .select('id, storage_path, angle, bucket, superseded_at')
    .eq('vehicle_id', vehicleId).not('superseded_at', 'is', null).in('angle', views)
    .order('superseded_at', { ascending: false })
  const seen = new Map<string, number>()
  const drop: { id: string; storage_path: string; bucket: string }[] = []
  for (const r of (data ?? []) as { id: string; storage_path: string; angle: string; bucket: string }[]) {
    const n = (seen.get(r.angle) ?? 0) + 1
    seen.set(r.angle, n)
    if (n > KEEP_PREVIOUS_PER_VIEW) drop.push(r)
  }
  if (!drop.length) return
  await supabase.from('vehicle_photos').delete().in('id', drop.map(d => d.id))
  // Los archivos de inspección se conservan (son evidencia de esa inspección)
  const files = drop.filter(d => d.bucket === 'vehicle-photos').map(d => d.storage_path)
  if (files.length) await supabase.storage.from('vehicle-photos').remove(files)
}

/** Quitar una foto. Si era la foto actual de una vista, la anterior vuelve a ser la actual. */
export async function removeVehiclePhoto(supabase: SupabaseClient, vehicleId: string, photo: VehiclePhotoRow): Promise<{ error?: string }> {
  const { error } = await supabase.from('vehicle_photos').delete().eq('id', photo.id)
  if (error) return { error: error.message }
  // El archivo de Flotilla se borra; el de una inspección se conserva (es evidencia de esa inspección)
  if (photo.bucket === 'vehicle-photos') await supabase.storage.from('vehicle-photos').remove([photo.storage_path])
  if (isView(photo.angle) && !photo.superseded_at) {
    const { data: prev } = await supabase.from('vehicle_photos').select('id')
      .eq('vehicle_id', vehicleId).eq('angle', photo.angle!).not('superseded_at', 'is', null)
      .order('superseded_at', { ascending: false }).limit(1)
    if (prev?.[0]) await supabase.from('vehicle_photos').update({ superseded_at: null }).eq('id', prev[0].id)
  }
  return {}
}

/** Fotos del vehículo: las actuales y las anteriores (para comparar) */
export async function loadVehiclePhotos(supabase: SupabaseClient, vehicleId: string): Promise<{ current: VehiclePhotoRow[]; previous: VehiclePhotoRow[]; needsSql?: boolean }> {
  const { data, error } = await supabase.from('vehicle_photos')
    .select('id, storage_path, angle, bucket, inspection_id, created_at, superseded_at')
    .eq('vehicle_id', vehicleId)
    .order('created_at', { ascending: true })
  if (error) {
    // Aún no se corrió supabase_fotos_vehiculo_dic2026.sql: se muestran todas como actuales
    const { data: old } = await supabase.from('vehicle_photos').select('id, storage_path, angle, created_at')
      .eq('vehicle_id', vehicleId).order('created_at', { ascending: true })
    return {
      current: (old ?? []).map(o => ({ ...(o as { id: string; storage_path: string; angle: string | null; created_at: string }), bucket: 'vehicle-photos' as const, inspection_id: null, superseded_at: null })),
      previous: [], needsSql: true,
    }
  }
  const rows = (data ?? []) as VehiclePhotoRow[]
  return { current: rows.filter(r => !r.superseded_at), previous: rows.filter(r => r.superseded_at) }
}

/** Enlaces temporales para mostrar fotos (pueden estar en los dos buckets) */
export async function signVehiclePhotos(supabase: SupabaseClient, rows: { id: string; storage_path: string; bucket: string }[], expiresIn = 3600) {
  const urls = new Map<string, string>()
  for (const bucket of ['vehicle-photos', 'inspection-photos']) {
    const list = rows.filter(r => r.bucket === bucket)
    if (!list.length) continue
    const { data } = await supabase.storage.from(bucket).createSignedUrls(list.map(r => r.storage_path), expiresIn)
    list.forEach((r, k) => urls.set(r.id, data?.[k]?.signedUrl ?? ''))
  }
  return urls
}
