# Architecture Decision Records (ADRs)

Chỉ Owner phê duyệt quyết định kiến trúc. Đề xuất, phương án kỹ thuật và kết quả thử nghiệm không tự trở thành quyết định. Mỗi ADR giữ bối cảnh tại thời điểm phê duyệt.

## Quyết định được phê duyệt

[ADR-0001 — Foundation Decisions](ADR-0001-foundation-decisions.md) ghi lại Foundation ngày 2026-12-16. Trạng thái mở của các OD, ghi chú kế hoạch T21 và cấu hình CSRF tạm thời trong ADR đó thuộc bối cảnh lịch sử.

Ngày **2026-12-30**, Owner phê duyệt cả năm quyết định dưới đây. Các ADR tương ứng có trạng thái **ACCEPTED** ở cấp kiến trúc. Điều kiện chốt OD trước thiết kế/triển khai F01–F07 trong [Security Baseline](../security-baseline.md) đã được đáp ứng. Chưa cấp quyền triển khai hoặc xác nhận tính đúng đắn khi chạy.

| Mã | Quyết định của Owner | ADR | Trạng thái |
|---|---|---|---|
| OD-1 | Khóa nội dung độc lập theo Environment, custody mã hóa và xác minh danh tính người nhận | [ADR-0002](ADR-0002-key-custody-and-distribution.md) | APPROVED |
| OD-2 | Vault theo tab, truy cập khóa khi cần, `CryptoKey` non-extractable bắt buộc cho thao tác thường, CLI mở khóa riêng | [ADR-0003](ADR-0003-browser-and-cli-key-lifecycle.md) | APPROVED |
| OD-3 | Web Session trong PostgreSQL, CSRF, CLI PAT riêng và chính sách thu hồi | [ADR-0004](ADR-0004-web-session-and-cli-pat.md) | APPROVED |
| OD-4 | Ciphertext có version, AAD, metadata tối thiểu, định danh và rollback | [ADR-0005](ADR-0005-ciphertext-and-metadata-contract.md) | APPROVED |
| OD-5 | Bảo vệ dữ liệu mới, thu hồi khẩn cấp, recovery theo Environment và phạm vi Recovery Kit | [ADR-0006](ADR-0006-recovery-rotation-and-revocation.md) | APPROVED |

## Kiểm chứng và lựa chọn triển khai còn chờ

- **TV-01** — So sánh tùy biến Spring Session JDBC qua public API với `SessionRepository` riêng có phạm vi hẹp theo ADR-0004. Chưa chọn giải pháp lưu phiên.
- **TV-02** — Kiểm chứng KDF, CSP, Web/CLI và chi phí mở Vault theo ADR-0002. Chưa chọn KDF hoặc tham số.
- Cả hai chưa thực hiện và cần cấp quyền riêng. Chỉ xem xét triển khai F01 sau kiểm chứng và khi Owner cho phép. Các spike `S1`–`S5` vẫn **OPEN**, chưa thực hiện. Không tự ánh xạ các TV sang mã spike.

## Câu hỏi còn mở và phạm vi hoãn

`OQ-3` đến `OQ-18` vẫn **OPEN**. Phần kiến trúc đã duyệt ràng buộc thiết kế sau này nhưng chưa đóng các câu hỏi chi tiết.

| Mã | Phần cần xác định |
|---|---|
| OQ-3–OQ-6 | Ma trận RBAC và PROD, xác minh email/reset/invite, yêu cầu phi chức năng, rate limit |
| OQ-7–OQ-10 | Thứ tự migration, phạm vi UI, thời điểm tổ chức mã dùng chung, quản lý khóa CLI |
| OQ-11–OQ-13 | Transaction và optimistic locking, lưu PAT cục bộ, xác minh PAT khi CLI login |
| OQ-14 | Chuyển đổi định danh kỹ thuật `envsync*` sang `confignexa*`. Giữ nguyên định danh hiện tại. `secret_id` bất biến thuộc OD-4. |
| OQ-15 | Lưu giữ và tính bất biến của audit |
| OQ-16 | Nơi lưu và cơ chế lưu bền Configuration Contract, cần chốt **trước persistence của F15** |
| OQ-17–OQ-18 | Phỏng vấn người dùng, chi tiết AAD và rollback trong giới hạn OD-4 |

Phần parser đang hoãn. Machine identity và CI không giám sát thuộc F18/F19 (P1). Tự động hóa rotation và recovery nâng cao thuộc F22 (P1). MVP vẫn phải bảo vệ dữ liệu tương lai và bảo đảm recovery theo ADR-0006.
