import Link from 'next/link';
import type { MatchBrief } from '@prisma/client';
import { ActionForm } from '@/components/ui';
import { CHANNELS, KPI, OBJECTIVE_LABEL, OBJECTIVES, parseKpi, parseNeeds, parseSlots, type Slot } from '@/lib/matching/spec';
import { aiFillBrief, saveBrief } from './actions';
import { ProductPicker, type BrandOpt, type ProductOpt } from './ProductPicker';
import { SlotBudget } from './SlotBudget';

/** Tỉnh / thành hay chọn làm khu vực mục tiêu; tỉnh khác gõ thêm. */
const REGIONS = ['Hồ Chí Minh', 'Hà Nội', 'Đà Nẵng', 'Hải Phòng', 'Cần Thơ', 'Đồng Nai', 'Bình Dương'];

/** Ô "AI điền giúp": dán brief của brand, AI điền form (đợt mới thì tạo đợt rồi mở form để xem lại). */
export function AiBriefBox({ briefId, plan }: { briefId?: string; plan?: string | null }) {
  return (
    <ActionForm action={aiFillBrief} pendingText="AI đang đọc brief, khoảng 20–60 giây…" className="grid gap-2 rounded-lg border border-accent/30 bg-accent-soft/40 p-3">
      <input type="hidden" name="id" value={briefId ?? ''} />
      <label className="block">
        <span className="label">Tải file brief / content plan của brand (PDF hoặc ảnh, tối đa 30 MB)</span>
        <input type="file" name="file" accept="application/pdf,image/png,image/jpeg,image/webp" className="block w-full text-[13px] text-ink-2 file:mr-3 file:cursor-pointer file:rounded-md file:border file:border-line file:bg-surface file:px-3 file:py-1.5 file:text-[13px] file:text-ink" />
        <span className="mt-0.5 block text-xs text-ink-3">Brief trên Canva: mở link → Chia sẻ → Tải xuống → PDF, rồi chọn file ở đây. AI đọc được cả chữ trong hình.</span>
      </label>
      <label className="block">
        <span className="label">Hoặc dán nội dung brief (có file thì ô này là ghi chú thêm)</span>
        <textarea name="brief" rows={3} defaultValue={plan ?? ''} placeholder="Dán nội dung brief: sản phẩm, khách hàng mục tiêu, số KOC, ngân sách, thời gian air, điều cấm…" className="input" />
      </label>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-ink-3">AI chỉ điền, bạn xem lại rồi bấm Lưu. AI cũng gợi ý từ khoá để tìm thêm KOC.</span>
        <button className="btn btn-primary h-8 px-3 text-xs">AI đọc brief</button>
      </div>
    </ActionForm>
  );
}

