# Security Baseline (Foundation Bootstrap)

> Phân biệt rõ **biện pháp đã thực thi trong Foundation** và **bất biến/rủi ro chỉ ghi nhận cho các phase sau**. Không tuyên bố đã giải quyết các rủi ro nghiệp vụ chưa triển khai.

## 1. Bất biến bảo mật cho sản phẩm tương lai (CHƯA TRIỂN KHAI)

- ConfigNexa hướng tới **client-side encryption**: Project Key 256-bit được sinh tại client; Backend không nhận Project Key plaintext và không có khả năng giải mã Project Key hoặc secret.
- Định hướng thuật toán: **AES-256-GCM**, IV 96-bit mới cho mỗi lần mã hóa, Authentication Tag và AAD phù hợp. Không tự thiết kế thuật toán hay giao thức mật mã.
- Backend chỉ lưu ciphertext và metadata tối thiểu đã được phê duyệt.
- Token tương lai (JWT refresh, PAT, Service Token) chỉ lưu dạng hash phù hợp; không ghi token hoặc secret ra log.
- Không lưu Project Key hoặc plaintext secret trong `localStorage`, `sessionStorage` hoặc `indexedDB` (cách giữ khóa trong phiên trình duyệt còn mở ở **OD-2**).
- Audit Log tương lai chỉ lưu metadata sự kiện cần thiết, không chứa secret, token hoặc dữ liệu nhạy cảm.
- **Ranh giới Project Key:** Chưa chốt việc server có lưu/chuyển tiếp key envelope đã wrap không giải mã được hay không (**OD-1**).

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
| Nginx dotfiles / source maps & Actuator | Đã thực thi & kiểm chứng | `/.env`, `/.git/config`, `/.agents/`, `/.superpowers/`, `*.map` và `/actuator/*` ngoài 3 health endpoints đều trả `HTTP 404` (không SPA fallback `index.html`, Phase 3D). |
| Health probes (`liveness` / `readiness`) | Đã thực thi & kiểm chứng | `liveness` chỉ kiểm tra `livenessState`; `readiness` kiểm tra `readinessState,db`. Đã kiểm chứng container thử nghiệm DB outage: `liveness` `200 UP`, `readiness` & `/actuator/health` `503 DOWN` không lộ thông tin nhạy cảm (Phase 3D). |
| Container & network hardening | Đã thực thi & kiểm chứng | Multi-stage builds, tag version cố định (không `latest`), effective non-root UID (`10001:envsync`, `101:nginx`), `Privileged=false`, PG bind `127.0.0.1:5432`, Backend không publish port, không cảnh báo entrypoint `10-listen-on-ipv6-by-default.sh` (Phase 3C–3D). |
| Công cụ AI / MCP & `.agents/` | Đã thực thi (chính sách) | `.agents/` giữ `LOCAL ONLY` (`.gitignore` + `.dockerignore`); không gửi secret, token, credential hoặc dữ liệu nhạy cảm lên Google Stitch MCP; không chạy script bên thứ ba chưa kiểm tra. |

## 3. Rủi ro đã ghi nhận (đối chiếu workbook `R01`–`R14`)

| Mã | Rủi ro | Mức xử lý trong Foundation |
|---|---|---|
| `R01` | Mất Project Key | Ghi nhận cho F06/F22 & OD-5. |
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
| `R13` | Backup không hỗ trợ phục hồi đúng trạng thái | Ghi nhận cho quy trình vận hành/restore test sau MVP. |
| `R14` | Khó thu hồi quyền thành viên đã tải plaintext | Ghi nhận cho OD-5 / F22 / tài liệu Owner. |
| — | Rò rỉ dữ liệu qua dịch vụ MCP bên ngoài (Stitch) | Đã ghi quy tắc cấm gửi dữ liệu nhạy cảm. |
| — | License / nguồn gốc Superpowers trong `.agents/` | `.agents/` giữ `LOCAL ONLY` (không phân phối qua Git). Nếu sau này đổi chính sách muốn push lên GitHub, bắt buộc kiểm tra license trước. |

## 4. Checklist bảo mật

- [x] Không có credential/token/key thật trong mã nguồn, cấu hình, test, Compose, Dockerfile.
- [x] `.env` được ignore (`git check-ignore -v .env`).
- [x] `.agents/` và `.superpowers/` bị ignore bởi `.gitignore` và `.dockerignore`.
- [x] Backend từ chối mọi route ngoài 3 health endpoints và không sinh mật khẩu mặc định.
- [x] Frontend không sử dụng `localStorage`, `sessionStorage`, `indexedDB`.
- [x] Kiểm chứng live Compose container effective non-root user & log/image/history không chứa mật khẩu (Phase 3C–3D).
- [x] Kiểm chứng live attack surface qua Nginx reverse proxy và Backend, chặn dotfiles/`*.map` và DB outage probe (Phase 3C–3D).
- [ ] Tách database runtime user ít quyền khỏi PostgreSQL bootstrap superuser (trước beta/production).
- [ ] Chốt `OD-1` đến `OD-5` trước khi thiết kế/triển khai F01–F07.
