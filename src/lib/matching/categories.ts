// Danh mục ngành chuẩn B2C (Lark sheet "TikTok_MarketScope_Danh_muc_san_pham", tab Danh muc chi tiet): 30 ngành cấp 1, 259 ngành cấp 2.
// dwh: các tên ngành cấp 1 trong kho dữ liệu KOC (bảng connector_creator_public_categories) ứng với ngành này: tên TikTok trước,
// sau là tên bên Shopee (kho ghi ngành Shopee theo cách gọi của Shopee). Kho không có ngành cấp 2. [] = kho chưa có số ngành này.
// Đã đối chiếu đủ 54 tên ngành trong kho ngày 02/12/2026 (categories.test.ts). Xếp theo số creator có ngành, nhiều trước.
export type Category = { id: number; name: string; dwh: string[]; subs: string[] };
export const CATEGORIES: Category[] = [
  {"id": 601450, "name": "Làm đẹp & Chăm sóc cá nhân", "dwh": ["Làm đẹp & chăm sóc cá nhân", "Sắc Đẹp"], "subs": ["Chăm sóc cá nhân đặc biệt", "Trang điểm", "Tắm & Chăm sóc cơ thể", "Chăm sóc mũi & Răng miệng", "Nước hoa", "Chăm sóc da", "Chăm sóc nam giới", "Chăm sóc phụ nữ", "Chăm sóc móng", "Chăm sóc & Tạo kiểu tóc", "Thiết bị chăm sóc cá nhân", "Chăm sóc tay & chân", "Chăm sóc mắt & tai"]},
  {"id": 600001, "name": "Đồ gia dụng", "dwh": ["Đồ gia dụng", "Nhà cửa & Đời sống"], "subs": ["Đồ dùng phòng tắm", "Đồ lễ hội & Tiệc tùng", "Trang trí nhà cửa", "Đồ gia dụng tạp hóa", "Đồ vệ sinh & Chăm sóc nhà cửa", "Đồ sắp xếp & Lưu trữ trong nhà", "Dụng cụ & Phụ kiện giặt giũ"]},
  {"id": 601152, "name": "Thời trang nữ & Đồ lót nữ", "dwh": ["Trang phục nữ & đồ lót", "Thời Trang Nữ"], "subs": ["Quần & Chân váy nữ", "Đồ lót nữ", "Váy đầm nữ", "Đồ ngủ & Đồ mặc nhà nữ", "Trang phục đặc biệt cho nữ", "Trang phục Nam Á cho nữ", "Thời trang nữ size lớn", "Áo nữ", "Vest & Bộ đồ nữ"]},
  {"id": 700437, "name": "Thực phẩm & Đồ uống", "dwh": ["Thực phẩm & đồ uống", "Thực phẩm và đồ uống"], "subs": ["Thực phẩm tươi sống & Đông lạnh", "Nhu yếu phẩm & Nguyên liệu nấu ăn", "Lễ hiến sinh (Eid al-Adha)", "Bia, Rượu vang & Rượu mạnh", "Làm bánh", "Sữa & Chế phẩm từ sữa", "Đồ uống", "Đồ ăn vặt", "Thực phẩm khô & Đóng hộp"]},
  {"id": 601739, "name": "Điện thoại & Đồ điện tử", "dwh": ["Điện thoại & đồ điện tử", "Điện Thoại & Phụ Kiện", "Thiết Bị Âm Thanh", "Cameras & Flycam"], "subs": ["Máy ảnh & Nhiếp ảnh", "Thiết bị giáo dục", "Âm thanh & Video", "Thiết bị thông minh & Đeo được", "Game & Máy chơi game", "Phụ kiện đa năng", "Điện thoại & Máy tính bảng", "Phụ kiện điện thoại", "Đồ điện tử tân trang", "Phụ kiện máy tính bảng & Máy tính"]},
  {"id": 605248, "name": "Phụ kiện thời trang", "dwh": ["Phụ kiện thời trang", "Đồng Hồ"], "subs": ["Kính mắt", "Phụ kiện tóc", "Đồng hồ & Phụ kiện thời trang", "Phụ kiện cưới", "Trang sức & Phụ kiện thời trang (bijoux)", "Tóc nối & Tóc giả", "Vải may mặc", "Phụ kiện quần áo"]},
  {"id": 824328, "name": "Thời trang nam & Đồ lót nam", "dwh": ["Trang phục nam & đồ lót", "Thời Trang Nam"], "subs": ["Áo nam", "Đồ lót & Tất nam", "Quần nam", "Đồ ngủ & Đồ mặc nhà nam", "Vest & Bộ đồ nam", "Trang phục Nam Á cho nam", "Trang phục dịp đặc biệt cho nam"]},
  {"id": 601352, "name": "Giày dép", "dwh": ["Giày dép", "Giày Dép Nữ", "Giày Dép Nam"], "subs": ["Giày nam", "Phụ kiện giày", "Giày nữ"]},
  {"id": 603014, "name": "Thể thao & Dã ngoại", "dwh": ["Sports & Outdoor", "Thể Thao & Dã Ngoại"], "subs": ["Quần áo thể thao & Dã ngoại", "Thể thao dưới nước", "Dụng cụ giải trí & Vui chơi ngoài trời", "Giày thể thao", "Thể thao mùa đông", "Đồ cổ vũ & Fan", "Đồ bơi, Đồ lướt sóng & Đồ lặn", "Trò chơi ngoài bãi cỏ", "Phụ kiện thể thao & Dã ngoại", "Thể hình", "Thể thao bóng", "Cắm trại & Đi bộ đường dài"]},
  {"id": 602284, "name": "Mẹ & Bé", "dwh": ["Thai phụ & thai nhi", "Mẹ & Bé"], "subs": ["Nội thất cho bé", "Quần áo & Giày dép cho bé", "Cho bú & Ăn uống", "Phụ kiện thời trang cho bé", "Đồ chơi cho bé", "Sữa công thức & Đồ ăn cho bé", "Đồ dùng cho mẹ bầu", "Đồ dùng di chuyển cho bé", "An toàn cho bé", "Chăm sóc & Sức khỏe cho bé"]},
  {"id": 700645, "name": "Sức khỏe", "dwh": ["Sức khỏe"], "subs": ["Thiết bị hóa hơi (Vaporizer)", "Sức khỏe tình dục", "Dinh dưỡng & Chăm sóc sức khỏe", "Thuốc & Liệu pháp thay thế", "Thuốc không kê đơn & Điều trị", "Thuốc kê đơn", "Tang lễ", "Vật tư y tế"]},
  {"id": 824584, "name": "Vali & Túi xách", "dwh": ["Hành lý & túi xách", "Túi Ví Nữ", "Túi Ví Nam", "Du lịch & Hành lý"], "subs": ["Túi xách nữ", "Phụ kiện túi xách", "Túi xách nam", "Vali & Túi du lịch", "Túi chức năng"]},
  {"id": 601755, "name": "Máy tính & Thiết bị văn phòng", "dwh": ["Máy tính & thiết bị văn phòng", "Máy tính & Laptop", "Văn Phòng Phẩm"], "subs": ["Văn phòng phẩm & Dụng cụ văn phòng", "Lưu trữ dữ liệu & Phần mềm", "Thiết bị mạng", "Phụ kiện máy tính", "Máy tính để bàn, Laptop & Máy tính bảng", "Thiết bị văn phòng", "Linh kiện máy tính để bàn & Laptop"]},
  {"id": 600024, "name": "Đồ dùng nhà bếp", "dwh": ["Đồ dùng nhà bếp"], "subs": ["Đồ nướng BBQ", "Dao muỗng nĩa & Đồ dùng bàn ăn", "Dụng cụ quầy bar & Rượu vang", "Ly cốc & Bình đựng nước", "Dụng cụ pha trà & Cà phê", "Dụng cụ làm bánh", "Dụng cụ & Tiện ích nhà bếp", "Dao nhà bếp", "Nồi chảo & Dụng cụ nấu nướng"]},
  {"id": 604206, "name": "Đồ chơi & Sở thích", "dwh": ["Đồ chơi & sở thích", "Sở thích & Sưu tầm"], "subs": ["Búp bê & Thú nhồi bông", "Trò chơi & Xếp hình", "Đồ chơi giáo dục", "Đồ chơi cổ điển & Độc đáo", "Vui chơi thể thao & Ngoài trời", "Đồ chơi điện & Điều khiển từ xa", "Nhạc cụ & Phụ kiện", "Tự làm (DIY)"]},
  {"id": 604968, "name": "Cải tạo nhà cửa", "dwh": ["Cải tạo nhà cửa"], "subs": ["Thiết bị & Vật tư điện", "Thiết bị phòng tắm", "Năng lượng mặt trời & Gió", "Thiết bị nhà bếp (lắp đặt)", "An ninh & An toàn", "Hệ thống nhà thông minh", "Vật tư làm vườn", "Đèn & Chiếu sáng", "Vật liệu xây dựng"]},
  {"id": 605196, "name": "Ô tô & Xe máy", "dwh": ["Ô tô & xe máy", "Phụ tùng & Phụ kiện xe cơ giới"], "subs": ["Đèn ô tô", "Đồ điện tử cho ô tô", "Phụ kiện xe máy", "Phụ tùng thay thế ô tô", "Xe máy", "Phụ kiện ngoại thất ô tô", "Xe điện", "Phụ tùng xe máy", "Ô tô", "Xe địa hình 4 bánh, Xe nhà di động & Thuyền", "Phụ kiện nội thất ô tô", "Dụng cụ sửa chữa ô tô", "Rửa xe & Bảo dưỡng ô tô"]},
  {"id": 802184, "name": "Thời trang trẻ em", "dwh": ["Kids' Fashion", "Thời trang trẻ em & trẻ sơ sinh"], "subs": ["Quần áo bé trai", "Trang phục Nam Á cho trẻ em", "Giày dép bé gái", "Quần áo bé gái", "Giày dép bé trai", "Phụ kiện thời trang trẻ em"]},
  {"id": 600154, "name": "Đồ vải & Nội thất mềm", "dwh": ["Hàng dệt & đồ nội thất mềm"], "subs": ["Chăn ga gối nệm", "Đồ vải gia dụng", "Vải & Dụng cụ may vá"]},
  {"id": 604453, "name": "Nội thất", "dwh": ["Đồ nội thất"], "subs": ["Nội thất trong nhà", "Nội thất ngoài trời", "Nội thất trẻ em", "Nội thất thương mại"]},
  {"id": 604579, "name": "Dụng cụ & Đồ kim khí", "dwh": ["Dụng cụ & vật tư kim khí"], "subs": ["Dụng cụ điện", "Thiết bị hàn", "Dụng cụ cầm tay", "Đồ lưu trữ dụng cụ", "Tự động hóa công nghiệp", "Dụng cụ đo lường", "Đồ kim khí", "Dụng cụ làm vườn", "Máy bơm & Đường ống nước"]},
  {"id": 602118, "name": "Đồ dùng cho thú cưng", "dwh": ["Đồ dùng thú cưng", "Chăm Sóc Thú Cưng"], "subs": ["Đồ dùng cho cá & Thủy sinh", "Chăm sóc & Làm đẹp cho chó mèo", "Đồ dùng cho chim", "Quần áo cho chó mèo", "Đồ dùng cho gia súc & gia cầm", "Đồ dùng cho bò sát & lưỡng cư", "Cát vệ sinh cho chó mèo", "Thú cưng", "Thức ăn cho chó mèo", "Chăm sóc sức khỏe cho chó mèo", "Phụ kiện cho chó mèo", "Đồ dùng cho thú nhỏ", "Nội thất cho chó mèo"]},
  {"id": 953224, "name": "Trang sức, Phụ kiện & Sản phẩm phái sinh", "dwh": ["Phụ kiện trang sức & sản phẩm liên quan"], "subs": ["Ruby, Sapphire & Ngọc lục bảo", "Hổ phách", "Bạc", "Đá bán quý", "Đá mellite", "Kim cương", "Pha lê nhân tạo", "Ngọc bích", "Đá quý nhân tạo", "Bạch kim, Vàng (K)", "Pha lê tự nhiên", "Ngọc trai", "Vàng"]},
  {"id": 801928, "name": "Sách, Tạp chí & Âm thanh", "dwh": ["Sách, tạp chí & ấn phẩm âm thanh", "Sách & Tạp Chí"], "subs": ["Tạp chí & Báo", "Văn học & Nghệ thuật", "Kinh tế & Quản lý", "Video & Âm nhạc", "Phong cách sống & Sở thích", "Giáo dục & Học đường", "Khoa học nhân văn & Xã hội", "Sách thiếu nhi & Trẻ sơ sinh", "Khoa học & Công nghệ"]},
  {"id": 951432, "name": "Đồ sưu tầm", "dwh": ["Bộ sưu tập", "Sở thích & Sưu tầm"], "subs": ["Tiền xu & Tiền sưu tầm", "Đồ sưu tầm thể thao", "Rút thăm may mắn", "Giải trí", "Vật phẩm văn hóa", "Thẻ bài & Phụ kiện"]},
  {"id": 601303, "name": "Thời trang Hồi giáo", "dwh": ["Thời trang Hồi giáo"], "subs": ["Đồ dùng hành hương Umrah", "Khăn trùm đầu Hijab", "Trang phục Hồi giáo nữ", "Trang phục Hồi giáo nam", "Áo khoác ngoài", "Trang phục Hồi giáo trẻ em", "Phụ kiện Hồi giáo", "Trang phục & Dụng cụ cầu nguyện", "Đồ thể thao Hồi giáo"]},
  {"id": 600942, "name": "Thiết bị gia dụng", "dwh": ["Đồ gia dụng", "Thiết Bị Điện Gia Dụng"], "subs": ["Thiết bị gia dụng", "Thiết bị thương mại", "Đồ gia dụng cỡ lớn", "Thiết bị nhà bếp", "Thiết bị gia dụng tân trang"]},
  {"id": 856720, "name": "Hàng đã qua sử dụng", "dwh": ["Đã qua sử dụng"], "subs": ["Đồ sưu tầm", "Vali & Túi xách đã qua sử dụng", "Điện thoại & Đồ điện tử tân trang", "Ô tô & Xe máy", "Trang sức cao cấp", "Đồng hồ", "Đồ gia dụng", "An toàn cho bé", "Sách, Tạp chí & Âm thanh", "Giày dép", "Phụ kiện thể thao", "Đồ chơi & Sở thích", "Nội thất cho bé", "Thẻ bài sưu tầm", "Thời trang nam", "Điện thoại & Đồ điện tử", "Đồ dùng di chuyển cho bé", "Máy tính & Thiết bị văn phòng", "Sách", "Phụ kiện thời trang", "Thời trang nữ", "Vali & Đồ du lịch"]},
  {"id": 2344592, "name": "Đặt chỗ & Phiếu ưu đãi", "dwh": ["Bookings and coupons"], "subs": ["Du lịch & Vé", "Voucher vật lý", "Ô tô", "Bất động sản"]},
  {"id": 834312, "name": "Sản phẩm ảo", "dwh": [], "subs": ["Viễn thông", "Phần mềm", "Nạp tiền", "Kết nối di động", "Dịch vụ ảo", "Thẻ quà tặng điện tử", "Voucher", "Giải trí", "Giáo dục"]},
];

