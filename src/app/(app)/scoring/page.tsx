import Link from 'next/link';
import { db } from '@/lib/db';
import { requireUser } from '@/lib/auth/session';
import type { Part, ScoreResult } from '@/lib/matching/engine';
import { ScoreBreakdown } from '../matching/parts';
import {
  BANDS, CHANNELS, CONTENT_CHECKS, CRIT_INPUTS, CRITERIA, GROUP0, GROUP_LABEL, GROUPS, KO, koLabel, METRIC_INPUTS, REQUIRED_MANUAL, STAGES, STALE_DAYS, TIERS, WEIGHTS,
  type Criterion, type Group, type Stage,
} from '@/lib/matching/spec';

// Tab "Cơ chế tính điểm": đọc thẳng hằng số trong spec.ts nên luôn khớp với engine đang chạy; phần cuối lần lại điểm đã lưu của một KOC.

const vn = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
const pct = (v: number) => `${vn.format(Math.round(v * 1000) / 10)}%`;
const num = (v: number) => vn.format(v);
/** Đơn vị hiển thị bậc điểm: tiền tố mô tả giá trị đem so + cách ghi số. */
const UNIT: Record<keyof typeof BANDS, [label: string, f: (v: number) => string]> = {
  A1: ['% follower khớp', pct], A2: ['% GMV ngành', pct], B1: ['View ÷ follower', pct], B2: ['Tỉ lệ tương tác', pct], G0_REGION: ['% follower ở khu vực', pct],
  C1: ['So với mức chuẩn', pct],
  E1: ['So với mức chuẩn', (v) => `${num(v)}×`],
  TE1: ['₫ / view', num],
  E2: ['Sao trung bình', num],
  G0_AFFORD: ['Giá trị 1 đơn ÷ giá SP', pct],
  G0_FREQ: ['Video / tuần', num],
};
/** Bậc điểm → [khoảng giá trị "từ a đến dưới b", điểm]. */
const bandRows = (id: keyof typeof BANDS) => BANDS[id].map(([up, score], i, all) => {
  const lo = i ? all[i - 1][0] : null;
  const f = UNIT[id][1];
  return [lo == null ? `dưới ${f(up)}` : up === Infinity ? `từ ${f(lo)}` : `${f(lo)}–${f(up)}`, score] as const;
});

