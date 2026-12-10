import { PurchaseStatus } from '../../enums/purchase-status.enum';
import { BasePurchaseState } from './base-purchase.state';

export class PartiallyCompletePurchaseState extends BasePurchaseState {
  readonly status = PurchaseStatus.PARCIALMENTE_COMPLETA;

  receive(isComplete: boolean): PurchaseStatus {
    return isComplete ? PurchaseStatus.COMPLETA : PurchaseStatus.PARCIALMENTE_COMPLETA;
  }

  closeWithShortage(): PurchaseStatus {
    return PurchaseStatus.CERRADA_CON_FALTANTE;
  }
}
