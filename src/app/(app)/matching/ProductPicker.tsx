'use client';
// Phần 1 của form đợt: Brand → Sản phẩm (ô tìm có gợi ý, nguồn ghi rõ) → mã SKU → Ngành hàng 2 cấp (danh mục chuẩn B2C).
// Đổi brand thì tải lại sản phẩm (server action productsOf) và điền ngành của brand nếu brand đã khai.
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { CATEGORIES, categoryOf } from '@/lib/matching/categories';
import { productsOf } from './actions';

export type Variant = { sku: string; name: string | null; price: number | null };
export type ProductOpt = { id: string; name: string; sku: string | null; price: number | null; store: string; variants: Variant[] };
export type BrandOpt = { id: string; name: string; category: string | null };
const SHOW = 12; // số gợi ý hiện khi gõ tìm
const vnd = (n: number | null) => (n ? `${n.toLocaleString('vi-VN')} ₫` : '');

export function ProductPicker({ brands, brandId, productId, sku, initial, category, subCategory }: {
  brands: BrandOpt[]; brandId: string; productId: string; sku: string; initial: ProductOpt[]; category: string; subCategory: string;
}) {
  const [brand, setBrand] = useState(brandId);
  const [items, setItems] = useState(initial);
  const [pid, setPid] = useState(productId);
  const [code, setCode] = useState(sku);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [cat, setCat] = useState(categoryOf(category)?.name ?? category);
  const [sub, setSub] = useState(subCategory);
  const [pending, start] = useTransition();
  const changeBrand = (id: string) => {
    setBrand(id); setPid(''); setCode(''); setQ('');
    const c = categoryOf(brands.find((b) => b.id === id)?.category);
    if (c) { setCat(c.name); setSub(''); }
    start(async () => setItems(id ? await productsOf(id) : []));
  };
  const picked = items.find((p) => p.id === pid);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const match = words.length ? items.filter((p) => words.every((w) => `${p.name} ${p.sku ?? ''} ${p.variants.map((v) => v.sku).join(' ')}`.toLowerCase().includes(w))) : items;
  const choose = (p: ProductOpt) => { setPid(p.id); setCode(p.variants.length === 1 ? p.variants[0].sku : p.sku ?? ''); setQ(''); setOpen(false); };
  const c1 = CATEGORIES.find((c) => c.name === cat);
  return (
    <>
      <label className="block">
        <span className="label">Brand</span>
        <select name="brandId" value={brand} onChange={(e) => changeBrand(e.target.value)} className="input">
          <option value="">— Chọn brand —</option>
          {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
      </label>

      <div className="relative">
        <span className="label">Sản phẩm</span>
        <input type="hidden" name="productId" value={pid} />
        <input
          type="search" value={open ? q : picked ? picked.name : q} disabled={!brand || pending}
          onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} onChange={(e) => { setQ(e.target.value); setOpen(true); }}
          placeholder={!brand ? 'Chọn brand trước' : pending ? 'Đang tải sản phẩm…' : items.length ? `Gõ tên hoặc SKU để tìm trong ${items.length} sản phẩm` : 'Brand chưa có sản phẩm'}
          aria-label="Tìm sản phẩm" className="input"
        />
        {open && brand && !pending && items.length > 0 && (
          <ul role="listbox" className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-md border border-line-strong bg-surface py-1 text-[13px] shadow-lg">
            {match.slice(0, SHOW).map((p) => (
              <li key={p.id} role="option" aria-selected={p.id === pid}>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => choose(p)} className={`block w-full px-3 py-1.5 text-left hover:bg-accent-soft ${p.id === pid ? 'bg-accent-soft' : ''}`}>
                  <span className="block truncate">{p.name}</span>
                  <span className="block text-2xs text-ink-3">{[p.store, p.sku && `SKU ${p.sku}`, p.variants.length > 1 && `${p.variants.length} SKU`, vnd(p.price)].filter(Boolean).join(' · ')}</span>
                </button>
              </li>
            ))}
            {!match.length && <li className="px-3 py-2 text-ink-3">Không có sản phẩm khớp "{q}"</li>}
            {match.length > SHOW && <li className="px-3 py-1 text-2xs text-ink-3">{match.length - SHOW} sản phẩm nữa: gõ thêm để thu hẹp</li>}
          </ul>
        )}
        <span className="mt-1 block text-xs text-ink-3">
          {brand && !pending && !items.length
            ? <>Brand này chưa có sản phẩm. <Link href={`/catalog/${brand}`} className="link">Thêm ở Danh mục</Link></>
            : 'Nguồn: danh mục shop TikTok / Shopee của brand (DWH, cập nhật 6 giờ một lần) và sản phẩm thêm tay ở Danh mục.'}
        </span>
      </div>

      <label className="block">
        <span className="label">Mã SKU (hàng hoá)</span>
        {picked?.variants.length ? (
          <select name="sku" value={code} onChange={(e) => setCode(e.target.value)} className="input">
            <option value="">— Chọn SKU —</option>
            {picked.variants.map((v) => <option key={v.sku} value={v.sku}>{[v.sku, v.name, vnd(v.price)].filter(Boolean).join(' · ')}</option>)}
          </select>
        ) : <input name="sku" value={code} onChange={(e) => setCode(e.target.value)} placeholder={picked ? 'Sản phẩm chưa có SKU, nhập tay' : 'Chọn sản phẩm trước'} className="input" />}
        <span className="mt-1 block text-xs text-ink-3">Một sản phẩm có thể có nhiều hàng hoá, mỗi hàng hoá một SKU.</span>
      </label>

      <div className="relative">
        <span className="label">Ngành hàng</span>
        <input type="hidden" name="category" value={c1?.dwh ?? cat} />
        <input type="hidden" name="subCategory" value={sub} />
        <details className="group">
          <summary className="input flex cursor-pointer list-none items-center justify-between">
            <span className={cat ? '' : 'text-ink-3'}>{cat ? `${cat}${sub ? ` › ${sub}` : ''}` : '— Chọn ngành —'}</span><span aria-hidden className="text-ink-3">▾</span>
          </summary>
          <CategoryMenu cat={cat} sub={sub} pick={(a, b) => { setCat(a); setSub(b); }} />
        </details>
        <span className="mt-1 block text-xs text-ink-3">
          Danh mục chuẩn B2C. {cat ? 'Ngành cấp 1 dùng để chấm "Niche & ngành" và lọc KOC bán đúng ngành.' : 'Chưa chọn ngành thì không chấm được "Niche & ngành".'}
          {brand && cat && !brands.find((b) => b.id === brand)?.category ? ' Brand chưa khai ngành: lưu đợt sẽ ghi ngành này vào Danh mục.' : ''}
        </span>
      </div>
    </>
  );
}

