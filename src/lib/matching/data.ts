// Nạp dữ liệu cho Creator matching: bối cảnh đợt (Khối 1–4, benchmark) và hồ sơ ứng viên (số liệu + lịch sử với UpBase).
// Nguồn số liệu creator: kho dữ liệu (WarehouseCreator) nếu có, không thì số TikTok Shop đã lưu ở Danh bạ.
// Lịch sử: booking đồng bộ từ Lark (bảng Booking, giữ nguyên), job trong app, rating sao, đánh giá kênh, kết quả sau air.
import type { Koc, MatchBrief, Prisma, Product, Brand, WarehouseCreator } from '@prisma/client';
import { db } from '../db';
import { brandKey } from '../booking/listing';
import { profileInsights, USD_VND } from '../koc/kocInsights';
import type { Benchmark, Context, History, MetricField, Metrics, MetricSrc, PastBooking, Share, Subject, Video } from './engine';
import { CHANNEL_PLATFORMS, CHANNELS, KL_LEVELS, parseNeeds, parseRules, parseSlots, SELL_MIN, type Channel, type Slot, type BrandRules, type KocMetrics, type MetricKey, type Outcome } from './spec';
import { dwhNames } from './categories';

// ponytail: pool từ kho giới hạn theo GMV / follower sau khi lọc ngành và follower tối thiểu; nâng khi kho đủ sạch và cần rộng hơn.
export const POOL_CAP = 3000;

export type BriefFull = MatchBrief & { brandRef: Brand | null; product: Product | null };
export const loadBrief = (id: string) => db.matchBrief.findUnique({ where: { id }, include: { brandRef: true, product: true } });

const num = (v: unknown) => (v == null || v === '' || !Number.isFinite(Number(String(v).replace(/[^\d.-]/g, ''))) ? null : Number(String(v).replace(/[^\d.-]/g, '')));
const normKl = (v: unknown) => { const m = String(v ?? '').match(/KL\s*([1-7])/i); return m ? `KL${m[1]}` : null; };
const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const i = s.length >> 1; return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2; };

/** Benchmark GMV/video, view, CPV theo KL (I-38) từ booking đã air trên Lark: 2 tháng gần nhất, ít mẫu thì 6 tháng. */
export async function loadBenchmarks(): Promise<Record<string, Benchmark>> {
  const rows = await db.$queryRaw<{ kl: string | null; gmv30: string | null; views30: string | null; cost: number | null; air: Date }[]>`
    select extra->>'kl' kl, extra->>'gmv30' gmv30, extra->>'views30' views30, cost, "airDate" air
    from "Booking" where "airDate" >= now() - interval '182 days' and "airDate" <= now()`;
  const since2m = Date.now() - 61 * 86_400_000;
  const calc = (list: typeof rows): Benchmark => {
    const parsed = list.map((r) => ({ gmv: num(r.gmv30), views: num(r.views30), cost: r.cost }));
    return {
      gmvPerVideo: median(parsed.map((r) => r.gmv).filter((x): x is number => x != null && x > 0)),
      views: median(parsed.map((r) => r.views).filter((x): x is number => x != null && x > 0)),
      cpv: median(parsed.filter((r) => r.cost && r.views).map((r) => r.cost! / r.views!)),
      n: parsed.filter((r) => r.gmv != null || r.views != null).length,
    };
  };
  const pick = (list: typeof rows) => { const recent = calc(list.filter((r) => +r.air >= since2m)); return recent.n >= 5 ? recent : calc(list); };
  const out: Record<string, Benchmark> = { '*': pick(rows) };
  for (const kl of new Set(rows.map((r) => normKl(r.kl)).filter((x): x is string => !!x))) out[kl] = pick(rows.filter((r) => normKl(r.kl) === kl));
  return out;
}

