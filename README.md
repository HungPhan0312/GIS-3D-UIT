# Bản đồ 3D cây xanh đô thị - Khu vực giữa tòa B và tòa C (UIT)

Ứng dụng Web GIS 3D quản lý hệ thống cây xanh đô thị và công trình lân cận tại khu vực sân giữa tòa B và tòa C, Trường Đại học Công nghệ Thông tin - ĐHQG-HCM (UIT), phục vụ đồ án môn học **IE402 - Hệ thống Thông tin Địa lý 3 chiều**. Hệ thống lưu trữ dữ liệu hình học 3D chuẩn hóa theo **Mô hình không gian đơn giản hóa (SSM - Simplified Spatial Model, Zlatanova 2000)** trên cơ sở dữ liệu quan hệ SQLite, kết hợp trích xuất và căn chỉnh đối tượng thực từ mô hình khuôn viên 'map.glb' để trực quan hóa và phân tích không gian 2D/3D trên trình duyệt.

---

## Tính năng chính

* **Trực quan hóa 3D kết hợp (Hybrid Rendering):** Tự động tách các cụm tam giác của từng cây xanh (`Color_C08`, `Color_E08`) và khối kiến trúc tòa B (`CT001`), tòa C (`CT002`) từ tệp mô hình `map.glb` để hiển thị nguyên bản theo trạng thái sinh trưởng, đồng thời dựng song song lưới tam giác topo SSM từ CSDL để đối chiếu hình học. Các đối tượng thêm mới qua trang quản trị được sinh hình học tham số theo chuẩn SSM (thân trụ đa giác đều 12 cạnh, tán ellipsoid, công trình hình hộp chữ nhật 12 mặt).
* **Tra cứu và tương tác không gian:** Hỗ trợ xoay, thu phóng, di chuyển góc nhìn kèm la bàn chỉ hướng Bắc (`+Y`). Người dùng có thể tìm kiếm cây theo mã, loài hoặc tình trạng (phím tắt `/`), lọc theo tình trạng sinh trưởng (*Sinh trưởng tốt*, *Cần cắt tỉa*, *Sâu bệnh nhẹ*, *Mới trồng*), và nhấp chọn trực tiếp từng bộ phận (`THAN`, `TAN`, `CONG_TRINH`) trên mô hình 3D để xem thông số kích thước, tọa độ gốc và cấu trúc topo (`NODE`, `FACE`).
* **Phân tích độ che phủ tán cây 2D:** Tính toán diện tích khu vực nghiên cứu (`RG-BC`), tổng diện tích che phủ thực tế (đã hợp nhất vùng giao), diện tích phần tán chồng lặp ($\ge 2$ tán) và tỷ lệ che phủ (%) trên mặt phẳng $Oxy$, hiển thị trực tiếp các lớp vùng che phủ và vùng chồng lặp lên bản đồ 3D.
* **Kiểm tra giao nhau 3D (3D Clash Detection):** Lọc thô bằng AABB và kiểm tra chính xác giao cắt tam giác-tam giác kết hợp dò điểm trong khối đa diện (Ray Parity) giữa khối tán cây (`TAN`) và khối công trình (`CONG_TRINH`), phân loại thành **Tiếp xúc biên** (màu vàng) và **Giao nhau có phần thể tích chung** (màu đỏ), kèm điểm đánh dấu và tự động di chuyển camera tới vị trí giao nhau.
* **Phân hệ quản trị dữ liệu (CRUD):** Bảo vệ bằng cơ chế xác thực phiên ký HMAC (`HttpOnly` cookie), cho phép thêm, sửa, xóa cây xanh và công trình; mọi thao tác ghi đều chạy trong giao dịch `SAVEPOINT`, tự động cập nhật bảng topo SSM và cuộn lại (rollback) toàn bộ nếu vi phạm ràng buộc hình học.

---

## Hệ quy chiếu và mô hình dữ liệu SSM

### Quy ước hệ tọa độ

