// Đặc tả Creator matching theo "Tổng hợp tiêu chí chuẩn hóa – AI Creator Matching (v0.1)", Lark docx
// C6NNdKVzdol43txs9Xylw5bKg4d: luồng 10 bước (Sơ đồ 2), knock-out K1–K15 (3.2), chấm điểm 6 nhóm (3.3), thư viện nhóm 0,
// trọng số theo kênh, thang kết luận, tiêu chí riêng Threads. Chỉ là dữ liệu; cách tính ở engine.ts.
// Doc chỉ cho mốc 1 / 3 / 5 điểm; khoảng giữa hai mốc (vd view rate 5–10%) được 2 hoặc 4 điểm.

// Luồng 6 bước (feedback B2C 01/12/2026): bỏ bước Lead duyệt; B2C tick KOC đủ tiêu chí ở bước 5 và đẩy thẳng sang Listing.
// title: tên bước; todo: việc cần làm (ô "Việc cần làm" đầu bước).
export const STEPS = [
  { n: 1, title: 'Nhập yêu cầu', hint: 'Brand, sản phẩm, số KOC, thời gian air, yêu cầu nội dung', todo: 'Kiểm tra yêu cầu đợt (hoặc dùng AI đọc brief), sau đó chọn "Tìm KOC".' },
  { n: 2, title: 'Tìm & Lọc KOC', unit: 'đi tiếp', hint: 'Tập KOC tìm được và lọc theo dữ liệu', todo: 'Xem kết quả tìm và lý do loại; dùng bộ lọc để thu hẹp tập KOC. Chọn KOC ở bước 3.' },
  { n: 3, title: 'Kiểm tra nội dung', unit: 'đã chọn', hint: 'Xem kênh, chọn hoặc loại', todo: 'Xem kênh và video của KOC đề xuất. KOC phù hợp: "Chọn". Không phù hợp: "Loại".' },
  { n: 4, title: 'Hỏi giá KOC', unit: 'đã báo giá', hint: 'Liên hệ, ghi giá và cam kết', todo: 'Liên hệ KOC đã chọn, nhập giá và cam kết ngay trên bảng rồi bấm "Lưu giá".' },
  { n: 5, title: 'Chấm điểm & chọn', unit: 'đã đẩy Listing', hint: 'Bổ sung dữ liệu, Booker chấm, đẩy sang Listing', todo: 'Bổ sung dữ liệu, chấm các tiêu chí Booker. Tick KOC đủ tiêu chí rồi đẩy sang Listing.' },
  { n: 6, title: 'Sau khi air', unit: 'theo dõi', hint: 'Ghi kết quả hợp tác', todo: 'Xem kết quả so với mục tiêu, ghi kết quả từng KOC: KPI, tiến độ và quyết định cho lần sau.' },
] as const;

/**
 * Trạng thái của một ứng viên trong đợt. Không bước nào xoá KOC khỏi danh sách: KOC không qua bước chỉ đổi trạng thái
 * và xếp xuống dưới (OUT = không khớp bộ lọc pool, vẫn giữ để xem).
 */
export const STAGES = {
  APPROVED: 'Đã đẩy Listing',
  CONFIRMED: 'Đã báo giá',
  SHORTLIST: 'Đang hỏi giá',
  POOL: 'Đang xét',
  REJECTED: 'Đã loại',
  KO: 'Hệ thống loại',
  OUT: 'Không khớp yêu cầu',
} as const;
export type Stage = keyof typeof STAGES;
/** Thứ tự xếp danh sách ở mọi bước: đi xa nhất lên đầu, trong cùng trạng thái xếp theo điểm. */
export const STAGE_ORDER = Object.keys(STAGES) as Stage[];
/** KOC "được chọn" ở từng bước (lên đầu, không mờ); còn lại xếp dưới. */
export const STEP_PICKED: Record<number, Stage[]> = {
  2: ['APPROVED', 'CONFIRMED', 'SHORTLIST', 'POOL'], 3: ['APPROVED', 'CONFIRMED', 'SHORTLIST'], 4: ['APPROVED', 'CONFIRMED'], 5: ['APPROVED'], 6: ['APPROVED'],
};
/** KOC đang chờ thao tác ở bước (chưa qua nhưng không làm mờ). */
export const STEP_WORKING: Record<number, Stage[]> = { 3: ['POOL'], 4: ['SHORTLIST'], 5: ['SHORTLIST', 'CONFIRMED'] };
export const STAGE_TONE: Record<Stage, string> = {
  KO: 'bg-critical-soft text-critical', POOL: 'bg-sunken text-ink-2', SHORTLIST: 'bg-accent-soft text-accent', OUT: 'bg-sunken text-ink-3',
  CONFIRMED: 'bg-warning-soft text-warning', APPROVED: 'bg-positive-soft text-positive', REJECTED: 'bg-critical-soft text-critical',
};

/**
 * Mã loại. step: 3 = app tự kiểm từ dữ liệu, 4 = Booker kiểm nội dung kênh (kho chưa có lời thoại / hình video),
 * 6 = theo KOC khai báo, 0 = quy tắc của app / brand. internal: không xuất ra list gửi brand (K15).
 */
