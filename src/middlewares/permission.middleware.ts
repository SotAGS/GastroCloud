import { NextFunction, Request, Response } from 'express';
import { SecurityService } from '../services/security.service';

const securityService = new SecurityService();

const permissionLabel = (permission: string): string => ({
  'ventas:view': 'consultar ventas',
  'ventas:create': 'registrar ventas',
  'compras:view': 'consultar compras y proveedores',
  'compras:create': 'registrar compras',
  'compras:update-status': 'recibir o cerrar compras',
  'stock:view': 'consultar el stock',
  'catalog:read': 'consultar el catálogo y los proveedores',
  'catalog:manage-products': 'crear o editar productos',
  'catalog:manage-categories': 'gestionar categorías',
  'catalog:manage-suppliers': 'gestionar proveedores',
  'reportes:view': 'consultar reportes',
  'seguridad:view': 'consultar usuarios y roles',
  'seguridad:manage-users': 'gestionar usuarios',
  'seguridad:manage-roles': 'gestionar roles',
  'seguridad:manage-permissions': 'cambiar permisos',
}[permission] ?? 'consultar esta información');

export const loadNavigationPermissions = (req: Request, res: Response, next: NextFunction): void => {
  const user = req.session.user;
  res.locals.canNavigate = (permission: string): boolean =>
    Boolean(user?.role && (user.role.trim().toUpperCase() === 'ADMIN' || user.permissions?.includes(permission)));
  next();
};

export const requirePermission = (permission: string) => {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const roleName = req.session.user?.role?.trim().toUpperCase();
    const roleId = req.session.user?.roleId;
    const sessionPermissions = req.session.user?.permissions || [];

    if (!roleName) {
      res.status(401).render('partials/error-page', {
        user: req.session.user ?? null,
        message: 'Sesion invalida. Inicia sesion nuevamente.',
        details: [],
      });
      return;
    }

    if (roleName === 'ADMIN') {
      next();
      return;
    }

    if (sessionPermissions.includes(permission)) {
      next();
      return;
    }

    const hasPermission = roleId ? await securityService.roleHasPermission(roleId, permission) : false;
    if (!hasPermission) {
      res.status(403).render('partials/error-page', {
        user: req.session.user ?? null,
        message: `Tu usuario no tiene permiso para ${permissionLabel(permission)}. Contacta al administrador de tu empresa para solicitar acceso.`,
        details: [],
      });
      return;
    }

    next();
  };
};
