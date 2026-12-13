// Pure packaging maths. Prices always come from the database rows passed in
// (Zana's catalog or the retail merchant's own rules) - nothing is hardcoded here.

export type MerchantTypeName = 'RESTAURANT' | 'RETAIL_STORE';

export type RuleInput = {
  id: string;
  scope: 'ITEM' | 'ORDER';
  productId?: string | null;
  quantityPer: number;
  enabled: boolean;
  packagingProduct?: { id: string; name: string; category: string; unitPrice: number; unitCost: number; active: boolean; restaurantEligible: boolean } | null;
  customName?: string | null;
  customUnitPrice?: number | null;
};

export type OrderItemInput = { productId: string; quantity: number; productName?: string };

export type PackagingLine = {
  sourceKey: string;
  scope: 'ITEM' | 'ORDER';
  menuProductId: string | null;
  menuProductName: string | null;
  packagingProductId: string | null;
  name: string;
  category: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  unitCost: number;
  revenueOwner: 'ZANA' | 'MERCHANT';
};

export function computePackaging(merchantType: MerchantTypeName, rules: RuleInput[], items: OrderItemInput[]): { lines: PackagingLine[]; total: number } {
  const qtyByProduct = new Map<string, { qty: number; name?: string }>();
  for (const it of items) {
    if (!Number.isInteger(it.quantity) || it.quantity < 1) continue;
    const cur = qtyByProduct.get(it.productId);
    qtyByProduct.set(it.productId, { qty: (cur?.qty ?? 0) + it.quantity, name: it.productName ?? cur?.name });
  }

  const lines: PackagingLine[] = [];
  for (const r of rules) {
    if (!r.enabled || !Number.isInteger(r.quantityPer) || r.quantityPer < 1) continue;

    let units = 0;
    let menuProductId: string | null = null;
    let menuProductName: string | null = null;
    if (r.scope === 'ORDER') {
      units = r.quantityPer;
    } else {
      const hit = r.productId ? qtyByProduct.get(r.productId) : undefined;
      if (!hit) continue;
      units = hit.qty * r.quantityPer;
      menuProductId = r.productId ?? null;
      menuProductName = hit.name ?? null;
    }
    if (units < 1) continue;

    let name: string, unitPrice: number, unitCost = 0, category: string | null = null, packagingProductId: string | null = null;
    let owner: 'ZANA' | 'MERCHANT';
    if (merchantType === 'RESTAURANT') {
      const p = r.packagingProduct;
      // A restaurant can only charge Zana catalog items that are still active and eligible.
      if (!p || !p.active || !p.restaurantEligible) continue;
      name = p.name; unitPrice = p.unitPrice; unitCost = p.unitCost; category = p.category; packagingProductId = p.id; owner = 'ZANA';
    } else {
      if (!r.customName || r.customUnitPrice == null || r.customUnitPrice < 0) continue;
      name = r.customName; unitPrice = r.customUnitPrice; owner = 'MERCHANT';
    }
    if (!Number.isInteger(unitPrice) || unitPrice < 0) continue;

    lines.push({
      sourceKey: r.id, scope: r.scope, menuProductId, menuProductName, packagingProductId, name, category,
      quantity: units, unitPrice, lineTotal: units * unitPrice, unitCost, revenueOwner: owner,
    });
  }
  return { lines, total: lines.reduce((s, l) => s + l.lineTotal, 0) };
}

// Split an order's total into its accounting components.
export function splitOrderTotal(o: { total: number; deliveryFee: number; packagingFee: number; promoDiscount?: number }) {
  const promo = o.promoDiscount ?? 0;
  const food = o.total - o.deliveryFee - o.packagingFee + promo;
  return { food, packaging: o.packagingFee, delivery: o.deliveryFee, promo };
}
