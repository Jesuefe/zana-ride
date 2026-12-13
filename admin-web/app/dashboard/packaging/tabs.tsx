'use client';
import { useState } from 'react';
import { api } from '../../../lib/api/client';
import { Access, ActionForm, Field, Table, card, money, primary, secondary } from './ui';

type Props = { access: Access; reload: () => void };
type Open = { title: string; note?: string; fields: Field[]; submit: (values: any, key: string) => Promise<unknown> } | null;

function useForm(reload: () => void) {
  const [open, setOpen] = useState<Open>(null);
  const form = open && (
    <ActionForm key={open.title} {...open} onCancel={() => setOpen(null)} onDone={() => { setOpen(null); reload(); }} />
  );
  return { form, setOpen };
}

const badge = (text: string, tone: 'green' | 'amber' | 'red' | 'grey') => {
  const tones = {
    green: 'bg-emerald-50 text-emerald-700', amber: 'bg-amber-50 text-amber-700',
    red: 'bg-rose-50 text-rose-700', grey: 'bg-slate-100 text-slate-500',
  };
  return <span className={`rounded-full px-2 py-1 text-xs font-bold ${tones[tone]}`}>{text}</span>;
};

export function Overview({ data }: { data: any }) {
  const count = (status: string) => data.requests[status] ?? 0;
  const stats: [string, number][] = [
    ['Waiting for approval', count('SUBMITTED')],
    ['Being prepared', count('APPROVED') + count('PREPARING')],
    ['On the way', count('DISPATCHED') + count('PARTIALLY_DELIVERED')],
    ['Low stock alerts', data.lowWarehouse.length + data.lowRestaurants.length],
  ];
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-4">
        {stats.map(([label, value]) => (
          <div key={label} className={`${card} p-4`}>
            <p className="text-xs text-slate-500">{label}</p>
            <p className="mt-2 text-2xl font-bold">{value}</p>
          </div>
        ))}
      </div>
      <h2 className="font-bold text-slate-900">Low in the Zana warehouse</h2>
      <Table head={['Item', 'SKU', 'On hand', 'Minimum']} empty="Nothing is low.">
        {data.lowWarehouse.map((item: any) => (
          <tr key={item.id} className="border-t border-slate-100">
            <td className="px-4 py-3 font-semibold">{item.name}</td><td className="px-4 py-3">{item.sku}</td>
            <td className="px-4 py-3">{item.onHand}</td><td className="px-4 py-3">{item.minStock}</td>
          </tr>
        ))}
      </Table>
      <h2 className="font-bold text-slate-900">Restaurants running low</h2>
      <Table head={['Restaurant', 'Item', 'On hand', 'Minimum', 'Target']} empty="No restaurant is low.">
        {data.lowRestaurants.map((row: any) => (
          <tr key={row.merchantId + row.packagingId} className="border-t border-slate-100">
            <td className="px-4 py-3 font-semibold">{row.businessName}</td><td className="px-4 py-3">{row.name}</td>
            <td className="px-4 py-3">{row.onHand}</td><td className="px-4 py-3">{row.minLevel}</td><td className="px-4 py-3">{row.targetLevel}</td>
          </tr>
        ))}
      </Table>
    </div>
  );
}

