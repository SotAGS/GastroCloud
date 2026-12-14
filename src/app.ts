import express from 'express';
import path from 'path';
import methodOverride from 'method-override';
import routes from './routes/index.routes';
import { configureViews } from './config/view.config';
import { isProduction } from './config/env.config';
import { sessionMiddleware } from './config/session.config';
import { errorHandler } from './middlewares/error.middleware';
import { notFoundHandler } from './middlewares/not-found.middleware';
import { BootstrapSecurityService } from './services/bootstrap-security.service';
import { supportContext } from './middlewares/support.middleware';
import { loadNavigationPermissions } from './middlewares/permission.middleware';
import { formatProductQuantity, formatProductUnit, formatQuantity, formatQuantityInput } from './utils/quantity-format.util';

export const createApp = () => {
  const app = express();

  // Render terminates HTTPS at its reverse proxy, so trust its forwarded protocol
  // by default in production. Local development continues to trust no proxies.
  const proxyHops = process.env.TRUST_PROXY_HOPS ?? (isProduction ? '1' : '0');
  if (!/^(?:[0-9]|1[0-6])$/.test(proxyHops)) {
    throw new Error('TRUST_PROXY_HOPS debe ser un entero entre 0 y 16.');
  }
  app.set('trust proxy', Number(proxyHops));

  configureViews(app);

  app.use(express.urlencoded({ extended: true }));
  app.use(express.json());
  app.use(methodOverride((req) => typeof req.body?._method === 'string' ? req.body._method : undefined));
  app.use(methodOverride('_method'));
  app.use(sessionMiddleware);
  app.use(express.static(path.join(process.cwd(), 'src', 'public')));
  app.use(supportContext);
  app.use(loadNavigationPermissions);

  app.use((req, res, next) => {
    const session = req.session as typeof req.session & { formFeedback?: unknown };
    res.locals.formFeedback = session.formFeedback ?? null;
    delete session.formFeedback;
    res.locals.user = req.session.user ?? null;
    res.locals.demoAccounts = BootstrapSecurityService.getDemoAccounts();
    res.locals.supportMode = Boolean(req.session.support?.targetCompanyId);
    res.locals.supportCompanyName = res.locals.supportCompanyName ?? null;
    res.locals.isProduction = isProduction;
    res.locals.formatQuantity = formatQuantity;
    res.locals.formatQuantityInput = formatQuantityInput;
    res.locals.formatProductQuantity = formatProductQuantity;
    res.locals.formatProductUnit = formatProductUnit;
    next();
  });

  app.use(routes);
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
};