export const KO = {
  K1: { label: 'Có phốt', step: 4, rule: 'Có phốt chưa xử lý trong 12 tháng, hoặc tin phốt / lừa đảo / phát ngôn phản cảm gần đây' },
  K2: { label: 'Quảng cáo hàng nhạy cảm / hàng giả', step: 4, rule: '6 tháng gần đây có quảng cáo cờ bạc, vay tiền, hàng fake, thực phẩm chức năng nói chữa bệnh; hoặc bán hàng không rõ nguồn gốc' },
  K3: { label: 'Hay làm cho brand kém uy tín', step: 4, rule: 'Dưới một nửa brand đã hợp tác 90 ngày có gian Mall / Official' },
  K4: { label: 'Nói quá / dùng từ cấm', step: 4, rule: 'Có từ cấm trong 10 video bán hàng gần nhất, hoặc từng dính phốt nói quá công dụng' },
  K5: { label: 'Hình ảnh, lời nói phản cảm', step: 4, rule: 'Từ 2/20 video hở hang, nói tục, câu view gây tranh cãi (Mẹ & bé, sức khoẻ: từ 1 video)' },
  K6: { label: 'Vừa book cho brand này', step: 3, rule: 'Lần book gần nhất cho cùng brand chưa đủ số ngày chống trùng' },
  K7: { label: 'Đang làm cho brand cùng tập đoàn / ngành', step: 3, rule: 'Đang chạy cho brand cùng tập đoàn hoặc cùng ngành con tại UpBase trong tháng air' },
  K8: { label: 'Đăng sản phẩm đối thủ', step: 4, rule: 'Có video sản phẩm đối thủ cùng công dụng, cùng tầm giá trước ngày air; hoặc không cam kết sau air' },
  K9: { label: 'Dưới ngưỡng follower / view', step: 3, rule: 'Follower, view hoặc lượt bán dưới mức brand đặt cho cấp KOC này' },
  K10: { label: 'Tệp follower không khớp', step: 3, rule: '% nữ, % 18–34 tuổi hoặc % ở khu vực yêu cầu thấp hơn mức của sản phẩm' },
  K11: { label: 'Rơi vào trường hợp loại của sản phẩm', step: 4, rule: 'Thuộc các trường hợp loại khai cho sản phẩm' },
  K12: { label: 'Thiếu chứng chỉ chuyên môn', step: 6, rule: 'Nội dung có nói về chuyên môn (y, dược…) mà KOC không có chứng chỉ hành nghề' },
  K13: { label: 'Không bán hàng được', step: 3, rule: 'Không có quyền gắn giỏ hàng hoặc bị cảnh báo vi phạm 90 ngày (chỉ khi mục tiêu bán hàng)' },
  K14: { label: 'Không cho chạy ads code', step: 6, rule: 'Không đồng ý ads code / Spark Ads khi brand chạy GMV Max' },
  K15: { label: 'Tác phong (nội bộ)', step: 3, internal: true, rule: 'Huỷ job; trễ trên 2 ngày từ 2 lần trong 3 job gần nhất; bị phản ánh thái độ trong 6 tháng' },
  POOL: { label: 'Không khớp ngành / cấp KOC', step: 2, rule: 'Bán ít hàng ngành của brand, hoặc cấp KOC không nằm trong số cần book' },
  BL: { label: 'Trong blacklist', step: 0, rule: 'KOC đang trong blacklist của Danh bạ' },
  BR: { label: 'Đã đánh giá không hợp brand', step: 0, rule: 'Lần đánh giá gần nhất cho brand này là "Không phù hợp"' },
  I36: { label: 'Brand không muốn dùng', step: 0, rule: 'Nằm trong danh sách KOC brand cấm' },
  G0: { label: 'Trượt yêu cầu bắt buộc của brand', step: 5, rule: 'Một tiêu chí brand đánh dấu "Bắt buộc" dưới 3 điểm' },
  SCORE: { label: 'Điểm thấp', step: 5, rule: 'Loại vì điểm thấp' },
  PRICE: { label: 'Giá cao / vượt ngân sách', step: 6, rule: 'Giá KOC báo cao so với ngân sách hoặc hiệu quả dự kiến' },
  OTHER: { label: 'Lý do khác', step: 0, rule: '' },
} as const satisfies Record<string, { label: string; step: number; rule: string; internal?: boolean }>;
export type KoCode = keyof typeof KO;
/** Tên lý do loại bằng chữ thường (mã chỉ dùng nội bộ). */
export const koLabel = (code: string) => (code in KO ? KO[code as KoCode].label : code);
/** Mã Booker kiểm tay ở bước 4. K3 chỉ khi brand bật, K11 chỉ khi SKU có trường hợp loại. */
export const CONTENT_CHECKS = ['K1', 'K2', 'K3', 'K4', 'K5', 'K8', 'K11'] as const;
export type ContentCheck = (typeof CONTENT_CHECKS)[number];