export function Catalogue({ items, access, reload }: Props & { items: any[] }) {
  const { form, setOpen } = useForm(reload);
  const details = (item?: any): Field[] => [
    { name: 'name', label: 'Name', value: item?.name },
    { name: 'sku', label: 'SKU', value: item?.sku },
    { name: 'category', label: 'Category', value: item?.category ?? '', optional: true },
    { name: 'size', label: 'Size', value: item?.size ?? '', optional: true },
    { name: 'unit', label: 'Unit', value: item?.unit ?? 'piece' },
    { name: 'minStock', label: 'Warehouse minimum', type: 'number', value: item?.minStock ?? 0 },
    { name: 'supplier', label: 'Supplier', value: item?.supplier ?? '', optional: true },
    { name: 'description', label: 'Description', value: item?.description ?? '', optional: true },
    { name: 'imageUrl', label: 'Image link (https)', value: item?.imageUrl ?? '', optional: true },
    ...(item ? [{ name: 'active', label: 'Active', type: 'checkbox' as const, value: item.active }] : []),
  ];
  return (
    <div className="space-y-4">
      {access.catalogue && (
        <button className={primary} onClick={() => setOpen({ title: 'New catalogue item', fields: details(), submit: (v) => api.post('/admin/packaging/catalogue', v) })}>
          Add item
        </button>
      )}
      {form}
      <Table head={['Item', 'SKU', 'Size', 'Cost', 'Customer price', 'Status', '']} empty="The catalogue is empty.">
        {items.map((item) => (
          <tr key={item.id} className="border-t border-slate-100">
            <td className="px-4 py-3 font-semibold">{item.name}<p className="text-xs font-normal text-slate-400">{item.category}</p></td>
            <td className="px-4 py-3">{item.sku}</td><td className="px-4 py-3">{item.size || '—'}</td>
            <td className="px-4 py-3">{money(item.costPrice)}</td><td className="px-4 py-3">{money(item.price)}</td>
            <td className="px-4 py-3">{!item.active ? badge('Inactive', 'grey') : item.price === null ? badge('Needs a price', 'amber') : badge('Active', 'green')}</td>
            <td className="space-x-2 px-4 py-3 text-right">
              {access.catalogue && <button className={secondary} onClick={() => setOpen({ title: `Edit ${item.name}`, fields: details(item), submit: (v) => api.patch(`/admin/packaging/catalogue/${item.id}`, v) })}>Edit</button>}
              {access.price && <button className={secondary} onClick={() => setOpen({
                title: `Price of ${item.name}`,
                fields: [
                  { name: 'price', label: 'Customer price (RWF)', type: 'number', value: item.price ?? '' },
                  { name: 'costPrice', label: 'Cost to Zana (RWF)', type: 'number', value: item.costPrice ?? '' },
                ],
                submit: (v) => api.patch(`/admin/packaging/catalogue/${item.id}/pricing`, v),
              })}>Price</button>}
            </td>
          </tr>
        ))}
      </Table>
    </div>
  );
}

