'use client';
import { useCallback, useEffect, useState } from 'react';
import Topbar from '../../components/Topbar';
import { api } from '../../lib/api/client';
import { fetchMyProducts, type Product } from '../../lib/api/merchant';
import Stock from './Stock';
import { OwnItems, Overview, RuleEditor } from './Setup';
import { Problem, card, explain, input } from './form';

export default function PackagingPage() {
  const [data, setData] = useState<{ overview: Overview; products: Product[] } | null>(null);
  const [tab, setTab] = useState<'setup' | 'stock'>('setup');
  const [productId, setProductId] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const [overview, products] = await Promise.all([api.get<Overview>('/merchant/packaging'), fetchMyProducts()]);
      setData({ overview, products });
    } catch (e) {
      setError(explain(e));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!data) {
    return (
      <div className="space-y-4 p-4">
        <Topbar title="Packaging" />
        {error ? <Problem text={error} /> : <p className="text-sm text-gray-400">Loading…</p>}
      </div>
    );
  }

  const { overview, products } = data;
  const restaurant = overview.businessType === 'RESTAURANT';
  const rulesFor = (scope: string) => overview.rules.filter((rule) => rule.scopeKey === scope);

  return (
    <div className="space-y-4 p-4 pb-28">
      <Topbar title="Packaging" subtitle={restaurant ? 'Supplied to you by Zana' : 'Your own packaging'} />
      <Problem text={error} />
      {overview.businessType === null ? (
        <p className={`${card} text-sm text-gray-600`}>
          Zana has not yet confirmed whether you are a restaurant or a retail store. Packaging opens once that is done.
        </p>
      ) : (
        <>
          <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">
            {overview.charging ? 'Customers are charged for this packaging on new orders.' : 'Customers are not charged for packaging yet. Set it up now so it is ready.'}
          </p>
          {restaurant && (
            <div className="flex gap-2">
              {(['setup', 'stock'] as const).map((name) => (
                <button key={name} onClick={() => { setTab(name); if (name === 'setup') load(); }}
                  className={`flex-1 rounded-xl py-2 text-sm font-bold ${tab === name ? 'bg-zana-primary text-white' : 'bg-white text-gray-600'}`}>
                  {name === 'setup' ? 'Setup' : 'Stock and requests'}
                </button>
              ))}
            </div>
          )}
          {restaurant && tab === 'stock' ? <Stock /> : (
            <>
              <p className={`rounded-xl p-3 text-sm font-bold ${overview.setup.configured ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>
                {overview.setup.configured
                  ? 'Your packaging is set up.'
                  : 'Not set up yet: choose a standard package, or packaging for every product.'}
              </p>
              {!restaurant && <OwnItems items={overview.items} onSaved={load} />}
              <section className={card}>
                <h2 className="text-sm font-bold text-gray-900">Standard package for every order</h2>
                <RuleEditor key={`order:${overview.items.length}`} items={overview.items} rules={rulesFor('ORDER')} path="/merchant/packaging/default" onSaved={load} />
              </section>
              <section className={card}>
                <h2 className="text-sm font-bold text-gray-900">Packaging for one product</h2>
                <select className={`${input} mt-2`} value={productId} onChange={(e) => setProductId(e.target.value)}>
                  <option value="">Choose a product</option>
                  {products.map((product) => (
                    <option key={product.id} value={product.id}>
                      {product.name}{rulesFor(product.id).length ? ' ✓' : ''}
                    </option>
                  ))}
                </select>
                {productId && (
                  <RuleEditor key={`${productId}:${overview.items.length}`} items={overview.items} rules={rulesFor(productId)}
                    path={`/merchant/products/${productId}/packaging`} onSaved={load} />
                )}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
