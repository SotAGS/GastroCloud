import { NextFunction, Request, Response } from 'express';
import { SecurityService } from '../services/security.service';
import { HttpError } from '../utils/http-error.util';

export class SecurityController {
  private readonly securityService = new SecurityService();

  private wantsJson(req: Request): boolean {
    return req.accepts('json') === 'json';
  }

  private async renderDashboard(
    req: Request,
    res: Response,
    statusCode = 200,
    error: string | null = null,
    createUserForm: Record<string, string | boolean> | null = null,
  ): Promise<void> {
    const companyId = req.session.user?.companyId;
    if (!companyId) {
      throw new HttpError(403, 'La cuenta no está asociada a una empresa.');
    }
    const data = await this.securityService.securityDashboard(companyId, req.session.user?.role);

    res.status(statusCode).render('seguridad/usuarios', {
      user: req.session.user,
      users: data.users,
      roles: data.roles,
      assignableRoles: data.assignableRoles,
      locals: data.locals,
      canManageRoles: data.canManageRoles && (
        req.session.user?.subscriptionPlan === 'PREMIUM' || Boolean(req.session.support?.targetCompanyId)
      ),
      availablePermissions: data.availablePermissions,
      error,
      notice: req.query.usuario === 'creado' ? 'Usuario creado correctamente y agregado a la lista.' : null,
      createUserForm,
    });
  }

  async dashboard(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await this.renderDashboard(req, res);
    } catch (error) {
      next(error);
    }
  }

  async createUser(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await this.securityService.createUser(
        {
          fullName: String(req.body.fullName ?? ''),
          username: String(req.body.username ?? ''),
          email: String(req.body.email ?? ''),
          recoveryEmail: String(req.body.recoveryEmail ?? ''),
          password: String(req.body.password ?? ''),
          roleId: String(req.body.roleId ?? ''),
          companyId: String(req.body.companyId ?? req.session.user?.companyId ?? ''),
          localId: String(req.body.localId ?? req.session.user?.localId ?? ''),
          isActive: req.body.isActive === 'on',
        },
        {
          companyId: req.session.user?.companyId ?? null,
          subscriptionPlan: req.session.user?.subscriptionPlan ?? null,
          role: req.session.user?.role ?? '',
        },
      );

      if (this.wantsJson(req)) {
        res.status(201).json({ redirect: '/seguridad?usuario=creado' });
        return;
      }
      res.redirect('/seguridad?usuario=creado');
    } catch (error) {
      if (error instanceof HttpError) {
        if (this.wantsJson(req)) {
          const message = error.message.toLowerCase();
          const field = message.includes('nombre de usuario') ? 'username' : message.includes('email') || message.includes('correo') ? 'email' : null;
          res.status(error.statusCode).json({ error: error.message, field });
          return;
        }
        try {
          await this.renderDashboard(req, res, error.statusCode, error.message, {
            fullName: String(req.body.fullName ?? ''),
            username: String(req.body.username ?? ''),
            email: String(req.body.email ?? ''),
            recoveryEmail: String(req.body.recoveryEmail ?? ''),
            roleId: String(req.body.roleId ?? ''),
            localId: String(req.body.localId ?? ''),
            isActive: req.body.isActive === 'on',
          });
        } catch (renderError) {
          next(renderError);
        }
        return;
      }
      if (this.wantsJson(req)) {
        console.error('No se pudo crear el usuario.', error);
        res.status(500).json({ error: 'No se pudo crear el usuario. Intenta nuevamente; los datos siguen en el formulario.' });
        return;
      }
      next(error);
    }
  }

  async updateUser(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await this.securityService.updateUser(String(req.params.id), {
        fullName: String(req.body.fullName ?? ''),
        username: String(req.body.username ?? ''),
        email: String(req.body.email ?? ''),
        recoveryEmail: req.body.recoveryEmail === undefined ? undefined : String(req.body.recoveryEmail),
        roleId: String(req.body.roleId ?? ''),
        localId: String(req.body.localId ?? ''),
        isActive: req.body.isActive === 'on',
        password: req.body.password ? String(req.body.password) : undefined,
      }, String(req.session.user?.companyId ?? ''), req.session.user?.role);

      res.redirect('/seguridad');
    } catch (error) {
      if (error instanceof HttpError) {
        try { await this.renderDashboard(req, res, error.statusCode, error.message); } catch (renderError) { next(renderError); }
        return;
      }
      next(error);
    }
  }

  async deleteUser(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await this.securityService.deleteUser(
        String(req.params.id),
        String(req.session.user?.companyId ?? ''),
        req.session.user?.role,
      );
      res.redirect('/seguridad');
    } catch (error) {
      if (error instanceof HttpError) {
        try { await this.renderDashboard(req, res, error.statusCode, error.message); } catch (renderError) { next(renderError); }
        return;
      }
      next(error);
    }
  }

  async setUserDeletedState(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = String(req.params.id);
      const companyId = String(req.session.user?.companyId ?? '');
      const actorRole = req.session.user?.role;
      if (req.path.endsWith('/recuperar')) await this.securityService.restoreUser(userId, companyId, actorRole);
      else await this.securityService.deactivateUser(userId, companyId, actorRole);
      res.redirect('/seguridad');
    } catch (error) {
      if (error instanceof HttpError) {
        try { await this.renderDashboard(req, res, error.statusCode, error.message); } catch (renderError) { next(renderError); }
        return;
      }
      next(error);
    }
  }

  async updateUserSecurity(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = String(req.params.id);
      await this.securityService.updateUserSecurity(userId, {
        roleId: String(req.body.roleId ?? ''),
        isActive: req.body.isActive === 'on',
      }, String(req.session.user?.companyId ?? ''), req.session.user?.role);
      res.redirect('/seguridad');
    } catch (error) {
      if (error instanceof HttpError) {
        try {
          await this.renderDashboard(req, res, error.statusCode, error.message);
        } catch (renderError) {
          next(renderError);
        }
        return;
      }
      next(error);
    }
  }

  async createRole(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await this.securityService.createRole({
        name: String(req.body.name ?? ''),
        description: String(req.body.description ?? ''),
      }, String(req.session.user?.companyId ?? ''));
      res.redirect('/seguridad');
    } catch (error) {
      next(error);
    }
  }

  async updateRole(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await this.securityService.updateRole(String(req.params.id), {
        name: String(req.body.name ?? ''),
        description: String(req.body.description ?? ''),
      }, String(req.session.user?.companyId ?? ''));
      res.redirect('/seguridad');
    } catch (error) {
      next(error);
    }
  }

  async deleteRole(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await this.securityService.deleteRole(String(req.params.id), String(req.session.user?.companyId ?? ''));
      res.redirect('/seguridad');
    } catch (error) {
      next(error);
    }
  }

  async updateRolePermissions(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const rawPermissions = req.body.permissions;
      const permissions = Array.isArray(rawPermissions)
        ? rawPermissions.map(String)
        : rawPermissions
        ? [String(rawPermissions)]
        : [];

      await this.securityService.updateRolePermissions(
        String(req.params.id),
        { permissions },
        String(req.session.user?.companyId ?? ''),
      );
      res.redirect('/seguridad');
    } catch (error) {
      next(error);
    }
  }

}
