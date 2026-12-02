'use client';
// Phần 1 của form đợt: Brand → Sản phẩm (ô tìm có gợi ý, nguồn ghi rõ) → mã SKU → Ngành hàng 2 cấp, chọn được nhiều (danh mục chuẩn B2C).
// Đổi brand thì tải lại sản phẩm (server action productsOf) và điền ngành của brand nếu brand đã khai.
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { CATEGORIES, categoryLabel, categoryOf, joinCats, splitCats, type Category } from '@/lib/matching/categories';
import { productsOf } from './actions';
import { Tip } from './Tip';

export type Variant = { sku: string; name: string | null; price: number | null };
export type ProductOpt = { id: string; name: string; sku: string | null; price: number | null; store: string; variants: Variant[] };
export type BrandOpt = { id: string; name: string; category: string | null };
const SHOW = 12; // số gợi ý hiện khi gõ tìm
const inp = 'input h-8 text-[13px]';
const lab = 'mb-0.5 flex items-center text-xs font-medium text-ink-3';
const vnd = (n: number | null) => (n ? `${n.toLocaleString('vi-VN')} ₫` : '');

export function ProductPicker({ brands, brandId, productId, sku, initial, category, subCategory, skuAside }: {
  brands: BrandOpt[]; brandId: string; productId: string; sku: string; initial: ProductOpt[]; category: string; subCategory: string;
  skuAside?: React.ReactNode; // ô đặt cạnh ô SKU (giá bán trong đợt) cho gọn
}) {
  const [brand, setBrand] = useState(brandId);
  const [items, setItems] = useState(initial);
  const [pid, setPid] = useState(productId);
  const [code, setCode] = useState(sku);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const b2c = (s: string | null | undefined) => splitCats(s).map((n) => categoryOf(n)?.name ?? n);
  const [cats, setCats] = useState(() => b2c(category));
  const [subs, setSubs] = useState(() => splitCats(subCategory));
  const [pending, start] = useTransition();
  const changeBrand = (id: string) => {
    setBrand(id); setPid(''); setCode(''); setQ('');
    const bc = b2c(brands.find((b) => b.id === id)?.category);
    if (bc.length) { setCats(bc); setSubs([]); }
    start(async () => setItems(id ? await productsOf(id) : []));
  };
  const picked = items.find((p) => p.id === pid);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const match = words.length ? items.filter((p) => words.every((w) => `${p.name} ${p.sku ?? ''} ${p.variants.map((v) => v.sku).join(' ')}`.toLowerCase().includes(w))) : items;
  const choose = (p: ProductOpt) => { setPid(p.id); setCode(p.variants.length === 1 ? p.variants[0].sku : p.sku ?? ''); setQ(''); setOpen(false); };
  const label = categoryLabel(joinCats(cats), joinCats(subs));
  const wh = [...new Set(cats.flatMap((n) => categoryOf(n)?.dwh ?? []))];
  return (
    <>
      <label className="block">
        <span className={lab}>Brand</span>
        <select name="brandId" value={brand} onChange={(e) => changeBrand(e.target.value)} className={inp}>
          <option value="">— Chọn brand —</option>
          {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
      </label>

      <div className="relative">
        <span className={lab}>Sản phẩm<Tip text="Nguồn: danh mục shop TikTok / Shopee của brand (DWH, cập nhật 6 giờ một lần) và sản phẩm thêm tay ở Danh mục." /></span>
        <input type="hidden" name="productId" value={pid} />
        <input
          type="search" value={open ? q : picked ? picked.name : q} disabled={!brand || pending}
          onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} onChange={(e) => { setQ(e.target.value); setOpen(true); }}
          placeholder={!brand ? 'Chọn brand trước' : pending ? 'Đang tải sản phẩm…' : items.length ? `Gõ tên hoặc SKU để tìm trong ${items.length} sản phẩm` : 'Brand chưa có sản phẩm'}
          aria-label="Tìm sản phẩm" className={inp}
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
        {brand && !pending && !items.length && <span className="mt-1 block text-xs text-ink-3">Brand này chưa có sản phẩm. <Link href={`/catalog/${brand}`} className="link">Thêm ở Danh mục</Link></span>}
      </div>

      <div className={skuAside ? 'grid grid-cols-2 gap-3' : ''}>
      <label className="block min-w-0">
        <span className={lab}>Mã SKU (hàng hoá)<Tip text="Một sản phẩm có thể có nhiều hàng hoá, mỗi hàng hoá một SKU." /></span>
        {picked?.variants.length ? (
          <select name="sku" value={code} onChange={(e) => setCode(e.target.value)} className={inp}>
            <option value="">— Chọn SKU —</option>
            {picked.variants.map((v) => <option key={v.sku} value={v.sku}>{[v.sku, v.name, vnd(v.price)].filter(Boolean).join(' · ')}</option>)}
          </select>
        ) : <input name="sku" value={code} onChange={(e) => setCode(e.target.value)} placeholder={picked ? 'Chưa có SKU, nhập tay' : 'Chọn sản phẩm trước'} className={inp} />}
      </label>
      {skuAside}
      </div>

      <div className="relative">
        <span className={lab}>Ngành hàng</span>
        <input type="hidden" name="category" value={joinCats(cats)} />
        <input type="hidden" name="subCategory" value={joinCats(subs)} />
        <details className="group">
          <summary className="input flex h-auto min-h-8 cursor-pointer list-none items-center justify-between gap-2 py-1 text-[13px]">
            <span className={label ? '' : 'text-ink-3'}>{label || '— Chọn ngành (chọn được nhiều) —'}</span><span aria-hidden className="text-ink-3">▾</span>
          </summary>
          <CategoryMenu cats={cats} subs={subs} set={(c, s) => { setCats(c); setSubs(s); }} />
        </details>
        <span className="mt-1 block text-xs text-ink-3">
          {wh.length
            ? <>Lọc KOC trong kho theo: <span className="text-ink-2">{wh.join(', ')}</span><Tip text="Kho dữ liệu chỉ có ngành cấp 1 (tên TikTok và Shopee): chọn ngành con thì vẫn lọc theo cả ngành cấp 1 chứa nó. Nhiều ngành thì cộng tỷ trọng GMV các ngành." /></>
            : <span className="text-warning">Chưa chọn ngành: không lọc KOC theo ngành, không chấm được &quot;Niche &amp; ngành&quot;.</span>}
          {brand && cats.length > 0 && !brands.find((b) => b.id === brand)?.category ? ' Brand chưa khai ngành: lưu đợt sẽ ghi ngành này vào Danh mục.' : ''}
        </span>
      </div>
    </>
  );
}

