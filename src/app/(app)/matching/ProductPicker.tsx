'use client';
// Ô Brand + Sản phẩm của form đợt: chỉ hiện sản phẩm của brand đang chọn, chia theo gian hàng; nhiều sản phẩm thì có ô tìm.
// Đổi brand thì tải lại danh sách (server action productsOf).
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { productsOf } from './actions';

export type ProductOpt = { id: string; name: string; sku: string | null; price: number | null; store: string };
const MAX = 300; // số dòng tối đa trong ô chọn; còn lại gõ để tìm

export function ProductPicker({ brands, brandId, productId, initial }: { brands: { id: string; name: string }[]; brandId: string; productId: string; initial: ProductOpt[] }) {
  const [brand, setBrand] = useState(brandId);
  const [items, setItems] = useState(initial);
  const [pid, setPid] = useState(productId);
  const [q, setQ] = useState('');
  const [pending, start] = useTransition();
  const changeBrand = (id: string) => {
    setBrand(id); setPid(''); setQ('');
    start(async () => setItems(id ? await productsOf(id) : []));
  };
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const match = items.filter((p) => p.id === pid || words.every((w) => `${p.name} ${p.sku ?? ''}`.toLowerCase().includes(w)));
  const shown = match.slice(0, MAX);
  const stores = [...new Set(shown.map((p) => p.store))];
  const note = !brand || pending ? null
    : !items.length ? <>Brand này chưa có sản phẩm. <Link href={`/catalog/${brand}`} className="link">Thêm ở Danh mục</Link></>
    : words.length ? `${match.length} sản phẩm khớp${match.length > MAX ? `, hiện ${MAX} đầu` : ''}`
    : `${items.length} sản phẩm${items.length > MAX ? `, hiện ${MAX} đầu, gõ để tìm` : ''}`;
  return (
    <>
      <label className="block">
        <span className="label">Brand</span>
        <select name="brandId" value={brand} onChange={(e) => changeBrand(e.target.value)} className="input">
          <option value="">— Chọn brand —</option>
          {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
      </label>
      <div>
        <span className="label">Sản phẩm</span>
        {items.length > 20 && (
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm theo tên hoặc SKU" aria-label="Tìm sản phẩm" className="input mb-1.5" />
        )}
        <select name="productId" value={pid} onChange={(e) => setPid(e.target.value)} className="input" aria-busy={pending}>
          <option value="">{!brand ? '— Chọn brand trước —' : pending ? 'Đang tải sản phẩm…' : items.length ? '— Chọn sản phẩm —' : '— Chưa có sản phẩm —'}</option>
          {!pending && stores.map((s) => (
            <optgroup key={s} label={s}>
              {shown.filter((p) => p.store === s).map((p) => <option key={p.id} value={p.id}>{p.name}{p.price ? ` · ${p.price.toLocaleString('vi-VN')} ₫` : ''}</option>)}
            </optgroup>
          ))}
        </select>
        {note && <span className="mt-1 block text-xs text-ink-3">{note}</span>}
      </div>
    </>
  );
}
