import { PurchaseStatus } from '../../enums/purchase-status.enum';

export interface PurchaseState {
  readonly status: PurchaseStatus;
  receive(isComplete: boolean): PurchaseStatus;
  cancel(): PurchaseStatus;
  closeWithShortage(): PurchaseStatus;
  close(): PurchaseStatus;
}
