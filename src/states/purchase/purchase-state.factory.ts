import { PurchaseStatus } from '../../enums/purchase-status.enum';
import { HttpError } from '../../utils/http-error.util';
import { CancelledPurchaseState } from './cancelled-purchase.state';
import { ClosedPurchaseState } from './closed-purchase.state';
import { ClosedWithShortagePurchaseState } from './closed-with-shortage-purchase.state';
import { CompletePurchaseState } from './complete-purchase.state';
import { PartiallyCompletePurchaseState } from './partially-complete-purchase.state';
import { PendingPurchaseState } from './pending-purchase.state';
import { PurchaseState } from './purchase-state.interface';

export function getPurchaseState(status: PurchaseStatus): PurchaseState {
  switch (status) {
    case PurchaseStatus.PENDIENTE:
      return new PendingPurchaseState();
    case PurchaseStatus.PARCIALMENTE_COMPLETA:
      return new PartiallyCompletePurchaseState();
    case PurchaseStatus.COMPLETA:
    case PurchaseStatus.RECIBIDA:
      return new CompletePurchaseState();
    case PurchaseStatus.CERRADA_CON_FALTANTE:
      return new ClosedWithShortagePurchaseState();
    case PurchaseStatus.CERRADA:
      return new ClosedPurchaseState();
    case PurchaseStatus.CANCELADA:
      return new CancelledPurchaseState();
    default:
      throw new HttpError(409, 'La compra tiene un estado desconocido.');
  }
}
