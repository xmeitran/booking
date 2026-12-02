import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Prisma, type MatchCandidate } from '@prisma/client';
import { ActionForm, AutoRefresh } from '@/components/ui';
import { Pager, pageOf } from '@/components/Pager';
import { db } from '@/lib/db';
import { fmtDate, fmtNum, fmtPct, fmtShort, fmtVnd, fmtVndShort } from '@/lib/format';
import { FEE_DIVISOR } from '@/lib/koc/kocInsights';
import { PRICE_TYPES } from '@/lib/booking/listing';
import { aiOn } from '@/lib/matching/ai';
import type { Finding, ScoreResult } from '@/lib/matching/engine';
import { KW_CAP, planSlots, POOL_CAP, poolMinFollowers, topVideosOf } from '@/lib/matching/data';
import { contentChecksFor, matchRuns } from '@/lib/matching/run';
import {
  capOf, criterion, DECISIONS, KL_LEVELS, KL_METRICS, KO, koLabel, KPI, OBJECTIVE_LABEL, parseKpi, parseNeeds, parseRules, parseSlots, STAGE_ORDER, STAGES, STEP_PICKED, STEP_WORKING, STEPS,
  type Declare, type KpiKey, type Outcome, type Slot, type Stage,
} from '@/lib/matching/spec';
import { categoryNames, categoryOf, splitCats } from '@/lib/matching/categories';
import { airResult, type DwhResult } from '@/lib/warehouse/bookingResults';
import { can, requireUser } from '@/lib/auth/session';
import { deleteBrief, pick, productsOf, pushToListing, restoreCandidate, runNow, saveQuotes, unshortlist } from '../actions';
import { AiBriefBox, BriefForm, type Inherit } from '../BriefForm';
import type { BrandOpt, ProductOpt } from '../ProductPicker';
import { Audience, channelUrl, CpvTag, currentStep, Findings, GroupStrip, KocCell, StageChip, Stepper, TierChip, Todo, TopCategory, Total, type CandData } from '../parts';
import { FILTER_KEYS, FilterBar, filterSql, hrefWith, orderSql, type Filters } from './filters';
import { CandidateDialog, type Mode } from './CandidateDialog';
import { SelectAll } from '@/components/SelectAll';

type Search = Filters & { step?: string; c?: string; m?: string; from?: string; page?: string; msg?: string; err?: string; edit?: string };

const PER = 50;
const hhmm = (d: Date) => d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });
/** Link cũ theo 10 bước (bookmark, listing) → bước mới. */
// Link cũ: luồng 10 bước (8–10) và 7 bước (bước 7 Sau khi air nay là bước 6; bước 6 Lead duyệt đã gộp vào bước 5).
const OLD_STEP: Record<number, number> = { 7: 6, 8: 5, 9: 5, 10: 6 };
/** Mọi bước dùng chung một thứ tự: KOC đi xa nhất lên đầu (STAGE_ORDER), cùng trạng thái thì điểm cao trước. */
const RANK = Prisma.raw(`case stage ${STAGE_ORDER.map((st, i) => `when '${st}' then ${i}`).join(' ')} else 99 end`);
const sd = (c: MatchCandidate) => ({ d: (c.data ?? {}) as CandData, s: (c.score ?? null) as ScoreResult | null, ko: (c.knockouts ?? []) as Finding[], flags: (c.flags ?? []) as Finding[] });
const air = (m: string | null, w: number | null) => (m ? `${m.split('-').reverse().join('/')}${w ? ` tuần ${w}` : ''}` : null);

export default async function BriefPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const me = await requireUser();
  const { id } = await params;
  const sp = await searchParams;
  const b = await db.matchBrief.findUnique({
    where: { id },
    include: { brandRef: true, product: { include: { store: true } }, createdBy: { select: { name: true } }, planLine: { include: { plan: { select: { id: true, name: true } } } } },
  });
  if (!b || b.template) notFound();
  const grouped = await db.matchCandidate.groupBy({ by: ['stage'], where: { briefId: id }, _count: true });
  const n = Object.fromEntries(grouped.map((g) => [g.stage, g._count])) as Partial<Record<Stage, number>>;
  const asked = Number(sp.step) || 0;
  const step = sp.edit ? 1 : Math.min(STEPS.length, Math.max(1, OLD_STEP[asked] ?? (asked || currentStep(b, n))));
  // Số trên từng bước = số KOC qua bước đó; danh sách của bước vẫn hiện đủ mọi KOC.
  const stepCounts: Record<number, number | undefined> = b.ranAt
    ? Object.fromEntries(Object.entries(STEP_PICKED).map(([k, st]) => [k, st.reduce((x, y) => x + (n[y] ?? 0), 0)]))
    : {};
  const page = pageOf(sp.page);
  const filters = FILTER_KEYS.flatMap((k) => (sp[k] ? [[k, sp[k]!] as [string, string]] : []));
  const base = `/matching/${id}?${new URLSearchParams([['step', String(step)], ...(sp.page ? [['page', sp.page]] : []), ...filters])}`;
  const pop = (cid: string, m: Mode) => `${base}&c=${cid}&m=${m}`;
  const listParams = new URLSearchParams([['step', String(step)], ...filters]);
  const editing = step === 1;
  const [brands, products, fromPlan, ai] = await Promise.all([
    editing ? db.brand.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, category: true } }) : [],
    editing && b.brandId ? productsOf(b.brandId) : [],
    editing && !parseSlots(b.slots).length ? planSlots(b.planLineId) : [],
    aiOn(),
  ]);
  const run = matchRuns.get(id);
  const running = !!run && !run.error;
  const ctx = { b, me, n, step, page, base, pop, listParams, sp, ai, running, form: { brands, products, fromPlan } };

  return (
    <>
      <Link href="/matching" className="text-xs text-ink-3 hover:text-ink">← Danh sách đợt</Link>
      <div className="mt-2 mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">{b.name}</h1>
          <p className="mt-0.5 text-[13px] text-ink-2">
            {[b.brand ?? 'Chưa chọn brand', b.product?.name, b.channel, OBJECTIVE_LABEL[b.objective] ?? b.objective, air(b.airMonth, b.airWeek) && `air ${air(b.airMonth, b.airWeek)}`].filter(Boolean).join(' · ')}
            <span className="text-ink-3"> · tạo bởi {b.createdBy.name ?? '—'}</span>
            {b.planLine && <> · từ plan <Link href={`/plan/${b.planLine.plan.id}`} className="link">{b.planLine.plan.name}</Link></>}
          </p>
          {b.runNote && <p className="mt-0.5 text-xs text-ink-3">Lần tìm gần nhất {fmtDate(b.ranAt)}: {b.runNote}</p>}
        </div>
        <div className="flex flex-wrap items-start gap-2">
          {step !== 1 && <Link href={`/matching/${id}?step=1`} className="btn">Sửa yêu cầu</Link>}
          <RunButton b={b} running={running} />
        </div>
      </div>
      <Stepper briefId={id} step={step} counts={stepCounts} />
      {run && (run.error
        ? <p role="alert" className="mb-3 rounded-md bg-critical-soft px-3 py-2 text-[13px] text-critical">Lượt tìm KOC lúc {hhmm(run.at)} bị lỗi: {run.error.replace(/^Lỗi: /, '')}</p>
        : <p role="status" className="mb-3 rounded-md bg-accent-soft px-3 py-2 text-[13px] text-accent"><AutoRefresh />Đang tìm và lọc KOC (bắt đầu {hhmm(run.at)}), thường dưới một phút. Bạn cứ xem các bước khác, trang tự cập nhật khi xong.</p>)}
      {(sp.msg || sp.err) && !sp.c && <p role="status" className={`mb-3 rounded-md px-3 py-2 text-[13px] ${sp.err || sp.msg?.startsWith('Lỗi') ? 'bg-critical-soft text-critical' : 'bg-positive-soft text-positive'}`}>{sp.err ?? sp.msg}</p>}

      {step === 1 && <Inputs {...ctx} />}
      {step === 2 && <FindFilter {...ctx} />}
      {step === 3 && <ContentCheck {...ctx} />}
      {step === 4 && <Quote {...ctx} />}
      {step === 5 && <Scoring {...ctx} />}
      {step === 6 && <AfterAir {...ctx} />}

      {sp.c && <CandidateDialog cid={sp.c} mode={(sp.m as Mode) || 'detail'} from={sp.from as Mode | undefined} brief={b} me={me} step={step} page={sp.page} base={base} err={sp.err} />}
    </>
  );
}

type Brief = NonNullable<Awaited<ReturnType<typeof db.matchBrief.findUnique<{ where: { id: string }; include: { brandRef: true; product: { include: { store: true } }; createdBy: { select: { name: true } }; planLine: { include: { plan: { select: { id: true; name: true } } } } } }>>>>;
type Ctx = {
  b: Brief; me: Awaited<ReturnType<typeof requireUser>>; n: Partial<Record<Stage, number>>; step: number; page: number; base: string; pop: (cid: string, m: Mode) => string;
  listParams: URLSearchParams; sp: Search; ai: boolean; running: boolean; form: { brands: BrandOpt[]; products: ProductOpt[]; fromPlan: Slot[] };
};

const Panel = ({ title, action, children }: { title: React.ReactNode; action?: React.ReactNode; children: React.ReactNode }) => (
  <section className="mb-4 rounded-lg border border-line bg-surface px-5 py-4 shadow-[0_1px_3px_rgba(16,24,40,0.08)]">
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">{title}</h2>{action}</div>
    {children}
  </section>
);
/** Nút Tìm KOC: chạy ngầm, đang chạy thì khoá. */
const RunButton = ({ b, running, small }: { b: Brief; running: boolean; small?: boolean }) => (
  <ActionForm action={runNow} className="flex max-w-72 flex-col items-end gap-1 text-right">
    <input type="hidden" name="id" value={b.id} />
    <button disabled={running} className={`btn btn-primary ${small ? 'h-8 px-3 text-xs' : ''}`} title="Tìm và lọc KOC theo yêu cầu. Những gì bạn đã làm (đã chọn, đã nhập giá…) được giữ nguyên.">
      {running ? 'Đang tìm KOC…' : b.ranAt ? 'Tìm lại KOC' : 'Tìm KOC'}
    </button>
  </ActionForm>
);
const NotRun = () => <p className="rounded-lg border border-dashed border-line bg-surface px-5 py-10 text-center text-ink-3">Chưa tìm KOC. Kiểm tra yêu cầu ở bước 1 rồi bấm "Tìm KOC" (góc trên bên phải).</p>;
/** Thanh nút nhỏ trên dòng. */
const Act = ({ children }: { children: React.ReactNode }) => <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">{children}</div>;
const sm = 'btn h-7 px-2.5 text-xs';

