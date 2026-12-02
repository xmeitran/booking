import Link from 'next/link';
import type { Brand, MatchBrief, MatchCandidate, Product } from '@prisma/client';
import { Avatar, Dialog } from '@/components/ui';
import { db } from '@/lib/db';
import { fmtDate, fmtNum, fmtPct, fmtShort, fmtVnd } from '@/lib/format';
import { PRICE_TYPES } from '@/lib/booking/listing';
import { RATING_TAGS } from '@/lib/koc/kocDirectory';
import { enoughData, type Finding, type MetricField, type Metrics, type Part, type ScoreResult } from '@/lib/matching/engine';
import { topVideosOf } from '@/lib/matching/data';
import { contentChecksFor } from '@/lib/matching/run';
import { SRC } from '@/lib/matching/explain';
import {
  capOf, CONFIG_GAP, CONTENT_ERRORS, CRIT_INPUTS, criterion, DECISIONS, GROUP_LABEL, KL_LEVELS, KO, koLabel, METRIC_INPUTS, parseRules, parseSlots, REQUIRED_MANUAL, SELL_MIN, STALE_DAYS,
  type Declare, type KocMetrics, type Manual, type MetricKey, type Outcome,
} from '@/lib/matching/spec';
import { can, type Me } from '@/lib/auth/session';
import { keepException, pick, rejectCandidate, restoreCandidate, saveDeclare, saveManual, saveOutcome } from '../actions';
import { channelUrl, Findings, ScoreBreakdown, StageChip, TierChip, Total, type CandData } from '../parts';
import { ScoreExplain } from '../ScoreExplain';

/** Mỗi popup chỉ hỏi đúng việc của nó: xem chi tiết, loại, giữ lại, nhập giá, chấm điểm, ghi kết quả sau air. */
export type Mode = 'detail' | 'reject' | 'keep' | 'price' | 'score' | 'outcome' | 'calc';
const TITLE: Record<Mode, string> = { detail: 'Chi tiết KOC', reject: 'Loại KOC', keep: 'Giữ lại KOC bị hệ thống loại', price: 'Lịch sử giá và cam kết', score: 'Chấm điểm', outcome: 'Kết quả sau khi air', calc: 'Phân tích điểm' };
const REUP = ['Shopee', 'Facebook', 'Instagram', 'Threads', 'YouTube'];
type BriefRef = MatchBrief & { brandRef: Brand | null; product: Product | null };

export async function CandidateDialog({ cid, mode, from, brief, me, step, page, base, err }: {
  cid: string; mode: Mode; from?: Mode; brief: BriefRef; me: Me; step: number; page?: string; base: string; err?: string;
}) {
  const c = await db.matchCandidate.findUnique({ where: { id: cid } });
  if (!c || c.briefId !== brief.id) return null;
  const m: Mode = mode in TITLE ? mode : 'detail';
  const d = (c.data ?? {}) as CandData;
  if (d.metrics) d.metrics.topVideos = (await topVideosOf([c])).get(`${c.platform}|${c.handle}`) ?? [];
  const s = (c.score ?? null) as ScoreResult | null;
  const go = (x: Mode) => `${base}&c=${c.id}&m=${x}`;
  /** Mở popup con (Phân tích điểm) từ popup hiện tại: nhớ popup gốc để nút "Quay lại" về đúng chỗ. */
  const sub = (x: Mode) => `${go(x)}&from=${m}`;
  const back = from && from in TITLE && from !== m ? go(from) : undefined;
  const hidden = <><input type="hidden" name="cid" value={c.id} /><input type="hidden" name="step" value={step} /><input type="hidden" name="page" value={page ?? ''} /><input type="hidden" name="m" value={m} /></>;
  const url = channelUrl(c.platform, c.handle);

  return (
    <Dialog title={`${TITLE[m]} · ${d.name ?? `@${c.handle}`}`} closeHref={base} backHref={back} wide={m === 'detail' || m === 'score' || m === 'calc'}>
      {err && <p role="alert" className="mb-3 rounded-md bg-critical-soft px-3 py-2 text-[13px] text-critical">{err}</p>}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md bg-sunken px-3 py-2">
        <div className="flex items-center gap-3">
          <Avatar src={d.avatarUrl} name={d.name ?? c.handle} size={36} />
          <div className="text-[13px]">
            <div>{url ? <a href={url} target="_blank" rel="noreferrer" className="link">@{c.handle} ↗</a> : `@${c.handle}`}{d.kl && ` · ${d.kl}`}{d.niche && ` · ${d.niche}`}</div>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5"><StageChip stage={c.stage} />{c.kocId ? <span className="text-xs text-ink-3">Trong Danh bạ (Lark Base) · <Link href={`/contacts/${c.kocId}`} target="_blank" className="link">Hồ sơ ↗</Link></span> : <span className="text-xs text-ink-3">Ngoài Danh bạ (DWH của Tech)</span>}</div>
          </div>
        </div>
        <div className="text-right"><div className="text-xs text-ink-3">Điểm phù hợp / 100</div><div className="text-lg"><Total score={s} /></div><TierChip score={s} /></div>
      </div>

      {m === 'detail' && <Detail c={c} d={d} s={s} brief={brief} me={me} go={go} sub={sub} hidden={hidden} />}
      {m === 'reject' && <Reject c={c} brief={brief} hidden={hidden} />}
      {m === 'keep' && <Keep c={c} hidden={hidden} />}
      {m === 'price' && <Price c={c} d={d} brief={brief} hidden={hidden} />}
      {m === 'score' && <Score c={c} d={d} s={s} hidden={hidden} go={sub} />}
      {m === 'outcome' && <OutcomeForm c={c} hidden={hidden} />}
      {m === 'calc' && <>
        <ScoreExplain score={s} />
        <Foot>
          {(s?.missing?.length ?? 0) > 0 && ['SHORTLIST', 'CONFIRMED', 'APPROVED'].includes(c.stage) && <Link href={go('score')} scroll={false} className="btn btn-primary">Bổ sung {s!.missing.length} tiêu chí</Link>}
          {!back && <Link href={go('detail')} scroll={false} className="btn">Chi tiết KOC</Link>}
        </Foot>
      </>}
    </Dialog>
  );
}