export const CHANNELS = ['TikTok', 'Shopee', 'Facebook', 'Instagram', 'Threads'] as const;
export type Channel = (typeof CHANNELS)[number];
/** Kênh của đợt → nền tảng của KOC / creator. */
export const CHANNEL_PLATFORMS: Record<Channel, string[]> = { TikTok: ['TikTok'], Shopee: ['Shopee'], Facebook: ['Facebook'], Instagram: ['Instagram'], Threads: ['Threads'] };
export const OBJECTIVES = ['Convert', 'Awareness'] as const;
export const OBJECTIVE_LABEL: Record<string, string> = { Convert: 'Bán hàng', Awareness: 'Tăng nhận diện' };

export const GROUPS = ['G0', 'A', 'B', 'C', 'D', 'E'] as const;
export type Group = (typeof GROUPS)[number];
export const GROUP_LABEL: Record<Group, string> = {
  G0: 'Yêu cầu riêng của brand', A: 'Hợp brand & tệp khách', B: 'Lượt xem & tương tác', C: 'Khả năng bán hàng', D: 'Chất lượng video', E: 'Giá & lịch sử hợp tác',
};
/** Trọng số nhóm theo kênh (%), cộng 100. */
export const WEIGHTS: Record<Channel, Record<Group, number>> = {
  TikTok: { G0: 20, A: 15, B: 5, C: 35, D: 10, E: 15 },
  Shopee: { G0: 20, A: 15, B: 3, C: 37, D: 10, E: 15 },
  Facebook: { G0: 20, A: 15, B: 5, C: 35, D: 10, E: 15 },
  Instagram: { G0: 20, A: 15, B: 5, C: 35, D: 10, E: 15 },
  Threads: { G0: 20, A: 15, B: 5, C: 35, D: 10, E: 15 },
};

/** Bậc điểm: [cận trên (không gồm), điểm]; giá trị ≥ mọi cận thì lấy điểm của bậc cuối (cận Infinity). */
export type Bands = readonly (readonly [number, number])[];
export const band = (v: number, bands: Bands) => bands.find(([upTo]) => v < upTo)?.[1] ?? bands[bands.length - 1][1];

/**
 * Tiêu chí con. auto: app tự chấm khi có số liệu (cách tính ở engine.ts); không auto thì Booker chấm tay 1–5.
 * Booker luôn chấm tay đè được điểm tự động (ghi lý do). scale: mô tả 1 / 3 / 5 điểm theo doc.
 */