/** Ngày air dự kiến của đợt: tháng + tuần (I-34); chỉ có tháng thì giữa tháng; chưa có thì hôm nay. */
export function airDateOf(month: string | null, week: number | null) {
  if (!month) return new Date();
  const day = week ? Math.min(28, (week - 1) * 7 + 4) : 15;
  return new Date(`${month}-${String(day).padStart(2, '0')}T00:00:00+07:00`);
}

export async function buildContext(b: BriefFull): Promise<Context> {
  const brand = b.brandRef;
  const rules = parseRules(brand?.rules);
  const p = b.product;
  const nd = parseNeeds(b.needs);
  const uniq = (xs: string[]) => [...new Map(xs.map((x) => [x.toLowerCase(), x])).values()];
  const peerWhere: Prisma.BrandWhereInput[] = [
    ...(brand?.group ? [{ group: { equals: brand.group, mode: 'insensitive' as const } }] : []),
    ...(brand?.subCategory ? [{ subCategory: { equals: brand.subCategory, mode: 'insensitive' as const } }] : []),
  ];
  const [peers, benchmarks] = await Promise.all([
    brand && peerWhere.length ? db.brand.findMany({ where: { id: { not: brand.id }, OR: peerWhere }, select: { name: true } }) : [],
    loadBenchmarks(),
  ]);
  const channel = (CHANNELS as readonly string[]).includes(b.channel) ? (b.channel as Channel) : 'TikTok';
  const lower = (xs: string[]) => new Set(xs.map((h) => h.trim().replace(/^@/, '').toLowerCase()).filter(Boolean));
  return {
    brandName: brand?.name ?? b.brand, channel, objective: b.objective, gmvMax: b.gmvMax, expertClaim: b.expertClaim,
    // ngành chọn ở đợt, không có thì ngành của brand
    category: b.category ?? brand?.category ?? null, competitors: uniq([...(brand?.competitors ?? []), ...(nd.competitors ?? [])]), bannedClaims: brand?.bannedClaims ?? [],
    groupKeys: new Set(peers.map((x) => brandKey(x.name))), rules,
    // TA: ô của đợt (bước 1, Booker nhập hoặc AI đọc brief) là chính, trống thì lấy sản phẩm ở Danh mục. Từ cấm, trường hợp loại: cộng cả hai.
    product: p || nd.targetGender || nd.ageMin || nd.ageMax || nd.regions?.length || nd.bannedWords?.length || nd.exclusions?.length ? {
      price: p?.price ?? b.dealPrice ?? null, targetGender: (nd.targetGender === 'Nữ' || nd.targetGender === 'Nam' ? nd.targetGender : null) ?? p?.targetGender ?? null,
      ageMin: nd.ageMin ?? p?.ageMin ?? null, ageMax: nd.ageMax ?? p?.ageMax ?? null, femaleMin: p?.femaleMin ?? null, age18_34Min: p?.age18_34Min ?? null,
      regions: nd.regions?.length ? nd.regions : p?.regions ?? [], regionMin: p?.regionMin ?? null, channelTypes: p?.channelTypes ?? [],
      exclusions: uniq([...(p?.exclusions ?? []), ...(nd.exclusions ?? [])]), bannedWords: uniq([...(p?.bannedWords ?? []), ...(nd.bannedWords ?? [])]),
    } : null,
    dealPrice: b.dealPrice, airAt: airDateOf(b.airMonth, b.airWeek), airMonth: b.airMonth, benchmarks,
    include: lower(b.includeHandles), exclude: lower(b.excludeHandles), neededKls: [...new Set(parseSlots(b.slots).map((s) => s.kl))], now: new Date(),
    keywords: [...new Set((nd.keywords ?? []).map((k) => k.toLowerCase()).filter((k) => k.length >= 3))],
  };
}

const shares = (v: unknown): Share[] | null => (Array.isArray(v) ? (v as Share[]).filter((x) => x && typeof x.name === 'string' && typeof x.share === 'number') : null);

