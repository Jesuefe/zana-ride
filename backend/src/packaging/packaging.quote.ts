import { computePackaging, PackagingLine } from './packaging.calc';

/** Loads the merchant's enabled rules and prices the order's packaging. Backend-authoritative. */
export async function quotePackaging(
  prisma: any,
  merchantId: string | null | undefined,
  items: { productId: string; quantity: number; productName?: string }[],
): Promise<{ lines: PackagingLine[]; total: number; merchantType: 'RESTAURANT' | 'RETAIL_STORE' | null }> {
  if (!merchantId) return { lines: [], total: 0, merchantType: null };
  const merchant = await prisma.merchant.findUnique({ where: { id: merchantId }, select: { merchantType: true } });
  if (!merchant) return { lines: [], total: 0, merchantType: null };
  const rules = await prisma.packagingRule.findMany({
    where: { merchantId, enabled: true },
    include: { packagingProduct: true },
    orderBy: { createdAt: 'asc' },
  });
  const res = computePackaging(merchant.merchantType, rules as any, items);
  return { ...res, merchantType: merchant.merchantType };
}
