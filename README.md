# ConfigNexa – Configuration Lifecycle Management Platform

ConfigNexa (trước đây là EnvSync) hướng tới quản lý tập trung cấu hình và secret cho từng môi trường phát triển, kiểm thử và vận hành.

> **Hiện trạng** — Foundation và các tiện ích nền tảng đã được nghiệm thu. Các tính năng `F01`–`F30` chưa được triển khai. Owner đã phê duyệt [kiến trúc đích](docs/architecture.md) ngày 2026-12-30. Việc triển khai cần được cấp quyền riêng. Sản phẩm chưa được chứng nhận sẵn sàng cho production.
>
> **Lưu ý đổi tên:** Sản phẩm đã đổi tên hiển thị từ **EnvSync** sang **ConfigNexa**. Thư mục workspace (`EnvSync/`) và các định danh kỹ thuật (`com.envsync`, `envsync-backend`, `envsync_postgres_data`, `envsync_internal`, `@envsync/*`, CLI binary `envsync`, container user `envsync`) hiện được **giữ nguyên** để bảo toàn dữ liệu và chờ phân tích/phê duyệt riêng nếu cần migrate.

## 1. Phạm vi hiện tại và kiến trúc đích

### Đã có (Foundation)
- **Backend (`backend/`):** Spring Boot `4.1.3`, Java `21` (Gradle Toolchain), Gradle Wrapper `9.9.4` (Kotlin DSL), JDBC, Flyway `12.4.0` (`V1__foundation_baseline.sql` chỉ chạy `SELECT 1;`, không tạo bảng nghiệp vụ), Spring Security `7.1.3` chế độ `deny-by-default` (chỉ mở `GET /actuator/health`, `/actuator/health/liveness`, `/actuator/health/readiness`), xử lý lỗi JSON tối giản.
- **Frontend (`frontend/`):** React `19.3.1`, TypeScript `6.0.3` (`strict`), Vite `8.4.4`, Tailwind CSS `4.3.5`, ESLint `10.17.0`, Vitest `5.1.2`. Trang khung hiển thị tên **ConfigNexa** và trạng thái `/actuator/health` lấy từ Backend thật (không hardcode, không dùng `localStorage`/`sessionStorage`/`indexedDB`). Phục vụ qua Nginx `1.30-alpine` non-root reverse proxy cùng origin.
- **CLI (`cli/`):** Node.js + TypeScript `6.0.3` + Commander `15.1.0`, entrypoint `envsync` (`./dist/index.js`) chỉ hỗ trợ `--help` và `--version`. Lệnh không tồn tại trả exit code khác `0`. Test bằng `node:test`.
- **Database & Triển khai (`compose.yaml`):** PostgreSQL `18.7-alpine` (named volume `envsync_postgres_data`, chỉ bind `127.0.0.1`), Backend (chỉ internal network), Frontend (bind `127.0.0.1`).
- **Tiện ích nền tảng** — Che dữ liệu nhạy cảm, lọc metadata audit, kiểm tra phân trang, ghi tệp CLI và các thành phần React như `SecretValueCell` và `ConfirmDialog`. Các tiện ích này chưa tạo thành luồng quản lý secret hoàn chỉnh.

### Cấu trúc thư mục rút gọn

```text
EnvSync/
├── backend/              # Spring Boot 4.1.3, Gradle 9.9.4 Kotlin DSL, Flyway, Security
├── frontend/             # React 19, Vite 8, Tailwind 4, TypeScript 6, Nginx non-root
├── cli/                  # TypeScript 6, Commander 15 (--help, --version), node:test
├── docs/                 # architecture.md, security-baseline.md, adr/, phase-reports/
├── compose.yaml          # PostgreSQL 18.7-alpine + Backend + Frontend
├── .env.example          # Biến môi trường mẫu (chỉ placeholder)
├── package.json          # npm Workspaces root (frontend, cli)
├── package-lock.json     # Lockfile duy nhất tại root
└── .nvmrc                # Pin Node.js 26
```

### Kiến trúc đã duyệt, chưa triển khai