export function metricsFromWarehouse(w: WarehouseCreator): Metrics {
  return {
    source: 'Kho dữ liệu', at: (w.sourceAt ?? w.syncedAt).toISOString(),
    followers: w.followers, medianViews: w.medianViews, er: w.er, videos30: w.videos30, ecVideos: w.ecVideos, unitsSold: w.unitsSold,
    gmv: w.gmv, gpm: w.gpm, aov: w.aov, female: w.female, ages: (w.ages as Record<string, number> | null) ?? null,
    locations: shares(w.locations), categories: shares(w.categories), brandCount: w.brandCount, brands: w.brands, castFee: w.castFee,
    products: w.products, topVideos: (Array.isArray(w.topVideos) ? w.topVideos : []) as Video[], ecViews: w.ecViews,
  };
}

/** CTR, CR trên sản phẩm shop UpBase từ CreatorMetric "videos" (m = video, view, GMV, SP bán, hiển thị SP, click SP, đơn trực tiếp). */
function withSell(m: Metrics | null, v: number[] | undefined): Metrics | null {
  if (!v || v.length < 7) return m;
  const [imp, clicks, orders] = v.slice(4);
  if (!clicks) return m;
  const enough = imp >= SELL_MIN.impressions && clicks >= SELL_MIN.clicks;
  return { ...(m ?? { ...EMPTY, source: 'Kho dữ liệu' }), clicks, ctr: enough ? clicks / imp : null, cr: enough ? orders / clicks : null };
}

/**
 * Số KOC theo cấp từ Plan (Lark "4.1 Plan order tổng", cột KL1–KL7) cho đợt tạo từ một dòng plan: các dòng tier KL của cùng bản ghi Lark.
 * Lark chưa có cột ngân sách theo cấp: budget chỉ có khi dòng plan tạo tay trong app có ghi.
 */
export async function planSlots(planLineId: string | null): Promise<Slot[]> {
  if (!planLineId) return [];
  const rec = planLineId.match(/^(lark-.+)-[^-]+$/)?.[1];
  const lines = await db.planLine.findMany({ where: rec ? { id: { startsWith: `${rec}-` } } : { id: planLineId }, select: { tier: true, quantity: true, budget: true } });
  return lines.filter((l) => l.tier && (KL_LEVELS as readonly string[]).includes(l.tier) && l.quantity > 0)
    .map((l) => ({ kl: l.tier!, role: '', count: l.quantity, ...(l.budget ? { budget: l.budget } : {}) }));
}

/** Video nổi bật lấy thẳng từ kho khi hiện (ứng viên không lưu video). Khoá `platform|handle`. */
export async function topVideosOf(list: { platform: string; handle: string }[]) {
  const rows = list.length ? await db.warehouseCreator.findMany({ where: { platform: { in: [...new Set(list.map((x) => x.platform))] }, handle: { in: list.map((x) => x.handle) } }, select: { platform: true, handle: true, topVideos: true } }) : [];
  return new Map(rows.map((w) => [`${w.platform}|${w.handle}`, (Array.isArray(w.topVideos) ? w.topVideos : []) as Video[]]));
}

