# Security Baseline – ConfigNexa

> Phân biệt rõ **biện pháp đã thực thi trong Foundation** và **bất biến/rủi ro chỉ ghi nhận cho các phase sau**. Không tuyên bố đã giải quyết các rủi ro nghiệp vụ chưa triển khai.

## 1. Bất biến sản phẩm đã duyệt ngày 2026-12-30 (CHƯA TRIỂN KHAI)

### Khóa và dữ liệu phía client

- [OD-1](adr/ADR-0002-key-custody-and-distribution.md) quy định mỗi Environment có khóa nội dung 256-bit độc lập do client tạo. Project quản lý membership, chính sách và phân công recovery. Không tự cấp quyền giải mã khi tham gia Project hoặc tạo Environment. Phải xác định quyền và phạm vi phục hồi trước khi sử dụng dữ liệu nhạy cảm.
- Backend chỉ giữ ciphertext, backup khóa cá nhân đã mã hóa, Environment Key đã wrap, khóa công khai đã duyệt, dữ liệu phục hồi cần thiết đã mã hóa và metadata tối thiểu. Không nhận khóa giải mã dạng rõ, Vault Passphrase hoặc plaintext secret. Không được tự giải mã. Chỉ chuyển dữ liệu khóa cho đúng đối tượng có quyền. Chặn chia sẻ đặc quyền khi thay đổi public key người nhận hoặc recovery chưa được xác minh.
- Vault Passphrase độc lập Account Password. Reset tài khoản không tự khôi phục Vault hay xác lập độ tin cậy của danh tính mới. Phân biệt thay passphrase, quên passphrase, thay danh tính mật mã và nghi lộ khóa. Phải kiểm tra tính hiện hành của backup. Đổi passphrase không vô hiệu hóa chắc chắn bản sao cũ. Client bị xâm nhập và lộ backup vẫn gây rủi ro.
- [OD-2](adr/ADR-0003-browser-and-cli-key-lifecycle.md) yêu cầu mở Vault chủ động, độc lập từng tab, chỉ giữ trạng thái khóa nhạy cảm trong bộ nhớ, không chuyển khóa hoặc khả năng dùng khóa giữa tab. Không lưu khóa dạng rõ, Vault Passphrase hoặc plaintext secret trong `localStorage`, `sessionStorage` hay `IndexedDB`. Login, reload, tab mới và khởi động lại đều không tự mở Vault.
- Trình duyệt **bắt buộc dùng `CryptoKey` non-extractable** khi mã hóa và giải mã thông thường. Chưa cho phép mặc định ngoại lệ extractability. Chỉ lấy khóa khi cần và đủ quyền. Duyệt metadata và hoạt động nền không tự gia hạn Vault. Kiểm tra idle/absolute timeout, phiên và quyền trước thao tác nhạy cảm, kể cả sau freeze hoặc BFCache. Không chỉ dựa vào timer. Khóa thủ công, hết hạn, logout và thu hồi phải dẫn tới dọn hoặc vô hiệu hóa trạng thái liên quan khi client nhận biết.
- CLI mở khóa tương tác và giải mã cục bộ độc lập PAT. Agent tùy chọn phải qua kiểm chứng OS user, login session, IPC, ACL, timeout và cleanup theo OD-2. POSIX mode không chứng minh NTFS ACL.

### Xác thực và thu hồi credential

