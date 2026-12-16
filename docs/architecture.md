# Kiến trúc ConfigNexa (Foundation Bootstrap)

> **Phạm vi tài liệu:** Mô tả nền tảng kỹ thuật đã khởi tạo ở Phase 2, được kiểm chứng và hardening qua Phase 3A–3D (chưa có tính năng nghiệp vụ `F01`–`F30`). Xem [phase-reports/PHASE_3_INTEGRATION_VERIFICATION.md](phase-reports/PHASE_3_INTEGRATION_VERIFICATION.md).
> **Lưu ý đổi tên:** Tên sản phẩm chính thức là **ConfigNexa** (*Configuration Lifecycle Management Platform*). Các định danh kỹ thuật kế thừa (`com.envsync`, `envsync_internal`, `envsync_postgres_data`, `envsync-backend`, `envsync-frontend`, lệnh CLI `envsync`) và tên workbook `EnvSync_Project_Plan.xlsx` được giữ nguyên cho đến khi có phê duyệt chuyển đổi riêng.

## 1. Bối cảnh và mô hình triển khai

ConfigNexa là nền tảng tập trung quản lý vòng đời cấu hình và secret cho dự án (*Configuration Lifecycle Management Platform* — *A centralized platform for managing the lifecycle of project configurations and secrets.*) theo hướng **Modular Monolith** (một Backend Spring Boot duy nhất, một đơn vị triển khai), đi kèm Frontend React SPA và CLI Node.js trong cùng một Monorepo.

```mermaid
flowchart LR
    Browser["Browser (User)"] -->|"HTTP 127.0.0.1:FRONTEND_PORT"| Nginx["Frontend Container (nginx:1.30-alpine, non-root :8080)"]
    Nginx -->|"Static assets"| Browser
    Nginx -->|"Proxy ONLY /actuator/health*"| Backend["Backend Container (Spring Boot 4.1.3, non-root :8080)"]
    Backend -->|"JDBC (envsync_internal)"| Postgres["PostgreSQL 18.7-alpine (:5432)"]
    HostDev["Local Dev (127.0.0.1:5432)"] -.->|"Dev only"| Postgres
```

- **Mạng nội bộ:** `envsync_internal`. Backend không publish port ra host trong Docker Compose.
- **PostgreSQL:** Chỉ bind `127.0.0.1:${POSTGRES_PORT:-5432}:5432`, dùng named volume `envsync_postgres_data` mount tại `/var/lib/postgresql` (chuẩn image PostgreSQL 18).
- **Same-origin proxy:** Nginx và Vite dev proxy giữ Frontend và API trên cùng origin để không khóa cứng quyết định **OD-3** (HttpOnly cookie vs memory session token).

## 2. Ranh giới module (Modular Monolith)

Trong Foundation chỉ tồn tại phần bootstrap tối thiểu (`com.envsync`, `com.envsync.config`, `com.envsync.web`). Không tạo package rỗng cho roadmap.

Quy tắc bắt buộc khi bắt đầu triển khai nghiệp vụ:
1. Tổ chức theo **package-by-module** dưới `com.envsync.<module>`.
2. Mỗi module chỉ công khai API cần thiết (service/DTO/port).
3. Không truy cập trực tiếp entity hoặc repository của module khác.
4. Không tạo phụ thuộc vòng giữa các module.
5. Chưa thêm Spring Modulith hoặc ArchUnit trong Foundation.

*(Định hướng tương lai: có thể cân nhắc package TypeScript dùng chung cho Web/CLI chứa crypto, `.env` parser và validation khi bước vào F06/F08 — **chưa tạo trong Foundation**.)*

## 3. Ánh xạ roadmap (`PLANNED – NOT IMPLEMENTED`)

