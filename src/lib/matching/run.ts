// Chạy Creator matching cho một đợt (bước 2–3, chấm sơ bộ bước 5) và chấm lại một ứng viên sau mỗi thao tác của Booker.
// Lượt chạy giữ nguyên mọi thứ Booker đã nhập (kiểm tra nội dung, khai báo, điểm tay, ngoại lệ) và giai đoạn từ Shortlist trở đi.
import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { db } from '../db';
import { buildContext, loadBrief, loadSubjects, validHandle, type BriefFull } from './data';
import { enoughData, evaluate, likeness, type Evaluation, type Finding, type Subject } from './engine';
import { CONTENT_CHECKS, parseNeeds, type Declare, type Manual, type Stage } from './spec';

/**
 * Lượt tìm KOC chạy ngầm theo đợt: có mục không lỗi = đang chạy; có lỗi = lượt trước hỏng. Để trên globalThis cho action và trang thấy cùng một bản.
 * ponytail: trạng thái trong bộ nhớ, đủ khi chạy một container; nhiều instance thì chuyển sang cột trên MatchBrief.
 */
const g = globalThis as unknown as { matchRuns?: Map<string, { at: Date; error?: string }> };
export const matchRuns = (g.matchRuns ??= new Map());

/** Số liệu lưu kèm ứng viên để hiện mà không phải nạp lại. Video nổi bật không lưu (nặng, ghi chậm): lấy từ kho khi hiện (topVideosOf). */
function snapshot(s: Subject, e: Evaluation, like?: { v: number; seed: string } | null) {
  const m = s.metrics;
  return {
    ...(like && like.seed !== s.handle ? { like } : {}),
    name: s.name, avatarUrl: s.avatarUrl, niche: s.niche, kl: e.kl, klSource: e.klSource, price: e.price, priceSource: e.priceSource,
    metrics: m && { ...m, categories: m.categories?.slice(0, 5) ?? null, locations: m.locations?.slice(0, 5) ?? null, brands: m.brands.slice(0, 10), topVideos: [] },
    bookings: s.history.bookings.length, ratings: s.history.ratings.length, kwHits: s.kwHits?.length ? s.kwHits : undefined,
  };
}

/** Chấm lại một KOC: giữ độ giống KOC mẫu của lượt chạy (chỉ tính lại khi chạy cả đợt). */
const keepLike = (data: unknown) => ((data ?? {}) as { like?: { v: number; seed: string } }).like ?? null;

/** Mã loại tự động (bước 3) + nhóm 0 Bắt buộc không đạt. */
const autoKo = (e: Evaluation): Finding[] => [...e.ko, ...(e.score.mustFail.length ? [{ code: 'G0', detail: e.score.mustFail.join('; ') }] : [])];
/**
 * Cột total dùng để xếp hạng: null khi trượt tiêu chí bắt buộc hoặc chưa đủ số liệu (xếp sau, giữa nhóm đó vẫn theo điểm tạm).
 * Chưa đủ mục thì là điểm tạm trên phần đã có (không tạm tính mục thiếu).
 */
const rankTotal = (e: Evaluation) => (e.score.mustFail.length || !enoughData(e.score) ? null : e.score.total);