export type Criterion = { id: string; group: Group; label: string; measure: string; scale: [string, string, string]; auto?: boolean; channels?: Channel[]; notChannels?: Channel[] };
export const CRITERIA: Criterion[] = [
  { id: 'A1', group: 'A', label: 'Tệp follower khớp TA', measure: '% follower khớp giới tính, độ tuổi, khu vực của sản phẩm', scale: ['< 40%', '50–70%', '> 70%'], auto: true },
  { id: 'A2', group: 'A', label: 'Niche & ngành', measure: '% GMV thuộc ngành của brand; tệp kênh so với tệp ưu tiên', scale: ['< 20%', '30–60%', '> 60%'], auto: true },
  { id: 'A3', group: 'A', label: 'Tone khớp brand', measure: 'Mức phù hợp phong cách kênh với brand (AI gợi ý, Booker quyết định)', scale: ['Lệch tone', 'Trung tính', 'Có thể là gương mặt brand'] },
  { id: 'B1', group: 'B', label: 'Tỉ lệ xem (view ÷ follower)', measure: 'View trung bình ÷ follower', scale: ['< 5%', '10–20%', '> 30%'], auto: true, notChannels: ['Threads'] },
  { id: 'B2', group: 'B', label: 'Tỉ lệ tương tác', measure: '(like + comment + share) ÷ view', scale: ['< 2%', '4–6%', '> 8%'], auto: true, notChannels: ['Threads'] },
  { id: 'TB1', group: 'B', label: 'View TB 10 bài gần nhất', measure: 'Threads: view trung bình 10 bài gần nhất', scale: ['< 200', '200–500', '> 1.000'], channels: ['Threads'] },
  { id: 'TB2', group: 'B', label: 'ER Threads', measure: 'Reply + repost trung bình mỗi bài', scale: ['Ít reply, không repost', 'Reply đều', 'Reply dài, tranh luận, repost'], channels: ['Threads'] },
  { id: 'TB3', group: 'B', label: 'View bài cao nhất 30 ngày', measure: 'Threads: view bài cao nhất trong 30 ngày', scale: ['Chưa có bài > 2K', 'Có bài 5K–10K', 'Có bài > 10K'], channels: ['Threads'] },
  { id: 'C1', group: 'C', label: 'GMV mỗi video gắn giỏ', measure: 'GMV 30 ngày ÷ số video gắn giỏ, so với mức chuẩn cùng cấp KOC', scale: ['< 50%', '80–120%', '> 150%'], auto: true },
  { id: 'C2', group: 'C', label: 'Đã làm với UpBase', measure: 'Số video đã làm với UpBase và GMV 30 ngày', scale: ['Chưa từng', '1–3 video', '> 3 video, có đơn tốt'], auto: true },
  { id: 'D1', group: 'D', label: 'Hook & storytelling', measure: 'Mở đầu, cách lồng sản phẩm và lời kêu gọi (5 video gần nhất)', scale: ['Đọc QC khô', 'Có hook, lồng được SP', 'Hook mạnh, lồng tự nhiên, CTA rõ'], notChannels: ['Threads'] },
  { id: 'D3', group: 'D', label: 'Kỹ thuật hình & tiếng', measure: 'Ánh sáng, khung hình, âm thanh, phụ đề', scale: ['Kém', 'Ổn', 'Chuyên nghiệp'], notChannels: ['Threads'] },
  { id: 'TD1', group: 'D', label: 'Hook & kỹ thuật viết', measure: 'Threads: kể chuyện, quan điểm, trải nghiệm thật', scale: ['Văn mẫu QC', 'Tự nhiên', 'Cá tính rõ, tạo tranh luận'], channels: ['Threads'] },
  { id: 'TD3', group: 'D', label: 'Kỹ thuật hình', measure: 'Threads: ảnh thật, screenshot, SP thật', scale: ['Ảnh AI / stock', 'Ảnh thật', 'Ảnh trải nghiệm đúng ngữ cảnh'], channels: ['Threads'] },
  { id: 'E1', group: 'E', label: 'Chi phí / view', measure: 'Giá ÷ view trung bình, so với mức chuẩn cùng cấp KOC', scale: ['> 1,5×', '≈ 1×', '< 0,7×'], auto: true, notChannels: ['Threads'] },
  { id: 'TE1', group: 'E', label: 'CPV Threads', measure: 'Giá ÷ view trung bình (mục tiêu ≤ 500 ₫/view)', scale: ['> 800 ₫', '300–500 ₫', '< 300 ₫'], auto: true, channels: ['Threads'] },
  { id: 'E2', group: 'E', label: 'Rating Booker', measure: 'Điểm sao trung bình 3 job gần nhất', scale: ['< 2,5', '3–3,9', '≥ 4,5'], auto: true },
  { id: 'E3', group: 'E', label: 'Lịch sử UpBase 6 tháng', measure: 'Đạt KPI và đúng hạn trong 6 tháng', scale: ['Không đạt KPI hoặc trễ ≥ 2 lần', 'Chưa hợp tác / đạt KPI 1 lần', 'Đạt KPI ≥ 2 lần, 100% đúng hạn'], auto: true },
  { id: 'TE4', group: 'E', label: 'Sẵn sàng air theo wave', measure: 'Threads: có sample, đúng khung giờ, nộp demo đúng hạn', scale: ['Không sample, air tuỳ ý', 'Air theo lịch', 'Có sample, nhận wave, đã trong Group Core'], channels: ['Threads'] },
];

/** Thư viện tiêu chí nhóm 0: brand chọn 3–5, mỗi tiêu chí "Bắt buộc" (lọc) hoặc "Cộng điểm" (chấm 1/3/5). */
export const GROUP0: Criterion[] = [
  { id: 'G0_PORTRAIT', group: 'G0', label: 'Chân dung khớp brand', measure: 'Giới tính, độ tuổi, ngoại hình so với yêu cầu của sản phẩm', scale: ['Không khớp', 'Khớp 1 phần', 'Khớp hoàn toàn, có minh chứng'] },
  { id: 'G0_REAL', group: 'G0', label: 'Trải nghiệm thật với vấn đề SP', measure: 'Số video nói về vấn đề của SP trong 90 ngày', scale: ['0', '1–2', '≥ 3, có before/after'] },
  { id: 'G0_PREMIUM', group: 'G0', label: 'Hình ảnh cao cấp', measure: '% trong 10 video đạt checklist (bối cảnh gọn, sáng, trang phục chỉn chu)', scale: ['< 30%', '50–70%', '> 80% và từng làm brand premium'] },
  { id: 'G0_LIFESTYLE', group: 'G0', label: 'Kênh lifestyle', measure: '% video lifestyle và % video gắn giỏ trong 30 ngày', scale: ['Lifestyle < 30% hoặc gắn giỏ > 70%', 'Lifestyle 40–60%', 'Lifestyle > 60%, gắn giỏ < 40%'], auto: true },
  { id: 'G0_VOICE', group: 'G0', label: 'Tone giọng tự nhiên', measure: 'Giọng nói tự nhiên, chia sẻ trải nghiệm thật', scale: ['Đọc kịch bản công nghiệp', 'Tự nhiên một phần', 'Tự nhiên, có trải nghiệm riêng'] },
  { id: 'G0_VISUAL', group: 'G0', label: 'Visual thật, không filter', measure: 'Hình ảnh thật, không lạm dụng filter', scale: ['Lạm dụng filter', 'Ít filter', 'Đạt chuẩn'] },
  { id: 'G0_REGION', group: 'G0', label: 'Tệp theo vùng miền', measure: '% follower tại khu vực của sản phẩm', scale: ['< 40%', '50–60%', '> 70%'], auto: true },
  { id: 'G0_AFFORD', group: 'G0', label: 'Khả năng chi trả', measure: 'Giá trị đơn trung bình của kênh ÷ giá sản phẩm', scale: ['< 50%', '50–80%', '≥ 80%'], auto: true },
  { id: 'G0_FEWBOOK', group: 'G0', label: 'Ít booking', measure: '% video tài trợ 30 ngày, số brand cùng ngành', scale: ['> 70% hoặc ≥ 3 brand', '40–60%', '< 30% và ≤ 1 brand'] },
  { id: 'G0_FREQ', group: 'G0', label: 'Tần suất đăng', measure: 'Video / tuần trong 30 ngày', scale: ['< 1', '2–3', '≥ 4'], auto: true },
  { id: 'G0_FORMAT', group: 'G0', label: 'Đúng format', measure: '% trong 10 video đúng format brief', scale: ['< 50%', '50–80%', '> 80%'] },
  { id: 'G0_ADS', group: 'G0', label: 'Ads code / reup', measure: 'Số ngày ads code và kênh reup KOC đồng ý', scale: ['Không đồng ý', 'Thiếu ngày', 'Đủ ngày + reup đa kênh'], auto: true },
  { id: 'G0_SCRIPT', group: 'G0', label: 'Nhận duyệt kịch bản, lịch air', measure: 'Số vòng sửa và khung giờ air KOC nhận', scale: ['Không sửa, air tuỳ ý', '1 vòng', '2 vòng, đúng giờ'], auto: true },
];
export const ALL_CRITERIA = [...GROUP0, ...CRITERIA];
export const criterion = (id: string) => ALL_CRITERIA.find((c) => c.id === id);
export const criteriaFor = (group: Group, channel: Channel) =>
  CRITERIA.filter((c) => c.group === group && (!c.channels || c.channels.includes(channel)) && !c.notChannels?.includes(channel));