type KocRow = Pick<Koc, 'id' | 'handle' | 'platform' | 'name' | 'nickname' | 'avatarUrl' | 'followers' | 'avgViews' | 'unitsSold' | 'gpmUsd' | 'ttsProfile' | 'statsAt' | 'kl' | 'klAuto' | 'niche' | 'blacklisted' | 'blacklistReason' | 'rateCard' | 'metrics'>;
/** Số đã lưu ở Danh bạ (job kho ghi mỗi sáng; KOL không có trong kho còn số Data-tiktok cũ): view là lượt xem TB video gắn giỏ, tỉnh thành chỉ có top 3. */
export function metricsFromKoc(k: KocRow): Metrics | null {
  if (!k.statsAt) return k.followers != null ? { ...EMPTY, source: 'Danh bạ', followers: k.followers } : null;
  const p = profileInsights(k.ttsProfile);
  const ages = p.age18_24 == null && p.age25_34 == null ? null : { '18-24': p.age18_24 ?? 0, '25-34': p.age25_34 ?? 0 };
  return {
    ...EMPTY, source: 'TikTok Shop (Danh bạ)', at: k.statsAt.toISOString(), followers: k.followers, medianViews: k.avgViews, er: p.engagement,
    unitsSold: k.unitsSold, gmv: p.gmvExactVnd, gpm: k.gpmUsd == null ? null : k.gpmUsd * USD_VND, aov: p.aovMid, female: p.female, ages,
    locations: p.locations.length ? p.locations : null, categories: p.categories.length ? p.categories : null, brandCount: p.brandCount,
    ecViews: k.avgViews,
  };
}
const EMPTY: Metrics = {
  source: '', at: null, followers: null, medianViews: null, er: null, videos30: null, ecVideos: null, unitsSold: null, gmv: null, gpm: null, aov: null,
  female: null, ages: null, locations: null, categories: null, brandCount: null, brands: [], castFee: null, products: null, topVideos: [],
};

const KOC_SELECT = {
  id: true, handle: true, platform: true, name: true, nickname: true, avatarUrl: true, followers: true, avgViews: true, unitsSold: true, gpmUsd: true,
  ttsProfile: true, statsAt: true, kl: true, klAuto: true, niche: true, blacklisted: true, blacklistReason: true, rateCard: true, metrics: true,
} as const;

const FIELDS: MetricField[] = ['followers', 'medianViews', 'er', 'gmv', 'ecVideos', 'unitsSold', 'aov', 'female', 'ages', 'locations', 'categories', 'videos30'];
/**
 * Gộp số liệu theo thứ tự: kho (DWH, hoặc số cũ ở Danh bạ) → Lark (3.4 KOCs tổng hợp) → Booker nhập (Koc.metrics).
 * Chỉ điền chỗ còn trống; mỗi số ghi nguồn + ngày (Metrics.src) để hiện cạnh con số.
 */
export function mergeMetrics(base: Metrics | null, km: unknown): Metrics | null {
  const k = (km ?? {}) as KocMetrics;
  const layers = ([['Lark', k.lark], ['Booker', k.booker]] as const).filter(([, l]) => l && Object.keys(l).length);
  if (!base && !layers.length) return null;
  const m: Metrics = base ? { ...base, src: { ...base.src } } : { ...EMPTY, source: 'Lark / Booker nhập', src: {} };
  const own: MetricSrc = { from: base?.source === 'Kho dữ liệu' ? 'DWH' : 'Danh bạ', at: base?.at ?? null };
  for (const f of FIELDS) if (m[f] != null && !m.src![f]) m.src![f] = own;
  for (const [from, l] of layers) {
    const e = (key: MetricKey) => l![key];
    const num = (key: MetricKey) => { const x = e(key); const n = x == null ? NaN : Number(x.v); return Number.isFinite(n) && n > 0 ? n : null; };
    const put = <F extends MetricField>(f: F, v: Metrics[F] | null, key: MetricKey) => {
      if (m[f] != null || v == null) return;
      m[f] = v as Metrics[F];
      m.src![f] = { from, at: e(key)!.at, by: e(key)!.by };
    };
    put('followers', num('followers'), 'followers');
    put('medianViews', num('medianViews'), 'medianViews');
    put('er', num('er'), 'er');
    put('gmv', num('gmv'), 'gmv');
    put('ecVideos', num('ecVideos'), 'ecVideos');
    put('unitsSold', num('unitsSold'), 'unitsSold');
    put('aov', num('aov'), 'aov');
    put('female', num('female'), 'female');
    const ages = (['age18_24', 'age25_34', 'age35plus'] as const).map(num);
    const ageKey = (['age18_24', 'age25_34', 'age35plus'] as const).find((x) => num(x) != null);
    if (ageKey) put('ages', { '18-24': ages[0] ?? 0, '25-34': ages[1] ?? 0, '35-44': ages[2] ?? 0 }, ageKey);
    const region = e('regionName')?.v;
    if (typeof region === 'string' && region.trim() && num('regionShare') != null) put('locations', [{ name: region.trim(), share: num('regionShare')! }], 'regionShare');
  }
  return m;
}

