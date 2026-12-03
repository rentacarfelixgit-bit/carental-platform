// src/lib/roles.ts
// Roles de usuario y qué puede hacer cada uno.
//
//  - propietario  → El dueño del negocio: ve y modifica todo.
//  - admin        → El administrador / facilitador: los mismos permisos que el propietario.
//  - operator     → Agente de renta: abre y cierra contratos, entrega y recibe vehículos.
//  - auxiliar     → Entrega y recibe vehículos (sección Inspección de vehículos).
//                   Futuro: cambiar el estado de los vehículos (mantenimiento, disponible, de taller).
//  - superadmin   → Interno de la plataforma.
//  (Futuro, sin implementar: mecánico → órdenes de piezas, estado de vehículos, inventario de piezas.)
//
// El valor 'operator' se conserva en la base de datos (usuarios existentes); en pantalla se llama
// "Agente de renta". 'propietario' y 'auxiliar' requieren supabase_roles_nov2026.sql.

export type UserRole = 'superadmin' | 'propietario' | 'admin' | 'operator' | 'auxiliar'

/** Roles con todos los permisos */
export const ADMIN_ROLES = ['superadmin', 'propietario', 'admin'] as const

/** Roles que un administrador puede asignar desde Usuarios */
export const ASSIGNABLE_ROLES = ['propietario', 'admin', 'operator', 'auxiliar'] as const
export type AssignableRole = typeof ASSIGNABLE_ROLES[number]

export const ROLE_INFO: Record<UserRole, { label: string; description: string; badge: string }> = {
  superadmin:  { label: 'Superadmin',      description: 'Acceso total a la plataforma',                       badge: 'bg-purple-100 text-purple-700' },
  propietario: { label: 'Propietario',     description: 'Ve y modifica todo',                                 badge: 'bg-indigo-100 text-indigo-700' },
  admin:       { label: 'Administrador',   description: 'Los mismos permisos que el propietario',             badge: 'bg-blue-100 text-blue-700' },
  operator:    { label: 'Agente de renta', description: 'Abre y cierra contratos, entrega y recibe vehículos', badge: 'bg-gray-100 text-gray-700' },
  auxiliar:    { label: 'Auxiliar',        description: 'Entrega y recibe vehículos',                         badge: 'bg-amber-100 text-amber-800' },
}

export const roleLabel = (role: string | null | undefined) =>
  ROLE_INFO[(role ?? '') as UserRole]?.label ?? (role || '—')

export const isAdminRole = (role: string | null | undefined) =>
  (ADMIN_ROLES as readonly string[]).includes(role ?? '')

/** Roles con acceso restringido a unas pocas secciones */
export const isLimitedRole = (role: string | null | undefined) => role === 'auxiliar'

/** ¿Puede entregar y recibir vehículos (inspecciones, sección Inspección de vehículos)? */
export const canHandleVehicles = (role: string | null | undefined) =>
  isAdminRole(role) || role === 'operator' || role === 'auxiliar'

/** Página de inicio de cada rol */
export function homeForRole(role: string | null | undefined): string {
  if (role === 'auxiliar') return '/dashboard/inspeccion-vehiculos'
  return '/dashboard'
}

// Rutas permitidas para el auxiliar (el resto redirige a su inicio)
const UUID = '[0-9a-fA-F-]{36}'
const AUXILIAR_ROUTES: RegExp[] = [
  /^\/dashboard\/inspeccion-vehiculos(\/|$)/,
  new RegExp(`^/dashboard/reservas/${UUID}/inspecciones(/|$)`),    // entregar / recibir
  new RegExp(`^/dashboard/reservas/${UUID}/cambio-vehiculo(/|$)`), // cambio de vehículo ya iniciado: recibir uno, entregar otro
]

/** ¿Puede este rol abrir esta ruta del dashboard? (los demás roles abren todo lo que ya tenían) */
export function canAccessPath(role: string | null | undefined, pathname: string): boolean {
  if (role === 'auxiliar') return AUXILIAR_ROUTES.some(r => r.test(pathname))
  return true
}