/** Trả kết quả (ghi ở đầu đợt) và thời gian từng khâu (ghi vào nhật ký để còn số đo khi container khởi động lại). */
export async function runMatching(briefId: string): Promise<{ note: string; timing: string }> {
  const t0 = Date.now();
  const brief = await loadBrief(briefId);
  if (!brief) throw new Error('Không có đợt này');
  const ctx = await buildContext(brief);
  const [subjects, existing] = await Promise.all([
    loadSubjects(ctx),
    db.matchCandidate.findMany({ where: { briefId }, select: { id: true, platform: true, handle: true, stage: true, kocId: true, checks: true, declare: true, manual: true, exception: true } }),
  ]);
  const t1 = Date.now();
  const ex = new Map(existing.map((c) => [`${c.platform}|${c.handle}`, c]));
  // KOC brand chỉ định làm mẫu: chấm độ giống cho mọi KOC (lọc / xếp "Giống KOC brand chỉ định").
  const seeds = subjects.filter((x) => ctx.include.has(x.handle));
  const seen = new Set<string>();
  const create: Record<string, unknown>[] = [];
  const update: Record<string, unknown>[] = [];
  let ko = 0, pool = 0, out = 0, fromWarehouse = 0;
  for (const s of subjects) {
    const key = `${s.platform}|${s.handle}`;
    const c = ex.get(key);
    const e = evaluate(s, ctx, (c?.declare ?? {}) as Declare, (c?.manual ?? {}) as Manual);
    seen.add(key);
    if (!s.kocId) fromWarehouse++;
    const kos = autoKo(e);
    const flags = e.outOfPool ? [{ code: 'POOL', detail: e.outOfPool }, ...e.flags] : e.flags;
    const stage = stageAfterRun(c, e, kos.length > 0, ctx.include.has(s.handle));
    if (stage === 'KO') ko++; else if (stage === 'POOL') pool++; else if (stage === 'OUT') out++;
    const row = {
      stage, kl: e.kl, data: snapshot(s, e, likeness(s.metrics, seeds)) as Prisma.InputJsonObject, knockouts: kos as unknown as Prisma.InputJsonArray,
      flags: flags as unknown as Prisma.InputJsonArray, score: e.score as unknown as Prisma.InputJsonObject, total: rankTotal(e), tier: e.score.tier,
    };
    if (c) update.push({ id: c.id, kocId: s.kocId, ...row });
    else create.push({ id: randomUUID(), briefId, platform: s.platform, handle: s.handle, kocId: s.kocId, ...row });
  }
  // Ứng viên cũ không còn trong dữ liệu lần này (creator rời kho / rời top theo GMV): không xoá, chuyển Ngoài pool nếu chưa qua bước 5.
  const stale = existing.filter((c) => !seen.has(`${c.platform}|${c.handle}`) && ['KO', 'POOL', 'OUT'].includes(c.stage)).map((c) => c.id);
  const t2 = Date.now();
  // Ghi cả lô bằng một câu SQL (JSON), 2 lô song song: 8 nghìn dòng 6,4 s → 1,1 s so với createMany (đo trên máy 02/12/2026).
  for (let i = 0; i < create.length; i += 1000) await Promise.all([bulkInsert(create.slice(i, i + 500)), bulkInsert(create.slice(i + 500, i + 1000))]);
  // Đợt mới thêm hàng nghìn dòng: cập nhật thống kê ngay. Thống kê cũ (planner tưởng đợt có 1 KOC) từng làm câu đề xuất bước 3 chạy 18 s.
  if (create.length >= 1000) await db.$executeRawUnsafe('ANALYZE "MatchCandidate"');
  // ponytail: 2 lô song song vì server DX có 2 CPU; tăng khi DB có thêm CPU.
  for (let i = 0; i < update.length; i += 1000) await Promise.all([bulkUpdate(update.slice(i, i + 500)), bulkUpdate(update.slice(i + 500, i + 1000))]);
  if (stale.length) {
    // ID kênh không phải tài khoản TikTok (tên chiến dịch / CTV ghi ở Lark): ghi rõ lý do, khác KOC rời kho.
    const bad = new Set(existing.filter((c) => !validHandle(c.platform, c.handle)).map((c) => c.id));
    const [junk, gone] = [stale.filter((x) => bad.has(x)), stale.filter((x) => !bad.has(x))];
    if (junk.length) await db.matchCandidate.updateMany({ where: { id: { in: junk } }, data: { stage: 'OUT', flags: [{ code: 'POOL', detail: 'ID kênh ở Danh bạ không phải tài khoản TikTok (tên chiến dịch / CTV / kênh remix ghi ở Lark)' }] } });
    if (gone.length) await db.matchCandidate.updateMany({ where: { id: { in: gone } }, data: { stage: 'OUT', flags: [{ code: 'POOL', detail: 'Không còn trong dữ liệu lần chạy này (rời kho hoặc ngoài top GMV của kho)' }] } });
    out += stale.length;
  }
  if (!brief.ranAt) await migrateDecisions(briefId);
  const fmt = (x: number) => x.toLocaleString('vi-VN');
  // "Tìm được" chỉ đếm KOC của lần này; KOC đã qua bước 3 (đã chọn trở đi) giữ trạng thái, dòng cũ không còn trong kết quả ghi riêng.
  const later = subjects.length - pool - ko - (out - stale.length);
  const note = `Tìm được ${fmt(subjects.length)} KOC (${fmt(fromWarehouse)} ngoài Danh bạ): ${fmt(pool)} đang xét, ${later ? `${fmt(later)} đã chọn / loại tay, ` : ''}${fmt(ko)} hệ thống loại, ${fmt(out - stale.length)} không khớp ngành / cấp KOC${stale.length ? `; ${fmt(stale.length)} KOC lần trước không còn trong kết quả` : ''}`;
  await db.matchBrief.update({ where: { id: briefId }, data: { ranAt: new Date(), runNote: note } });
  const timing = `nạp ${(t1 - t0) / 1000}s, chấm ${(t2 - t1) / 1000}s, ghi ${(Date.now() - t2) / 1000}s (${create.length} mới, ${update.length} cập nhật)`;
  console.log(`[matching] ${briefId}: ${timing}`);
  return { note, timing };
}