/** Lịch sử với UpBase theo handle TikTok chính (booking Lark) và kocId (job, rating, đánh giá kênh, kết quả sau air). */
async function loadHistories(handles: string[], kocIds: string[]) {
  const [bookings, jobs, ratings, reviews, outcomes] = await Promise.all([
    handles.length ? db.$queryRaw<(Omit<PastBooking, 'views30' | 'gmv30'> & { h: string; extra: Record<string, unknown> })[]>`
      select lower(b.channel) h, code, brand, "airDate", "planAirDate", "planMonth", cost, "slaLate", extra
      from "Booking" b join (select distinct unnest(${handles}::text[]) x) u on lower(b.channel) = u.x` : [], // join thay "= any(mảng 8 nghìn)": 4,8 s → 0,15 s
    kocIds.length ? db.job.findMany({ where: { kocId: { in: kocIds } }, select: { kocId: true, stage: true, deadline: true, submittedAt: true, createdAt: true, brand: { select: { name: true } } } }) : [],
    kocIds.length ? db.kocRating.findMany({ where: { kocId: { in: kocIds } }, select: { kocId: true, stars: true, tags: true, evaluatedAt: true } }) : [],
    kocIds.length ? db.kocReview.findMany({ where: { kocId: { in: kocIds } }, select: { kocId: true, verdict: true, brand: true, createdAt: true } }) : [],
    handles.length ? db.$queryRaw<{ handle: string; outcome: Outcome; updatedAt: Date }[]>`
      with o as materialized (select handle, outcome, "updatedAt" from "MatchCandidate" where outcome is not null)
      select * from o where handle = any(${handles})` : [], // lọc dòng có kết quả trước (rất ít): 0,5 s → 0,16 s
  ]);
  const by = <T, K>(xs: T[], key: (x: T) => K) => { const m = new Map<K, T[]>(); for (const x of xs) m.set(key(x), [...(m.get(key(x)) ?? []), x]); return m; };
  const bk = by(bookings, (b) => b.h), jb = by(jobs, (j) => j.kocId), rt = by(ratings, (r) => r.kocId), rv = by(reviews, (r) => r.kocId), oc = by(outcomes, (o) => o.handle);
  return (handle: string, kocId: string | null): History => ({
    bookings: (bk.get(handle) ?? []).map((b) => ({ code: b.code, brand: b.brand, airDate: b.airDate, planAirDate: b.planAirDate, planMonth: b.planMonth, cost: b.cost, slaLate: b.slaLate, views30: num(b.extra?.views30), gmv30: num(b.extra?.gmv30) })),
    jobs: (kocId ? jb.get(kocId) ?? [] : []).map((j) => ({ brandKey: brandKey(j.brand?.name), stage: j.stage, deadline: j.deadline, submittedAt: j.submittedAt, createdAt: j.createdAt })),
    ratings: (kocId ? rt.get(kocId) ?? [] : []).map((r) => ({ stars: r.stars, tags: r.tags, at: r.evaluatedAt })),
    reviews: (kocId ? rv.get(kocId) ?? [] : []).map((r) => ({ verdict: r.verdict, brand: r.brand, at: r.createdAt })),
    outcomes: (oc.get(handle) ?? []).map((o) => ({ at: o.outcome.at ? new Date(o.outcome.at) : o.updatedAt, kpiMet: o.outcome.kpiMet ?? null, onTime: o.outcome.onTime ?? null, contentError: o.outcome.contentError ?? null })),
  });
}

/**
 * Hồ sơ ứng viên của đợt. Không truyền handles: cả pool (bước 2) = mọi KOC Danh bạ trên nền tảng của kênh + creator trong kho
 * (lọc ngành, follower tối thiểu, tối đa POOL_CAP). Có handles: chỉ các ứng viên đó (chấm lại một KOC).
 */
