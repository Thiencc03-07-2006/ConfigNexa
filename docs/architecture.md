# Kiến trúc ConfigNexa

> **Phạm vi** — Sơ đồ dưới đây mô tả [Foundation đã kiểm chứng trong Phase 3](phase-reports/PHASE_3_INTEGRATION_VERIFICATION.md). Mục 4 mô tả kiến trúc đích do Owner phê duyệt ngày 2026-12-30. Chưa triển khai nghiệp vụ `F01`–`F30` hoặc chứng nhận production.
> **Lưu ý đổi tên:** Tên sản phẩm chính thức là **ConfigNexa** (*Configuration Lifecycle Management Platform*). Các định danh kỹ thuật kế thừa (`com.envsync`, `envsync_internal`, `envsync_postgres_data`, `envsync-backend`, `envsync-frontend`, lệnh CLI `envsync`) được giữ nguyên cho đến khi có phê duyệt chuyển đổi riêng.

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
- **Same-origin proxy** — Nginx và Vite dev proxy hiện chỉ chuyển tiếp health. Kênh Web nghiệp vụ cùng origin theo [ADR-0004](adr/ADR-0004-web-session-and-cli-pat.md) còn phải tích hợp và kiểm chứng.

## 2. Ranh giới module (Modular Monolith)

Backend hiện có bootstrap `com.envsync`, `config`, `web` và các tiện ích nền tảng cho audit, lọc dữ liệu nhạy cảm và kiểm tra đầu vào. Không tạo package rỗng cho roadmap.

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
| **P0 / MVP** | F06, F07, F12, F13 | Cryptography/Environment Key, Secret CRUD, Versioning, Rollback | `PLANNED – NOT IMPLEMENTED` |
| **P0 / MVP** | F08, F15, F16 | Configuration (`.env` import/export, Contract, Validation, `envsync doctor`) | `PLANNED – NOT IMPLEMENTED` |
| **P0 / MVP** | F09 | Web Dashboard | `PLANNED – NOT IMPLEMENTED` |
| **P0 / MVP** | F10, F11 | CLI (`login`, `push`, `pull`) | `PLANNED – NOT IMPLEMENTED` |
| **P0 / MVP** | F14 | Governance / Audit Log | `PLANNED – NOT IMPLEMENTED` |
| **P1** | F17–F23 | Diff, Service Token, GitHub Actions, Docker/Spring integrations, tự động hóa rotation/recovery, Security Testing/Gitleaks | `PLANNED – NOT IMPLEMENTED` |
| **Later / P2** | F24–F30 | Approval Workflow, Expiration Reminder, `envsync run`, Multi-format Export, One-Time Share, IDE Extensions, Multi-tenant/HA | `PLANNED – NOT IMPLEMENTED` |

## 4. Kiến trúc đích đã duyệt (CHƯA TRIỂN KHAI)

### Kênh xác thực và ranh giới tin cậy

React/TypeScript trên trình duyệt dùng Web Session lưu trong PostgreSQL, cookie `Secure`, `HttpOnly` và CSRF cho login, logout và thao tác thay đổi trạng thái bằng cookie. CLI TypeScript/Node.js dùng PAT qua Bearer riêng. Hai `SecurityFilterChain` của Spring Security quy về một mô hình Principal. Từ chối mặc định yêu cầu được bảo vệ không khớp quy tắc. Service kiểm tra quyền hiện hành khi thực hiện nghiệp vụ. [ADR-0004](adr/ADR-0004-web-session-and-cli-pat.md) quy định vòng đời phiên, hash-only persistence và thu hồi credential.

### Project, Environment và client

| Ranh giới | Trách nhiệm |
|---|---|
| Project | Tổ chức thành viên, ownership, governance, chính sách phân quyền và phân công phục hồi |
| Environment | Quyền đọc và ghi hiệu lực, khóa nội dung 256-bit độc lập do client tạo, phân phối khóa đã wrap, lịch sử, xoay khóa và phạm vi phục hồi |
| Web và CLI | Mã hóa và giải mã tại client. Account Password độc lập với Vault Passphrase. Đăng nhập không tự mở Vault. |
| Backend và PostgreSQL | Kiểm tra quyền, trạng thái bảo vệ và xung đột. Chỉ lưu ciphertext, dữ liệu khóa được phép và metadata cần thiết. Backend không nhận plaintext secret, khóa giải mã dạng rõ hay Vault Passphrase và không có đủ dữ liệu khóa để tự giải mã. |