// Ngành kho dữ liệu chưa có số (dwh rỗng) không cho chọn: chọn vào cũng không lọc được KOC.
const PICKABLE = CATEGORIES.filter((c) => c.dwh.length);

/** Menu ngành 2 cấp, chọn nhiều: rê chuột (hoặc bấm) vào ngành cấp 1 → bên phải tích "Cả ngành" hoặc từng ngành con. */
function CategoryMenu({ cats, subs, set }: { cats: string[]; subs: string[]; set: (cats: string[], subs: string[]) => void }) {
  const [hover, setHover] = useState(cats[0] ?? PICKABLE[0].name);
  const h = PICKABLE.find((c) => c.name === hover) ?? PICKABLE[0];
  const mine = (c: Category) => subs.filter((x) => c.subs.includes(x));
  const on = (c: Category) => cats.includes(c.name);
  // Cả ngành: bật = có ngành, không ngành con nào; tắt = bỏ ngành và ngành con của nó.
  const toggleAll = (c: Category) => {
    const rest = subs.filter((x) => !c.subs.includes(x));
    set(on(c) && !mine(c).length ? cats.filter((x) => x !== c.name) : on(c) ? cats : [...cats, c.name], rest);
  };
  // Ngành con: bật thì thêm cả ngành cấp 1 (kho lọc theo cấp 1); bỏ ngành con cuối cùng thì bỏ luôn ngành cấp 1.
  const toggleSub = (c: Category, s: string) => {
    if (on(c) && subs.includes(s)) {
      const left = subs.filter((x) => x !== s);
      set(left.some((x) => c.subs.includes(x)) ? cats : cats.filter((x) => x !== c.name), left);
    } else set(on(c) ? cats : [...cats, c.name], [...subs.filter((x) => x !== s), s]);
  };
  const close = (e: React.MouseEvent) => (e.currentTarget.closest('details') as HTMLDetailsElement | null)?.removeAttribute('open');
  const box = 'size-3.5 shrink-0 accent-accent';
  return (
    <div className="absolute left-0 z-20 mt-1 w-[36rem] max-w-[90vw] overflow-hidden rounded-md border border-line-strong bg-surface text-[13px] shadow-lg">
      <div className="grid grid-cols-2">
        <ul className="max-h-80 overflow-auto border-r border-line py-1">
          {PICKABLE.map((c) => (
            <li key={c.id}>
              <button type="button" onMouseEnter={() => setHover(c.name)} onFocus={() => setHover(c.name)} onClick={() => setHover(c.name)}
                className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left ${c.name === hover ? 'bg-accent-soft text-accent' : 'hover:bg-canvas'} ${on(c) ? 'font-semibold' : ''}`}>
                <span>{on(c) && <span aria-label="đã chọn">✓ </span>}{c.name}</span>
                <span aria-hidden className="text-ink-3">{on(c) && mine(c).length ? mine(c).length : '›'}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="max-h-80 overflow-auto py-1">
          <p className="px-3 pb-1 pt-0.5 text-2xs text-ink-3">Trong kho: {h.dwh.join(', ')}</p>
          <label className="flex cursor-pointer items-center gap-2 px-3 py-1.5 font-medium hover:bg-canvas">
            <input type="checkbox" className={box} checked={on(h) && !mine(h).length} onChange={() => toggleAll(h)} />Cả ngành {h.name}
          </label>
          {h.subs.map((s) => (
            <label key={s} className="flex cursor-pointer items-center gap-2 px-3 py-1.5 hover:bg-canvas">
              <input type="checkbox" className={box} checked={on(h) && subs.includes(s)} onChange={() => toggleSub(h, s)} />{s}
            </label>
          ))}
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-line px-3 py-2">
        <span className="text-xs text-ink-3">{cats.length ? `Đã chọn ${cats.length} ngành` : 'Chưa chọn ngành'}</span>
        <span className="flex gap-2">
          {cats.length > 0 && <button type="button" onClick={() => set([], [])} className="btn h-7 px-2.5 text-xs">Bỏ chọn hết</button>}
          <button type="button" onClick={close} className="btn btn-primary h-7 px-3 text-xs">Xong</button>
        </span>
      </div>
    </div>
  );
}
