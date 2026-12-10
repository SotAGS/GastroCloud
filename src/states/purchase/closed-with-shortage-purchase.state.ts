import { PurchaseStatus } from '../../enums/purchase-status.enum';
import { BasePurchaseState } from './base-purchase.state';

export class ClosedWithShortagePurchaseState extends BasePurchaseState {
  readonly status = PurchaseStatus.CERRADA_CON_FALTANTE;
}
