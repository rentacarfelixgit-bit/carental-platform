-- ═══════════════════════════════════════════════════════════════════════════
-- Documentos del vehículo: foto o PDF de la MATRÍCULA y del SEGURO
-- Para tenerlos a mano y enviárselos a un cliente cuando haga falta.
-- Ejecutar completo en Supabase → SQL Editor. Es idempotente: se puede correr varias veces.
-- ═══════════════════════════════════════════════════════════════════════════

-- 1. Tabla (varios archivos por tipo: por ejemplo, frente y reverso de la matrícula)
CREATE TABLE IF NOT EXISTS public.vehicle_documents (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id   uuid        NOT NULL REFERENCES public.vehicles(id) ON DELETE CASCADE,
  tenant_id    uuid        NOT NULL,
  doc_type     text        NOT NULL CHECK (doc_type IN ('registration', 'insurance')),
  storage_path text        NOT NULL,
  file_name    text,
  mime_type    text,
  created_by   uuid        REFERENCES public.users(id),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vehicle_documents_vehicle ON public.vehicle_documents(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_vehicle_documents_tenant  ON public.vehicle_documents(tenant_id);

-- 2. Permisos por negocio (igual que las fotos del vehículo)
ALTER TABLE public.vehicle_documents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tenant_select_vehicle_documents" ON public.vehicle_documents;
DROP POLICY IF EXISTS "tenant_insert_vehicle_documents" ON public.vehicle_documents;
DROP POLICY IF EXISTS "tenant_delete_vehicle_documents" ON public.vehicle_documents;
CREATE POLICY "tenant_select_vehicle_documents" ON public.vehicle_documents
  FOR SELECT USING (tenant_id = get_my_tenant_id());
CREATE POLICY "tenant_insert_vehicle_documents" ON public.vehicle_documents
  FOR INSERT WITH CHECK (tenant_id = get_my_tenant_id());
CREATE POLICY "tenant_delete_vehicle_documents" ON public.vehicle_documents
  FOR DELETE USING (tenant_id = get_my_tenant_id());
GRANT SELECT, INSERT, DELETE ON public.vehicle_documents TO authenticated;

-- 3. Almacenamiento privado (imágenes y PDF, máx. 10 MB)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('vehicle-documents', 'vehicle-documents', false, 10485760,
        ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
ON CONFLICT (id) DO NOTHING;

-- Ruta de cada archivo: {tenant_id}/{vehicle_id}/{archivo}
DROP POLICY IF EXISTS "vehicle_documents_insert" ON storage.objects;
DROP POLICY IF EXISTS "vehicle_documents_select" ON storage.objects;
DROP POLICY IF EXISTS "vehicle_documents_delete" ON storage.objects;
CREATE POLICY "vehicle_documents_insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'vehicle-documents' AND (storage.foldername(name))[1] = (get_my_tenant_id())::text);
CREATE POLICY "vehicle_documents_select" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'vehicle-documents' AND (storage.foldername(name))[1] = (get_my_tenant_id())::text);
CREATE POLICY "vehicle_documents_delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'vehicle-documents' AND (storage.foldername(name))[1] = (get_my_tenant_id())::text);

NOTIFY pgrst, 'reload schema';
