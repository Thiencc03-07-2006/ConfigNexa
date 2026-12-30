# ADR-0005 — Hợp đồng ciphertext và metadata (OD-4)

- **Trạng thái** — ACCEPTED
- **Ngày phê duyệt** — 2026-12-30
- **Phạm vi** — Hợp đồng kiến trúc tối thiểu cho F06–F09, F11–F14 và F17. Chưa triển khai.

## Bối cảnh

Web và CLI cần đọc được dữ liệu của nhau, nhận biết nhầm tài nguyên và bảo toàn lịch sử khi nhiều client cùng ghi. Yêu cầu sản phẩm trực tiếp về AES-256-GCM đến từ **F06**, được Owner xác nhận. [Security baseline](../security-baseline.md) ban đầu nêu định hướng thuật toán và cấm tự thiết kế thuật toán hoặc giao thức mật mã. Lệnh cấm này tiếp tục áp dụng.

## Quyết định và bất biến bảo mật

- Dùng **AES-256-GCM** với [Environment Key 256-bit độc lập](ADR-0002-key-custody-and-distribution.md), IV 96-bit mới cho mỗi lần mã hóa và Authentication Tag 128-bit. IV phải duy nhất trên **mọi client ghi bằng cùng khóa**.
- Envelope JSON UTF-8 có version. **Base64url không padding** là encoding duy nhất cho dữ liệu nhị phân. Web và CLI phải diễn giải nhất quán và tạo biểu diễn tương thích hai chiều.
- Authenticated context (AAD) bắt buộc gồm **đúng bảy trường** — `project_id`, `environment_id`, `secret_id`, `key_name`, `secret_revision`, `key_version`, `format_version`. Client phải xác định được context trước khi mã hóa và vẫn phát hiện được xung đột ghi đồng thời.
- Từ chối biểu diễn sai hoặc mơ hồ, version hay encoding không hỗ trợ và dữ liệu không xác thực được. Không tự hạ cấp hoặc trả plaintext khi xác thực thất bại.
- Mã hóa có xác thực không thay thế authorization, kiểm tra định danh, độ mới của revision, chống replay ở tầng ứng dụng, optimistic concurrency hoặc tính toàn vẹn audit.

### Tên và định danh

Tên biến dùng identifier tương thích ASCII. Giữ nguyên chữ hoa/thường đã duyệt của `key_name` trong AAD. Tên đang hoạt động trong cùng Environment phải duy nhất khi so sánh không phân biệt hoa/thường, độc lập locale. Import phải chỉ rõ xung đột, không tự chuẩn hóa hoặc gộp. Giá trị secret hỗ trợ Unicode.

`secret_id` bất biến. Xóa rồi tạo lại cùng tên sinh định danh mới, không trộn lịch sử. MVP không đổi tên tại chỗ. Restore và rollback phải phát hiện trùng tên đang hoạt động kể cả khác biệt hoa/thường. Không ghi đè tài nguyên khác.

### Phạm vi metadata

Backend chỉ lưu phần cần thiết trong các nhóm đã duyệt sau đây.

| Nhóm | Phạm vi |
|---|---|
| Tài nguyên | Định danh của Project, Environment và secret, `key_name` đã duyệt, thông tin version |
| Quyền | Membership, authorization và phân công Recovery Authority |
| Khóa | Metadata của encrypted personal-key backup, Environment Key đã wrap, public key và recovery được duyệt, trạng thái bảo vệ và vòng đời khóa |
| Truy vết | Timestamp và định danh actor cần thiết, metadata sự kiện audit đã duyệt |

Phải kiểm tra quyền hiện hành với `key_name`. Không đưa tên vào resource URL, log ứng dụng mặc định, audit log, telemetry hoặc phản hồi lỗi. Quyền lưu bền không cấp quyền ghi log. Audit chỉ ghi metadata cần thiết như actor, hành động, đối tượng, thời gian và nguồn Web/CLI. Cấm plaintext secret, ciphertext payload của secret, raw token, khóa dạng rõ và Vault Passphrase.

### Lịch sử, rollback và độ mới

Định danh tài nguyên, revision của secret, version của khóa và version định dạng là bốn khái niệm độc lập. Mỗi lần ghi tạo revision bất biến. F12 giữ optimistic locking và báo conflict `409`. Backend kiểm tra quyền lịch sử riêng theo Environment ngay lúc truy xuất. Quyền đọc hiện tại phải đủ để đọc trọn trạng thái hiện hành hợp lệ, kể cả khi các giá trị dùng nhiều phiên bản khóa.

Rollback cần client đã mở khóa, quyền lịch sử và quyền ghi hiện hành. Giữ nguyên revision nguồn, tạo revision mới theo protection policy hợp lệ **khi ghi thành công**. Phát hiện tài nguyên hoặc trạng thái bảo vệ lỗi thời. Hai phiên bản khóa có thể cách nhau nhiều thế hệ. Giữ lịch sử và bảo đảm khả năng phục hồi cần thiết, kể cả khi phục hồi biến đã xóa. Sau khi restore backup phải đối soát theo [ADR-0006](ADR-0006-recovery-rotation-and-revocation.md) trước khi tin trạng thái cũ.

## Phương án đã cân nhắc và hệ quả

Cho phép nhiều encoding làm tăng nguy cơ diễn giải khác nhau. Dùng tên làm định danh gây nhầm lịch sử khi tái sử dụng tên. Một encoding và định danh bất biến đơn giản hóa kiểm tra chéo nhưng đòi hỏi client thống nhất context trước khi ghi. Backend thấy metadata tối thiểu phục vụ phân quyền, liệt kê và kiểm tra xung đột.

## MVP, phần còn mở và kiểm chứng

MVP áp dụng hợp đồng này cho Web/CLI, gồm import, versioning và rollback. Chưa chốt wire schema, serialization theo byte, payload API, schema lưu trữ, cách so sánh trong database hay test vector cụ thể. Cần kiểm chứng liên thông hai chiều, lỗi xác thực, dữ liệu không hỗ trợ, trùng tên, nhiều client cùng ghi, trạng thái lỗi thời và rollback qua nhiều thế hệ khóa. Xem thêm [vòng đời client](ADR-0003-browser-and-cli-key-lifecycle.md) và [kiểm soát quyền](ADR-0004-web-session-and-cli-pat.md).