/** Bậc điểm của các tiêu chí tự động (giá trị tỷ lệ 0..1, trừ ghi chú khác). */
export const BANDS = {
  A1: [[0.4, 1], [0.5, 2], [0.7, 3], [Infinity, 5]],
  A2: [[0.2, 1], [0.3, 2], [0.6, 3], [Infinity, 5]],
  B1: [[0.05, 1], [0.1, 2], [0.2, 3], [0.3, 4], [Infinity, 5]],
  B2: [[0.02, 1], [0.04, 2], [0.06, 3], [0.08, 4], [Infinity, 5]],
  C1: [[0.5, 1], [0.8, 2], [1.2, 3], [1.5, 4], [Infinity, 5]], // so với benchmark
  E1: [[0.7, 5], [0.9, 4], [1.1, 3], [1.5, 2], [Infinity, 1]], // so với benchmark, thấp là tốt
  TE1: [[300, 5], [500, 3], [800, 2], [Infinity, 1]], // VND / view
  E2: [[2.5, 1], [3, 2], [4, 3], [4.5, 4], [Infinity, 5]], // sao TB
  G0_REGION: [[0.4, 1], [0.5, 2], [0.6, 3], [0.7, 4], [Infinity, 5]],
  G0_AFFORD: [[0.5, 1], [0.8, 3], [Infinity, 5]],
  G0_FREQ: [[1, 1], [2, 2], [3, 3], [4, 4], [Infinity, 5]], // video / tuần
} satisfies Record<string, Bands>;

/** Thang kết luận. KOC fail knock-out bị loại bất kể tổng điểm. */
export const TIERS = [
  { min: 80, label: 'Nên book', action: 'Book theo kế hoạch, ưu tiên book lại lần sau', recommend: 'Must Have', tone: 'bg-positive-soft text-positive' },
  { min: 65, label: 'Book thử', action: 'Book thử 1–2 video, xem GMV và chi phí / view rồi quyết định', recommend: 'Recommend', tone: 'bg-accent-soft text-accent' },
  { min: 50, label: 'Chỉ gửi mẫu + hoa hồng', action: 'Không trả phí; gửi mẫu và hoa hồng, theo dõi đơn', recommend: 'Optional', tone: 'bg-warning-soft text-warning' },
  { min: 0, label: 'Không hợp tác', action: 'Không book lần này', recommend: null, tone: 'bg-critical-soft text-critical' },
] as const;
/**
 * Không tạm tính (quyết định 30/11/2026): tiêu chí chưa có số liệu hoặc Booker chưa chấm thì "còn thiếu", không cộng điểm mặc định.
 * Điểm chỉ chính thức khi đủ mọi mục (ScoreResult.complete); Lead chỉ duyệt KOC đủ điểm.
 */
/** Điểm sơ bộ chỉ hiện và dùng để xếp hạng khi ít nhất chừng này phần tiêu chí máy tính có số liệu; ít hơn thì "Chưa đủ số liệu", xếp sau. */
export const PARTIAL_MIN_DATA = 0.5;
export const INCOMPLETE = { label: 'Chưa đủ điểm', action: 'Bổ sung số liệu và chấm các mục còn thiếu ở bước 5', recommend: null, tone: 'bg-sunken text-ink-2' } as const;
/** Mục Booker bắt buộc tự chấm, điểm AI chỉ là gợi ý: Tone khớp brand. */
export const REQUIRED_MANUAL = ['A3'];

