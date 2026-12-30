# ADR-0003 — Vòng đời khóa trên trình duyệt và CLI (OD-2)

- **Trạng thái** — ACCEPTED
- **Ngày phê duyệt** — 2026-12-30
- **Phạm vi** — Quyết định kiến trúc và bất biến bảo mật cho F06, F09–F11, F16–F19. Chưa triển khai.

## Bối cảnh

Developer chuyển giữa nhiều Project và Environment trong ngày. [Authentication](ADR-0004-web-session-and-cli-pat.md) xác định người dùng, authorization xác định thao tác được phép, còn Vault unlock cho phép client dùng khóa. Phiên đăng nhập hợp lệ không đồng nghĩa Vault đã mở.

## Quyết định cho trình duyệt

Mỗi tab yêu cầu **mở Vault chủ động, độc lập**. Đăng nhập, reload, tab mới và khởi động lại trình duyệt đều không tự mở Vault. Sau khi mở, người dùng chuyển Project hoặc Environment trong cùng tab mà không phải nhập lại Vault Passphrase khi thời hạn còn hiệu lực. Chỉ truy cập khóa Environment lúc cần và khi quyền hiện hành cho phép (Lazy Environment Access).

| Sự kiện | Hành vi |
|---|---|
| Xem metadata được phép | Không ép mở Vault. Duyệt metadata, polling, analytics và hoạt động nền không tự gia hạn Vault. |
| Reveal, Copy hoặc thao tác cần khóa | Kiểm tra lại quyền và điều kiện mở trước khi dùng khóa. Giá trị mặc định bị che. Reveal và Copy cần hành động chủ đích. |
| Khóa thủ công, hết idle timeout hoặc absolute timeout | Vô hiệu hóa khả năng dùng khóa và dọn trạng thái nhạy cảm. Hoạt động không vượt được giới hạn tuyệt đối. |
| Hết phiên, logout, thu hồi từ xa hoặc đổi quyền | Khi nhận biết sự kiện, client xóa hoặc vô hiệu hóa trạng thái nhạy cảm bị ảnh hưởng. Backend thu hồi quyền ngay cả khi client chưa nhận biết. |
| Tab nền, tab bị đóng băng, khôi phục từ BFCache | Kiểm tra lại thời hạn, phiên và quyền khi tiếp tục và trước khi dùng khóa. Không dựa riêng vào timer JavaScript chạy nền. |

## Bất biến bảo mật

- Chỉ giữ trạng thái khóa nhạy cảm của ứng dụng trong bộ nhớ. Không chuyển khóa dạng rõ hoặc khả năng dùng khóa giữa các tab. Không lưu khóa dạng rõ, Vault Passphrase hay plaintext secret trong `localStorage`, `sessionStorage` hoặc `IndexedDB`.
- Mã hóa và giải mã thông thường trên trình duyệt **bắt buộc (MUST) dùng `CryptoKey` non-extractable**. XSS vẫn có thể lợi dụng khả năng đang mở. Không hứa xóa vật lý bộ nhớ vượt khả năng nền tảng.
- Chưa phê duyệt temporary extractability làm cơ chế mặc định. Ngoại lệ quản lý khóa đặc quyền cần nhu cầu cụ thể được hỗ trợ, đúng thẩm quyền, thao tác chủ đích, xác thực lại phù hợp, thời hạn giới hạn, cleanup và phê duyệt riêng trước tích hợp.

## CLI và phạm vi MVP

PAT xác thực API, không phải khóa giải mã. CLI mở khóa tương tác và giải mã cục bộ theo [ADR-0002](ADR-0002-key-custody-and-distribution.md). Luôn duy trì phương án tương tác. Khi logout cục bộ, xóa credential được lưu và khóa khả năng sử dụng khóa tại máy. Phân biệt với thu hồi PAT tại server.

`envsync doctor` (F16) chạy không tương tác khi đã đủ đầu vào cục bộ, tự thân việc validation không đòi mở Vault. Machine identity cho truy cập mật mã không giám sát thuộc F18/F19 (P1).

## Phương án đã cân nhắc và hệ quả

Nhập lại passphrase mỗi lần chuyển Project gây gián đoạn công việc. Mở trước mọi Environment làm tăng số khóa có thể dùng và bộ nhớ cần giữ. Truy cập theo nhu cầu giảm hai chi phí này nhưng đòi hỏi kiểm tra lại quyền, thời hạn và trạng thái của từng tab.

## Phần còn mở và kiểm chứng cần thực hiện

- Chưa chốt thời lượng, cơ chế thao tác đặc quyền hay cách lưu credential CLI. Kiểm chứng vòng đời tab thật, BFCache, thu hồi từ xa, clipboard bất đồng bộ và TV-02 trước khi dựa vào khả năng tương thích client.
- Phiên mở khóa cục bộ ngắn hạn là tùy chọn. Chỉ được bật agent sau khi kiểm chứng ranh giới OS user và login session, quyền IPC và ACL, idle/absolute timeout, khóa thủ công, logout, crash, sleep và resume. Cùng tài khoản hệ điều hành không bảo đảm cách ly giữa các process.
- Kiểm tra PowerShell và Git Bash, quyền tệp, backup dở dang và symlink trước khi ghi secret thật. POSIX mode `0o600` không chứng minh NTFS ACL đã đủ chặt.
