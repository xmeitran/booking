'use server';
// Thao tác của Creator matching theo 6 bước (spec.ts STEPS). Mỗi thao tác trên một ứng viên chấm lại ứng viên đó (run.ts rescore)
// rồi chuyển giai đoạn theo quy tắc của doc: trượt mã loại → Đã loại (ghi mã K vào lịch sử KOC).
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { after } from 'next/server';
import type { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { optInt, str } from '@/lib/form';
import { audit } from '@/lib/booking/catalog';
import { airDateOf, loadBrief } from '@/lib/matching/data';
import { contentChecksFor, matchRuns, rescore, rescoreMany, runMatching, stageAfterRun } from '@/lib/matching/run';
import { aiOn, BRIEF_FILE_TYPES, rankFit, readBrief, type FitInput } from '@/lib/matching/ai';
import {
  ALL_CRITERIA, CHANNELS, CONTENT_CHECKS, CONTENT_ERRORS, CRIT_INPUTS, DECISIONS, KL_LEVELS, KO, KPI, METRIC_INPUTS, OBJECTIVES, parseNeeds, parseRules,
  type Check, type KocMetrics, type Needs, type Declare, type Manual, type Outcome, type Slot,
} from '@/lib/matching/spec';
import { RATING_TAGS } from '@/lib/koc/kocDirectory';
import type { ScoreResult } from '@/lib/matching/engine';
import type { ProductOpt } from './ProductPicker';
import { can, requireUser, type Me } from '@/lib/auth/session';

const back = (briefId: string, step: number | string, extra = '') => `/matching/${briefId}?step=${step}${extra}`;
const handles = (s: string) => [...new Set(s.split(/[\s,;]+/).map((h) => h.trim().replace(/^@/, '').replace(/^https?:\/\/(www\.)?tiktok\.com\/@/i, '').split(/[/?]/)[0].toLowerCase()).filter(Boolean))];
const pctIn = (fd: FormData, k: string) => { const v = str(fd, k).replace(',', '.').replace('%', ''); if (!v) return null; const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= 100 ? n / 100 : NaN; };

const list = (s: string) => [...new Set(s.split(/[\n,;]+/).map((x) => x.trim()).filter(Boolean))];

/** Yêu cầu nội dung trong form đợt (các ô needs_*). */
function needsOf(fd: FormData): Needs {
  const int = (k: string) => { const v = optInt(fd, k); return v && !Number.isNaN(v) ? v : undefined; };
  return parseNeeds({
    summary: str(fd, 'needs_summary'), targetGender: str(fd, 'needs_targetGender'), ageMin: int('needs_ageMin'), ageMax: int('needs_ageMax'),
    regions: [...new Set([...fd.getAll('needs_regions').map(String), ...list(str(fd, 'needs_regions_more'))])], tone: str(fd, 'needs_tone'), usp: str(fd, 'needs_usp'), competitors: list(str(fd, 'needs_competitors')),
    bannedWords: list(str(fd, 'needs_bannedWords')), exclusions: list(str(fd, 'needs_exclusions')), keywords: list(str(fd, 'needs_keywords')),
  });
}

// ---------------------------------------------------------------- Bước 1: đợt matching
/** Sản phẩm của một brand cho ô chọn ở form đợt, xếp theo gian hàng rồi tên. */
export async function productsOf(brandId: string): Promise<ProductOpt[]> {
  await requireUser();
  if (!brandId) return [];
  const rows = await db.product.findMany({
    where: { brandId }, orderBy: [{ store: { name: 'asc' } }, { name: 'asc' }],
    select: { id: true, name: true, sku: true, price: true, variants: true, store: { select: { name: true, platform: true } } },
  });
  return rows.map((p) => ({
    id: p.id, name: p.name, sku: p.sku, price: p.price, store: p.store ? `${p.store.platform} · ${p.store.name}` : 'Thêm tay',
    variants: Array.isArray(p.variants) ? (p.variants as unknown as ProductOpt['variants']) : [],
  }));
}

export async function saveBrief(_: string | null, fd: FormData): Promise<string | null> {
  const me = await requireUser();
  const id = str(fd, 'id');
  const name = str(fd, 'name');
  if (!name) return 'Nhập tên đợt.';
  const brandRef = str(fd, 'brandId') ? await db.brand.findUnique({ where: { id: str(fd, 'brandId') } }) : null;
  const product = str(fd, 'productId') ? await db.product.findUnique({ where: { id: str(fd, 'productId') } }) : null;
  if (product && brandRef && product.brandId !== brandRef.id) return `SKU "${product.name}" không thuộc brand ${brandRef.name}.`;
  const category = str(fd, 'category') || brandRef?.category || null;
  const airMonth = str(fd, 'airMonth');
  if (airMonth && !/^\d{4}-\d{2}$/.test(airMonth)) return 'Chọn tháng air.';
  const ints = { dealPrice: optInt(fd, 'dealPrice'), gmvTarget: optInt(fd, 'gmvTarget'), airWeek: optInt(fd, 'airWeek') };
  if (Object.values(ints).some(Number.isNaN)) return 'Giá, mục tiêu GMV là số nguyên ≥ 0.';
  const kpi: Record<string, number> = {};
  for (const k of KPI) {
    const v = optInt(fd, `kpi|${k.key}`);
    if (Number.isNaN(v)) return `${k.label}: nhập số nguyên ≥ 0.`;
    if (v) kpi[k.key] = v;
  }
  if (ints.airWeek != null && (ints.airWeek < 1 || ints.airWeek > 5)) return 'Tuần air từ 1 tới 5.';
  const crTarget = pctIn(fd, 'crTarget'), ctrTarget = pctIn(fd, 'ctrTarget');
  if (Number.isNaN(crTarget) || Number.isNaN(ctrTarget)) return 'CR, CTR mục tiêu là % từ 0 tới 100.';
  const slots: Slot[] = [];
  const money = (k: string) => { const v = str(fd, k).replace(/[.,\s₫đ]/g, ''); return v ? Number(v) : null; };
  for (const kl of KL_LEVELS) {
    const n = optInt(fd, `slot|${kl}`), budget = money(`budget|${kl}`);
    if (Number.isNaN(n)) return `Số KOC ${kl} phải là số nguyên.`;
    if (budget != null && !(Number.isInteger(budget) && budget >= 0)) return `Ngân sách ${kl} phải là số tiền (₫).`;
    if (budget && !n) return `${kl} có ngân sách nhưng chưa có số KOC.`;
    if (n) slots.push({ kl, role: '', count: n, ...(budget ? { budget } : {}) });
  }
  // Tổng ngân sách = cộng ngân sách các cấp. Chưa nhập theo cấp thì giữ ngân sách cũ (từ plan).
  const sumBudget = slots.reduce((s, x) => s + (x.budget ?? 0), 0);
  const old = id ? await db.matchBrief.findUnique({ where: { id }, select: { budget: true } }) : null;
  const budget = sumBudget || old?.budget || null;
  const channel = (CHANNELS as readonly string[]).includes(str(fd, 'channel')) ? str(fd, 'channel') : 'TikTok';
  const objective = (OBJECTIVES as readonly string[]).includes(str(fd, 'objective')) ? str(fd, 'objective') : 'Convert';
  const data = {
    name, brandId: brandRef?.id ?? null, brand: brandRef?.name ?? null, category, subCategory: str(fd, 'subCategory') || null, productId: product?.id ?? null,
    sku: product ? str(fd, 'sku').slice(0, 80) || null : null,
    ...ints, budget, feeCap: null, kpi: kpi as Prisma.InputJsonObject, objective, gmvMax: str(fd, 'gmvMax') === '1', channel, slots: slots as unknown as Prisma.InputJsonArray,
    airMonth: airMonth || null, includeHandles: handles(str(fd, 'includeHandles')), excludeHandles: handles(str(fd, 'excludeHandles')),
    crTarget, ctrTarget, expertClaim: str(fd, 'expertClaim') === '1', note: str(fd, 'note') || null, needs: needsOf(fd) as Prisma.InputJsonObject,
  };
  const b = id ? await db.matchBrief.update({ where: { id }, data }) : await db.matchBrief.create({ data: { ...data, createdById: me.id } });
  await audit(me.id, 'MatchBrief', b.id, id ? 'Sửa đầu vào' : 'Tạo đợt matching');
  // Brand chưa khai ngành ở Danh mục: lưu luôn ngành vừa chọn để đợt sau điền sẵn.
  if (brandRef && !brandRef.category && category) {
    await db.brand.update({ where: { id: brandRef.id }, data: { category } });
    await audit(me.id, 'Brand', brandRef.id, 'Khai ngành hàng từ form đợt', { category });
  }
  revalidatePath('/matching');
  redirect(back(b.id, 1, `&msg=${encodeURIComponent(id ? `Đã lưu yêu cầu.${b.ranAt ? ' Bấm "Tìm lại KOC" để danh sách theo yêu cầu mới.' : ' Bấm "Tìm KOC" để bắt đầu.'}` : 'Đã tạo đợt. Kiểm tra yêu cầu rồi bấm "Tìm KOC".')}`));
}

export async function deleteBrief(fd: FormData) {
  const me = await requireUser();
  const b = await db.matchBrief.findUniqueOrThrow({ where: { id: str(fd, 'id') } });
  if (!can(me, 'brief.deleteAny') && b.createdById !== me.id) throw new Error('Chỉ người tạo hoặc người có quyền xoá đợt của người khác được xoá.');
  await db.matchBrief.delete({ where: { id: b.id } });
  await audit(me.id, 'MatchBrief', b.id, 'Xoá đợt matching', { name: b.name });
  revalidatePath('/matching');
  redirect('/matching');
}

// ---------------------------------------------------------------- Bước 2–3: chạy matching
/** Tìm KOC chạy ngầm (~30 giây với vài nghìn KOC): trả trang ngay, trang hiện "Đang tìm" và tự cập nhật khi xong. */
export async function runNow(_: string | null, fd: FormData): Promise<string | null> {
  const me = await requireUser();
  const id = str(fd, 'id');
  if (matchRuns.get(id) && !matchRuns.get(id)!.error) return 'Đợt này đang tìm KOC (bạn hoặc người khác vừa bấm). Chờ xong rồi xem lại.';
  matchRuns.set(id, { at: new Date() });
  after(async () => {
    const t0 = Date.now();
    let msg: string, timing: string | undefined;
    try {
      ({ note: msg, timing } = await runMatching(id));
      matchRuns.delete(id);
    } catch (e) {
      msg = `Lỗi: ${e instanceof Error ? e.message : String(e)}`;
      matchRuns.set(id, { at: new Date(), error: msg });
    }
    // Thời gian từng khâu lưu cùng nhật ký: log container mất khi deploy.
    await audit(me.id, 'MatchBrief', id, 'Chạy matching', { msg, timing, seconds: Math.round((Date.now() - t0) / 100) / 10 });
  });
  redirect(back(id, 2));
}

// ---------------------------------------------------------------- AI
const MAX_BRIEF_FILE = 30 * 1024 * 1024; // dưới giới hạn 32 MB của server action và nginx

/**
 * Dán brief hoặc tải file brief (PDF / ảnh, vd slide Canva xuất PDF) → AI điền yêu cầu đợt. Đợt mới thì tạo luôn rồi mở form
 * để Booker xem lại; đợt có sẵn thì chỉ điền ô trống. File không lưu lại, chỉ gửi cho AI đọc.
 */
export async function aiFillBrief(_: string | null, fd: FormData): Promise<string | null> {
  const me = await requireUser();
  if (!(await aiOn())) return 'Chưa gắn key Claude (Phân quyền → Tích hợp → API AI).';
  const text = str(fd, 'brief').slice(0, 30000);
  const f = fd.get('file');
  const up = f instanceof File && f.size > 0 ? f : null;
  if (up && !(BRIEF_FILE_TYPES as readonly string[]).includes(up.type)) return 'Chỉ nhận file PDF hoặc ảnh PNG / JPG / WebP. Từ Canva: Chia sẻ → Tải xuống → PDF.';
  if (up && up.size > MAX_BRIEF_FILE) return `File ${(up.size / 1048576).toFixed(1).replace('.', ',')} MB, quá giới hạn 30 MB. Xuất PDF chất lượng thấp hơn hoặc bớt trang rồi thử lại.`;
  if (!up && text.length < 30) return 'Dán nội dung brief (ít nhất vài câu) hoặc tải file PDF / ảnh brief.';
  const brands = await db.brand.findMany({ select: { id: true, name: true, category: true, products: { select: { id: true, name: true } } }, orderBy: { name: 'asc' } });
  let d;
  try {
    d = await readBrief(text, brands.map((b) => ({ name: b.name, products: b.products.map((p) => p.name) })), up ?? undefined);
  } catch (e) {
    return `AI chưa đọc được brief: ${e instanceof Error ? e.message : String(e)}`;
  }
  const norm = (x: string) => x.trim().toLowerCase();
  const brand = brands.find((b) => norm(b.name) === norm(d.brand)) ?? null;
  const product = brand?.products.find((p) => norm(p.name) === norm(d.product)) ?? null;
  const slots: Slot[] = d.slots.filter((x) => (KL_LEVELS as readonly string[]).includes(x.kl) && x.count > 0).map((x) => ({ kl: x.kl, role: x.role, count: x.count }));
  const needs = parseNeeds(d);
  const id = str(fd, 'id');
  const old = id ? await db.matchBrief.findUnique({ where: { id } }) : null;
  const pos = (n: number) => (n > 0 ? n : null);
  const fill = {
    brandId: old?.brandId ?? brand?.id ?? null, brand: old?.brand ?? brand?.name ?? null, category: old?.category ?? null, productId: old?.productId ?? product?.id ?? null,
    channel: old?.channel && old.channel !== 'TikTok' ? old.channel : (CHANNELS as readonly string[]).includes(d.channel) ? d.channel : 'TikTok',
    objective: (OBJECTIVES as readonly string[]).includes(d.objective) ? d.objective : 'Convert',
    airMonth: old?.airMonth ?? (/^\d{4}-\d{2}$/.test(d.airMonth) ? d.airMonth : null), airWeek: old?.airWeek ?? (d.airWeek >= 1 && d.airWeek <= 5 ? d.airWeek : null),
    budget: old?.budget ?? pos(d.budget), feeCap: old?.feeCap ?? pos(d.feeCap), gmvTarget: old?.gmvTarget ?? pos(d.gmvTarget), dealPrice: old?.dealPrice ?? pos(d.dealPrice),
    format: old?.format ?? (d.format || null), plan: text || [`[File brief: ${up!.name}]`, d.summary].filter(Boolean).join('\n'),
    needs: { ...parseNeeds(old?.needs), ...Object.fromEntries(Object.entries(needs).filter(([, v]) => (Array.isArray(v) ? v.length : v))) } as Prisma.InputJsonObject,
    ...(slots.length && !(Array.isArray(old?.slots) && old.slots.length) ? { slots: slots as unknown as Prisma.InputJsonArray } : {}),
  };
  if (brand?.category && !old?.category) fill.category = brand.category;
  const b = old
    ? await db.matchBrief.update({ where: { id: old.id }, data: fill })
    : await db.matchBrief.create({ data: { ...fill, name: d.name || 'Đợt mới', createdById: me.id } });
  await audit(me.id, 'MatchBrief', b.id, 'AI đọc brief', up ? { file: up.name, size: up.size } : undefined);
  revalidatePath('/matching');
  const miss = [!b.brandId && 'brand', !b.productId && 'sản phẩm', !b.airMonth && 'tháng air'].filter(Boolean);
  redirect(back(b.id, 1, `&msg=${encodeURIComponent(`AI đã điền yêu cầu từ brief. Kiểm tra lại rồi bấm Lưu${miss.length ? `; còn thiếu: ${miss.join(', ')}` : ''}.`)}`));
}

/** AI gợi ý "Tone khớp brand" (1–5, kèm lý do) cho top N KOC chưa được AI chấm. Chỉ là gợi ý: B2C vẫn phải tự chấm ở bước 5. */
export async function aiScoreFit(_: string | null, fd: FormData): Promise<string | null> {
  const me = await requireUser();
  if (!(await aiOn())) return 'Chưa gắn key Claude (Phân quyền → Tích hợp → API AI).';
  const briefId = str(fd, 'briefId');
  const top = Math.min(Math.max(optInt(fd, 'top') || 100, 1), 200);
  const b = await loadBrief(briefId);
  if (!b) return 'Không có đợt này.';
  const nd = parseNeeds(b.needs);
  const requirement = [
    `Brand: ${b.brandRef?.name ?? b.brand ?? '—'}${b.product ? ` · sản phẩm: ${b.product.name}` : ''}${b.brandRef?.category ? ` · ngành: ${b.brandRef.category}` : ''}`,
    nd.summary && `Yêu cầu: ${nd.summary}`, nd.usp && `Thông điệp: ${nd.usp}`, nd.tone && `Tone: ${nd.tone}`,
    (nd.targetGender || nd.ageMin || nd.ageMax) && `Khách mục tiêu: ${[nd.targetGender, nd.ageMin || nd.ageMax ? `${nd.ageMin ?? '?'}–${nd.ageMax ?? '?'} tuổi` : ''].filter(Boolean).join(', ')}`,
    nd.competitors?.length && `Đối thủ: ${nd.competitors.join(', ')}`, nd.exclusions?.length && `Không muốn: ${nd.exclusions.join('; ')}`,
    !nd.summary && b.plan && `Brief: ${b.plan.slice(0, 3000)}`,
  ].filter(Boolean).join('\n');
  const cands = await db.$queryRaw<{ id: string }[]>`
    select id from "MatchCandidate" where "briefId" = ${briefId} and stage in ('POOL', 'SHORTLIST', 'CONFIRMED')
      and coalesce(manual->'A3'->>'by', '') <> 'AI'
    order by total desc nulls last, (score->>'total')::float desc nulls last limit ${top}`;
  if (!cands.length) return 'Không còn KOC nào cần AI chấm (KOC đang xét đều đã được chấm).';
  const rows = await db.matchCandidate.findMany({ where: { id: { in: cands.map((c) => c.id) } } });
  const items: FitInput[] = rows.map((c) => {
    const d = (c.data ?? {}) as { name?: string; kwHits?: string[]; metrics?: { followers?: number | null; gmv?: number | null; female?: number | null; categories?: { name: string; share: number }[] | null; brands?: string[]; topVideos?: { title: string; products?: string | null }[] } | null };
    const m = d.metrics;
    return {
      handle: c.handle, name: d.name ?? c.handle, followers: m?.followers ?? null, gmv30: m?.gmv ? Math.round(m.gmv) : null,
      categories: (m?.categories ?? []).slice(0, 3).map((x) => `${x.name} ${Math.round(x.share * 100)}%`),
      videos: (m?.topVideos ?? []).slice(0, 5).map((v) => `${v.title.slice(0, 100)}${v.products ? ` [SP: ${v.products.slice(0, 80)}]` : ''}`),
      brands: (m?.brands ?? []).slice(0, 10), audience: m?.female != null ? `${Math.round(m.female * 100)}% nữ` : null, keywordHits: d.kwHits ?? [],
    };
  });
  let fits;
  try {
    fits = await rankFit(requirement, items);
  } catch (e) {
    return `AI chưa chấm được: ${e instanceof Error ? e.message : String(e)}`;
  }
  const byHandle = new Map(rows.map((c) => [c.handle, c.id]));
  const patches = new Map<string, Manual>();
  for (const f of fits) {
    const id = byHandle.get(f.handle);
    if (id) patches.set(id, { A3: { score: f.score, note: f.reason.slice(0, 300), by: 'AI' } });
  }
  const n = await rescoreMany(briefId, patches);
  await audit(me.id, 'MatchBrief', briefId, 'AI gợi ý Tone khớp brand', { n });
  revalidatePath(`/matching/${briefId}`);
  redirect(back(briefId, 3, `&msg=${encodeURIComponent(`AI đã gợi ý Tone khớp brand cho ${n} KOC. Xếp theo gợi ý này ở ô sắp xếp; B2C chấm chính thức ở bước 5.`)}`));
}

// ---------------------------------------------------------------- Thao tác trên ứng viên
/**
 * Ứng viên của thao tác: nút trên dòng gửi "one", popup gửi "cid". done(): đóng popup, về danh sách kèm thông báo;
 * fail(): mở lại đúng popup (m) kèm lỗi.
 */
async function candidate(fd: FormData) {
  const me = await requireUser();
  const c = await db.matchCandidate.findUniqueOrThrow({ where: { id: str(fd, 'one') || str(fd, 'cid') } });
  const step = str(fd, 'step') || 2;
  const page = str(fd, 'page') ? `&page=${str(fd, 'page')}` : '';
  return {
    me, c,
    done: (msg: string) => back(c.briefId, step, `${page}&msg=${encodeURIComponent(msg)}`),
    fail: (err: string) => back(c.briefId, step, `${page}&c=${c.id}&m=${str(fd, 'm') || 'detail'}&err=${encodeURIComponent(err)}`),
  };
}
const reject = (id: string, me: Me, code: string, reason: string) =>
  db.matchCandidate.update({ where: { id }, data: { stage: 'REJECTED', rejectCode: code, reason: reason.slice(0, 500), updatedById: me.id } });
/** Ngoại lệ (I-26): người có quyền duyệt list, hoặc người duyệt ngoại lệ ghi ở quy tắc brand. */
async function canException(me: Me, briefId: string) {
  if (can(me, 'match.approve')) return true;
  const b = await loadBrief(briefId);
  return parseRules(b?.brandRef?.rules).exceptionApprover === me.id;
}

/** KOC trong kho chưa có ở Danh bạ: tạo hồ sơ khi được chọn để liên hệ, listing, job dùng được. */
async function ensureKoc(c: { id: string; platform: string; handle: string; kocId: string | null; data: Prisma.JsonValue }) {
  if (c.kocId) return c.kocId;
  const w = await db.warehouseCreator.findUnique({ where: { platform_handle: { platform: c.platform, handle: c.handle } } });
  const d = (c.data ?? {}) as { name?: string };
  const k = await db.koc.upsert({
    where: { platform_handle: { platform: c.platform, handle: c.handle } },
    create: {
      platform: c.platform, handle: c.handle, name: w?.nickname ?? d.name ?? c.handle, nickname: w?.nickname, avatarUrl: w?.avatarUrl, followers: w?.followers,
      channelUrl: w?.url, rateCard: w?.castFee, note: 'Thêm từ kho dữ liệu khi được chọn ở Creator matching',
    },
    update: {},
  });
  await db.matchCandidate.update({ where: { id: c.id }, data: { kocId: k.id } });
  return k.id;
}

/**
 * Bước 2: chọn KOC để hỏi giá (một KOC qua nút "Chọn", các KOC đã tick, hoặc top N theo điểm). Chọn nghĩa là Booker đã xem kênh,
 * không thấy vi phạm nội dung: ghi các mục kiểm tra nội dung là "Không vi phạm".
 */
export async function pick(fd: FormData) {
  const me = await requireUser();
  const briefId = str(fd, 'briefId');
  const top = optInt(fd, 'top');
  const ids = str(fd, 'one') ? [str(fd, 'one')] : fd.getAll('cid').map(String);
  const list = top
    ? await db.matchCandidate.findMany({ where: { briefId, stage: 'POOL' }, orderBy: [{ total: { sort: 'desc', nulls: 'last' } }], take: top })
    : await db.matchCandidate.findMany({ where: { briefId, stage: 'POOL', id: { in: ids } } });
  if (!list.length) redirect(back(briefId, 3, `&msg=${encodeURIComponent('Chưa tick KOC nào (chỉ chọn được KOC đang xét).')}`));
  const b = (await loadBrief(briefId))!;
  const codes = contentChecksFor(b);
  const at = new Date().toISOString();
  for (const c of list) {
    await ensureKoc(c);
    const checks = { ...((c.checks ?? {}) as Record<string, Check>) };
    for (const k of codes) checks[k] ??= { ok: true, note: 'Đã xem kênh khi chọn', by: me.name ?? me.id, at };
    await db.matchCandidate.update({ where: { id: c.id }, data: { stage: 'SHORTLIST', checks: checks as Prisma.InputJsonObject, updatedById: me.id } });
  }
  await audit(me.id, 'MatchBrief', briefId, 'Chọn KOC', { n: list.length });
  revalidatePath(`/matching/${briefId}`);
  redirect(back(briefId, 3, `${str(fd, 'page') ? `&page=${str(fd, 'page')}` : ''}&msg=${encodeURIComponent(`Đã chọn ${list.length === 1 ? `@${list[0].handle}` : `${list.length} KOC`}. Hỏi giá ở bước 4.`)}`));
}

export async function unshortlist(fd: FormData) {
  const { me, c, done } = await candidate(fd);
  if (c.stage === 'SHORTLIST') await db.matchCandidate.update({ where: { id: c.id }, data: { stage: 'POOL', updatedById: me.id } });
  revalidatePath(`/matching/${c.briefId}`);
  redirect(done(`Đã bỏ chọn @${c.handle}.`));
}

/**
 * Bước 4: giá và cam kết KOC báo. Có giá + cam kết không đăng đối thủ (+ ads code khi brand chạy GMV Max) thì KOC tự sang
 * "Đã báo giá"; khai báo trượt mã loại (K8, K12, K14) thì loại luôn.
 */
export async function saveDeclare(fd: FormData) {
  const { me, c, done, fail } = await candidate(fd);
  const yesNo = (k: string) => (str(fd, k) === 'yes' ? true : str(fd, k) === 'no' ? false : undefined);
  const quote = optInt(fd, 'quote'), adsDays = optInt(fd, 'adsDays'), revisions = optInt(fd, 'revisions');
  if ([quote, adsDays, revisions].some(Number.isNaN)) redirect(fail('Giá, số ngày chạy ads, số lần sửa phải là số nguyên.'));
  const old = (c.declare ?? {}) as Declare;
  const declare: Declare = {
    ...old, declared: true, quote: quote ?? undefined, priceType: str(fd, 'priceType') || old.priceType || 'Video', adsCode: yesNo('adsCode'), noCompetitor: yesNo('noCompetitor'),
    ...(fd.has('adsDays') ? { adsDays: adsDays ?? undefined } : {}), ...(fd.has('certificate') ? { certificate: str(fd, 'certificate') || undefined } : {}),
    ...(fd.has('more') ? { revisions: revisions ?? undefined, sample: yesNo('sample'), reup: fd.getAll('reup').map(String), note: str(fd, 'note') || undefined } : {}),
  };
  const { e } = await rescore(c.id, { declare });
  const ko = e?.declKo[0];
  if (ko) {
    await reject(c.id, me, ko.code, ko.detail);
    revalidatePath(`/matching/${c.briefId}`);
    redirect(done(`@${c.handle} bị loại: ${ko.detail}.`));
  }
  const b = (await loadBrief(c.briefId))!;
  const missing = [!declare.quote && 'giá', declare.noCompetitor === undefined && 'cam kết không đăng đối thủ', b.gmvMax && declare.adsCode === undefined && 'cho chạy ads'].filter(Boolean);
  let msg = `Đã lưu giá @${c.handle}.`;
  if (c.stage === 'SHORTLIST' && !missing.length) {
    await db.matchCandidate.update({ where: { id: c.id }, data: { stage: 'CONFIRMED', updatedById: me.id } });
    msg += ' KOC chuyển sang "Đã báo giá", chấm điểm ở bước 5.';
  } else if (missing.length) msg += ` Còn thiếu ${missing.join(', ')} để chuyển "Đã báo giá".`;
  await db.matchCandidate.update({ where: { id: c.id }, data: { updatedById: me.id } });
  revalidatePath(`/matching/${c.briefId}`);
  redirect(done(msg));
}

/**
 * Bước 4: nhập giá nhiều KOC ngay trên bảng (q|id giá, pt|id loại giá, nc|id cam kết không đăng đối thủ, ads|id ads code), một nút Lưu.
 * Chỉ ghi dòng có thay đổi; luật như saveDeclare: khai báo trượt mã loại thì loại luôn, đủ giá + cam kết thì sang "Đã báo giá".
 */
export async function saveQuotes(fd: FormData) {
  const me = await requireUser();
  const briefId = str(fd, 'briefId');
  const page = str(fd, 'page') ? `&page=${str(fd, 'page')}` : '';
  const ids = [...new Set(fd.getAll('row').map(String))];
  const cands = await db.matchCandidate.findMany({ where: { briefId, id: { in: ids }, stage: { in: ['SHORTLIST', 'CONFIRMED'] } } });
  const b = (await loadBrief(briefId))!;
  const yn = (k: string) => (str(fd, k) === 'yes' ? true : str(fd, k) === 'no' ? false : undefined);
  let saved = 0, confirmed = 0;
  const notes: string[] = [];
  for (const c of cands) {
    const old = (c.declare ?? {}) as Declare;
    const raw = str(fd, `q|${c.id}`).replace(/[.,\s₫đ]/g, '');
    const quote = raw ? Number(raw) : undefined;
    if (quote !== undefined && !(Number.isInteger(quote) && quote > 0)) redirect(back(briefId, 4, `${page}&err=${encodeURIComponent(`Giá của @${c.handle} phải là số tiền (₫).`)}`));
    const next: Declare = { ...old, quote, priceType: str(fd, `pt|${c.id}`) || old.priceType || 'Video', noCompetitor: yn(`nc|${c.id}`), adsCode: yn(`ads|${c.id}`) };
    if (next.quote === old.quote && next.priceType === (old.priceType ?? 'Video') && next.noCompetitor === old.noCompetitor && next.adsCode === old.adsCode) continue;
    next.declared = true;
    const { e } = await rescore(c.id, { declare: next });
    saved++;
    const ko = e?.declKo[0];
    if (ko) { await reject(c.id, me, ko.code, ko.detail); notes.push(`@${c.handle} bị loại: ${ko.detail}`); continue; }
    const ready = !!next.quote && next.noCompetitor !== undefined && (!b.gmvMax || next.adsCode !== undefined);
    if (c.stage === 'SHORTLIST' && ready) confirmed++;
    await db.matchCandidate.update({ where: { id: c.id }, data: { ...(c.stage === 'SHORTLIST' && ready ? { stage: 'CONFIRMED' as const } : {}), updatedById: me.id } });
  }
  if (saved) await audit(me.id, 'MatchBrief', briefId, 'Nhập giá trên bảng', { saved, confirmed });
  revalidatePath(`/matching/${briefId}`);
  const msg = !saved ? 'Không có giá nào thay đổi.' : `Đã lưu ${saved} KOC${confirmed ? `, ${confirmed} KOC chuyển "Đã báo giá"` : ''}.${notes.length ? ` ${notes.join('; ')}.` : ''}`;
  redirect(back(briefId, 4, `${page}&msg=${encodeURIComponent(msg)}`));
}

/**
 * Bước 5: Booker nhập số liệu còn thiếu (lưu vào hồ sơ KOC ở Danh bạ, dùng lại cho mọi đợt) và chấm 1–5 các mục xem bằng mắt.
 * Không tạm tính: mục bỏ trống vẫn là "còn thiếu". KOC có ở đợt khác thì chấm lại luôn ở đó (chạy sau khi trả trang).
 */
export async function saveManual(fd: FormData) {
  const { me, c, done, fail } = await candidate(fd);
  const at = new Date().toISOString(), by = me.name ?? me.id;
  const booker: NonNullable<KocMetrics['booker']> = {};
  for (const x of METRIC_INPUTS) {
    const raw = str(fd, `metric|${x.key}`).trim();
    if (!raw) continue;
    if (x.unit === 'chữ') { booker[x.key] = { v: raw.slice(0, 80), at, by }; continue; }
    // % cho phép số thập phân ("5,4"); tiền / số đếm bỏ dấu chấm, phẩy ngăn cách hàng nghìn ("120.000").
    const n = x.unit === '%' ? Number(raw.replace(',', '.').replace('%', '')) : Number(raw.replace(/[.,\s₫đ]/g, ''));
    if (!Number.isFinite(n) || n <= 0 || (x.unit === '%' && n > 100)) redirect(fail(`${x.label}: nhập số hợp lệ${x.unit === '%' ? ' từ 0 đến 100' : ''}.`));
    booker[x.key] = { v: x.unit === '%' ? Math.round(n * 10) / 1000 : Math.round(n), at, by };
  }
  const kl = str(fd, 'koc|kl'), niche = str(fd, 'koc|niche').trim().slice(0, 80);
  const kocChanged = Object.keys(booker).length > 0 || (KL_LEVELS as readonly string[]).includes(kl) || !!niche;
  if (kocChanged) {
    const kocId = await ensureKoc(c);
    const k = await db.koc.findUniqueOrThrow({ where: { id: kocId }, select: { metrics: true } });
    const km = (k.metrics ?? {}) as KocMetrics;
    await db.koc.update({
      where: { id: kocId },
      data: {
        ...(Object.keys(booker).length ? { metrics: { ...km, booker: { ...km.booker, ...booker } } as Prisma.InputJsonObject } : {}),
        ...((KL_LEVELS as readonly string[]).includes(kl) ? { kl } : {}), ...(niche ? { niche } : {}),
      },
    });
  }

  const old = (c.manual ?? {}) as Manual;
  const manual: Manual = { ...old };
  for (const cr of ALL_CRITERIA) {
    if (!fd.has(`score|${cr.id}`)) continue;
    const v = Number(str(fd, `score|${cr.id}`));
    const note = str(fd, `snote|${cr.id}`).slice(0, 300) || undefined;
    // "Chưa chấm": bỏ điểm Booker (gợi ý của AI giữ lại). Điểm giống lần trước thì giữ nguyên người chấm.
    if (!(Number.isInteger(v) && v >= 1 && v <= 5)) { if (old[cr.id]?.by !== 'AI') delete manual[cr.id]; continue; }
    // Sửa điểm hệ thống tự chấm: bắt buộc ghi lý do (để người xem biết vì sao khác số liệu).
    if (fd.has(`override|${cr.id}`) && !note && !(old[cr.id] && old[cr.id].by !== 'AI' && old[cr.id].score === v)) redirect(fail(`Sửa điểm "${cr.label}": ghi lý do sửa.`));
    const prev = old[cr.id];
    manual[cr.id] = prev && prev.by !== 'AI' && prev.score === v && (prev.note ?? undefined) === note ? prev : { score: v, note, by };
  }
  // Booker nhập số cho tiêu chí nào thì máy chấm theo số: bỏ điểm cảm nhận của tiêu chí đó.
  for (const [id, keys] of Object.entries(CRIT_INPUTS)) if (keys.some((k) => booker[k]) && manual[id]?.by !== 'AI') delete manual[id];
  const { e } = await rescore(c.id, { manual });
  const sc = e?.score;
  let msg = !sc ? `Đã lưu @${c.handle}.`
    : sc.complete ? `Đã đủ điểm @${c.handle}: ${Math.round(sc.total!)}/100 (${sc.tier}).`
    : `Đã lưu @${c.handle}. Còn thiếu ${sc.missing.length} mục: ${sc.missing.map((x) => x.label).join(', ')}.`;
  if (sc?.mustFail.length && ['POOL', 'SHORTLIST', 'CONFIRMED'].includes(c.stage)) {
    await reject(c.id, me, 'G0', sc.mustFail.join('; '));
    msg = `@${c.handle} bị loại: trượt yêu cầu bắt buộc của brand (${sc.mustFail.join('; ')}).`;
  }
  await db.matchCandidate.update({ where: { id: c.id }, data: { updatedById: me.id } });
  if (kocChanged) {
    // Số liệu mới của KOC: chấm lại KOC này ở các đợt khác đang mở.
    const others = await db.matchCandidate.findMany({ where: { platform: c.platform, handle: c.handle, id: { not: c.id }, stage: { in: ['POOL', 'SHORTLIST', 'CONFIRMED', 'APPROVED'] } }, select: { id: true } });
    if (others.length) after(async () => { for (const o of others) await rescore(o.id).catch(() => null); });
  }
  revalidatePath(`/matching/${c.briefId}`);
  redirect(done(msg));
}

/** Loại tay ở bất kỳ bước nào: chọn nhóm lý do và B2C bắt buộc nhập lý do. Lý do về nội dung kênh ghi luôn vào mục kiểm tra nội dung. */
export async function rejectCandidate(fd: FormData) {
  const { me, c, done, fail } = await candidate(fd);
  const code = str(fd, 'code');
  if (!(code in KO)) redirect(fail('Chọn nhóm lý do loại.'));
  // Đã chọn nhóm lý do thì ghi chú không bắt buộc; "Lý do khác" phải ghi rõ.
  const reason = str(fd, 'reason') || (code === 'OTHER' ? '' : KO[code as keyof typeof KO].label);
  if (!reason) redirect(fail('Chọn "Lý do khác" thì ghi rõ lý do.'));
  if ((CONTENT_CHECKS as readonly string[]).includes(code)) {
    const checks = { ...((c.checks ?? {}) as Record<string, Check>), [code]: { ok: false, note: reason, by: me.name ?? me.id, at: new Date().toISOString() } };
    await db.matchCandidate.update({ where: { id: c.id }, data: { checks: checks as Prisma.InputJsonObject } });
  }
  await reject(c.id, me, code, reason);
  await audit(me.id, 'MatchBrief', c.briefId, 'Loại KOC', { handle: c.handle, code, reason });
  revalidatePath(`/matching/${c.briefId}`);
  redirect(done(`Đã loại @${c.handle}: ${reason}.`));
}

/** Khôi phục KOC đã loại về "Đang xét" (lượt chấm lại quyết định Đang xét hay Hệ thống loại). */
export async function restoreCandidate(fd: FormData) {
  const { me, c, done } = await candidate(fd);
  const checks = Object.fromEntries(Object.entries((c.checks ?? {}) as Record<string, Check>).filter(([, v]) => v.ok));
  const { e, ctx } = await rescore(c.id);
  const stage = e ? stageAfterRun({ stage: 'POOL', exception: c.exception }, e, e.ko.length > 0 || e.score.mustFail.length > 0, ctx.include.has(c.handle)) : 'POOL';
  await db.matchCandidate.update({ where: { id: c.id }, data: { stage, rejectCode: null, reason: null, checks, updatedById: me.id } });
  await audit(me.id, 'MatchBrief', c.briefId, 'Khôi phục KOC', { handle: c.handle });
  revalidatePath(`/matching/${c.briefId}`);
  redirect(done(`Đã khôi phục @${c.handle}.`));
}

/** Giữ lại KOC bị hệ thống loại (ngoại lệ, I-26). */
export async function keepException(fd: FormData) {
  const { me, c, done, fail } = await candidate(fd);
  if (!(await canException(me, c.briefId))) redirect(fail('Chỉ Lead B2C hoặc người duyệt của brand được giữ lại KOC bị loại.'));
  const reason = str(fd, 'reason');
  if (!reason) redirect(fail('Ghi lý do giữ lại.'));
  await db.matchCandidate.update({ where: { id: c.id }, data: { stage: 'POOL', exception: `${reason} · ${me.name ?? me.id} ${new Date().toLocaleDateString('vi-VN')}`, updatedById: me.id } });
  await audit(me.id, 'MatchBrief', c.briefId, 'Giữ ngoại lệ', { handle: c.handle, reason });
  revalidatePath(`/matching/${c.briefId}`);
  redirect(done(`Đã giữ lại @${c.handle}: KOC về "Đang xét".`));
}

// ---------------------------------------------------------------- Bước 5: tick KOC đủ tiêu chí → đẩy sang Listing (bỏ bước Lead duyệt, feedback B2C 01/12/2026)
/**
 * B2C tick KOC ở bảng "Đủ tiêu chí" rồi đẩy sang một đợt listing (tạo mới hoặc chọn đợt có sẵn). KOC chưa đủ tiêu chí không đẩy được.
 * KOC đẩy rồi có trạng thái APPROVED ("Đã đẩy Listing"); "return|id" đưa KOC về lại "Đang hỏi giá" (chưa xoá khỏi listing).
 */
export async function pushToListing(fd: FormData) {
  const me = await requireUser();
  const briefId = str(fd, 'briefId');
  const to = (msg: string) => back(briefId, 5, `&msg=${encodeURIComponent(msg)}`);
  const [rowAction, rowId] = str(fd, 'row').split('|');
  if (rowAction === 'return') {
    const n = (await db.matchCandidate.updateMany({ where: { briefId, id: rowId, stage: 'APPROVED' }, data: { stage: 'SHORTLIST', approvedById: null, approvedAt: null, updatedById: me.id } })).count;
    await audit(me.id, 'MatchBrief', briefId, 'Bỏ đẩy Listing', { n });
    revalidatePath(`/matching/${briefId}`);
    redirect(to(n ? 'Đã đưa KOC về "Đang hỏi giá". KOC vẫn còn trong đợt listing, xoá ở Listing nếu cần.' : 'Không có KOC nào thay đổi.'));
  }
  const ids = fd.getAll('cid').map(String);
  if (!ids.length) redirect(to('Tick chọn KOC trước.'));
  const cands = await db.matchCandidate.findMany({ where: { briefId, id: { in: ids }, stage: { in: ['SHORTLIST', 'CONFIRMED'] } } });
  const ok = cands.filter((c) => (c.score as ScoreResult | null)?.complete);
  if (!ok.length) redirect(to('KOC đã tick chưa đủ tiêu chí: hoàn tất điểm trước.'));
  const b = await db.matchBrief.findUniqueOrThrow({ where: { id: briefId }, include: { product: { include: { store: true } } } });
  let batchId = str(fd, 'batchId');
  if (!batchId || batchId === 'new') {
    const month = b.airMonth ?? new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 7);
    batchId = (await db.listingBatch.create({
      data: {
        name: str(fd, 'name') || b.name, month, brand: b.brand, product: b.product?.name ?? null, store: b.product?.store?.name ?? null,
        cr: b.product?.store?.cr ?? null, aov: b.aov ?? b.product?.store?.aov ?? null, planLineId: b.planLineId, briefId, createdById: me.id,
      },
    })).id;
  } else await db.listingBatch.updateMany({ where: { id: batchId, briefId: null }, data: { briefId } });
  const air = b.airMonth ? airDateOf(b.airMonth, b.airWeek) : null;
  for (const c of ok) {
    const kocId = await ensureKoc(c);
    const d = (c.declare ?? {}) as Declare;
    const s = (c.score ?? {}) as { recommend?: string | null; strengths?: string[] };
    await db.listingItem.upsert({
      where: { batchId_kocId: { batchId, kocId } },
      create: {
        batchId, kocId, createdById: me.id, priceType: d.priceType ?? 'Video', price: d.quote ?? null, recommendation: s.recommend ?? null,
        contentNote: s.strengths?.length ? `Điểm mạnh: ${s.strengths.join(', ')}` : null, planAirDate: air, status: 'Đang liên hệ',
      },
      update: { price: d.quote ?? undefined, recommendation: s.recommend ?? undefined },
    });
  }
  await db.matchCandidate.updateMany({ where: { id: { in: ok.map((c) => c.id) } }, data: { stage: 'APPROVED', approvedById: me.id, approvedAt: new Date(), updatedById: me.id } });
  await audit(me.id, 'MatchBrief', briefId, 'Đẩy KOC sang Listing', { batchId, n: ok.length });
  revalidatePath(`/matching/${briefId}`);
  revalidatePath(`/listing/${batchId}`);
  const skip = cands.length - ok.length;
  redirect(to(`Đã đẩy ${ok.length} KOC sang Listing.${skip ? ` ${skip} KOC chưa đủ tiêu chí nên chưa đẩy.` : ''}`));
}