export function Inventory({ items, access, reload }: Props & { items: any[] }) {
  const { form, setOpen } = useForm(reload);
  const [history, setHistory] = useState<{ name: string; rows: any[] } | null>(null);
  const [error, setError] = useState('');
  const showHistory = async (item: any) => {
    setError('');
    try {
      setHistory({ name: item.name, rows: await api.get<any[]>(`/admin/packaging/inventory/movements?packagingId=${encodeURIComponent(item.id)}`) });
    } catch (e: any) {
      setError(e?.message || 'Could not load the history');
    }
  };
  const restaurants = items.flatMap((item) => item.restaurants.map((row: any) => ({ ...row, item })));
  return (
    <div className="space-y-4">
      {form}
      {error && <p className="text-sm text-rose-700">{error}</p>}
      <h2 className="font-bold text-slate-900">Zana warehouse</h2>
      <Table head={['Item', 'On hand', 'Minimum', '']} empty="Add catalogue items first.">
        {items.map((item) => (
          <tr key={item.id} className="border-t border-slate-100">
            <td className="px-4 py-3 font-semibold">{item.name}<p className="text-xs font-normal text-slate-400">{item.sku}</p></td>
            <td className="px-4 py-3">{item.onHand} {item.low && badge('Low', 'red')}</td>
            <td className="px-4 py-3">{item.minStock}</td>
            <td className="space-x-2 px-4 py-3 text-right">
              {access.stock && <button className={secondary} onClick={() => setOpen({
                title: `Receive ${item.name} into the warehouse`,
                fields: [
                  { name: 'quantity', label: 'Quantity', type: 'number' },
                  { name: 'unitCost', label: 'Unit cost (RWF)', type: 'number', optional: true },
                  { name: 'reason', label: 'Supplier or invoice', optional: true },
                ],
                submit: (v, operationKey) => api.post('/admin/packaging/inventory/receipts', { ...v, packagingId: item.id, operationKey }),
              })}>Receive</button>}
              {access.stock && <button className={secondary} onClick={() => setOpen({
                title: `Correct the stock of ${item.name}`,
                note: 'Use a negative number to remove stock. Damage is always negative.',
                fields: [
                  { name: 'type', label: 'Kind', type: 'select', options: [['DAMAGED', 'Damaged'], ['ADJUSTMENT', 'Correction']] },
                  { name: 'quantity', label: 'Change in quantity', type: 'number' },
                  { name: 'reason', label: 'Reason' },
                ],
                submit: (v, operationKey) => api.post('/admin/packaging/inventory/adjustments', { ...v, packagingId: item.id, operationKey }),
              })}>Correct</button>}
              <button className={secondary} onClick={() => showHistory(item)}>History</button>
            </td>
          </tr>
        ))}
      </Table>
      <h2 className="font-bold text-slate-900">Stock at restaurants</h2>
      <Table head={['Restaurant', 'Item', 'On hand', 'Minimum', 'Target', '']} empty="No restaurant holds stock yet.">
        {restaurants.map((row) => (
          <tr key={row.merchantId + row.item.id} className="border-t border-slate-100">
            <td className="px-4 py-3 font-semibold">{row.businessName}</td><td className="px-4 py-3">{row.item.name}</td>
            <td className="px-4 py-3">{row.onHand} {row.low && badge('Low', 'red')}</td>
            <td className="px-4 py-3">{row.minLevel}</td><td className="px-4 py-3">{row.targetLevel}</td>
            <td className="px-4 py-3 text-right">
              {access.stock && <button className={secondary} onClick={() => setOpen({
                title: `Levels for ${row.item.name} at ${row.businessName}`,
                note: 'Requests above the target need a reason.',
                fields: [
                  { name: 'minLevel', label: 'Minimum', type: 'number', value: row.minLevel },
                  { name: 'targetLevel', label: 'Target', type: 'number', value: row.targetLevel },
                ],
                submit: (v) => api.patch('/admin/packaging/inventory/levels', { ...v, merchantId: row.merchantId, packagingId: row.item.id }),
              })}>Set levels</button>}
            </td>
          </tr>
        ))}
      </Table>
      {history && (
        <>
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-slate-900">History of {history.name}</h2>
            <button className={secondary} onClick={() => setHistory(null)}>Close</button>
          </div>
          <Table head={['When', 'Where', 'What', 'Change', 'Reason']} empty="No movements yet.">
            {history.rows.map((row) => (
              <tr key={row.id} className="border-t border-slate-100">
                <td className="px-4 py-3">{new Date(row.createdAt).toLocaleString()}</td>
                <td className="px-4 py-3">{row.merchant?.businessName ?? 'Zana warehouse'}</td>
                <td className="px-4 py-3">{row.type.toLowerCase()}</td>
                <td className="px-4 py-3">{row.quantity > 0 ? `+${row.quantity}` : row.quantity}</td>
                <td className="px-4 py-3 text-slate-500">{row.reason ?? '—'}</td>
              </tr>
            ))}
          </Table>
        </>
      )}
    </div>
  );
}