export const KW_CAP = 1000;
/** Follower tối thiểu khi lấy từ kho: ngưỡng thấp nhất của các cấp cần book; có cấp chưa đặt ngưỡng thì không chặn (0). */
export function poolMinFollowers(rules: BrandRules, kls: string[]) {
  const mins = kls.map((kl) => rules.kl[kl]?.followersMin);
  return mins.length && mins.every((x) => x != null) ? Math.min(...(mins as number[])) : 0;
}
type Key = { platform: string; handle: string };
/**
 * ID kênh TikTok hợp lệ: 2–24 ký tự chữ thường, số, dấu chấm, gạch dưới. Danh bạ (từ Lark) có ~330 dòng ghi tên chiến dịch / CTV /
 * kênh remix ("adpia t10", "ctv hạnh", "baniphar_official - remix") thay vì ID kênh: không đưa vào matching.
 */
export const validHandle = (platform: string, handle: string) => platform !== 'TikTok' || /^[a-z0-9._]{2,24}$/.test(handle);
/** Từ khoá của đợt có trong tiêu đề / sản phẩm gắn của video nổi bật. */
function keywordHits(w: WarehouseCreator, keywords: string[]) {
  if (!keywords.length || !Array.isArray(w.topVideos)) return [];
  const text = (w.topVideos as { title?: string; products?: string | null }[]).map((v) => `${v.title ?? ''} ${v.products ?? ''}`).join(' ').toLowerCase();
  return keywords.filter((k) => text.includes(k));
}

