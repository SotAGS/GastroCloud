import { PurchaseStatus } from '../../enums/purchase-status.enum';
import { BasePurchaseState } from './base-purchase.state';

export class PendingPurchaseState extends BasePurchaseState {
  readonly status = PurchaseStatus.PENDIENTE;

  receive(isComplete: boolean): PurchaseStatus {
    return isComplete ? PurchaseStatus.COMPLETA : PurchaseStatus.PARCIALMENTE_COMPLETA;
  }

  cancel(): PurchaseStatus {
    return PurchaseStatus.CANCELADA;
  }
}
