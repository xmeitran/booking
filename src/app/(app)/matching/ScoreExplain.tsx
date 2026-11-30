// Màn "Cách tính điểm" của một KOC: đi từng bước bằng chính số liệu của KOC đó, để người dùng tự kiểm được điểm.
//   1. Chấm từng tiêu chí 1–5: số liệu → thang chấm (tô bậc KOC rơi vào) → điểm; mục Booker chấm; mục còn thiếu.
//   2. Điểm nhóm = trung bình các tiêu chí đã có điểm.
//   3. Quy ra thang 100 theo trọng số (chia lại khi có nhóm không tính).
//   4. Cộng lại, đặt lên thước xếp loại 0–100.
import type { GroupResult, Part, ScoreResult } from '@/lib/matching/engine';
import { bandRows, SRC, UNIT, vn } from '@/lib/matching/explain';
import { BANDS, criterion, GROUP_LABEL, TIERS } from '@/lib/matching/spec';

const n1 = (x: number) => vn.format(Math.round(x * 10) / 10);
/** Phần góp ghi 2 chữ số thập phân để cộng tay khớp tổng (tổng làm tròn 0,1 ở bước cuối). */
const n2 = (x: number) => vn.format(Math.round(x * 100) / 100);

function Step({ n, title, note, children }: { n: number; title: string; note?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="flex items-center gap-2 text-[13px] font-semibold">
        <span className="grid size-5 shrink-0 place-items-center rounded-full bg-accent text-[11px] text-surface">{n}</span>{title}
      </h3>
      {note && <p className="mt-0.5 mb-2 ml-7 text-xs text-ink-3">{note}</p>}
      <div className="ml-7">{children}</div>
    </section>
  );
}

/** Nhãn ai / cái gì cho ra điểm của một tiêu chí. */
function Who({ p }: { p: Part }) {
  if (p.must && !p.missing) return <span className="pill bg-sunken text-ink-2">Bắt buộc · chỉ để lọc</span>;
  if (p.na) return <span className="pill bg-sunken text-ink-3">Không tính</span>;
  if (p.missing) return <span className="pill bg-critical-soft text-critical">{p.gap ? 'Thiếu số liệu' : 'Chưa chấm'}</span>;
  if (p.manual) return <span className="pill bg-warning-soft text-warning">{p.auto ? (p.gap ? 'Booker chấm thay (thiếu số)' : 'Booker sửa điểm máy') : 'Booker chấm bằng mắt'}</span>;
  return <span className="pill bg-accent-soft text-accent">Máy chấm theo số liệu</span>;
}

/** Thang chấm của tiêu chí: các bậc, tô bậc KOC rơi vào (máy chấm) hoặc mức Booker chọn. */
function Scale({ p }: { p: Part }) {
  const c = criterion(p.id);
  const id = p.id as keyof typeof BANDS;
  if (p.id in BANDS) {
    const rows = bandRows(id);
    const hit = p.x != null && !p.manual ? BANDS[id].findIndex(([up]) => p.x! < up) : -1;
    const at = hit === -1 && p.x != null && !p.manual ? rows.length - 1 : hit;
    return (
      <div className="flex flex-wrap items-center gap-1">
        <span className="mr-1 text-2xs text-ink-3">{UNIT[id][0]}:</span>
        {rows.map(([range, sc], i) => (
          <span key={range} className={`pill ${i === at ? 'bg-accent text-surface' : 'bg-sunken text-ink-3'}`}>{range} → {sc}</span>
        ))}
        {SRC[p.id]?.rule && <span className="w-full text-2xs text-ink-3">{SRC[p.id]!.rule}</span>}
      </div>
    );
  }
  if (c?.auto && SRC[p.id]?.rule) return <p className="text-2xs text-ink-3">Luật chấm: {SRC[p.id]!.rule}</p>;
  if (!c) return null;
  // Tiêu chí Booker chấm: thang 1 / 3 / 5, tô mức đã chọn (2, 4 là giữa hai mức).
  return (
    <div className="flex flex-wrap items-center gap-1">
      {c.scale.map((t, i) => {
        const v = [1, 3, 5][i];
        return <span key={v} className={`pill ${p.manual && p.score === v ? 'bg-accent text-surface' : 'bg-sunken text-ink-3'}`}>{v}: {t}</span>;
      })}
      {p.manual && p.score != null && p.score % 2 === 0 && <span className="text-2xs text-ink-3">Booker chọn {p.score}: giữa {p.score - 1} và {p.score + 1}</span>}
    </div>
  );
}