/**
 * Trạng thái sau lượt chạy: ứng viên đã qua bước 5 (shortlist trở đi) hoặc bị loại tay giữ nguyên;
 * còn lại: ngoài bộ lọc pool → OUT, trượt mã loại (không ngoại lệ, không được brand chỉ định) → KO, không thì POOL.
 */
export function stageAfterRun(c: { stage: string; exception: string | null } | undefined, e: Pick<Evaluation, 'outOfPool'>, hasKo: boolean, included: boolean): Stage {
  if (c && !['KO', 'POOL', 'OUT'].includes(c.stage)) return c.stage as Stage;
  if (c?.exception || included) return 'POOL';
  if (e.outOfPool) return 'OUT';
  return hasKo ? 'KO' : 'POOL';
}

/** Cập nhật một lô; dòng không đổi gì thì bỏ qua (đỡ ghi lại cả nghìn dòng khi bấm tìm lại mà yêu cầu không đổi). */
/** Thêm ứng viên mới cả lô (id tạo sẵn; checks / declare / manual / createdAt lấy mặc định của bảng). */
async function bulkInsert(rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  await db.$executeRaw`
    insert into "MatchCandidate" (id, "briefId", platform, handle, "kocId", stage, kl, data, knockouts, flags, score, total, tier, "updatedAt")
    select x.id, x."briefId", x.platform, x.handle, x."kocId", x.stage, x.kl, x.data, x.knockouts, x.flags, x.score, x.total, x.tier, now()
    from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as x(id text, "briefId" text, platform text, handle text, "kocId" text, stage text, kl text, data jsonb, knockouts jsonb, flags jsonb, score jsonb, total float8, tier text)
    on conflict ("briefId", platform, handle) do nothing`;
}

async function bulkUpdate(rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  await db.$executeRaw`
    update "MatchCandidate" c set stage = x.stage, kl = x.kl, data = x.data, knockouts = x.knockouts, flags = x.flags, score = x.score,
      total = x.total, tier = x.tier, "kocId" = coalesce(x."kocId", c."kocId"), "updatedAt" = now()
    from jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) as x(id text, stage text, kl text, data jsonb, knockouts jsonb, flags jsonb, score jsonb, total float8, tier text, "kocId" text)
    where c.id = x.id and (c.stage, c.kl, c.data, c.knockouts, c.flags, c.score, c.total, c.tier, c."kocId")
      is distinct from (x.stage, x.kl, x.data, x.knockouts, x.flags, x.score, x.total, x.tier, coalesce(x."kocId", c."kocId"))`;
}

