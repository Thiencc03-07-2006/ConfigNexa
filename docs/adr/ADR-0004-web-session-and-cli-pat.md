# ADR-0004 — Web Session và CLI PAT (OD-3)

- **Trạng thái** — ACCEPTED
- **Ngày phê duyệt** — 2026-12-30
- **Phạm vi** — Quyết định kiến trúc và bất biến bảo mật cho F01–F05, F09–F11, F14. Chưa triển khai.

## Bối cảnh

[ADR-0001, D3](ADR-0001-foundation-decisions.md) áp dụng stateless và tạm tắt CSRF cho Foundation chỉ công khai ba GET health. Việc xem xét lại CSRF khi chốt OD-3 đã dẫn tới các yêu cầu dưới đây. Foundation hiện chưa có Web Session nghiệp vụ, CSRF cho luồng đăng nhập hay quản lý PAT.

## Quyết định

Web dùng phiên do server quản lý, lưu trong PostgreSQL và cookie `Secure`, `HttpOnly`. CLI dùng Personal Access Token (PAT) riêng qua `Authorization: Bearer`. Spring Security tách hai kênh bằng hai `SecurityFilterChain`. Chi tiết cấu hình và phân tuyến còn phải kiểm chứng. Từ chối mặc định yêu cầu được bảo vệ không khớp quy tắc.

Hai kênh quy về cùng mô hình Principal trước khi gọi nghiệp vụ. Service kiểm tra quyền **hiện hành** theo Project, Environment và thao tác. Không dựa duy nhất vào membership cache hoặc role trong session. Xác thực không tự [mở Vault](ADR-0003-browser-and-cli-key-lifecycle.md).

## Bất biến bảo mật

- Chống session fixation. Đổi Session ID sau xác thực thành công và khi thay đổi đặc quyền liên quan. Áp dụng idle timeout, absolute timeout, invalidation và dọn phiên hết hạn. Kiểm soát lượng ghi last-access vào PostgreSQL mà vẫn bảo đảm timeout và thu hồi.
- Chỉ lưu bền hash của Session ID. Cấm raw Session ID trong thuộc tính phiên, authentication details đã serialize, log và mọi biểu diễn lưu bền khác.
- Bảo vệ CSRF cho login, logout và thao tác thay đổi trạng thái xác thực bằng cookie. Xử lý vòng đời CSRF khi đăng nhập và đăng xuất. Đánh giá SameSite, Origin và Fetch Metadata khi phù hợp, same-origin qua reverse proxy, CORS, CSP và XSS. CLI không được vô tình kế thừa xác thực cookie.
- PAT có prefix nhận diện, scope giới hạn, ngày hết hạn và hiệu lực thu hồi tức thì. Chỉ hiển thị raw PAT mới tạo một lần. Backend chỉ lưu hash. Không ghi token ra log. Quyền hiệu lực không bao giờ vượt quyền hiện hành của người dùng.

## Thu hồi credential

| Sự kiện | Web Session | PAT cá nhân | Phạm vi khác |
|---|---|---|---|
| Đổi Account Password thông thường | Xác thực lại, đổi ID phiên hiện tại, thu hồi mọi phiên khác | Giữ mặc định, cho chọn thu hồi tất cả | Không tự mở Vault |
| Nghi tài khoản bị xâm nhập | Thu hồi tất cả phiên Web | Thu hồi tất cả PAT cá nhân | Không cho phép tùy chọn giữ PAT ghi đè xử lý sự cố |
| Reset mật khẩu hoặc khôi phục tài khoản | Thu hồi tất cả phiên Web | Thu hồi tất cả PAT cá nhân | Không tự phục hồi Vault hoặc mặc nhiên tin cậy danh tính mới |
| Vô hiệu hóa tài khoản | Vô hiệu hóa tất cả phiên Web | Thu hồi tất cả PAT cá nhân | Từ chối mọi truy cập được bảo vệ |
| Kích hoạt lại tài khoản | Phải xác thực mới, không phục hồi phiên đã thu hồi | Không tự phục hồi PAT | Không tự mở Vault |
| Đăng xuất mọi phiên Web | Thu hồi tất cả phiên Web | Giữ PAT cá nhân | Client dọn trạng thái khi nhận biết |
| Gỡ membership Project hoặc Environment | Thu hồi ngay quyền bị ảnh hưởng trên mọi phiên | Thu hồi ngay quyền đó trên mọi PAT | Bảo toàn quyền hợp lệ khác, áp dụng [ADR-0006](ADR-0006-recovery-rotation-and-revocation.md) |

Khôi phục credential không thay thế [khôi phục khóa](ADR-0002-key-custody-and-distribution.md). Backend phải ngăn request cũ khôi phục phiên hoặc quyền đã thu hồi.

## Phương án đã cân nhắc và hệ quả

JWT access/refresh từng được cân nhắc cho nhiều client. Với Modular Monolith cùng origin, Web Session tận dụng PostgreSQL hiện có và tập trung việc thu hồi ngay tại server. PAT đáp ứng vòng đời CLI độc lập. Cách này giảm số cơ chế quản lý token cho một người bảo trì nhưng tăng trách nhiệm lưu, dọn, xử lý đồng thời và giới hạn lượng ghi phiên. Lựa chọn phụ thuộc bối cảnh triển khai này.

## MVP, phần còn mở và kiểm chứng

MVP cần hai kênh xác thực, ma trận thu hồi và bảo vệ CSRF nêu trên. Chưa chọn CSRF repository, giá trị timeout hoặc giải pháp lưu phiên. Không dùng nguyên mặc định Spring Session JDBC làm phương án đã duyệt.

**TV-01** phải cung cấp bằng chứng trước triển khai F01 cho cả hai ứng viên còn mở.

- **Option B** — Tùy biến Spring Session JDBC qua public API được hỗ trợ.
- **Option C** — `SessionRepository` riêng có phạm vi hẹp, tích hợp qua abstraction chuẩn và `SessionRepositoryFilter`.

Kiểm chứng tính tương thích `HttpSession` và Spring Security, hash-only kể cả thuộc tính serialize, đổi ID, invalidation và revocation đồng thời, timeout, cleanup, vòng đời CSRF, lượng ghi last-access và khả năng bảo trì.
