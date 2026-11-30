// Mảnh giao diện dùng chung của Creator matching (server component, không state).
import Link from 'next/link';
import { Avatar } from '@/components/ui';
import { fmtPct, fmtShort } from '@/lib/format';
import type { Finding, Metrics, ScoreResult } from '@/lib/matching/engine';
import type { Group } from '@/lib/matching/spec';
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
 * Ô "Điểm phù hợp" trong danh sách. Đủ mục: số chính thức (đậm). Chưa đủ: "Sơ bộ" + thanh "đã có x/y mục";
 * điểm sơ bộ tính trên các mục đã có, chỉ để xếp thứ tự. Di chuột xem mục còn thiếu.
 */
export function Total({ score }: { score: ScoreResult | null }) {
  if (!score || score.total == null) return <span className="text-ink-3">—</span>;
  if (score.complete === false) {
    const miss = score.missing ?? [];
    return (
      <span className="inline-block w-24 text-left align-middle" title={`Điểm sơ bộ ${Math.round(score.total)}: tính trên ${score.filled}/${score.needed} mục đã có, chỉ để xếp thứ tự. Chính thức khi đủ mục (bước 5).\nCòn thiếu: ${miss.map((x) => x.label).join(', ')}`}>
        <span className="flex items-baseline gap-1"><span className="text-2xs text-ink-3">Sơ bộ</span><span className="tabular-nums text-ink-2">{Math.round(score.total)}</span></span>
        <span className="mt-0.5 block h-1 overflow-hidden rounded-full bg-sunken"><span className="block h-full rounded-full bg-warning" style={{ width: `${score.needed ? (score.filled / score.needed) * 100 : 0}%` }} /></span>
        <span className="block text-2xs text-ink-3">có {score.filled}/{score.needed} mục</span>
      </span>
    );
  }
  return <span className="text-base font-semibold tabular-nums" title="Điểm phù hợp chính thức: đủ mọi mục.">{Math.round(score.total)}</span>;
}

/** Tên ngắn của 6 nhóm điểm cho dải điểm nhóm. */
export const GROUP_SHORT: Record<Group, string> = { G0: 'Brand', A: 'Tệp', B: 'Xem', C: 'Bán', D: 'Video', E: 'Giá' };
const tone = (v: number) => (v >= 4 ? 'bg-positive' : v >= 3 ? 'bg-accent' : 'bg-critical');
/**
 * Dải điểm nhóm: mỗi nhóm một cột nhỏ cao theo điểm 1–5 (xanh lá ≥ 4, xanh dương 3, đỏ ≤ 2), xám = chưa có;
 * dấu chấm đỏ = nhóm còn thiếu mục. So nhanh KOC mạnh / yếu ở đâu mà không mở chi tiết.
 */
export function GroupStrip({ score }: { score: ScoreResult | null }) {
  const gs = (score?.groups ?? []).filter((g) => g.parts.length);
  if (!gs.length) return null;
  return (
    <span className="inline-flex items-end gap-1" aria-label="Điểm theo nhóm">
      {gs.map((g) => {
        const miss = g.parts.some((p) => p.missing);
        return (
          <span key={g.group} className="flex w-8 flex-col items-center" title={`${GROUP_LABEL[g.group]}: ${g.score == null ? 'chưa có điểm' : `${String(g.score).replace('.', ',')}/5`}${miss ? ' · còn thiếu mục' : ''} · trọng số ${g.weight}%`}>
            <span className="relative block h-5 w-2.5 overflow-hidden rounded-sm bg-sunken">
              {g.score != null && <span className={`absolute inset-x-0 bottom-0 ${tone(g.score)}`} style={{ height: `${(g.score / 5) * 100}%` }} />}
            </span>
            <span className="mt-0.5 text-[10px] leading-none text-ink-3">{GROUP_SHORT[g.group]}{miss && <span className="text-critical">•</span>}</span>
          </span>
        );
      })}
    </span>
  );
}