- [OD-3](adr/ADR-0004-web-session-and-cli-pat.md) tách hai `SecurityFilterChain` cho Web Session do server quản lý trong PostgreSQL (cookie `Secure`, `HttpOnly`) và CLI PAT Bearer. Dùng chung mô hình Principal, kiểm tra quyền hiện hành tại service, từ chối mặc định. Không chỉ dựa vào quyền lưu trong phiên.
- Chống fixation, đổi Session ID sau xác thực và thay đổi đặc quyền liên quan. Áp dụng idle/absolute timeout, invalidation, dọn phiên và kiểm soát ghi last-access. Bắt buộc CSRF cho login, logout và thao tác thay đổi trạng thái qua cookie. Đánh giá SameSite, Origin, Fetch Metadata, reverse proxy cùng origin, CORS, CSP và XSS.
- Backend chỉ lưu hash của Session ID, PAT và Service Token. Cấm raw Session ID trong thuộc tính, authentication details đã serialize, log hoặc dạng lưu bền khác. Không log token hoặc secret. PAT có prefix, scope, hạn dùng, hiển thị một lần, thu hồi ngay và không vượt quyền hiện tại.
- Đổi mật khẩu thông thường cần xác thực lại, đổi ID phiên hiện hành, thu hồi mọi phiên khác, giữ PAT mặc định và cho chọn thu hồi tất cả. Đăng xuất mọi phiên Web giữ PAT.
- Khi nghi tài khoản bị xâm nhập, reset mật khẩu, phục hồi tài khoản hoặc vô hiệu hóa tài khoản, **vô hiệu hóa tất cả phiên Web và thu hồi tất cả PAT cá nhân**. Không cho ngoại lệ giữ PAT. Tài khoản bị vô hiệu hóa không được truy cập. Kích hoạt lại yêu cầu xác thực mới, không tự phục hồi credential hoặc Vault.

### Ciphertext, metadata và audit

- Không tự thiết kế thuật toán hay giao thức mật mã. F06 và quyết định Owner là căn cứ trực tiếp của yêu cầu AES-256-GCM. IV 96-bit mới mỗi lần mã hóa, duy nhất trên mọi client ghi bằng cùng khóa. Authentication Tag 128-bit, JSON UTF-8 có version và Base64url không padding.
- [OD-4](adr/ADR-0005-ciphertext-and-metadata-contract.md) quy định đúng bảy trường AAD xác định được trước mã hóa, khả năng liên thông Web/CLI và các nhóm metadata tối thiểu. Từ chối biểu diễn lỗi, mơ hồ, version hoặc encoding không hỗ trợ, xác thực sai và hạ cấp ngầm. Kiểm tra riêng định danh, quyền, độ mới, khả năng chống replay, optimistic locking và tính toàn vẹn audit.
- Bảo vệ `key_name` bằng quyền hiện hành. Không đưa vào URL tài nguyên, log mặc định, audit, telemetry hoặc phản hồi lỗi. Cho phép lưu không đồng nghĩa cho phép ghi log. Audit chỉ chứa metadata sự kiện cần thiết, không chứa plaintext, ciphertext payload của secret, token, khóa dạng rõ, Vault Passphrase hay dữ liệu nhạy cảm khác.

### Lịch sử, thu hồi quyền và phục hồi

- Quyền lịch sử riêng theo Environment, kiểm tra khi truy xuất. Quyền đọc hiện tại bao phủ đầy đủ trạng thái hiện hành hợp lệ qua nhiều phiên bản khóa. Rollback trên client đã mở khóa cần quyền lịch sử và ghi hiện tại, giữ nguyên lịch sử, tạo revision mới theo policy lúc ghi thành công.
- [OD-5](adr/ADR-0006-recovery-rotation-and-revocation.md) yêu cầu Backend thu hồi quyền bị mất ngay và bảo toàn quyền khác. Mất quyền ghi nhưng còn quyền đọc không tự buộc rotation. Khi người từng được cấp khóa mất khả năng giải mã theo quyền hiệu lực, MVP bắt buộc bảo vệ dữ liệu mới. Nếu chưa đạt, `ROTATION_REQUIRED` chặn ghi secret, import, push và rollback bị ảnh hưởng. Kiểm tra tại lúc ghi thành công. Lỗi và retry không được mất chuyển đổi, phục hồi quyền cũ hoặc nhân đôi hiệu ứng.
- Thu hồi khẩn cấp chỉ trong phạm vi được giao, không cấp thêm đặc quyền. Không xóa hoặc hạ vai trò Owner cuối cùng theo luồng thường. Có thể vô hiệu hóa credential bị xâm nhập của Owner đó mà không tự chuyển quyền.
- Chỉ định Recovery Authority cho từng Environment. Trong MVP, Owner được giao giữ dữ liệu phục hồi bí mật ở chế độ offline. Cùng Owner trong cùng Project có thể dùng chung Recovery Kit cho các Environment được giao, phải công bố phạm vi thực và đánh giá toàn bộ phạm vi khi mất hoặc nghi lộ. Khác người phụ trách hoặc có yêu cầu cách ly thì dùng bộ riêng. Giữ khóa nội dung độc lập và bảo đảm phục hồi được phần lịch sử cần giữ.
- Sau restore phải đối soát quyền, credential, tính hiện hành của danh tính và trạng thái bảo vệ trước khi tiếp tục thao tác nhạy cảm chưa xác nhận hiệu lực. Không hứa khôi phục khi mất hết dữ liệu phục hồi khả dụng hoặc xóa từ xa bản sao đã lấy.

