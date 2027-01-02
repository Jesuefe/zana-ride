import { api } from './client';

export type MarketplaceProduct = {
  id: string; name: string; description?: string;
  price: number; imageUrl?: string; category: string;
  stock: number; available: boolean; spiceLevels?: boolean;
};

export type MarketplaceMerchant = {
  id: string; businessName: string; branch?: string;
  businessAddress?: string; businessLat?: number; businessLng?: number;
  deliveryFee: number; distanceText: string; distKm: number | null; prepMinutes: number; deliveryMinutes: number;
  etaMinutes?: number; prepTimeSource?: 'RECENT_ORDER_HISTORY' | 'MERCHANT_DEFAULT'; prepSampleCount?: number;
  averageRating?: number | null; reviewCount?: number;
  deliveryFeeIsMinimum?: boolean; isOpenNow?: boolean; featured?: boolean; featuredRank?: number | null; locationVerified?: boolean;
  logoUrl?: string | null; coverUrl?: string | null; videoUrl?: string | null;
  products: MarketplaceProduct[];
  promotions?: { id: string; title: string; description?: string | null; comboPrice: number; startsAt: string; endsAt: string; items: { id: string; product: MarketplaceProduct }[] }[];
};

export type SpiceLevel = 'NONE' | 'MILD' | 'MEDIUM' | 'HOT' | 'EXTRA_HOT';
export const SPICE_LEVELS: { id: SpiceLevel; label: string }[] = [
  { id: 'NONE', label: 'No pepper' }, { id: 'MILD', label: 'Mild' }, { id: 'MEDIUM', label: 'Medium' },
  { id: 'HOT', label: 'Hot' }, { id: 'EXTRA_HOT', label: 'Extra hot' },
];
export type CartItem = { product: MarketplaceProduct; quantity: number; merchantId: string; spice?: SpiceLevel };

export async function fetchMarketplaceWithLocation(
  category: string,
  lat: number,
  lng: number,
): Promise<MarketplaceMerchant[]> {
  return api.get<MarketplaceMerchant[]>(
    `/marketplace?category=${category}&lat=${lat}&lng=${lng}`
  );
}


export async function validateOrderPromo(code: string, merchantId: string | undefined, amount: number, deliveryFee: number, marketId?: string) {
  return api.post<{ code: string; discountAmount: number; originalAmount: number; payableAmount: number }>('/orders/promo/validate', {
    code, merchantId, marketId, amount, deliveryFee,
  });
}

export async function placeOrder(data: {
  merchantId?: string;
  marketId?: string;
  promotionId?: string;
  items: { productId: string; quantity: number; spiceLevel?: string }[];
  dropoffLat: number; dropoffLng: number; dropoffAddress: string;
  paymentMethod: 'WALLET' | 'MOBILE_MONEY';
  promoCode?: string;
  deliveryFee?: number;
  expectedPackagingFee?: number;
  receiverName?: string;
  receiverPhone?: string;
  note?: string;
}) {
  return api.post<any>('/orders', data);
}

// ── Markets ─────────────────────────────────────────────────────────────────

export type Market = {
  id: string;
  name: string;
  description: string | null;
  address: string;
  lat: number;
  lng: number;
  imageUrl: string | null;
  coverUrl: string | null;
  prepMinutes: number;
  productCount: number;
  deliveryFee: number;
  distanceText: string;
  etaMinutes: number;
};

export async function fetchMarkets(lat?: number, lng?: number) {
  const q = lat != null && lng != null ? `?lat=${lat}&lng=${lng}` : '';
  return api.get<Market[]>(`/markets${q}`);
}

export async function quoteMarketOrder(data: {
  marketId: string;
  items: { productId: string; quantity: number }[];
  dropoffLat: number;
  dropoffLng: number;
}) {
  return api.post<{
    market: { id: string; name: string; address: string; lat: number; lng: number };
    distanceKm: number;
    items: { productId: string; name: string; quantity: number; unitPrice: number; lineTotal: number; baseUnitPrice?: number; baseLineTotal?: number }[];
    itemsSubtotal: number;
    handlingFee?: number;
    deliveryFee: number;
    total: number;
  }>(`/markets/${data.marketId}/quote`, data);
}

export async function fetchMarket(id: string) {
  return api.get<any>(`/markets/${id}`);
}

export type PackagingQuote = { total: number; lines: { name: string; quantity: number; unitPrice: number; lineTotal: number }[] };
export async function quotePackaging(merchantId: string, items: { productId: string; quantity: number }[]) {
  return api.post<PackagingQuote>('/packaging/quote', { merchantId, items });
}