// ---------------------------------------------------------------- Bước 6: đánh giá sau air
export async function saveOutcome(fd: FormData) {
  const { me, c, done } = await candidate(fd);
  const yn = (k: string) => (str(fd, k) === 'yes' ? true : str(fd, k) === 'no' ? false : null);
  const err = str(fd, 'contentError');
  const decision = str(fd, 'decision');
  const outcome: Outcome = {
    kpiMet: yn('kpiMet'), onTime: yn('onTime'), firstPass: yn('firstPass'), keptPublic: yn('keptPublic'),
    contentError: err in CONTENT_ERRORS ? (err as Outcome['contentError']) : null, decision: decision in DECISIONS ? (decision as Outcome['decision']) : null,
    note: str(fd, 'note').slice(0, 1000) || undefined, by: me.name ?? me.id, at: new Date().toISOString(),
  };
  await db.matchCandidate.update({ where: { id: c.id }, data: { outcome: outcome as Prisma.InputJsonObject, updatedById: me.id } });
  const kocId = c.kocId;
  const brief = await db.matchBrief.findUniqueOrThrow({ where: { id: c.briefId }, select: { brand: true, name: true } });
  // Rating Booker (I-53, nhóm E): một lượt cho mỗi KOC mỗi đợt.
  const stars = Number(str(fd, 'stars'));
  if (kocId && Number.isInteger(stars) && stars >= 1 && stars <= 5) {
    const tags = fd.getAll('tags').map(String).filter((t) => RATING_TAGS.some((x) => x.code === t));
    const data = { kocId, brand: brief.brand, stars, tags, note: outcome.note ?? null, evaluatorId: me.id, evaluatedAt: new Date() };
    await db.kocRating.upsert({ where: { dealId: `MC-${c.id}` }, create: { dealId: `MC-${c.id}`, ...data }, update: data });
  }
  if (kocId && outcome.decision === 'core') {
    const k = await db.koc.findUniqueOrThrow({ where: { id: kocId }, select: { tags: true } });
    if (!k.tags.includes('KOC core')) await db.koc.update({ where: { id: kocId }, data: { tags: [...k.tags, 'KOC core'] } });
  }
  if (kocId && outcome.decision === 'stop' && brief.brand) {
    await db.kocReview.create({
      data: { kocId, verdict: 'NOT_SUITABLE', brand: brief.brand, reasons: ['Khác (Ghi rõ ở phần ý kiến)'], note: `Đánh giá sau air (${brief.name}): dừng hợp tác. ${outcome.note ?? ''}`.trim(), source: 'Creator matching', reviewerId: me.id },
    });
  }
  await audit(me.id, 'MatchBrief', c.briefId, 'Đánh giá sau air', { handle: c.handle, decision: outcome.decision });
  revalidatePath(`/matching/${c.briefId}`);
  redirect(done(`Đã ghi kết quả @${c.handle}.`));
}