const lc = (x: string) => x.trim().toLowerCase();
/** Ngành B2C theo tên lưu ở đợt / brand (tên B2C, hoặc tên trong kho như bản cũ lưu). */
export const categoryOf = (name: string | null | undefined) => {
  if (!name) return null;
  const k = lc(name);
  return CATEGORIES.find((c) => lc(c.name) === k) ?? CATEGORIES.find((c) => c.dwh.some((d) => lc(d) === k)) ?? null;
};
/** Đợt / brand chọn được nhiều ngành: lưu nối bằng "; ". */
export const splitCats = (s: string | null | undefined) => (s ?? '').split(';').map((x) => x.trim()).filter(Boolean);
export const joinCats = (xs: string[]) => xs.join('; ');
/** Tên ngành trong kho (chữ thường) của các ngành đã chọn, dùng để lọc / chấm KOC. Tên ngoài danh mục giữ nguyên. */
export const dwhNames = (s: string | null | undefined) => [...new Set(splitCats(s).flatMap((n) => categoryOf(n)?.dwh ?? [n]).map(lc))];
/** Nhãn ngắn: "Làm đẹp & Chăm sóc cá nhân + Sức khỏe". */
export const categoryNames = (s: string | null | undefined) => splitCats(s).map((n) => categoryOf(n)?.name ?? n).join(' + ');
/** Nhãn đủ, kèm ngành cấp 2: "Làm đẹp & Chăm sóc cá nhân › Chăm sóc da, Trang điểm; Sức khỏe". */
export const categoryLabel = (cat: string | null | undefined, sub: string | null | undefined) => {
  const subs = splitCats(sub);
  return splitCats(cat).map((n) => {
    const c = categoryOf(n);
    const mine = c ? subs.filter((x) => c.subs.includes(x)) : [];
    return `${c?.name ?? n}${mine.length ? ` › ${mine.join(', ')}` : ''}`;
  }).join('; ');
};