export function Requests({ requests, access, reload }: Props & { requests: any[] }) {
  const { form, setOpen } = useForm(reload);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const act = async (id: string, action: string) => {
    setBusy(id); setError('');
    try {
      await api.post(`/admin/packaging/requests/${id}/${action}`, {});
      reload();
    } catch (e: any) {
      setError(String(e?.message ?? 'Could not update the request').replace(/_/g, ' ').toLowerCase());
    } finally {
      setBusy('');
    }
  };
  const approve = (request: any) => setOpen({
    title: `Approve ${request.merchant.businessName}`,
    note: request.overCapReason ? `Above target. Reason given: ${request.overCapReason}` : 'Lower a quantity to approve less than was asked.',
    fields: [
      ...request.items.map((item: any) => ({ name: item.packagingId, label: `${item.packaging.name} (asked ${item.requested})`, type: 'number' as const, value: item.requested })),
      { name: 'note', label: 'Note', optional: true },
    ],
    submit: ({ note, ...quantities }) => api.post(`/admin/packaging/requests/${request.id}/approve`, {
      note, items: Object.entries(quantities).map(([packagingId, approved]) => ({ packagingId, approved })),
    }),
  });
  const withReason = (request: any, action: 'reject' | 'cancel' | 'close') => setOpen({
    title: `${action === 'close' ? 'Close short' : action === 'reject' ? 'Reject' : 'Cancel'}: ${request.merchant.businessName}`,
    fields: [
      { name: 'note', label: 'Reason' },
      ...(action === 'close' ? [{ name: 'returnedToWarehouse', label: 'Missing units came back to the warehouse', type: 'checkbox' as const }] : []),
    ],
    submit: (v) => api.post(`/admin/packaging/requests/${request.id}/${action}`, v),
  });
  const tone = (status: string) =>
    status === 'DELIVERED' ? 'green' : ['REJECTED', 'CANCELLED'].includes(status) ? 'grey' : 'amber';
  return (
    <div className="space-y-4">
      {form}
      {error && <p className="text-sm font-semibold text-rose-700">{error}</p>}
      <Table head={['Restaurant', 'Items', 'Status', 'Note', '']} empty="No supply requests yet.">
        {requests.map((request) => (
          <tr key={request.id} className="border-t border-slate-100 align-top">
            <td className="px-4 py-3 font-semibold">{request.merchant.businessName}<p className="text-xs font-normal text-slate-400">{new Date(request.createdAt).toLocaleString()}</p></td>
            <td className="px-4 py-3">
              {request.items.map((item: any) => (
                <p key={item.id}>
                  {item.packaging.name}: asked {item.requested}
                  {item.approved !== null && `, approved ${item.approved}`}
                  {item.dispatched > 0 && `, sent ${item.dispatched}, received ${item.received}`}
                </p>
              ))}
            </td>
            <td className="px-4 py-3">{badge(request.status.replace(/_/g, ' ').toLowerCase(), tone(request.status))}</td>
            <td className="px-4 py-3 text-xs text-slate-500">{request.decisionNote || request.overCapReason || request.note || '—'}</td>
            <td className="space-x-2 px-4 py-3 text-right">
              {access.fulfil && request.status === 'SUBMITTED' && <>
                <button className={primary} onClick={() => approve(request)}>Approve</button>
                <button className={secondary} onClick={() => withReason(request, 'reject')}>Reject</button>
              </>}
              {access.fulfil && request.status === 'APPROVED' && <button className={secondary} disabled={busy === request.id} onClick={() => act(request.id, 'prepare')}>Start preparing</button>}
              {access.fulfil && ['APPROVED', 'PREPARING'].includes(request.status) && <>
                <button className={primary} disabled={busy === request.id} onClick={() => act(request.id, 'dispatch')}>Dispatch</button>
                <button className={secondary} onClick={() => withReason(request, 'cancel')}>Cancel</button>
              </>}
              {access.fulfil && ['DISPATCHED', 'PARTIALLY_DELIVERED'].includes(request.status) && <button className={secondary} onClick={() => withReason(request, 'close')}>Close short</button>}
            </td>
          </tr>
        ))}
      </Table>
    </div>
  );
}

