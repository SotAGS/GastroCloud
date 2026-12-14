import { NextFunction, Request, Response } from 'express';
import { BusinessIntelligenceService } from '../services/business-intelligence.service';
import { HttpError } from '../utils/http-error.util';

export class AIController {
  private wantsJson(req: Request): boolean {
    return req.accepts('json') === 'json';
  }

  async renderChat(req: Request, res: Response): Promise<void> {
    res.render('ai/chat', {
      user: req.session.user,
      question: '',
      answer: null,
      error: null,
    });
  }

  async ask(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const question = String(req.body.question ?? '').trim();
      if (!question) {
        if (this.wantsJson(req)) {
          res.status(400).json({ error: 'Escribe una pregunta para el asistente.' });
          return;
        }
        res.status(400).render('ai/chat', {
          user: req.session.user,
          question: '',
          answer: null,
          error: 'Debes escribir una pregunta para el asistente.',
        });
        return;
      }

      const answer = await BusinessIntelligenceService.ask(req.session.user, question);
      if (this.wantsJson(req)) {
        res.json({ question, answer });
        return;
      }
      res.render('ai/chat', {
        user: req.session.user,
        question,
        answer,
        error: null,
      });
    } catch (error) {
      if (error instanceof HttpError) {
        if (this.wantsJson(req)) {
          res.status(error.statusCode).json({ error: error.message });
          return;
        }
        res.status(error.statusCode).render('ai/chat', {
          user: req.session.user,
          question: String(req.body.question ?? ''),
          answer: null,
          error: error.message,
        });
        return;
      }
      if (this.wantsJson(req)) {
        console.error('El asistente no pudo procesar la consulta.', error);
        res.status(500).json({ error: 'El asistente no pudo responder ahora. Intenta nuevamente en unos segundos.' });
        return;
      }
      next(error);
    }
  }
}
