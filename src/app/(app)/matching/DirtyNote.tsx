'use client';
// Thanh Lưu của form bước 1: báo "Có thay đổi chưa lưu" khi người dùng sửa ô bất kỳ, và hỏi lại nếu đóng tab khi chưa lưu.
// Trang đổi key của form sau mỗi lần lưu nên trạng thái tự về "đã lưu".
import { useEffect, useRef, useState } from 'react';

export function DirtyNote({ saved }: { saved: string | null }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    const form = ref.current?.closest('form');
    if (!form) return;
    const on = () => setDirty(true);
    form.addEventListener('input', on);
    form.addEventListener('change', on);
    return () => { form.removeEventListener('input', on); form.removeEventListener('change', on); };
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  return <span ref={ref} className={`mr-auto text-xs ${dirty ? 'font-medium text-warning' : 'text-ink-3'}`}>{dirty ? '● Có thay đổi chưa lưu' : saved ?? ''}</span>;
}
