# nest-lab

Dịch vụ REST API quản lý công việc (**Tasks**) và nhật ký thao tác (**Audit Logs**) xây dựng bằng **NestJS v12** và **PostgreSQL** (`pg` Pool thuần, không dùng ORM).

Dự án tập trung minh họa một kiến trúc backend gọn, rõ ràng và gần với thực tế vận hành: validation đầu vào, SQL transaction giữa nhiều bảng, bảo vệ route bằng API key, giới hạn tần suất request (rate limiting), chuẩn hóa format lỗi, logging độ trễ request, health check database, tài liệu Swagger/OpenAPI và kiểm thử tự động với Vitest.

---

## Công nghệ sử dụng

- **Framework:** NestJS v12 (TypeScript, ESM)
- **Database:** PostgreSQL (`pg` connection pool)
- **Validation & Transform:** `class-validator`, `class-transformer`
- **API Docs:** `@nestjs/swagger` + `swagger-ui-express`
- **Testing:** Vitest + Supertest
- **Lint & Format:** `oxlint`, `prettier`
- **Container:** Docker & Docker Compose (`node:22-alpine`, `postgres:16-alpine`)

---

## Cấu trúc thư mục

```text
src/
├── main.ts                                 # Bootstrap app, CORS, global pipe/interceptor/filter, Swagger (/docs)
├── app.module.ts                           # Root module, ConfigModule, APP_GUARD (ApiKeyGuard), RateLimitMiddleware, GET /
├── config/
│   └── env.validation.ts                   # Kiểm tra hợp lệ PORT và DB_PORT (1..65535)
├── database/
│   └── database.module.ts                  # Khởi tạo PG_POOL (global), tự tạo bảng tasks & task_logs khi boot, đóng pool khi shutdown
├── common/
│   ├── decorators/public.decorator.ts      # Decorator @Public() bỏ qua kiểm tra API key
│   ├── guards/api-key.guard.ts             # Guard kiểm tra header x-api-key theo biến API_KEY
│   ├── middleware/rate-limit.middleware.ts # Giới hạn 60 req / 60s theo IP (in-memory)
│   ├── interceptors/logging.interceptor.ts # Log METHOD URL STATUS +durationMs
│   └── filters/http-exception.filter.ts    # Chuẩn hóa mọi lỗi HTTP và lỗi 500 về cùng format JSON
├── health/
│   ├── health.module.ts
│   └── health.controller.ts                # GET /health (@Public): ping PostgreSQL và đo dbLatencyMs
├── logs/
│   ├── logs.module.ts
│   └── logs.service.ts                     # Ghi và truy vấn lịch sử thao tác trên bảng task_logs
└── tasks/
    ├── tasks.module.ts
    ├── tasks.controller.ts                 # Các endpoint CRUD /tasks và /tasks/:id/logs
    ├── tasks.service.ts                    # Nghiệp vụ query phân trang, transaction tạo/toggle task, xóa task
    ├── tasks.service.spec.ts               # Unit test cho TasksService (mock PG_POOL & LogsService)
    └── dto/
        ├── create-task.dto.ts              # Validate & trim title (tối đa 200 ký tự)
        └── list-tasks-query.dto.ts         # Validate page, limit (1..100), completed ('true' | 'false')

test/
├── app.e2e-spec.ts                         # E2E test cho GET /
├── health.e2e-spec.ts                      # E2E test cho GET /health (mock PG_POOL)
├── tasks.e2e-spec.ts                       # E2E test cho /tasks (mock PG_POOL)
└── tasks.integration.spec.ts               # Integration test chạy trực tiếp trên PostgreSQL thật (kể cả concurrency)
```

---

## Luồng xử lý một HTTP Request

Mọi request đi vào ứng dụng lần lượt qua các lớp sau:

1. **CORS** (`src/main.ts`)
   Đọc danh sách origin từ biến `CORS_ORIGIN` (tách bởi dấu phẩy), cho phép các method `GET, HEAD, PUT, PATCH, POST, DELETE, OPTIONS`, header `Content-Type, Authorization, x-api-key` và `credentials: true`. Nếu `CORS_ORIGIN` rỗng, CORS bị tắt (`origin: false`).
2. **Rate Limiting** (`RateLimitMiddleware`)
   Áp dụng cho tất cả route `*` (bỏ qua `/health` và `/docs*`). Giới hạn tối đa **60 request / 60 giây** theo IP trong `Map` nội bộ. Vượt ngưỡng sẽ trả `429 Too Many Requests` kèm header `Retry-After`, `X-RateLimit-Limit`, `X-RateLimit-Remaining`.
