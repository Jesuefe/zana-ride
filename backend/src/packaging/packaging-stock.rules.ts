import { BadRequestException } from '@nestjs/common';
import { asObject, text, wholeNumber } from './packaging.rules';

export const MAX_STOCK_QUANTITY = 1_000_000;

// Requests in these states still count as stock on the way.
export const OPEN_REQUESTS = ['SUBMITTED', 'APPROVED', 'PREPARING', 'DISPATCHED', 'PARTIALLY_DELIVERED'] as const;

export function inboundQuantity(item: { requested: number; approved: number | null; received: number }): number {
  return Math.max(0, (item.approved ?? item.requested) - item.received);
}

// What may still be ordered without a second look. No target set means nothing
// may, so a first order always carries a reason.
export function requestCap(targetLevel: number, onHand: number, inbound: number): number {
  return Math.max(0, targetLevel - onHand - inbound);
}

export function isLow(onHand: number, minLevel: number): boolean {
  return minLevel > 0 && onHand <= minLevel;
}

export function quantityList(body: unknown, field: string, min: number) {
  const items = asObject(body).items;
  if (!Array.isArray(items) || !items.length || items.length > 50) throw new BadRequestException('INVALID_ITEMS');
  const parsed = items.map((entry) => {
    const item = asObject(entry);
    return {
      packagingId: text(item.packagingId, 'INVALID_PACKAGING_ID', 64),
      quantity: wholeNumber(item[field], 'INVALID_QUANTITY', min, MAX_STOCK_QUANTITY),
    };
  });
  if (new Set(parsed.map((item) => item.packagingId)).size !== parsed.length) {
    throw new BadRequestException('DUPLICATE_PACKAGING');
  }
  return parsed;
}

// The client makes one per action and reuses it when retrying.
export function operationKey(body: unknown): string {
  const key = text(asObject(body).operationKey, 'OPERATION_KEY_REQUIRED', 80);
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(key)) throw new BadRequestException('INVALID_OPERATION_KEY');
  return key;
}