## 2. Đã thực thi trong Foundation

| Hạng mục | Trạng thái | Chi tiết |
|---|---|---|
| Không code mật mã / auth / secret / Audit Log nghiệp vụ | Đã thực thi | Không tạo entity, endpoint hay CLI command ngoài `--help`/`--version`. |
| HTTP deny-by-default | Đã thực thi | `SecurityConfig`: `anyRequest().denyAll()`, chỉ `permitAll()` cho `GET /actuator/health`, `/actuator/health/liveness`, `/actuator/health/readiness`. |
| Không mật khẩu mặc định Spring Security | Đã thực thi | Loại trừ `UserDetailsServiceAutoConfiguration`; kiểm chứng bằng test log không chứa `Using generated security password`. |
| Actuator & Error hardening | Đã thực thi | Chỉ expose `health`, `show-details: never`; tắt whitelabel error, stack trace, message, binding errors, exception; `GlobalExceptionHandler` trả JSON tối giản. |
| Logging baseline | Đã thực thi | Không bật debug web/JDBC, không log request body, SQL bind params hay env vars. |
| Secrets & `.env` hygiene | Đã thực thi | `.env.example` chỉ chứa placeholder; `.env*` nằm trong `.gitignore` & `.dockerignore`; Compose dùng `${VAR:?message}` không default credentials; Backend fail-fast khi thiếu DB env. |
| Browser storage & source maps | Đã thực thi | Frontend không dùng `localStorage`/`sessionStorage`/`indexedDB`; `build.sourcemap: false`. |
| Security headers cơ bản (Nginx + Spring Security) | Đã thực thi & kiểm chứng | `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, CSP cơ bản ở `nginx.conf`. Đã xử lý duplicate headers trên `/actuator/health*` bằng `proxy_hide_header` tại Nginx (Phase 3E). *Chưa coi là giải quyết triệt để XSS khi chưa có nghiệp vụ và kiểm thử XSS.* |
| Nginx dotfiles / source maps & Actuator | Đã thực thi & kiểm chứng | `/.env`, `/.git/config`, `*.map` và `/actuator/*` ngoài 3 health endpoints đều trả `HTTP 404` (không SPA fallback `index.html`, Phase 3D). |
| Health probes (`liveness` / `readiness`) | Đã thực thi & kiểm chứng | `liveness` chỉ kiểm tra `livenessState`; `readiness` kiểm tra `readinessState,db`. Đã kiểm chứng container thử nghiệm DB outage: `liveness` `200 UP`, `readiness` & `/actuator/health` `503 DOWN` không lộ thông tin nhạy cảm (Phase 3D). |
| Container & network hardening | Đã thực thi & kiểm chứng | Multi-stage builds, tag version cố định (không `latest`), effective non-root UID (`10001:envsync`, `101:nginx`), `Privileged=false`, PG bind `127.0.0.1:5432`, Backend không publish port, không cảnh báo entrypoint `10-listen-on-ipv6-by-default.sh` (Phase 3C–3D). |
| Bảo mật khi dùng dịch vụ và công cụ bên thứ ba | Đã thực thi (chính sách) | Không gửi secret thật, credential, token, khóa dạng rõ, Vault Passphrase hoặc dữ liệu mật khác của dự án đến dịch vụ bên ngoài chưa được phê duyệt. Không chạy script bên thứ ba chưa qua kiểm tra. |

## 3. Rủi ro đã ghi nhận (đối chiếu workbook `R01`–`R14`)

| Mã | Rủi ro | Mức xử lý trong Foundation |
|---|---|---|
| `R01` | Mất khóa hoặc Recovery Kit | Ghi nhận cho F06/F22 & OD-5. |
| `R02` | XSS / Frontend bị xâm nhập | Giảm thiểu một phần (không browser storage, CSP/headers cơ bản); kiểm thử XSS đầy đủ ở F09/F23. |
| `R03` | Thiết kế chia sẻ & thu hồi khóa không an toàn | Ghi nhận cho OD-1, OD-5, F06, F22. |
| `R04` | Web và CLI giải mã không tương thích | Ghi nhận cho OD-4, F06, F11. |
| `R05` | Plaintext secret lọt vào log hoặc Git | Giảm thiểu một phần (`.gitignore`, placeholder `.env.example`, không log body/SQL/env). Gitleaks thuộc F23 (chưa cài). |
| `R06` | Truy cập chéo Project (IDOR) | Ghi nhận cho F02/F03/F04/F07. |
| `R07` | Ghi đồng thời gây ghi đè version | Ghi nhận cho F12. |
| `R08` | CLI không ổn định trên Windows | Giảm thiểu một phần (`.gitattributes` LF/CRLF, kiểm chứng trên Windows). |
| `R09` | PAT hoặc Service Token bị lộ | Ghi nhận cho F05/F18/F23. |
| `R10` | Người dùng thiếu niềm tin | Ghi nhận (công khai Threat Model, self-hosting ở giai đoạn sau). |
| `R11` | Scope creep với quỹ 10 giờ/tuần | Đã giữ chặt phạm vi Foundation. |
| `R12` | Phụ thuộc API bên ngoài / rate limit | Ghi nhận cho F19/F25. |
| `R13` | Backup không hỗ trợ phục hồi đúng trạng thái | Phải kiểm chứng phục hồi và đối soát trước beta. |
| `R14` | Khó thu hồi quyền thành viên đã tải plaintext | Bảo vệ dữ liệu mới từ MVP. Đánh giá thay credential bên thứ ba đã lộ. F22 tự động hóa nâng cao. |
| — | Rò rỉ dữ liệu qua dịch vụ bên thứ ba | Áp dụng chính sách bảo mật ở mục 2 cho cả dữ liệu dùng trong thiết kế và phát triển. |

## 4. Checklist bảo mật

- [x] Không có credential/token/key thật trong mã nguồn, cấu hình, test, Compose, Dockerfile.
- [x] `.env` được ignore (`git check-ignore -v .env`).
- [x] Chính sách yêu cầu loại trừ công cụ và tệp riêng dùng cho phát triển cục bộ khỏi Git và Docker build context.
- [x] Backend từ chối mọi route ngoài 3 health endpoints và không sinh mật khẩu mặc định.
- [x] Frontend không sử dụng `localStorage`, `sessionStorage`, `indexedDB`.
- [x] Kiểm chứng live Compose container effective non-root user & log/image/history không chứa mật khẩu (Phase 3C–3D).
- [x] Kiểm chứng live attack surface qua Nginx reverse proxy và Backend, chặn dotfiles/`*.map` và DB outage probe (Phase 3C–3D).
- [ ] Tách database runtime user ít quyền khỏi PostgreSQL bootstrap superuser (trước beta/production).
- [x] Chốt `OD-1` đến `OD-5` trước khi thiết kế/triển khai F01–F07. **Architecture Gate SATISFIED** ngày 2026-12-30 do Owner phê duyệt [ADR-0002](adr/ADR-0002-key-custody-and-distribution.md), [ADR-0003](adr/ADR-0003-browser-and-cli-key-lifecycle.md), [ADR-0004](adr/ADR-0004-web-session-and-cli-pat.md), [ADR-0005](adr/ADR-0005-ciphertext-and-metadata-contract.md) và [ADR-0006](adr/ADR-0006-recovery-rotation-and-revocation.md). Phê duyệt này chỉ áp dụng cho kiến trúc. Triển khai cần cấp quyền riêng.
- [ ] Kiểm chứng recovery và restore trước beta.
