import assert from 'node:assert/strict';
import { test } from 'node:test';
import { categoryLabel, categoryNames, categoryOf, dwhNames } from './categories';
import { categoryShare } from './engine';

// Tên ngành có trong kho (WarehouseCreator.categories) ngày 02/12/2026: 28 tên TikTok + 26 tên Shopee.
const IN_WAREHOUSE = [
  'Làm đẹp & chăm sóc cá nhân', 'Đồ gia dụng', 'Trang phục nữ & đồ lót', 'Thực phẩm & đồ uống', 'Điện thoại & đồ điện tử', 'Phụ kiện thời trang',
  'Trang phục nam & đồ lót', 'Giày dép', 'Sports & Outdoor', 'Thai phụ & thai nhi', 'Sức khỏe', 'Hành lý & túi xách', 'Máy tính & thiết bị văn phòng',
  'Đồ dùng nhà bếp', 'Đồ chơi & sở thích', 'Cải tạo nhà cửa', 'Ô tô & xe máy', "Kids' Fashion", 'Hàng dệt & đồ nội thất mềm', 'Đồ nội thất',
  'Dụng cụ & vật tư kim khí', 'Đồ dùng thú cưng', 'Phụ kiện trang sức & sản phẩm liên quan', 'Sách, tạp chí & ấn phẩm âm thanh', 'Bộ sưu tập',
  'Thời trang Hồi giáo', 'Đã qua sử dụng', 'Bookings and coupons',
  'Sắc Đẹp', 'Nhà cửa & Đời sống', 'Thời Trang Nữ', 'Thực phẩm và đồ uống', 'Phụ Kiện Thời Trang', 'Sức Khỏe', 'Điện Thoại & Phụ Kiện', 'Mẹ & Bé',
  'Văn Phòng Phẩm', 'Thời Trang Nam', 'Giày Dép Nữ', 'Túi Ví Nữ', 'Thiết Bị Điện Gia Dụng', 'Thời trang trẻ em & trẻ sơ sinh', 'Chăm Sóc Thú Cưng',
  'Thể Thao & Dã Ngoại', 'Đồng Hồ', 'Sở thích & Sưu tầm', 'Thiết Bị Âm Thanh', 'Sách & Tạp Chí', 'Phụ tùng & Phụ kiện xe cơ giới', 'Máy tính & Laptop',
  'Giày Dép Nam', 'Cameras & Flycam', 'Du lịch & Hành lý', 'Túi Ví Nam',
];

test('mọi ngành trong kho đều thuộc một ngành B2C', () => {
  for (const n of IN_WAREHOUSE) assert.ok(categoryOf(n), n);
});

test('chọn nhiều ngành: gộp tên TikTok + Shopee, nhãn theo tên B2C', () => {
  assert.deepEqual(dwhNames('Làm đẹp & Chăm sóc cá nhân; Mẹ & Bé'), ['làm đẹp & chăm sóc cá nhân', 'sắc đẹp', 'thai phụ & thai nhi', 'mẹ & bé']);
  assert.deepEqual(dwhNames('Làm đẹp & chăm sóc cá nhân'), ['làm đẹp & chăm sóc cá nhân', 'sắc đẹp']); // bản cũ lưu tên trong kho
  assert.deepEqual(dwhNames('Beauty'), ['beauty']);
  assert.deepEqual(dwhNames(null), []);
  assert.equal(categoryNames('Sức khỏe; Thai phụ & thai nhi'), 'Sức khỏe + Mẹ & Bé');
  assert.equal(categoryLabel('Làm đẹp & Chăm sóc cá nhân; Sức khỏe', 'Chăm sóc da; Trang điểm'), 'Làm đẹp & Chăm sóc cá nhân › Chăm sóc da, Trang điểm; Sức khỏe');
  assert.equal(categoryOf('Thiết bị gia dụng')?.id, 600942);
});

test('tỷ trọng GMV cộng các ngành đã chọn, khớp cả tên Shopee', () => {
  const cats = [{ name: 'Sắc Đẹp', share: 0.2 }, { name: 'Sức khỏe', share: 0.15 }, { name: 'Đồ gia dụng', share: 0.65 }];
  assert.equal(categoryShare(cats, 'Làm đẹp & Chăm sóc cá nhân; Sức khỏe').share?.toFixed(2), '0.35');
  assert.equal(categoryShare(cats, 'Mẹ & Bé').share, 0);
});
