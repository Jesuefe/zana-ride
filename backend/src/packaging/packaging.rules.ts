import { BadRequestException } from '@nestjs/common';

export const MAX_PRICE = 1_000_000;
export const MAX_RULE_QUANTITY = 100;
export const MAX_RULES_PER_SCOPE = 20;

export type BusinessTypeName = 'RESTAURANT' | 'RETAIL';

export function suggestedBusinessType(category: string): BusinessTypeName {
  return category === 'FOOD' ? 'RESTAURANT' : 'RETAIL';
}

// A rule only counts if the item can actually be charged, and belongs to
// whoever supplies this kind of merchant.
export function isUsableItem(
  item: { active: boolean; price: number | null; ownerKey: string },
  merchant: { id: string; businessType: BusinessTypeName | null },
): boolean {
  if (!merchant.businessType) return false;
  const owner = merchant.businessType === 'RESTAURANT' ? 'ZANA' : merchant.id;
  return item.active && item.price !== null && item.ownerKey === owner;
}

// Set up = a default order package, or packaging on every listed product.
export function setupStatus(
  merchant: { id: string; businessType: BusinessTypeName | null },
  listedProducts: { id: string; name: string }[],
  rules: { productId: string | null; packaging: { active: boolean; price: number | null; ownerKey: string } }[],
) {
  const usable = rules.filter((rule) => isUsableItem(rule.packaging, merchant));
  const hasDefault = usable.some((rule) => rule.productId === null);
  const covered = new Set(usable.map((rule) => rule.productId));
  const uncovered = listedProducts.filter((product) => !covered.has(product.id));
  const configured =
    merchant.businessType !== null && (hasDefault || (listedProducts.length > 0 && uncovered.length === 0));
  return { configured, hasDefault, uncoveredProducts: uncovered };
}

export function asObject(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('INVALID_BODY');
  return body as Record<string, unknown>;
}

export function text(value: unknown, code: string, max = 120): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw new BadRequestException(code);
  return value.trim();
}

export function optionalText(value: unknown, code: string, max = 500): string | null {
  if (value === null || value === '') return null;
  return text(value, code, max);
}

export function wholeNumber(value: unknown, code: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new BadRequestException(code);
  }
  return value;
}

export function flag(value: unknown, code: string): boolean {
  if (typeof value !== 'boolean') throw new BadRequestException(code);
  return value;
}

export function ruleItems(body: unknown) {
  const items = asObject(body).items;
  if (!Array.isArray(items) || items.length > MAX_RULES_PER_SCOPE) throw new BadRequestException('INVALID_ITEMS');
  const parsed = items.map((entry) => {
    const item = asObject(entry);
    return {
      packagingId: text(item.packagingId, 'INVALID_PACKAGING_ID', 64),
      quantity: item.quantity === undefined ? 1 : wholeNumber(item.quantity, 'INVALID_QUANTITY', 1, MAX_RULE_QUANTITY),
      mandatory: item.mandatory === undefined ? true : flag(item.mandatory, 'INVALID_MANDATORY'),
    };
  });
  if (new Set(parsed.map((item) => item.packagingId)).size !== parsed.length) {
    throw new BadRequestException('DUPLICATE_PACKAGING');
  }
  return parsed;
}

// Descriptive fields only. Prices are set separately (Finance for Zana items).
export function itemDetails(body: unknown) {
  const input = asObject(body);
  if (input.price !== undefined || input.costPrice !== undefined) {
    throw new BadRequestException('PRICE_NOT_ALLOWED_HERE');
  }
  const data: Record<string, unknown> = {};
  if (input.name !== undefined) data.name = text(input.name, 'INVALID_NAME');
  if (input.sku !== undefined) data.sku = optionalText(input.sku, 'INVALID_SKU', 40);
  if (input.category !== undefined) data.category = optionalText(input.category, 'INVALID_CATEGORY', 60);
  if (input.description !== undefined) data.description = optionalText(input.description, 'INVALID_DESCRIPTION');
  if (input.size !== undefined) data.size = optionalText(input.size, 'INVALID_SIZE', 60);
  if (input.unit !== undefined) data.unit = text(input.unit, 'INVALID_UNIT', 20);
  if (input.active !== undefined) data.active = flag(input.active, 'INVALID_ACTIVE');
  if (input.imageUrl !== undefined) {
    const url = optionalText(input.imageUrl, 'INVALID_IMAGE_URL');
    if (url && !url.startsWith('https://')) throw new BadRequestException('INVALID_IMAGE_URL');
    data.imageUrl = url;
  }
  return data;
}
