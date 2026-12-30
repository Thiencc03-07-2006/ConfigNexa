# ADR-0002 — Lưu giữ và phân phối khóa (OD-1)

- **Trạng thái** — ACCEPTED
- **Ngày phê duyệt** — 2026-12-30
- **Phạm vi** — Quyết định kiến trúc và bất biến bảo mật cho F02–F07, F10–F11, F22. Chưa triển khai.

## Bối cảnh

Một developer cần dùng cùng tài khoản trên Web và CLI, kể cả khi chuyển thiết bị. Thành viên được đọc DEV có thể không được đọc PROD. Một khóa giải mã nội dung dùng chung cho cả Project sẽ không giữ được ranh giới đó.

## Quyết định

Project quản lý tổ chức, membership, ownership, chính sách phân quyền và phân công recovery. Mỗi Environment có **Environment Key 256-bit độc lập do client tạo**, quyền đọc và ghi hiệu lực riêng, vòng đời khóa, quyền lịch sử và phạm vi phục hồi riêng. Không dùng khóa giải mã nội dung chung toàn Project.

Client mã hóa và giải mã secret. Backend được lưu và chuyển tiếp bản sao lưu khóa cá nhân đã mã hóa (encrypted personal-key backup) và Environment Key đã wrap cho đúng người nhận. Backend được lưu public key đã duyệt, dữ liệu recovery đã mã hóa cần thiết và [metadata tối thiểu](ADR-0005-ciphertext-and-metadata-contract.md). Khi tạo Environment, phải xác định quyền và phạm vi phục hồi trước khi sử dụng dữ liệu nhạy cảm. Thành viên Project không mặc nhiên nhận quyền giải mã.

### Danh tính và nhiều thiết bị

Xác thực tài khoản, mở Vault và xác lập danh tính mật mã là ba trách nhiệm riêng. Vault Passphrase độc lập với Account Password. Backup cho phép khôi phục khóa cá nhân. Đồng bộ đưa bản cập nhật đến thiết bị. Client phải kiểm tra tính hiện hành của backup và danh tính mật mã trước khi tin dùng. Đăng nhập trên thiết bị mới không tự mở Vault.

| Sự kiện | Xử lý bắt buộc |
|---|---|
| Đổi Vault Passphrase thông thường | Có thể giữ personal-key identity nếu không nghi ngờ lộ khóa. Việc đổi passphrase không bảo đảm vô hiệu hóa backup cũ hoặc bản sao đã lấy. |
| Quên Vault Passphrase hoặc backup không dùng được | Phục hồi có kiểm soát hoặc đăng ký lại danh tính. Danh tính mới không tự thừa hưởng quyền truy cập đã được xác minh. Owner có thẩm quyền có thể phải cấp lại các Environment Key đã wrap. |
| Reset Account Password | Chỉ xử lý credential theo [ADR-0004](ADR-0004-web-session-and-cli-pat.md). Không tự phục hồi Vault hoặc xác lập độ tin cậy cho danh tính mới. |
| Nghi lộ khóa cá nhân | Đánh giá thay danh tính mật mã và toàn bộ phạm vi đã cấp khóa. Áp dụng nghĩa vụ thu hồi và bảo vệ dữ liệu mới theo [ADR-0006](ADR-0006-recovery-rotation-and-revocation.md). |

## Bất biến bảo mật

- Backend không nhận khóa giải mã dạng rõ, Vault Passphrase hoặc plaintext secret. Backend không được nắm đủ dữ liệu khóa để tự giải mã dữ liệu được bảo vệ.
- Trong MVP, chỉ Owner có thẩm quyền trong phạm vi liên quan mới được chia sẻ khóa đặc quyền. Phải xác minh liên kết giữa danh tính và khóa công khai, thẩm quyền thay đổi, phạm vi cấp và trạng thái hiệu lực.
- Phải chặn thao tác đặc quyền liên quan khi recipient key hoặc recovery public key thay đổi bất ngờ và chưa được xác minh.
- Bản sao lưu mã hóa bị lộ vẫn tạo rủi ro cho khóa cá nhân được bảo vệ bằng passphrase. Client hoặc mã phân phối tới client bị xâm nhập có thể làm lộ dữ liệu khi sử dụng. Backend quan sát được metadata đã duyệt. Không cam kết zero-knowledge tuyệt đối.

## Phương án đã cân nhắc và hệ quả

Không lưu encrypted personal-key backup trên server sẽ giảm dữ liệu cần bảo vệ tại đó nhưng tăng phụ thuộc vào việc chuyển dữ liệu khóa giữa thiết bị. Phương án được chọn hỗ trợ đổi thiết bị thuận tiện hơn và đòi hỏi kiểm soát đồng bộ, bản sao cũ, thay danh tính mật mã và recovery. Tách Environment làm tăng số lần cấp và quản lý khóa khi membership thay đổi.

## Phạm vi MVP và phần còn mở

MVP cần hỗ trợ [mở Vault trên Web và CLI](ADR-0003-browser-and-cli-key-lifecycle.md) và cấp khóa theo Environment. Chưa chọn cơ chế wrap, giao thức xác minh người nhận, KDF, tham số, cách đồng bộ hay thời hạn giữ backup. Không tự thiết kế thuật toán hoặc giao thức mật mã.

## Kiểm chứng cần thực hiện

TV-02 sẽ so sánh PBKDF2 và Argon2id trên Web Crypto, các thư viện trình duyệt phù hợp và Node.js 26. Kiểm tra CSP hiện hành của `nginx.conf`, tương thích Web/CLI, tài nguyên, độ trễ mở Vault và migration. Cấm tự hạ cấp hoặc nới CSP khi chưa được duyệt. Cần kiểm chứng thiết bị mới, backup cũ/hỏng, thay danh tính mật mã và từ chối cấp khóa khi chưa xác lập được độ tin cậy.