/** Quyết định chọn / loại của bản matching cũ (MatchDecision) chuyển thành Shortlist / Đã loại ở lượt chạy đầu. */
async function migrateDecisions(briefId: string) {
  const decisions = await db.matchDecision.findMany({ where: { briefId } });
  if (!decisions.length) return;
  const kocs = await db.koc.findMany({ where: { id: { in: decisions.map((d) => d.kocId) } }, select: { id: true, handle: true, platform: true } });
  for (const d of decisions) {
    const k = kocs.find((x) => x.id === d.kocId);
    if (!k) continue;
    const data = d.decision === 'pick' ? { stage: 'SHORTLIST' } : { stage: 'REJECTED', rejectCode: 'OTHER', reason: d.reason };
    await db.matchCandidate.updateMany({ where: { briefId, platform: k.platform, handle: k.handle }, data: { ...data, kocId: k.id, updatedById: d.byId } });
  }
}

/** Chấm lại một ứng viên với khai báo / điểm tay mới. Trả đánh giá để action quyết định chuyển giai đoạn. */
export async function rescore(candidateId: string, patch: { declare?: Declare; manual?: Manual } = {}) {
  const c = await db.matchCandidate.findUniqueOrThrow({ where: { id: candidateId } });
  const brief = (await loadBrief(c.briefId)) as BriefFull;
  const ctx = await buildContext(brief);
  const [s] = (await loadSubjects(ctx, [c.handle])).filter((x) => x.platform === c.platform);
  const declare = patch.declare ?? ((c.declare ?? {}) as Declare);
  const manual = patch.manual ?? ((c.manual ?? {}) as Manual);
  if (!s) return { c, e: null, ctx };
  const e = evaluate(s, ctx, declare, manual);
  await db.matchCandidate.update({
    where: { id: c.id },
    data: {
      declare: declare as Prisma.InputJsonObject, manual: manual as Prisma.InputJsonObject, kl: e.kl, kocId: c.kocId ?? s.kocId,
      data: snapshot(s, e, keepLike(c.data)) as Prisma.InputJsonObject, knockouts: autoKo(e) as unknown as Prisma.InputJsonArray,
      flags: e.flags as unknown as Prisma.InputJsonArray, score: e.score as unknown as Prisma.InputJsonObject, total: rankTotal(e), tier: e.score.tier,
    },
  });
  return { c, e, ctx };
}

/**
 * Ghi điểm tay của nhiều ứng viên một lượt (AI chấm "Hợp nội dung brand") rồi chấm lại: nạp đợt, ngữ cảnh và số liệu một lần.
 * Không đổi trạng thái; KOC trượt tiêu chí bắt buộc vẫn do Booker loại tay như chấm tay thường.
 */
export async function rescoreMany(briefId: string, patches: Map<string, Manual>) {
  const brief = (await loadBrief(briefId)) as BriefFull;
  const ctx = await buildContext(brief);
  const cands = await db.matchCandidate.findMany({ where: { briefId, id: { in: [...patches.keys()] } } });
  const subjects = await loadSubjects(ctx, [...new Set(cands.map((c) => c.handle))]);
  let n = 0;
  for (const c of cands) {
    const s = subjects.find((x) => x.platform === c.platform && x.handle === c.handle);
    if (!s) continue;
    const manual = { ...((c.manual ?? {}) as Manual), ...patches.get(c.id) };
    const e = evaluate(s, ctx, (c.declare ?? {}) as Declare, manual);
    await db.matchCandidate.update({
      where: { id: c.id },
      data: {
        manual: manual as Prisma.InputJsonObject, kl: e.kl, data: snapshot(s, e, keepLike(c.data)) as Prisma.InputJsonObject,
        knockouts: autoKo(e) as unknown as Prisma.InputJsonArray, flags: e.flags as unknown as Prisma.InputJsonArray,
        score: e.score as unknown as Prisma.InputJsonObject, total: rankTotal(e), tier: e.score.tier,
      },
    });
    n++;
  }
  return n;
}

/** Mã kiểm tra nội dung áp cho đợt: K3 khi brand bật, K11 khi SKU có trường hợp loại. */
export const contentChecksFor = (b: BriefFull) =>
  CONTENT_CHECKS.filter((k) => (k !== 'K3' || (b.brandRef?.rules as { k3?: boolean } | null)?.k3 === true)
    && (k !== 'K11' || (b.product?.exclusions.length ?? 0) > 0 || (parseNeeds(b.needs).exclusions?.length ?? 0) > 0));