* **Hệ tọa độ GIS/SSM ($Oxyz$):** Hệ tọa độ Descartes cục bộ, đơn vị **mét ($\text{m}$)**, mặt sân tại cao độ $Z = 0$. Trục $+X$ hướng về phía đông (về phía tòa C), trục $+Y$ hướng về phía bắc và trục $+Z$ hướng thẳng đứng lên trên.
* **Ánh xạ sang không gian hiển thị Three.js ($Y$-up):** Nhóm hình học SSM được xoay một góc $-\pi/2$ quanh trục $X$ (`SSM_ROTATION_X = -Math.PI / 2`), chuyển đổi $(X, Y, Z)$<sub>SSM</sub> $\rightarrow$ $(X, Z, -Y)$<sub>Three.js</sub>. Mô hình nền `map.glb` được căn chỉnh thông qua 2 điểm mốc mặt bằng tại mép tòa B `(-5, 30)` m và tòa C `(74, 30)` m (`SCALE_Z = 36`) để đồng bộ tuyệt đối với hệ SSM.

### Lược đồ 6 bảng quan hệ SSM ('src/db/schema.sql')

| Bảng | Khóa chính | Khóa ngoại | Mô tả vai trò và ràng buộc chính |
| :--- | :--- | :--- | :--- |
| `NODE` | `IDN` | - | Lưu tọa độ đỉnh không gian 3D `(X, Y, Z)` theo đơn vị mét. |
| `CONG_TRINH` | `MaCongTrinh` | - | Lưu mã và tên công trình lân cận (`CT001` - tòa B, `CT002` - tòa C, hoặc công trình thêm mới). |
| `CAY_XANH` | `MaCay` | `IDNGoc` $\rightarrow$ `NODE(IDN)` | Lưu thuộc tính hình thái (`ChieuCao > 0`, `0 <= CaoDayTan < ChieuCao`, `DuongKinhThan > 0`, `BanKinhTan > 0`), loài cây và tình trạng sinh trưởng. |
| `BODY` | `IDB` | `MaCay` $\rightarrow$ `CAY_XANH`, `MaCongTrinh` $\rightarrow$ `CONG_TRINH` | Đại diện khối đặc 3D (`THAN`, `TAN` cho cây xanh; `CONG_TRINH` cho công trình). Ràng buộc duy nhất mỗi loại khối trên từng đối tượng. |
| `FACE` | `IDF` | `IDB` $\rightarrow$ `BODY(IDB)` | Lưu mặt tam giác thuộc `BODY` cùng thuộc tính `Huong` $\in \{1, -1\}$ quy định chiều pháp tuyến ngoài. |
| `FACE_NODE` | `(IDF, IDN)` | `IDF` $\rightarrow$ `FACE`, `IDN` $\rightarrow$ `NODE` | Gắn kết đúng 3 đỉnh cho mỗi mặt tam giác theo thứ tự `ThuTu` $\in \{1, 2, 3\}$. |

Mọi khối `BODY` trước và sau khi ghi vào CSDL đều được kiểm định toàn vẹn hình học (`src/geometry/validate.js`): mỗi mặt gồm 3 đỉnh không thẳng hàng, biên khối khép kín (mỗi cạnh có hướng xuất hiện đúng 1 lần theo mỗi chiều ngược nhau), thỏa đặc trưng Euler $V - E + F = 2$ và có thể tích có dấu $V > 0$.

---

## Cấu trúc thư mục dự án

