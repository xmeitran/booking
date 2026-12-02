import type { MatchBrief } from '@prisma/client';
import { ActionForm } from '@/components/ui';
import { fmtDate } from '@/lib/format';
import { CHANNELS, KPI, OBJECTIVE_LABEL, OBJECTIVES, parseKpi, parseNeeds, parseSlots, type Slot } from '@/lib/matching/spec';
import { aiFillBrief, saveBrief } from './actions';
import { DirtyNote } from './DirtyNote';
import { ProductPicker, type BrandOpt, type ProductOpt } from './ProductPicker';
import { NumInput, SlotBudget } from './SlotBudget';
import { Tip } from './Tip';

/** Tỉnh / thành hay chọn làm khu vực mục tiêu; tỉnh khác gõ thêm. */
const REGIONS = ['Hồ Chí Minh', 'Hà Nội', 'Đà Nẵng', 'Hải Phòng', 'Cần Thơ', 'Đồng Nai', 'Bình Dương'];

/** Ô "AI điền giúp": dán brief của brand, AI điền form (đợt mới thì tạo đợt rồi mở bước 1 để xem lại). */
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
        <span className="text-xs text-ink-3">AI chỉ điền ô còn trống, bạn xem lại rồi bấm Lưu. AI cũng gợi ý từ khoá để tìm thêm KOC.</span>
        <button className="btn btn-primary h-8 px-3 text-xs">AI đọc brief</button>
      </div>
    </ActionForm>
  );
}

/** Thông tin đã khai ở Danh mục (brand, sản phẩm): luôn áp dụng cùng ô của đợt, hiện dưới ô để thấy đủ. */
export type Inherit = {
  gender?: string | null; ageMin?: number | null; ageMax?: number | null; regions: string[];
  competitors: string[]; banned: string[]; exclusions: string[]; usp?: string | null;
};

const inp = 'input h-8 text-[13px]';
const kv = 'input h-7 min-w-0 px-1.5 text-right text-xs';

/**
 * Yêu cầu của đợt, gọn trên một màn hình: 3 cột (đợt & sản phẩm · số KOC & ngân sách · yêu cầu nội dung), co về 2 / 1 cột khi hẹp
 * (theo bề rộng khung, nên trong hộp thoại "Tạo đợt mới" cũng gọn). Giải thích dài để trong ⓘ; nút Lưu dính dưới màn hình.
 */
