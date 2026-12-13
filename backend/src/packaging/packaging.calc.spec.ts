import { computePackaging, splitOrderTotal, RuleInput } from './packaging.calc';

const bowl = { id: 'pp1', name: 'Takeaway bowl', category: 'TAKEAWAY_BOWL', unitPrice: 200, unitCost: 120, active: true, restaurantEligible: true };
const bag = { id: 'pp2', name: 'Paper bag', category: 'PAPER_BAG', unitPrice: 100, unitCost: 60, active: true, restaurantEligible: true };

const rules: RuleInput[] = [
  { id: 'r1', scope: 'ITEM', productId: 'burger', quantityPer: 1, enabled: true, packagingProduct: bowl },
  { id: 'r2', scope: 'ORDER', quantityPer: 1, enabled: true, packagingProduct: bag },
];

describe('computePackaging (restaurant)', () => {
  it('charges per item unit plus once per order, from catalog prices', () => {
    const r = computePackaging('RESTAURANT', rules, [{ productId: 'burger', quantity: 3, productName: 'Burger' }, { productId: 'soda', quantity: 1 }]);
    expect(r.lines.map(l => [l.name, l.quantity, l.lineTotal])).toEqual([['Takeaway bowl', 3, 600], ['Paper bag', 1, 100]]);
    expect(r.total).toBe(700);
    expect(r.lines.every(l => l.revenueOwner === 'ZANA')).toBe(true);
    expect(r.lines[0].unitCost).toBe(120);
  });
  it('skips item rules when the item is not in the order', () => {
    const r = computePackaging('RESTAURANT', rules, [{ productId: 'soda', quantity: 2 }]);
    expect(r.lines.map(l => l.name)).toEqual(['Paper bag']);
  });
  it('ignores disabled rules and inactive or ineligible catalog items', () => {
    const r = computePackaging('RESTAURANT', [
      { ...rules[0], enabled: false },
      { ...rules[1], packagingProduct: { ...bag, active: false } },
    ], [{ productId: 'burger', quantity: 1 }]);
    expect(r.total).toBe(0);
  });
  it('picks up a changed catalog price (never hardcoded)', () => {
    const r = computePackaging('RESTAURANT', [{ ...rules[1], packagingProduct: { ...bag, unitPrice: 150 } }], [{ productId: 'x', quantity: 1 }]);
    expect(r.total).toBe(150);
  });
  it('cannot be charged twice: one line per rule', () => {
    const r = computePackaging('RESTAURANT', rules, [{ productId: 'burger', quantity: 1 }, { productId: 'burger', quantity: 1 }]);
    expect(r.lines.filter(l => l.sourceKey === 'r1')).toHaveLength(1);
    expect(r.lines.find(l => l.sourceKey === 'r1')!.quantity).toBe(2);
  });
});

describe('computePackaging (retail)', () => {
  const retail: RuleInput[] = [{ id: 'c1', scope: 'ORDER', quantityPer: 1, enabled: true, customName: 'Gift wrap', customUnitPrice: 500 }];
  it('uses the merchant own price and belongs to the merchant', () => {
    const r = computePackaging('RETAIL_STORE', retail, [{ productId: 'a', quantity: 1 }]);
    expect(r.total).toBe(500);
    expect(r.lines[0].revenueOwner).toBe('MERCHANT');
    expect(r.lines[0].packagingProductId).toBeNull();
  });
  it('ignores catalog rules for retail stores', () => {
    expect(computePackaging('RETAIL_STORE', rules, [{ productId: 'burger', quantity: 1 }]).total).toBe(0);
  });
});

describe('splitOrderTotal', () => {
  it('keeps food, packaging and delivery separate', () => {
    expect(splitOrderTotal({ total: 9500, deliveryFee: 1000, packagingFee: 500 })).toEqual({ food: 8000, packaging: 500, delivery: 1000, promo: 0 });
  });
});