// ---------------------------------------------------------------- Số liệu bổ sung của KOC (Lark Base, Booker nhập)
/**
 * Số liệu KOC ngoài kho: đồng bộ từ Lark (3.4 KOCs tổng hợp) hoặc Booker tự tìm và nhập khi kho thiếu. Lưu ở Koc.metrics,
 * dùng lại cho mọi đợt. Thứ tự lấy: kho (DWH) → Lark → Booker. Tỷ lệ lưu dạng 0..1, tiền VND.
 */
export type MetricKey = 'followers' | 'medianViews' | 'er' | 'gmv' | 'ecVideos' | 'unitsSold' | 'aov' | 'female' | 'age18_24' | 'age25_34' | 'age35plus' | 'regionName' | 'regionShare';
export type MetricEntry = { v: number | string; at: string; by?: string };
export type KocMetrics = { lark?: Partial<Record<MetricKey, MetricEntry>>; booker?: Partial<Record<MetricKey, MetricEntry>> };
export const METRIC_INPUTS: { key: MetricKey; label: string; unit: '%' | '₫' | 'số' | 'chữ'; hint: string }[] = [
  { key: 'medianViews', label: 'View trung bình / video', unit: 'số', hint: 'Trung bình 10 video gần nhất' },
  { key: 'er', label: 'Tỉ lệ tương tác', unit: '%', hint: 'Nguồn: TikTok Shop Affiliate' },
  { key: 'gmv', label: 'GMV 30 ngày', unit: '₫', hint: 'Nguồn: TikTok Shop Affiliate' },
  { key: 'ecVideos', label: 'Số video gắn giỏ 30 ngày', unit: 'số', hint: 'Nguồn: TikTok Shop Affiliate' },
  { key: 'unitsSold', label: 'Lượt bán 30 ngày', unit: 'số', hint: 'Nguồn: TikTok Shop Affiliate' },
  { key: 'aov', label: 'Giá trị 1 đơn (AOV)', unit: '₫', hint: 'Nguồn: TikTok Shop Affiliate' },
  { key: 'female', label: '% follower nữ', unit: '%', hint: 'Nguồn: Affiliate hoặc KOC cung cấp' },
  { key: 'age18_24', label: '% follower 18–24 tuổi', unit: '%', hint: 'Nguồn: Affiliate hoặc KOC cung cấp' },
  { key: 'age25_34', label: '% follower 25–34 tuổi', unit: '%', hint: 'Nguồn: Affiliate hoặc KOC cung cấp' },
  { key: 'age35plus', label: '% follower từ 35 tuổi', unit: '%', hint: 'Nguồn: Affiliate hoặc KOC cung cấp' },
  { key: 'regionName', label: 'Tỉnh / thành nhiều follower nhất', unit: 'chữ', hint: 'Tên tỉnh đầy đủ, VD: Hồ Chí Minh' },
  { key: 'regionShare', label: '% follower ở tỉnh đó', unit: '%', hint: 'Nguồn: Affiliate hoặc KOC cung cấp' },
];
/** Ô số liệu Booker bổ sung cho từng tiêu chí máy tính khi kho thiếu số. */
export const CRIT_INPUTS: Record<string, MetricKey[]> = {
  A1: ['female', 'age18_24', 'age25_34', 'age35plus', 'regionName', 'regionShare'],
  B1: ['medianViews'], B2: ['er'], C1: ['gmv', 'ecVideos'], E1: ['medianViews'], TE1: ['medianViews'],
  G0_REGION: ['regionName', 'regionShare'], G0_AFFORD: ['aov'],
};
/** Thiếu do đợt / brand chưa khai (TA, ngành, giá, mức chuẩn): nhập số liệu KOC không giúp được, Booker chấm cảm nhận. */
export const CONFIG_GAP = /^(Đợt chưa|Brand chưa|SKU chưa)|chưa có mức chuẩn|Chưa có giá/;
/** Số Booker nhập quá số ngày này thì nhắc cập nhật. */
export const STALE_DAYS = 30;
/** Cỡ mẫu tối thiểu để tính CTR / CR của KOC trên sản phẩm shop UpBase (ít hơn thì một vài click làm lệch tỉ lệ). */
export const SELL_MIN = { impressions: 1000, clicks: 30 } as const;
export const tierOf = (total: number) => TIERS.find((t) => total >= t.min)!;

/** Từ điển cấm chung (K4), cộng thêm claim cấm của brand (I-07) và từ cấm của SKU (I-16). */
export const COMMON_BANNED = ['đặc trị', 'chữa khỏi', '100%', 'vĩnh viễn', 'cam kết hiệu quả', 'sau 1 đêm'];