| Nhóm | Feature IDs | Domain / Module tương lai | Trạng thái |
|---|---|---|---|
| **P0 / MVP** | F01, F05 | Identity & Authentication (session, PAT) | `PLANNED – NOT IMPLEMENTED` |
| **P0 / MVP** | F02, F03, F04 | Project/Workspace, Membership/RBAC, Environment | `PLANNED – NOT IMPLEMENTED` |
| **P0 / MVP** | F06, F07, F12, F13 | Cryptography/Project Key, Secret CRUD, Versioning, Rollback | `PLANNED – NOT IMPLEMENTED` |
| **P0 / MVP** | F08, F15, F16 | Configuration (`.env` import/export, Contract, Validation, `envsync doctor`) | `PLANNED – NOT IMPLEMENTED` |
| **P0 / MVP** | F09 | Web Dashboard | `PLANNED – NOT IMPLEMENTED` |
| **P0 / MVP** | F10, F11 | CLI (`login`, `push`, `pull`) | `PLANNED – NOT IMPLEMENTED` |
| **P0 / MVP** | F14 | Governance / Audit Log | `PLANNED – NOT IMPLEMENTED` |
| **P1** | F17–F23 | Diff, Service Token, GitHub Actions, Docker/Spring integrations, Rotation/Recovery, Security Testing/Gitleaks | `PLANNED – NOT IMPLEMENTED` |
| **Later / P2** | F24–F30 | Approval Workflow, Expiration Reminder, `envsync run`, Multi-format Export, One-Time Share, IDE Extensions, Multi-tenant/HA | `PLANNED – NOT IMPLEMENTED` |

> **Sai khác tài liệu kế hoạch ghi nhận:** Task `T21` trong `EnvSync_Project_Plan.xlsx` ghi `Spring Boot 3`, trong khi Foundation tuân thủ quyết định `Spring Boot 4.1.3`. Workbook giữ nguyên chỉ đọc để chủ dự án cập nhật sau.

## 4. Định hướng luồng Client-Side Encryption tương lai (CHƯA TRIỂN KHAI)

- Project Key 256-bit được tạo ở phía client (Web/CLI).
- Thuật toán dự kiến: **AES-256-GCM**, IV 96-bit mới mỗi lần mã hóa, Authentication Tag và AAD phù hợp.
- Backend chỉ lưu ciphertext và metadata tối thiểu; **không** nhận/lưu Project Key dạng plaintext và **không** có khả năng giải mã key envelope hay secret.
- Câu hỏi server có được lưu/chuyển tiếp key envelope đã wrap hay không thuộc **OD-1** (`OPEN`). Các quyết định mở liên quan: **OD-1** đến **OD-5** tại [adr/README.md](adr/README.md).

## 5. Công cụ hỗ trợ phát triển cục bộ (không thuộc source code runtime)

- **`.agents/skills/` (Superpowers Skills):** `LOCAL ONLY` — bị loại trừ bởi `.gitignore` và `.dockerignore`, không đưa lên Git/GitHub và không cần để build/test/chạy ConfigNexa. Chỉ áp dụng chọn lọc (`verification-before-completion`, `systematic-debugging`, `test-driven-development` cho code có hành vi, `receiving-code-review`); quy tắc ConfigNexa và chỉ dẫn trực tiếp của người dùng luôn ưu tiên cao hơn.
- **Stitch MCP:** Chỉ dùng khi thiết kế UI/UX ở giai đoạn sản phẩm (`F09`, `F17+`). **Không dùng trong Foundation.** Phải review thiết kế trước khi chuyển thành code; tuyệt đối không gửi secrets/token/credential/dữ liệu nhạy cảm lên Stitch.

## 6. Version Matrix (xác minh ngày `2026-12-16`)

### Backend (Spring Boot `4.1.3` BOM-managed — không override)
| Thành phần | Phiên bản | Nguồn xác minh |
|---|---|---|
| Spring Boot | `4.1.3` | Maven Central `repo.maven.apache.org` (`spring-boot-dependencies:4.1.3`), https://spring.io/projects/spring-boot |
| Spring Framework | `7.0.11` | Managed bởi BOM `4.1.3` (xác minh từ `spring-boot-dependencies-4.1.3.pom` & Gradle `runtimeClasspath`) |
| Spring Security | `7.1.3` | Managed bởi BOM `4.1.3` |
| Flyway (`flyway-core` / `flyway-database-postgresql`) | `12.4.0` | Managed bởi BOM `4.1.3` |
| PostgreSQL JDBC (`pgjdbc`) | `42.7.14` | Managed bởi BOM `4.1.3` |
| Apache Tomcat Embed | `11.0.27` | Managed bởi BOM `4.1.3` |
| Jackson 3 (`tools.jackson.core`) | `3.1.8` | Managed bởi BOM `4.1.3` (không trộn Jackson 2) |
| JUnit Jupiter | `6.0.3` | Managed bởi BOM `4.1.3` |
| Java Toolchain | `21` (`Oracle JDK 21.0.11` local; `eclipse-temurin:21-*` Docker) | Gradle `javaToolchains` |
| Gradle Wrapper | `9.9.4` (SHA-256 `-bin.zip` và `gradle-wrapper.jar` đã xác minh) | https://gradle.org/releases/ · https://gradle.org/release-checksums/ |
| `io.spring.dependency-management` | `1.1.7` | Gradle Plugin Portal |

