import { NextFunction, Request, Response } from 'express';
import { validationResult } from 'express-validator';

export const handleValidation = (req: Request, res: Response, next: NextFunction): void => {
  const errors = validationResult(req);
  if (errors.isEmpty()) {
    next();
    return;
  }

  const formErrors = errors.array({ onlyFirstError: true }).map((error) => ({
    field: 'path' in error ? error.path : '',
    message: String(error.msg),
  }));
  if (req.accepts('json') === 'json') {
    res.status(400).json({ error: formErrors[0]?.message ?? 'Revisa los datos ingresados.', errors: formErrors });
    return;
  }

  const inputValues = { ...req.body } as Record<string, unknown>;
  for (const key of Object.keys(inputValues)) {
    if (/password|token|secret/i.test(key)) delete inputValues[key];
  }
  const session = req.session as typeof req.session & {
    formFeedback?: { action: string; values: Record<string, unknown>; errors: typeof formErrors };
  };
  session.formFeedback = {
    action: req.path,
    values: inputValues,
    errors: formErrors,
  };

  const referer = req.get('referer');
  let target = req.path;
  if (referer) {
    try {
      const url = new URL(referer);
      if (url.host === req.get('host')) target = `${url.pathname}${url.search}`;
    } catch { /* Use the current route as a safe fallback. */ }
  }
  req.session.save((saveError) => {
    if (saveError) { next(saveError); return; }
    res.redirect(303, target);
  });
};
