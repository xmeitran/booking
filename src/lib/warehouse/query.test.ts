import assert from 'node:assert/strict';
import { test } from 'node:test';
import { warehouseQuery } from './query';

process.env.CLICKHOUSE_URL = 'http://ch.test:8123';
process.env.CLICKHOUSE_USER = 'u';
process.env.CLICKHOUSE_PASSWORD = 'p';

/** fetch giả trả body theo từng mảnh (dòng JSON bị cắt giữa hai mảnh như khi đọc mạng thật). */
const stub = (status: number, ...chunks: string[]) => {
  const seen: { url: string; init: RequestInit }[] = [];
  globalThis.fetch = (async (url: URL, init: RequestInit) => {
    seen.push({ url: String(url), init });
    const enc = new TextEncoder();
    return new Response(new ReadableStream({ start(c) { chunks.forEach((x) => c.enqueue(enc.encode(x))); c.close(); } }), { status });
  }) as typeof fetch;
  return seen;
};
const all = async (sql: string) => { const out = []; for await (const r of warehouseQuery(sql)) out.push(r); return out; };

test('đọc JSONEachRow theo luồng, gửi SQL + tài khoản qua header', async () => {
  const seen = stub(200, '{"a":1,"b":"x"}\n{"a":', '2,"b":null}\n', '{"a":3}');
  assert.deepEqual(await all('SELECT 1'), [{ a: 1, b: 'x' }, { a: 2, b: null }, { a: 3 }]);
  const u = new URL(seen[0].url);
  assert.equal(u.searchParams.get('default_format'), 'JSONEachRow');
  assert.equal(u.searchParams.get('output_format_json_quote_64bit_integers'), '0');
  assert.equal(seen[0].init.body, 'SELECT 1');
  assert.deepEqual(seen[0].init.headers, { 'X-ClickHouse-User': 'u', 'X-ClickHouse-Key': 'p' });
});

test('lỗi: HTTP khác 200, lỗi giữa chừng dạng chữ hoặc {"exception"}', async () => {
  stub(516, 'Code: 516. DB::Exception: dx_external: Authentication failed');
  await assert.rejects(all('SELECT 1'), /ClickHouse 516: Code: 516/);
  stub(200, '{"a":1}\nCode: 241. DB::Exception: Memory limit exceeded\n');
  await assert.rejects(all('SELECT 1'), /ClickHouse: Code: 241/);
  stub(200, '{"a":1}\n{"exception": "Code: 159. Timeout exceeded"}\n');
  await assert.rejects(all('SELECT 1'), /ClickHouse: Code: 159/);
});
