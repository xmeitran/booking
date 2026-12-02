// Bộ lọc danh sách KOC của một đợt (bước 2–7): mọi số liệu đang có của ứng viên (data.metrics: kho → Lark → Booker nhập),
// hồ sơ KOC và trạng thái. Một chỗ định nghĩa cho cả SQL, nhãn đang bật và giao diện; tham số nằm trên URL để giữ khi chuyển trang.
import Link from 'next/link';
import { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { fmtNum } from '@/lib/format';
import { KL_LEVELS, koLabel, parseSlots, STAGE_ORDER, STAGES } from '@/lib/matching/spec';

export const FILTER_KEYS = [
  'q', 'stage', 'code', 'src', 'sort', 'fmin', 'fmax', 'vmin', 'ermin', 'gmv', 'ecv', 'ecvmin', 'ctrmin', 'crmin', 'cat', 'female', 'age', 'agemin', 'loc',
  'kl', 'niche', 'booked', 'kw', 'done', 'smin', 'warn', 'like', 'all',
] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];
export type Filters = Partial<Record<FilterKey, string>>;

const m = (k: string) => Prisma.sql`(data->'metrics'->>${k})::float`;
const num = (v?: string) => { const n = Number(v); return v && Number.isFinite(n) && n >= 0 ? n : null; };
const GMV: Record<string, [number | null, number | null, string]> = {
  none: [null, null, 'Chưa bán'], lt10: [0, 10e6, 'Dưới 10 tr'], '10-100': [10e6, 100e6, '10–100 tr'], '100-1000': [100e6, 1e9, '100 tr – 1 tỷ'], gte1000: [1e9, null, 'Từ 1 tỷ'],
};
const age = (k: string) => Prisma.sql`coalesce((data->'metrics'->'ages'->>${k})::float, 0)`;
const AGE: Record<string, [Prisma.Sql, string]> = {
  '18-24': [age('18-24'), '18–24'], '25-34': [age('25-34'), '25–34'], '18-34': [Prisma.sql`${age('18-24')} + ${age('25-34')}`, '18–34'],
  '35+': [Prisma.sql`${age('35-44')} + ${age('45-54')} + ${age('55+')}`, 'từ 35'],
};
export const SORTS: [string, string][] = [
  ['', 'Điểm cao trước'], ['followers', 'Follower nhiều trước'], ['views', 'View cao trước'], ['gmv', 'GMV cao trước'], ['er', 'Tương tác cao trước'],
  ['female', '% nữ cao trước'], ['ctr', 'CTR cao trước'], ['cr', 'CR cao trước'], ['like', 'Giống KOC brand chỉ định'], ['price', 'Giá thấp trước'], ['fit', 'Tone khớp brand trước'],
];