type P = { c: MatchCandidate; hidden: React.ReactNode };
const Foot = ({ children }: { children: React.ReactNode }) => <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-line pt-3">{children}</div>;
function F({ label, hint, wide, children }: { label: string; hint?: string; wide?: boolean; children: React.ReactNode }) {
  return <label className={`block ${wide ? 'col-span-full' : ''}`}><span className="label">{label}</span>{children}{hint && <span className="mt-0.5 block text-xs text-ink-3">{hint}</span>}</label>;
}
/** Chọn một trong vài nút (radio dạng nút bấm). */
function Choice({ name, value, options }: { name: string; value: string; options: [string, string][] }) {
  return (
    <div className="flex flex-wrap gap-1">
      {options.map(([v, label]) => (
        <label key={v} className="cursor-pointer">
          <input type="radio" name={name} value={v} defaultChecked={value === v} className="peer sr-only" />
          <span className="inline-flex h-8 min-w-8 items-center justify-center rounded-md border border-line px-2.5 text-[13px] hover:border-accent peer-checked:border-accent peer-checked:bg-accent peer-checked:text-surface peer-focus-visible:ring-2 peer-focus-visible:ring-focus">{label}</span>
        </label>
      ))}
    </div>
  );
}
const yn = (v: boolean | null | undefined) => (v === true ? 'yes' : v === false ? 'no' : '');
const YesNo = ({ name, v }: { name: string; v: boolean | null | undefined }) => <Choice name={name} value={yn(v)} options={[['yes', 'Có'], ['no', 'Không'], ['', 'Chưa rõ']]} />;

