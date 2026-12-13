import { itemDetails, ruleItems, setupStatus, suggestedBusinessType } from './packaging.rules';

const zana = { active: true, price: 200, ownerKey: 'ZANA' };
const restaurant = { id: 'm1', businessType: 'RESTAURANT' as const };
const retail = { id: 'm2', businessType: 'RETAIL' as const };
const products = [{ id: 'p1', name: 'Rice' }, { id: 'p2', name: 'Juice' }];

describe('packaging setup rules', () => {
  it('suggests restaurant for food and retail for everything else', () => {
    expect(suggestedBusinessType('FOOD')).toBe('RESTAURANT');
    expect(suggestedBusinessType('GOODS')).toBe('RETAIL');
    expect(suggestedBusinessType('GIFTS')).toBe('RETAIL');
  });

  it('is complete with a default package', () => {
    expect(setupStatus(restaurant, products, [{ productId: null, packaging: zana }]).configured).toBe(true);
  });

  it('is complete only when every listed product is covered, without a default', () => {
    const one = setupStatus(restaurant, products, [{ productId: 'p1', packaging: zana }]);
    expect(one.configured).toBe(false);
    expect(one.uncoveredProducts).toEqual([products[1]]);
    const both = setupStatus(restaurant, products, products.map((p) => ({ productId: p.id, packaging: zana })));
    expect(both.configured).toBe(true);
  });

  it('ignores items that are inactive, unpriced or from the wrong supplier', () => {
    for (const packaging of [{ ...zana, active: false }, { ...zana, price: null }, { ...zana, ownerKey: 'm9' }]) {
      expect(setupStatus(restaurant, products, [{ productId: null, packaging }]).configured).toBe(false);
    }
    expect(setupStatus(retail, products, [{ productId: null, packaging: zana }]).configured).toBe(false);
  });

  it('is never complete before the type is confirmed, or with nothing set', () => {
    const unconfirmed = { id: 'm1', businessType: null };
    expect(setupStatus(unconfirmed, products, [{ productId: null, packaging: zana }]).configured).toBe(false);
    expect(setupStatus(restaurant, [], []).configured).toBe(false);
  });

  it('validates rule input', () => {
    expect(ruleItems({ items: [{ packagingId: 'a' }] })).toEqual([{ packagingId: 'a', quantity: 1, mandatory: true }]);
    for (const bad of [
      null,
      {},
      { items: 'a' },
      { items: [{ packagingId: 'a', quantity: 0 }] },
      { items: [{ packagingId: 'a', quantity: 1.5 }] },
      { items: [{ packagingId: 'a', quantity: '2' }] },
      { items: [{ packagingId: 'a' }, { packagingId: 'a' }] },
    ]) {
      expect(() => ruleItems(bad)).toThrow();
    }
  });

  it('refuses prices in the descriptive fields and non-https images', () => {
    expect(() => itemDetails({ price: 5 })).toThrow('PRICE_NOT_ALLOWED_HERE');
    expect(() => itemDetails({ costPrice: 5 })).toThrow('PRICE_NOT_ALLOWED_HERE');
    expect(() => itemDetails({ imageUrl: 'javascript:alert(1)' })).toThrow('INVALID_IMAGE_URL');
    expect(itemDetails({ name: ' Box ', ownerKey: 'x', merchantId: 'y' })).toEqual({ name: 'Box' });
  });
});