/** Menu ngành 2 cấp: rê chuột (hoặc bấm) vào ngành cấp 1 → hiện ngành cấp 2 bên phải. Bấm để chọn; "Cả ngành" chọn cấp 1. */
function CategoryMenu({ cat, sub, pick }: { cat: string; sub: string; pick: (cat: string, sub: string) => void }) {
  const [hover, setHover] = useState(cat || CATEGORIES[0].name);
  const close = (e: React.MouseEvent) => (e.currentTarget.closest('details') as HTMLDetailsElement | null)?.removeAttribute('open');
  const h = CATEGORIES.find((c) => c.name === hover) ?? CATEGORIES[0];
  return (
    <div className="absolute right-0 z-20 mt-1 grid w-[34rem] max-w-[90vw] grid-cols-2 overflow-hidden rounded-md border border-line-strong bg-surface text-[13px] shadow-lg">
      <ul className="max-h-80 overflow-auto border-r border-line py-1">
        {CATEGORIES.map((c) => (
          <li key={c.id}>
            <button type="button" onMouseEnter={() => setHover(c.name)} onFocus={() => setHover(c.name)} onClick={() => setHover(c.name)}
              className={`flex w-full items-center justify-between px-3 py-1.5 text-left ${c.name === hover ? 'bg-accent-soft text-accent' : 'hover:bg-canvas'} ${c.name === cat ? 'font-semibold' : ''}`}>
              {c.name}{c.subs.length > 0 && <span aria-hidden className="text-ink-3">›</span>}
            </button>
          </li>
        ))}
      </ul>
      <ul className="max-h-80 overflow-auto py-1">
        <li><button type="button" onClick={(e) => { pick(h.name, ''); close(e); }} className={`w-full px-3 py-1.5 text-left font-medium hover:bg-canvas ${h.name === cat && !sub ? 'text-accent' : ''}`}>Cả ngành {h.name}</button></li>
        {h.subs.map((s) => (
          <li key={s}><button type="button" onClick={(e) => { pick(h.name, s); close(e); }} className={`w-full px-3 py-1.5 text-left hover:bg-canvas ${h.name === cat && s === sub ? 'font-semibold text-accent' : ''}`}>{s}</button></li>
        ))}
      </ul>
    </div>
  );
}
