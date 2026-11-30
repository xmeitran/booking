// Màn "Phân tích điểm" của một KOC: 4 bước tính điểm bằng chính dữ liệu của KOC.
//   1. Chấm theo tiêu chí (1–5): giá trị → thang chấm (tô bậc đạt) → điểm.
//   2. Điểm trung bình nhóm.
//   3. Quy đổi theo trọng số (loại nhóm không áp dụng khỏi tổng trọng số).
//   4. Tổng điểm và xếp loại.
import type { GroupResult, Part, ScoreResult } from '@/lib/matching/engine';
import { bandRows, SRC, UNIT, vn } from '@/lib/matching/explain';
import { BANDS, criterion, GROUP_LABEL, TIERS } from '@/lib/matching/spec';

const n1 = (x: number) => vn.format(Math.round(x * 10) / 10);
/** Điểm đóng góp ghi 2 chữ số thập phân để cộng khớp tổng (tổng làm tròn 1 chữ số ở bước cuối). */
const n2 = (x: number) => vn.format(Math.round(x * 100) / 100);

function Step({ n, title, note, children }: { n: number; title: string; note?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex flex-wrap items-baseline gap-x-3 border-b border-line pb-1.5">
        <h3 className="text-[13px] font-semibold"><span className="mr-1.5 text-accent">{n}.</span>{title}</h3>
        {note && <span className="text-xs text-ink-3">{note}</span>}
      </div>
      {children}
    </section>
  );
}

/** Nguồn của điểm. */
function Source({ p }: { p: Part }) {
  const [label, cls] = p.must && !p.missing ? ['Điều kiện bắt buộc', 'bg-sunken text-ink-2']
    : p.na ? ['Không áp dụng', 'bg-sunken text-ink-3']
    : p.missing ? [p.gap ? 'Thiếu dữ liệu' : 'Chưa chấm', 'bg-critical-soft text-critical']
    : p.manual ? [p.auto ? (p.gap ? 'Booker (thay dữ liệu)' : 'Booker (điều chỉnh)') : 'Booker', 'bg-warning-soft text-warning']
    : ['Tự động', 'bg-accent-soft text-accent'];
  return <span className={`pill whitespace-nowrap ${cls}`}>{label}</span>;
}

/** Thang chấm: các bậc, tô bậc đạt (tự động) hoặc mức Booker chọn. */
function Scale({ p }: { p: Part }) {
  const c = criterion(p.id);
  const id = p.id as keyof typeof BANDS;
  if (p.id in BANDS) {
    const rows = bandRows(id);
    const auto = p.x != null && !p.manual;
    const hit = auto ? BANDS[id].findIndex(([up]) => p.x! < up) : -1;
    const at = auto && hit === -1 ? rows.length - 1 : hit;
    return (
      <div className="flex flex-wrap gap-1" title={UNIT[id][0]}>
        {rows.map(([range, sc], i) => (
          <span key={range} className={`pill whitespace-nowrap ${i === at ? 'bg-accent text-surface' : 'bg-sunken text-ink-3'}`}>{range}: {sc}</span>
        ))}
      </div>
    );
  }
  if (c?.auto) return <span className="text-2xs text-ink-3">{SRC[p.id]?.rule ?? '—'}</span>;
  if (!c) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {c.scale.map((t, i) => {
        const v = [1, 3, 5][i];
        return <span key={v} className={`pill ${p.manual && p.score === v ? 'bg-accent text-surface' : 'bg-sunken text-ink-3'}`}>{v}: {t}</span>;
      })}
    </div>
  );
}

/** Giá trị của KOC cho tiêu chí (bỏ các nhãn trùng với cột Nguồn). */
const valueOf = (p: Part) => {
  const v = p.value ?? '';
  if (p.manual) return v.startsWith('Booker: ') ? v.slice(8) : '—';
  if (p.missing) return p.gap ? v.replace(/: tạm tính \d$/, '') || 'Chưa có dữ liệu' : '—';
  return v || '—';
};

