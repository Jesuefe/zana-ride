import { api, setToken } from './client';
import { deviceLabel, rememberSignIn } from './trustedDevice';

export type MerchantCategory = 'FOOD' | 'GIFTS' | 'GOODS';

export type MerchantProfile = {
  id: string;
  businessName: string;
  branch: string | null;
  user: { firstName: string | null; lastName: string | null; phone: string; wallet: { balance: number } | null };
  prepMinutes?: number | null;
  deliveryMinutes?: number | null;
  promoExempt?: boolean;
  isOpen?: boolean;
  openingHours?: Record<string, { open: string; close: string } | null> | null;
  locationStatus?: 'UNSET' | 'PENDING_VERIFICATION' | 'VERIFIED';
  featured?: boolean;
};

export type ApiUser = { id: string; phone: string; firstName: string | null; lastName: string | null; role: string; mustChangePassword?: boolean };

export async function login(identifier: string, password: string, rememberDevice = false) {
  const result = await api.post<{ token: string; user: ApiUser; deviceToken?: string }>('/auth/login', { identifier, password, rememberDevice, deviceLabel: rememberDevice ? deviceLabel() : undefined });
  setToken(result.token);
  rememberSignIn(result, rememberDevice);
  return result;
}

export async function fetchMyMerchant() {
  return api.get<MerchantProfile>('/merchant/me');
}

export async function updateMerchantTimings(prepMinutes: number, deliveryMinutes: number) {
  return api.patch('/merchant/timings', { prepMinutes, deliveryMinutes });
}

export async function fetchWallet() {
  return api.get<{
    balance: number;
    transactions: { id: string; amount: number; balanceBefore: number; balanceAfter: number; reference: string | null; description: string | null; providerRef: string | null; status: 'PENDING' | 'COMPLETED' | 'FAILED'; createdAt: string }[];
  }>('/wallet/me');
}

export type MerchantPayoutAccount = { configured: boolean; locked: boolean; provider: string | null; phone: string | null; verifiedAt: string | null };
export async function fetchMerchantPayoutAccount() {
  return api.get<MerchantPayoutAccount>('/merchant/wallet/payout-account');
}
export async function requestMerchantPayoutOtp(phone: string, provider: string) {
  return api.post<{ sent: boolean; expiresInSeconds: number }>('/merchant/wallet/payout-account/request-otp', { phone, provider });
}
export async function verifyMerchantPayoutOtp(code: string) {
  return api.post<MerchantPayoutAccount>('/merchant/wallet/payout-account/verify-otp', { code });
}

export async function withdrawWallet(amount: number, pin?: string) {
  return api.post<{ ok?: boolean; status?: string; reference?: string }>('/wallet/withdraw', { amount, pin });
}

export type PackageWeight = 'UNDER_1KG' | 'KG_1_TO_5' | 'KG_5_TO_10' | 'KG_10_TO_20' | 'OVER_20KG';

export const WEIGHT_OPTIONS: { value: PackageWeight; label: string }[] = [
  { value: 'UNDER_1KG', label: 'Under 1 kg' },
  { value: 'KG_1_TO_5', label: '1 – 5 kg' },
  { value: 'KG_5_TO_10', label: '5 – 10 kg' },
  { value: 'KG_10_TO_20', label: '10 – 20 kg' },
  { value: 'OVER_20KG', label: 'Over 20 kg' },
];

export type Delivery = {
  id: string;
  itemDescription: string;
  weight: PackageWeight;
  imageUrl: string | null;
  pickupAddress: string;
  dropoffAddress: string;
  receiverName: string | null;
  receiverPhone: string;
  distanceKm: number;
  fee: number;
  status: string;
  paid: boolean;
  paymentMethod: string;
  trackingCode?: string | null;
  pickupLat: number;
  pickupLng: number;
  dropoffLat: number;
  dropoffLng: number;
  createdAt: string;
  assignedAt?: string | null;
  pickedUpAt?: string | null;
  deliveredAt?: string | null;
  driver?: { id: string; lastLat?: number | null; lastLng?: number | null; lastLocationAt?: string | null; vehicle?: string | null; plate?: string | null; user: { firstName: string | null; phone?: string | null } } | null;
};

