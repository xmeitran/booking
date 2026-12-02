/** Giải thích dài cạnh nhãn: rê chuột vào ⓘ để đọc (không chiếm chỗ trên màn). */
export const Tip = ({ text }: { text: string }) => <span title={text} aria-label={text} className="ml-1 cursor-help font-normal text-ink-3">ⓘ</span>;