const DWH = 'DWH của Tech';
/** Tiêu chí máy tính: lấy số từ đâu, cột gốc, luật khi không chỉ là bậc điểm. */
const SRC: Record<string, { from: string; field?: string; rule?: string }> = {
  A1: { from: `Chân dung follower (${DWH}) so với TA của sản phẩm`, field: 'follower_gender_female, age_*_follower_rate, follower_state_location', rule: 'Lấy trung bình % follower khớp giới tính, độ tuổi, khu vực của sản phẩm, rồi xếp theo bậc' },
  A2: { from: `% GMV theo ngành (${DWH}); Tệp kênh trong Danh bạ`, field: 'creator_channel_categories.gmv_rate', rule: '% GMV thuộc ngành của brand xếp theo bậc. Nếu sản phẩm có tệp kênh ưu tiên: khớp = 5, không khớp = 1. Có cả hai thì lấy trung bình' },
  A3: { from: 'Booker chấm. AI gợi ý từ tiêu đề video nổi bật, chỉ để tham khảo' },
  B1: { from: `View trung bình ÷ follower (${DWH})`, field: 'avg_video_play_count, follower_count' },
  B2: { from: `Tỉ lệ tương tác video (${DWH})`, field: 'video_engagement_rate' },
  C1: { from: `GMV 30 ngày ÷ số video gắn giỏ (${DWH}), so với mức chuẩn cùng cấp KOC`, field: 'gmv_amount, ec_video_count' },
  C2: { from: 'Booking đã air với UpBase (Lark)', field: 'Ngày air/live real, GMV 30 ngày', rule: 'Chưa từng → 1 · 1–3 video → 3 · trên 3 video → 4, hoặc 5 nếu GMV 30 ngày trung bình đạt mức chuẩn' },
  E1: { from: 'Giá ÷ view trung bình, so với mức chuẩn cùng cấp KOC', field: 'Giá lấy theo thứ tự: KOC báo → giá chốt gần nhất (Lark) → giá net video (Lark) → phí cast (DWH)' },
  TE1: { from: 'Giá ÷ view trung bình', field: 'Giá lấy theo thứ tự: KOC báo → giá chốt gần nhất (Lark) → giá net video (Lark) → phí cast (DWH)' },
  E2: { from: 'Sao Booker chấm sau mỗi job (trong app)', rule: 'Trung bình 3 lần gần nhất, xếp theo bậc. Chưa có rating → không tính (không thiếu, không cộng)' },
  E3: { from: 'Booking (Lark), job trong app, kết quả sau air', rule: 'Trễ trên 2 ngày từ 2 lần hoặc có lần không đạt KPI → 1 · đạt KPI từ 2 lần → 5 (có trễ thì 4) · còn lại, hoặc chưa hợp tác trong 6 tháng → 3' },
  G0_LIFESTYLE: { from: `Số video gắn giỏ ÷ số video 30 ngày (${DWH})`, field: 'ec_video_count, video_count_30d', rule: 'Trên 70% video gắn giỏ → 1. Còn lại Booker chấm' },
  G0_REGION: { from: `% follower ở khu vực của sản phẩm (${DWH})`, field: 'follower_state_location' },
  G0_AFFORD: { from: `Giá trị 1 đơn của kênh ÷ giá sản phẩm (giá deal của đợt, không có thì giá niêm yết)`, field: 'avg_gmv_per_buyer_amount' },
  G0_FREQ: { from: `Số video 30 ngày ÷ 4,3 tuần (${DWH})`, field: 'video_count_30d' },
  G0_ADS: { from: 'KOC khai ở bước Hỏi giá', rule: 'Không đồng ý → 1 · đồng ý nhưng thiếu ngày → 3 · đủ ngày → 4, có reup thêm kênh → 5' },
  G0_SCRIPT: { from: 'KOC khai ở bước Hỏi giá', rule: 'Không nhận sửa → 1 · 1 vòng → 3 · từ 2 vòng → 5' },
};

/** Điều kiện loại / cảnh báo trước khi chấm, theo mã nội bộ (không hiện mã). */
const AUTO_KO: [code: keyof typeof KO, data: string][] = [
  ['POOL', `% GMV ngành (${DWH}) so với ngưỡng ngành của brand; cấp KOC so với các cấp cần book`],
  ['BL', 'Danh bạ'],
  ['I36', 'Danh sách KOC brand cấm ở bước Nhập yêu cầu'],
  ['BR', 'Đánh giá kênh trong app'],
  ['K6', 'Lịch sử booking (Lark) và job trong app, so với ngày air dự kiến và số ngày chống trùng của brand'],
  ['K7', 'Booking cùng tháng air cho brand cùng tập đoàn / ngành con (Lark)'],
  ['K9', `Follower, view trung bình, lượt bán 30 ngày (${DWH}), chi phí / view, giá, so với ngưỡng theo cấp KOC của brand. Mục "Bắt buộc" không đạt thì loại, mục khác chỉ cảnh báo`],
  ['K10', `% nữ, % 18–34 tuổi, % khu vực (${DWH}) so với mức tối thiểu của sản phẩm`],
  ['K13', `Số video gắn giỏ, lượt bán, GMV, số sản phẩm quảng bá (${DWH}) đều bằng 0 thì loại. Chỉ khi mục tiêu Bán hàng`],
  ['K15', 'Trễ, huỷ job, bị chấm "Khó phối hợp", lỗi content nặng trong 6 tháng'],
  ['K8', 'KOC không cam kết không đăng đối thủ (bước Hỏi giá) thì loại. Video nổi bật nhắc / gắn sản phẩm đối thủ thì chỉ cảnh báo'],
  ['K12', 'Chứng chỉ KOC khai ở bước Hỏi giá, khi đợt có nói về chuyên môn'],
  ['K14', 'KOC khai ở bước Hỏi giá, khi brand chạy GMV Max'],
];