Membership không tự cấp quyền giải mã mọi Environment. Trước khi dùng Environment mới phải xác định quyền và phạm vi phục hồi. Backend có thể chuyển tiếp encrypted personal-key backup và Environment Key đã wrap, lưu khóa công khai được duyệt. Chỉ Owner có thẩm quyền chia sẻ trong MVP. Phải xác minh danh tính, tính xác thực và hiệu lực của khóa theo [ADR-0002](adr/ADR-0002-key-custody-and-distribution.md).

Mỗi tab mở Vault chủ động, giữ khóa trong bộ nhớ và truy cập theo nhu cầu khi chuyển Project. Mã hóa và giải mã thông thường bắt buộc dùng `CryptoKey` non-extractable. Hết hạn hoặc mất quyền phải vô hiệu hóa trạng thái liên quan khi client nhận biết. CLI mở khóa tương tác độc lập với PAT. `envsync doctor` có thể chạy không tương tác khi đủ dữ liệu cục bộ. [ADR-0003](adr/ADR-0003-browser-and-cli-key-lifecycle.md) quy định chi tiết. Machine identity cho F18/F19 thuộc P1.

### Vòng đời dữ liệu

- Theo [ADR-0005](adr/ADR-0005-ciphertext-and-metadata-contract.md), client dùng AES-256-GCM, JSON UTF-8 có version và Base64url không padding. Cả hai client phải xác định được context trước khi mã hóa. Bảo toàn định danh tài nguyên và revision bất biến, kiểm tra optimistic conflict. Audit chỉ ghi metadata sự kiện cần thiết, không ghi `key_name`, payload secret hay credential.
- Quyền đọc hiện tại bao phủ trạng thái hợp lệ trên nhiều phiên bản khóa. Đọc lịch sử cần quyền riêng. Rollback từ client đã mở khóa cần quyền lịch sử và ghi hiện hành, tạo revision mới theo policy tại lúc ghi thành công.
- Theo [ADR-0006](adr/ADR-0006-recovery-rotation-and-revocation.md), thu hồi quyền ngay ở Backend. Khi người từng nhận khóa mất quyền giải mã hiệu lực, MVP bắt buộc bảo vệ dữ liệu mới. Nếu chưa đạt, `ROTATION_REQUIRED` chặn ghi, import, push và rollback bị ảnh hưởng. Duy trì chuyển đổi qua lỗi và retry, các Environment khác tiếp tục hoạt động.
- Giao Recovery Authority theo Environment cho Owner có thẩm quyền. Một Owner trong cùng Project có thể dùng chung Recovery Kit offline cho các Environment được giao. Phải công bố toàn bộ phạm vi thực sự phục hồi được và đánh giá cả phạm vi ấy nếu mất hoặc nghi lộ bộ. Khác người phụ trách hoặc yêu cầu tách biệt thì dùng bộ riêng. Khóa nội dung vẫn độc lập.

### Kiểm chứng còn chờ

[Danh mục quyết định](adr/README.md) tách phê duyệt kiến trúc khỏi lựa chọn triển khai. TV-01 kiểm chứng lưu phiên, TV-02 kiểm chứng KDF và khả năng tương thích client. Cả hai chưa được thực hiện. Chỉ xem xét triển khai F01 sau kiểm chứng và cấp quyền riêng. Trước beta phải kiểm chứng recovery, đối soát restore và tách tài khoản PostgreSQL runtime khỏi bootstrap theo [Security Baseline](security-baseline.md).

## 5. Version Matrix (xác minh ngày `2026-12-16`)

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

*(Tag trong Dockerfile/Compose vẫn dùng version tag cố định, chưa pin `@sha256` trực tiếp.)*