// ---------------------------------------------------------------- Chi tiết: chỉ xem, kèm nút việc tiếp theo
function Detail({ c, d, s, brief, me, go, sub, hidden }: P & { d: CandData; s: ScoreResult | null; brief: BriefRef; me: Me; go: (x: Mode) => string; sub: (x: Mode) => string }) {
  const m = d.metrics;
  const ko = (c.knockouts ?? []) as Finding[];
  const flags = ((c.flags ?? []) as Finding[]).filter((f) => f.code !== 'POOL' || c.stage === 'OUT');
  const canKeep = can(me, 'match.approve') || parseRules(brief.brandRef?.rules).exceptionApprover === me.id;
  const st = c.stage;
  return (
    <>
      <Sec title="Chỉ số kênh">
        {m ? (
          <>
            <dl className="grid gap-x-6 gap-y-1 text-[13px] sm:grid-cols-3">
              {([
                ['Follower', fmtNum(m.followers), 'followers'], ['View trung bình / video', fmtNum(m.medianViews), 'medianViews'], ['Tỉ lệ tương tác', m.er == null ? '—' : fmtPct(m.er), 'er'],
                ['Video gắn giỏ 30 ngày', fmtNum(m.ecVideos), 'ecVideos'], ['Sản phẩm bán 30 ngày', fmtNum(m.unitsSold), 'unitsSold'], ['GMV 30 ngày', fmtVnd(m.gmv), 'gmv'],
                ['Giá trị 1 đơn', fmtVnd(m.aov), 'aov'], ['Follower nữ', fmtPct(m.female), 'female'], ['18–24 · 25–34 tuổi', m.ages ? `${fmtPct(m.ages['18-24'])} · ${fmtPct(m.ages['25-34'])}` : '—', 'ages'],
                ['Giá tham khảo', d.price ? `${fmtVnd(d.price)} (${d.priceSource})` : '—', null], ['Đã book với UpBase', `${d.bookings ?? 0} lần`, null], ['Tỉnh nhiều follower', m.locations?.[0] ? `${m.locations[0].name} ${fmtPct(m.locations[0].share, 0)}` : '—', 'locations'],
                ['View TB video gắn giỏ', fmtNum(m.ecViews), null],
                ['CTR sản phẩm', vsTarget(m.ctr, brief.ctrTarget, m.clicks), null],
                ['CR (đơn ÷ click)', vsTarget(m.cr, brief.crTarget, m.clicks), null],
              ] as const).map(([k, v, f]) => <div key={k}><dt className="text-xs text-ink-3">{k}<Tip text={DEF[k]} /></dt><dd className="tabular-nums">{v}{f && <SrcTag m={m} f={f} />}</dd></div>)}
            </dl>
            {m.clicks ? <p className="mt-1.5 text-2xs text-ink-3">CTR, CR đo trên video KOC gắn sản phẩm shop UpBase ({fmtNum(m.clicks)} click), cần từ {fmtNum(SELL_MIN.impressions)} lượt hiển thị và {SELL_MIN.clicks} click. Chỉ để tham khảo, chưa tính vào điểm.</p> : null}
            {d.kwHits?.length ? <p className="mt-2 text-xs text-accent">Khớp từ khoá đợt: {d.kwHits.join(', ')}</p> : null}
            {d.like ? <p className="mt-1 text-xs text-accent">Giống KOC brand chỉ định @{d.like.seed}: {d.like.v}% (ngành bán, quy mô follower, % nữ, tỉ lệ tương tác)</p> : null}
            {m.categories?.some((x) => x.share > 0) ? (
              <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs"><span className="text-ink-3">Cơ cấu ngành</span>
                {m.categories.filter((x) => x.share > 0).slice(0, 4).map((x) => <span key={x.name} className="pill bg-sunken text-ink-2">{x.name} · {fmtPct(x.share, 0)}</span>)}
              </div>
            ) : null}
          </>
        ) : <p className="text-[13px] text-ink-3">Chưa có dữ liệu kênh. Mở kênh để xem trực tiếp.</p>}
      </Sec>

      {c.platform === 'TikTok' && <CartVideos handle={c.handle} />}

      {m?.topVideos.length ? (
        <Sec title={`Video nổi bật (${m.topVideos.length})`}>
          <ul className="divide-y divide-line rounded-md border border-line">
            {m.topVideos.map((v, i) => (
              <li key={i} className="flex items-center justify-between gap-4 px-3 py-2 text-[13px]">
                {v.url ? <a href={v.url} target="_blank" rel="noreferrer" className="min-w-0 truncate hover:text-accent hover:underline" title={v.title}>{videoTitle(v.title)}</a> : <span className="min-w-0 truncate" title={v.title}>{videoTitle(v.title)}</span>}
                <span className="shrink-0 text-xs whitespace-nowrap text-ink-3 tabular-nums">{fmtShort(v.views)} view{v.date ? ` · ${fmtDate(new Date(v.date))}` : ''}</span>
              </li>
            ))}
          </ul>
        </Sec>
      ) : null}

      {(ko.length > 0 || flags.length > 0 || c.rejectCode || c.exception) && (
        <Sec title="Lý do loại và cảnh báo">
          {c.rejectCode && <p className="text-[13px] text-critical">Đã loại: {koLabel(c.rejectCode)}{c.reason ? ` (${c.reason})` : ''}</p>}
          {c.exception && <p className="text-[13px] text-warning">Được giữ lại: {c.exception}</p>}
          <Findings list={ko} />
          {flags.length > 0 && <div className="mt-1"><Findings list={flags} /></div>}
        </Sec>
      )}

      <section className="mb-4">
        <div className="mb-2 flex items-center justify-between gap-3">
          <h3 className="text-[13px] font-semibold">Điểm phù hợp</h3>
          <Link href={sub('calc')} scroll={false} className="btn h-8 px-3 text-xs">Phân tích điểm</Link>
        </div>
        <ScoreBreakdown score={s} />
        {(s?.strengths.length || s?.weaknesses.length) ? (
          <div className={`mt-3 grid gap-3 ${s.strengths.length && s.weaknesses.length ? 'sm:grid-cols-2' : ''}`}>
            {s.strengths.length > 0 && (
              <div className="rounded-md border border-positive/30 bg-positive-soft/30 px-3 py-2">
                <div className="mb-1 text-xs font-medium text-positive">Điểm mạnh</div>
                <ul className="space-y-0.5 text-xs">{s.strengths.map((x) => <li key={x}>{x}</li>)}</ul>
              </div>
            )}
            {s.weaknesses.length > 0 && (
              <div className="rounded-md border border-critical/30 bg-critical-soft/30 px-3 py-2">
                <div className="mb-1 text-xs font-medium text-critical">Cần lưu ý</div>
                <ul className="space-y-0.5 text-xs">{s.weaknesses.map((x) => <li key={x}>{x}</li>)}</ul>
              </div>
            )}
          </div>
        ) : null}
      </section>

      <Foot>
        {st === 'POOL' && <>
          <Link href={go('reject')} scroll={false} className="btn">Loại</Link>
          <form action={pick}>{hidden}<input type="hidden" name="briefId" value={c.briefId} /><input type="hidden" name="one" value={c.id} /><button className="btn btn-primary">Chọn để hỏi giá</button></form>
        </>}
        {(st === 'SHORTLIST' || st === 'CONFIRMED' || st === 'APPROVED') && <>
          {st !== 'APPROVED' && <Link href={go('reject')} scroll={false} className="btn">Loại</Link>}
          <Link href={sub('score')} scroll={false} className="btn">Chấm điểm</Link>
          {st !== 'APPROVED' ? <Link href={go('price')} scroll={false} className="btn btn-primary">Giá &amp; lịch sử</Link> : <Link href={go('outcome')} scroll={false} className="btn btn-primary">Ghi kết quả sau air</Link>}
        </>}
        {(st === 'KO' || st === 'OUT') && canKeep && <Link href={go('keep')} scroll={false} className="btn btn-primary">Giữ lại</Link>}
        {st === 'REJECTED' && <form action={restoreCandidate}>{hidden}<button className="btn btn-primary">Khôi phục</button></form>}
      </Foot>
    </>
  );
}