export function BriefForm({ brief, brands, products, planSlots, inherit, cancel }: {
  brief?: Partial<MatchBrief>; brands: BrandOpt[]; products: ProductOpt[]; planSlots?: Slot[]; inherit?: Inherit; cancel?: React.ReactNode;
}) {
  const own = parseSlots(brief?.slots);
  const slots = own.length ? own : planSlots ?? [];
  const nd = parseNeeds(brief?.needs);
  const kpi = parseKpi(brief?.kpi);
  const pct = (x: number | null | undefined) => (x == null ? '' : String(+(x * 100).toFixed(2)));
  const lines = (xs?: string[]) => (xs ?? []).join('\n');
  const ih = inherit;
  const ta = ih && [ih.gender, (ih.ageMin || ih.ageMax) && `${ih.ageMin ?? '?'}–${ih.ageMax ?? '?'} tuổi`, ih.regions.length && ih.regions.join(', ')].filter(Boolean).join(', ');
  return (
    <ActionForm action={saveBrief} className="@container">
      <input type="hidden" name="id" value={brief?.id ?? ''} />
      {/* Ô đã bỏ khỏi form (tone): giữ giá trị cũ / AI điền. */}
      <input type="hidden" name="needs_tone" value={nd.tone ?? ''} />

      <div className="grid gap-x-6 gap-y-5 @3xl:grid-cols-2 @5xl:grid-cols-[1fr_1.25fr_1fr]">
        <Col title="Đợt & sản phẩm">
          <F label="Tên đợt"><input name="name" required defaultValue={brief?.name ?? ''} placeholder="Ziaja – Kem tay – T12/2026" className={inp} /></F>
          <ProductPicker brands={brands} brandId={brief?.brandId ?? ''} productId={brief?.productId ?? ''} sku={brief?.sku ?? ''} initial={products}
            category={brief?.category ?? brands.find((x) => x.id === brief?.brandId)?.category ?? ''} subCategory={brief?.subCategory ?? ''}
            skuAside={<F label="Giá bán trong đợt (₫)" tip='Dùng chấm "Khả năng chi trả" (AOV của KOC so với giá). Trống thì lấy giá sản phẩm ở Danh mục.'><NumInput name="dealPrice" value={brief?.dealPrice} placeholder="Trống = giá SP" className={inp} /></F>} />
          <Two>
            <F label="Kênh"><select name="channel" defaultValue={brief?.channel === 'FB-IG' ? 'Facebook' : brief?.channel ?? 'TikTok'} className={inp}>{CHANNELS.map((c) => <option key={c}>{c}</option>)}</select></F>
            <F label="Mục tiêu"><select name="objective" defaultValue={brief?.objective ?? 'Convert'} className={inp}>{OBJECTIVES.map((c) => <option key={c} value={c}>{OBJECTIVE_LABEL[c]}</option>)}</select></F>
          </Two>
          <Two>
            <F label="Tháng air" tip="Dùng để kiểm KOC vừa book cho brand gần ngày air (không book lại trong số ngày brand đặt)."><input name="airMonth" type="month" defaultValue={brief?.airMonth ?? ''} className={inp} /></F>
            <F label="Tuần air">
              <select name="airWeek" defaultValue={brief?.airWeek ?? ''} className={inp}><option value="">Chưa rõ</option>{[1, 2, 3, 4, 5].map((w) => <option key={w} value={w}>Tuần {w}</option>)}</select>
            </F>
          </Two>
        </Col>

        <Col title="Cần bao nhiêu KOC & ngân sách" tip='Số KOC cần book theo từng cấp. Cấp (KL) của mỗi KOC lấy từ cột KL ở booking gần nhất của KOC trên Lark Base; KOC ngoài Danh bạ chưa có cấp. Có điền số KOC thì hệ thống bỏ KOC thuộc cấp khác. Giá KOC báo vượt "≈ mỗi KOC" của cấp đó sẽ được cảnh báo ở bước 4.'>
          <SlotBudget initial={Object.fromEntries(slots.map((s) => [s.kl, { count: s.count, budget: s.budget }]))} fromPlan={!own.length && !!planSlots?.length} oldBudget={brief?.budget ?? null} />
          <div>
            <h4 className="mb-1.5 flex items-center text-xs font-semibold text-ink-2">Mục tiêu sau air <span className="ml-1 font-normal text-ink-3">(không bắt buộc)</span>
              <Tip text="Bước 6 so các mục tiêu này với số TikTok 30 ngày sau air của video KOC. CTR, CR mục tiêu còn dùng để đánh dấu và lọc nhanh KOC đạt mục tiêu." />
            </h4>
            {/* 2 cột x 5 dòng, cột trái nhãn ngắn để ô GMV đủ rộng. */}
            <div className="grid grid-flow-col grid-cols-2 grid-rows-5 gap-x-3 gap-y-1">
              <Kv label="GMV (₫)" w="w-20"><NumInput name="gmvTarget" value={brief?.gmvTarget} className={kv} /></Kv>
              {KPI.map((k, i) => <Kv key={k.key} label={k.short} tip={k.label} w={i < 4 ? 'w-20' : undefined}><NumInput name={`kpi|${k.key}`} value={kpi[k.key]} className={kv} /></Kv>)}
              <Kv label="CTR (%)"><input name="ctrTarget" inputMode="decimal" defaultValue={pct(brief?.ctrTarget)} placeholder="VD 4" className={kv} /></Kv>
              <Kv label="CR (%)"><input name="crTarget" inputMode="decimal" defaultValue={pct(brief?.crTarget)} placeholder="VD 1,5" className={kv} /></Kv>
            </div>
          </div>
        </Col>

        <Col title="Yêu cầu nội dung" tip="Dùng để tìm thêm KOC theo từ khoá, cảnh báo KOC nhắc đối thủ / dùng từ cấm, và nhắc Booker khi kiểm tra kênh ở bước 3.">
          <F label="Tóm tắt yêu cầu"><textarea name="needs_summary" rows={2} defaultValue={nd.summary ?? ''} placeholder="Sản phẩm gì, thông điệp chính, kiểu KOC cần" className={`${inp} h-auto py-1.5`} /></F>
          <F label="Từ khoá tìm thêm KOC" tip="Cách nhau dấu phẩy. Hệ thống tìm thêm KOC có video / sản phẩm gắn chứa các từ này, kể cả KOC ngoài ngành.">
            <input name="needs_keywords" defaultValue={(nd.keywords ?? []).join(', ')} placeholder="kem chống nắng, da dầu mụn, nâng tông" className={inp} />
          </F>
          <div>
            <span className={lab}>Khách hàng (TA)<Tip text={'Chấm "Tệp follower khớp TA" theo % follower nữ / độ tuổi / tỉnh. Ô trống thì dùng TA đã khai ở sản phẩm (Danh mục). Không chọn tỉnh nào = mọi khu vực.'} /></span>
            <div className="grid grid-cols-[1fr_4.5rem_4.5rem] gap-2">
              <select name="needs_targetGender" defaultValue={nd.targetGender ?? ''} aria-label="Giới tính" className={inp}><option value="">{ih?.gender ? `Theo sản phẩm (${ih.gender})` : 'Nam và nữ'}</option><option>Nữ</option><option>Nam</option></select>
              <input name="needs_ageMin" inputMode="numeric" defaultValue={nd.ageMin ?? ''} placeholder={ih?.ageMin ? String(ih.ageMin) : 'Tuổi từ'} aria-label="Tuổi từ" className={inp} />
              <input name="needs_ageMax" inputMode="numeric" defaultValue={nd.ageMax ?? ''} placeholder={ih?.ageMax ? String(ih.ageMax) : 'đến'} aria-label="Tuổi đến" className={inp} />
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
              {REGIONS.map((r) => <label key={r} className="flex items-center gap-1"><input type="checkbox" name="needs_regions" value={r} defaultChecked={nd.regions?.includes(r)} />{r}</label>)}
            </div>
            <input name="needs_regions_more" defaultValue={(nd.regions ?? []).filter((r) => !REGIONS.includes(r)).join(', ')} placeholder="Tỉnh khác, cách nhau dấu phẩy" aria-label="Tỉnh khác" className={`${inp} mt-1.5`} />
            {ta && <Note>Sản phẩm đã khai: {ta} (dùng khi ô của đợt để trống)</Note>}
          </div>
          <F label="Thông điệp chính"><input name="needs_usp" defaultValue={nd.usp ?? ''} placeholder={ih?.usp ?? ''} className={inp} /></F>
          <Two>
            <F label="Đối thủ" tip='Mỗi dòng một brand. Hệ thống dò tên đối thủ trong tiêu đề và sản phẩm gắn của video KOC: có thì gắn cảnh báo "Đăng sản phẩm đối thủ". Bước 4 hỏi KOC cam kết không đăng đối thủ sau air.'>
              <textarea name="needs_competitors" rows={2} defaultValue={lines(nd.competitors)} className={`${inp} h-auto py-1.5`} />
              {ih?.competitors.length ? <Note>+ brand: {ih.competitors.join(', ')}</Note> : null}
            </F>
            <F label="Từ / claim bị cấm" tip='Mỗi dòng một từ. Hệ thống dò các từ này (cùng từ cấm chung như "chữa khỏi", "100%") trong tiêu đề video KOC: có thì gắn cảnh báo "Nói quá / dùng từ cấm".'>
              <textarea name="needs_bannedWords" rows={2} defaultValue={lines(nd.bannedWords)} className={`${inp} h-auto py-1.5`} />
              {ih?.banned.length ? <Note>+ brand, sản phẩm: {ih.banned.join(', ')}</Note> : null}
            </F>
          </Two>
          <F label="Kiểu KOC không muốn" tip='Mỗi dòng một ý. Hệ thống không tự lọc được ý tự do: danh sách hiện ở bước 3 như checklist để Booker loại tay với lý do "Rơi vào trường hợp loại của sản phẩm".'>
            <textarea name="needs_exclusions" rows={2} defaultValue={lines(nd.exclusions)} className={`${inp} h-auto py-1.5`} />
            {ih?.exclusions.length ? <Note>+ sản phẩm: {ih.exclusions.join('; ')}</Note> : null}
          </F>
        </Col>
      </div>

      <details className="group mt-5 rounded-lg border border-line px-4 py-2.5">
        <summary className="cursor-pointer list-none text-[13px] font-semibold [&::-webkit-details-marker]:hidden">
          <span className="text-ink-3 group-open:hidden">▸ </span><span className="hidden text-ink-3 group-open:inline">▾ </span>Nâng cao <span className="font-normal text-ink-3">· KOC brand chỉ định / không muốn, GMV Max, chứng chỉ, ghi chú</span>
        </summary>
        <div className="mt-3 grid gap-x-6 gap-y-3 @3xl:grid-cols-2 @5xl:grid-cols-3">
          <F label="KOC brand chỉ định (mỗi dòng một @ID)" tip='Luôn giữ các KOC này. Hệ thống còn dùng họ làm mẫu: chấm độ giống (ngành bán, quy mô follower, tệp nữ, tương tác) cho mọi KOC để lọc / xếp "Giống KOC brand chỉ định".'>
            <textarea name="includeHandles" rows={2} defaultValue={brief?.includeHandles?.join('\n') ?? ''} className={`${inp} h-auto py-1.5`} />
          </F>
          <F label="KOC brand không muốn (mỗi dòng một @ID)" tip="Hệ thống loại luôn các KOC này."><textarea name="excludeHandles" rows={2} defaultValue={brief?.excludeHandles?.join('\n') ?? ''} className={`${inp} h-auto py-1.5`} /></F>
          <F label="Ghi chú"><textarea name="note" rows={2} defaultValue={brief?.note ?? ''} className={`${inp} h-auto py-1.5`} /></F>
          <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="gmvMax" value="1" defaultChecked={brief?.gmvMax ?? false} />Brand chạy GMV Max (KOC phải cho chạy ads code)</label>
          <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" name="expertClaim" value="1" defaultChecked={brief?.expertClaim ?? false} />Nội dung nói về chuyên môn (KOC cần chứng chỉ hành nghề)</label>
        </div>
      </details>

      <div className="sticky bottom-0 z-10 -mx-5 mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-line bg-surface/95 px-5 py-2.5 backdrop-blur">
        <DirtyNote saved={brief?.updatedAt ? `Cập nhật lần cuối ${brief.updatedAt.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })} ${fmtDate(brief.updatedAt)}` : null} />
        {cancel}
        <button className="btn btn-primary">{brief?.id ? 'Lưu thay đổi' : 'Tạo đợt'}</button>
      </div>
    </ActionForm>
  );
}