/** Điều kiện SQL của bộ lọc (thêm vào điều kiện đợt). KOC chưa có số liệu nào đó thì không hiện khi lọc theo số đó. */
export function filterSql(f: Filters): Prisma.Sql[] {
  const c: Prisma.Sql[] = [];
  const q = f.q?.trim().replace(/^@/, '').toLowerCase();
  if (q) c.push(Prisma.sql`handle like ${`%${q}%`}`);
  if (f.stage && f.stage in STAGES) c.push(Prisma.sql`stage = ${f.stage}`);
  if (f.code) {
    const code = JSON.stringify([{ code: f.code }]);
    c.push(Prisma.sql`(knockouts @> ${code}::jsonb or (stage = 'OUT' and flags @> ${code}::jsonb) or "rejectCode" = ${f.code})`);
  }
  if (f.src === 'kho') c.push(Prisma.sql`"kocId" is null`);
  else if (f.src === 'danhba') c.push(Prisma.sql`"kocId" is not null`);
  if (num(f.fmin) != null) c.push(Prisma.sql`${m('followers')} >= ${num(f.fmin)}`);
  if (num(f.fmax) != null) c.push(Prisma.sql`${m('followers')} < ${num(f.fmax)}`);
  if (num(f.vmin) != null) c.push(Prisma.sql`${m('medianViews')} >= ${num(f.vmin)}`);
  if (num(f.ermin) != null) c.push(Prisma.sql`${m('er')} >= ${num(f.ermin)! / 100}`);
  const g = f.gmv && GMV[f.gmv];
  if (g) c.push(f.gmv === 'none' ? Prisma.sql`coalesce(${m('gmv')}, 0) = 0` : Prisma.sql`${m('gmv')} > 0 and ${m('gmv')} >= ${g[0] ?? 0} and (${g[1]}::float is null or ${m('gmv')} < ${g[1]})`);
  if (f.ecv === 'yes') c.push(Prisma.sql`${m('ecVideos')} > 0`);
  if (num(f.ecvmin) != null) c.push(Prisma.sql`${m('ecViews')} >= ${num(f.ecvmin)}`);
  if (num(f.ctrmin) != null) c.push(Prisma.sql`${m('ctr')} >= ${num(f.ctrmin)! / 100}`);
  if (num(f.crmin) != null) c.push(Prisma.sql`${m('cr')} >= ${num(f.crmin)! / 100}`);
  if (num(f.like) != null) c.push(Prisma.sql`(data->'like'->>'v')::int >= ${num(f.like)}`);
  if (f.cat) c.push(Prisma.sql`data->'metrics'->'categories'->0->>'name' = ${f.cat}`);
  if (num(f.female) != null) c.push(Prisma.sql`${m('female')} >= ${num(f.female)! / 100}`);
  if (f.age && AGE[f.age]) c.push(Prisma.sql`jsonb_typeof(data->'metrics'->'ages') = 'object' and ${AGE[f.age][0]} >= ${(num(f.agemin) ?? 50) / 100}`);
  if (f.loc) c.push(Prisma.sql`data->'metrics'->'locations'->0->>'name' = ${f.loc}`);
  if (f.kl === 'none') c.push(Prisma.sql`kl is null`);
  else if (f.kl) c.push(Prisma.sql`kl = ${f.kl}`);
  if (f.niche) c.push(Prisma.sql`data->>'niche' = ${f.niche}`);
  if (f.booked === 'yes') c.push(Prisma.sql`coalesce((data->>'bookings')::int, 0) > 0`);
  else if (f.booked === 'no') c.push(Prisma.sql`coalesce((data->>'bookings')::int, 0) = 0`);
  if (f.kw === 'yes') c.push(Prisma.sql`jsonb_array_length(coalesce(data->'kwHits', '[]'::jsonb)) > 0`);
  if (f.done === 'yes') c.push(Prisma.sql`(score->>'complete')::boolean is true`);
  else if (f.done === 'no') c.push(Prisma.sql`coalesce((score->>'complete')::boolean, false) = false`);
  if (num(f.smin) != null) c.push(Prisma.sql`total >= ${num(f.smin)}`);
  if (f.warn === 'yes') c.push(Prisma.sql`(flags @> '[{"code":"K4"}]'::jsonb or flags @> '[{"code":"K8"}]'::jsonb)`);
  return c;
}

/** Thứ tự phụ (sau thứ tự trạng thái): theo lựa chọn "Xếp theo". */
export function orderSql(sort?: string): Prisma.Sql {
  switch (sort) {
    case 'followers': return Prisma.sql`${m('followers')} desc nulls last,`;
    case 'views': return Prisma.sql`${m('medianViews')} desc nulls last,`;
    case 'gmv': return Prisma.sql`${m('gmv')} desc nulls last,`;
    case 'er': return Prisma.sql`${m('er')} desc nulls last,`;
    case 'female': return Prisma.sql`${m('female')} desc nulls last,`;
    case 'ctr': return Prisma.sql`${m('ctr')} desc nulls last,`;
    case 'cr': return Prisma.sql`${m('cr')} desc nulls last,`;
    case 'like': return Prisma.sql`(data->'like'->>'v')::int desc nulls last,`;
    case 'price': return Prisma.sql`(data->>'price')::float asc nulls last,`;
    case 'fit': return Prisma.sql`(manual->'A3'->>'score')::int desc nulls last,`;
    default: return Prisma.empty;
  }
}