export async function loadSubjects(ctx: Context, handles?: string[]): Promise<Subject[]> {
  const platforms = CHANNEL_PLATFORMS[ctx.channel];
  const onlyThese = handles ? { handle: { in: handles } } : {};
  const [kocs, channels] = await Promise.all([
    db.koc.findMany({ where: { platform: { in: platforms }, ...onlyThese }, select: KOC_SELECT }),
    // Kênh phụ trên nền tảng khác (Shopee, FB, IG, Threads) của KOC Danh bạ.
    ctx.channel === 'TikTok' ? [] : db.kocChannel.findMany({ where: { platform: { in: platforms }, ...onlyThese }, select: { platform: true, handle: true, koc: { select: KOC_SELECT } } }),
  ]);
  const dir = new Map<string, { platform: string; handle: string; koc: KocRow }>();
  for (const k of kocs) if (validHandle(k.platform, k.handle)) dir.set(`${k.platform}|${k.handle}`, { platform: k.platform, handle: k.handle, koc: k });
  for (const c of channels) if (validHandle(c.platform, c.handle) && !dir.has(`${c.platform}|${c.handle}`)) dir.set(`${c.platform}|${c.handle}`, { platform: c.platform, handle: c.handle, koc: c.koc });

  // Creator trong kho: số liệu cho KOC Danh bạ + pool ngoài Danh bạ.
  const dirHandles = [...dir.values()].map((d) => d.handle);
  let wh: WarehouseCreator[] = [];
  if (handles) wh = await db.warehouseCreator.findMany({ where: { platform: { in: platforms }, handle: { in: handles } } });
  else {
    const minF = poolMinFollowers(ctx.rules, ctx.neededKls);
    const cats = dwhNames(ctx.category); // tên ngành trong kho (TikTok + Shopee) của các ngành đợt chọn
    // Creator có video / sản phẩm gắn khớp từ khoá của đợt: thêm vào dù không đúng ngành (tối đa KW_CAP người, GMV cao trước).
    const kwPatterns = ctx.keywords.map((k) => `%${k}%`);
    // Chọn (platform, handle) trước rồi lấy đủ cột theo khoá chính: quét bảng chỉ đọc cột hẹp (2,3 s → 0,5 s trên stg).
    const [pool, known, byKeyword] = await Promise.all([
      db.$queryRaw<Key[]>`
        select w.platform, w.handle from "WarehouseCreator" w where w.platform = any(${platforms}) and coalesce(w.followers, 0) >= ${minF}
          and (cardinality(${cats}::text[]) = 0 or w.categories is null or (
            select sum((e->>'share')::float) from jsonb_array_elements(w.categories) e where lower(e->>'name') = any(${cats}::text[])) * 100 >= ${ctx.rules.industryGmvMin})
        order by w.gmv desc nulls last, w.followers desc nulls last limit ${POOL_CAP}`,
      dirHandles.length ? db.warehouseCreator.findMany({ where: { platform: { in: platforms }, handle: { in: dirHandles } } }) : [],
      // videoText: chữ thường tiêu đề + sản phẩm (ghi lúc đồng bộ kho); chưa có thì mới ép JSON sang text (7,6 s → 0,5 s).
      kwPatterns.length ? db.$queryRaw<Key[]>`
        select w.platform, w.handle from "WarehouseCreator" w where w.platform = any(${platforms}) and coalesce(w.followers, 0) >= ${minF}
          and coalesce(w."videoText", lower(w."topVideos"::text)) like any(${kwPatterns}::text[])
        order by w.gmv desc nulls last, w.followers desc nulls last limit ${KW_CAP}` : [],
    ]);
    const have = new Set(known.map((k) => `${k.platform}|${k.handle}`));
    const more = [...new Map([...pool, ...byKeyword].map((w) => [`${w.platform}|${w.handle}`, w])).values()].filter((w) => !have.has(`${w.platform}|${w.handle}`));
    const extra = more.length ? await db.warehouseCreator.findMany({ where: { platform: { in: platforms }, handle: { in: more.map((w) => w.handle) } } }) : [];
    const want = new Set(more.map((w) => `${w.platform}|${w.handle}`));
    wh = [...known, ...extra.filter((w) => want.has(`${w.platform}|${w.handle}`))];
  }
  const whBy = new Map(wh.map((w) => [`${w.platform}|${w.handle}`, w]));
  const keys = [...new Set([...dir.keys(), ...whBy.keys()])];
  // Booking Lark ghi theo ID kênh TikTok chính của KOC.
  const historyKey = (key: string) => dir.get(key)?.koc.handle ?? key.split('|')[1];
  const tiktok = keys.filter((k) => k.startsWith('TikTok|')).map((k) => k.slice(7));
  const [hist, sells] = await Promise.all([
    loadHistories([...new Set(keys.map(historyKey))], [...new Set([...dir.values()].map((d) => d.koc.id))]),
    // join thay "in (8 nghìn handle)": 5 s → 0,1 s
    tiktok.length ? db.$queryRaw<{ handle: string; m: number[] }[]>`select c.handle, c.m from "CreatorMetric" c join (select distinct unnest(${tiktok}::text[]) x) u on c.handle = u.x where c.source = 'videos'` : [],
  ]);
  const sell = new Map(sells.map((x) => [x.handle, x.m]));
  return keys.map((key) => {
    const d = dir.get(key);
    const w = whBy.get(key);
    const k = d?.koc;
    const [platform, handle] = key.split('|');
    return {
      platform, handle, name: k?.nickname ?? k?.name ?? w?.nickname ?? handle, kocId: k?.id ?? null, avatarUrl: k?.avatarUrl ?? w?.avatarUrl ?? null,
      kl: k?.kl ?? k?.klAuto ?? null, niche: k?.niche ?? null, blacklisted: k?.blacklisted ?? false, blacklistReason: k?.blacklistReason ?? null,
      rateCard: k?.rateCard ?? null,
      metrics: withSell(mergeMetrics(w ? metricsFromWarehouse(w) : k ? metricsFromKoc(k) : null, k?.metrics), platform === 'TikTok' ? sell.get(handle) : undefined),
      history: hist(historyKey(key), k?.id ?? null), kwHits: w ? keywordHits(w, ctx.keywords) : [],
    };
  });
}