function Col({ title, tip, children }: { title: string; tip?: string; children: React.ReactNode }) {
  return (
    <section className="grid content-start gap-2.5">
      <h3 className="flex items-center border-b border-line pb-1.5 text-[13px] font-semibold">{title}{tip && <Tip text={tip} />}</h3>
      {children}
    </section>
  );
}
const Two = ({ children }: { children: React.ReactNode }) => <div className="grid grid-cols-2 gap-3">{children}</div>;
const Note = ({ children }: { children: React.ReactNode }) => <span className="mt-1 block text-xs text-ink-3">{children}</span>;

const lab = 'mb-0.5 flex items-center text-xs font-medium text-ink-3';
function F({ label, tip, children }: { label: string; tip?: string; children: React.ReactNode }) {
  return <label className="block min-w-0"><span className={lab}>{label}{tip && <Tip text={tip} />}</span>{children}</label>;
}
/** Ô nhỏ nhãn bên trái (mục tiêu sau air): 10 ô gọn trong 5 dòng. */
function Kv({ label, tip, w = 'w-[6.5rem]', children }: { label: string; tip?: string; w?: string; children: React.ReactNode }) {
  return <label className="flex min-w-0 items-center gap-2" title={tip}><span className={`${w} shrink-0 text-xs whitespace-nowrap text-ink-3`}>{label}</span>{children}</label>;
}