- Web dùng phiên do server quản lý trong PostgreSQL qua cookie `Secure`, `HttpOnly`. CLI dùng PAT riêng. Service kiểm tra quyền hiện hành. Đăng nhập không tự mở Vault. Xem [xác thực](docs/adr/ADR-0004-web-session-and-cli-pat.md) và [vòng đời Vault](docs/adr/ADR-0003-browser-and-cli-key-lifecycle.md).
- Web và CLI mã hóa tại client bằng khóa 256-bit độc lập cho từng Environment. Backend có thể giữ backup khóa cá nhân đã mã hóa, khóa đã wrap và metadata tối thiểu. Backend không nhận khóa giải mã dạng rõ, Vault Passphrase hay giá trị secret dạng rõ và không thể tự giải mã. Xem [phân phối khóa](docs/adr/ADR-0002-key-custody-and-distribution.md) và [hợp đồng ciphertext](docs/adr/ADR-0005-ciphertext-and-metadata-contract.md).
- Recovery Authority được giao theo Environment. Cùng Owner trong một Project có thể dùng chung Recovery Kit offline cho các Environment được giao. Bộ đó có thể phục hồi **toàn bộ phạm vi thực tế mà nó bao phủ**. Khác người phụ trách hoặc yêu cầu cách ly thì phải dùng bộ riêng. Xem [phục hồi và thu hồi](docs/adr/ADR-0006-recovery-rotation-and-revocation.md).
- Thu hồi quyền không xóa được bản sao đã lấy. Client bị xâm nhập và metadata mà server cần biết vẫn là giới hạn bảo mật. Xem [Security Baseline](docs/security-baseline.md) và [sổ quyết định](docs/adr/README.md).

## 2. Yêu cầu công cụ

- **JDK `21`** (Gradle tự phát hiện qua Java Toolchain; không cần đổi `JAVA_HOME` toàn cục nếu JDK 17+ đang được đặt để chạy Gradle daemon).
- **Node.js `26.x` LTS** (khuyến nghị `26.15.0`; đã kiểm chứng với `npm 11.21.3` — xem `.nvmrc`).
- **Docker Desktop / Docker Engine** + **Docker Compose v5+**.
- **Git `2.4x+`**.

## 3. Cấu hình môi trường mẫu

Sao chép `.env.example` sang `.env` (file `.env` đã được `.gitignore` loại trừ) và điền giá trị cục bộ riêng:

- **PowerShell:**
  ```powershell
  Copy-Item .env.example .env
  ```
- **Git Bash / Linux / macOS:**
  ```bash
  cp .env.example .env
  ```

Không dùng credential thật hoặc commit file `.env`.

## 4. Build và test độc lập từng thành phần

### Cài đặt JS workspace (root)
```powershell
npm ci
```

### Backend (Gradle Wrapper)
- **PowerShell:**
  ```powershell
  cd backend
  .\gradlew.bat check bootJar
  ```
- **Git Bash / Linux / macOS:**
  ```bash
  cd backend
  ./gradlew check bootJar
  ```
  *(Lưu ý Windows/Git: khi tự commit trên Windows, cần đặt executable bit `100755` cho `backend/gradlew` bằng `git add --chmod=+x backend/gradlew` hoặc `git update-index --chmod=+x backend/gradlew` để script chạy trực tiếp trên Linux/macOS.)*

Test tích hợp PostgreSQL thật (`@Tag("integration")`) yêu cầu PostgreSQL đang chạy (xem mục 5):
```powershell
$env:SPRING_DATASOURCE_URL="jdbc:postgresql://127.0.0.1:5432/<POSTGRES_DB>"
$env:SPRING_DATASOURCE_USERNAME="<POSTGRES_USER>"
$env:SPRING_DATASOURCE_PASSWORD="<POSTGRES_PASSWORD>"
.\gradlew.bat integrationTest
```

### Frontend
```powershell
npm run lint:frontend
npm run typecheck:frontend
npm run build:frontend
npm run test:frontend
```

### CLI
```powershell
npm run lint:cli
npm run typecheck:cli
npm run build:cli
npm run test:cli
node cli/dist/index.js --version
node cli/dist/index.js --help
```

## 5. Chạy bằng Docker Compose

### Toàn bộ stack (PostgreSQL + Backend + Frontend)

> **Điều kiện trước:** Phải tạo file `.env` từ `.env.example` (xem mục 3) và điền giá trị cục bộ. Nếu chưa tạo `.env`, `docker compose config` và `up` sẽ báo thiếu biến bắt buộc (`POSTGRES_DB is required`). Để kiểm tra cấu hình tĩnh khi chưa có `.env`, dùng `docker compose --env-file .env.example config -q`.