// ---------------------------------------------------------------- Bước 1. Yêu cầu
/** Nguồn số liệu và lần cập nhật gần nhất: nút ⓘ, bấm mới hiện (không chiếm chỗ trên màn). */
const SOURCES: [string, string, string][] = [
  ['warehouse-creators', 'Hồ sơ creator: follower, view, GMV, chân dung follower, video nổi bật', 'DWH · 9:30 mỗi sáng'],
  ['data-sources', 'Video, đơn, LIVE của KOC cho shop UpBase; CTR / CR; kết quả 30 ngày sau air; sản phẩm của shop', 'DWH · 6 giờ một lần'],
  ['bookings', 'Lịch sử book, giá chốt, KPI sau air', 'Lark · mỗi giờ'],
  ['plans', 'Plan order tổng: số KOC theo cấp KL1–KL7', 'Lark · mỗi giờ'],
];
async function SourceInfo() {
  const rows = await db.syncState.findMany({ where: { id: { in: SOURCES.map((x) => x[0]) } }, select: { id: true, finishedAt: true } });
  const at = new Map(rows.map((r) => [r.id, r.finishedAt]));
  return (
    <details className="relative">
      <summary className="btn h-8 cursor-pointer list-none px-2.5 text-xs" title="Số liệu lấy từ đâu, cập nhật lúc nào">ⓘ Nguồn số liệu</summary>
      <div className="absolute right-0 z-20 mt-1 w-[28rem] rounded-md border border-line-strong bg-surface p-3 text-xs shadow-lg">
        <table className="w-full"><tbody>
          {SOURCES.map(([id, what, where]) => (
            <tr key={id} className="border-b border-line last:border-0 align-top"><td className="py-1.5 pr-2">{what}<div className="text-ink-3">{where}</div></td><td className="py-1.5 text-right whitespace-nowrap text-ink-2">{at.get(id) ? `${fmtDate(at.get(id))} ${hhmm(at.get(id)!)}` : '—'}</td></tr>
          ))}
        </tbody></table>
        <p className="mt-2 text-ink-3">Nội dung video (phốt, nói quá, đối thủ) kho chưa có: Booker xem kênh ở bước 3. Giá và cam kết của KOC: ghi ở bước 4.</p>
      </div>
    </details>
  );
}