/** Tạo đợt mới: chỉ vài ô để có đợt, phần còn lại điền ngay trên bước 1 (không cuộn trong hộp thoại). */
export function NewBriefForm({ brands, cancel }: { brands: BrandOpt[]; cancel: React.ReactNode }) {
  return (
    <ActionForm action={saveBrief} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="id" value="" />
      <div className="sm:col-span-2"><F label="Tên đợt"><input name="name" required placeholder="Ziaja – Kem tay – T12/2026" className={inp} /></F></div>
      <F label="Brand" tip="Ngành hàng, đối thủ, ngưỡng follower… của brand ở Danh mục được dùng luôn.">
        <select name="brandId" defaultValue="" className={inp}><option value="">— Chọn brand —</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
      </F>
      <F label="Tháng air"><input name="airMonth" type="month" className={inp} /></F>
      <F label="Kênh"><select name="channel" defaultValue="TikTok" className={inp}>{CHANNELS.map((c) => <option key={c}>{c}</option>)}</select></F>
      <F label="Mục tiêu"><select name="objective" defaultValue="Convert" className={inp}>{OBJECTIVES.map((c) => <option key={c} value={c}>{OBJECTIVE_LABEL[c]}</option>)}</select></F>
      <div className="flex items-center justify-end gap-2 border-t border-line pt-3 sm:col-span-2">
        <span className="mr-auto text-xs text-ink-3">Tạo xong mở bước 1 để điền sản phẩm, số KOC, yêu cầu nội dung.</span>
        {cancel}
        <button className="btn btn-primary">Tạo đợt</button>
      </div>
    </ActionForm>
  );
}
