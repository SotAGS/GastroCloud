import { NextFunction, Request, Response } from 'express';
import { BusinessIntelligenceService } from '../services/business-intelligence.service';
import { HttpError } from '../utils/http-error.util';
import { SaleService } from '../services/sale.service';
import { Product } from '../models';
import { randomUUID } from 'crypto';
import { env } from '../config/env.config';

export class AIController {
  private readonly saleService = new SaleService();

  private wantsJson(req: Request): boolean {
    return req.accepts('json') === 'json';
  }

  async renderChat(req: Request, res: Response): Promise<void> {
    res.render('ai/chat', {
      user: req.session.user,
      question: '',
      answer: null,
      error: null,
      aiConfigured: Boolean(env.ai.openAiApiKey),
      pendingSale: this.publicPendingSale(req.session.aiPendingSale),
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
          aiConfigured: Boolean(env.ai.openAiApiKey),
          pendingSale: this.publicPendingSale(req.session.aiPendingSale),
        });
        return;
      }

      const actor = req.session.user!;
      req.session.aiPendingSale = undefined;
      if (this.isSaleCreationRequest(question)) {
        if (!actor.permissions.includes('ventas:create')) {
          const answer = 'Tu rol no tiene permiso para registrar ventas. Puedes consultar productos y stock desde aquí, o pedir al administrador que habilite el permiso de ventas.';
          if (this.wantsJson(req)) { res.json({ question, answer }); return; }
          res.render('ai/chat', { user: actor, question, answer, error: null, aiConfigured: Boolean(env.ai.openAiApiKey), pendingSale: null });
          return;
        }
        const saleResponse = await this.prepareSale(req, question);
        if (this.wantsJson(req)) { res.json({ question, ...saleResponse }); return; }
        res.render('ai/chat', { user: actor, question, answer: saleResponse.answer, error: null, aiConfigured: Boolean(env.ai.openAiApiKey), pendingSale: this.publicPendingSale(req.session.aiPendingSale) });
        return;
      }
      const answer = await BusinessIntelligenceService.ask(actor, question, req.body.history);
      if (this.wantsJson(req)) {
        res.json({ question, answer });
        return;
      }
      res.render('ai/chat', {
        user: req.session.user,
        question,
        answer,
        error: null,
        aiConfigured: Boolean(env.ai.openAiApiKey),
        pendingSale: this.publicPendingSale(req.session.aiPendingSale),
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
          aiConfigured: Boolean(env.ai.openAiApiKey),
          pendingSale: this.publicPendingSale(req.session.aiPendingSale),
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

  private isSaleCreationRequest(question: string): boolean {
    const normalized = question.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    return /\b(venta|ventas)\b/.test(normalized) && /\b(hacer|crear|generar|registrar|realizar|cargar|armar)\b/.test(normalized);
  }

  private async prepareSale(req: Request, question: string): Promise<{ answer: string; pendingSale?: object }> {
    const actor = req.session.user!;
    const products = await this.saleService.listAvailableProducts(actor);
    const normalized = question.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const compactQuestion = normalized.replace(/[^a-z0-9]/g, '');
    const compactProduct = (name: string): string => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/\b(kg|kilo|kilos|g|gramo|gramos|l|litro|litros|ml|mililitro|mililitros|unidad|unidades|unid)\b/g, '')
      .replace(/[0-9.,]/g, '').replace(/[^a-z]/g, '');
    const ranked = products.map((product) => {
      const compactName = compactProduct(product.name);
      const fullName = product.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const mentioned = compactName.length >= 3 && compactQuestion.includes(compactName);
      return { product, compactName, fullName, mentioned, exact: compactQuestion.includes(fullName) };
    }).filter((item) => item.mentioned).sort((a, b) => Number(b.exact) - Number(a.exact) || b.compactName.length - a.compactName.length);
    const candidates = ranked.filter((item) => !ranked[0] || item.exact === ranked[0].exact && item.compactName === ranked[0].compactName);
    if (candidates.length !== 1) {
      const names = candidates.length ? candidates.slice(0, 6).map((item) => item.product.name).join(', ') : products.slice(0, 8).map((product) => product.name).join(', ');
      return { answer: candidates.length
        ? 'Encontré más de un producto parecido. Decime cuál querés vender: ' + names + '.'
        : 'Puedo preparar una venta para confirmar, pero no pude identificar un producto disponible en la frase. Escribí el nombre tal como figura en Ventas. Productos disponibles: ' + (names || 'no hay productos disponibles con stock suficiente en este momento.') };
    }
    const quantityMatch = normalized.match(/\b(?:con|por|de)\s*(\d+(?:[.,]\d+)?)/)
      || normalized.match(/\b(\d+(?:[.,]\d+)?)\s*(?:x|unidades?|uds?)?\b/);
    const quantity = quantityMatch ? Number(quantityMatch[1].replace(',', '.')) : 0;
    if (!Number.isFinite(quantity) || quantity <= 0) {
      return { answer: 'Identifiqué ' + candidates[0].product.name + '. ¿Qué cantidad querés vender? Incluí el número, por ejemplo: “1 unidad de ' + candidates[0].product.name + '”.' };
    }
    const product = candidates[0].product as Product;
    const unitPrice = Number(product.salePrice ?? 0);
    const pendingSale = {
      id: randomUUID(), companyId: actor.companyId!, userId: actor.id, localId: actor.localId!,
      productId: product.id, productName: product.name, unit: product.unit,
      quantity, unitPrice, estimatedTotal: Number((quantity * unitPrice).toFixed(2)), createdAt: Date.now(),
    };
    req.session.aiPendingSale = pendingSale;
    return {
      answer: 'Preparé esta venta, pero todavía no está registrada. Revisá el producto, la cantidad y el total estimado; solo se descontará stock si la confirmás.',
      pendingSale: {
        id: pendingSale.id, productName: pendingSale.productName, unit: pendingSale.unit,
        quantity: pendingSale.quantity, unitPrice: pendingSale.unitPrice, estimatedTotal: pendingSale.estimatedTotal,
      },
    };
  }

  private publicPendingSale(pending: Request['session']['aiPendingSale']) {
    if (!pending) return null;
    return { id: pending.id, productName: pending.productName, unit: pending.unit, quantity: pending.quantity, unitPrice: pending.unitPrice, estimatedTotal: pending.estimatedTotal };
  }

  async confirmSale(req: Request, res: Response, next: NextFunction): Promise<void> {
    const pending = req.session.aiPendingSale;
    const actor = req.session.user;
    if (!pending || !actor || pending.id !== String(req.body.confirmationId ?? '') || pending.createdAt < Date.now() - 10 * 60 * 1000 || pending.companyId !== actor.companyId || pending.userId !== actor.id || pending.localId !== actor.localId) {
      res.status(409).json({ error: 'La propuesta de venta venció o ya fue confirmada. Volvé a generarla desde el chat.' });
      return;
    }
    try {
      // Consumir la confirmación antes de crear la venta: si la respuesta de red se pierde,
      // el mismo botón/token no puede registrar una segunda venta.
      req.session.aiPendingSale = undefined;
      await new Promise<void>((resolve, reject) => req.session.save((error) => error ? reject(error) : resolve()));
      const sale = await this.saleService.createSale({ details: [{ productId: pending.productId, quantity: pending.quantity }] }, actor);
      res.status(201).json({
        saleNumber: sale.saleNumber,
        total: Number(sale.total),
        ticketUrl: actor.permissions.includes('ventas:view') ? '/ventas/' + sale.id : null,
      });
    } catch (error) {
      if (error instanceof HttpError) { res.status(error.statusCode).json({ error: error.message }); return; }
      console.error('No se pudo confirmar la venta propuesta por el asistente.', error);
      res.status(500).json({ error: 'No se pudo registrar la venta. No vuelvas a confirmarla sin revisar la lista de ventas.' });
      return;
    }
  }

  cancelSale(req: Request, res: Response): void {
    if (req.session.aiPendingSale?.id === String(req.body.confirmationId ?? '')) req.session.aiPendingSale = undefined;
    res.status(204).end();
  }

}