export async function createDelivery(data: {
  itemDescription: string;
  weight: PackageWeight;
  imageBase64?: string;
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  dropoffAddress?: string;
  dropoffLat?: number;
  dropoffLng?: number;
  locationCode?: string;
  receiverName?: string;
  receiverPhone: string;
}) {
  return api.post<Delivery>('/merchant/deliveries', data);
}

export async function fetchDeliveries() {
  return api.get<Delivery[]>('/merchant/deliveries');
}

export async function quoteDelivery(data: {
  pickupLat: number;
  pickupLng: number;
  dropoffLat: number;
  dropoffLng: number;
  weight: PackageWeight;
}) {
  return api.post<{ distanceKm: number; durationMinutes: number; fee: number }>('/deliveries/quote', data);
}

export type LocationCode = {
  code: string;
  lat: number;
  lng: number;
  address: string | null;
  expiresAt: string;
};

export async function resolveLocationCode(code: string) {
  return api.get<LocationCode>(`/location-codes/${encodeURIComponent(code)}`);
}

// Aliases kept so existing pages that imported the older names keep working.
export type ApiMerchant = MerchantProfile;
export type ApiDelivery = Delivery;
export type ApiWallet = {
  balance: number;
  transactions: { id: string; amount: number; balanceBefore: number; balanceAfter: number; reference: string | null; description: string | null; providerRef: string | null; status: 'PENDING' | 'COMPLETED' | 'FAILED'; createdAt: string }[];
};

export type Product = {
  id: string;
  name: string;
  description: string | null;
  price: number;
  imageUrl: string | null;
  category: MerchantCategory;
  status: string;
  stock: number;
  available: boolean;
  adminNote: string | null;
  spiceLevels?: boolean;
};

export async function createProduct(data: {
  name: string;
  description?: string;
  price: number;
  category: MerchantCategory;
  imageBase64?: string;
  stock?: number;
  spiceLevels?: boolean;
}) {
  return api.post<Product>('/merchant/products', data);
}

export async function fetchMyProducts() {
  return api.get<Product[]>('/merchant/products');
}

export async function updateProduct(id: string, data: Partial<{
  name: string;
  description: string;
  price: number;
  stock: number;
  available: boolean;
  spiceLevels: boolean;
}>) {
  return api.patch<Product>(`/merchant/products/${id}`, data);
}

export async function deleteProduct(id: string) {
  return api.delete(`/merchant/products/${id}`);
}

export async function updateProductImage(id: string, imageBase64: string) {
  return api.post<Product>(`/merchant/products/${id}/image`, { imageBase64 });
}

export async function fetchMyOrders() {
  return api.get<any[]>('/merchant/orders');
}

export async function updateOrderStatus(id: string, status: string) {
  return api.patch(`/merchant/orders/${id}/status`, { status });
}

export type MerchantEarnings = {
  merchantId: string;
  settlements: Array<{ id: string; orderId: string; grossAmount: number; commissionRate: number; commissionAmount: number; merchantNet: number; status: string; createdAt: string; settledAt: string }>;
  totalNet: number;
  totalCommission: number;
  gross: number;
};

export async function fetchMerchantEarnings() {
  return api.get<MerchantEarnings>('/merchant/earnings');
}

export type AgentEarnings = {
  agentId: string;
  marketId: string | null;
  settlements: Array<{ id: string; orderId: string; underlyingAmount: number | null; customerAmount: number | null; markupAmount: number | null; markupPercent: number | null; agentRate: number | null; zanaRate: number | null; agentEarning: number; zanaEarning: number; actualPurchaseCost: number; status: string; createdAt: string; settledAt: string }>;
  totalEarning: number;
  totalMarkup: number;
};

export async function fetchAgentEarnings() {
  return api.get<AgentEarnings>('/agent/earnings');
}