/** Nhãn ngắn của từng bộ lọc đang bật (bấm để bỏ). */
function activeLabels(f: Filters): [FilterKey[], string][] {
  const out: [FilterKey[], string][] = [];
  const short = (n: number) => (n >= 1e6 ? `${fmtNum(n / 1e6)}M` : n >= 1e3 ? `${fmtNum(n / 1e3)}K` : fmtNum(n));
  if (f.q) out.push([['q'], `ID có "${f.q}"`]);
  if (f.fmin || f.fmax) out.push([['fmin', 'fmax'], `Follower ${f.fmin ? short(+f.fmin) : '0'}–${f.fmax ? short(+f.fmax) : '∞'}`]);
  if (f.vmin) out.push([['vmin'], `View từ ${short(+f.vmin)}`]);
  if (f.ermin) out.push([['ermin'], `Tương tác từ ${f.ermin}%`]);
  if (f.gmv && GMV[f.gmv]) out.push([['gmv'], `GMV ${GMV[f.gmv][2]}`]);
  if (f.ecv) out.push([['ecv'], 'Có video gắn giỏ']);
  if (f.ecvmin) out.push([['ecvmin'], `View video gắn giỏ từ ${short(+f.ecvmin)}`]);
  if (f.ctrmin) out.push([['ctrmin'], `CTR từ ${f.ctrmin}%`]);
  if (f.crmin) out.push([['crmin'], `CR từ ${f.crmin}%`]);
  if (f.like) out.push([['like'], `Giống KOC chỉ định từ ${f.like}%`]);
  if (f.cat) out.push([['cat'], `Ngành: ${f.cat}`]);
  if (f.female) out.push([['female'], `Nữ từ ${f.female}%`]);
  if (f.age && AGE[f.age]) out.push([['age', 'agemin'], `Tuổi ${AGE[f.age][1]} ≥ ${f.agemin ?? 50}%`]);
  if (f.loc) out.push([['loc'], `Tỉnh: ${f.loc}`]);
  if (f.kl) out.push([['kl'], f.kl === 'none' ? 'Chưa có KL' : f.kl]);
  if (f.niche) out.push([['niche'], `Tệp: ${f.niche}`]);
  if (f.src) out.push([['src'], f.src === 'kho' ? 'Ngoài Danh bạ' : 'Trong Danh bạ']);
  if (f.booked) out.push([['booked'], f.booked === 'yes' ? 'Đã book với UpBase' : 'Chưa book với UpBase']);
  if (f.kw) out.push([['kw'], 'Khớp từ khoá đợt']);
  if (f.done) out.push([['done'], f.done === 'yes' ? 'Đủ điểm' : 'Còn thiếu mục']);
  if (f.smin) out.push([['smin'], `Điểm từ ${f.smin}`]);
  if (f.warn) out.push([['warn'], 'Có cảnh báo nội dung']);
  if (f.stage) out.push([['stage'], STAGES[f.stage as keyof typeof STAGES] ?? f.stage]);
  if (f.code) out.push([['code'], `Lý do: ${koLabel(f.code)}`]);
  return out;
}

/** Link giữ nguyên bộ lọc hiện tại, đổi vài tham số (về trang 1). */
export function hrefWith(f: Filters, step: number, patch: Filters) {
  const p = new URLSearchParams([['step', String(step)]]);
  for (const k of FILTER_KEYS) { const v = k in patch ? patch[k] : f[k]; if (v) p.set(k, v); }
  return `?${p}`;
}