/** Bước 1: sửa yêu cầu ngay trên trang (không mở hộp thoại), gọn trên một màn hình. */
function Inputs({ b, me, ai, form }: Ctx) {
  const brand = b.brandRef;
  const p = b.product;
  const rules = parseRules(brand?.rules);
  const nd = parseNeeds(b.needs);
  const kls = KL_LEVELS.filter((lv) => rules.kl[lv]?.followersMin != null);
  // Thông tin khai ở Danh mục, luôn áp dụng cùng ô của đợt (buildContext): hiện dưới ô để thấy đủ.
  const inherit: Inherit = {
    gender: p?.targetGender, ageMin: p?.ageMin, ageMax: p?.ageMax, regions: p?.regions ?? [], usp: p?.usp ?? brand?.usp,
    competitors: brand?.competitors ?? [], banned: [...new Set([...(brand?.bannedClaims ?? []), ...(p?.bannedWords ?? [])])], exclusions: p?.exclusions ?? [],
  };
  // Ô còn trống và hậu quả: một dòng, rê chuột xem hậu quả.
  const miss: [string, string][] = [
    [!brand ? 'Brand' : '', 'không lọc được theo ngành, không kiểm được trùng booking'],
    [!(b.category ?? brand?.category) ? 'Ngành hàng' : '', 'không lọc KOC theo ngành, không chấm được "Niche & ngành"'],
    [!b.airMonth ? 'Tháng air' : '', 'không kiểm được KOC vừa book gần ngày air'],
    [!parseSlots(b.slots).length ? 'Số KOC theo cấp' : '', 'hệ thống tìm mọi cấp KOC'],
    [!(nd.targetGender || nd.ageMin || nd.ageMax || nd.regions?.length || p?.targetGender || p?.ageMin || p?.regions.length) ? 'Khách hàng (TA)' : '', 'máy không chấm được "Tệp follower khớp TA", Booker chấm tay ở bước 5'],
    [!(nd.competitors?.length || brand?.competitors.length) ? 'Đối thủ' : '', 'không cảnh báo được KOC đăng sản phẩm đối thủ'],
  ].filter(([k]) => k) as [string, string][];
  return (
    <section className="mb-4 rounded-lg border border-line bg-surface px-5 pt-3 shadow-[0_1px_3px_rgba(16,24,40,0.08)]">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="text-base font-semibold">Yêu cầu của đợt</h2>
        <p className="text-xs text-ink-3">Sửa trực tiếp rồi bấm <b>Lưu thay đổi</b> (cuối trang); sau đó <b>{b.ranAt ? 'Tìm lại KOC' : 'Tìm KOC'}</b> để áp dụng.</p>
        <div className="ml-auto flex items-center gap-2">
          {ai && (
            <details className="relative">
              <summary className="btn h-8 cursor-pointer list-none px-2.5 text-xs [&::-webkit-details-marker]:hidden">✦ AI đọc brief</summary>
              <div className="absolute right-0 z-30 mt-1 w-[34rem] max-w-[90vw] rounded-lg bg-surface shadow-lg"><AiBriefBox briefId={b.id} plan={b.plan} /></div>
            </details>
          )}
          <SourceInfo />
        </div>
      </div>
      {miss.length > 0 && (
        <p className="mb-3 rounded-md bg-warning-soft px-3 py-1.5 text-xs text-warning">
          Còn trống: {miss.map(([k, why], i) => <span key={k} title={why} className="cursor-help underline decoration-dotted underline-offset-2">{k}{i < miss.length - 1 ? ', ' : ''}</span>)}
          <span className="text-ink-3"> · rê chuột để xem ảnh hưởng</span>
        </p>
      )}
      <BriefForm key={+b.updatedAt} brief={b} brands={form.brands} products={form.products} planSlots={form.fromPlan} inherit={inherit} />
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-2.5 text-xs text-ink-3">
        <span>
          Quy tắc lọc của brand{brand ? ` ${brand.name}` : ''}: follower tối thiểu {kls.length ? kls.map((lv) => `${lv} ${fmtNum(rules.kl[lv]!.followersMin)}`).join(', ') : <span className="text-warning">chưa đặt</span>}
          {' · '}không book lại trong {rules.cooldownDays} ngày · bán hàng ngành từ {rules.industryGmvMin}% GMV
          {brand && <> · <Link href={`/catalog/${brand.id}?rules=1`} className="link">Sửa ở Danh mục</Link></>}
        </span>
        {(can(me, 'brief.deleteAny') || b.createdById === me.id) && (
          <form action={deleteBrief}>
            <input type="hidden" name="id" value={b.id} />
            <button className="text-xs text-critical hover:underline">Xoá đợt này</button>
          </form>
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Danh sách chung của bước 2–5
/** Một trang danh sách đầy đủ của đợt (không bỏ KOC nào), xếp theo trạng thái rồi điểm; lọc theo ID kênh, nguồn, trạng thái, lý do loại. */
async function listPage(b: Brief, sp: Search, page: number, exclude: Stage[] = [], extra: Prisma.Sql[] = []) {
  const conds: Prisma.Sql[] = [Prisma.sql`"briefId" = ${b.id}`, ...filterSql(sp), ...extra];
  if (exclude.length && !sp.stage) conds.push(Prisma.sql`stage <> all(${exclude})`);
  const where = Prisma.join(conds, ' and ');
  const [ids, count] = await Promise.all([
    db.$queryRaw<{ id: string }[]>`
      select id from "MatchCandidate" where ${where}
      order by ${RANK}, ${orderSql(sp.sort)} total desc nulls last, (case when total is null then (score->>'total')::float end) desc nulls last, handle
      limit ${PER} offset ${(page - 1) * PER}`,
    db.$queryRaw<{ n: number }[]>`select count(*)::int n from "MatchCandidate" where ${where}`,
  ]);
  const pos = new Map(ids.map((x, i) => [x.id, i]));
  const rows = (await db.matchCandidate.findMany({ where: { id: { in: ids.map((x) => x.id) } } })).sort((x, y) => pos.get(x.id)! - pos.get(y.id)!);
  return { rows, total: count[0]?.n ?? 0 };
}

const picked = (step: number, stage: string) => STEP_PICKED[step]?.includes(stage as Stage) ?? false;
/** KOC qua bước hoặc đang chờ thao tác ở bước: không làm mờ, nằm trên vạch. */
const active = (step: number, stage: string) => picked(step, stage) || (STEP_WORKING[step]?.includes(stage as Stage) ?? false);
const pickedCount = (step: number, n: Partial<Record<Stage, number>>) => STEP_PICKED[step].reduce((x, st) => x + (n[st] ?? 0), 0);
const allCount = (n: Partial<Record<Stage, number>>) => Object.values(n).reduce((x, y) => x + (y ?? 0), 0);

/**
 * Dòng của bảng: KOC chưa qua bước này mờ đi, nằm dưới vạch và mặc định thu gọn (bấm ▼ để hiện; CSS .below-toggle ở globals.css).
 * Trang chỉ có KOC dưới vạch (vd đang lọc theo lý do loại) thì mở sẵn.
 */
/** Bước chưa có KOC nào thì ghi vì sao (phần KOC chưa tới bước vẫn thu gọn bên dưới). */
const EMPTY_STEP: Record<number, string> = {
  3: 'Không còn KOC đang xét ở bước này.', 4: 'Chưa có KOC nào: chọn KOC ở bước 3 trước.',
  5: 'Chưa có KOC nào: chọn KOC ở bước 3 và hỏi giá ở bước 4 trước.', 6: 'Chưa có KOC nào được đẩy sang Listing ở bước 5.',
};
function rowsWithDivider(rows: MatchCandidate[], step: number, cols: number, render: (c: MatchCandidate, dim: string) => React.ReactNode) {
  const out: React.ReactNode[] = [];
  const below = rows.filter((c) => !active(step, c.stage)).length;
  let divided = false;
  for (const c of rows) {
    const on = active(step, c.stage);
    if (!on && !divided) {
      divided = true;
      if (!out.length && EMPTY_STEP[step]) out.push(<tr key="empty"><td colSpan={cols} className="py-6 text-center text-[13px] text-ink-3">{EMPTY_STEP[step]}</td></tr>);
      out.push(
        <tr key="divider"><td colSpan={cols} className="bg-sunken py-1.5 text-center text-xs text-ink-2">
          <label className="cursor-pointer hover:text-ink">
            <input type="checkbox" className="below-toggle sr-only" defaultChecked={out.length === 0 && !EMPTY_STEP[step]} />
            <span className="below-show">▼ Hiện</span><span className="below-hide">▲ Ẩn</span> {below} KOC chưa tới bước này hoặc đã bị loại <span className="text-ink-3">(vẫn giữ để xem lại, không bị xoá)</span>
          </label>
        </td></tr>,
      );
    }
    out.push(render(c, on ? '' : 'below opacity-60'));
  }
  return out;
}

/** Vì sao KOC không qua. */
function Why({ c }: { c: MatchCandidate }) {
  const { ko, flags } = sd(c);
  if (c.stage === 'REJECTED') return <span className="text-xs text-critical">{c.rejectCode ? koLabel(c.rejectCode) : 'Đã loại'}{c.reason ? `: ${c.reason}` : ''}</span>;
  if (c.stage === 'OUT') return <Findings list={flags.filter((f) => f.code === 'POOL')} />;
  if (c.stage === 'KO') return <Findings list={ko} />;
  return null;
}

function Summary({ step, n, label }: { step: number; n: Partial<Record<Stage, number>>; label: string }) {
  return (
    <p className="mb-2 text-[13px]">
      <b>{fmtNum(pickedCount(step, n))}</b> {label} <span className="text-ink-3">(trên tổng {fmtNum(allCount(n))} KOC của đợt)</span>
      <span className="ml-2 text-xs text-ink-3">{STAGE_ORDER.filter((st) => n[st]).map((st) => `${STAGES[st]} ${fmtNum(n[st])}`).join(' · ')}</span>
    </p>
  );
}

const Empty = ({ cols }: { cols: number }) => <tr><td colSpan={cols} className="py-10 text-center text-ink-3">Không có KOC nào.</td></tr>;
const ListCtx = ({ b, step, sp }: { b: Brief; step: number; sp: Search }) => (
  <><input type="hidden" name="briefId" value={b.id} /><input type="hidden" name="step" value={step} /><input type="hidden" name="page" value={sp.page ?? ''} /></>
);
/** Ô số liệu gọn: follower · view · GMV 30 ngày. */
function Nums({ d, audience }: { d: CandData; audience?: boolean }) {
  const m = d.metrics;
  if (!m) return <span className="text-xs text-ink-3">Chưa có số liệu</span>;
  return (
    <div className="space-y-0.5 text-xs whitespace-nowrap tabular-nums">
      <div><b className="font-medium">{fmtShort(m.followers)}</b> follower · <b className="font-medium">{fmtShort(m.medianViews)}</b> view</div>
      <div className="text-ink-2">GMV {m.gmv ? fmtShort(m.gmv) : '—'}{d.price ? <span className="text-ink-3"> · giá ~{fmtShort(d.price)}</span> : null}</div>
      {audience && <div><Audience m={m} /></div>}
    </div>
  );
}
const ChannelLink = ({ c }: { c: MatchCandidate }) => {
  const url = channelUrl(c.platform, c.handle);
  return url ? <a href={url} target="_blank" rel="noreferrer" className="link text-xs">Mở kênh ↗</a> : null;
};

async function slotFill(b: Brief, stages: Stage[]) {
  const rows = await db.matchCandidate.groupBy({ by: ['kl'], where: { briefId: b.id, stage: { in: stages } }, _count: true });
  const has = new Map(rows.map((r) => [r.kl ?? '?', r._count]));
  return { slots: parseSlots(b.slots), has };
}
function Slots({ fill, label }: { fill: Awaited<ReturnType<typeof slotFill>>; label: string }) {
  if (!fill.slots.length) return <p className="text-xs text-ink-3">Đợt chưa ghi cần bao nhiêu KOC mỗi cấp.</p>;
  return (
    <div className="flex flex-wrap gap-1.5 text-xs">
      {fill.slots.map((s) => {
        const got = fill.has.get(s.kl) ?? 0;
        return <span key={s.kl} className={`pill ${got >= s.count ? 'bg-positive-soft text-positive' : 'bg-sunken text-ink-2'}`}>{s.kl}{s.role ? ` ${s.role}` : ''}: {label} {got}/{s.count}</span>;
      })}
    </div>
  );
}

/** Số KOC theo từng quy tắc của bước 2: mã loại tự động (KO) và lý do không khớp (OUT: cấp, ngành, không còn trong lần tìm này). */
const funnel = async (briefId: string) => new Map((await db.$queryRaw<{ k: string; n: number }[]>`
  select k, count(*)::int n from (
    select e->>'code' k from "MatchCandidate" c, jsonb_array_elements(c.knockouts) e where c."briefId" = ${briefId} and c.stage = 'KO'
    union all select case when flags->0->>'detail' like 'Cấp %' then 'OUT_KL' when flags->0->>'detail' like 'Hàng ngành %' then 'OUT_CAT'
      when flags->0->>'detail' like 'ID kênh %' then 'OUT_BAD' else 'OUT_OLD' end
      from "MatchCandidate" where "briefId" = ${briefId} and stage = 'OUT'
  ) x group by 1`).map((r) => [r.k, r.n]));
const canKeepFor = (b: Brief, me: Ctx['me']) => can(me, 'match.approve') || parseRules(b.brandRef?.rules).exceptionApprover === me.id;
/** Nguồn KOC: Danh bạ (lấy từ Lark Base) hay ngoài Danh bạ (DWH của Tech). */
const Source = ({ c }: { c: MatchCandidate }) => c.kocId
  ? <span className="pill bg-accent-soft text-accent" title="KOC trong Danh bạ, lấy từ Lark Base">Danh bạ · Lark Base</span>
  : <span className="pill bg-sunken text-ink-2" title="KOC ngoài Danh bạ, lấy từ DWH của Tech">Ngoài Danh bạ · DWH Tech</span>;

// ---------------------------------------------------------------- Bước 2. Tìm & Lọc KOC
/** Một bước của phễu tìm KOC: số thứ tự, tên, số KOC; bên dưới là các quy tắc của bước. */
const FlowStep = ({ i, title, n, tone, children }: { i: number; title: string; n: number; tone: string; children: React.ReactNode }) => (
  <li className="grid grid-cols-[1.5rem_1fr] gap-x-3 border-b border-line py-3 first:pt-1 last:border-0 last:pb-1">
    <span className={`grid size-6 place-items-center rounded-full text-xs font-semibold ${tone}`}>{i}</span>
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-3"><h3 className="text-sm font-semibold">{title}</h3><span className="shrink-0 text-base font-semibold tabular-nums">{fmtNum(n)} <span className="text-xs font-normal text-ink-3">KOC</span></span></div>
      <ul className="mt-1.5 space-y-1">{children}</ul>
    </div>
  </li>
);
/** Một quy tắc và số KOC dính quy tắc đó (bấm số để lọc danh sách bên dưới). */
const Rule = ({ n, href, children }: { n?: number; href?: string; children: React.ReactNode }) => (
  <li className="flex items-start justify-between gap-4 text-[13px] text-ink-2">
    <span className="min-w-0">{children}</span>
    {n != null && (href && n > 0 ? <Link href={href} scroll={false} className="link shrink-0 tabular-nums">{fmtNum(n)}</Link> : <span className="shrink-0 tabular-nums text-ink-3">{fmtNum(n)}</span>)}
  </li>
);
/**
 * Màn sàng lọc tập KOC hệ thống tìm được: phễu (tìm được → không khớp / bị loại theo lý do → đang xét), KOC đang xét theo cấp
 * so với số cần book, rồi bảng số liệu từng cột để lọc thô bằng bộ lọc. Không chọn KOC ở đây (chọn ở bước 3).
 */
async function FindFilter({ b, me, n, page, pop, listParams, sp }: Ctx) {
  if (!b.ranAt) return <><Todo briefId={b.id} step={2} /><NotRun /></>;
  const [{ rows, total }, by, src, fill] = await Promise.all([
    listPage(b, sp, page), funnel(b.id),
    // Chỉ đếm KOC của lần tìm này (bỏ dòng cũ không còn trong kết quả, dòng ID kênh không hợp lệ).
    db.$queryRaw<{ ours: number; dwh: number }[]>`select count(*) filter (where "kocId" is not null)::int ours, count(*) filter (where "kocId" is null)::int dwh from "MatchCandidate"
      where "briefId" = ${b.id} and not (stage = 'OUT' and coalesce(flags->0->>'detail', '') similar to '(Không còn|ID kênh)%')`,
    slotFill(b, ['POOL', 'SHORTLIST', 'CONFIRMED', 'APPROVED']),
  ]);
  const canKeep = canKeepFor(b, me);
  const keep = pickedCount(2, n);
  // Dòng cũ (lần tìm trước, không còn trong kết quả) và dòng ID kênh không hợp lệ: giữ cuối danh sách nhưng không tính là "tìm được".
  const old = (by.get('OUT_OLD') ?? 0) + (by.get('OUT_BAD') ?? 0);
  const found = allCount(n) - old, outNow = (n.OUT ?? 0) - old;
  // Quy tắc viết bằng yêu cầu ở bước 1 (giống loadSubjects, outOfPool, dataKnockouts).
  const rules = parseRules(b.brandRef?.rules);
  const nd = parseNeeds(b.needs);
  const p = b.product;
  const kls = [...new Set(parseSlots(b.slots).map((s) => s.kl))];
  const cat = b.category ?? b.brandRef?.category ?? null;
  const catName = categoryNames(cat);
  const whCats = [...new Set(splitCats(cat).flatMap((x) => categoryOf(x)?.dwh ?? [x]))]; // tên ngành trong kho, như dwhNames
  const minF = poolMinFollowers(rules, kls);
  const kw = [...new Set((nd.keywords ?? []).filter((k) => k.trim().length >= 3))];
  const klRule = KL_LEVELS.some((lv) => rules.kl[lv]?.followersMin != null);
  const brand = b.brandRef?.name ?? b.brand;
  const regions = p?.regions.length ? p.regions : nd.regions ?? [];
  const k9 = kls.flatMap((kl) => {
    const r = rules.kl[kl];
    const must = new Set(r?.must ?? ['followersMin', 'viewsMin']);
    const parts = KL_METRICS.filter(([k]) => r?.[k] != null && must.has(k)).map(([k, label]) => `${label.toLowerCase()} ${fmtNum(r![k] as number)}`);
    return parts.length ? [`${kl}: ${parts.join(', ')}`] : [];
  });
  const k10 = [p?.femaleMin != null && `nữ từ ${p.femaleMin}%`, p?.age18_34Min != null && `18–34 tuổi từ ${p.age18_34Min}%`, regions.length && p?.regionMin != null && `ở ${regions.join(', ')} từ ${p.regionMin}%`].filter(Boolean);
  const koRules: [string, React.ReactNode][] = [
    ['BL', 'Đang trong blacklist của Danh bạ'],
    ...(b.excludeHandles.length ? [['I36', `Nằm trong ${b.excludeHandles.length} KOC brand không muốn dùng`] as [string, string]] : []),
    ...(brand ? [
      ['BR', <>Lần đánh giá gần nhất cho <b>{brand}</b> là &quot;Không phù hợp&quot;</>],
      ['K6', <>Đã book <b>{brand}</b> cách ngày air dưới <b>{rules.cooldownDays} ngày</b></>],
    ] as [string, React.ReactNode][] : []),
    ...(b.airMonth ? [['K7', <>Tháng air <b>{air(b.airMonth, null)}</b> đang chạy cho brand cùng tập đoàn / ngành con</>] as [string, React.ReactNode]] : []),
    ['K9', k9.length ? <>Dưới mức brand đặt cho cấp KOC: {k9.join(' · ')}</> : <span className="text-ink-3">Brand chưa đặt follower / view tối thiểu cho các cấp cần book: không loại theo mục này</span>],
    ...(k10.length ? [['K10', <>Tệp follower không đạt: {k10.join(', ')}</>] as [string, React.ReactNode]] : []),
    ...(b.objective === 'Convert' && (b.channel === 'TikTok' || b.channel === 'Shopee') ? [['K13', 'Không có video gắn giỏ, lượt bán hay GMV trong 30 ngày (mục tiêu bán hàng)'] as [string, string]] : []),
    ['K15', 'Tác phong: huỷ job, trễ hơn 2 ngày ở 2/3 job gần nhất, bị chấm "Khó phối hợp" hoặc lỗi content M3 trong 6 tháng'],
  ];
  const other = [...by.keys()].filter((k) => !k.startsWith('OUT_') && !koRules.some(([c]) => c === k));
  const codeHref = (code: string) => hrefWith(sp, 2, { code, stage: '' });
  return (
    <>
      <Todo briefId={b.id} step={2} />
      {+b.updatedAt - +b.ranAt > 5000 && <p className="mb-2 rounded-md bg-warning-soft px-3 py-1.5 text-xs text-warning">Yêu cầu đã sửa sau lần tìm này: số KOC bên dưới vẫn theo yêu cầu cũ. Bấm &quot;Tìm lại KOC&quot; để lọc theo yêu cầu mới.</p>}
      {/* Mặc định thu gọn (góp ý B2C 02/12): chỉ hiện một dòng phễu, mở ra xem quy tắc. */}
      <details className="group mb-4 rounded-lg border border-line bg-surface shadow-[0_1px_3px_rgba(16,24,40,0.08)]">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2.5 text-[13px] [&::-webkit-details-marker]:hidden">
          <span className="font-semibold">Cách hệ thống tìm và lọc KOC</span>
          <span className="text-ink-2 tabular-nums">
            Tìm được <b>{fmtNum(found)}</b> → không khớp <b>{fmtNum(outNow)}</b> → bị loại <b>{fmtNum((n.KO ?? 0) + (n.REJECTED ?? 0))}</b> → đi tiếp bước 3 <b className="text-positive">{fmtNum(keep)}</b>
          </span>
          <span className="ml-auto text-xs font-medium text-accent"><span className="group-open:hidden">Xem quy tắc lọc ▾</span><span className="hidden group-open:inline">Thu gọn ▴</span></span>
        </summary>
        <div className="border-t border-line px-5 py-3">
        <p className="mb-2 text-xs text-ink-3">Theo yêu cầu ở bước 1 (<Link href={`/matching/${b.id}?step=1`} className="link">xem yêu cầu</Link>), lần tìm {fmtDate(b.ranAt)}.</p>
        <ol>
          <FlowStep i={1} title="Lấy KOC từ Danh bạ và kho dữ liệu" n={found} tone="bg-accent text-surface">
            <Rule n={src[0]?.ours ?? 0}><b>Danh bạ</b> (Lark Base): mọi KOC có kênh <b>{b.channel}</b>{b.channel === 'TikTok' ? ' (bỏ dòng có ID kênh không phải tài khoản TikTok)' : ''}</Rule>
            <Rule n={src[0]?.dwh ?? 0}>
              <b>Kho dữ liệu</b> (DWH): KOC <b>{b.channel}</b>
              {cat ? <> bán hàng ngành <b>{catName}</b> từ <b>{rules.industryGmvMin}%</b> GMV{splitCats(cat).length > 1 ? ' (cộng các ngành)' : ''} (KOC chưa có số theo ngành vẫn lấy; tên ngành trong kho: {whCats.join(', ')})</> : null}
              {minF ? <>, follower từ <b>{fmtNum(minF)}</b></> : null}; lấy {fmtNum(POOL_CAP)} KOC có GMV 30 ngày cao nhất
              {kw.length ? <>; thêm tối đa {fmtNum(KW_CAP)} KOC có video nhắc từ khoá <b>{kw.slice(0, 4).join(', ')}{kw.length > 4 ? '…' : ''}</b> (bỏ qua điều kiện ngành)</> : null}
            </Rule>
            {b.includeHandles.length > 0 && <Rule>KOC brand chỉ định ({b.includeHandles.length}): luôn lấy và không bị lọc</Rule>}
            {!cat && <Rule><span className="text-warning">Đợt chưa chọn ngành hàng: kho lấy KOC GMV cao nhất mọi ngành. Chọn ngành ở &quot;Sửa yêu cầu&quot; để lọc đúng hơn.</span></Rule>}
          </FlowStep>
          <FlowStep i={2} title="Bỏ KOC không khớp yêu cầu (vẫn giữ, xếp cuối danh sách)" n={outNow} tone="bg-sunken text-ink-2">
            {kls.length
              ? <Rule n={by.get('OUT_KL') ?? 0} href={codeHref('POOL')}>Cấp KOC (khung lương KL) không nằm trong số cần book: <b>{kls.join(', ')}</b></Rule>
              : <Rule><span className="text-ink-3">Đợt chưa ghi cần bao nhiêu KOC mỗi cấp: không lọc theo cấp</span></Rule>}
            {cat
              ? <Rule n={by.get('OUT_CAT') ?? 0} href={codeHref('POOL')}>Hàng ngành <b>{catName}</b> dưới <b>{rules.industryGmvMin}%</b> GMV của kênh (trừ KOC khớp từ khoá)</Rule>
              : <Rule><span className="text-ink-3">Không lọc theo ngành (đợt chưa chọn ngành hàng)</span></Rule>}
            {kls.length > 0 && <li className="text-xs text-ink-3">Cấp KOC lấy từ Danh bạ (theo booking trên Lark). KOC ngoài Danh bạ {klRule ? 'được suy cấp theo follower tối thiểu brand đặt cho từng cấp' : 'chưa có cấp nên không bị bỏ ở mục này'}.</li>}
          </FlowStep>
          <FlowStep i={3} title="Loại theo quy tắc của brand và lịch sử với UpBase" n={(n.KO ?? 0) + (n.REJECTED ?? 0)} tone="bg-critical-soft text-critical">
            {koRules.map(([code, text]) => <Rule key={code} n={by.get(code) ?? 0} href={codeHref(code)}>{text}</Rule>)}
            {other.map((code) => <Rule key={code} n={by.get(code)} href={codeHref(code)}>{koLabel(code)}</Rule>)}
            {(n.REJECTED ?? 0) > 0 && <Rule n={n.REJECTED} href={hrefWith(sp, 2, { stage: 'REJECTED', code: '' })}>B2C loại tay ở bước 3–5</Rule>}
            <li className="text-xs text-ink-3">Một KOC có thể trượt nhiều quy tắc. KOC thiếu số liệu không bị loại. {canKeep ? 'Loại sai: chọn "Giữ lại".' : 'Loại sai: Lead chọn "Giữ lại".'}</li>
          </FlowStep>
          <FlowStep i={4} title="Còn lại, đi tiếp bước 3" n={keep} tone="bg-positive text-surface">
            <li className="text-[13px]">Xếp theo điểm sơ bộ, cao trước; KOC có số liệu dưới nửa số tiêu chí xếp sau. Bước 3 xem kênh rồi chọn hoặc loại.</li>
            {fill.slots.length > 0 && <li className="flex flex-wrap items-center gap-2 text-xs"><span className="text-ink-3">Theo cấp / số cần book:</span><Slots fill={fill} label="đang có" /></li>}
          </FlowStep>
        </ol>
        {old > 0 && (
          <p className="mt-2 text-xs text-ink-3">
            Không tính ở trên, vẫn giữ cuối danh sách:{' '}
            {[(by.get('OUT_OLD') ?? 0) > 0 && <Link key="o" href={codeHref('POOL')} scroll={false} className="link">{fmtNum(by.get('OUT_OLD')!)} KOC có ở lần tìm trước, lần này không còn trong kết quả</Link>,
              (by.get('OUT_BAD') ?? 0) > 0 && <span key="b">{fmtNum(by.get('OUT_BAD')!)} dòng Danh bạ có ID kênh không phải tài khoản TikTok (tên chiến dịch / CTV ghi ở Lark, cần sửa ở Danh bạ)</span>].filter(Boolean).reduce<React.ReactNode[]>((a, x, k) => (k ? [...a, '; ', x] : [x]), [])}
          </p>
        )}
        </div>
      </details>
      <Panel title={<>Sàng lọc theo số liệu <span className="text-[13px] font-normal text-ink-3">· {fmtNum(total)} KOC khớp bộ lọc</span></>}>
        <FilterBar briefId={b.id} f={sp} step={2} />
        <form action={restoreCandidate}>
          <input type="hidden" name="step" value={2} /><input type="hidden" name="page" value={sp.page ?? ''} />
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>KOC</th><th className="text-right">Follower</th><th className="text-right">View TB</th><th className="text-right">Tương tác</th><th className="text-right">GMV 30 ngày</th><th>Tệp follower</th><th>Ngành bán chính</th><th className="text-center">Điểm sơ bộ</th><th>Trạng thái</th><th /></tr></thead>
              <tbody>
                {rowsWithDivider(rows, 2, 10, (c, dim) => {
                  const { d, s, flags } = sd(c);
                  const m = d.metrics;
                  const st = c.stage as Stage;
                  return (
                    <tr key={c.id} className={`align-top ${dim}`}>
                      <td><KocCell href={pop(c.id, 'detail')} handle={c.handle} platform={c.platform} d={d} kocId={c.kocId} /></td>
                      <td className="text-right tabular-nums">{fmtShort(m?.followers)}</td>
                      <td className="text-right tabular-nums">{fmtShort(m?.medianViews)}</td>
                      <td className="text-right tabular-nums">{m?.er == null ? '—' : fmtPct(m.er)}</td>
                      <td className="text-right tabular-nums">{m?.gmv ? fmtShort(m.gmv) : '—'}</td>
                      <td><Audience m={m} /></td>
                      <td className="max-w-40"><TopCategory m={m} /></td>
                      <td className="text-center"><Total score={s} /></td>
                      <td className="max-w-64"><StageChip stage={st} />{c.exception && <div className="text-xs text-warning">Được giữ lại: {c.exception}</div>}<div className="mt-0.5">{['KO', 'OUT', 'REJECTED'].includes(st) ? <Why c={c} /> : <Findings list={flags.filter((f) => f.code !== 'POOL').slice(0, 1)} hideInternal />}</div></td>
                      <td>
                        <Act>
                          {(st === 'KO' || st === 'OUT') && canKeep && <Link href={pop(c.id, 'keep')} scroll={false} className={sm}>Giữ lại</Link>}
                          {st === 'REJECTED' && <button name="one" value={c.id} className={sm}>Khôi phục</button>}
                          <Link href={pop(c.id, 'detail')} scroll={false} className="link text-xs">Chi tiết</Link>
                        </Act>
                      </td>
                    </tr>
                  );
                })}
                {!rows.length && <Empty cols={10} />}
              </tbody>
            </table>
          </div>
        </form>
        <Pager params={listParams} page={page} perPage={PER} total={total} />
      </Panel>
    </>
  );
}

// ---------------------------------------------------------------- Bước 3. Kiểm tra nội dung: Chọn / Loại / Xem chi tiết
/** Một ô việc đánh số trong khung hướng dẫn của bước. */
const SubStep = ({ i, title, tag, children }: { i: number; title: string; tag?: string; children: React.ReactNode }) => (
  <li className="flex flex-col gap-2 rounded-md border border-line bg-surface p-3 text-[13px]">
    <div className="flex items-center gap-2">
      <span className="grid size-5 shrink-0 place-items-center rounded-full bg-accent text-[11px] font-semibold text-surface">{i}</span>
      <h3 className="font-semibold">{title}</h3>
      {tag && <span className="pill bg-sunken text-ink-3">{tag}</span>}
    </div>
    {children}
  </li>
);
/** Bước 3 mặc định chỉ hiện KOC đề xuất: mỗi cấp lấy số KOC điểm cao nhất bằng SUGGEST lần số cần book (feedback: pool > 5.000 KOC quá nhiều để xem). */
const SUGGEST = 3;
async function ContentCheck({ b, n, page, pop, listParams, sp }: Ctx) {
  if (!b.ranAt) return <><Todo briefId={b.id} step={3} /><NotRun /></>;
  const codes = contentChecksFor(b);
  const slots = parseSlots(b.slots);
  const showAll = sp.all === '1' || !slots.length;
  // id = any(array(...)): tập đề xuất tính một lần. Dạng "id in (select …)" để planner chạy lại cả bảng xếp hạng cho từng dòng
  // khi thống kê bảng cũ (đợt mới tạo, ước 1 dòng): 18 s với đợt 5,6 nghìn KOC đang xét, bản này 34 ms.
  const top = slots.length ? Prisma.sql`id = any(array(select id from (
      select id, kl, row_number() over (partition by kl order by total desc nulls last, handle) rn from "MatchCandidate" where "briefId" = ${b.id} and stage = 'POOL'
    ) x where ${Prisma.join(slots.map((s) => Prisma.sql`(x.kl = ${s.kl} and x.rn <= ${s.count * SUGGEST})`), ' or ')}))` : null;
  // KOC đã chọn gom thành khung gọn trên cùng; bảng chính bắt đầu ngay bằng KOC đang xét cần kiểm (không bỏ KOC nào).
  const chosen: Stage[] = ['APPROVED', 'CONFIRMED', 'SHORTLIST'];
  const nd = parseNeeds(b.needs);
  const exclusions = [...new Set([...(b.product?.exclusions ?? []), ...(nd.exclusions ?? [])])];
  const [{ rows, total }, fill, picked, suggested] = await Promise.all([
    listPage(b, sp, page, chosen, showAll || !top ? [] : [Prisma.sql`(stage <> 'POOL' or ${top})`]), slotFill(b, chosen),
    sp.stage ? [] : db.matchCandidate.findMany({ where: { briefId: b.id, stage: { in: chosen } }, orderBy: [{ total: { sort: 'desc', nulls: 'last' } }], take: 300 }),
    top ? db.$queryRaw<{ n: number }[]>`select count(*)::int n from "MatchCandidate" where "briefId" = ${b.id} and stage = 'POOL' and ${top}` : [],
  ]);
  const need = fill.slots.reduce((s, x) => s + x.count, 0);
  const pool = n.POOL ?? 0;
  const done = pickedCount(3, n);
  const videos = await topVideosOf(rows);
  return (
    <>
      <section className="mb-4 rounded-lg border border-accent/30 bg-accent-soft/40 px-4 py-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[13px] font-semibold text-accent">Bước 3. Kiểm tra nội dung</h2>
            <p className="mt-1 text-[13px]">
              Đã chọn <b>{fmtNum(done)}</b>{need ? <> / cần <b>{need}</b></> : null} KOC
              {!need && <span className="text-ink-3"> · đợt chưa ghi cần bao nhiêu KOC (<Link href={`/matching/${b.id}?step=1`} className="link">Sửa yêu cầu</Link>)</span>}
            </p>
            {need > 0 && <div className="mt-1"><Slots fill={fill} label="đã chọn" /></div>}
          </div>
          <Link href={`/matching/${b.id}?step=4`} className={`btn h-8 shrink-0 px-3 text-xs ${done ? 'btn-primary' : ''}`}>Sang bước 4: Hỏi giá KOC →</Link>
        </div>
        <ol className="mt-3 grid gap-3 lg:grid-cols-2">
          <SubStep i={1} title="Xem kênh">
            <p className="text-ink-2">Kiểm tra video gần đây theo các tiêu chí:</p>
            <ul className="flex flex-wrap gap-1">{codes.map((c) => <li key={c} className="pill bg-warning-soft text-warning" title={KO[c].rule}>{KO[c].label}</li>)}</ul>
            {exclusions.length > 0 && <div className="text-xs"><span className="text-ink-3">Kiểu KOC brand không muốn (loại với lý do &quot;Rơi vào trường hợp loại của sản phẩm&quot;):</span><ul className="mt-0.5 list-disc pl-4 text-ink-2">{exclusions.map((x) => <li key={x}>{x}</li>)}</ul></div>}
            <p className="text-xs text-ink-3">Video gắn giỏ của KOC cho shop UpBase: mở &quot;Xem chi tiết&quot; → &quot;Video gắn giỏ&quot;.</p>
          </SubStep>
          <SubStep i={2} title="Chọn hoặc loại">
            <ul className="space-y-1 text-ink-2">
              <li><b>Chọn</b>: chuyển sang Hỏi giá.</li>
              <li><b>Loại</b>: ghi lý do.</li>
              <li>Chọn nhiều: tick rồi <b>Chọn KOC đã tick</b>.</li>
            </ul>
          </SubStep>
        </ol>
      </section>
      <Panel title={<>Danh sách KOC <span className="text-[13px] font-normal text-ink-3">· {fmtNum(pool)} đang xét · {fmtNum(total)} khớp bộ lọc</span></>}>
        {top && (
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-md border border-accent/30 bg-accent-soft/40 px-3 py-2 text-[13px]">
            <Link href={hrefWith(sp, 3, { all: '' })} scroll={false} className={`pill ${!showAll ? 'bg-accent text-surface' : 'bg-surface text-ink-2'}`}>Đề xuất: {fmtNum(suggested[0]?.n ?? 0)} KOC</Link>
            <Link href={hrefWith(sp, 3, { all: '1' })} scroll={false} className={`pill ${showAll ? 'bg-accent text-surface' : 'bg-surface text-ink-2'}`}>Tất cả đang xét: {fmtNum(pool)} KOC</Link>
            <span className="text-xs text-ink-3">Đề xuất = mỗi cấp lấy KOC điểm cao nhất, gấp {SUGGEST} lần số cần book ({slots.map((s) => `${s.kl}: ${s.count * SUGGEST}`).join(', ')}).</span>
          </div>
        )}
        <FilterBar briefId={b.id} f={sp} step={3} />
        <form action={pick}>
          <ListCtx b={b} step={3} sp={sp} />
          {picked.length > 0 && (
            <details open={picked.length <= 8} className="mb-3 rounded-md border border-positive/40 bg-positive-soft/30 px-3 py-2">
              <summary className="cursor-pointer text-[13px] font-medium">Đã chọn {picked.length} KOC (sang bước Hỏi giá) · bấm để {picked.length <= 8 ? 'thu gọn' : 'xem'}</summary>
              <ul className="mt-2 divide-y divide-line text-[13px]">
                {picked.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                    <span className="flex items-center gap-2"><Link href={pop(c.id, 'detail')} scroll={false} className="font-medium hover:underline">{(c.data as CandData | null)?.name ?? c.handle}</Link><span className="text-xs text-ink-3">@{c.handle}</span><StageChip stage={c.stage} /></span>
                    <span className="flex items-center gap-3"><Total score={sd(c).s} />{c.stage === 'SHORTLIST' && <button formAction={unshortlist} name="one" value={c.id} className="link text-xs">Bỏ chọn</button>}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {pool > 0 && <div className="mb-2 flex flex-wrap items-center justify-end gap-2"><span className="text-xs text-ink-3">Đã tick:</span><button className="btn btn-primary h-8 px-3 text-xs">Chọn KOC đã tick</button></div>}
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th className="w-8">{pool > 0 && <SelectAll />}</th><th>KOC</th><th>Số liệu kênh · tệp follower</th><th>Video nổi bật (xem kênh)</th><th>Cảnh báo</th><th>Điểm sơ bộ · theo nhóm</th><th /></tr></thead>
              <tbody>
                {rowsWithDivider(rows, 3, 7, (c, dim) => {
                  const { d, s, flags } = sd(c);
                  const st = c.stage as Stage;
                  const hints = flags.filter((f) => (codes as readonly string[]).includes(f.code));
                  return (
                    <tr key={c.id} className={`align-top ${dim}`}>
                      <td>{st === 'POOL' && <input type="checkbox" name="cid" value={c.id} aria-label={`Tick @${c.handle}`} />}</td>
                      <td><KocCell href={pop(c.id, 'detail')} handle={c.handle} platform={c.platform} d={d} kocId={c.kocId} /><ChannelLink c={c} /></td>
                      <td><Nums d={d} audience /></td>
                      <td className="max-w-56 text-xs">
                        {(videos.get(`${c.platform}|${c.handle}`) ?? []).slice(0, 2).map((v, i) => <div key={i} className="truncate">{v.url ? <a href={v.url} target="_blank" rel="noreferrer" className="link">{v.title || 'Video'}</a> : v.title}</div>)}
                        {!videos.get(`${c.platform}|${c.handle}`)?.length && <span className="text-ink-3">—</span>}
                      </td>
                      <td className="max-w-56">{['KO', 'OUT', 'REJECTED'].includes(st) ? <Why c={c} /> : <Findings list={hints} empty="—" />}</td>
                      <td><div className="flex items-end gap-3"><Total score={s} /><GroupStrip score={s} /></div></td>
                      <td>
                        <Act>
                          {st === 'POOL' && <>
                            <button name="one" value={c.id} className={`${sm} btn-primary`}>Chọn</button>
                            <Link href={pop(c.id, 'reject')} scroll={false} className={sm}>Loại</Link>
                          </>}
                          {st === 'SHORTLIST' && <><StageChip stage={st} /><button formAction={unshortlist} name="one" value={c.id} className="link text-xs">Bỏ chọn</button></>}
                          {(st === 'CONFIRMED' || st === 'APPROVED') && <StageChip stage={st} />}
                          {st === 'REJECTED' && <button formAction={restoreCandidate} name="one" value={c.id} className={sm}>Khôi phục</button>}
                        </Act>
                        <div className="mt-1 text-right"><Link href={pop(c.id, 'detail')} scroll={false} className="link text-xs">Xem chi tiết</Link></div>
                      </td>
                    </tr>
                  );
                })}
                {!rows.length && <Empty cols={7} />}
              </tbody>
            </table>
          </div>
        </form>
        <Pager params={listParams} page={page} perPage={PER} total={total} />
      </Panel>
    </>
  );
}

// ---------------------------------------------------------------- Bước 4. Hỏi giá KOC
/** Một ô cam kết: có ✓ / không ✗ / chưa hỏi ?. */
const Commit = ({ label, v, need }: { label: string; v: boolean | undefined; need?: boolean }) => (
  <span className={`pill ${v === true ? 'bg-positive-soft text-positive' : v === false ? 'bg-critical-soft text-critical' : need ? 'bg-warning-soft text-warning' : 'bg-sunken text-ink-3'}`} title={v === undefined ? 'Chưa hỏi' : v ? 'Có' : 'Không'}>
    {v === true ? '✓' : v === false ? '✗' : '?'} {label}
  </span>
);
/**
 * Màn liên hệ và ghi giá: tiến độ (đã có giá / đang hỏi), tổng giá so với ngân sách, rồi từng KOC: liên hệ, giá gợi ý từ lịch sử,
 * giá KOC báo, chi phí / view so với mức chuẩn (rẻ / ngang / đắt), cam kết. Có giá + cam kết thì KOC tự sang "Đã báo giá".
 */
async function Quote({ b, n, page, pop, listParams, sp }: Ctx) {
  if (!b.ranAt) return <><Todo briefId={b.id} step={4} /><NotRun /></>;
  const [{ rows, total }, asked] = await Promise.all([
    listPage(b, sp, page),
    db.matchCandidate.findMany({ where: { briefId: b.id, stage: { in: ['SHORTLIST', 'CONFIRMED', 'APPROVED'] } }, select: { stage: true, declare: true, kl: true } }),
  ]);
  const kocIds = rows.map((c) => c.kocId).filter((x): x is string => !!x);
  const contacts = new Map((kocIds.length ? await db.koc.findMany({ where: { id: { in: kocIds } }, select: { id: true, phone: true, zalo: true, email: true, pic: { select: { name: true } } } }) : []).map((k) => [k.id, k]));
  const slots = parseSlots(b.slots);
  const hasCap = slots.some((s) => s.budget);
  const quoteOf = (c: { declare: unknown }) => ((c.declare ?? {}) as Declare).quote ?? 0;
  const quoted = asked.filter(quoteOf).length;
  const sum = asked.reduce((x, c) => x + quoteOf(c), 0);
  const over = asked.filter((c) => { const cap = capOf(slots, c.kl); return cap && quoteOf(c) > cap; }).length;
  const editable = rows.some((c) => c.stage === 'SHORTLIST' || c.stage === 'CONFIRMED');
  const yn = (v: boolean | undefined) => (v === true ? 'yes' : v === false ? 'no' : '');
  const YN = ({ name, v, need }: { name: string; v: boolean | undefined; need?: boolean }) => (
    <select name={name} defaultValue={yn(v)} aria-label={name} className={`input h-8 w-24 text-xs ${v === undefined && need ? 'border-warning' : ''}`}>
      <option value="">Chưa rõ</option><option value="yes">Có</option><option value="no">Không</option>
    </select>
  );
  const Save = () => <button className="btn btn-primary h-8 px-3 text-xs">Lưu giá</button>;
  return (
    <>
      <Todo briefId={b.id} step={4} />
      <section className="mb-4 grid gap-2 sm:grid-cols-3">
        <div className="rounded-lg border border-line bg-surface px-4 py-3">
          <div className="text-xs text-ink-3">Đã có giá</div>
          <div className="text-lg font-semibold tabular-nums">{quoted} / {asked.length} KOC</div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-sunken"><div className="h-full rounded-full bg-accent" style={{ width: `${asked.length ? (quoted / asked.length) * 100 : 0}%` }} /></div>
        </div>
        <div className="rounded-lg border border-line bg-surface px-4 py-3">
          <div className="text-xs text-ink-3">Tổng giá KOC đã báo / ngân sách</div>
          <div className={`text-lg font-semibold tabular-nums ${b.budget && sum > b.budget ? 'text-critical' : ''}`}>{fmtVndShort(sum)} / {b.budget ? fmtVndShort(b.budget) : '—'}</div>
          <div className="text-2xs text-ink-3">Gồm thuế TNCN ~{fmtVndShort(sum / FEE_DIVISOR)}</div>
        </div>
        <div className="rounded-lg border border-line bg-surface px-4 py-3">
          <div className="text-xs text-ink-3">Giá vượt ngân sách mỗi KOC của cấp</div>
          <div className={`text-lg font-semibold tabular-nums ${over ? 'text-critical' : ''}`}>{hasCap ? `${over} KOC` : 'Chưa nhập ngân sách theo cấp'}</div>
          {hasCap && <div className="text-2xs text-ink-3">{slots.filter((s) => s.budget).map((s) => `${s.kl} ≈ ${fmtVndShort(capOf(slots, s.kl))}`).join(' · ')}</div>}
        </div>
      </section>
      <Panel title={<>Hỏi giá KOC <span className="text-[13px] font-normal text-ink-3">· {fmtNum(n.SHORTLIST ?? 0)} đang hỏi · {fmtNum(n.CONFIRMED ?? 0)} đã báo giá</span></>}>
        <p className="mb-2 text-xs text-ink-3">Nhập giá và cam kết ngay trên bảng rồi bấm &quot;Lưu giá&quot;. Đủ giá và cam kết{b.gmvMax ? ' (gồm ads code)' : ''} → KOC chuyển &quot;Đã báo giá&quot;. &quot;Lịch sử&quot;: giá cũ của KOC và thông tin thêm (số ngày chạy ads, sửa kịch bản…).</p>
        <FilterBar briefId={b.id} f={sp} step={4} />
        <form action={saveQuotes}>
          <input type="hidden" name="briefId" value={b.id} /><input type="hidden" name="step" value={4} /><input type="hidden" name="page" value={sp.page ?? ''} />
          {editable && <div className="mb-2 flex justify-end"><Save /></div>}
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th>KOC · liên hệ</th><th className="text-right">Giá gợi ý</th><th>Giá KOC báo (₫, chưa thuế)</th><th>Loại giá</th><th>Không đăng đối thủ sau air</th><th>Ads code / Spark Ads{b.gmvMax ? ' *' : ''}</th><th>Chi phí / view</th><th className="text-center">Điểm</th><th /></tr></thead>
              <tbody>
                {rowsWithDivider(rows, 4, 9, (c, dim) => {
                  const { d, s } = sd(c);
                  const dc = (c.declare ?? {}) as Declare;
                  const st = c.stage as Stage;
                  const edit = st === 'SHORTLIST' || st === 'CONFIRMED';
                  const on = edit || st === 'APPROVED';
                  const k = c.kocId ? contacts.get(c.kocId) : null;
                  const phone = k?.zalo ?? k?.phone;
                  const cap = capOf(slots, c.kl);
                  return (
                    <tr key={c.id} className={`align-top ${dim}`}>
                      <td>
                        {edit && <input type="hidden" name="row" value={c.id} />}
                        <KocCell href={pop(c.id, 'detail')} handle={c.handle} platform={c.platform} d={d} kocId={c.kocId} />
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs"><StageChip stage={st} />
                          {on && (k ? <span className="text-ink-2">{phone ? `Zalo ${phone}` : k.email ?? <span className="text-ink-3">Chưa có liên hệ</span>}{k.pic?.name ? <span className="text-ink-3"> · {k.pic.name}</span> : null} · <Link href={`/contacts/${c.kocId}`} target="_blank" className="link whitespace-nowrap">Hồ sơ ↗</Link></span> : <span className="text-ink-3">Ngoài Danh bạ: liên hệ qua kênh</span>)}
                        </div>
                      </td>
                      <td className="text-right text-xs whitespace-nowrap tabular-nums">{d.priceSource && d.priceSource !== 'Giá KOC báo' ? <>{fmtVnd(d.price)}<div className="text-ink-3">{d.priceSource}</div></> : <span className="text-ink-3">—</span>}</td>
                      <td>
                        {edit ? <input name={`q|${c.id}`} inputMode="numeric" defaultValue={dc.quote ?? ''} placeholder="VD: 2000000" aria-label={`Giá @${c.handle}`} className="input h-8 w-32 text-right tabular-nums" />
                          : dc.quote ? <b className="tabular-nums">{fmtVnd(dc.quote)}</b> : <span className="text-ink-3">—</span>}
                        {cap && dc.quote && dc.quote > cap ? <div className="text-xs text-critical">Vượt {c.kl} ≈ {fmtVndShort(cap)}</div> : null}
                      </td>
                      <td>{edit ? <select name={`pt|${c.id}`} defaultValue={dc.priceType ?? 'Video'} aria-label="Loại giá" className="input h-8 w-28 text-xs">{PRICE_TYPES.map((p) => <option key={p}>{p}</option>)}</select> : <span className="text-xs">{dc.priceType ?? '—'}</span>}</td>
                      <td>{edit ? <YN name={`nc|${c.id}`} v={dc.noCompetitor} need /> : on ? <Commit label="" v={dc.noCompetitor} /> : null}</td>
                      <td>{edit ? <YN name={`ads|${c.id}`} v={dc.adsCode} need={b.gmvMax} /> : on ? <Commit label="" v={dc.adsCode} /> : null}</td>
                      <td>{dc.quote ? <CpvTag score={s} price={dc.quote} views={d.metrics?.medianViews} /> : <span className="text-xs text-ink-3">Chờ giá</span>}</td>
                      <td className="text-center"><Total score={s} /></td>
                      <td>
                        <Act>
                          {edit && <Link href={pop(c.id, 'price')} scroll={false} className={sm} title="Lịch sử giá của KOC và thông tin thêm">Lịch sử</Link>}
                          {st === 'SHORTLIST' && <button formAction={unshortlist} name="one" value={c.id} className="link text-xs">Bỏ chọn</button>}
                          {!on && <Link href={pop(c.id, 'detail')} scroll={false} className="link text-xs">Chi tiết</Link>}
                        </Act>
                      </td>
                    </tr>
                  );
                })}
                {!rows.length && <Empty cols={9} />}
              </tbody>
            </table>
          </div>
          {editable && <div className="mt-2 flex justify-end"><Save /></div>}
        </form>
        <Pager params={listParams} page={page} perPage={PER} total={total} />
      </Panel>
    </>
  );
}

// ---------------------------------------------------------------- Bước 5. Chấm điểm: KOC đủ điểm / còn thiếu mục
/** Mục còn thiếu của KOC (điểm lưu trước khi bỏ tạm tính thì suy từ tiêu chí chưa có điểm). */
const missingOf = (s: ScoreResult | null) => s?.missing ?? (s?.groups ?? []).flatMap((g) => g.parts).filter((p) => p.score == null && !p.na).map((p) => ({ id: p.id, label: p.label, data: !!criterion(p.id)?.auto }));
function ToneCell({ manual }: { manual: unknown }) {
  const a3 = ((manual ?? {}) as Record<string, { score: number; by?: string }>).A3;
  if (a3 && a3.by !== 'AI') return <b className="tabular-nums">{a3.score}/5</b>;
  return <span className="text-xs font-medium text-critical">Chưa chấm{a3?.by === 'AI' ? ` · AI gợi ý ${a3.score}/5` : ''}</span>;
}
function MissingCell({ s }: { s: ScoreResult | null }) {
  const miss = missingOf(s);
  if (!miss.length) return <span className="text-xs text-positive">Đủ tiêu chí</span>;
  const data = miss.filter((x) => x.data), eye = miss.filter((x) => !x.data);
  // Gọn: hai nhãn đếm, tên từng mục khi di chuột (mở popup Chấm điểm để làm).
  return (
    <div className="flex flex-wrap gap-1">
      {data.length > 0 && <span className="pill bg-critical-soft text-critical" title={data.map((x) => x.label).join('\n')}>Thiếu dữ liệu: {data.length}</span>}
      {eye.length > 0 && <span className="pill bg-warning-soft text-warning" title={eye.map((x) => x.label).join('\n')}>Chờ Booker chấm: {eye.length}</span>}
    </div>
  );
}
/**
 * Bước 5: hoàn tất điểm rồi chọn KOC đẩy sang Listing (bỏ bước Lead duyệt). KOC còn thiếu lên trước (việc cần làm);
 * KOC đủ tiêu chí có ô tick + chọn đợt listing; KOC đã đẩy nằm riêng cuối trang.
 */
async function Scoring({ b, me, pop }: Ctx) {
  if (!b.ranAt) return <><Todo briefId={b.id} step={5} /><NotRun /></>;
  const [rows, batches] = await Promise.all([
    db.matchCandidate.findMany({ where: { briefId: b.id, stage: { in: ['SHORTLIST', 'CONFIRMED', 'APPROVED'] } }, orderBy: [{ total: { sort: 'desc', nulls: 'last' } }], take: 500 }),
    db.listingBatch.findMany({ where: { OR: [{ briefId: b.id }, ...(b.brand ? [{ brand: b.brand, briefId: null, NOT: { id: { startsWith: 'lark-' } } }] : [])] }, orderBy: { updatedAt: 'desc' }, take: 20, select: { id: true, name: true, month: true, briefId: true, _count: { select: { items: true } } } }),
  ]);
  const pushed = rows.filter((c) => c.stage === 'APPROVED');
  const open = rows.filter((c) => c.stage !== 'APPROVED');
  const full = open.filter((c) => !missingOf(sd(c).s).length);
  const partial = open.filter((c) => missingOf(sd(c).s).length);
  const needData = partial.filter((c) => missingOf(sd(c).s).some((x) => x.data)).length;
  const needEye = partial.filter((c) => missingOf(sd(c).s).some((x) => !x.data)).length;
  const linked = batches.filter((x) => x.briefId === b.id);
  const slots = parseSlots(b.slots);
  const quote = (c: MatchCandidate) => ((c.declare ?? {}) as Declare).quote;
  const head = (tick: boolean) => <tr>{tick && <th className="w-8"><SelectAll /></th>}<th>KOC</th><th>Điểm phù hợp</th><th>Theo nhóm</th><th>Kết luận</th><th>Giá KOC báo</th><th>Tone khớp brand</th><th>Việc còn lại</th><th /></tr>;
  const row = (c: MatchCandidate, tick: boolean) => {
    const { d, s } = sd(c);
    const left = missingOf(s).length;
    const q = quote(c), cap = capOf(slots, c.kl);
    return (
      <tr key={c.id} className="align-top">
        {tick && <td><input type="checkbox" name="cid" value={c.id} aria-label={`Tick @${c.handle}`} /></td>}
        <td><KocCell href={pop(c.id, 'detail')} handle={c.handle} platform={c.platform} d={d} kocId={c.kocId} /><div className="mt-0.5"><StageChip stage={c.stage} /></div></td>
        <td><Total score={s} /></td>
        <td><GroupStrip score={s} /></td>
        <td>{left ? <span className="text-xs text-ink-3">—</span> : <TierChip score={s} />}</td>
        <td className="text-xs whitespace-nowrap tabular-nums">{q ? <>{fmtVnd(q)}{cap && q > cap ? <div className="text-critical">Vượt {c.kl} ≈ {fmtVndShort(cap)}</div> : null}</> : <span className="text-ink-3">Chưa có giá</span>}</td>
        <td><ToneCell manual={c.manual} /></td>
        <td><MissingCell s={s} /></td>
        <td><Act>{left ? <Link href={pop(c.id, 'score')} scroll={false} className={`${sm} btn-primary`}>Chấm điểm</Link> : <Link href={pop(c.id, 'score')} scroll={false} className={sm}>Sửa điểm</Link>}<Link href={pop(c.id, 'calc')} scroll={false} className="link text-xs">Phân tích</Link></Act></td>
      </tr>
    );
  };
  return (
    <>
      <Todo briefId={b.id} step={5} />
      {!rows.length && <p className="rounded-lg border border-dashed border-line bg-surface px-5 py-10 text-center text-ink-3">Chưa có KOC nào được chọn. Chọn KOC ở bước 3 trước.</p>}
      {rows.length > 0 && <>
        <section className="mb-4 grid gap-2 sm:grid-cols-4">
          <div className="rounded-lg border border-line bg-surface px-4 py-3">
            <div className="flex items-baseline justify-between"><span className="text-xs text-ink-3">Đủ tiêu chí</span><span className="text-lg font-semibold tabular-nums">{full.length} / {open.length} KOC</span></div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-sunken"><div className="h-full rounded-full bg-positive" style={{ width: `${open.length ? (full.length / open.length) * 100 : 0}%` }} /></div>
            <p className="mt-1.5 text-2xs text-ink-3">Chỉ đẩy được KOC đủ tiêu chí. <Link href="/scoring" className="link">Cơ chế tính điểm</Link></p>
          </div>
          <div className="rounded-lg border border-critical/30 bg-critical-soft/30 px-4 py-3"><div className="text-xs text-ink-3">Thiếu dữ liệu</div><div className="text-lg font-semibold tabular-nums">{needData} KOC</div><div className="text-2xs text-ink-3">Nguồn: TikTok Shop Affiliate, KOC cung cấp</div></div>
          <div className="rounded-lg border border-warning/30 bg-warning-soft/40 px-4 py-3"><div className="text-xs text-ink-3">Chờ Booker chấm</div><div className="text-lg font-semibold tabular-nums">{needEye} KOC</div><div className="text-2xs text-ink-3">Tone, hook, kỹ thuật hình &amp; tiếng</div></div>
          <div className="rounded-lg border border-positive/40 bg-positive-soft/40 px-4 py-3"><div className="text-xs text-ink-3">Đã đẩy sang Listing</div><div className="text-lg font-semibold tabular-nums">{pushed.length} KOC</div><div className="text-2xs text-ink-3">{slots.length ? slots.map((x) => `${x.kl} ${pushed.filter((c) => c.kl === x.kl).length}/${x.count}`).join(' · ') : 'Đợt chưa ghi số KOC theo cấp'}</div></div>
        </section>
        <Panel title={<>Chưa đủ tiêu chí <span className="text-[13px] font-normal text-ink-3">· {partial.length} KOC</span></>}>
          <p className="mb-2 text-xs text-ink-3">Theo nhóm: Brand · Tệp · Xem · Bán · Video · Giá (cao theo điểm 1–5; xám: chưa có điểm).</p>
          <div className="overflow-x-auto"><table className="tbl"><thead>{head(false)}</thead><tbody>{partial.map((c) => row(c, false))}{!partial.length && <Empty cols={8} />}</tbody></table></div>
        </Panel>
        <Panel title={<>Đủ tiêu chí: tick để đẩy sang Listing <span className="text-[13px] font-normal text-ink-3">· {full.length} KOC</span></>}>
          <form action={pushToListing}>
            <input type="hidden" name="briefId" value={b.id} />
            {full.length > 0 && (
              <div className="mb-3 flex flex-wrap items-end gap-2 rounded-md border border-accent/30 bg-accent-soft/40 px-3 py-2">
                <label className="min-w-56 flex-1">
                  <span className="label">Đưa vào đợt listing</span>
                  <select name="batchId" defaultValue={linked[0]?.id ?? 'new'} className="input h-8">
                    <option value="new">+ Tạo đợt listing mới</option>
                    {batches.map((x) => <option key={x.id} value={x.id}>{x.name} · {x.month} ({x._count.items} KOC)</option>)}
                  </select>
                </label>
                <label className="min-w-56 flex-1"><span className="label">Tên đợt mới (khi tạo mới)</span><input name="name" defaultValue={b.name} className="input h-8" /></label>
                <button className="btn btn-primary h-8 px-3 text-xs">Đẩy KOC đã tick sang Listing</button>
              </div>
            )}
            <div className="overflow-x-auto"><table className="tbl"><thead>{head(true)}</thead><tbody>{full.map((c) => row(c, true))}{!full.length && <Empty cols={9} />}</tbody></table></div>
          </form>
        </Panel>
        {pushed.length > 0 && (
          <Panel title={<>Đã đẩy sang Listing <span className="text-[13px] font-normal text-ink-3">· {pushed.length} KOC</span></>}
            action={can(me, 'data.export') ? <div className="flex flex-wrap gap-2"><a href={`/matching/${b.id}/export`} className="btn h-8 px-3 text-xs">Tải Excel gửi brand</a><a href={`/matching/${b.id}/export?all=1`} className="btn h-8 px-3 text-xs">Tải Excel nội bộ</a></div> : undefined}>
            {linked.length > 0 && <p className="mb-2 text-[13px]">Đợt listing: {linked.map((x, k) => <span key={x.id}>{k > 0 && ', '}<Link href={`/listing/${x.id}`} className="link">{x.name}</Link> ({x._count.items} KOC)</span>)}</p>}
            <form action={pushToListing}>
              <input type="hidden" name="briefId" value={b.id} />
              <div className="overflow-x-auto"><table className="tbl"><tbody>
                {pushed.map((c) => { const { d, s } = sd(c); return (
                  <tr key={c.id} className="align-top">
                    <td><KocCell href={pop(c.id, 'detail')} handle={c.handle} platform={c.platform} d={d} kocId={c.kocId} /></td>
                    <td><Total score={s} /></td><td><TierChip score={s} /></td>
                    <td className="text-xs tabular-nums">{quote(c) ? fmtVnd(quote(c)) : '—'}</td>
                    <td className="text-xs text-ink-3">{c.approvedAt ? `Đẩy ${fmtDate(c.approvedAt)}` : ''}</td>
                    <td><Act><button name="row" value={`return|${c.id}`} className="link text-xs">Đưa về</button><Link href={pop(c.id, 'calc')} scroll={false} className="link text-xs">Phân tích</Link></Act></td>
                  </tr>
                ); })}
              </tbody></table></div>
            </form>
          </Panel>
        )}
      </>}
    </>
  );
}

// ---------------------------------------------------------------- Bước 6. Sau khi air
/** GMV 30 ngày sau air của cả đợt (mọi KOC đã duyệt) so với mục tiêu GMV, chi phí và ROI cả đợt. */
/** Số TikTok 30 ngày sau air cho từng mục tiêu Key metrics (null = video không có số này: Orders, Visitors, Unique impressions chỉ có theo shop). */
const KPI_ACTUAL: Record<string, (d: DwhResult) => number | undefined> = {
  items: (d) => d.items, skuOrders: (d) => d.orders, customers: (d) => d.customers, impressions: (d) => d.impressions,
};
function GmvProgress({ bookings, target, kpi }: { bookings: { cost: number | null; extra: unknown; dwh: unknown }[]; target: number | null; kpi: Partial<Record<KpiKey, number>> }) {
  const rs = bookings.map(airResult);
  const gmv = rs.reduce((s, x) => s + (x.gmv ?? 0), 0);
  const cost = bookings.reduce((s, x) => s + (x.cost ?? 0), 0);
  const tk = rs.filter((x) => x.src === 'TikTok').length;
  const done = target ? gmv / target : null;
  const dwh = bookings.map((x) => x.dwh as DwhResult | null).filter((d): d is DwhResult => !!d?.rows);
  const targets = KPI.filter((k) => kpi[k.key]);
  return (
    <>
    <div className="mb-3 grid gap-x-6 gap-y-2 rounded-md border border-line px-4 py-3 text-[13px] sm:grid-cols-3">
      <div>
        <div className="text-xs text-ink-3">GMV 30 ngày sau air{target ? ' / mục tiêu' : ''}</div>
        <div className="font-semibold tabular-nums">{fmtVndShort(gmv)}{target ? <span className="font-normal text-ink-3"> / {fmtVndShort(target)} ({fmtPct(done, 0)})</span> : null}</div>
        {done != null && <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-sunken"><div className={`h-full ${done >= 1 ? 'bg-positive' : 'bg-accent'}`} style={{ width: `${Math.min(100, done * 100)}%` }} /></div>}
        {!target && <div className="text-2xs text-ink-3">Chưa đặt mục tiêu GMV (Sửa yêu cầu → phần 3)</div>}
      </div>
      <div><div className="text-xs text-ink-3">Chi phí booking</div><div className="font-semibold tabular-nums">{fmtVndShort(cost)}</div><div className="text-2xs text-ink-3">{bookings.length} booking · {tk} có số TikTok</div></div>
      <div><div className="text-xs text-ink-3">ROI cả đợt (GMV ÷ chi phí)</div><div className="font-semibold tabular-nums">{cost ? `${(gmv / cost).toFixed(2).replace('.', ',')} lần` : '—'}</div></div>
    </div>
    {targets.length > 0 && (
      <div className="mb-3 overflow-x-auto">
        <table className="tbl max-w-3xl">
          <thead><tr><th>Mục tiêu sau air</th><th className="text-right">Thực tế (TikTok, 30 ngày)</th><th className="text-right">Mục tiêu</th><th className="w-40">Đạt</th></tr></thead>
          <tbody>
            {targets.map((k) => {
              const f = KPI_ACTUAL[k.key];
              const v = f ? dwh.reduce((s, d) => s + (f(d) ?? 0), 0) : null;
              const r = v != null ? v / kpi[k.key]! : null;
              return (
                <tr key={k.key}>
                  <td>{k.label}</td>
                  <td className="text-right tabular-nums">{v != null ? fmtNum(v) : <span className="text-xs text-ink-3" title="Số này chỉ có theo shop trên Seller Center, không tách được theo video KOC">Không có theo video</span>}</td>
                  <td className="text-right tabular-nums">{fmtNum(kpi[k.key])}</td>
                  <td>{r != null && <div className="flex items-center gap-2"><div className="h-1.5 flex-1 overflow-hidden rounded-full bg-sunken"><div className={`h-full ${r >= 1 ? 'bg-positive' : 'bg-accent'}`} style={{ width: `${Math.min(100, r * 100)}%` }} /></div><span className="text-xs tabular-nums">{fmtPct(r, 0)}</span></div>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    )}
    </>
  );
}

async function AfterAir({ b, n, page, pop, listParams, sp }: Ctx) {
  const { rows, total } = await listPage(b, sp, page);
  const live = rows.filter((c) => c.stage === 'APPROVED');
  const kocIds = live.map((c) => c.kocId).filter((x): x is string => !!x);
  // Booking của mọi KOC đã duyệt (không chỉ trang đang xem) để cộng GMV cả đợt so với mục tiêu.
  const handles = (await db.matchCandidate.findMany({ where: { briefId: b.id, stage: 'APPROVED' }, select: { handle: true } })).map((c) => c.handle);
  const since = b.airMonth ? `${b.airMonth.slice(0, 4)}/${b.airMonth.slice(5)}` : null;
  const [jobs, bookings] = await Promise.all([
    kocIds.length ? db.job.findMany({ where: { kocId: { in: kocIds }, listingItem: { batch: { briefId: b.id } } }, select: { kocId: true, number: true, stage: true, reviewResult: true } }) : [],
    b.brand && handles.length ? db.$queryRaw<{ h: string; code: string; airDate: Date | null; cost: number | null; extra: Record<string, unknown>; dwh: unknown }[]>`
      select lower(channel) h, code, "airDate", cost, extra, dwh from "Booking"
      where lower(channel) = any(${handles}) and lower(regexp_replace(coalesce(brand, ''), '[^[:alnum:]]+', '', 'g')) = ${b.brand.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')}
        and (${since}::text is null or "planMonth" >= ${since})` : [],
  ]);
  return (
    <>
      <Todo briefId={b.id} step={6} />
      <Panel title="Kết quả sau khi air">
        <FilterBar briefId={b.id} f={sp} step={6} />
        <Summary step={6} n={n} label="KOC đã book" />
        <GmvProgress bookings={bookings} target={b.gmvTarget} kpi={parseKpi(b.kpi)} />
        <p className="mb-2 text-xs text-ink-3">View, GMV 30 ngày sau air lấy từ TikTok (DWH) theo đúng video trong link air. Booking chưa có số TikTok thì lấy số team điền trên Lark. ROI = GMV ÷ chi phí. Kết quả ghi lại được dùng cho lần chấm sau.</p>
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th>KOC</th><th>Job / booking</th><th className="text-right">View 30 ngày</th><th className="text-right">GMV mỗi video</th><th className="text-right">Chi phí / view</th><th className="text-right">ROI</th><th>Kết quả</th><th /></tr></thead>
            <tbody>
              {rowsWithDivider(rows, 6, 8, (c, dim) => {
                const { d } = sd(c);
                const on = c.stage === 'APPROVED';
                const js = jobs.filter((j) => j.kocId === c.kocId);
                const bs = bookings.filter((x) => x.h === c.handle);
                const rs = bs.map(airResult);
                const views = rs.reduce((s, x) => s + (x.views ?? 0), 0);
                const gmv = rs.reduce((s, x) => s + (x.gmv ?? 0), 0);
                const cost = bs.reduce((s, x) => s + (x.cost ?? 0), 0);
                const srcs = [...new Set(rs.filter((x) => x.gmv != null || x.views != null).map((x) => x.src))].join(' + ');
                const o = c.outcome as Outcome | null;
                return (
                  <tr key={c.id} className={`align-top ${dim}`}>
                    <td><KocCell href={pop(c.id, 'detail')} handle={c.handle} platform={c.platform} d={d} kocId={c.kocId} /></td>
                    <td className="text-xs">
                      {js.map((j) => <div key={j.number}><Link href={`/jobs?q=${j.number}`} className="link">Job #{j.number}</Link> · {j.stage}{j.reviewResult ? ` · ${j.reviewResult}` : ''}</div>)}
                      {bs.map((x) => <div key={x.code}>{x.code} · air {fmtDate(x.airDate)}</div>)}
                      {srcs && <div className="text-2xs text-ink-3">Số từ {srcs}{rs.some((x) => x.src === 'TikTok' && (x.days ?? 30) < 30) ? ' · chưa đủ 30 ngày' : ''}</div>}
                      {on && !js.length && !bs.length && <span className="text-ink-3">Chưa có</span>}
                      {!on && <StageChip stage={c.stage} />}
                    </td>
                    <td className="text-right tabular-nums">{views ? fmtShort(views) : '—'}</td>
                    <td className="text-right tabular-nums">{bs.length && gmv ? fmtVndShort(gmv / bs.length) : '—'}</td>
                    <td className="text-right tabular-nums">{views && cost ? fmtVnd(cost / views) : '—'}</td>
                    <td className="text-right tabular-nums">{cost && rs.some((x) => x.gmv != null) ? `${(gmv / cost).toFixed(2).replace('.', ',')} lần` : '—'}</td>
                    <td className="text-xs">{o ? <>{o.decision ? <b>{DECISIONS[o.decision]}</b> : 'Đã ghi'}{o.kpiMet != null && ` · KPI ${o.kpiMet ? 'đạt' : 'không đạt'}`}</> : on ? <span className="text-ink-3">Chưa ghi</span> : null}</td>
                    <td className="text-right">{on && <Link href={pop(c.id, 'outcome')} scroll={false} className="btn btn-primary h-7 px-2 text-xs">Ghi kết quả</Link>}</td>
                  </tr>
                );
              })}
              {!rows.length && <Empty cols={8} />}
            </tbody>
          </table>
        </div>
        <Pager params={listParams} page={page} perPage={PER} total={total} />
      </Panel>
    </>
  );
}