export async function requestAgentPriceChange(id: string, data: { referenceCost: number; reason?: string }) {
  return api.patch(`/agent/products/${id}/price-request`, data);
}
export type MerchantPromotion = {
  id: string; title: string; description: string | null; comboPrice: number;
  startsAt: string; endsAt: string; status: string;
  items: { id: string; product: Product }[];
};
export async function createMerchantPromotion(data: { title: string; description?: string; productIds: string[]; comboPrice: number; startsAt: string; endsAt: string }) {
  return api.post<MerchantPromotion>('/merchant/promotions', data);
}
export async function fetchMerchantPromotions() {
  return api.get<MerchantPromotion[]>('/merchant/promotions');
}


export type OpeningHours = Record<string, { open: string; close: string } | null>;
export async function setShopOpen(isOpen: boolean) { return api.patch('/merchant/open', { isOpen }); }
export async function setShopHours(openingHours: OpeningHours | null) { return api.patch('/merchant/hours', { openingHours }); }

export type MyReviews = {
  average: number | null;
  count: number;
  distribution: Record<string, number>;
  reviews: { id: string; rating: number; comment: string | null; createdAt: string; customerName: string; orderId: string | null }[];
};
export async function fetchMyReviews() { return api.get<MyReviews>('/merchant/reviews'); }

export type MyBranch = { id: string; name: string; address: string | null; lat: number | null; lng: number | null; active?: boolean };
export async function fetchMyBranches() { return api.get<MyBranch[]>('/merchant/branches'); }

export async function declineOrder(id: string, reason: string) {
  return api.patch(`/merchant/orders/${id}/status`, { status: 'CANCELLED', reason });
}

// ── Packaging ───────────────────────────────────────────────────────────────
export type PackagingCatalogItem = { id: string; name: string; description: string | null; category: string; imageUrl: string | null; unitPrice: number; minSupplyQty: number; stock?: number };
export type PackagingRuleRow = {
  id: string; scope: 'ITEM' | 'ORDER'; productId: string | null; quantityPer: number; enabled: boolean;
  customName: string | null; customUnitPrice: number | null;
  packagingProduct: { id: string; name: string; unitPrice: number; imageUrl?: string | null } | null; product: { id: string; name: string } | null;
};
export type PackagingOverview = {
  merchantType: 'RESTAURANT' | 'RETAIL_STORE';
  rules: PackagingRuleRow[];
  stock: { id: string; quantity: number; packagingProduct: { name: string } }[];
  requests: { id: string; status: string; createdAt: string; adminNote: string | null; carrierName?: string | null; carrierPhone?: string | null; dispatchedAt?: string | null; receivedAt?: string | null; shortfall?: boolean; items: { id: string; quantity: number; approvedQty?: number | null; receivedQty?: number | null; packagingProduct: { name: string } }[] }[];
  capacity?: { maxHold: number; perBox: Record<string, number> };
  products: { id: string; name: string }[];
  position?: { rows: { packagingProductId: string; name: string; imageUrl: string | null; received: number; used: number; left: number; inTransit?: number; low: boolean; out: boolean; attachedTo: string[] }[]; lowCount: number };
};
export const fetchPackaging = () => api.get<PackagingOverview>('/merchant/packaging');
export const fetchPackagingCatalog = () => api.get<PackagingCatalogItem[]>('/merchant/packaging/catalog');
export const savePackagingRule = (b: Record<string, unknown>) => api.put('/merchant/packaging/rules', b);
export const togglePackagingRule = (id: string, enabled: boolean) => api.patch(`/merchant/packaging/rules/${id}`, { enabled });
export const deletePackagingRule = (id: string) => api.delete(`/merchant/packaging/rules/${id}`);
export const requestPackagingSupply = (items: { packagingProductId: string; quantity: number }[], note?: string) => api.post('/merchant/packaging/requests', { items, note });
export const receivePackagingSupply = (id: string, code: string, items: { itemId: string; receivedQty: number }[], note?: string) => api.post(`/merchant/packaging/requests/${id}/receive`, { code, items, note });
export const cancelPackagingRequest = (id: string) => api.post(`/merchant/packaging/requests/${id}/cancel`, {});