// ---------------------------------------------------------------- Loại: chỉ chọn lý do
function Reject({ c, brief, hidden }: P & { brief: BriefRef }) {
  const content = contentChecksFor(brief);
  const late = ['SHORTLIST', 'CONFIRMED', 'APPROVED'].includes(c.stage);
  const other: string[] = [...(late ? ['PRICE'] : []), 'SCORE', 'OTHER'];
  const Opt = ({ code }: { code: string }) => {
    const k = KO[code as keyof typeof KO];
    return (
      <label className="flex cursor-pointer gap-2 rounded-md border border-line px-3 py-2 hover:border-accent has-[:checked]:border-accent has-[:checked]:bg-accent-soft">
        <input type="radio" name="code" value={code} required className="mt-0.5" />
        <span className="text-[13px]"><b className="font-medium">{k.label}</b>{k.rule && <span className="block text-xs text-ink-3">{k.rule}</span>}</span>
      </label>
    );
  };
  return (
    <form action={rejectCandidate}>{hidden}
      <p className="mb-2 text-[13px] text-ink-2">Chọn nhóm lý do. KOC vẫn nằm cuối danh sách, khôi phục được.</p>
      <fieldset className="mb-3"><legend className="label">Nội dung kênh</legend><div className="grid gap-1.5 sm:grid-cols-2">{content.map((k) => <Opt key={k} code={k} />)}</div></fieldset>
      <fieldset className="mb-3"><legend className="label">Lý do khác</legend><div className="grid gap-1.5 sm:grid-cols-2">{other.map((k) => <Opt key={k} code={k} />)}</div></fieldset>
      <F label="Ghi chú thêm (bắt buộc khi chọn &quot;Lý do khác&quot;)"><textarea name="reason" rows={2} placeholder="Vd: video 12/11 nói chữa khỏi mụn trong 3 ngày, link…" className="input" /></F>
      <Foot><button className="btn btn-danger">Loại KOC</button></Foot>
    </form>
  );
}

// ---------------------------------------------------------------- Giữ lại KOC bị hệ thống loại
function Keep({ c, hidden }: P) {
  const ko = (c.knockouts ?? []) as Finding[];
  const flags = ((c.flags ?? []) as Finding[]).filter((f) => f.code === 'POOL');
  return (
    <form action={keepException}>{hidden}
      <p className="mb-1 text-[13px] text-ink-2">Hệ thống loại vì:</p>
      <div className="mb-3 rounded-md bg-critical-soft/50 px-3 py-2"><Findings list={c.stage === 'OUT' ? flags : ko} empty="—" /></div>
      <F label="Lý do vẫn giữ lại"><input name="reason" required placeholder="Vd: brand chỉ định, KOC vừa đổi tệp" className="input" /></F>
      <Foot><button className="btn btn-primary">Giữ lại, đưa về "Đang xét"</button></Foot>
    </form>
  );
}

// ---------------------------------------------------------------- Nhập giá: giá + cam kết, phần thêm gập lại
/** Lịch sử giá của KOC: booking trên Lark (giá chốt), giá KOC báo ở các đợt khác, giá tham khảo ở Danh bạ / Lark 3.4. */
async function PriceHistory({ c }: { c: MatchCandidate }) {
  const [bookings, quotes, koc] = await Promise.all([
    db.booking.findMany({ where: { channel: { equals: c.handle, mode: 'insensitive' }, cost: { gt: 0 } }, orderBy: [{ airDate: { sort: 'desc', nulls: 'last' } }, { planAirDate: { sort: 'desc', nulls: 'last' } }], take: 8, select: { code: true, brand: true, cost: true, airDate: true, planAirDate: true, planMonth: true } }),
    db.matchCandidate.findMany({ where: { platform: c.platform, handle: c.handle, id: { not: c.id } }, select: { declare: true, updatedAt: true, brief: { select: { name: true } } }, orderBy: { updatedAt: 'desc' }, take: 20 }),
    c.kocId ? db.koc.findUnique({ where: { id: c.kocId }, select: { rateCard: true } }) : null,
  ]);
  const rows = [
    ...bookings.map((b) => ({ at: b.airDate ?? b.planAirDate, when: b.airDate || b.planAirDate ? null : b.planMonth, what: `${b.brand ?? '—'} · ${b.code}`, price: b.cost!, from: 'Giá chốt (Lark)' })),
    ...quotes.flatMap((q) => { const v = ((q.declare ?? {}) as Declare).quote; return v ? [{ at: q.updatedAt, when: null, what: q.brief.name, price: v, from: 'KOC báo (đợt khác)' }] : []; }),
  ].sort((x, y) => +(y.at ?? 0) - +(x.at ?? 0));
  if (!rows.length && !koc?.rateCard) return <p className="mb-3 rounded-md bg-sunken px-3 py-2 text-xs text-ink-3">Chưa có lịch sử giá: KOC chưa từng book với UpBase. Giá nhập ở đây sẽ được lưu cho lần sau.</p>;
  return (
    <div className="mb-3 rounded-md border border-line">
      <div className="border-b border-line bg-sunken px-3 py-1.5 text-xs font-medium text-ink-2">Lịch sử giá của KOC{koc?.rateCard ? ` · giá tham khảo Danh bạ / Lark: ${fmtVnd(koc.rateCard)}` : ''}</div>
      <table className="tbl text-xs"><tbody>
        {rows.slice(0, 8).map((r, i) => <tr key={i}><td className="whitespace-nowrap text-ink-3">{r.at ? fmtDate(r.at) : r.when ?? '—'}</td><td>{r.what}</td><td className="text-right whitespace-nowrap tabular-nums">{fmtVnd(r.price)}</td><td className="whitespace-nowrap text-ink-3">{r.from}</td></tr>)}
      </tbody></table>
    </div>
  );
}

