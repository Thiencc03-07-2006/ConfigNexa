# Architecture Decision Records (ADRs)

Thư mục này lưu các quyết định kiến trúc đã được phê duyệt và danh sách quyết định còn mở (**Open Decisions**).

## ADR đã phê duyệt

- [ADR-0001: Foundation Decisions](ADR-0001-foundation-decisions.md) — Chỉ ghi nhận các quyết định `D1`–`D8`, Git và chính sách `.agents/` / Superpowers / Stitch MCP đã duyệt cho Foundation Bootstrap.

## Open Decisions (`OPEN` — chưa được quyết định)

> Các mục dưới đây tuyệt đối không được tự ý biến thành quyết định khi chưa có phê duyệt của chủ dự án.

| Mã | Chủ đề | Câu hỏi cần chốt | Trạng thái |
|---|---|---|---|
| **OD-1** | Project Key distribution | Server có được lưu/chuyển tiếp key envelope đã wrap mà server không giải mã được không? Nếu không, Web/CLI phân phối khóa cho thành viên bằng kênh nào? | `OPEN` |
| **OD-2** | Browser key lifetime | Giữ Project Key trong phiên trình duyệt bằng memory, `CryptoKey` non-extractable hay cơ chế nào? Xử lý reload/tab/session ra sao? | `OPEN` |
| **OD-3** | Web session token | Dùng `HttpOnly` `Secure` cookie hay giữ token trong memory? Hệ quả với CSRF, CORS, CSP, same-origin và reverse proxy? | `OPEN` |
| **OD-4** | Ciphertext contract | Định dạng ciphertext có version, encoding, AAD fields, Authentication Tag và phạm vi metadata server được lưu là gì? | `OPEN` |
| **OD-5** | Key recovery / rotation | Xử lý mất Project Key, thêm/gỡ thành viên, rotation và giới hạn thu hồi plaintext đã được giải mã như thế nào? | `OPEN` |