// ---------------------------------------------------------------- Khối 3: quy tắc của brand
export const KL_LEVELS = ['KL1', 'KL2', 'KL3', 'KL4', 'KL5', 'KL6', 'KL7'] as const;
/** Ngưỡng của một KL (I-19) và nhãn Must have (I-20): chỉ số Must mà dưới ngưỡng thì loại (K9), Nice to have thì chỉ cảnh báo. */
export type KlRule = { followersMin?: number; viewsMin?: number; unitsSoldMin?: number; cpvMax?: number; castMax?: number; must?: string[]; approver?: string };
export const KL_METRICS = [
  ['followersMin', 'Follower tối thiểu'], ['viewsMin', 'View trung vị tối thiểu'], ['unitsSoldMin', 'Lượt bán 30 ngày tối thiểu'],
  ['cpvMax', 'Chi phí / view tối đa (₫)'], ['castMax', 'Cát-xê tối đa (₫)'],
] as const satisfies readonly (readonly [keyof KlRule, string])[];
export type BrandRules = {
  kl: Partial<Record<string, KlRule>>; // I-19, I-20
  industryGmvMin: number; // I-21 % GMV ngành tối thiểu
  industryContentMin: number; // I-21 % nội dung ngành (kho chưa có, chỉ ghi)
  cooldownDays: number; // I-22
  scandal: '12m+3m' | '3m' | '12m'; // I-23
  k3: boolean; // I-24
  priceBand: number; // I-09 khoảng giá đối thủ ± %
  adsCodeDays: number; // I-25
  reupChannels: string[]; // I-25
  exceptionApprover: string | null; // I-26 user id; trống = người có quyền duyệt list
  holdDays: number; // I-26
  competitorDays: number; // I-56
  group0: { id: string; mode: 'must' | 'score' }[]; // I-27
};
export const DEFAULT_RULES: BrandRules = {
  kl: {}, industryGmvMin: 30, industryContentMin: 20, cooldownDays: 90, scandal: '12m+3m', k3: false, priceBand: 30,
  adsCodeDays: 30, reupChannels: [], exceptionApprover: null, holdDays: 7, competitorDays: 15, group0: [],
};
export const SCANDAL_LABEL: Record<BrandRules['scandal'], string> = { '12m+3m': 'Phốt chưa xử lý 12 tháng + mọi tin phốt 3 tháng', '3m': 'Chỉ 3 tháng', '12m': 'Chỉ 12 tháng' };

const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d);
/** Đọc Brand.rules (JSON) an toàn: thiếu / sai kiểu thì lấy mặc định. */
export function parseRules(raw: unknown): BrandRules {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<BrandRules>;
  const kl: BrandRules['kl'] = {};
  for (const lv of KL_LEVELS) {
    const x = r.kl?.[lv];
    if (!x || typeof x !== 'object') continue;
    const row: KlRule = {};
    for (const [k] of KL_METRICS) if (typeof x[k] === 'number' && Number.isFinite(x[k])) row[k] = x[k];
    if (Array.isArray(x.must)) row.must = x.must.filter((m) => KL_METRICS.some(([k]) => k === m));
    if (typeof x.approver === 'string' && x.approver) row.approver = x.approver;
    if (Object.keys(row).length) kl[lv] = row;
  }
  const g0 = Array.isArray(r.group0) ? r.group0.filter((g) => g && GROUP0.some((c) => c.id === g.id)).map((g) => ({ id: g.id, mode: g.mode === 'must' ? 'must' as const : 'score' as const })) : [];
  return {
    kl,
    industryGmvMin: num(r.industryGmvMin, DEFAULT_RULES.industryGmvMin),
    industryContentMin: num(r.industryContentMin, DEFAULT_RULES.industryContentMin),
    cooldownDays: num(r.cooldownDays, DEFAULT_RULES.cooldownDays),
    scandal: r.scandal === '3m' || r.scandal === '12m' ? r.scandal : '12m+3m',
    k3: r.k3 === true,
    priceBand: num(r.priceBand, DEFAULT_RULES.priceBand),
    adsCodeDays: num(r.adsCodeDays, DEFAULT_RULES.adsCodeDays),
    reupChannels: Array.isArray(r.reupChannels) ? r.reupChannels.filter((x): x is string => typeof x === 'string') : [],
    exceptionApprover: typeof r.exceptionApprover === 'string' && r.exceptionApprover ? r.exceptionApprover : null,
    holdDays: num(r.holdDays, DEFAULT_RULES.holdDays),
    competitorDays: num(r.competitorDays, DEFAULT_RULES.competitorDays),
    group0: [...new Map(g0.map((g) => [g.id, g])).values()].slice(0, 5),
  };
}

/** Nhu cầu số KOC theo vai trò × KL (I-32). */
/** Số KOC cần cho một cấp và ngân sách dự kiến của cấp đó (₫). role: dữ liệu cũ, không còn nhập. */
export type Slot = { kl: string; role: string; count: number; budget?: number };
export function parseSlots(raw: unknown): Slot[] {
  return (Array.isArray(raw) ? raw : [])
    .filter((s) => s && typeof s === 'object' && KL_LEVELS.includes(s.kl) && Number.isInteger(s.count) && s.count > 0)
    .map((s) => ({ kl: s.kl, role: typeof s.role === 'string' ? s.role : '', count: s.count, ...(Number.isInteger(s.budget) && s.budget > 0 ? { budget: s.budget } : {}) }));
}
/** Giá trần mỗi KOC của một cấp = ngân sách cấp ÷ số KOC cấp (thay "phí tối đa mỗi KOC"). */
export const capOf = (slots: Slot[], kl: string | null) => { const s = slots.find((x) => x.kl === kl); return s?.budget ? Math.round(s.budget / s.count) : null; };