function GroupCard({ g }: { g: GroupResult }) {
  return (
    <div className="mb-2 overflow-hidden rounded-md border border-line">
      <div className="flex items-baseline justify-between gap-2 bg-sunken px-3 py-1.5">
        <b className="text-[13px]">{GROUP_LABEL[g.group]}</b>
        <span className="text-xs text-ink-3">trọng số {g.weight}%{g.score != null ? ` · điểm nhóm ${n1(g.score)}/5` : ''}</span>
      </div>
      {g.note && !g.parts.length && <p className="px-3 py-2 text-xs text-ink-3">{g.note}</p>}
      <ul className="divide-y divide-line">
        {g.parts.map((p) => (
          <li key={p.id} className="grid gap-x-4 gap-y-1 px-3 py-2 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)_3.5rem]">
            <div><div className="font-medium">{p.label}</div><div className="mt-0.5"><Who p={p} /></div></div>
            <div className="min-w-0 space-y-1">
              <div className="text-xs text-ink-3">Cách đo: {criterion(p.id)?.measure}</div>
              <div className="text-xs">
                <span className="text-ink-3">Của KOC này: </span>
                <span className={p.missing ? 'text-critical' : 'text-ink'}>{p.value ?? '—'}</span>
                {p.src && <span className="ml-1 text-2xs text-ink-3">({p.src})</span>}
              </div>
              <Scale p={p} />
            </div>
            <div className="text-right text-lg font-semibold tabular-nums sm:self-center">{p.score == null ? <span className="text-sm font-normal text-ink-3">—</span> : <>{p.score}<span className="text-xs font-normal text-ink-3">/5</span></>}</div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Thước 0–100: các vùng xếp loại và vị trí điểm của KOC. */
function TierRuler({ total, official }: { total: number; official: boolean }) {
  const zones = [...TIERS].reverse(); // 0 → 50 → 65 → 80
  const tone = ['bg-critical/25', 'bg-warning/30', 'bg-accent/25', 'bg-positive/30'];
  return (
    <div className="mt-2">
      <div className="relative h-7">
        <div className="absolute inset-x-0 top-2 flex h-3 overflow-hidden rounded-full">
          {zones.map((t, i) => <div key={t.label} className={tone[i]} style={{ width: `${(zones[i + 1]?.min ?? 100) - t.min}%` }} />)}
        </div>
        <div className="absolute top-0 flex -translate-x-1/2 flex-col items-center" style={{ left: `${Math.max(0, Math.min(100, total))}%` }}>
          <span className={`h-7 w-0.5 ${official ? 'bg-ink' : 'bg-ink-3'}`} />
        </div>
      </div>
      <div className="relative h-4 text-2xs text-ink-3">
        {[0, 50, 65, 80, 100].map((v) => <span key={v} className="absolute -translate-x-1/2" style={{ left: `${v}%` }}>{v}</span>)}
      </div>
      <div className="mt-1 grid grid-cols-4 gap-1 text-center text-2xs">
        {zones.map((t, i) => <span key={t.label} className={`rounded px-1 py-0.5 ${tone[i]}`}>{t.label}<br />{t.min === 0 ? 'dưới 50' : `${t.min}–${(zones[i + 1]?.min ?? 101) - 1}`}</span>)}
      </div>
    </div>
  );
}

export function ScoreExplain({ score }: { score: ScoreResult | null }) {
  if (!score?.groups?.length) return <p className="text-[13px] text-ink-3">KOC này chưa có điểm.</p>;
  const groups = score.groups;
  const scored = groups.filter((g) => g.score != null);
  const wSum = scored.reduce((x, g) => x + g.weight, 0);
  const rows = scored.map((g) => ({ g, used: (g.weight * 100) / wSum, got: (g.score! / 5) * ((g.weight * 100) / wSum) }));
  const official = score.complete !== false && !score.mustFail.length;
  const skipped = groups.filter((g) => g.score == null);
  const miss = score.missing ?? [];
  return (
    <div className="space-y-5 text-[13px]">
      <div className={`rounded-md px-4 py-3 ${official ? 'bg-positive-soft/50' : 'bg-warning-soft/50'}`}>
        <div className="flex flex-wrap items-baseline gap-x-3">
          <span className="text-xs text-ink-3">{official ? 'Điểm phù hợp chính thức' : 'Điểm sơ bộ (chưa chính thức)'}</span>
          <b className="text-2xl tabular-nums">{score.total == null ? '—' : n1(score.total)}</b><span className="text-ink-3">/ 100</span>
          <span className={`pill ${score.tone}`}>{score.tier}</span>
        </div>
        {!official && miss.length > 0 && <p className="mt-1 text-xs text-warning">Còn thiếu {miss.length} mục nên điểm chỉ tính trên phần đã có: {miss.map((x) => x.label).join(', ')}. Bổ sung ở popup Chấm điểm (bước 5).</p>}
        {score.mustFail.length > 0 && <p className="mt-1 text-xs text-critical">Trượt tiêu chí bắt buộc của brand ({score.mustFail.join(', ')}): xếp &quot;Không hợp tác&quot; dù điểm cao.</p>}
        <p className="mt-1 text-xs text-ink-2">Điểm được tính qua 4 bước dưới đây, bằng chính số liệu của KOC này.</p>
      </div>

      <Step n={1} title="Chấm từng tiêu chí, thang 1–5" note="Có số liệu thì máy tự chấm theo thang (bậc tô đậm là bậc KOC rơi vào). Mục xem bằng mắt do Booker chấm 1–5. Mục còn thiếu không được cộng điểm mặc định.">
        {groups.map((g) => <GroupCard key={g.group} g={g} />)}
      </Step>

      <Step n={2} title="Điểm mỗi nhóm = trung bình các tiêu chí đã có điểm">
        <ul className="space-y-1">
          {groups.map((g) => {
            const ps = g.parts.filter((p) => p.score != null && !p.na && !p.must);
            const left = g.parts.filter((p) => p.missing).map((p) => p.label);
            return (
              <li key={g.group} className="flex flex-wrap gap-x-2">
                <span className="w-52 shrink-0 text-ink-2">{GROUP_LABEL[g.group]}</span>
                {g.score == null
                  ? <span className="text-ink-3">{g.parts.length ? `chưa có tiêu chí nào có điểm${left.length ? ` (thiếu: ${left.join(', ')})` : ''}` : g.note ?? 'không tính'}</span>
                  : <span className="tabular-nums">({ps.map((p) => p.score).join(' + ')}) ÷ {ps.length} = <b>{n1(g.score)}</b>/5{left.length ? <span className="text-2xs text-ink-3"> · chưa tính {left.join(', ')} (còn thiếu)</span> : null}</span>}
              </li>
            );
          })}
        </ul>
      </Step>

      <Step n={3} title="Quy ra thang 100 theo trọng số" note={<>Mỗi nhóm có một trọng số (cộng đủ 100%). Nhóm đạt x/5 thì góp x/5 phần trọng số của nhóm: <b>góp = điểm nhóm ÷ 5 × trọng số dùng</b>.{wSum !== 100 && skipped.length > 0 ? <> {skipped.map((g) => GROUP_LABEL[g.group]).join(', ')} chưa có điểm nên không tính; {wSum}% trọng số còn lại được kéo giãn thành 100% (mỗi trọng số × 100 ÷ {wSum}).</> : null}</>}>
        <table className="tbl max-w-2xl">
          <thead><tr><th>Nhóm</th><th className="text-right">Điểm nhóm</th><th className="text-right">Trọng số</th>{wSum !== 100 && <th className="text-right">Trọng số dùng</th>}<th className="text-right">Góp vào điểm</th></tr></thead>
          <tbody>
            {rows.map(({ g, used, got }) => (
              <tr key={g.group}>
                <td>{GROUP_LABEL[g.group]}</td>
                <td className="text-right tabular-nums">{n1(g.score!)}/5</td>
                <td className="text-right tabular-nums">{g.weight}%</td>
                {wSum !== 100 && <td className="text-right tabular-nums">{n2(used)}%</td>}
                <td className="text-right tabular-nums"><b>{n2(got)}</b> <span className="text-2xs text-ink-3">= {n1(g.score!)} ÷ 5 × {n2(used)}</span></td>
              </tr>
            ))}
            {skipped.map((g) => <tr key={g.group} className="text-ink-3"><td>{GROUP_LABEL[g.group]}</td><td className="text-right">—</td><td className="text-right tabular-nums">{g.weight}%</td>{wSum !== 100 && <td className="text-right">0%</td>}<td className="text-right">không tính</td></tr>)}
          </tbody>
        </table>
      </Step>

      <Step n={4} title="Cộng lại và xếp loại">
        <p className="tabular-nums">Điểm phù hợp = {rows.map((r) => n2(r.got)).join(' + ') || '0'} = {n2(rows.reduce((x, r) => x + r.got, 0))} ≈ <b className="text-base">{score.total == null ? '—' : n1(score.total)}</b> / 100 <span className="text-2xs text-ink-3">(làm tròn 1 chữ số)</span></p>
        {score.total != null && <TierRuler total={score.total} official={official} />}
        <p className="mt-2 text-xs text-ink-3">
          {official ? `Rơi vào vùng "${score.tier}": ${score.action}.` : 'Điểm sơ bộ chỉ để xếp thứ tự; đủ mục mới xếp loại chính thức và Lead mới duyệt được.'}
        </p>
      </Step>
    </div>
  );
}
