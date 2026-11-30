'use client';
/** Ô tick đầu bảng: tick / bỏ tick mọi ô cùng tên trong form (chọn nhanh cả trang). */
export function SelectAll({ name = 'cid' }: { name?: string }) {
  return (
    <input
      type="checkbox"
      aria-label="Chọn tất cả KOC trên trang"
      title="Chọn tất cả KOC trên trang"
      onChange={(e) => {
        const on = e.currentTarget.checked;
        e.currentTarget.form?.querySelectorAll<HTMLInputElement>(`input[type=checkbox][name="${name}"]`).forEach((x) => { x.checked = on; });
      }}
    />
  );
}