/** Mục tiêu sau air của đợt (ngoài mục tiêu GMV), theo chỉ số Key metrics trên Seller Center. Đo bằng số TikTok 30 ngày sau air. */
export const KPI = [
  { key: 'items', label: 'Sản phẩm bán (Items sold)', short: 'Sản phẩm bán' }, { key: 'skuOrders', label: 'Đơn SKU (SKU orders)', short: 'Đơn SKU' },
  { key: 'orders', label: 'Đơn hàng (Orders)', short: 'Đơn hàng' }, { key: 'customers', label: 'Khách hàng (Customers)', short: 'Khách hàng' },
  { key: 'visitors', label: 'Lượt truy cập (Visitors)', short: 'Lượt truy cập' }, { key: 'impressions', label: 'Hiển thị sản phẩm (Product impressions)', short: 'Lượt hiển thị SP' },
  { key: 'uniqueImpressions', label: 'Hiển thị duy nhất (Unique product impressions)', short: 'Hiển thị duy nhất' },
] as const;
export type KpiKey = (typeof KPI)[number]['key'];
export const parseKpi = (raw: unknown): Partial<Record<KpiKey, number>> =>
  Object.fromEntries(KPI.flatMap(({ key }) => { const v = (raw as Record<string, unknown> | null)?.[key]; return typeof v === 'number' && v > 0 ? [[key, v]] : []; }));

/** Khai báo của KOC ở bước 6 (I-39 – I-41, I-52) và các mục nhóm 0 / Threads lấy từ đó. */
export type Declare = {
  declared?: boolean; // Booker đã ghi khai báo của KOC (bước 6)
  quote?: number; // giá KOC báo (rate card), VND
  priceType?: string;
  adsCode?: boolean; // đồng ý ads code / Spark Ads
  adsDays?: number;
  reup?: string[]; // kênh reup đồng ý
  noCompetitor?: boolean; // cam kết không đăng đối thủ sau air
  certificate?: string; // chứng chỉ hành nghề
  revisions?: number; // số vòng sửa kịch bản / demo nhận
  sample?: boolean; // đã nhận sample (Threads: sẵn sàng wave)
  note?: string;
};
export type Check = { ok: boolean; note?: string; by?: string; at?: string };
export type Manual = Record<string, { score: number; note?: string; by?: string }>;
/** Bước 10. */
export type Outcome = {
  kpiMet?: boolean | null; onTime?: boolean | null; firstPass?: boolean | null; keptPublic?: boolean | null;
  contentError?: 'M1' | 'M2' | 'M3' | null; decision?: 'rebook' | 'core' | 'stop' | null; note?: string; by?: string; at?: string;
};
export const DECISIONS = { rebook: 'Book lại', core: 'Vào KOC core', stop: 'Dừng hợp tác' } as const;
export const CONTENT_ERRORS = {
  M1: 'Lỗi nhẹ: sửa trước khi air', M2: 'Lỗi vừa: phải sửa và duyệt lại', M3: 'Lỗi nặng: không duyệt / gỡ video',
} as const;

/**
 * Yêu cầu nội dung của đợt (MatchBrief.needs): AI đọc từ brief hoặc Booker nhập. Bổ sung cho cấu hình brand / sản phẩm
 * ở Danh mục: tệp khách dùng khi sản phẩm chưa khai, đối thủ / từ cấm cộng thêm; keywords dùng tìm thêm KOC trong kho.
 */
export type Needs = {
  summary?: string; targetGender?: string; ageMin?: number; ageMax?: number; regions?: string[]; tone?: string; usp?: string;
  competitors?: string[]; bannedWords?: string[]; exclusions?: string[]; keywords?: string[];
};
export function parseNeeds(raw: unknown): Needs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const str = (k: string) => (typeof r[k] === 'string' && (r[k] as string).trim() ? (r[k] as string).trim() : undefined);
  const int = (k: string) => (typeof r[k] === 'number' && Number.isInteger(r[k]) && (r[k] as number) > 0 ? (r[k] as number) : undefined);
  const list = (k: string) => (Array.isArray(r[k]) ? [...new Set((r[k] as unknown[]).filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter(Boolean))].slice(0, 30) : []);
  return {
    summary: str('summary'), targetGender: str('targetGender'), ageMin: int('ageMin'), ageMax: int('ageMax'), regions: list('regions'), tone: str('tone'), usp: str('usp'),
    competitors: list('competitors'), bannedWords: list('bannedWords'), exclusions: list('exclusions'), keywords: list('keywords'),
  };
}
