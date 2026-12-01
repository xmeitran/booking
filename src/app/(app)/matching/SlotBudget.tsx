'use client';
// Phần 2 của form đợt: số KOC và ngân sách dự kiến theo từng cấp KL; tổng ngân sách = cộng ngân sách các cấp (B2C không tự điền).
import { useState } from 'react';
import { KL_LEVELS } from '@/lib/matching/spec';

type Row = { count: string; budget: string };
const toNum = (s: string) => Number(s.replace(/[.,\s₫đ]/g, '')) || 0;

export function SlotBudget({ initial, fromPlan, oldBudget }: { initial: Record<string, { count?: number; budget?: number }>; fromPlan: boolean; oldBudget: number | null }) {
  const [rows, setRows] = useState<Record<string, Row>>(() => Object.fromEntries(KL_LEVELS.map((kl) => [kl, { count: initial[kl]?.count ? String(initial[kl]!.count) : '', budget: initial[kl]?.budget ? String(initial[kl]!.budget) : '' }])));
  const set = (kl: string, k: keyof Row, v: string) => setRows((r) => ({ ...r, [kl]: { ...r[kl], [k]: v } }));
  const total = KL_LEVELS.reduce((s, kl) => s + toNum(rows[kl].budget), 0);
  const koc = KL_LEVELS.reduce((s, kl) => s + toNum(rows[kl].count), 0);
  return (
    <div className="col-span-full">
      {fromPlan && <p className="mb-2 rounded-md bg-accent-soft px-3 py-1.5 text-xs text-accent">Số KOC theo cấp đã điền sẵn từ Plan order tổng trên Lark (cột KL1–KL7). Lark chưa có cột ngân sách theo cấp nên ngân sách cần nhập.</p>}
      <div className="overflow-x-auto">
        <table className="tbl max-w-2xl">
          <thead><tr><th className="w-16">Cấp</th><th className="w-32">Số KOC</th><th>Ngân sách dự kiến (₫)</th><th className="text-right">≈ mỗi KOC</th></tr></thead>
          <tbody>
            {KL_LEVELS.map((kl) => {
              const c = toNum(rows[kl].count), b = toNum(rows[kl].budget);
              return (
                <tr key={kl}>
                  <td className="font-medium">{kl}</td>
                  <td><input name={`slot|${kl}`} inputMode="numeric" value={rows[kl].count} onChange={(e) => set(kl, 'count', e.target.value)} placeholder="0" aria-label={`Số KOC ${kl}`} className="input h-8" /></td>
                  <td><input name={`budget|${kl}`} inputMode="numeric" value={rows[kl].budget} onChange={(e) => set(kl, 'budget', e.target.value)} placeholder="VD: 40000000" aria-label={`Ngân sách ${kl}`} className="input h-8" /></td>
                  <td className="text-right text-xs text-ink-3 tabular-nums">{c && b ? `${Math.round(b / c).toLocaleString('vi-VN')} ₫` : '—'}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr><td className="font-semibold">Tổng</td><td className="font-semibold tabular-nums">{koc || '—'} KOC</td><td className="font-semibold tabular-nums">{total ? `${total.toLocaleString('vi-VN')} ₫` : oldBudget ? <span className="font-normal text-ink-3">Chưa nhập theo cấp · đang giữ {oldBudget.toLocaleString('vi-VN')} ₫ từ plan</span> : '—'}</td><td /></tr>
          </tfoot>
        </table>
      </div>
      <p className="mt-1 text-xs text-ink-3">Có điền số KOC thì hệ thống chỉ tìm KOC đúng các cấp này. Giá KOC báo vượt "≈ mỗi KOC" của cấp đó sẽ được cảnh báo ở bước 4.</p>
    </div>
  );
}
