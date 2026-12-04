// src/lib/inspectionBaseline.ts
// Fotos de referencia para las inspecciones = las FOTOS ACTUALES del vehículo (ver @/lib/vehiclePhotoSet):
// una por vista + las de daños. En cada entrega o regreso se pregunta si el vehículo sigue igual:
//   - Sí → se reutilizan estas fotos (no se toman nuevas).
//   - No → solo se fotografían los daños nuevos; al guardar, esas fotos pasan a ser las actuales
//          (en su vista) y las anteriores quedan solo para comparar.

import type { SupabaseClient } from '@supabase/supabase-js'
import { loadVehiclePhotos, signVehiclePhotos, VIEW_ANGLES } from './vehiclePhotoSet'

export interface BaselineItem { id: string; storage_path: string; angle: string | null; bucket: string }
export interface BaselineSet {
  items: BaselineItem[]
  /** Fecha de la foto actual más reciente */
  updatedAt?: string
}

const ORDER = [...VIEW_ANGLES, 'other'] as string[]

export async function loadBaselineSet(supabase: SupabaseClient, vehicleId: string | null | undefined): Promise<BaselineSet> {
  if (!vehicleId) return { items: [] }
  const { current } = await loadVehiclePhotos(supabase, vehicleId)
  const items = current
    .map(r => ({ id: r.id, storage_path: r.storage_path, angle: r.angle, bucket: r.bucket }))
    .sort((a, b) => ORDER.indexOf(a.angle ?? 'other') - ORDER.indexOf(b.angle ?? 'other'))
  const updatedAt = current.map(r => r.created_at).sort().pop()
  return { items, updatedAt }
}

/** Enlaces temporales para mostrar las fotos de referencia */
export async function signBaseline(supabase: SupabaseClient, set: BaselineSet, expiresIn = 3600) {
  const urls = await signVehiclePhotos(supabase, set.items, expiresIn)
  return set.items.map(i => ({ id: i.id, signedUrl: urls.get(i.id) ?? '', angle: i.angle }))
}