/** Chi phí / view của KOC so với mức chuẩn cùng cấp: lấy từ tiêu chí "Chi phí / hiệu quả". */
export function CpvTag({ score, price, views }: { score: ScoreResult | null; price?: number | null; views?: number | null }) {
  const p = (score?.groups ?? []).flatMap((g) => g.parts).find((x) => x.id === 'E1' || x.id === 'TE1');
  // Booker đã chấm tay mục này (hoặc chưa có mức chuẩn): chỉ hiện số giá ÷ view, không xếp rẻ / đắt.
  if (!p || p.score == null || p.manual) return price && views ? <span className="whitespace-nowrap text-xs tabular-nums text-ink-2">{Math.round(price / views).toLocaleString('vi-VN')} ₫/view</span> : <span className="text-xs text-ink-3">—</span>;
  const [label, cls] = p.score >= 5 ? ['Rẻ', 'bg-positive-soft text-positive'] : p.score === 4 ? ['Khá rẻ', 'bg-positive-soft text-positive'] : p.score === 3 ? ['Ngang mức chuẩn', 'bg-accent-soft text-accent'] : p.score === 2 ? ['Hơi đắt', 'bg-warning-soft text-warning'] : ['Đắt', 'bg-critical-soft text-critical'];
  const v = p.value?.match(/CPV ([\d.]+ ₫)/)?.[1];
  return <span className={`pill whitespace-nowrap ${cls}`} title={p.value ?? undefined}>{label}{v ? ` · ${v}/view` : ''}</span>;
}

/** Tệp follower gọn: % nữ · nhóm tuổi đông nhất. */
export function Audience({ m }: { m: Metrics | null | undefined }) {
  if (!m?.female && !m?.ages) return <span className="text-xs text-ink-3">Chưa có</span>;
  const top = m.ages ? Object.entries(m.ages).sort((a, b) => b[1] - a[1])[0] : null;
  return <span className="text-xs tabular-nums">{m.female != null ? `${fmtPct(m.female, 0)} nữ` : ''}{m.female != null && top ? ' · ' : ''}{top ? `${top[0]} tuổi ${fmtPct(top[1], 0)}` : ''}</span>;
}
/** Ngành bán chính: tên + % GMV. */
export const TopCategory = ({ m }: { m: Metrics | null | undefined }) => {
  const c = m?.categories?.[0];
  // DWH có kênh ghi ngành nhưng tỉ trọng 0 (chưa có số): không hiện "0%".
  if (!c || c.share <= 0) return <span className="text-xs text-ink-3" title={c ? `Có ghi ngành (${m!.categories!.slice(0, 3).map((x) => x.name).join(', ')}) nhưng chưa có tỉ trọng GMV` : undefined}>—</span>;
  return <span className="text-xs" title={m!.categories!.slice(0, 3).map((x) => `${x.name} ${fmtPct(x.share, 0)}`).join(' · ')}>{c.name} <span className="text-ink-3">{fmtPct(c.share, 0)}</span></span>;
};

/**
 * Điểm ra thế nào: mỗi nhóm góp bao nhiêu điểm (điểm nhóm ÷ 5 × trọng số, quy về 100 trên phần trọng số có điểm).
 * Thanh dài theo trọng số, phần tô là phần nhóm đạt được; cộng các dòng ra đúng tổng.
 */
export function ScoreBreakdown({ score }: { score: ScoreResult | null }) {
  // Lời đọc: "Điểm phù hợp" = cộng phần điểm 6 nhóm góp vào; nhóm đạt x/5 thì góp x/5 phần trọng số của nhóm.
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
        <span className="text-ink-3">Điểm phù hợp = </span>{got.map((r) => n1(r.got!)).join(' + ') || '0'} ≈ <b>{score.total == null ? '—' : n1(score.total)}</b><span className="text-ink-3"> / 100</span>
        {score.complete === false
          ? <span className="block text-xs text-warning">Điểm sơ bộ: còn thiếu {score.missing?.length ?? 0} mục nên chưa chính thức. Đủ mục thì xếp: từ 80 Nên book · 65–79 Book thử · 50–64 Chỉ gửi mẫu · dưới 50 Không hợp tác.</span>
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