function Price({ c, d, brief, hidden }: P & { d: CandData; brief: BriefRef }) {
  const dc = (c.declare ?? {}) as Declare;
  const rules = parseRules(brief.brandRef?.rules);
  return (
    <form action={saveDeclare}>{hidden}<input type="hidden" name="more" value="1" />
      <PriceHistory c={c} />
      <p className="mb-3 text-xs text-ink-3">
        {d.price ? `Giá tham khảo: ${fmtVnd(d.price)} (${d.priceSource}). ` : ''}{capOf(parseSlots(brief.slots), c.kl) ? `Ngân sách ≈ mỗi KOC ${c.kl}: ${fmtVnd(capOf(parseSlots(brief.slots), c.kl))}. ` : ''}
        Có giá và cam kết không đăng đối thủ{brief.gmvMax ? ', cho chạy ads' : ''} thì KOC tự chuyển "Đã báo giá".
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <F label="Giá KOC báo (₫, chưa thuế)"><input name="quote" inputMode="numeric" defaultValue={dc.quote ?? ''} autoFocus className="input" /></F>
        <F label="Loại giá"><select name="priceType" defaultValue={dc.priceType ?? 'Video'} className="input">{PRICE_TYPES.map((p) => <option key={p}>{p}</option>)}</select></F>
        <F label="Cam kết không đăng sản phẩm đối thủ sau air"><YesNo name="noCompetitor" v={dc.noCompetitor} /></F>
        <F label={`Cho chạy ads code / Spark Ads${brief.gmvMax ? ' (bắt buộc: brand chạy GMV Max)' : ''}`}><YesNo name="adsCode" v={dc.adsCode} /></F>
        {brief.expertClaim && <F label="Chứng chỉ hành nghề" hint="Nội dung đợt có nói chuyên môn: thiếu chứng chỉ thì KOC bị loại." wide><input name="certificate" defaultValue={dc.certificate ?? ''} placeholder="Vd: chứng chỉ dược sĩ số…" className="input" /></F>}
      </div>
      <details className="mt-3 rounded-md border border-line px-3 py-2">
        <summary className="cursor-pointer text-[13px] text-ink-2">Thông tin thêm (không bắt buộc)</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <F label="Số ngày cho chạy ads"><input name="adsDays" inputMode="numeric" defaultValue={dc.adsDays ?? ''} placeholder={`VD: ${rules.adsCodeDays}`} className="input" /></F>
          <F label="Số lần nhận sửa kịch bản / video"><input name="revisions" inputMode="numeric" defaultValue={dc.revisions ?? ''} className="input" /></F>
          <F label="Đã có hàng mẫu"><YesNo name="sample" v={dc.sample} /></F>
          <fieldset><legend className="label">Đồng ý đăng lại video ở</legend>
            <div className="flex flex-wrap gap-x-3 text-[13px]">{REUP.map((r) => <label key={r} className="flex items-center gap-1"><input type="checkbox" name="reup" value={r} defaultChecked={dc.reup?.includes(r)} />{r}</label>)}</div>
          </fieldset>
          <F label="Ghi chú" wide><input name="note" defaultValue={dc.note ?? ''} className="input" /></F>
        </div>
      </details>
      <Foot><button className="btn btn-primary">Lưu giá</button></Foot>
    </form>
  );
}

/** Giải thích từng chỉ số ở "Chỉ số kênh" (rê chuột / chạm vào ⓘ). */
const DEF: Record<string, string> = {
  'Follower': 'Số người theo dõi kênh ở lần cập nhật gần nhất.',
  'View trung bình / video': 'Lượt xem trung bình mỗi video gần đây của kênh.',
  'Tỉ lệ tương tác': '(Like + bình luận + chia sẻ) ÷ lượt xem, trung bình các video 30 ngày.',
  'Video gắn giỏ 30 ngày': 'Số video có gắn sản phẩm (giỏ hàng) trong 30 ngày.',
  'Sản phẩm bán 30 ngày': 'Số sản phẩm bán qua kênh trên toàn TikTok Shop trong 30 ngày (mọi shop, không riêng shop UpBase).',
  'GMV 30 ngày': 'Doanh thu affiliate của kênh trên toàn sàn trong 30 ngày. KOC ẩn GMV thì lấy giữa khoảng TikTok cho xem.',
  'Giá trị 1 đơn': 'GMV trung bình mỗi người mua (AOV) của kênh.',
  'Follower nữ': '% follower là nữ, theo TikTok Creator Marketplace.',
  '18–24 · 25–34 tuổi': '% follower ở nhóm tuổi 18–24 và 25–34.',
  'Giá tham khảo': 'Giá dùng tạm để tính chi phí / view trước khi KOC báo giá: giá chốt gần nhất trên Lark, giá net video, hoặc phí cast trong DWH.',
  'Đã book với UpBase': 'Số booking của kênh trên Lark.',
  'Tỉnh nhiều follower': 'Tỉnh có nhiều follower nhất và % follower ở đó.',
  'View TB video gắn giỏ': 'Lượt xem trung bình của video có gắn sản phẩm, 30 ngày.',
  'CTR sản phẩm': 'Click vào sản phẩm ÷ lượt hiển thị sản phẩm, đo trên video KOC gắn sản phẩm shop UpBase.',
  'CR (đơn ÷ click)': 'Đơn đặt ngay từ video ÷ click sản phẩm, đo trên video KOC gắn sản phẩm shop UpBase.',
};
/** Nút ⓘ: rê chuột hoặc chạm (focus) để xem giải thích. */
function Tip({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <span tabIndex={0} className="group relative ml-1 cursor-help text-ink-3 outline-none" aria-label={text}>ⓘ
      <span role="tooltip" className="invisible absolute top-5 left-0 z-30 w-64 rounded-md border border-line-strong bg-surface p-2 text-xs font-normal text-ink-2 shadow-lg group-hover:visible group-focus:visible">{text}</span>
    </span>
  );
}
/** Video gắn sản phẩm shop UpBase của KOC (DWH, gộp sẵn 6 giờ một lần) + link xem từng video. Video cho shop khác: Kalodata. */
async function CartVideos({ handle }: { handle: string }) {
  const r = await db.creatorMetric.findUnique({ where: { source_handle: { source: 'videos', handle } }, select: { m: true, updatedAt: true } });
  const [videos, views, gmv, items, imp, clicks, orders] = r?.m ?? [];
  return (
    <Sec title="Video gắn giỏ (shop UpBase)">
      {videos ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line px-3 py-2 text-[13px]">
          <span className="tabular-nums">{fmtNum(videos)} video · {fmtShort(views)} view · GMV {fmtShort(gmv)} · {fmtNum(items)} sản phẩm bán{imp && clicks ? ` · CTR ${fmtPct(clicks / imp)}` : ''}{clicks && orders != null ? ` · CR ${fmtPct(orders / clicks)}` : ''}</span>
          <a href={`/creator/${handle}?raw=videos`} target="_blank" rel="noreferrer" className="link text-xs">Xem từng video, mở trên TikTok ↗</a>
        </div>
      ) : <p className="text-[13px] text-ink-3">KOC chưa có video gắn sản phẩm shop UpBase.</p>}
      <p className="mt-1 text-2xs text-ink-3">Chỉ gồm video gắn sản phẩm của shop UpBase quản lý{r ? `, cập nhật ${fmtDate(r.updatedAt)}` : ''}. Video cho shop khác: xem trên Kalodata.</p>
    </Sec>
  );
}

