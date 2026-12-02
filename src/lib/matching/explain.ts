// Thang chấm và nguồn số liệu của từng tiêu chí, dùng chung cho tab "Cơ chế tính điểm" và màn "Cách tính điểm" của một KOC.
import { BANDS } from './spec';

export const vn = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
export const pct = (v: number) => `${vn.format(Math.round(v * 1000) / 10)}%`;
const num = (v: number) => vn.format(v);
/** Đơn vị hiển thị bậc điểm: tiền tố mô tả giá trị đem so + cách ghi số. */
export const UNIT: Record<keyof typeof BANDS, [label: string, f: (v: number) => string]> = {
  A1: ['% follower khớp', pct], A2: ['% GMV ngành', pct], B1: ['View ÷ follower', pct], B2: ['Tỉ lệ tương tác', pct], G0_REGION: ['% follower ở khu vực', pct],
  C1: ['So với mức chuẩn', pct],
  E1: ['So với mức chuẩn', (v) => `${num(v)}×`],
  TE1: ['₫ / view', num],
  E2: ['Sao trung bình', num],
  G0_AFFORD: ['Giá trị 1 đơn ÷ giá SP', pct],
  G0_FREQ: ['Video / tuần', num],
};
/** Bậc điểm → [khoảng giá trị "từ a đến dưới b", điểm]. */
export const bandRows = (id: keyof typeof BANDS) => BANDS[id].map(([up, score], i, all) => {
  const lo = i ? all[i - 1][0] : null;
  const f = UNIT[id][1];
  return [lo == null ? `dưới ${f(up)}` : up === Infinity ? `từ ${f(lo)}` : `${f(lo)}–${f(up)}`, score] as const;
});

export const DWH = 'DWH của Tech';
/** Tiêu chí máy tính: lấy số từ đâu, cột gốc, luật khi không chỉ là bậc điểm. */
export const SRC: Record<string, { from: string; field?: string; rule?: string }> = {
  A1: { from: `Chân dung follower (${DWH}) so với TA của đợt (bước 1; trống thì TA của sản phẩm)`, field: 'follower_gender_female, age_*_follower_rate, follower_state_location', rule: "Trung bình % khớp giới tính, độ tuổi (nhóm tuổi giao một phần thì tính theo phần giao), khu vực" },
  A2: { from: `% GMV theo ngành (${DWH}); Tệp kênh trong Danh bạ`, field: 'creator_channel_categories.gmv_rate', rule: 'Tệp kênh ưu tiên: khớp 5, không khớp 1; có cả hai thì lấy trung bình' },
  A3: { from: 'Booker chấm. AI gợi ý từ tiêu đề video nổi bật, chỉ để tham khảo' },
  B1: { from: `View trung bình ÷ follower (${DWH})`, field: 'avg_video_play_count, follower_count' },
  B2: { from: `Tỉ lệ tương tác video (${DWH})`, field: 'video_engagement_rate' },
  C1: { from: `GMV 30 ngày ÷ số video gắn giỏ (${DWH}), so với mức chuẩn cùng cấp KOC`, field: 'gmv_amount, ec_video_count' },
  C2: { from: 'Booking đã air với UpBase (Lark)', field: 'Ngày air/live real, GMV 30 ngày', rule: 'Chưa có: 1 · 1–3 video: 3 · trên 3 video: 4 · trên 3 video và GMV đạt mức chuẩn: 5' },
  E1: { from: 'Giá ÷ view trung bình, so với mức chuẩn cùng cấp KOC', field: 'Giá lấy theo thứ tự: KOC báo → giá chốt gần nhất (Lark) → giá net video (Lark) → phí cast (DWH)' },
  TE1: { from: 'Giá ÷ view trung bình', field: 'Giá lấy theo thứ tự: KOC báo → giá chốt gần nhất (Lark) → giá net video (Lark) → phí cast (DWH)' },
  E2: { from: 'Sao Booker chấm sau mỗi job (trong app)', rule: 'Chưa có đánh giá: không áp dụng' },
  E3: { from: 'Booking (Lark), job trong app, kết quả sau air', rule: 'Trễ ≥ 2 lần hoặc không đạt KPI: 1 · Chưa hợp tác hoặc khác: 3 · Đạt KPI ≥ 2 lần: 5 (có trễ: 4)' },
  G0_LIFESTYLE: { from: `Số video gắn giỏ ÷ số video 30 ngày (${DWH})`, field: 'ec_video_count, video_count_30d', rule: 'Gắn giỏ trên 70%: 1 · còn lại: Booker chấm' },
  G0_REGION: { from: `% follower ở khu vực của sản phẩm (${DWH})`, field: 'follower_state_location' },
  G0_AFFORD: { from: `Giá trị 1 đơn của kênh ÷ giá sản phẩm (giá deal của đợt, không có thì giá niêm yết)`, field: 'avg_gmv_per_buyer_amount' },
  G0_FREQ: { from: `Số video 30 ngày ÷ 4,3 tuần (${DWH})`, field: 'video_count_30d' },
  G0_ADS: { from: 'KOC khai ở bước Hỏi giá', rule: 'Không đồng ý: 1 · Thiếu ngày: 3 · Đủ ngày: 4 · Đủ ngày và reup: 5' },
  G0_SCRIPT: { from: 'KOC khai ở bước Hỏi giá', rule: 'Không nhận sửa: 1 · 1 vòng: 3 · Từ 2 vòng: 5' },
};