function Who({ c }: { c: Criterion }) {
  if (c.auto) return <><span className="pill bg-accent-soft text-accent">Máy tự tính</span>{CRIT_INPUTS[c.id] && <div className="mt-1 text-2xs text-ink-3">Thiếu số: Booker nhập số hoặc chấm cảm nhận</div>}</>;
  if (REQUIRED_MANUAL.includes(c.id)) return <span className="pill bg-critical-soft text-critical">Booker chấm · bắt buộc</span>;
  return <span className="pill bg-warning-soft text-warning">Booker chấm</span>;
}

function Scale({ c }: { c: Criterion }) {
  const s = SRC[c.id];
  const bands = c.id in BANDS ? bandRows(c.id as keyof typeof BANDS) : null;
  return (
    <div className="space-y-1">
      {bands && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="mr-1 text-xs text-ink-3">{UNIT[c.id as keyof typeof BANDS][0]}:</span>
          {bands.map(([range, score]) => <span key={range} className="pill bg-sunken text-ink-2">{range} → <b className="ml-1 text-ink">{score}</b></span>)}
        </div>
      )}
      {s?.rule && <div className="text-xs text-ink-2">{s.rule}</div>}
      {!c.auto && (
        <div className="flex flex-wrap gap-1">
          {c.scale.map((t, i) => <span key={i} className="pill bg-sunken text-ink-2"><b className="mr-1 text-ink">{[1, 3, 5][i]}</b> {t}</span>)}
        </div>
      )}
    </div>
  );
}