function GroupTable({ g }: { g: GroupResult }) {
  return (
    <div className="mb-3 overflow-hidden rounded-md border border-line">
      <div className="flex items-baseline justify-between gap-2 bg-sunken px-3 py-1.5">
        <b className="text-[13px]">{GROUP_LABEL[g.group]}</b>
        <span className="text-xs text-ink-3">Trọng số {g.weight}%{g.score != null ? ` · Điểm nhóm ${n1(g.score)}/5` : ''}</span>
      </div>
      {!g.parts.length
        ? <p className="px-3 py-2 text-xs text-ink-3">Không áp dụng{g.note ? ` · ${g.note.replace(/^Brand chưa chọn yêu cầu riêng: /, 'brand chưa chọn tiêu chí riêng; ')}` : ''}</p>
        : (
          <table className="tbl text-xs">
            <thead><tr><th className="w-44">Tiêu chí</th><th className="w-32">Nguồn</th><th>Giá trị</th><th>Thang chấm</th><th className="w-14 text-right">Điểm</th></tr></thead>
            <tbody>
              {g.parts.map((p) => (
                <tr key={p.id} className="align-top">
                  <td><div className="font-medium text-ink">{p.label}</div><div className="mt-0.5 text-2xs text-ink-3">{criterion(p.id)?.measure}</div></td>
                  <td><Source p={p} /></td>
                  <td className={p.missing ? 'text-critical' : 'text-ink'}>{valueOf(p)}{p.src && <div className="text-2xs text-ink-3">{p.src}</div>}</td>
                  <td><Scale p={p} /></td>
                  <td className="text-right text-[13px] font-semibold tabular-nums">{p.score == null ? <span className="font-normal text-ink-3">—</span> : p.score}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
    </div>
  );
}

/** Thước 0–100: vùng xếp loại và vị trí điểm. */
function TierRuler({ total }: { total: number }) {
  const zones = [...TIERS].reverse();
  const tone = ['bg-critical/25', 'bg-warning/30', 'bg-accent/25', 'bg-positive/30'];
  return (
    <div className="mt-3 max-w-2xl">
      <div className="relative h-6">
        <div className="absolute inset-x-0 top-1.5 flex h-3 overflow-hidden rounded-full">
          {zones.map((t, i) => <div key={t.label} className={tone[i]} style={{ width: `${(zones[i + 1]?.min ?? 100) - t.min}%` }} />)}
        </div>
        <span className="absolute top-0 h-6 w-0.5 -translate-x-1/2 bg-ink" style={{ left: `${Math.max(0, Math.min(100, total))}%` }} />
      </div>
      <div className="mt-1 grid grid-cols-[50fr_15fr_15fr_20fr] text-center text-2xs text-ink-2">
        {zones.map((t, i) => <span key={t.label} className={`mx-px rounded px-1 py-0.5 ${tone[i]}`}>{t.label} · {t.min === 0 ? '<50' : `${t.min}–${(zones[i + 1]?.min ?? 101) - 1}`}</span>)}
      </div>
    </div>
  );
}

export function ScoreExplain({ score }: { score: ScoreResult | null }) {
  if (!score?.groups?.length) return <p className="text-[13px] text-ink-3">Chưa có điểm.</p>;
  const groups = score.groups;
  const scored = groups.filter((g) => g.score != null);
  const wSum = scored.reduce((x, g) => x + g.weight, 0);
  const rows = scored.map((g) => { const used = (g.weight * 100) / wSum; return { g, used, got: (g.score! / 5) * used }; });
  const official = score.complete !== false && !score.mustFail.length;
  const skipped = groups.filter((g) => g.score == null);
  const miss = score.missing ?? [];
  return (
    <div className="space-y-6 text-[13px]">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line px-4 py-3">
        <div>
          <div className="text-xs text-ink-3">{official ? 'Điểm phù hợp' : 'Điểm sơ bộ'}</div>
          <div className="flex items-baseline gap-2"><b className="text-2xl tabular-nums">{score.total == null ? '—' : n1(score.total)}</b><span className="text-ink-3">/ 100</span><span className={`pill ${score.tone}`}>{score.tier}</span></div>
        </div>
        <div className="max-w-md text-right text-xs">
          {official
            ? <span className="text-positive">Đủ {score.needed} tiêu chí · điểm chính thức</span>
            : <span className="text-warning">Thiếu {miss.length}/{score.needed} tiêu chí: {miss.map((x) => x.label).join(', ')}</span>}
          {score.mustFail.length > 0 && <div className="mt-0.5 text-critical">Không đạt điều kiện bắt buộc: {score.mustFail.join(', ')}</div>}
        </div>
      </div>

      <Step n={1} title="Chấm theo tiêu chí" note="Thang 1–5 · bậc tô đậm là bậc đạt">
        {groups.map((g) => <GroupTable key={g.group} g={g} />)}
      </Step>

      <Step n={2} title="Điểm trung bình nhóm" note="Chỉ tính tiêu chí đã có điểm">
        <table className="tbl max-w-2xl text-xs">
          <tbody>
            {groups.map((g) => {
              const ps = g.parts.filter((p) => p.score != null && !p.na && !p.must);
              const left = g.parts.filter((p) => p.missing).length;
              return (
                <tr key={g.group}>
                  <td className="w-56">{GROUP_LABEL[g.group]}</td>
                  <td className="tabular-nums">{g.score == null ? <span className="text-ink-3">{g.parts.length ? 'Chưa có điểm' : 'Không áp dụng'}</span> : <>({ps.map((p) => p.score).join(' + ')}) / {ps.length} = <b>{n1(g.score)}</b></>}</td>
                  <td className="text-right text-2xs text-ink-3">{left ? `Thiếu ${left} tiêu chí` : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Step>

      <Step n={3} title="Quy đổi theo trọng số" note={wSum !== 100 ? `Đóng góp = Điểm nhóm / 5 × Trọng số quy đổi · Trọng số quy đổi = Trọng số × 100 / ${wSum}` : 'Đóng góp = Điểm nhóm / 5 × Trọng số'}>
        <table className="tbl max-w-2xl text-xs">
          <thead><tr><th>Nhóm</th><th className="text-right">Điểm nhóm</th><th className="text-right">Trọng số</th>{wSum !== 100 && <th className="text-right">Trọng số quy đổi</th>}<th className="text-right">Đóng góp</th></tr></thead>
          <tbody>
            {rows.map(({ g, used, got }) => (
              <tr key={g.group}>
                <td>{GROUP_LABEL[g.group]}</td>
                <td className="text-right tabular-nums">{n1(g.score!)}</td>
                <td className="text-right tabular-nums">{g.weight}%</td>
                {wSum !== 100 && <td className="text-right tabular-nums">{n2(used)}%</td>}
                <td className="text-right font-semibold tabular-nums">{n2(got)}</td>
              </tr>
            ))}
            {skipped.map((g) => (
              <tr key={g.group} className="text-ink-3"><td>{GROUP_LABEL[g.group]}</td><td className="text-right">—</td><td className="text-right tabular-nums">{g.weight}%</td>{wSum !== 100 && <td className="text-right">—</td>}<td className="text-right">Không tính</td></tr>
            ))}
          </tbody>
        </table>
        {wSum !== 100 && <p className="mt-1.5 text-2xs text-ink-3">Nhóm chưa có điểm được loại khỏi tổng trọng số ({wSum}% quy đổi thành 100%).</p>}
      </Step>

      <Step n={4} title="Tổng điểm và xếp loại">
        <p className="tabular-nums">Tổng = {rows.map((r) => n2(r.got)).join(' + ') || '0'} = {n2(rows.reduce((x, r) => x + r.got, 0))} → <b className="text-base">{score.total == null ? '—' : n1(score.total)}</b></p>
        {score.total != null && <TierRuler total={score.total} />}
        <p className="mt-2 text-xs text-ink-3">{official ? `${score.tier}: ${score.action}.` : 'Điểm sơ bộ dùng để xếp thứ tự; xếp loại chính thức khi đủ tiêu chí.'}</p>
      </Step>
    </div>
  );
}
