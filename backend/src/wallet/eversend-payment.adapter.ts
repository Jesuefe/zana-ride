import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { EversendService } from './eversend.service';

/** Adapter used by ride/delivery/order flows. All provider traffic goes to Eversend. */
@Injectable()
export class EversendPaymentAdapter {
  constructor(private readonly eversend: EversendService) {}

  async getMinimumWithdrawal() { return 1; }
  async getPublicSettings() { return this.eversend.getPublicSettings(); }
  async testConnection() { return this.eversend.testConnection(); }

  async collectMobileMoney(phone: string, amountRwf: number, transactionRef: string, otp?: { pinId: string; pin: string }) {
    return this.eversend.cashin(phone, amountRwf, transactionRef, otp);
  }
  isOtpRequired(err: any) { return this.eversend.isOtpRequired(err); }
  requestCollectionOtp(phone: string) { return this.eversend.requestCollectionOtp(phone); }
  async getCollectionStatus(ref: string) {
    const txn = await this.eversend.getTransaction(ref);
    return { ref: txn.ref, status: txn.status, raw: txn.raw };
  }
  async payout(phone: string, amountRwf: number, reference: string) {
    return this.eversend.cashout(phone, amountRwf, reference);
  }
  async getPayoutStatus(ref: string) {
    const txn = await this.eversend.getTransaction(ref);
    return { ref: txn.ref, status: txn.status, raw: txn.raw };
  }
  async refundCollection(_ref: string, _amountRwf?: number) {
    throw new ServiceUnavailableException('REFUNDS_NOT_SUPPORTED');
  }
}