3. **Authentication** (`ApiKeyGuard` gắn global qua `APP_GUARD`)
   - Route có `@Public()` (`GET /`, `GET /health`) được cho qua trực tiếp.
   - Nếu biến môi trường `API_KEY` **không được đặt**, guard bỏ qua kiểm tra (thuận tiện khi chạy dev/test tối giản).
   - Nếu `API_KEY` **được đặt**, request bắt buộc phải có header `x-api-key` khớp chính xác, nếu không sẽ trả `401 Unauthorized`.
4. **Validation & Transformation** (`ValidationPipe`)
   Bật `whitelist: true` (loại bỏ field thừa không khai báo trong DTO) và `transform: true` (ép kiểu query/param và chạy `@Transform`, ví dụ trim khoảng trắng `title`).
5. **Logging** (`LoggingInterceptor`)
   Đo thời gian thực thi bằng `performance.now()` và ghi log dạng `GET /tasks 200 +3.4ms`.
6. **Exception Formatting** (`AllExceptionsFilter`)
   Bắt mọi exception (kể cả lỗi ngoài `HttpException`), log stack trace nếu lỗi `>= 500` và trả JSON thống nhất:
   ```json
   {
     "success": false,
     "statusCode": 400,
     "message": ["title should not be empty"],
     "path": "/tasks",
     "timestamp": "2026-12-07T15:00:00.000Z"
   }
   ```

---

## Cơ sở dữ liệu & SQL Transactions

Khi module `DatabaseModule` khởi động (`onModuleInit`), ứng dụng tự động tạo 2 bảng nếu chưa tồn tại:

- **`tasks`**
  - `id` (`SERIAL PRIMARY KEY`)
  - `title` (`TEXT NOT NULL`)
  - `completed` (`BOOLEAN NOT NULL DEFAULT FALSE`)
  - `created_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`)
- **`task_logs`**
  - `id` (`SERIAL PRIMARY KEY`)
  - `task_id` (`INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE`)
  - `action` (`TEXT NOT NULL` — `'CREATED'`, `'COMPLETED'`, `'REOPENED'`)
  - `created_at` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`)
  - Index: `idx_task_logs_task_id` trên `task_logs(task_id)`

**Cơ chế Transaction trong `TasksService`:**
- **`create(dto)`**: Mở `client` từ `PG_POOL` → `BEGIN` → `INSERT INTO tasks` → gọi `LogsService.record(task.id, 'CREATED', client)` dùng chung `client` → `COMMIT` (hoặc `ROLLBACK` nếu lỗi).
- **`toggle(id)`**: Mở transaction → `UPDATE tasks SET completed = NOT completed WHERE id = $1 RETURNING ...` → nếu không có dòng nào thì `ROLLBACK` và ném `404 NotFoundException`; ngược lại ghi log `'COMPLETED'` (nếu `completed === true`) hoặc `'REOPENED'` rồi `COMMIT`. Việc đảo trạng thái trực tiếp bằng biểu thức SQL `NOT completed` giúp an toàn khi có nhiều request `PATCH` đồng thời.
- **`remove(id)`**: Xóa dòng trong `tasks`; toàn bộ log thuộc task đó tự động bị xóa theo `ON DELETE CASCADE`.

---

## Danh sách API Endpoints

Khi bật `API_KEY` trong môi trường, các endpoint thuộc nhóm **Tasks** yêu cầu header `x-api-key: <API_KEY>`.

| Method | Path | Public | Mô tả |
| --- | --- | --- | --- |
| `GET` | `/` | Có | Trả về trạng thái service và danh sách endpoint chính (`/health`, `/docs`, `/tasks`) |
| `GET` | `/health` | Có | Chạy `SELECT 1` kiểm tra PostgreSQL, trả `200` (`database: "up"`, `dbLatencyMs`, `uptimeSec`) hoặc `503` (`database: "down"`) |
| `GET` | `/docs` | Có | Giao diện Swagger UI |
| `GET` | `/tasks` | Không | Lấy danh sách task có phân trang (`page`, `limit`) và lọc (`completed=true\|false`) |
| `POST` | `/tasks` | Không | Tạo task mới (`{ "title": "..." }`) và tự ghi log `CREATED` |
| `PATCH` | `/tasks/:id` | Không | Đảo trạng thái `completed` của task và tự ghi log `COMPLETED` / `REOPENED` |
| `DELETE` | `/tasks/:id` | Không | Xóa task theo `id` (kèm xóa cascade `task_logs`) |
| `GET` | `/tasks/:id/logs` | Không | Lấy lịch sử audit log theo `id` của task (trả `404` nếu task không tồn tại) |

### Ví dụ gọi nhanh bằng `curl`

```bash
# Tạo task mới
curl -X POST http://localhost:3001/tasks \
  -H "Content-Type: application/json" \
  -H "x-api-key: dev-secret-key" \
  -d '{"title": "Hoàn thiện tài liệu API"}'

