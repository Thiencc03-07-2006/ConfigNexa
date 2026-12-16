# ADR-0001: Foundation Decisions

- **Trạng thái:** Accepted (chỉ áp dụng cho Foundation Bootstrap)
- **Ngày phê duyệt:** 2026-12-16
- **Phạm vi:** Không bao gồm `OD-1` đến `OD-5` (vẫn đang `OPEN` tại [README.md](README.md)). *(Ghi chú đổi tên: sản phẩm đã đổi tên hiển thị từ **EnvSync** sang **ConfigNexa** sau Phase 3; nội dung quyết định và các định danh kỹ thuật gốc được giữ nguyên để bảo toàn lịch sử ADR.)*

## Bối cảnh

Khởi tạo nền tảng kỹ thuật (Monorepo, Backend, Frontend, CLI, PostgreSQL, Docker Compose, tài liệu) cho EnvSync mà không triển khai nghiệp vụ `F01`–`F30`, đảm bảo khả năng kiểm chứng thực tế, bảo mật mặc định và không khóa cứng các quyết định mở `OD-1`–`OD-5`.

## Quyết định đã phê duyệt

- **D1 – Spring Boot `4.1.3`:** Chọn dòng `4.1.3` GA (Java `21` Toolchain, Gradle `9.9.4` Kotlin DSL), dùng phiên bản do Spring Boot BOM quản lý (`Spring Framework 7.0.11`, `Spring Security 7.1.3`, `Flyway 12.4.0`, `pgJDBC 42.7.14`, `Tomcat 11.0.27`, `Jackson 3.1.8`, `JUnit Jupiter 6.0.3`). Không tự override version nếu không có lý do tương thích cụ thể. *(Ghi chú: task `T21` trong workbook vẫn ghi `Spring Boot 3` — chủ dự án cập nhật sau.)*
- **D2 – Persistence & Migration:** Dùng `spring-boot-starter-jdbc` + `spring-boot-starter-flyway` + `flyway-database-postgresql` với migration nền `V1__foundation_baseline.sql` (`SELECT 1;`, không tạo bảng nghiệp vụ). **Chưa thêm Spring Data JPA/Hibernate.**
- **D3 – HTTP Security:** Thêm `spring-boot-starter-security` stateless, `deny-by-default` (`anyRequest().denyAll()`), chỉ mở `GET /actuator/health`, `/actuator/health/liveness`, `/actuator/health/readiness`. Loại trừ `UserDetailsServiceAutoConfiguration` để không sinh user/mật khẩu mặc định. CSRF tạm tắt vì Foundation chưa có auth/session/mutation — **bắt buộc xem xét lại khi chốt `OD-3`**.
- **D4 – Frontend Hosting & Network:** Phục vụ static build qua `nginx:1.30-alpine` non-root (`:8080`, host bind `127.0.0.1:${FRONTEND_PORT:-80}:8080`), reverse proxy cùng origin **chỉ** cho `/actuator/health*`. Backend không publish port ra host trong Compose. Vite dev proxy dùng cho local dev.
- **D5 – JS Repository Layout:** `npm workspaces` tại root (`frontend`, `cli`) với một `package-lock.json` duy nhất. Chưa tạo `packages/shared/` trong Foundation.
- **D6 – Frontend & CLI Tooling:** Frontend dùng React `19.3.1`, Vite `8.4.4`, Tailwind CSS `4.3.5` + `@tailwindcss/vite`, TypeScript `6.0.3` (tránh `7.0.2` do gãy `typescript-eslint`), ESLint `10.17.0` (flat config), Vitest `5.1.2` + Testing Library + `jsdom 31.3.0`. CLI dùng Commander `15.1.0` + `tsc` + `node:test`. Không thêm UI component library.
- **D7 – PostgreSQL Integration Tests:** Dùng PostgreSQL thật qua Docker Compose (`@Tag("integration")` + task `integrationTest`), không thêm Testcontainers, không thay bằng H2.
- **D8 – Conventions:** Package gốc `com.envsync`; tài liệu/README tiếng Việt; code/API/CLI/log tiếng Anh; Gradle Kotlin DSL; Node.js `26.15.0` LTS; PostgreSQL `18.7-alpine` (mount volume tại `/var/lib/postgresql`).
- **Git & `.agents/`:** Khởi tạo `git init -b main` (không tự commit/push/branch/worktree). Thư mục `.agents/` giữ **`LOCAL ONLY`** (loại trừ trong `.gitignore` và `.dockerignore`, không đưa lên Git/GitHub). `.superpowers/` nằm trong `.gitignore` và `.dockerignore`. Không ignore `EnvSync_Project_Plan.xlsx`.
- **Superpowers & Stitch MCP:** Chỉ áp dụng chọn lọc 4 skill an toàn (`verification-before-completion`, `systematic-debugging`, `test-driven-development` cho code có hành vi, `receiving-code-review`); cấm skill tự tạo branch/worktree/commit/push, tạo `docs/superpowers/` hoặc `.superpowers/`, bỏ qua gate hoặc tự quyết thay người dùng. Stitch MCP không dùng trong Foundation; khi thiết kế UI tương lai không gửi dữ liệu nhạy cảm và phải review trước khi code.

## Hệ quả

- Same-origin proxy không khóa cứng `OD-3`.
- Chưa có JPA/domain table nên không khóa cứng `OD-1`, `OD-4`, `OD-5`.
- Chưa có crypto/browser storage wrapper nên không khóa cứng `OD-2`, `OD-4`.