```text
IE402/
├── data/
│   └── ie402.sqlite             # Cơ sở dữ liệu SQLite (tạo tự động khi chạy db:setup)
├── public/
│   ├── index.html               # Giao diện web chính (người dùng và quản trị)
│   ├── assets/
│   │   ├── map.glb              # Mô hình 3D khuôn viên UIT
│   │   └── uit-logo.png         # Biểu trưng Trường ĐH Công nghệ Thông tin
│   ├── css/
│   │   └── app.css              # Định dạng giao diện người dùng
│   └── js/
│       ├── main.js              # Điều phối giao diện, tra cứu và gọi API phân tích
│       ├── viewer.js            # Trình xem 3D Three.js, camera, raycasting và tách mesh map.glb
│       ├── ssm-mesh.js          # Dựng BufferGeometry từ topo SSM, lớp ranh giới và che phủ
│       └── admin.js             # Xử lý giao diện CRUD quản trị trên trình duyệt
└── src/
    ├── analysis/
    │   ├── coverage.js          # Phân tích độ che phủ tán cây 2D (@turf/turf + Shoelace)
    │   ├── coverage.test.js     # Kiểm thử đơn vị cho phân tích che phủ
    │   ├── intersect3d.js       # Kiểm tra giao nhau 3D tán cây - công trình (AABB + tam giác + Ray Parity)
    │   └── intersect3d.test.js  # Kiểm thử đơn vị cho giao nhau 3D
    ├── data/
    │   ├── map-cay.js           # Xuất dữ liệu cây xanh và các cặp giao kiểm thử từ map.glb
    │   └── seed-data.js         # Xuất dữ liệu công trình (Tòa B, Tòa C) và ranh giới RG-BC
    ├── db/
    │   ├── schema.sql           # Lược đồ 6 bảng quan hệ SSM
    │   ├── connection.js        # Quản lý kết nối SQLite (node:sqlite)
    │   ├── migrate.js           # Khởi tạo / tạo lại lược đồ CSDL
    │   ├── seed.js              # Nạp dữ liệu trích xuất từ map.glb vào CSDL
    │   ├── setup.js             # Chạy gộp migrate và seed
    │   ├── read-ssm.js          # Truy vấn đọc bản ghi SSM
    │   ├── load-geometry.js     # Cầu nối bản ghi SSM sang Three.js BufferGeometry
    │   ├── repository.js        # Giao dịch CRUD và kiểm định topo khi ghi
    │   └── verify.js            # Bộ kiểm thử toàn vẹn CSDL và ràng buộc SQL/SSM
    ├── geometry/
    │   ├── math.js              # Phép toán vector 3D và quy ước hướng mặt (Huong)
    │   ├── polygon2d.js         # Hình học đa giác phẳng 2D (diện tích Shoelace, pointInRing)
    │   ├── generator.js         # Bộ sinh khối 3D tham số (THAN, TAN, CONG_TRINH)
    │   ├── generator.test.js    # Kiểm thử bộ sinh hình học
    │   ├── buffer-geometry.js   # Chuyển đổi bản ghi SSM sang BufferGeometry
    │   ├── relations.js         # Quan hệ hình học ellipsoid và hộp chữ nhật
    │   ├── validate.js          # Kiểm tra biên khép kín, đặc trưng Euler và thể tích dương
    │   └── index.js             # Điểm xuất tập trung của module geometry
    ├── scene/
    │   ├── campus-align.js      # Căn chỉnh hệ tọa độ map.glb với hệ mét Oxyz
    │   ├── map-trees.js         # Gom cụm tam giác (Union-Find) và đo kích thước cây từ map.glb
    │   ├── map-trees.test.js    # Kiểm thử tách cây từ map.glb
    │   ├── map-buildings.js     # Trích xuất tòa B, tòa C và ranh giới nghiên cứu từ map.glb
    │   ├── inspect-map-glb.js   # Công cụ dòng lệnh khảo sát thông số trích xuất từ map.glb
    │   └── orientation.test.js  # Kiểm thử hướng trục Z-up / Y-up và góc nhìn camera
    └── server/
        ├── index.js             # HTTP server phục vụ tệp tĩnh và REST API
        ├── scene-data.js        # Đóng gói dữ liệu cảnh 3D từ CSDL và map.glb
        ├── scene-data.test.js   # Kiểm thử API /api/scene
        ├── auth.js              # Xác thực phiên quản trị ký HMAC
        ├── admin.js             # Xử lý nghiệp vụ và kiểm tra hợp lệ dữ liệu quản trị
        └── admin.test.js        # Kiểm thử phân quyền và CRUD quản trị
```

---

## Cài đặt và Khởi chạy

### Yêu cầu môi trường

* **Node.js** phiên bản `>= 22.5` (sử dụng module tích hợp sẵn `node:sqlite` - `DatabaseSync`).
* Các gói phụ thuộc chính: `three`, `@turf/turf`.

### Các bước thực hiện

1. **Cài đặt thư viện phụ thuộc:**
   ```bash
   npm install
   ```

