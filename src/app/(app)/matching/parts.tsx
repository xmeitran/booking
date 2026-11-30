// Mảnh giao diện dùng chung của Creator matching (server component, không state).
import Link from 'next/link';
import { Avatar } from '@/components/ui';
import { fmtShort } from '@/lib/format';
import type { Finding, Metrics, ScoreResult } from '@/lib/matching/engine';
import { GROUP_LABEL, KO, koLabel, STAGES, STAGE_TONE, STEPS, type Manual, type Stage } from '@/lib/matching/spec';

/** Bước đang làm của đợt, để mở đúng tab. */
export function currentStep(b: { ranAt: Date | null }, n: Partial<Record<Stage, number>>) {
  if (!b.ranAt) return 1;
  if (n.APPROVED) return 6;
  if (n.CONFIRMED) return 5;
  if (n.SHORTLIST) return 4;
  if (n.POOL) return 3;
  return 2;
}

export function Stepper({ briefId, step, counts }: { briefId: string; step: number; counts: Partial<Record<number, number>> }) {
  return (
    <nav aria-label="Các bước" className="mb-4 overflow-x-auto">
      <ol className="flex min-w-max gap-1">
        {STEPS.map((s) => {
          const on = s.n === step;
          return (
            <li key={s.n}>
              <Link
                href={`/matching/${briefId}?step=${s.n}`}
                aria-current={on ? 'step' : undefined}
                title={s.hint}
                className={`flex h-full items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs ${on ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface text-ink-2 hover:border-accent'}`}
              >
                <span className={`grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold ${on ? 'bg-accent text-surface' : 'bg-sunken text-ink-2'}`}>{s.n}</span>
                <span>
                  <span className="block font-semibold">{s.title}</span>
                  <span className="block text-ink-3">{counts[s.n] != null ? `${counts[s.n]!.toLocaleString('vi-VN')} KOC` : ' '}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Ô "Việc cần làm" đầu mỗi bước: một câu hướng dẫn, các nút chính, link sang bước sau. */
export function Todo({ briefId, step, children }: { briefId: string; step: number; children?: React.ReactNode }) {
  const s = STEPS[step - 1];
  return (
    <section className="mb-4 rounded-lg border border-accent/30 bg-accent-soft/40 px-4 py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-3xl">
          <h2 className="text-[13px] font-semibold text-accent">Bước {step}. {s.title}: việc cần làm</h2>
          <p className="mt-0.5 text-[13px] text-ink-2">{s.todo}</p>
        </div>
        {step < STEPS.length && <Link href={`/matching/${briefId}?step=${step + 1}`} className="btn h-8 shrink-0 px-3 text-xs">Sang bước {step + 1}: {STEPS[step].title} →</Link>}
      </div>
      {children && <div className="mt-3 flex flex-wrap items-end gap-2">{children}</div>}
    </section>
  );
}

export const StageChip = ({ stage }: { stage: string }) => <span className={`pill whitespace-nowrap ${STAGE_TONE[stage as Stage] ?? 'bg-sunken text-ink-2'}`}>{STAGES[stage as Stage] ?? stage}</span>;

export function TierChip({ score }: { score: ScoreResult | null }) {
  if (!score) return <span className="text-xs text-ink-3">—</span>;
  return <span className={`pill whitespace-nowrap ${score.tone}`} title={score.action}>{score.tier}</span>;
}

const vn1 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const n1 = (x: number) => vn1.format(Math.round(x * 10) / 10);

/**
 * Ô điểm trong danh sách. Đủ mục: điểm chính thức. Chưa đủ: thanh tiến độ "đã có x/y mục" + điểm tạm (~) chỉ để xếp thứ tự;
 * di chuột xem mục còn thiếu.
 */
export function Total({ score }: { score: ScoreResult | null }) {
  if (!score || score.total == null) return <span className="text-ink-3">—</span>;
  if (score.complete === false) {
    const miss = score.missing ?? [];
    return (
      <span className="inline-block w-28 text-left align-middle" title={`Chưa đủ điểm: đã có ${score.filled}/${score.needed} mục. Điểm tạm ~${Math.round(score.total)} chỉ để xếp thứ tự.\nCòn thiếu: ${miss.map((x) => x.label).join(', ')}`}>
        <span className="flex items-baseline justify-between gap-1 text-xs"><span className="tabular-nums text-ink-3">~{Math.round(score.total)}</span><span className="text-ink-2">{score.filled}/{score.needed} mục</span></span>
        <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-sunken"><span className="block h-full rounded-full bg-warning" style={{ width: `${score.needed ? (score.filled / score.needed) * 100 : 0}%` }} /></span>
      </span>
    );
  }
  return <span className="text-base font-semibold tabular-nums" title="Điểm chính thức: đủ mọi mục.">{Math.round(score.total)}</span>;
}

/**
 * Điểm ra thế nào: mỗi nhóm góp bao nhiêu điểm (điểm nhóm ÷ 5 × trọng số, quy về 100 trên phần trọng số có điểm).
 * Thanh dài theo trọng số, phần tô là phần nhóm đạt được; cộng các dòng ra đúng tổng.
 */
export function ScoreBreakdown({ score }: { score: ScoreResult | null }) {
  if (!score || !score.groups?.length) return <p className="text-[13px] text-ink-3">Chưa có điểm.</p>;
  const wSum = score.groups.filter((g) => g.score != null).reduce((x, g) => x + g.weight, 0);
  const rows = score.groups.map((g) => {
    const max = wSum && g.score != null ? (g.weight * 100) / wSum : (g.weight * 100) / Math.max(wSum, 1);
    return { g, max, got: g.score == null ? null : (g.score / 5) * max, miss: g.parts.filter((p) => p.missing).length };
  });
  const biggest = Math.max(...rows.map((r) => r.max), 1);
  const got = rows.filter((r) => r.got != null);
  return (
    <div>
      <ul className="space-y-2">
        {rows.map(({ g, max, got: pts, miss }) => (
          <li key={g.group} className="grid grid-cols-[minmax(0,12rem)_minmax(0,1fr)_8.5rem] items-center gap-3 text-[13px]">
            <span className="min-w-0"><span className="block truncate">{GROUP_LABEL[g.group]}</span><span className="text-2xs text-ink-3">trọng số {g.weight}%{g.score != null ? ` · ${n1(g.score)}/5` : ''}</span></span>
            {g.parts.length || pts != null
              ? <span className="block h-3 rounded-full bg-sunken" style={{ width: `${(max / biggest) * 100}%` }} title={pts == null ? 'Chưa có điểm' : `${n1(g.score!)}/5 → góp ${n1(pts)} / tối đa ${n1(max)} điểm`}>
                  {pts != null && <span className={`block h-full rounded-full ${g.score! >= 4 ? 'bg-positive' : g.score! >= 3 ? 'bg-accent' : 'bg-critical'}`} style={{ width: `${(pts / max) * 100}%` }} />}
                </span>
              : <span className="text-2xs text-ink-3">{g.note ?? 'Không tính'}</span>}
            <span className="text-right text-xs tabular-nums">
              {pts == null
                ? <span className="text-ink-3">{g.parts.length ? (miss ? `thiếu ${miss} mục` : 'chưa có điểm') : 'không tính'}</span>
                : <><b className="text-[13px] text-ink">+{n1(pts)}</b><span className="text-ink-3"> / {n1(max)}</span>{miss ? <span className="block text-critical">thiếu {miss} mục</span> : null}</>}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 rounded-md bg-sunken px-3 py-2 text-[13px]">
        <span className="text-ink-3">Tổng = </span>{got.map((r) => n1(r.got!)).join(' + ') || '0'} = <b>{score.total == null ? '—' : n1(score.total)}</b><span className="text-ink-3"> / 100</span>
        {score.complete === false
          ? <span className="block text-xs text-warning">Điểm tạm: còn thiếu {score.missing?.length ?? 0} mục nên chưa chính thức. Đủ mục thì xếp: từ 80 Nên book · 65–79 Book thử · 50–64 Chỉ gửi mẫu · dưới 50 Không hợp tác.</span>
          : <span className="block text-xs text-ink-3">Từ 80 Nên book · 65–79 Book thử · 50–64 Chỉ gửi mẫu + hoa hồng · dưới 50 Không hợp tác.</span>}
      </p>
    </div>
  );
}

/** Tone khớp brand: điểm B2C chấm, hoặc gợi ý của AI (chưa tính điểm). */
export function FitCell({ manual }: { manual: unknown }) {
  const a3 = ((manual ?? {}) as Manual).A3;
  if (!a3) return <span className="text-xs text-ink-3">Chưa chấm</span>;
  const tone = a3.score >= 4 ? 'text-positive' : a3.score <= 2 ? 'text-critical' : 'text-ink';
  return (
    <div className="max-w-72 text-xs">
      <b className={tone}>{a3.score}/5</b>{a3.by === 'AI' ? <span className="ml-1 pill bg-accent-soft text-accent">AI gợi ý</span> : <span className="ml-1 pill bg-positive-soft text-positive">B2C chấm</span>}
      {a3.note && <div className="text-ink-2">{a3.note}</div>}
    </div>
  );
}

/** Lý do loại / cảnh báo bằng chữ thường. */
export function Findings({ list, empty, hideInternal }: { list: Finding[]; empty?: string; hideInternal?: boolean }) {
  const shown = hideInternal ? list.filter((f) => !(f.code in KO && 'internal' in KO[f.code as keyof typeof KO])) : list;
  if (!shown.length) return empty ? <span className="text-xs text-ink-3">{empty}</span> : null;
  return (
    <ul className="space-y-0.5 text-xs">
      {shown.map((f, i) => <li key={i}><span className="font-medium">{koLabel(f.code)}</span>: {f.detail}</li>)}
    </ul>
  );
}

export type CandData = {
  name?: string; avatarUrl?: string | null; niche?: string | null; kl?: string | null; klSource?: string | null; price?: number | null; priceSource?: string | null;
  metrics?: Metrics | null; bookings?: number; ratings?: number; kwHits?: string[];
};

/** Ô KOC: ảnh, tên, ID kênh, cấp KOC; bấm mở chi tiết. */
export function KocCell({ href, handle, platform, d, kocId }: { href: string; handle: string; platform: string; d: CandData; kocId: string | null }) {
  return (
    <div className="flex items-center gap-2">
      <Avatar src={d.avatarUrl} name={d.name ?? handle} size={28} />
      <div className="min-w-0">
        <Link href={href} scroll={false} className="font-medium hover:text-accent hover:underline">{d.name ?? handle}</Link>
        <div className="text-xs text-ink-3">
          @{handle}{platform !== 'TikTok' && ` · ${platform}`}{d.kl && ` · ${d.kl}`}
          {!kocId && <span className="ml-1 pill bg-sunken text-ink-2" title="KOC ngoài Danh bạ: lấy từ DWH của Tech">Ngoài Danh bạ</span>}
        </div>
        {d.kwHits?.length ? <div className="text-[11px] text-accent" title="Video / sản phẩm của creator có từ khoá của đợt">Khớp: {d.kwHits.slice(0, 3).join(', ')}</div> : null}
      </div>
    </div>
  );
}

export const metricCells = (m: Metrics | null | undefined) => [fmtShort(m?.followers), fmtShort(m?.medianViews), fmtShort(m?.gmv)];
export const channelUrl = (platform: string, handle: string) =>
  platform === 'TikTok' ? `https://www.tiktok.com/@${handle}` : platform === 'Threads' ? `https://www.threads.net/@${handle}` : platform === 'Instagram' ? `https://www.instagram.com/${handle}` : null;
