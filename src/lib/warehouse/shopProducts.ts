// Sản phẩm của brand lấy từ shop TikTok / Shopee trong DWH: dbt_prod.ecom_dim_sc_product (một dòng mỗi biến thể), shop gắn brand qua
// ecom_dim_store.lark_brand_name (tên brand trên Lark, khớp Brand.name theo brandKey). Mỗi shop thành một gian hàng (Store), mỗi sản phẩm
// một Product có extId "sc:<mã sản phẩm sàn>". Lần sau chỉ cập nhật tên, giá, SKU, gian hàng; giữ thông tin Booker điền (TA, từ cấm…).
// Bỏ hàng quà tặng và sản phẩm không cập nhật trong 12 tháng. Chạy cuối job data-sources (6 giờ / lần).
import { db } from '../db';
import { brandKey } from '../booking/listing';
import { warehouseQuery } from './query';

const PLATFORM: Record<string, string> = { tiktok: 'TikTok Shop', shopee: 'Shopee' };
export const GIFT = /^\s*[[(]?\s*(quà tặng|qua tang|hàng tặng|gift)/i;

export type Variant = { sku: string; name: string | null; price: number | null };
export type ShopProduct = { ext: string; brandId: string; shop: string; platform: string; name: string; price: number | null; sku: string | null; variants: Variant[] };

/** Đọc sản phẩm từ kho, đã khớp brand và bỏ quà tặng. */
export async function readShopProducts(): Promise<ShopProduct[]> {
  const brands = new Map((await db.brand.findMany({ select: { id: true, name: true } })).map((b) => [brandKey(b.name), b.id]));
  const out: ShopProduct[] = [];
  for await (const r of warehouseQuery(`
    SELECT toString(p.sc_product_id) AS id, any(p.sc_product_name) AS name, max(p.product_price) AS price, anyIf(p.sku, p.sku != '') AS sku,
           toJSONString(groupArray(tuple(p.sku, p.sc_variant_name, p.price))) AS v,
           any(s.name) AS shop, any(s.lark_brand_name) AS brand, any(s.connector_channel_code) AS ch
    FROM dbt_prod.ecom_dim_sc_product AS p JOIN dbt_prod.ecom_dim_store AS s ON s.id = p.product_store_id
    WHERE s.lark_brand_name != '' AND s.connector_channel_code IN ('tiktok', 'shopee') AND p.product_updated_at >= now() - INTERVAL 12 MONTH
    GROUP BY p.sc_product_id`)) {
    const brandId = brands.get(brandKey(String(r.brand ?? '')));
    const name = String(r.name ?? '').replace(/\s+/g, ' ').trim();
    if (!brandId || !name || GIFT.test(name)) continue;
    const price = Number(r.price);
    let raw: [string, string, number][] = [];
    try { raw = JSON.parse(String(r.v ?? '[]')); } catch { /* bỏ qua biến thể lỗi */ }
    const variants = [...new Map(raw.filter(([sku]) => sku?.trim()).map(([sku, vn, vp]) => [sku.trim(), { sku: sku.trim().slice(0, 80), name: vn?.trim() || null, price: vp > 0 ? Math.round(vp) : null }])).values()].slice(0, 50);
    out.push({
      ext: `sc:${r.id}`, brandId, shop: String(r.shop || 'Shop').trim().slice(0, 120), platform: PLATFORM[String(r.ch)] ?? String(r.ch),
      name: name.slice(0, 300), price: price > 0 ? Math.round(price) : null, sku: r.sku ? String(r.sku).slice(0, 80) : null, variants,
    });
  }
  return out;
}

// ponytail: sản phẩm Booker xoá ở Danh mục sẽ được nhập lại lượt sau; thêm cột ẩn (hidden) nếu cần bỏ hẳn sản phẩm của shop.
export async function syncShopProducts(): Promise<string> {
  const list = await readShopProducts();
  if (!list.length) return 'Sản phẩm shop: kho không trả sản phẩm nào, giữ nguyên';
  // ponytail: gian hàng khoá theo (brand, tên shop); hai shop cùng tên trên hai sàn sẽ gộp làm một, tách khi gặp thật.
  const shops = [...new Map(list.map((p) => [`${p.brandId}|${p.shop}`, p])).values()];
  await db.store.createMany({ data: shops.map((p) => ({ brandId: p.brandId, name: p.shop, platform: p.platform })), skipDuplicates: true });
  const storeId = new Map((await db.store.findMany({ where: { brandId: { in: [...new Set(list.map((p) => p.brandId))] } }, select: { id: true, brandId: true, name: true } }))
    .map((s) => [`${s.brandId}|${s.name}`, s.id]));
  const have = new Set((await db.product.findMany({ where: { extId: { startsWith: 'sc:' } }, select: { extId: true } })).map((p) => p.extId));
  const rows = list.map((p) => ({ extId: p.ext, brandId: p.brandId, storeId: storeId.get(`${p.brandId}|${p.shop}`) ?? null, name: p.name, price: p.price, sku: p.sku, variants: p.variants }));
  const fresh = rows.filter((r) => !have.has(r.extId)), old = rows.filter((r) => have.has(r.extId));
  for (let i = 0; i < fresh.length; i += 2000) await db.product.createMany({ data: fresh.slice(i, i + 2000), skipDuplicates: true });
  for (let i = 0; i < old.length; i += 2000) {
    await db.$executeRaw`
      update "Product" p set name = x.name, price = x.price, sku = x.sku, "storeId" = x."storeId", variants = x.variants
      from jsonb_to_recordset(${JSON.stringify(old.slice(i, i + 2000))}::jsonb) as x("extId" text, name text, price int, sku text, "storeId" text, variants jsonb)
      where p."extId" = x."extId" and (p.name, p.price, p.sku, p."storeId", p.variants) is distinct from (x.name, x.price, x.sku, x."storeId", x.variants)`;
  }
  return `Sản phẩm shop: ${fresh.length} mới, ${old.length} đã có (${new Set(list.map((p) => p.brandId)).size} brand)`;
}
