import { PurchaseStatus } from '../../enums/purchase-status.enum';
import { BasePurchaseState } from './base-purchase.state';

export class ClosedPurchaseState extends BasePurchaseState {
  readonly status = PurchaseStatus.CERRADA;
}