2. **Khởi tạo cơ sở dữ liệu và nạp dữ liệu từ 'map.glb':**
   ```bash
   npm run db:setup
   ```
   Lệnh này chạy lần lượt `migrate.js` để tạo 6 bảng SSM tại `data/ie402.sqlite` và `seed.js` để trích xuất cây xanh, tòa B, tòa C từ `public/assets/map.glb` vào CSDL.

3. **Khởi động máy chủ ứng dụng:**
   ```bash
   npm start
   ```
   Mở trình duyệt tại địa chỉ **'http://localhost:4173'** (có thể đổi cổng qua biến môi trường `PORT`).

### Tài khoản quản trị mặc định

* **Tài khoản:** `admin`
* **Mật khẩu:** `admin123`
* Có thể tùy chỉnh thông qua các biến môi trường `ADMIN_USER`, `ADMIN_PASSWORD` và `SESSION_SECRET`.

---

## Kiểm thử và Công cụ dòng lệnh

* **Chạy toàn bộ bộ kiểm thử tự động** (kiểm tra ràng buộc SQL, toàn vẹn topo SSM, hướng trục 3D, phân tích che phủ 2D, giao nhau 3D và phân quyền REST API):
  ```bash
  npm test
  ```
* **Khảo sát nhanh số liệu trích xuất từ 'map.glb':**
  ```bash
  npm run map:inspect
  ```
* **Chạy riêng từng bước khởi tạo CSDL:**
  ```bash
  npm run db:migrate   # Tạo lại lược đồ 6 bảng SSM
  npm run db:seed      # Nạp lại dữ liệu mẫu từ map.glb
  ```

---

## Danh sách REST API

| Phương thức | Đường dẫn | Quyền truy cập | Mô tả |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/scene` | Công khai | Trả về toàn bộ dữ liệu cây xanh, công trình, bản ghi topo SSM (`NODE`, `FACE`, `FACE_NODE`), vùng nghiên cứu và thông số căn chỉnh `map.glb`. |
| `GET` | `/api/analysis/coverage` | Công khai | Tính toán diện tích khu vực, diện tích che phủ, diện tích chồng lặp, tỷ lệ che phủ (%) và trả về GeoJSON vùng che phủ/chồng lặp. |
| `GET` | `/api/analysis/intersections` | Công khai | Phân tích giao nhau 3D giữa các khối tán (`TAN`) và khối công trình (`CONG_TRINH`), trả về danh sách cặp tiếp xúc biên hoặc giao thể tích kèm tọa độ tâm va chạm. |
| `GET` | `/api/auth/me` | Công khai | Kiểm tra trạng thái đăng nhập phiên quản trị hiện tại. |
| `POST` | `/api/auth/login` | Công khai | Đăng nhập quản trị và cấp cookie phiên ký HMAC (`ie402_session`). |
| `POST` | `/api/auth/logout` | Công khai | Đăng xuất và xóa cookie phiên quản trị. |
| `POST` | `/api/admin/trees` | Quản trị | Thêm mới cây xanh và sinh khối SSM (`THAN`, `TAN`) trong một giao dịch. |
| `PUT` | `/api/admin/trees/:maCay` | Quản trị | Cập nhật thông tin cây xanh; tự động dựng lại topo SSM nếu thay đổi tọa độ gốc hoặc kích thước. |
| `DELETE` | `/api/admin/trees/:maCay` | Quản trị | Xóa cây xanh, các khối SSM liên quan và dọn dẹp các `NODE` không còn tham chiếu. |
| `POST` | `/api/admin/buildings` | Quản trị | Thêm mới công trình (hộp chữ nhật 12 `FACE`). |
| `PUT` | `/api/admin/buildings/:maCongTrinh` | Quản trị | Cập nhật tên hoặc kích thước, tọa độ tâm công trình. |
| `DELETE` | `/api/admin/buildings/:maCongTrinh` | Quản trị | Xóa công trình, khối `CONG_TRINH` và các `NODE` mồ côi. |
````[cite: 21, 22, 23, 25, 27, 29, 32, 35, 37, 39, 40, 41, 42, 46, 47, 52, 54, 56, 57, 61, 63, 64, 65, 66]