function CriteriaTable({ list }: { list: Criterion[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-surface">
      <table className="tbl">
        <thead><tr><th className="w-56">Tiêu chí</th><th>Ai chấm</th><th className="w-[34%]">Lấy số từ đâu</th><th>Thang điểm (1–5)</th></tr></thead>
        <tbody>
          {list.map((c) => (
            <tr key={c.id}>
              <td>
                <div className="font-medium">{c.label}</div>
                {c.channels && <div className="text-xs text-ink-3">Chỉ kênh {c.channels.join(', ')}</div>}
                {c.notChannels && <div className="text-xs text-ink-3">Không áp kênh {c.notChannels.join(', ')}</div>}
              </td>
              <td><Who c={c} /></td>
              <td>
                <div className="text-[13px]">{c.auto ? SRC[c.id]?.from ?? c.measure : c.measure}</div>
                {c.auto && SRC[c.id]?.field && <div className="mt-0.5 font-mono text-2xs text-ink-3">{SRC[c.id]!.field}</div>}
                {!c.auto && SRC[c.id] && <div className="mt-0.5 text-xs text-ink-3">{SRC[c.id]!.from}</div>}
              </td>
              <td><Scale c={c} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Section({ n, title, children, note }: { n: number; title: string; children: React.ReactNode; note?: React.ReactNode }) {
  return (
    <section className="mb-8">
      <h2 className="mb-1 text-base font-semibold">{n}. {title}</h2>
      {note && <p className="mb-3 max-w-4xl text-[13px] text-ink-2">{note}</p>}
      {children}
    </section>
  );
}

// ---------------------------------------------------------------- Kiểm tra 1 KOC
type SourceTag = { label: string; tone: string };
function sourceOf(p: Part): SourceTag {
  if (p.must && !p.missing) return { label: 'Bắt buộc (chỉ lọc)', tone: 'bg-sunken text-ink-2' };
  if (p.na) return { label: 'Không tính', tone: 'bg-sunken text-ink-3' };
  if (p.manual) return { label: 'Booker chấm', tone: 'bg-warning-soft text-warning' };
  if (p.missing) return p.gap ? { label: 'Thiếu số liệu', tone: 'bg-critical-soft text-critical' } : { label: p.required ? 'Chưa chấm (bắt buộc)' : 'Chưa chấm', tone: 'bg-critical-soft text-critical' };
  if (/tạm tính/.test(p.value ?? '')) return { label: 'Tạm tính 3 (điểm cũ)', tone: 'bg-sunken text-ink-3' };
  if (/^Chưa hợp tác/.test(p.value ?? '')) return { label: 'Mặc định khi chưa có', tone: 'bg-warning-soft text-warning' };
  if (p.src?.includes('Booker')) return { label: 'Booker nhập số', tone: 'bg-accent-soft text-accent' };
  return { label: p.src?.includes('Lark') ? 'Số liệu (Lark)' : 'Số liệu', tone: 'bg-accent-soft text-accent' };
}
const n1 = (x: number) => vn.format(Math.round(x * 10) / 10);

async function Checker({ briefId, handle }: { briefId?: string; handle?: string }) {
  const briefs = await db.matchBrief.findMany({ where: { template: false, ranAt: { not: null } }, select: { id: true, name: true }, orderBy: { updatedAt: 'desc' } });
  const h = handle?.trim().replace(/^@/, '').toLowerCase();
  const c = briefId && h ? await db.matchCandidate.findFirst({ where: { briefId, handle: h }, select: { id: true, handle: true, stage: true, score: true, knockouts: true, flags: true, kl: true } }) : null;
  const picks = briefId && !c ? await db.matchCandidate.findMany({
    where: { briefId, total: { not: null } },
    select: { handle: true, stage: true, total: true },
    orderBy: [{ approvedAt: { sort: 'desc', nulls: 'last' } }, { total: { sort: 'desc', nulls: 'last' } }], take: 12,
  }) : [];
  const s = c?.score as ScoreResult | null | undefined;
  const scored = s?.groups.filter((g) => g.score != null) ?? [];
  const wSum = scored.reduce((x, g) => x + g.weight, 0);
  const ko = (c?.knockouts ?? []) as { code: string; detail: string }[];

  return (
    <div className="rounded-lg border border-line bg-surface p-4">
      <form className="flex flex-wrap items-end gap-3">
        <label className="min-w-64 flex-1"><span className="label">Đợt</span>
          <select name="brief" defaultValue={briefId ?? ''} className="input">
            <option value="">— Chọn đợt —</option>
            {briefs.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
        <label className="w-56"><span className="label">ID kênh KOC</span><input name="koc" defaultValue={handle ?? ''} placeholder="@ten_kenh" className="input" /></label>
        <button className="btn btn-primary">Xem phép tính</button>
      </form>

      {briefId && h && !c && <p className="mt-3 text-[13px] text-critical">Không thấy @{h} trong đợt này.</p>}
      {picks.length > 0 && (
        <div className="mt-3 text-[13px]">
          <span className="text-ink-3">Hoặc chọn nhanh:</span>{' '}
          {picks.map((p) => (
            <Link key={p.handle} href={`?brief=${briefId}&koc=${p.handle}#kiem-tra`} className="mr-2 inline-block link">@{p.handle} <span className="text-ink-3">({p.total == null ? '—' : n1(p.total)} · {STAGES[p.stage as Stage] ?? p.stage})</span></Link>
          ))}
        </div>
      )}

      {c && (
        <div className="mt-4">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <b>@{c.handle}</b>
            <span className="pill bg-sunken text-ink-2">{STAGES[c.stage as Stage] ?? c.stage}</span>
            {c.kl && <span className="pill bg-sunken text-ink-2">{c.kl}</span>}
            <Link href={`/matching/${briefId}?c=${c.id}&m=detail`} className="link text-[13px]">Mở trong đợt ↗</Link>
          </div>
          {ko.length > 0 && (
            <p className="mb-3 rounded-md bg-critical-soft px-3 py-2 text-[13px] text-critical">
              Bị loại trước khi chấm: {ko.map((k) => `${koLabel(k.code)} (${k.detail})`).join('; ')}
            </p>
          )}
          {!s ? <p className="text-[13px] text-ink-3">KOC này chưa có điểm.</p> : (
            <>
              <div className="mb-3 rounded-lg border border-line p-3"><ScoreBreakdown score={s} /></div>
              <div className="overflow-x-auto rounded-lg border border-line">
                <table className="tbl">
                  <thead><tr><th>Nhóm / tiêu chí</th><th>Số liệu, ghi chú</th><th className="text-right">Điểm</th><th>Nguồn điểm</th></tr></thead>
                  <tbody>
                    {s.groups.map((g) => (
                      <GroupRows key={g.group} group={g.group} weight={g.weight} score={g.score} parts={g.parts} note={g.note} />
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 rounded-md bg-sunken px-3 py-2 text-[13px]">
                <div className="font-mono">
                  Tổng = ({scored.map((g) => `${n1(g.score!)}×${g.weight}`).join(' + ')}) ÷ 5{wSum !== 100 ? ` ÷ ${wSum} × 100` : ''} = <b>{s.total == null ? '—' : n1(s.total)}</b>
                </div>
                <div className="mt-1 text-ink-2">
                  Kết luận: <b>{s.tier}</b>{s.mustFail.length ? ` (trượt yêu cầu bắt buộc: ${s.mustFail.join(', ')})` : ''}
                  {s.missing?.length ? <> · <span className="text-critical">Còn thiếu {s.missing.length} mục ({s.missing.map((x) => x.label).join(', ')}): số trên chỉ để xếp thứ tự, chưa chính thức</span></> : s.complete ? ' · Đủ mục: điểm chính thức' : ''}
                  {wSum !== 100 && <> · Nhóm chưa có điểm không tính, chia lại trên {wSum}% trọng số còn lại</>}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function GroupRows({ group, weight, score, parts, note }: { group: Group; weight: number; score: number | null; parts: Part[]; note?: string }) {
  return (
    <>
      <tr className="bg-sunken/50">
        <td colSpan={2} className="font-medium">{GROUP_LABEL[group]} <span className="text-xs font-normal text-ink-3">· trọng số {weight}%{note ? ` · ${note}` : ''}</span></td>
        <td className="text-right font-semibold">{score == null ? '—' : n1(score)}</td>
        <td className="text-xs text-ink-3">{score == null ? 'Chưa có điểm, không tính' : `Góp ${n1((score * weight) / 5)} điểm vào tổng`}</td>
      </tr>
      {parts.map((p) => {
        const t = sourceOf(p);
        return (
          <tr key={p.id}>
            <td className="pl-6">{p.label}</td>
            <td className="text-ink-2">{p.value ?? '—'}{p.src && <span className="block text-2xs text-ink-3">{p.src}</span>}</td>
            <td className="text-right tabular-nums">{p.score ?? '—'}</td>
            <td><span className={`pill ${t.tone}`}>{t.label}</span></td>
          </tr>
        );
      })}
    </>
  );
}

// ---------------------------------------------------------------- Trang
export default async function ScoringPage({ searchParams }: { searchParams: Promise<{ brief?: string; koc?: string }> }) {
  await requireUser();
  const sp = await searchParams;
  const groupsAE = GROUPS.filter((g) => g !== 'G0');
  const tiers = TIERS.map((t, i) => ({ ...t, max: i ? TIERS[i - 1].min : null }));
  const required = CRITERIA.filter((c) => REQUIRED_MANUAL.includes(c.id)).map((c) => c.label).join(', ');

  return (
    <>
      <div className="mb-5">
        <h1 className="text-xl font-semibold">Cơ chế tính điểm</h1>
        <p className="mt-1 max-w-4xl text-[13px] text-ink-2">
          Cách app chấm KOC ở Creator matching. Trang này đọc thẳng cấu hình đang chạy, nên luôn khớp với điểm trong các đợt. Muốn kiểm một KOC cụ thể, xem mục cuối.
        </p>
      </div>

      <Section n={1} title="Thứ tự tính">
        <ol className="grid gap-3 md:grid-cols-4">
          {[
            ['Loại trước khi chấm', 'KOC dính một điều kiện loại (mục 6) thì bị loại, không xét điểm. Thiếu số liệu thì không loại, chỉ ghi "chưa rõ".'],
            ['Chấm từng tiêu chí 1–5', 'Máy tự tính theo bậc ở mục 4 khi có số liệu (lấy lần lượt: DWH → Lark → số Booker đã nhập). Thiếu số: Booker nhập số hoặc chấm cảm nhận. Mục xem bằng mắt: Booker chấm.'],
            ['Điểm nhóm', 'Trung bình các tiêu chí đã có điểm trong nhóm, làm tròn 0,1. Không có điểm tạm tính.'],
            ['Tổng điểm 0–100', 'Tổng = Σ (điểm nhóm × trọng số) ÷ 5, chia lại trên phần trọng số có điểm. Đủ mọi mục mới là điểm chính thức, xếp kết luận (mục 3) và cho Lead duyệt.'],
          ].map(([t, d], i) => (
            <li key={t} className="rounded-lg border border-line bg-surface p-3">
              <div className="mb-1 text-xs font-medium text-ink-3">Bước {i + 1}</div>
              <div className="mb-1 font-semibold">{t}</div>
              <div className="text-[13px] text-ink-2">{d}</div>
            </li>
          ))}
        </ol>
        <p className="mt-3 rounded-md bg-accent-soft px-3 py-2 text-[13px] text-accent">
          <b>Không tạm tính:</b> mục chưa có số liệu hoặc Booker chưa chấm là <b>còn thiếu</b>, không cộng điểm mặc định. KOC còn thiếu mục hiện "Chưa đủ điểm" kèm số mục đã có (VD 9/14 mục); số điểm lúc đó chỉ để xếp thứ tự. <b>{required}</b> luôn do Booker chấm (AI chỉ gợi ý).
          <span className="mt-1 block">Mục Booker chấm bằng mắt (kênh TikTok): {CRITERIA.filter((c) => !c.auto && !c.channels).map((c) => `${c.label}${REQUIRED_MANUAL.includes(c.id) ? ' *' : ''}`).join(' · ')}; cộng các tiêu chí riêng brand chọn (mục 5).</span>
        </p>
      </Section>

      <Section n={2} title="Trọng số nhóm theo kênh" note={`Mỗi kênh cộng đủ 100%. Nhóm "${GROUP_LABEL.G0}": brand chọn 3–5 tiêu chí ở Danh mục brand (mục 5). Brand chưa chọn thì nhóm này không tính, trọng số chia lại cho các nhóm còn lại.`}>
        <div className="overflow-x-auto rounded-lg border border-line bg-surface">
          <table className="tbl">
            <thead><tr><th>Nhóm</th>{CHANNELS.map((ch) => <th key={ch} className="text-right">{ch}</th>)}</tr></thead>
            <tbody>
              {GROUPS.map((g) => (
                <tr key={g}><td className="font-medium">{GROUP_LABEL[g]}</td>{CHANNELS.map((ch) => <td key={ch} className="text-right">{WEIGHTS[ch][g]}%</td>)}</tr>
              ))}
              <tr><td className="text-ink-3">Cộng</td>{CHANNELS.map((ch) => <td key={ch} className="text-right text-ink-3">{GROUPS.reduce((x, g) => x + WEIGHTS[ch][g], 0)}%</td>)}</tr>
            </tbody>
          </table>
        </div>
      </Section>

      <Section n={3} title="Kết luận theo tổng điểm">
        <div className="overflow-x-auto rounded-lg border border-line bg-surface">
          <table className="tbl">
            <thead><tr><th>Tổng điểm</th><th>Kết luận</th><th>Gợi ý trên Lark</th><th>Nên làm</th></tr></thead>
            <tbody>
              {tiers.map((t) => (
                <tr key={t.label}>
                  <td className="whitespace-nowrap">{t.max == null ? `từ ${t.min}` : t.min === 0 ? `dưới ${t.max}` : `${t.min} – dưới ${t.max}`}</td>
                  <td><span className={`pill ${t.tone}`}>{t.label}</span></td>
                  <td>{t.recommend ?? '—'}</td>
                  <td className="text-ink-2">{t.action}</td>
                </tr>
              ))}
              <tr><td>Bất kỳ</td><td><span className="pill bg-critical-soft text-critical">Không hợp tác</span></td><td>—</td><td className="text-ink-2">Khi trượt một tiêu chí brand đánh dấu "Bắt buộc" (dưới 3 điểm), dù tổng điểm cao.</td></tr>
            </tbody>
          </table>
        </div>
      </Section>

      <Section n={4} title="Tiêu chí chấm điểm" note='Máy tự tính khi có số liệu; Booker sửa đè được, có ghi lý do. Bậc "a–b" nghĩa là từ a đến dưới b. Tiêu chí Booker chấm dùng thang 1 / 3 / 5 (chấm 2 hoặc 4 khi ở giữa).'>
        <div className="space-y-5">
          {groupsAE.map((g) => (
            <div key={g}>
              <h3 className="mb-2 text-sm font-semibold">{GROUP_LABEL[g]} <span className="font-normal text-ink-3">· TikTok {WEIGHTS.TikTok[g]}%</span></h3>
              <CriteriaTable list={CRITERIA.filter((c) => c.group === g)} />
            </div>
          ))}
        </div>
      </Section>

      <Section n={5} title={`Thư viện "${GROUP_LABEL.G0}"`} note='Brand chọn 3–5 tiêu chí ở Danh mục brand. "Bắt buộc": chỉ dùng để lọc, dưới 3 điểm thì Không hợp tác, không cộng vào điểm. "Cộng điểm": lấy trung bình thành điểm nhóm.'>
        <CriteriaTable list={GROUP0} />
      </Section>

      <Section n={6} title="Điều kiện loại trước khi chấm" note="Máy tự kiểm khi có số liệu. Thiếu số liệu thì không loại.">
        <div className="overflow-x-auto rounded-lg border border-line bg-surface">
          <table className="tbl">
            <thead><tr><th className="w-64">Điều kiện</th><th>Quy tắc</th><th className="w-[38%]">Dựa vào</th></tr></thead>
            <tbody>
              {AUTO_KO.map(([code, data]) => (
                <tr key={code}><td className="font-medium">{KO[code].label}</td><td className="text-ink-2">{KO[code].rule}</td><td className="text-[13px]">{data}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-[13px] text-ink-2">
          <b>Booker kiểm tra tay ở bước Kiểm tra nội dung:</b> {CONTENT_CHECKS.map((k) => KO[k].label).join(' · ')}. Riêng từ cấm, app tự dò caption của 3–5 video nổi bật và cảnh báo trước.
        </p>
      </Section>

      <Section n={7} title="Số liệu Booker bổ sung" note={`Khi DWH và Lark đều không có số, Booker tự tìm (TikTok Shop Affiliate, kênh KOC, hỏi KOC) và nhập ở popup Chấm điểm (bước 5). Số đã nhập lưu vào hồ sơ KOC ở Danh bạ, mọi đợt sau tự dùng lại; quá ${STALE_DAYS} ngày thì hiện nhắc cập nhật. Không tìm được thì chấm cảm nhận 1–5.`}>
        <div className="overflow-x-auto rounded-lg border border-line bg-surface">
          <table className="tbl">
            <thead><tr><th>Số liệu</th><th>Đơn vị</th><th>Tìm ở đâu</th><th>Dùng cho tiêu chí</th></tr></thead>
            <tbody>
              {METRIC_INPUTS.map((x) => (
                <tr key={x.key}>
                  <td className="font-medium">{x.label}</td><td>{x.unit}</td><td className="text-ink-2">{x.hint}</td>
                  <td className="text-ink-2">{[...CRITERIA, ...GROUP0].filter((c) => CRIT_INPUTS[c.id]?.includes(x.key)).map((c) => c.label).join(', ') || 'Ngưỡng lọc theo KL'}</td>
                </tr>
              ))}
              <tr><td className="font-medium">Cấp KOC (KL), tệp kênh</td><td>chọn</td><td className="text-ink-2">Khi Danh bạ trống hoặc KL không đúng dạng KL1–KL7</td><td className="text-ink-2">Mức chuẩn, ngưỡng lọc, Niche & ngành</td></tr>
            </tbody>
          </table>
        </div>
      </Section>

      <Section n={8} title="Kiểm tra điểm 1 KOC" note="Chọn đợt và KOC để xem từng dòng: số liệu, điểm, điểm đó đến từ đâu, và phép tính ra tổng.">
        <div id="kiem-tra"><Checker briefId={sp.brief} handle={sp.koc} /></div>
      </Section>
    </>
  );
}