/** Form yêu cầu của đợt. Brand, sản phẩm chọn từ Danh mục; số KOC theo cấp lấy sẵn từ Plan (nếu đợt tạo từ plan). */
export function BriefForm({ brief, brands, products, planSlots, cancel }: {
  brief?: Partial<MatchBrief>; brands: BrandOpt[]; products: ProductOpt[]; planSlots?: Slot[]; cancel: string;
}) {
  const own = parseSlots(brief?.slots);
  const slots = own.length ? own : planSlots ?? [];
  const nd = parseNeeds(brief?.needs);
  const kpi = parseKpi(brief?.kpi);
  const pct = (x: number | null | undefined) => (x == null ? '' : String(+(x * 100).toFixed(2)));
  const lines = (xs?: string[]) => (xs ?? []).join('\n');
  return (
    <ActionForm action={saveBrief} className="grid gap-5">
      <input type="hidden" name="id" value={brief?.id ?? ''} />
      {/* Ô đã bỏ khỏi form (tone, định dạng): giữ giá trị cũ / AI điền. */}
      <input type="hidden" name="needs_tone" value={nd.tone ?? ''} />

      <Part title="1. Thông tin đợt">
        <F label="Tên đợt" wide><input name="name" required defaultValue={brief?.name ?? ''} placeholder="Ziaja – Kem tay – T12/2026" className="input" /></F>
        <ProductPicker brands={brands} brandId={brief?.brandId ?? ''} productId={brief?.productId ?? ''} sku={brief?.sku ?? ''} initial={products}
          category={brief?.category ?? brands.find((x) => x.id === brief?.brandId)?.category ?? ''} subCategory={brief?.subCategory ?? ''} />
        <F label="Kênh"><select name="channel" defaultValue={brief?.channel === 'FB-IG' ? 'Facebook' : brief?.channel ?? 'TikTok'} className="input">{CHANNELS.map((c) => <option key={c}>{c}</option>)}</select></F>
        <F label="Mục tiêu"><select name="objective" defaultValue={brief?.objective ?? 'Convert'} className="input">{OBJECTIVES.map((c) => <option key={c} value={c}>{OBJECTIVE_LABEL[c]}</option>)}</select></F>
        <F label="Tháng air"><input name="airMonth" type="month" defaultValue={brief?.airMonth ?? ''} className="input" /></F>
        <F label="Tuần air">
          <select name="airWeek" defaultValue={brief?.airWeek ?? ''} className="input"><option value="">Chưa rõ</option>{[1, 2, 3, 4, 5].map((w) => <option key={w} value={w}>Tuần {w}</option>)}</select>
        </F>
      </Part>

      <Part title="2. Cần bao nhiêu KOC & ngân sách">
        <SlotBudget initial={Object.fromEntries(slots.map((s) => [s.kl, { count: s.count, budget: s.budget }]))} fromPlan={!own.length && !!planSlots?.length} oldBudget={brief?.budget ?? null} />
      </Part>

      <Part title="3. Mục tiêu sau air (không bắt buộc)" note="Bước 6 so các mục tiêu này với số TikTok 30 ngày sau air của video KOC. CTR, CR mục tiêu còn dùng để đánh dấu và lọc nhanh KOC đạt mục tiêu.">
        <div className="col-span-full grid gap-3 sm:grid-cols-3">
          <F label="GMV (₫)"><input name="gmvTarget" inputMode="numeric" defaultValue={brief?.gmvTarget ?? ''} className="input" /></F>
          {KPI.map((k) => <F key={k.key} label={k.label}><input name={`kpi|${k.key}`} inputMode="numeric" defaultValue={kpi[k.key] ?? ''} className="input" /></F>)}
          <F label="CTR mục tiêu (%)"><input name="ctrTarget" inputMode="decimal" defaultValue={pct(brief?.ctrTarget)} placeholder="4" className="input" /></F>
          <F label="CR mục tiêu (%)"><input name="crTarget" inputMode="decimal" defaultValue={pct(brief?.crTarget)} placeholder="1,5" className="input" /></F>
        </div>
      </Part>

      <Part title="4. Yêu cầu nội dung" note="Dùng để tìm thêm KOC theo từ khoá, cảnh báo KOC nhắc đối thủ / dùng từ cấm, và nhắc Booker khi kiểm tra kênh ở bước 3.">
        <F label="Tóm tắt yêu cầu" wide><textarea name="needs_summary" rows={2} defaultValue={nd.summary ?? ''} placeholder="Sản phẩm gì, thông điệp chính, kiểu KOC cần" className="input" /></F>
        <F label="Từ khoá tìm KOC (cách nhau dấu phẩy)" wide hint="Hệ thống tìm thêm KOC có video / sản phẩm gắn chứa các từ này, kể cả KOC ngoài ngành."><input name="needs_keywords" defaultValue={(nd.keywords ?? []).join(', ')} placeholder="kem chống nắng, da dầu mụn, nâng tông" className="input" /></F>
        <F label="Khách hàng là">
          <select name="needs_targetGender" defaultValue={nd.targetGender ?? ''} className="input"><option value="">Không giới hạn</option><option>Nữ</option><option>Nam</option></select>
        </F>
        <div className="grid grid-cols-2 gap-2">
          <F label="Tuổi từ"><input name="needs_ageMin" inputMode="numeric" defaultValue={nd.ageMin ?? ''} className="input" /></F>
          <F label="đến"><input name="needs_ageMax" inputMode="numeric" defaultValue={nd.ageMax ?? ''} className="input" /></F>
        </div>
        <div className="col-span-full">
          <span className="label">Khu vực mục tiêu</span>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px]">
            {REGIONS.map((r) => (
              <label key={r} className="flex items-center gap-1.5"><input type="checkbox" name="needs_regions" value={r} defaultChecked={nd.regions?.includes(r)} />{r}</label>
            ))}
            <input name="needs_regions_more" defaultValue={(nd.regions ?? []).filter((r) => !REGIONS.includes(r)).join(', ')} placeholder="Tỉnh khác, cách nhau dấu phẩy" aria-label="Tỉnh khác" className="input h-8 w-64" />
          </div>
          <span className="mt-1 block text-xs text-ink-3">Để trống = mọi khu vực. Có chọn thì chấm "Tệp follower khớp TA" theo % follower ở các tỉnh này.</span>
        </div>
        <F label="Thông điệp chính" wide><input name="needs_usp" defaultValue={nd.usp ?? ''} className="input" /></F>
        <F label="Đối thủ (mỗi dòng một brand)" hint="Hệ thống dò tên đối thủ trong tiêu đề và sản phẩm gắn của video KOC: có thì gắn cảnh báo &quot;Đăng sản phẩm đối thủ&quot; để Booker xem kỹ ở bước 3. Ở bước 4 hỏi KOC cam kết không đăng đối thủ sau air.">
          <textarea name="needs_competitors" rows={2} defaultValue={lines(nd.competitors)} className="input" />
        </F>
        <F label="Từ / claim bị cấm (mỗi dòng một từ)" hint="Hệ thống dò các từ này (cùng từ cấm chung như &quot;chữa khỏi&quot;, &quot;100%&quot;) trong tiêu đề video KOC: có thì gắn cảnh báo &quot;Nói quá / dùng từ cấm&quot;.">
          <textarea name="needs_bannedWords" rows={2} defaultValue={lines(nd.bannedWords)} className="input" />
        </F>
        <F label="Kiểu KOC không muốn (mỗi dòng một ý)" wide hint="Hệ thống không tự lọc được ý tự do. Danh sách này hiện ở bước 3 như checklist để Booker loại tay với lý do &quot;Rơi vào trường hợp loại của sản phẩm&quot;.">
          <textarea name="needs_exclusions" rows={2} defaultValue={lines(nd.exclusions)} className="input" />
        </F>
      </Part>

      <details className="rounded-lg border border-line px-4 py-3">
        <summary className="cursor-pointer text-[13px] font-semibold">Nâng cao (không bắt buộc)</summary>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <F label="Giá bán sản phẩm trong đợt (₫)" hint="Dùng chấm &quot;Khả năng chi trả&quot;. Trống thì lấy giá sản phẩm."><input name="dealPrice" inputMode="numeric" defaultValue={brief?.dealPrice ?? ''} className="input" /></F>
          <span />
          <F label="KOC brand chỉ định (mỗi dòng một @ID)" hint="Luôn giữ các KOC này. Hệ thống còn dùng họ làm mẫu: chấm độ giống (ngành bán, quy mô follower, tệp nữ, tương tác) cho mọi KOC để lọc / xếp &quot;Giống KOC brand chỉ định&quot;.">
            <textarea name="includeHandles" rows={2} defaultValue={brief?.includeHandles?.join('\n') ?? ''} className="input" />
          </F>
          <F label="KOC brand không muốn (mỗi dòng một @ID)" hint="Hệ thống loại luôn các KOC này."><textarea name="excludeHandles" rows={2} defaultValue={brief?.excludeHandles?.join('\n') ?? ''} className="input" /></F>
          <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="gmvMax" value="1" defaultChecked={brief?.gmvMax ?? false} />Brand chạy GMV Max (KOC phải cho chạy ads code)</label>
          <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="expertClaim" value="1" defaultChecked={brief?.expertClaim ?? false} />Nội dung nói về chuyên môn (KOC cần chứng chỉ hành nghề)</label>
          <F label="Ghi chú" wide><textarea name="note" rows={2} defaultValue={brief?.note ?? ''} className="input" /></F>
        </div>
      </details>

      <div className="flex justify-end gap-2">
        <Link href={cancel} className="btn">Hủy</Link>
        <button className="btn btn-primary">Lưu</button>
      </div>
    </ActionForm>
  );
}

function Part({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <fieldset className="grid gap-3 sm:grid-cols-2">
      <legend className="mb-1 text-[13px] font-semibold">{title}</legend>
      {note && <p className="col-span-full -mt-1 text-xs text-ink-3">{note}</p>}
      {children}
    </fieldset>
  );
}

function F({ label, wide, hint, children }: { label: string; wide?: boolean; hint?: string; children: React.ReactNode }) {
  return <label className={`block ${wide ? 'col-span-full' : ''}`}><span className="label">{label}</span>{children}{hint && <span className="mt-1 block text-xs text-ink-3">{hint}</span>}</label>;
}