### Frontend, CLI & Infrastructure
| Thành phần | Phiên bản | Nguồn xác minh |
|---|---|---|
| Node.js / npm | `26.15.0` LTS (`Lithium`) / `11.21.3` | https://nodejs.org/en/about/previous-releases (`node -v`, `npm -v`) |
| React / React DOM | `19.3.1` (`@types/react`: `19.3.4`, `@types/react-dom`: `19.3.0`) | https://react.dev/versions · npm registry |
| Vite / `@vitejs/plugin-react` | `8.4.4` / `6.3.1` | https://vite.dev/ · npm registry |
| Tailwind CSS / `@tailwindcss/vite` | `4.3.5` / `4.3.5` | https://tailwindcss.com/ · npm registry |
| TypeScript | `6.0.3` *(tránh `7.0.2` do gãy `typescript-eslint`)* | https://devblogs.microsoft.com/typescript/ · npm registry |
| ESLint / `typescript-eslint` | `10.17.0` / `8.76.0` | https://eslint.org/ · npm registry |
| Vitest / Testing Library / `jsdom` | `5.1.2` / `16.3.3` (`jest-dom`: `8.0.0`) / `31.3.0` | https://vitest.dev/ · npm registry |
| Commander.js / `@types/node` | `15.1.0` / `26.6.12` | npm registry |
| PostgreSQL image | `postgres:18.7-alpine` | https://www.postgresql.org/support/versioning/ · Docker Hub |
| Nginx image | `nginx:1.30-alpine` | Docker Hub |
| Docker Engine / Compose | `29.6.1` / `v5.3.0` | `docker info`, `docker compose version` |

### Docker Image Digests (xác minh ngày `2026-12-16`, Phase 3B–3E)
| Image | Digest (`@sha256`) | Ghi chú |
|---|---|---|
| `postgres:18.7-alpine` | `sha256:274016f9d7fc08c22eee9e3bee2d669672be5e1bce176346ba2d6f85e662ec25` | Runtime DB |
| `eclipse-temurin:21-jdk-alpine` | `sha256:c07bb82e004a166b5d3d63b84ad70e2e822f228505e2e0c0b8dfdc2890d22f13` | Backend build stage |
| `eclipse-temurin:21-jre-alpine` | `sha256:5d7689f47d670aca766b9503a70bccc2d73b4eb9221ae8f714ae958313c4ce70` | Backend runtime stage (`OpenJDK 21.0.13.1`) |
| `node:26.15.0-alpine` | `sha256:6316205c61940e2821a5baabed2268a84599ab9e14b220781104dcadc62eae84` | Frontend build stage |
| `nginx:1.30-alpine` | `sha256:83cc137be6094da4a311e2882a048eb15d463ff06250f4c05dd611d27468bdce` | Frontend runtime stage |
| `envsync-backend` (built) | `sha256:818e4d8407df87a9182ca283bd8b792f4578e2592b5fb07f0b4ea94650f94881` | Phase 3D build (`103,300,127` bytes) |
| `envsync-frontend` (built) | `sha256:03bb0b0e52d53420bab24f25d70d4bcd99515304cfd4e60f86fa886a5c848aa0` | Phase 3E rebuild (`28,668,491` bytes) |

*(Tag trong Dockerfile/Compose vẫn dùng version tag cố định, chưa pin `@sha256` trực tiếp.)*
