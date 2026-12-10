import { PurchaseStatus } from '../../enums/purchase-status.enum';
import { HttpError } from '../../utils/http-error.util';
import { PurchaseState } from './purchase-state.interface';

export abstract class BasePurchaseState implements PurchaseState {
  abstract readonly status: PurchaseStatus;

  receive(_isComplete: boolean): PurchaseStatus {
    throw new HttpError(409, 'No se pueden registrar recepciones en el estado actual de la compra.');
  }

  cancel(): PurchaseStatus {
    throw new HttpError(409, 'No se puede cancelar la compra en su estado actual.');
  }

  closeWithShortage(): PurchaseStatus {
    throw new HttpError(409, 'La compra no puede cerrarse con faltantes en su estado actual.');
  }

  close(): PurchaseStatus {
    throw new HttpError(409, 'La compra no puede cerrarse en su estado actual.');
  }
}
