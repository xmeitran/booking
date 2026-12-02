'use client';
// Số KOC và ngân sách dự kiến theo từng cấp KL; tổng ngân sách = cộng ngân sách các cấp (B2C không tự điền).
// Ô tiền tự thêm dấu chấm hàng nghìn khi gõ (server bỏ dấu khi lưu).
import { useState } from 'react';
import { KL_LEVELS } from '@/lib/matching/spec';

type Row = { count: string; budget: string };
const toNum = (s: string) => Number(s.replace(/[.,\s₫đ]/g, '')) || 0;
const money = (s: string) => { const d = s.replace(/\D/g, ''); return d ? Number(d).toLocaleString('vi-VN') : ''; };
const vnd = (n: number) => `${n.toLocaleString('vi-VN')} ₫`;

export function SlotBudget({ initial, fromPlan, oldBudget }: { initial: Record<string, { count?: number; budget?: number }>; fromPlan: boolean; oldBudget: number | null }) {
  const [rows, setRows] = useState<Record<string, Row>>(() => Object.fromEntries(KL_LEVELS.map((kl) => [kl, { count: initial[kl]?.count ? String(initial[kl]!.count) : '', budget: initial[kl]?.budget ? money(String(initial[kl]!.budget)) : '' }])));
  const set = (kl: string, k: keyof Row, v: string) => setRows((r) => ({ ...r, [kl]: { ...r[kl], [k]: k === 'budget' ? money(v) : v } }));
  const total = KL_LEVELS.reduce((s, kl) => s + toNum(rows[kl].budget), 0);
  const koc = KL_LEVELS.reduce((s, kl) => s + toNum(rows[kl].count), 0);
  return (
    <div>
      {fromPlan && <p className="mb-2 rounded-md bg-accent-soft px-2.5 py-1.5 text-xs text-accent">Số KOC theo cấp lấy sẵn từ Plan order tổng (Lark). Lark chưa có ngân sách theo cấp nên cần nhập.</p>}
      <table className="w-full text-[13px] tabular-nums">
        <thead><tr className="text-left text-xs text-ink-3"><th className="w-10 pb-1 font-medium">Cấp</th><th className="w-20 pb-1 font-medium">Số KOC</th><th className="pb-1 font-medium">Ngân sách (₫)</th><th className="w-24 pb-1 text-right font-medium">≈ mỗi KOC</th></tr></thead>
        <tbody>
          {KL_LEVELS.map((kl) => {
            const c = toNum(rows[kl].count), b = toNum(rows[kl].budget);
            return (
              <tr key={kl} className={c ? '' : 'text-ink-3'}>
                <td className="py-0.5 font-medium">{kl}</td>
                <td className="py-0.5 pr-2"><input name={`slot|${kl}`} inputMode="numeric" value={rows[kl].count} onChange={(e) => set(kl, 'count', e.target.value)} placeholder="0" aria-label={`Số KOC ${kl}`} className="input h-7 px-2 text-[13px]" /></td>
                <td className="py-0.5"><input name={`budget|${kl}`} inputMode="numeric" value={rows[kl].budget} onChange={(e) => set(kl, 'budget', e.target.value)} placeholder="0" aria-label={`Ngân sách ${kl}`} className="input h-7 px-2 text-right text-[13px]" /></td>
                <td className="py-0.5 text-right text-xs text-ink-3">{c && b ? vnd(Math.round(b / c)) : '—'}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="border-t border-line font-semibold">
            <td className="pt-1.5">Tổng</td><td className="pt-1.5">{koc ? `${koc} KOC` : '—'}</td>
            <td colSpan={2} className="pt-1.5 text-right">{total ? vnd(total) : oldBudget ? <span className="font-normal text-ink-3">đang giữ {vnd(oldBudget)} từ plan</span> : '—'}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** Ô số tiền / số lớn: tự thêm dấu chấm hàng nghìn khi gõ (optInt ở server bỏ dấu). */
export function NumInput({ name, value, placeholder, className }: { name: string; value?: number | null; placeholder?: string; className?: string }) {
  const [v, setV] = useState(value ? money(String(value)) : '');
  return <input name={name} inputMode="numeric" value={v} onChange={(e) => setV(money(e.target.value))} placeholder={placeholder} className={className} />;
}
