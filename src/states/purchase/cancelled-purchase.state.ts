import { PurchaseStatus } from '../../enums/purchase-status.enum';
import { BasePurchaseState } from './base-purchase.state';

export class CancelledPurchaseState extends BasePurchaseState {
  readonly status = PurchaseStatus.CANCELADA;
}
