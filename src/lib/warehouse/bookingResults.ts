// Kết quả 30 ngày sau air của booking, lấy từ DWH: view, GMV, đơn của đúng video được book (mã video trong link air trên Lark),
// bảng report_public_tiktok_video_performance (số theo ngày, chỉ video gắn sản phẩm shop UpBase), cộng từ ngày air đến hết ngày thứ 30.
// Ghi vào Booking.dwh; ROI = GMV ÷ chi phí. Booking không có mã video hoặc video không gắn sản phẩm shop UpBase thì dùng số Lark.
// Chạy cuối job data-sources (6 giờ / lần).
import { db } from '../db';
import { warehouseQuery, type Row } from './query';

/** orders = đơn SKU (video_sku_orders); items = sản phẩm bán trực tiếp + gián tiếp; customers = khách hàng (unique_customers). */
export type DwhResult = { views: number; gmv: number; orders: number; items?: number; impressions?: number; clicks?: number; customers?: number; rows: number; days: number; at: string };
export type AirResult = { views: number | null; gmv: number | null; orders: number | null; src: 'TikTok' | 'Lark'; days?: number };

const DAY = 86_400_000;
const PARTS = 3; // bảng video ~66 triệu dòng: chia để mỗi phần dưới ~60 giây (proxy trước Metabase trả 504)
const num = (v: unknown) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** View, GMV, đơn 30 ngày sau air: số TikTok (DWH) khi tìm được video trong kho, không thì số team điền trên Lark. */
export function airResult(b: { extra: unknown; dwh?: unknown }): AirResult {
  const d = b.dwh as DwhResult | null | undefined;
  if (d?.rows) return { views: d.views, gmv: d.gmv, orders: d.orders, src: 'TikTok', days: d.days };
  const x = (b.extra ?? {}) as Record<string, unknown>;
  return { views: num(x.views30), gmv: num(x.gmv30), orders: num(x.orders30), src: 'Lark' };
}
/** ROI = GMV ÷ chi phí booking. */
export const roiOf = (gmv: number | null, cost: number | null) => (gmv != null && cost ? gmv / cost : null);

/** Mã video TikTok trong link air (một booking có thể ghi nhiều link). */
export const videoIds = (link: string | null) => [...new Set([...(link ?? '').matchAll(/\/video\/(\d{15,22})/g)].map((m) => m[1]))];
/** Ngày (giờ Việt Nam) dạng YYYY-MM-DD. */
const vnDay = (d: Date) => new Date(+d + 7 * 3600_000).toISOString().slice(0, 10);

/** Chạy truy vấn kho; 504 khi chưa nhận dòng nào thì chờ 60 giây chạy lại, tối đa 3 lần. */
async function each(sql: string, fn: (r: Row) => void) {
  for (let attempt = 1; ; attempt++) {
    let got = 0;
    try {
      for await (const r of warehouseQuery(sql)) { got++; fn(r); }
      return;
    } catch (e) {
      if (got || attempt >= 3 || !/504|Gateway|time-?out/i.test(String(e))) throw e;
      await new Promise((r) => setTimeout(r, 60_000));
    }
  }
}

export async function refreshBookingResults(): Promise<string> {
  const now = new Date();
  const list = (await db.booking.findMany({
    where: { airDate: { gte: new Date(+now - 200 * DAY), lte: now }, linkAir: { contains: '/video/' } },
    select: { id: true, airDate: true, linkAir: true },
  })).map((b) => ({ id: b.id, air: b.airDate!, vids: videoIds(b.linkAir) })).filter((b) => b.vids.length);
  if (!list.length) return 'Kết quả sau air: không có booking có link video';

  const per = new Map<string, { d: string; v: number; g: number; o: number; i: number; imp: number; c: number; cu: number }[]>();
  const vids = [...new Set(list.flatMap((b) => b.vids))].map((v) => `'${v}'`).join(','); // chỉ chữ số (videoIds)
  const from = vnDay(new Date(Math.min(...list.map((b) => +b.air))));
  for (let part = 0; part < PARTS; part++) {
    await each(`SELECT t.video_id AS id, toString(t.report_date) AS d,
        toFloat64(sum(t.video_views)) AS v, toFloat64(sum(toFloat64(t.video_attributed_gmv))) AS g, toFloat64(sum(ifNull(t.video_sku_orders, 0))) AS o,
        toFloat64(sum(ifNull(t.video_items_sold, 0) + ifNull(t.video_indirect_items_sold, 0))) AS i, toFloat64(sum(ifNull(t.product_impressions, 0))) AS imp,
        toFloat64(sum(ifNull(t.product_clicks, 0))) AS c, toFloat64(sum(ifNull(t.unique_customers, 0))) AS cu
      FROM upbase_prod.report_public_tiktok_video_performance AS t FINAL
      WHERE t._peerdb_is_deleted = 0 AND t.video_id IN (${vids}) AND t.report_date >= '${from}' AND cityHash64(t.video_id) % ${PARTS} = ${part}
      GROUP BY id, d`,
    (r) => {
      const id = String(r.id);
      const n = (k: string) => Number(r[k]) || 0;
      per.set(id, [...(per.get(id) ?? []), { d: String(r.d).slice(0, 10), v: n('v'), g: n('g'), o: n('o'), i: n('i'), imp: n('imp'), c: n('c'), cu: n('cu') }]);
    });
  }

  const at = now.toISOString();
  const out = list.map((b) => {
    const start = vnDay(b.air), end = vnDay(new Date(+b.air + 30 * DAY));
    const rows = b.vids.flatMap((v) => per.get(v) ?? []).filter((r) => r.d >= start && r.d < end);
    const sum = (k: 'v' | 'g' | 'o' | 'i' | 'imp' | 'c' | 'cu') => rows.reduce((s, r) => s + r[k], 0);
    const dwh: DwhResult = {
      views: sum('v'), gmv: sum('g'), orders: sum('o'), items: sum('i'), impressions: sum('imp'), clicks: sum('c'), customers: sum('cu'),
      rows: rows.length, days: Math.min(30, Math.floor((+now - +b.air) / DAY) + 1), at,
    };
    return { id: b.id, dwh };
  });
  for (let i = 0; i < out.length; i += 2000) {
    await db.$executeRaw`
      update "Booking" b set dwh = x.dwh from jsonb_to_recordset(${JSON.stringify(out.slice(i, i + 2000))}::jsonb) as x(id text, dwh jsonb) where b.id = x.id`;
  }
  return `Kết quả sau air: ${out.filter((x) => x.dwh.rows).length}/${list.length} booking có số TikTok`;
}