type Opt = { v: string; n: number };
/** Lựa chọn có trong đợt (ngành bán chính, tỉnh, tệp kênh, cấp KL, lý do loại) kèm số KOC, và độ phủ số liệu. */
async function poolFacts(briefId: string) {
  const [opts, cov, target] = await Promise.all([
    // Một lượt đọc: cột data (JSON lớn) chỉ giải nén một lần mỗi dòng (CTE materialized), các nhóm đếm bằng grouping sets.
    // Trước đây 5 câu union + 1 câu độ phủ giải nén data ~13 lần mỗi dòng (~0,9 s với đợt 8 nghìn KOC).
    db.$queryRaw<{ k: string; v: string; n: number }[]>`
      with c as materialized (select data->'metrics' m, data->>'niche' niche, kl, stage, "rejectCode", knockouts->0->>'code' ko from "MatchCandidate" where "briefId" = ${briefId}),
      g as (select m->'categories'->0->>'name' cat, m->'locations'->0->>'name' loc, niche, coalesce(kl, 'none') klv,
              case when stage in ('KO', 'OUT', 'REJECTED') then coalesce("rejectCode", ko, case when stage = 'OUT' then 'POOL' end) end code from c)
      select k, v, n from (
        select case when grouping(cat) = 0 then 'cat' when grouping(loc) = 0 then 'loc' when grouping(niche) = 0 then 'niche' when grouping(klv) = 0 then 'kl' else 'code' end k,
          coalesce(cat, loc, niche, klv, code) v, count(*)::int n
        from g group by grouping sets ((cat), (loc), (niche), (klv), (code))
      ) x where v is not null and v <> '' order by n desc`,
    db.$queryRaw<{ n: number; fol: number; view: number; er: number; gmv: number; aud: number; cat: number; price: number; ctr: number }[]>`
      with c as materialized (select data->'metrics' m, data->>'price' price from "MatchCandidate" where "briefId" = ${briefId})
      select count(*)::int n,
        count(*) filter (where m->>'followers' is not null)::int fol, count(*) filter (where m->>'medianViews' is not null)::int view,
        count(*) filter (where m->>'er' is not null)::int er, count(*) filter (where (m->>'gmv')::float > 0)::int gmv,
        count(*) filter (where jsonb_typeof(m->'ages') = 'object' or m->>'female' is not null)::int aud,
        count(*) filter (where jsonb_typeof(m->'categories') = 'array')::int cat, count(*) filter (where price is not null)::int price,
        count(*) filter (where m->>'ctr' is not null)::int ctr
      from c`,
    db.matchBrief.findUnique({ where: { id: briefId }, select: { ctrTarget: true, crTarget: true, includeHandles: true, slots: true } }),
  ]);
  const by = (k: string): Opt[] => opts.filter((o) => o.k === k).slice(0, 40).map(({ v, n }) => ({ v, n }));
  return { cat: by('cat'), loc: by('loc'), niche: by('niche'), kl: by('kl'), code: by('code'), cov: cov[0], target };
}

function Chip({ href, on, n, title, children }: { href: string; on: boolean; n?: number; title?: string; children: React.ReactNode }) {
  return (
    <Link href={href} scroll={false} title={title} className={`inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-xs whitespace-nowrap ${on ? 'border-accent bg-accent text-surface' : 'border-line bg-surface text-ink-2 hover:border-accent'}`}>
      {children}{n != null && <span className={on ? 'text-surface/80' : 'text-ink-3'}>{fmtNum(n)}</span>}
    </Link>
  );
}
function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 py-1">
      <span className={`w-32 shrink-0 text-xs text-ink-3 ${hint ? 'cursor-help' : ''}`} title={hint}>{label}{hint ? '\u00a0ⓘ' : ''}</span>
      {children}
    </div>
  );
}
/** Chọn một giá trị trong danh sách dài (ngành, tỉnh, tệp kênh): form GET giữ các bộ lọc khác. */
function Pick({ f, step, k, opts, all }: { f: Filters; step: number; k: FilterKey; opts: Opt[]; all: string }) {
  return (
    <form className="flex items-center gap-1">
      <input type="hidden" name="step" value={step} />
      {FILTER_KEYS.filter((x) => x !== k && f[x]).map((x) => <input key={x} type="hidden" name={x} value={f[x]} />)}
      <select name={k} defaultValue={f[k] ?? ''} className="input h-7 w-56 text-xs" aria-label={all}>
        <option value="">{all}</option>
        {opts.map((o) => <option key={o.v} value={o.v}>{o.v} ({fmtNum(o.n)})</option>)}
      </select>
      <button className="btn h-7 px-2 text-xs">Lọc</button>
    </form>
  );
}

