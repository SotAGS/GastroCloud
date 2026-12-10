import { PurchaseStatus } from '../../enums/purchase-status.enum';
import { BasePurchaseState } from './base-purchase.state';

export class CompletePurchaseState extends BasePurchaseState {
  readonly status = PurchaseStatus.COMPLETA;

  close(): PurchaseStatus {
    return PurchaseStatus.CERRADA;
  }
}
