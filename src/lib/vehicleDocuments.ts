// src/lib/vehicleDocuments.ts
// Documentos del vehículo (matrícula y seguro): foto o PDF, varios archivos por tipo.

import type { SupabaseClient } from '@supabase/supabase-js'

export type VehicleDocType = 'registration' | 'insurance'
export const VEHICLE_DOC_BUCKET = 'vehicle-documents'
export const VEHICLE_DOC_LABELS: Record<VehicleDocType, string> = {
  registration: 'Matrícula',
  insurance: 'Seguro',
}

export interface VehicleDocFile {
  id: string
  doc_type: VehicleDocType
  storage_path: string
  file_name: string | null
  mime_type: string | null
  created_at: string
  url: string | null
}

/** Documentos de un vehículo con enlace temporal (si la tabla aún no existe, lista vacía) */
export async function loadVehicleDocuments(supabase: SupabaseClient, vehicleId: string, expiresIn = 3600): Promise<VehicleDocFile[]> {
  const { data, error } = await supabase.from('vehicle_documents')
    .select('id, doc_type, storage_path, file_name, mime_type, created_at')
    .eq('vehicle_id', vehicleId)
    .order('created_at', { ascending: true })
  if (error || !data?.length) return []
  const { data: signed } = await supabase.storage.from(VEHICLE_DOC_BUCKET)
    .createSignedUrls(data.map(d => d.storage_path), expiresIn)
  return data.map((d, i) => ({ ...(d as Omit<VehicleDocFile, 'url'>), url: signed?.[i]?.signedUrl ?? null }))
}