const pct = (x: number, n: number) => (n ? `${Math.round((x / n) * 100)}%` : '—');

/**
 * Thanh lọc của danh sách: tìm ID + xếp theo + bộ lọc đang bật (bấm × để bỏ); "Bộ lọc" mở bảng đầy đủ chia 5 nhóm
 * (quy mô kênh, bán hàng, tệp follower, hồ sơ KOC, điểm & trạng thái), lựa chọn kèm số KOC; cuối là độ phủ số liệu của đợt.
 */
export async function FilterBar({ briefId, f, step }: { briefId: string; f: Filters; step: number }) {
  const facts = await poolFacts(briefId);
  const active = activeLabels(f);
  const h = (patch: Filters) => hrefWith(f, step, patch);
  const cov = facts.cov;
  // Mục tiêu CTR / CR của đợt (0..1) → tham số lọc dạng %.
  const asPct = (x: number | null | undefined) => (x ? String(+(x * 100).toFixed(2)) : null);
  const ctrT = asPct(facts.target?.ctrTarget), crT = asPct(facts.target?.crTarget);
  // Cấp đợt cần book (bước 1) tách khỏi cấp không cần: KOC cấp không cần đã bị bỏ ở bước 2 nhưng vẫn đếm trong danh sách.
  const klN = (k: string) => facts.kl.find((o) => o.v === k)?.n ?? 0;
  const slots = parseSlots(facts.target?.slots);
  const need = new Set(slots.map((s) => s.kl));
  const needN = (k: string) => slots.filter((s) => s.kl === k).reduce((x, s) => x + s.count, 0);
  const odd = facts.kl.map((o) => o.v).filter((v) => v !== 'none' && !(KL_LEVELS as readonly string[]).includes(v)); // VD "TAP UpAffiliate" ghi ở Lark
  const klNeed = need.size ? KL_LEVELS.filter((k) => need.has(k)) : [...KL_LEVELS.filter((k) => klN(k) > 0), ...odd];
  const klSkip = need.size ? [...KL_LEVELS.filter((k) => !need.has(k) && klN(k) > 0), ...odd] : [];
  return (
    <div className="mb-3 rounded-lg border border-line bg-canvas">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2">
        <form className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="step" value={step} />
          {FILTER_KEYS.filter((k) => k !== 'q' && k !== 'sort' && f[k]).map((k) => <input key={k} type="hidden" name={k} value={f[k]} />)}
          <input name="q" defaultValue={f.q ?? ''} placeholder="Tìm @ID kênh" aria-label="Tìm ID kênh" className="input h-8 w-40 text-[13px]" />
          <select name="sort" defaultValue={f.sort ?? ''} aria-label="Xếp theo" className="input h-8 w-48 text-[13px]">
            {SORTS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
          <button className="btn h-8 px-3 text-xs">Áp dụng</button>
        </form>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
          {active.map(([keys, label]) => (
            <Link key={label} href={h(Object.fromEntries(keys.map((k) => [k, ''])))} scroll={false} className="inline-flex h-7 items-center gap-1 rounded-md bg-accent-soft px-2 text-xs text-accent hover:bg-accent hover:text-surface" title="Bỏ bộ lọc này">
              {label} <span aria-hidden>×</span>
            </Link>
          ))}
          {active.length > 1 && <Link href={`?step=${step}${f.sort ? `&sort=${f.sort}` : ''}`} scroll={false} className="link ml-1 text-xs">Bỏ hết</Link>}
        </div>
      </div>
      <details className="border-t border-line">
        <summary className="cursor-pointer px-3 py-1.5 text-xs font-medium text-accent">Bộ lọc theo số liệu ({active.length ? `${active.length} đang bật` : 'chưa bật'})</summary>
        <div className="grid gap-x-6 px-3 pb-3 lg:grid-cols-2">
          <div>
            <h4 className="mt-2 text-xs font-semibold text-ink-2">Quy mô kênh</h4>
            <Field label="Follower">
              {([['', '', 'Mọi mức'], ['', '10000', 'Nano < 10K'], ['10000', '50000', 'Micro 10–50K'], ['50000', '200000', 'Mid 50–200K'], ['200000', '1000000', 'Macro 200K–1M'], ['1000000', '', 'Mega ≥ 1M']] as const).map(([lo, hi, label]) => (
                <Chip key={label} href={h({ fmin: lo, fmax: hi })} on={(f.fmin ?? '') === lo && (f.fmax ?? '') === hi}>{label}</Chip>
              ))}
              <form className="flex items-center gap-1">
                <input type="hidden" name="step" value={step} />
                {FILTER_KEYS.filter((k) => k !== 'fmin' && k !== 'fmax' && f[k]).map((k) => <input key={k} type="hidden" name={k} value={f[k]} />)}
                <input name="fmin" inputMode="numeric" defaultValue={f.fmin ?? ''} placeholder="từ" aria-label="Follower từ" className="input h-7 w-20 text-xs" />
                <span className="text-xs text-ink-3">–</span>
                <input name="fmax" inputMode="numeric" defaultValue={f.fmax ?? ''} placeholder="đến" aria-label="Follower đến" className="input h-7 w-20 text-xs" />
                <button className="btn h-7 px-2 text-xs">Lọc</button>
              </form>
            </Field>
            <Field label="View trung bình" hint="Lượt xem trung bình mỗi video">
              {[['', 'Mọi mức'], ['1000', 'Từ 1K'], ['5000', 'Từ 5K'], ['20000', 'Từ 20K'], ['100000', 'Từ 100K']].map(([v, label]) => <Chip key={label} href={h({ vmin: v })} on={(f.vmin ?? '') === v}>{label}</Chip>)}
            </Field>
            <Field label="Tỉ lệ tương tác" hint="(like + comment + share) ÷ view">
              {[['', 'Mọi mức'], ['2', 'Từ 2%'], ['4', 'Từ 4%'], ['6', 'Từ 6%'], ['8', 'Từ 8%']].map(([v, label]) => <Chip key={label} href={h({ ermin: v })} on={(f.ermin ?? '') === v}>{label}</Chip>)}
            </Field>

            <h4 className="mt-3 text-xs font-semibold text-ink-2">Bán hàng</h4>
            <Field label="GMV 30 ngày">
              <Chip href={h({ gmv: '' })} on={!f.gmv}>Mọi mức</Chip>
              {Object.entries(GMV).map(([k, [, , label]]) => <Chip key={k} href={h({ gmv: k })} on={f.gmv === k}>{label}</Chip>)}
            </Field>
            <Field label="Video gắn giỏ">
              <Chip href={h({ ecv: '' })} on={!f.ecv}>Tất cả</Chip><Chip href={h({ ecv: 'yes' })} on={f.ecv === 'yes'}>Có video gắn giỏ</Chip>
            </Field>
            <Field label="View video gắn giỏ" hint="Lượt xem trung bình video gắn sản phẩm, 30 ngày">
              {[['', 'Mọi mức'], ['1000', 'Từ 1K'], ['5000', 'Từ 5K'], ['20000', 'Từ 20K']].map(([v, label]) => <Chip key={label} href={h({ ecvmin: v })} on={(f.ecvmin ?? '') === v}>{label}</Chip>)}
            </Field>
            <Field label="CTR sản phẩm" hint="Click ÷ lượt hiển thị sản phẩm, trên video KOC gắn sản phẩm shop UpBase">
              {[['', 'Mọi mức'], ['3', 'Từ 3%'], ['4', 'Từ 4%'], ['6', 'Từ 6%']].map(([v, label]) => <Chip key={label} href={h({ ctrmin: v })} on={(f.ctrmin ?? '') === v}>{label}</Chip>)}
              {ctrT && <Chip href={h({ ctrmin: ctrT })} on={f.ctrmin === ctrT}>Đạt mục tiêu {ctrT}%</Chip>}
            </Field>
            <Field label="CR (đơn ÷ click)" hint="Đơn đặt ngay từ video ÷ click sản phẩm, trên video KOC gắn sản phẩm shop UpBase">
              {[['', 'Mọi mức'], ['1', 'Từ 1%'], ['2', 'Từ 2%'], ['3', 'Từ 3%']].map(([v, label]) => <Chip key={label} href={h({ crmin: v })} on={(f.crmin ?? '') === v}>{label}</Chip>)}
              {crT && <Chip href={h({ crmin: crT })} on={f.crmin === crT}>Đạt mục tiêu {crT}%</Chip>}
            </Field>
            <Field label="Ngành bán chính" hint="Ngành chiếm GMV nhiều nhất của kênh">
              <Pick f={f} step={step} k="cat" opts={facts.cat} all="Mọi ngành" />
            </Field>

            <h4 className="mt-3 text-xs font-semibold text-ink-2">Tệp follower</h4>
            <Field label="Follower nữ">
              {[['', 'Mọi tỉ lệ'], ['50', 'Từ 50%'], ['70', 'Từ 70%'], ['85', 'Từ 85%']].map(([v, label]) => <Chip key={label} href={h({ female: v })} on={(f.female ?? '') === v}>{label}</Chip>)}
            </Field>
            <Field label="Tuổi follower chính">
              {[['', 'Mọi độ tuổi'], ['18-24', '18–24'], ['25-34', '25–34'], ['18-34', '18–34'], ['35+', 'Từ 35']].map(([v, label]) => <Chip key={label} href={h({ age: v, agemin: v ? f.agemin ?? '50' : '' })} on={(f.age ?? '') === v}>{label}</Chip>)}
              {f.age && <><span className="ml-1 text-xs text-ink-3">chiếm từ</span>{['30', '50', '70'].map((x) => <Chip key={x} href={h({ agemin: x })} on={(f.agemin ?? '50') === x}>{x}%</Chip>)}</>}
            </Field>
            <Field label="Tỉnh nhiều follower nhất"><Pick f={f} step={step} k="loc" opts={facts.loc} all="Mọi tỉnh" /></Field>
          </div>

          <div>
            <h4 className="mt-2 text-xs font-semibold text-ink-2">Hồ sơ KOC</h4>
            <Field label="Cấp KOC (Lark)" hint="Cấp KL lấy từ cột KL của booking gần nhất của KOC trên Lark Base. Số trên nút = số KOC cấp đó trong danh sách đợt; &quot;cần&quot; = số KOC cần book ở bước 1.">
              <Chip href={h({ kl: '' })} on={!f.kl}>Mọi cấp</Chip>
              {klNeed.map((k) => (
                <Chip key={k} href={h({ kl: k })} on={f.kl === k} n={klN(k)} title={`${fmtNum(klN(k))} KOC cấp ${k} trong danh sách${needN(k) ? `, cần book ${needN(k)}` : ''}`}>
                  {k}{needN(k) ? <span className={f.kl === k ? 'text-surface/80' : 'text-ink-3'}>(cần {needN(k)})</span> : null}
                </Chip>
              ))}
              <Chip href={h({ kl: 'none' })} on={f.kl === 'none'} n={klN('none')} title="KOC ngoài Danh bạ (chỉ có trong kho dữ liệu) hoặc trong Danh bạ nhưng chưa có booking nào ghi KL trên Lark">Chưa có KL</Chip>
            </Field>
            {klSkip.length > 0 && (
              <Field label="Cấp không cần book" hint="Đợt không cần các cấp này: KOC đã bị bỏ (mục Không khớp yêu cầu), vẫn giữ trong danh sách và xếp cuối">
                {klSkip.map((k) => <Chip key={k} href={h({ kl: k })} on={f.kl === k} n={klN(k)}>{k}</Chip>)}
              </Field>
            )}
            <Field label="Tệp kênh"><Pick f={f} step={step} k="niche" opts={facts.niche} all="Mọi tệp kênh" /></Field>
            <Field label="Nguồn">
              {[['', 'Tất cả'], ['danhba', 'Trong Danh bạ'], ['kho', 'Ngoài Danh bạ']].map(([v, label]) => <Chip key={label} href={h({ src: v })} on={(f.src ?? '') === v}>{label}</Chip>)}
            </Field>
            {(facts.target?.includeHandles.length ?? 0) > 0 && (
              <Field label="Giống KOC chỉ định" hint="Độ giống KOC brand chỉ định: ngành bán, quy mô follower, % nữ, tỉ lệ tương tác">
                {[['', 'Tất cả'], ['60', 'Từ 60%'], ['70', 'Từ 70%'], ['80', 'Từ 80%']].map(([v, label]) => <Chip key={label} href={h({ like: v })} on={(f.like ?? '') === v}>{label}</Chip>)}
              </Field>
            )}
            <Field label="Với UpBase">
              {[['', 'Tất cả'], ['yes', 'Đã từng book'], ['no', 'Chưa từng book']].map(([v, label]) => <Chip key={label} href={h({ booked: v })} on={(f.booked ?? '') === v}>{label}</Chip>)}
              <Chip href={h({ kw: f.kw ? '' : 'yes' })} on={f.kw === 'yes'}>Khớp từ khoá đợt</Chip>
            </Field>

            <h4 className="mt-3 text-xs font-semibold text-ink-2">Điểm & trạng thái</h4>
            <Field label="Điểm phù hợp">
              {[['', 'Mọi mức'], ['50', 'Từ 50'], ['65', 'Từ 65'], ['80', 'Từ 80']].map(([v, label]) => <Chip key={label} href={h({ smin: v })} on={(f.smin ?? '') === v}>{label}</Chip>)}
              <span className="mx-1 text-ink-3">·</span>
              {[['', 'Tất cả'], ['yes', 'Đủ điểm'], ['no', 'Còn thiếu mục']].map(([v, label]) => <Chip key={label} href={h({ done: v })} on={(f.done ?? '') === v}>{label}</Chip>)}
            </Field>
            <Field label="Nội dung">
              <Chip href={h({ warn: '' })} on={!f.warn}>Tất cả</Chip><Chip href={h({ warn: 'yes' })} on={f.warn === 'yes'}>Có cảnh báo (từ cấm, đối thủ)</Chip>
            </Field>
            <Field label="Trạng thái">
              <Chip href={h({ stage: '' })} on={!f.stage}>Tất cả</Chip>
              {STAGE_ORDER.map((st) => <Chip key={st} href={h({ stage: st })} on={f.stage === st}>{STAGES[st]}</Chip>)}
            </Field>
            {facts.code.length > 0 && (
              <Field label="Lý do bị loại">
                <Chip href={h({ code: '' })} on={!f.code}>Tất cả</Chip>
                {facts.code.slice(0, 10).map((o) => <Chip key={o.v} href={h({ code: o.v, stage: '' })} on={f.code === o.v} n={o.n}>{koLabel(o.v)}</Chip>)}
              </Field>
            )}
          </div>
        </div>
        <p className="border-t border-line px-3 py-2 text-2xs text-ink-3">
          Số liệu có trong {fmtNum(cov.n)} KOC của đợt: follower {pct(cov.fol, cov.n)} · view {pct(cov.view, cov.n)} · tương tác {pct(cov.er, cov.n)} · có bán hàng {pct(cov.gmv, cov.n)} ·
          {' '}chân dung follower {pct(cov.aud, cov.n)} · ngành {pct(cov.cat, cov.n)} · giá {pct(cov.price, cov.n)} · CTR/CR {pct(cov.ctr, cov.n)}. Lọc theo số nào thì KOC chưa có số đó không hiện.
        </p>
      </details>
    </div>
  );
}