```powershell
docker compose config
docker compose up -d --build
```
- Frontend & same-origin health proxy (mặc định `FRONTEND_PORT=80`): `http://127.0.0.1:80/` (hoặc `http://127.0.0.1:<FRONTEND_PORT>/`).
- Health endpoints được công khai qua proxy:
  - `/actuator/health` (tổng hợp; trả `200 UP` hoặc `503 DOWN`, không lộ `components`).
  - `/actuator/health/liveness` (`livenessState` — độc lập với database).
  - `/actuator/health/readiness` (`readinessState,db` — chuyển `503 DOWN` khi database mất kết nối lúc runtime).
- Dotfiles (`/.env`, `/.git/config`), source maps (`*.map`) và mọi đường dẫn `/actuator/*` khác đều trả `HTTP 404` từ Nginx.
- Backend **không** publish port ra host; PostgreSQL chỉ bind `127.0.0.1:5432` (mặc định `POSTGRES_PORT=5432`).

Kiểm tra trạng thái services và xem logs:
```powershell
docker compose ps
docker compose logs -f
docker compose logs -f backend
docker compose logs -f frontend
docker compose logs -f postgres
```

Dừng stack (**giữ nguyên volume dữ liệu, không dùng `-v`**):
```powershell
docker compose down
```

### Luồng phát triển cục bộ (chỉ chạy PostgreSQL trong Compose)
```powershell
docker compose up -d postgres
```
Sau đó chạy Backend trực tiếp trên máy (với `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, `SPRING_DATASOURCE_PASSWORD` đã đặt trong môi trường) và chạy Frontend dev server:
```powershell
npm run dev:frontend
```
Vite dev server (`http://127.0.0.1:5173`) proxy `/actuator/health` sang `VITE_API_PROXY_TARGET` (mặc định `http://127.0.0.1:8080`).

## 6. Ghi chú kiểm chứng & Khắc phục sự cố

- **Phase 2 (PASS):** Hygiene, `.gitignore`, Gradle Wrapper `9.9.4` + Java Toolchain `21`, `npm ci`, lint/typecheck/build/test cho Frontend & CLI, `FoundationSecurityWebTest` & `bootJar`, `docker compose config`.
- **Phase 3A–3D (PASS):** PostgreSQL `18.7-alpine` + Flyway `V1` (`checksum=747326185`) + persistence qua restart; `integrationTest` trên PostgreSQL thật (`4/4`); full stack Docker Compose (`3/3 healthy`, non-root `10001:envsync` và `101:nginx`, Backend không publish port); Nginx chặn dotfiles & `*.map` (`404`); `liveness` (`200 UP`) / `readiness` (`503 DOWN`) khi DB outage; `backend/.dockerignore` chặn certs/`secrets/`; image/history/logs sạch secrets. Chi tiết tại [docs/phase-reports/PHASE_3_INTEGRATION_VERIFICATION.md](docs/phase-reports/PHASE_3_INTEGRATION_VERIFICATION.md).
- **Giới hạn hiện tại:** Cold startup với `spring.flyway.enabled=true` fail-fast nếu DB không khả dụng; chưa có bằng chứng kiểm chứng clean-room clone trong báo cáo Phase 3.
- **Duplicate headers đã xử lý:** Nginx ẩn 3 header trùng (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`) từ upstream trên `/actuator/health*` và gắn lại đúng 1 bản ở tầng Nginx.
- **Thiếu biến DB bắt buộc:** Compose (`${VAR:?message}`) và Backend đều fail-fast khi thiếu `POSTGRES_*` hoặc `SPRING_DATASOURCE_*`.
- **PowerShell với `fnm`:** Nếu trước đó gặp lỗi `npm.ps1` (`Unknown command: "pm"`) trên Node 22, nâng lên Node `26.15.0` (`npm 11.21.3`) hoặc gọi `npm.cmd`.
- **PostgreSQL 18 volume:** Official image `postgres:18.7-alpine` dùng mount `/var/lib/postgresql` (`PGDATA` là `/var/lib/postgresql/18/docker`), không dùng `/var/lib/postgresql/data`.

## 7. Ghi chú bảo mật

- Không hardcode credential, token hoặc key trong source code, Dockerfile, Compose hay test.
- Không lưu thông tin nhạy cảm trong `localStorage`, `sessionStorage` hoặc `indexedDB`.
- Chỉ các endpoint health đã duyệt được phép truy cập ẩn danh; mọi route khác bị từ chối mặc định.
- Đọc thêm [docs/security-baseline.md](docs/security-baseline.md) và [docs/adr/README.md](docs/adr/README.md).