export function Merchants({ merchants, access, reload }: Props & { merchants: any[] }) {
  const { form, setOpen } = useForm(reload);
  return (
    <div className="space-y-4">
      {form}
      <Table head={['Merchant', 'Registered as', 'Packaging type', 'Setup', 'Charging', '']} empty="No merchants yet.">
        {merchants.map((merchant) => (
          <tr key={merchant.id} className="border-t border-slate-100">
            <td className="px-4 py-3 font-semibold">{merchant.businessName}<p className="text-xs font-normal text-slate-400">{merchant.status}</p></td>
            <td className="px-4 py-3">{merchant.category}</td>
            <td className="px-4 py-3">{merchant.businessType ? (merchant.businessType === 'RESTAURANT' ? 'Restaurant' : 'Retail') : badge('Not confirmed', 'amber')}</td>
            <td className="px-4 py-3">{merchant.setup.configured ? badge('Ready', 'green') : badge('Incomplete', 'grey')}</td>
            <td className="px-4 py-3">{merchant.charging ? badge('On', 'green') : badge('Off', 'grey')}</td>
            <td className="px-4 py-3 text-right">
              {access.type && <button className={secondary} onClick={() => setOpen({
                title: `Packaging type of ${merchant.businessName}`,
                note: 'Restaurants get packaging from Zana and Zana keeps the charge. Retail stores supply their own and keep it. A retail store cannot take orders until its packaging is set up.',
                fields: [{
                  name: 'businessType', label: 'Type', type: 'select',
                  value: merchant.businessType ?? merchant.suggestedBusinessType,
                  options: [['RESTAURANT', 'Restaurant'], ['RETAIL', 'Retail store']],
                }],
                submit: (v) => api.patch(`/admin/merchants/${merchant.id}/business-type`, v),
              })}>{merchant.businessType ? 'Change' : 'Confirm'}</button>}
              {access.type && merchant.businessType && <button className={`${merchant.charging ? secondary : primary} ml-2`} onClick={() => setOpen({
                title: `${merchant.charging ? 'Stop' : 'Start'} charging customers at ${merchant.businessName}`,
                note: merchant.charging
                  ? 'New orders will no longer include packaging.'
                  : 'New orders will include packaging in the total the customer pays.',
                fields: [{ name: 'enabled', label: merchant.charging ? 'Yes, stop charging' : 'Yes, start charging', type: 'checkbox' }],
                submit: async (v) => {
                  if (v.enabled) await api.patch(`/admin/merchants/${merchant.id}/packaging-checkout`, { enabled: !merchant.charging });
                },
              })}>{merchant.charging ? 'Stop charging' : 'Start charging'}</button>}
            </td>
          </tr>
        ))}
      </Table>
    </div>
  );
}

export function Money({ data, access, reload }: Props & { data: { report: any[]; transactions: any[] } }) {
  const { form, setOpen } = useForm(reload);
  return (
    <div className="space-y-4">
    {form}
    <Table head={['Merchant', 'Zana sales', 'Zana cost', 'Zana margin', "Store's own sales"]} empty="No delivered orders with packaging yet.">
      {data.report.map((row) => (
        <tr key={row.merchantId} className="border-t border-slate-100">
          <td className="px-4 py-3 font-semibold">{row.businessName}</td>
          <td className="px-4 py-3">{money(row.zanaSales)}</td><td className="px-4 py-3">{money(row.zanaCost)}</td>
          <td className="px-4 py-3">{money(row.zanaMargin)}</td><td className="px-4 py-3">{money(row.merchantSales)}</td>
        </tr>
      ))}
    </Table>
    <h2 className="font-bold text-slate-900">Packaging charges on delivered orders</h2>
    <Table head={['Date', 'Merchant', 'Packaging', 'Amount', 'Kept by', '']} empty="No charges yet.">
      {data.transactions.map((row) => (
        <tr key={row.lineId} className="border-t border-slate-100">
          <td className="px-4 py-3">{new Date(row.createdAt).toLocaleDateString()}</td>
          <td className="px-4 py-3 font-semibold">{row.businessName}<p className="text-xs font-normal text-slate-400">Order {row.orderId.slice(0, 8)}</p></td>
          <td className="px-4 py-3">{row.name} ×{row.quantity}</td>
          <td className="px-4 py-3">{money(row.amount)}</td>
          <td className="px-4 py-3">{row.beneficiary === 'ZANA' ? 'Zana' : 'Store'}</td>
          <td className="px-4 py-3 text-right">
            {row.refunded ? badge('Refunded', 'grey') : access.refund && <button className={secondary} onClick={() => setOpen({
              title: `Refund ${money(row.amount)} to the customer`,
              note: row.beneficiary === 'ZANA'
                ? 'The amount goes to the customer’s Zana wallet. This cannot be undone.'
                : 'The amount moves from the store’s wallet to the customer’s Zana wallet. This cannot be undone.',
              fields: [{ name: 'reason', label: 'Reason', type: 'text' }],
              submit: (v) => api.post(`/admin/packaging/lines/${row.lineId}/refund`, v),
            })}>Refund</button>}
          </td>
        </tr>
      ))}
    </Table>
    </div>
  );
}
