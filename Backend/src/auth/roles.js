export const VALID_ROLES = ['resident', 'security_guard', 'admin'];

export const ROLE_PERMISSIONS = {
  resident: new Set([
    'visitors:read',
    'visitors:preapprove',
    'visitors:approve',
    'visitors:reject',
    'feedback:create',
    'feedback:read',
    'sos:trigger',
    'sos:read',
    'parking:read',
    'parking:update',
  ]),
  security_guard: new Set([
    'visitors:read',
    'visitors:preapprove',
    'visitors:create_walkin',
    'visitors:checkin',
    'visitors:checkout',
    'security:verify',
    'security:monitor',
    'security:report',
    'feedback:create',
    'feedback:read',
    'sos:trigger',
    'sos:read',
    'sos:manage',
    'parking:read',
    'parking:update',
  ]),
  admin: new Set([
    'visitors:read',
    'visitors:preapprove',
    'visitors:approve',
    'visitors:reject',
    'visitors:create_walkin',
    'visitors:checkin',
    'visitors:checkout',
    'visitors:delete',
    'security:verify',
    'security:monitor',
    'security:report',
    'feedback:create',
    'feedback:read',
    'feedback:manage',
    'sos:trigger',
    'sos:read',
    'sos:manage',
    'parking:read',
    'parking:update',
    'admin:users',
  ]),
};

export function normalizeRole(rawRole) {
  if (typeof rawRole !== 'string') return 'resident';
  const normalized = rawRole.trim().toLowerCase();
  return VALID_ROLES.includes(normalized) ? normalized : null;
}

export function hasPermission(role, permission) {
  const perms = ROLE_PERMISSIONS[role];
  return perms ? perms.has(permission) : false;
}