/** CTR / CR của KOC, so với mục tiêu của đợt nếu có. */
const vsTarget = (v: number | null | undefined, target: number | null, clicks: number | null | undefined) =>
  v == null ? (clicks ? 'Chưa đủ mẫu' : '—') : `${fmtPct(v)}${target == null ? '' : v >= target ? ' · đạt mục tiêu' : ` · mục tiêu ${fmtPct(target)}`}`;

// ---------------------------------------------------------------- Chấm điểm: 1) số liệu còn thiếu 2) Booker chấm bằng mắt 3) hệ thống tự tính
/** Nguồn + ngày của một con số (kho, Danh bạ, Lark, Booker nhập). */
function SrcTag({ m, f }: { m: Metrics; f: MetricField }) {
  const x = m.src?.[f];
  if (!x) return null;
  const old = x.from === 'Booker' && x.at && Date.now() - +new Date(x.at) > STALE_DAYS * 86_400_000;
  return <span className={`ml-1 text-2xs ${old ? 'text-warning' : 'text-ink-3'}`} title={old ? `Nhập quá ${STALE_DAYS} ngày, nên cập nhật` : undefined}>{x.from === 'Booker' ? `Booker${x.by ? ` ${x.by}` : ''} nhập` : x.from}{x.at ? ` · ${fmtDate(new Date(x.at))}` : ''}{old ? ' · nên cập nhật' : ''}</span>;
}
const SCORE5: [string, string][] = [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5'], ['', 'Chưa chấm']];

async function Score({ c, d, s, hidden, go }: P & { d: CandData; s: ScoreResult | null; go: (x: Mode) => string }) {
  const manual = (c.manual ?? {}) as Manual;
  // Bỏ tiêu chí đã gỡ khỏi bộ tiêu chí (điểm lưu trước khi chấm lại vẫn còn).
  const parts = (s?.groups ?? []).flatMap((g) => g.parts).filter((p) => criterion(p.id));
  const isAuto = (p: Part) => criterion(p.id)?.auto === true;
  const dataParts = parts.filter((p) => isAuto(p) && p.gap && !p.na);
  const eyeParts = parts.filter((p) => !isAuto(p)).sort((x, y) => Number(REQUIRED_MANUAL.includes(y.id)) - Number(REQUIRED_MANUAL.includes(x.id)));
  const autoParts = parts.filter((p) => isAuto(p) && !p.gap);
  const [koc, niches] = await Promise.all([
    c.kocId ? db.koc.findUnique({ where: { id: c.kocId }, select: { metrics: true, kl: true, niche: true } }) : null,
    db.koc.findMany({ where: { niche: { not: null } }, distinct: ['niche'], select: { niche: true }, orderBy: { niche: 'asc' }, take: 60 }),
  ]);
  const mine = ((koc?.metrics ?? {}) as KocMetrics).booker ?? {};
  const shown = new Set<MetricKey>();
  const left = s?.missing?.length ?? parts.filter((p) => p.missing).length;
  const klOk = d.kl && (KL_LEVELS as readonly string[]).includes(d.kl);
  const pct100 = (v: number | string | undefined) => (typeof v === 'number' ? String(Math.round(v * 1000) / 10).replace('.', ',') : v ?? '');
  const Head = ({ title, note }: { n?: number; title: string; note: string }) => <div className="mt-5 mb-2 flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-1 first:mt-0"><h3 className="text-[13px] font-semibold">{title}</h3><span className="text-xs text-ink-3">{note}</span></div>;
  return (
    <form action={saveManual}>{hidden}
      <details className="mb-3 rounded-md border border-line px-3 py-2" open={!left}>
        <summary className="cursor-pointer text-[13px] font-medium">Điểm phù hợp {s?.total != null && <span className="font-normal text-ink-3">· {!left ? `${Math.round(s.total)}/100` : enoughData(s) ? `sơ bộ ${Math.round(s.total)}` : 'chưa đủ số liệu để chấm sơ bộ'}</span>}</summary>
        <div className="mt-2"><ScoreBreakdown score={s} /></div>
        <Link href={go('calc')} scroll={false} className="btn mt-2 h-8 px-3 text-xs">Phân tích điểm</Link>
      </details>
      <div className={`mb-3 rounded-md px-3 py-2 text-[13px] ${left ? 'border border-critical/30 bg-critical-soft/40' : 'bg-positive-soft text-positive'}`}>
        {left
          ? <><b className="text-critical">Thiếu {left} tiêu chí</b> · điểm chưa chính thức. Dữ liệu nhập được lưu vào hồ sơ KOC.</>
          : <b>Đủ tiêu chí · điểm chính thức</b>}
      </div>

      {(dataParts.length > 0 || !klOk) && <Head title="Bổ sung dữ liệu" note="Nhập số để chấm tự động, hoặc chấm 1–5 nếu không có số" />}
      {!klOk && (
        <div className="mb-2 grid gap-2 rounded-md border border-critical/50 bg-critical-soft/20 px-3 py-2 sm:grid-cols-2">
          <F label="Cấp KOC (KL)" hint={d.kl ? `Hiện là "${d.kl}", chưa đúng KL1–KL7` : 'Dùng để so mức chuẩn và ngưỡng theo cấp'}>
            <select name="koc|kl" defaultValue="" className="input"><option value="">— Chọn —</option>{KL_LEVELS.map((k) => <option key={k}>{k}</option>)}</select>
          </F>
          {!d.niche && <F label="Tệp kênh" hint="Theo danh sách tệp kênh chuẩn"><input name="koc|niche" list="niche-list" defaultValue={koc?.niche ?? ''} className="input" /><datalist id="niche-list">{niches.map((n) => <option key={n.niche} value={n.niche!} />)}</datalist></F>}
        </div>
      )}
      <div className="grid gap-2">
        {dataParts.map((p) => {
          const mm = manual[p.id];
          const done = !!mm && mm.by !== 'AI';
          const config = CONFIG_GAP.test(p.why ?? p.value ?? ''); // lý do máy không tính (giữ cả khi Booker đã chấm thay)
          const keys = config ? [] : (CRIT_INPUTS[p.id] ?? []).filter((k) => !shown.has(k));
          keys.forEach((k) => shown.add(k));
          return (
            <div key={p.id} className={`rounded-md border px-3 py-2 ${done ? 'border-line' : 'border-critical/50 bg-critical-soft/20'}`}>
              <div className="text-[13px]"><b className={`font-medium ${done ? '' : 'text-critical'}`}>{p.label}</b> <span className="pill bg-sunken text-ink-3">Thiếu dữ liệu</span>{p.must && <span className="ml-1 pill bg-critical-soft text-critical">Brand yêu cầu</span>}</div>
              <div className="text-xs text-ink-3">{criterion(p.id)?.measure}{!done && p.value ? ` · ${p.value}` : ''}</div>
              {keys.length > 0 && (
                <div className="mt-2 grid gap-2 sm:grid-cols-3">
                  {keys.map((k) => {
                    const x = METRIC_INPUTS.find((i) => i.key === k)!;
                    const prev = mine[k];
                    return <F key={k} label={`${x.label}${x.unit === '%' ? ' (%)' : x.unit === '₫' ? ' (₫)' : ''}`} hint={prev ? `Cập nhật ${fmtDate(new Date(prev.at))}${prev.by ? ` · ${prev.by}` : ''}` : x.hint}>
                      <input name={`metric|${k}`} inputMode={x.unit === 'chữ' ? 'text' : 'decimal'} defaultValue={x.unit === '%' ? pct100(prev?.v) : prev?.v ?? ''} className="input h-8" />
                    </F>;
                  })}
                </div>
              )}
              {config && <div className="mt-1 text-xs text-warning">Đợt chưa đủ thông tin (TA, ngành, giá) để chấm tự động.</div>}
              <div className="mt-2 flex flex-wrap items-center gap-2"><span className="text-xs text-ink-3" title={keys.length ? 'Có số liệu thì chấm theo số liệu' : undefined}>{keys.length ? 'Không có số liệu:' : 'Điểm:'}</span><Choice name={`score|${p.id}`} value={done ? String(mm!.score) : ''} options={SCORE5} /></div>
              <div className="mt-1 text-xs text-ink-3">1: {criterion(p.id)?.scale[0]} · 3: {criterion(p.id)?.scale[1]} · 5: {criterion(p.id)?.scale[2]}</div>
            </div>
          );
        })}
      </div>

      <Head title="Đánh giá của Booker" note="Thang 1–5 · * bắt buộc" />
      <div className="grid gap-2">
        {eyeParts.map((p) => {
          const cr = criterion(p.id);
          const mm = manual[p.id];
          const ai = mm?.by === 'AI' ? mm : null;
          const done = !!mm && !ai;
          const required = REQUIRED_MANUAL.includes(p.id);
          return (
            <div key={p.id} className={`rounded-md border px-3 py-2 ${done ? 'border-line' : 'border-critical/50 bg-critical-soft/20'}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 max-w-md text-[13px]">
                  <b className={`font-medium ${done ? '' : 'text-critical'}`}>{p.label}{required && ' *'}</b>{p.must && <span className="ml-1 pill bg-critical-soft text-critical">Brand yêu cầu</span>}
                  <div className="text-xs text-ink-3">{cr?.measure}</div>
                  {ai && <div className="mt-0.5 text-xs text-accent">AI gợi ý {ai.score}/5{ai.note ? `: ${ai.note}` : ''} · tham khảo</div>}
                </div>
                <Choice name={`score|${p.id}`} value={done ? String(mm!.score) : ''} options={SCORE5} />
              </div>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-ink-3">1: {cr?.scale[0]} · 3: {cr?.scale[1]} · 5: {cr?.scale[2]}</span>
                <input name={`snote|${p.id}`} defaultValue={done ? mm!.note ?? '' : ''} placeholder="Ghi chú (tuỳ chọn)" aria-label={`Ghi chú ${p.label}`} className="input h-7 w-56 text-xs" />
              </div>
            </div>
          );
        })}
      </div>

      <Head title={`Chấm tự động (${autoParts.length})`} note="Theo dữ liệu kênh và lịch sử hợp tác · bấm &quot;Sửa điểm&quot; để chấm lại" />
      <p className="mb-2 text-xs text-ink-3">Số trong DWH là số 30 ngày của kênh trên toàn TikTok Shop (Creator Marketplace); ngày ghi cạnh số là ngày kho cập nhật kênh đó. Seller Center chỉ hiện số trên shop của brand nên thường khác.</p>
      <ul className="divide-y divide-line rounded-md border border-line bg-sunken text-[13px]">
        {autoParts.map((p) => {
          const mm = manual[p.id];
          const own = !!mm && mm.by !== 'AI';
          return (
            <li key={p.id} className="px-3 py-1.5 text-ink-2">
              <div className="flex items-start justify-between gap-3">
                <span className="min-w-0"><span className="pill mr-1 bg-surface text-ink-3">{p.na ? 'Không áp dụng' : own ? 'Booker sửa' : 'Tự động'}</span>{p.label}
                  <span className="block text-xs text-ink-3">{p.value}{p.src ? ` · ${p.src}` : ''}</span>
                  {SRC[p.id]?.from && <span className="block text-2xs text-ink-3">Nguồn: {SRC[p.id].from}</span>}
                  {own && mm.note && <span className="block text-2xs text-warning">Lý do sửa: {mm.note}</span>}
                </span>
                <b className="shrink-0 tabular-nums">{p.score == null ? '—' : `${p.score}/5`}</b>
              </div>
              {!p.na && (
                <details className="mt-1" open={own}>
                  <summary className="cursor-pointer text-xs text-accent">Sửa điểm</summary>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <input type="hidden" name={`override|${p.id}`} value="1" />
                    <Choice name={`score|${p.id}`} value={own ? String(mm.score) : ''} options={[...SCORE5.slice(0, 5), ['', 'Theo dữ liệu']]} />
                    <input name={`snote|${p.id}`} defaultValue={own ? mm.note ?? '' : ''} placeholder="Lý do sửa (bắt buộc)" aria-label={`Lý do sửa ${p.label}`} className="input h-7 w-56 text-xs" />
                  </div>
                </details>
              )}
            </li>
          );
        })}
        {!autoParts.length && <li className="px-3 py-1.5 text-xs text-ink-3">Chưa có tiêu chí nào chấm tự động.</li>}
      </ul>
      {s?.mustFail.length ? <p className="mt-2 text-xs text-critical">Trượt yêu cầu bắt buộc của brand: {s.mustFail.join(', ')}</p> : null}
      <Foot><button className="btn btn-primary">Lưu</button></Foot>
    </form>
  );
}

// ---------------------------------------------------------------- Kết quả sau air
async function OutcomeForm({ c, hidden }: P) {
  const o = (c.outcome ?? {}) as Outcome;
  const rating = c.kocId ? await db.kocRating.findUnique({ where: { dealId: `MC-${c.id}` } }) : null;
  return (
    <form action={saveOutcome} className="grid gap-3 sm:grid-cols-2">{hidden}
      <F label="Đạt KPI view / GMV"><YesNo name="kpiMet" v={o.kpiMet} /></F>
      <F label="Nộp kịch bản, video, air đúng hạn"><YesNo name="onTime" v={o.onTime} /></F>
      <F label="Lần sau">
        <select name="decision" defaultValue={o.decision ?? ''} className="input"><option value="">—</option>{Object.entries(DECISIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </F>
      {c.kocId && <F label="Chấm sao KOC"><select name="stars" defaultValue={rating?.stars ?? ''} className="input"><option value="">—</option>{[5, 4, 3, 2, 1].map((x) => <option key={x} value={x}>{'★'.repeat(x)}</option>)}</select></F>}
      <details className="col-span-full rounded-md border border-line px-3 py-2">
        <summary className="cursor-pointer text-[13px] text-ink-2">Thông tin thêm (không bắt buộc)</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <F label="Nghiệm thu đạt ngay lần đầu"><YesNo name="firstPass" v={o.firstPass} /></F>
          <F label="Giữ video công khai từ 90 ngày"><YesNo name="keptPublic" v={o.keptPublic} /></F>
          <F label="Lỗi nội dung"><select name="contentError" defaultValue={o.contentError ?? ''} className="input"><option value="">Không</option>{Object.entries(CONTENT_ERRORS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></F>
          {c.kocId && (
            <fieldset className="col-span-full"><legend className="label">Nhận định</legend>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[13px]">{RATING_TAGS.map((t) => <label key={t.code} className="flex items-center gap-1"><input type="checkbox" name="tags" value={t.code} defaultChecked={rating?.tags.includes(t.code)} />{t.label}</label>)}</div>
            </fieldset>
          )}
        </div>
      </details>
      <F label="Ghi chú" wide><input name="note" defaultValue={o.note ?? ''} className="input" /></F>
      <div className="col-span-full"><Foot><button className="btn btn-primary">Lưu kết quả</button></Foot></div>
    </form>
  );
}

/** Tiêu đề video gọn: bỏ hashtag và khoảng trắng thừa; chỉ có hashtag thì giữ nguyên. */
const videoTitle = (t: string) => t.replace(/#[^\s#]+/g, '').replace(/\s+/g, ' ').trim() || t || 'Video';
function Sec({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="mb-4"><h3 className="mb-2 text-[13px] font-semibold">{title}</h3>{children}</section>;
}
