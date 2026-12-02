// Đọc kho dữ liệu UpBase (ClickHouse) thẳng qua cổng HTTP. Server DX tới được http://210.211.125.40:8123 không cần VPN
// (192.168.2.26 trong "Hướng dẫn truy cập DWH" chỉ mở trong VPN). Cấu hình ở Phân quyền → Tích hợp → Kho dữ liệu.
// Chỉ chạy SELECT (quy định của team Data). Tên bảng ghi kèm database (upbase_prod.…, dbt_prod.…).
import { requireCfg } from '../integrations';

export type Row = Record<string, unknown>;

/** Chạy SQL, trả từng dòng theo luồng (JSONEachRow: mỗi dòng kết quả một object JSON), không giữ cả kết quả trong bộ nhớ. */
export async function* warehouseQuery(sql: string): AsyncGenerator<Row> {
  const c = await requireCfg('warehouse', 'CLICKHOUSE_URL', 'CLICKHOUSE_USER', 'CLICKHOUSE_PASSWORD');
  const url = new URL(c.CLICKHOUSE_URL);
  url.searchParams.set('default_format', 'JSONEachRow');
  url.searchParams.set('output_format_json_quote_64bit_integers', '0'); // UInt64 ra số, không ra chuỗi
  const res = await fetch(url, {
    method: 'POST', body: sql, cache: 'no-store',
    headers: { 'X-ClickHouse-User': c.CLICKHOUSE_USER, 'X-ClickHouse-Key': c.CLICKHOUSE_PASSWORD },
  });
  if (!res.ok || !res.body) throw new Error(`ClickHouse ${res.status}: ${(await res.text()).trim().slice(0, 300)}`);
  const decoder = new TextDecoder();
  let buf = '';
  // Lỗi giữa chừng (hết bộ nhớ, quá giờ…): ClickHouse ghi thêm một dòng "Code: …" hoặc {"exception": …} sau các dòng đã gửi.
  const parse = (line: string) => {
    const t = line.trim();
    if (!t) return null;
    let r: Row;
    try { r = JSON.parse(t) as Row; } catch { throw new Error(`ClickHouse: ${t.slice(0, 300)}`); }
    if ('exception' in r && Object.keys(r).length === 1) throw new Error(`ClickHouse: ${String(r.exception).slice(0, 300)}`);
    return r;
  };
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    buf += decoder.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const r = parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      if (r) yield r;
    }
  }
  const r = parse(buf + decoder.decode());
  if (r) yield r;
}