# Lấy danh sách task trang 1, lọc chưa hoàn thành
curl "http://localhost:3001/tasks?page=1&limit=10&completed=false" \
  -H "x-api-key: dev-secret-key"

# Đảo trạng thái completed
curl -X PATCH http://localhost:3001/tasks/1 \
  -H "x-api-key: dev-secret-key"

# Xem audit logs của task
curl http://localhost:3001/tasks/1/logs \
  -H "x-api-key: dev-secret-key"
```

> **Lưu ý khi thử trên Swagger (`/docs`):** `src/main.ts` đã khai báo scheme `api-key` (`x-api-key`) cho nút **Authorize**, nhưng chưa gắn `@ApiSecurity('api-key')` trên `TasksController` hoặc `.addSecurityRequirements('api-key')` trong `DocumentBuilder`. Vì vậy nếu bật `API_KEY`, Swagger UI hiện chưa tự gắn header `x-api-key` khi bấm *Execute* trừ khi bổ sung decorator/config đó.

---

## Biến môi trường

| Biến | Mặc định | Bắt buộc | Mô tả |
| --- | --- | --- | --- |
| `PORT` | `3001` | Không | Cổng HTTP server (`1..65535`) |
| `CORS_ORIGIN` | *(rỗng — tắt CORS)* | Không | Danh sách origin cho phép, phân tách bởi dấu phẩy (ví dụ `http://localhost:3000`) |
| `API_KEY` | *(rỗng — không kiểm tra)* | Không | Khóa bắt buộc gửi qua header `x-api-key` |
| `DATABASE_URL` | *(rỗng)* | Không | Chuỗi kết nối PostgreSQL đầy đủ; nếu có sẽ ưu tiên dùng thay cho nhóm biến `DB_*` |
| `DB_HOST` | `localhost` | Không | Host PostgreSQL |
| `DB_PORT` | `5432` | Không | Cổng PostgreSQL (`1..65535`) |
| `DB_NAME` | `node_lab` | Không | Tên database |
| `DB_USER` | `postgres` | Không | User PostgreSQL |
| `DB_PASSWORD` | `postgres` | Không | Mật khẩu PostgreSQL |

---

## Cài đặt & Chạy dự án

### Cách 1: Chạy trực tiếp trên máy (Node + PostgreSQL)

1. Tạo file `.env` ở thư mục gốc (vì script `start` / `start:dev` dùng `--env-file .env`):
   ```env
   PORT=3001
   CORS_ORIGIN=http://localhost:3000
   DB_HOST=localhost
   DB_PORT=5432
   DB_NAME=node_lab
   DB_USER=postgres
   DB_PASSWORD=postgres
   API_KEY=dev-secret-key
   ```
2. Đảm bảo PostgreSQL đang chạy (có thể bật nhanh chỉ service DB bằng Docker):
   ```bash
   docker compose up -d postgres
   ```
3. Cài dependencies và chạy app:
   ```bash
   pnpm install
   pnpm run start:dev
   ```
   Các lệnh chạy khác:
   - `pnpm start`: Chạy bình thường (không watch)
   - `pnpm run start:debug`: Chạy debug + watch
   - `pnpm run build && pnpm run start:prod`: Build ra `dist/` và chạy production

### Cách 2: Chạy toàn bộ bằng Docker Compose

`docker-compose.yml` dựng cả `postgres:16-alpine` (`nest-lab-pg`) và `api` (`nest-lab-api` trên cổng `3001`, mặc định `CORS_ORIGIN=http://localhost:3000`, `API_KEY=dev-secret-key`):

```bash
# Build và chạy ở foreground
docker compose up --build

# Hoặc chạy ngầm
docker compose up -d --build

# Dừng container
docker compose down
```

---

## Kiểm thử & Kiểm tra code

```bash
# Chạy toàn bộ *.spec.ts (gồm unit test, e2e test và integration test)
pnpm test

# Chạy chỉ các file *.e2e-spec.ts (mock database, không cần PostgreSQL thật)
pnpm run test:e2e

# Kiểm tra lint (oxlint) & build
pnpm run lint
pnpm run build

# Format code
pnpm run format
```

> **Lưu ý:** `pnpm test` (`vitest.config.ts` khớp `**/*.spec.ts`) sẽ chạy cả `test/tasks.integration.spec.ts`, file này kết nối tới **PostgreSQL thật** theo cấu hình môi trường hiện tại. Nếu chưa bật PostgreSQL, hãy chạy `pnpm run test:e2e` hoặc chỉ định file cụ thể như `pnpm vitest run src/tasks/tasks.service.spec.ts`.
