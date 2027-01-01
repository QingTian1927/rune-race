# Kế hoạch: Rune Race self-host (bỏ Supabase / Render)

Mục tiêu: một tiến trình Node duy nhất, chạy được ở máy cá nhân hoặc server nhỏ.
Nó phục vụ web build, API, Socket.IO, và lưu dữ liệu trong một file SQLite.
Không còn phụ thuộc Supabase, Render, email hay Google OAuth.

## 1. Những gì đã xác nhận trong code

- Game state (lobby, game, chat, matchmaking, bot) nằm trong RAM của server Fastify, không phụ thuộc DB.
- **Web không gọi bảng Supabase nào**. Web chỉ dùng `supabase.auth` (khoảng 15 file). Toàn bộ truy cập dữ liệu đi qua server, nên chỉ cần thay ở server cộng với lớp auth phía web.
- Phía server có khoảng 53 lệnh `.from()`/`.rpc()` trong 15 file, và 13 file migration trong `supabase/migrations/`.
- Server chỉ lưu dữ liệu cho id dạng UUID (`isUuidLike`), còn id `anon-...` thì không. Nếu auth cục bộ cấp UUID v4 thì các điều kiện này giữ nguyên.
- `shop.ts` (mua đồ) và `coin-settlement.ts` (thưởng coin cuối ván) hiện làm kiểu đọc rồi ghi nhiều bước, không có transaction, nên có thể chạy đua. Với SQLite có thể làm atomic.
- Đã có sẵn `pnpm dev:host` và xử lý `randomUUID` trên HTTP LAN trong `playerSession.ts`, tức là chơi qua LAN bằng HTTP đã được tính đến.
- `scripts/reports/` (dữ liệu người dùng thật) đã nằm trong `.gitignore`.

## 2. Quyết định thiết kế (mặc định, có thể đổi)

| Chủ đề | Quyết định | Lý do |
|---|---|---|
| Kiến trúc | 1 server tự chạy + SQLite | Đơn giản nhất, không đổi logic game |
| SQLite driver | `node:sqlite` (có sẵn trong Node >= 22.13) đặt sau interface `Storage` | Không cần module native; có thể đổi sang `better-sqlite3` nếu cần |
| Danh tính | Khách tự tạo (UUID) + tài khoản `username + mật khẩu` (tùy chọn) | Không cần email/OAuth; giữ luồng "chơi trước, đăng ký sau" |
| Token | HMAC-signed (secret tự sinh lần chạy đầu, lưu trong DATA_DIR) | Không cần thư viện nặng |
| Hash mật khẩu | `crypto.scrypt` | Không cần dependency native |
| Admin app | Bỏ | Self-host cá nhân không cần dashboard |
| Analytics rollup | Bỏ; chỉ giữ thống kê trên `profiles` | Rollup chỉ phục vụ admin |
| Feature flags / site banner / account nudge | Bỏ | Không cần khi tự chạy |
| P2P WebRTC | Không làm | Công lớn, lợi ích không hơn server tự chạy |

## 3. Các giai đoạn

### Giai đoạn 0 - BỎ QUA (quyết định: không giữ dữ liệu Supabase cũ)

- [x] Tag `supabase-final` đã tạo ở commit `baf1a26` (local) để còn quay lại bản dùng Supabase.
- Không dump dữ liệu; project Supabase đang bị pause và được bỏ mặc.

### Giai đoạn 1 - Lớp Storage + SQLite (không đổi hành vi) - XONG

- [x] `apps/server/src/storage/`: interface `Storage` ([types.ts](../apps/server/src/storage/types.ts)), schema nhúng trong TS với `PRAGMA user_version` ([schema.ts](../apps/server/src/storage/schema.ts)), bản `node:sqlite` ([sqlite-storage.ts](../apps/server/src/storage/sqlite-storage.ts)).
- [x] Bảng: `users` (đã có sẵn cột `username`, `password_hash` cho giai đoạn 2), `profiles`, `player_cosmetics`, `coin_spend_transactions`, `game_results`. `profiles.id` là khóa ngoại tới `users.id`, nên id chưa từng xác thực không bao giờ có profile/coins.
- [x] Mua đồ: một `UPDATE ... WHERE coins >= giá` trong transaction `BEGIN IMMEDIATE`. Thưởng coin: `game_results` có khóa chính `(player_id, game_id)`, gọi lại cho cùng ván thì bỏ qua (cả coin lẫn thống kê).
- [x] `shop.ts`, `profile.ts`, `player.ts`, `http/auth.ts` (link-anon), kết thúc ván và thời gian chơi đều đi qua `Storage`. Tên field của API giữ nguyên để web không phải đổi.
- [x] `AnalyticsService` thay bằng `PlayStatsService` (3 hàm: vào lobby, rời lobby, kết thúc ván). Bỏ event-writer, rollup, live-counters.
- [x] `lib/auth.ts` trả về `AuthUser` cục bộ (adapter Supabase tạm thời); giai đoạn 2 chỉ cần thay `authenticateAccessToken`.
- [x] Đã gỡ: route admin (analytics, settings, users-report), feature flags/site banner thật (hai route public trả giá trị tĩnh: nudge tắt, không banner), `ensure-profile`, `profile-db`.
- [x] Test: 17 test storage, 6 test thống kê ván, 4 test route shop (402/409/403). `pnpm test:server` 55/55 xanh, `tsc` sạch, build + chạy `node dist/index.js` với `DATA_DIR` tạm thấy `/health`, `/ready` ok và file `rune-race.db` được tạo.

**Khác kế hoạch ban đầu**:

- Dùng **`node:sqlite`** (có sẵn trong Node, không cần cài thêm) thay vì `better-sqlite3`: không cần module native, và lúc này `pnpm add` còn bị store cũ chặn. Yêu cầu Node >= 22.13 (đã nâng `engines`). Vì Vite 5/vitest 1 làm mất tiền tố `node:` của module này, code nạp nó bằng `require` và có file typings tạm `node-sqlite.d.ts` (bỏ được khi nâng `@types/node` lên 22+).
- Schema đặt trong TypeScript thay vì file `.sql`, vì `tsc` không copy `.sql` vào `dist/`.
- `link-anon` giờ chỉ gộp được profile của **khách** (trước đây ai có id cũng gộp và xóa được tài khoản khác), và gộp luôn đồ đã mua (trước đây bị mất).
- Hiện tại **chưa chạy được end-to-end**: token vẫn do Supabase xác thực (đang pause), nên mọi route cần đăng nhập trả 401 cho tới giai đoạn 2.

### Giai đoạn 2 - Auth cục bộ phía server - XONG

- [x] Endpoint: `POST /api/auth/guest`, `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `PATCH /api/auth/password`, `POST /api/auth/link-anon` ([http/auth.ts](../apps/server/src/http/auth.ts)).
- [x] Token HMAC-SHA256 có version ([lib/auth-token.ts](../apps/server/src/lib/auth-token.ts)). **Token khách không hết hạn** (khách không có mật khẩu; hết hạn nghĩa là mất vĩnh viễn coin/đồ). Token tài khoản hết hạn sau 30 ngày; `GET /api/auth/me` cấp token mới.
- [x] Mật khẩu: `scrypt` bất đồng bộ (N=32768), tham số lưu trong chuỗi hash ([lib/credentials.ts](../apps/server/src/lib/credentials.ts)). Sai mật khẩu và sai tên đăng nhập trả cùng một phản hồi 401, đều tốn cùng thời gian CPU.
- [x] Secret ký token: `AUTH_SECRET` hoặc tự sinh `DATA_DIR/auth-secret` ([lib/auth-secret.ts](../apps/server/src/lib/auth-secret.ts)). File lỗi/không đọc được thì **báo lỗi, không bao giờ sinh lại**.
- [x] Giới hạn tần suất theo IP (tạo khách, đăng ký, đăng nhập) và theo tài khoản (đăng nhập, đổi mật khẩu). Sau reverse proxy đặt `TRUST_PROXY=true`.
- [x] Đã xóa `lib/supabase-server.ts` và gỡ `@supabase/supabase-js` khỏi `apps/server` (web/admin vẫn còn dùng cho tới giai đoạn 3 và 7).
- [x] **Id người chơi không phải là thông tin xác thực** (id bị lộ qua snapshot lobby): socket/HTTP không có token không được dùng id của một tài khoản có thật (`resolveClaimedPlayerId`); id kiểu `anon-...` vẫn dùng được. `link-anon` giờ nhận **token của khách** (`anonToken`), không nhận id.
- [x] Đăng ký khi đang có token khách sẽ **nâng cấp tại chỗ** (giữ id, coin, đồ và tên hiển thị; không bao giờ lấy tên đăng nhập làm tên hiển thị). Đang đăng nhập tài khoản thật mà đăng ký tiếp: 409.
- [x] Test: 85/85 xanh (token, mật khẩu, rate limit, storage, các route auth, chống mạo danh id). Đã chạy thử bản build thật qua HTTP và Socket.IO: tạo khách, nâng cấp, đăng nhập, socket đúng/sai token, khởi động lại vẫn dùng được token cũ.

**Hợp đồng phản hồi** (guest / register / login / me, dùng cho giai đoạn 3):

```json
{ "token": "…", "user": { "id": "uuid", "username": "alice | null", "isAnon": false, "displayName": "Alice | null" } }
```

Lỗi có dạng `{ "error": "...", "code": "USERNAME_TAKEN | INVALID_USERNAME | INVALID_PASSWORD | INVALID_CREDENTIALS | ALREADY_SIGNED_IN | RATE_LIMITED | ..." }`. Tên đăng nhập: 3-20 ký tự `[A-Za-z0-9_.-]`, không phân biệt hoa/thường. Mật khẩu 8-128 ký tự.

**Còn thiếu / cần biết**:

- Không có quên mật khẩu (không có email). Cách xử lý cho self-host là một lệnh `reset-password <username>` chạy trên máy host (làm ở giai đoạn 4).
- Đổi mật khẩu chưa thu hồi các token cũ của tài khoản (token vẫn hợp lệ tới khi hết hạn 30 ngày).
- **Sao lưu `DATA_DIR/auth-secret` cùng với `rune-race.db`.** Chỉ sao lưu DB thì mọi tài khoản khách mất quyền truy cập vĩnh viễn. Cần ghi vào tài liệu self-host (giai đoạn 5/7).
- Giới hạn đăng nhập theo tài khoản đếm mọi lần thử, nên ai biết tên đăng nhập có thể khóa tài khoản đó 1 phút bằng 8 request. Chấp nhận được trong LAN; cách sửa đúng là chỉ đếm lần thất bại.
- Socket không có token vẫn có thể dùng id `anon-...` hoặc id bot của người khác (cả hai lộ trong snapshot lobby). Không liên quan tới coin; có từ trước giai đoạn này.
- Socket giữ `userId` từ lúc bắt tay. Sau khi `link-anon` xóa khách, socket đang kết nối bằng khách đó vẫn hoạt động với id đã bị xóa cho tới khi kết nối lại. Client ở giai đoạn 3 phải kết nối lại bằng token mới sau khi gộp.
- Web chưa nói chuyện được với server cho tới giai đoạn 3: token Supabase không còn được chấp nhận.

### Giai đoạn 3 - Web dùng auth mới - XONG

- [x] [lib/authClient.ts](../apps/web/src/lib/authClient.ts) thay `supabase.ts`: phiên lưu trong `localStorage` (`rune-race-session`), đồng bộ giữa các tab, đổi tài khoản thì tự ngắt socket cũ (socket giữ danh tính từ lúc bắt tay). Client từ chối phản hồi không đúng dạng phiên (ví dụ HTML do proxy sai trả về).
- [x] `useAuth` dùng `useSyncExternalStore` (an toàn với prerender/SSR); `signIn` tự gộp phiên khách của thiết bị vào tài khoản qua `link-anon` (dùng token khách); `signUp` gửi kèm token khách nên nâng cấp tại chỗ.
- [x] Đã sửa: `ensureOnlineSession`, `authUser`, `authUserId` (`isLikelyUserId`), `mapAuthError`, `api.ts`, `usePlayerProfile`, `AuthLogin`, `AuthSignup`, `PlayPage`, `LobbyPage`, `ProfileEdit` (bỏ email, thêm **đổi mật khẩu**, hiện tên đăng nhập chỉ-đọc), `ProfileView`, `ShopPage`, `App`.
- [x] Đã bỏ: Google, email, popup nhắc đăng ký (`AccountNudgeModal`, `useFeatureFlags`, `accountNudge`), cảnh báo in-app browser, cooldown đăng ký, `@supabase/supabase-js` khỏi `apps/web`, route `GET /api/public/feature-flags` phía server.
- [x] Form đăng ký: tên đăng nhập, tên hiển thị, họ tên và SĐT (tùy chọn), mật khẩu (>= 8 ký tự). Form đăng nhập: tên đăng nhập + mật khẩu.
- [x] Chống tạo trùng khách: `createGuest` dùng chung một request đang bay (StrictMode chạy effect hai lần, hoặc lưu tên đua với vào phòng) để không sinh tài khoản khách mồ côi.
- [x] Socket bị từ chối `AUTH_INVALID` (token hết hạn, mất secret, DB bị xóa) thì client revalidate và đăng xuất nếu server trả 401.
- [x] Gộp khách thất bại do mạng/server: token khách được giữ ở `rune-race-pending-guest` và gộp lại ở lần mở app sau khi đã đăng nhập (4xx thì bỏ vì khách đã mất/không hợp lệ).
- [x] Đã xóa 3 khai báo không dùng có từ trước (`BoardPieces.tsx` x2, `HouseModel.tsx` x1): `tsc` của `apps/web` và `apps/admin` giờ đều sạch.
- [x] Kiểm tra: `vite build` (kèm prerender 7 trang) thành công sau thay đổi cuối; chạy thật server + web dev trên trình duyệt: tạo khách (vào phòng, socket kết nối), đăng ký nâng cấp tại chỗ (giữ id và tên), đăng xuất, đăng nhập sai (báo lỗi) rồi đúng (không phân biệt hoa/thường), khách thứ hai bị gộp (token khách cũ thành 401), phiên lưu hỏng tự bị xóa khi tải lại. **Mở link phòng khi chưa có phiên** (một bot host giữ phòng): đúng 1 request tạo khách, trang báo "Đã kết nối" sau khi socket kết nối lại bằng token mới, host chỉ thấy người vào một lần (slot `anon-` cũ bị dọn).

**Còn tồn đọng**:

- Chưa có test tự động cho web (package web chưa có vitest); phần web mới chỉ được kiểm tra bằng build + chạy tay như trên. Chưa thử trên giao diện: luồng đổi mật khẩu (server đã có test), ván đấu thật giữa hai người, đường gộp-thử-lại của khách (`rune-race-pending-guest`) và `AUTH_INVALID` (code đã viết nhưng chưa được chạy thử).
- Console có lỗi hydration React #418/#423 khi tải trang bằng `vite preview` (server SPA fallback trả `index.html` đã prerender trang chủ cho mọi route như `/play`). Chưa xác minh là có từ trước hay không: **kiểm tra lại ở giai đoạn 4**, khi server phục vụ `dist` với fallback cho mọi route.
- CSS của popup nhắc đăng ký và banner in-app browser (`account-nudge*`, `iab-play-banner*` trong `rune-race-sky.css`) vẫn còn nhưng không còn được dùng. Banner site (`/api/public/site-banner`) vẫn gọi và luôn trả "không có banner". Cả hai dọn ở giai đoạn 7.
- Tài liệu `apps/web/docs/*`, `docs/legal/*`, `pageSeo.ts`, `legalDocuments.ts` vẫn nhắc Supabase/Google/Render (giai đoạn 7).
- `vite preview` không proxy API với cấu hình hiện tại, nên muốn chạy thử bản build phải dùng `vite` (dev) hoặc đợi giai đoạn 4 (server phục vụ web).
- Phiên khách cũ của Supabase trong `localStorage` (khóa `sb-...`) không còn dùng; người chơi cũ sẽ bắt đầu như khách mới.

### Giai đoạn 4 - Server phục vụ luôn web - XONG

- [x] [http/web-app.ts](../apps/server/src/http/web-app.ts) (`@fastify/static` 7): phục vụ `apps/web/dist` cùng origin. Trang prerender (`/about`, `/guide`, `/privacy`, `/terms`... có hoặc không dấu `/` cuối) trả đúng trang của nó; route phía client (`/play`, `/lobby/:id`...) trả `index.html`; `/assets/*` được cache vĩnh viễn, HTML luôn `no-cache`. File thiếu, `/api/*`, `/socket.io/*` và request không phải GET trả 404 JSON thay vì app shell. Không thoát ra ngoài thư mục build (thử `..%2f`, `%2e%2e`, `%00`).
- [x] Không có bản build web thì server vẫn chạy ở chế độ chỉ-API (như `pnpm dev`) và in gợi ý.
- [x] Biến môi trường: `HOST` (mặc định `0.0.0.0`), `WEB_DIST`, `PORT`, `DATA_DIR`. `ADMIN_ORIGIN` đã bỏ; `CLIENT_ORIGIN` chỉ cần khi giao diện host ở nơi khác (đã comment sẵn trong `.env.example`).
- [x] Khi khởi động in địa chỉ truy cập: `localhost` và các địa chỉ LAN, card mạng thật lên trước, card ảo (WSL, VirtualBox, Hyper-V, Docker...) gắn nhãn "probably not reachable" ([lib/network-addresses.ts](../apps/server/src/lib/network-addresses.ts)).
- [x] `pnpm reset-password <tên> [mật khẩu]` ([cli/reset-password.ts](../apps/server/src/cli/reset-password.ts)): tự sinh mật khẩu nếu không đưa, chạy được khi server đang bật.
- [x] Script gốc: `pnpm start` (build tất cả rồi chạy), `pnpm start:server` (chỉ chạy), `pnpm build:app`, `pnpm reset-password`.
- [x] `main.tsx` chỉ hydrate khi route hiện tại thật sự được prerender; các route khác (`/play`...) render mới. Nhờ vậy hết lỗi hydration React #418/#423 mà `index.html` (chứa trang chủ prerender) gây ra khi được dùng làm app shell.
- [x] Tài liệu người dùng: [docs/self-hosting.md](self-hosting.md) (chạy, cấu hình, sao lưu `rune-race.db` **cùng** `auth-secret`, đặt lại mật khẩu, mở ra Internet qua reverse proxy HTTPS).
- [x] (Đã làm ở giai đoạn 1) `/health` và `readiness.ts` kiểm tra SQLite bằng `SELECT 1`.
- [x] Kiểm tra: 104 test server xanh (thêm test phục vụ web, reset-password, địa chỉ mạng); `pnpm build:app` thành công; chạy bản build thật: các route ở trên đúng, qua cả `127.0.0.1` lẫn địa chỉ LAN; CLI đổi mật khẩu rồi đăng nhập (cũ 401, mới 200), báo lỗi đúng cho user không tồn tại / thiếu tham số. Trên trình duyệt qua **địa chỉ LAN bằng HTTP thường**: console không lỗi, tạo khách + phòng, socket kết nối, thêm bot, chọn màu, sẵn sàng, ván bắt đầu và màn hình game hiện lượt chơi.

- [x] **Ván chơi tới khi kết thúc** (script Socket.IO, 2 người, tắt rune): ván kết thúc sau ~6 giây (26 nước đi do script chọn), `recordGameResult` ghi đúng: người thắng `games 1, wins 1, coins 800`, người thua `games 1, losses 1, coins 200`. Một người là tài khoản đã đăng ký (nâng cấp từ khách), người kia là khách.
- [x] `pnpm reset-password alpha_user <mật khẩu>` và `pnpm reset-password -- ALPHA_USER` chạy được qua hai lớp pnpm (CLI bỏ `--` đứng đầu); mật khẩu cũ bị từ chối, mật khẩu mới đăng nhập được.
- [x] Hydration: `/`, `/about`, `/privacy/en/` (route được prerender) tải với console sạch, `/play` (route client) không còn lỗi #418.
- [x] `VITE_API_URL` trong `.env` đang để trống và bundle không chứa địa chỉ `localhost`/`onrender.com`, nên bản build dùng được từ thiết bị khác (đã ghi vào `docs/self-hosting.md` rằng biến này phải để trống lúc build).
- [x] Header cache: quyết định theo đường dẫn **bên trong** thư mục build (trước đây một thư mục cha tên `assets` làm `index.html` bị cache vĩnh viễn); có test.

**Chưa kiểm tra / cần biết**:

- Chưa thử từ một **thiết bị thứ hai thật** trong LAN (mới thử qua địa chỉ LAN của chính máy host và qua script); tường lửa Windows có thể chặn lần đầu, xem `docs/self-hosting.md`. Chưa có hai trình duyệt thật chơi với nhau; ván hoàn chỉnh được chạy bằng script, còn bản dùng giao diện mới tới lúc ván bắt đầu.
- `pnpm start` chạy `vite build`, mà bước này ghi đè `apps/web/public/sitemap.xml` (ngày `lastmod`) — một file được git theo dõi, nên sau khi build `git status` sẽ hiện nó bị sửa.
- `render.yaml` và `build:render` còn nguyên cho tới giai đoạn 7.

### Giai đoạn 5 - Đóng gói - XONG

- [x] [Dockerfile](../Dockerfile) nhiều tầng (build bằng pnpm, runtime là `node:24-slim` chạy bằng user `node`, có `HEALTHCHECK`), [docker-compose.yml](../docker-compose.yml) với volume `rune-race-data` cho `/data`, [.dockerignore](../.dockerignore). Phụ thuộc production được `pnpm deploy --prod --legacy --config.node-linker=hoisted` tạo thành thư mục thật (không symlink/junction) nên chép giữa các image, hoặc nén zip, đều an toàn.
- [x] Bản portable: `pnpm package:portable` ([scripts/make-portable.mjs](../scripts/make-portable.mjs)) tạo `release/rune-race-portable-<os>-<cpu>/` và `.zip` (~123 MB, zip ~48 MB) gồm Node, server, web, `start.bat`/`start.sh`, `reset-password.bat`/`.sh`, `README.txt`. Từ chối đóng gói nếu thấy file `.env*`. Chỉ chạy trên đúng OS/CPU của máy tạo ra nó.
- [x] Tài liệu: [docs/self-hosting.md](self-hosting.md) có thêm cách chạy bằng Docker (cập nhật, đặt lại mật khẩu, sao lưu/khôi phục volume) và bản portable.
- [x] Banner trong container không in địa chỉ nội bộ của Docker mà nhắc dùng IP của máy chủ (`RUNE_RACE_CONTAINER`, `PUBLISHED_PORT`); card ảo cũng được nhận diện theo tiền tố MAC (VirtualBox, VMware, Hyper-V, Docker...).
- [x] **Asset**: `apps/web/dist` chỉ 7.5 MB. Web **không dùng** thư mục `assets/KayKit_*` (105 MB, không được import ở đâu cả; mô hình 3D thật nằm trong `public/assets/models/*.glb`, đã được git theo dõi). Vì vậy việc chúng bị `.gitignore` không ảnh hưởng bản build sạch. Giấy phép KayKit là CC0 (dùng thương mại được, không bắt buộc ghi công). `.dockerignore` loại chúng ra khỏi build context.
- [x] **`apps/web/assets/music/永冬 - Summer Day.m4a`** (chưa commit): không được code tham chiếu, nên không nằm trong bản build/Docker/portable; không rõ giấy phép. Đừng commit hay phát hành nếu chưa chắc mình được phép dùng.
- [x] Kiểm tra thật: build image Docker và chạy bằng `docker compose` (healthy, trang chủ, route client, glb, đăng ký, đặt lại mật khẩu trong container, user `node`, không có file `.env` trong image, khởi động lại vẫn giữ tài khoản và token vì volume giữ cả `rune-race.db` lẫn `auth-secret`); thử lệnh sao lưu volume. Giải nén zip portable vào đường dẫn có dấu cách, chạy `start.bat`: web, API, dữ liệu tạo cạnh app, `reset-password.bat` đều chạy.

- [x] Rò rỉ khi đóng gói: `pnpm deploy` chép cả thư mục `apps/server` kể cả file bị gitignore (từng thấy `.env`; và `DATA_DIR=./data` sẽ tạo `apps/server/data/rune-race.db` + `auth-secret`). Bản portable giờ chỉ giữ `dist`, `node_modules`, `package.json` (allow-list), và script từ chối đóng gói nếu thấy `.env*`, `auth-secret`, `*.db/-wal/-shm`; `.dockerignore` cũng loại `**/*.db*` và `**/auth-secret`. Đã thử bằng file mồi trong `apps/server/data`: không lọt vào zip.
- [x] `load-env` chỉ nạp `.env` khi thư mục đó đúng là gốc workspace (có `pnpm-workspace.yaml`): trong Docker (`/`) hay bản portable, một file `.env` lạ ở thư mục cha không thể đổi `AUTH_SECRET`, `PORT`...
- [x] Build Docker từ đúng tập file mà `git add -A` sẽ lấy (không file bị ignore, không `.env`, không KayKit) vẫn thành công.
- [x] Bản portable kèm `node/LICENSE` (giấy phép MIT của Node.js) nếu bản cài Node có file này.

**Việc cho giai đoạn 7**: `Dockerfile` có dòng `COPY apps/admin/package.json`: khi xóa `apps/admin` phải xóa dòng đó (cùng `render.yaml`, `build:render`), nếu không build image sẽ hỏng.

**Chưa kiểm tra / cần biết**:

- Chưa có commit nào cho cả 5 giai đoạn: một bản clone mới của repo hôm nay vẫn là bản cũ dùng Supabase. File nhạc `apps/web/assets/music/永冬 - Summer Day.m4a` (chưa commit, không rõ giấy phép) sẽ bị `git add -A` lôi vào commit; nên thêm vào `.gitignore` hoặc xóa trước khi commit.
- Chưa chạy bản portable trên một máy **khác** (chưa cài Node), chưa thử lệnh **khôi phục** volume, và bản `.sh` (macOS/Linux) cùng image trên máy không phải Windows; mới thử Docker trên Docker Desktop (Windows) và portable trên chính máy tạo ra nó.
- Windows có thể hỏi về tường lửa lần đầu chạy `start.bat`; người dùng phải cho phép mạng riêng.
- Zip trên Windows tự ghi từng entry bằng .NET với dấu `/` (không dùng `tar -a`, vì bsdtar của Windows bị crash trên cây `node_modules`; cũng không dùng `ZipFile.CreateFromDirectory` vì .NET của Windows PowerShell ghi dấu `\`, trái chuẩn ZIP). Đã giải nén thử bằng một chương trình khác (`tar -xf`, exit 0) rồi chạy `start.bat`. Thư mục `test/`, `tests/`, `__tests__/` trong `node_modules` bị loại (một fixture tên `snow ☃` làm bsdtar báo lỗi giải nén), và script từ chối đóng gói nếu còn tên file không phải ASCII in được hay chứa ký tự Windows cấm. Đường dẫn dài nhất trong zip 119 ký tự. Chưa thử mở bằng Explorer "Extract All" hay 7-Zip; script macOS/Linux dùng `tar -a` chưa được thử.
- Người nhận zip tải từ Internet sẽ gặp cảnh báo "Mark of the Web" trên `start.bat`; `README.txt` trong gói có hướng dẫn bỏ chặn.
- Bản portable chứa `node.exe` (Node.js, giấy phép MIT) của máy tạo ra nó và các thư viện npm; chưa rà giấy phép từng thư viện.
- Docker Desktop vốn chưa chạy khi bắt đầu giai đoạn này; tôi đã khởi động nó để kiểm thử và để nó chạy.

### Giai đoạn 6 - BỎ QUA (không có dữ liệu cũ để nhập)

### Giai đoạn 7 - Dọn dẹp và tài liệu - XONG

- [x] **Đã xóa (khỏi git, vẫn khôi phục được từ lịch sử và tag `supabase-final`)**: `supabase/` (migration + email template), `render.yaml`, `DEPLOY.md`, `vercel.json`, `apps/admin/` (cả thư mục build/`node_modules` còn sót), `apps/web/public/_redirects`, file xác minh Google Search Console, `sitemap.xml`/`robots.txt` (và plugin vite sinh ra chúng — trước đây mỗi lần build lại sửa file được git theo dõi), site banner (web + route server + `packages/shared/src/site-banner.ts`), các hàm đọc metadata Supabase trong `packages/shared/src/auth.ts`, script `build:render`/`dev:admin`/`build:admin`.
- [x] `pnpm-lock.yaml` tạo lại (`pnpm install --fix-lockfile`): không còn `apps/admin` hay `supabase`; `pnpm install --frozen-lockfile` vẫn chạy. `Dockerfile` bỏ dòng `COPY apps/admin/package.json`.
- [x] CSS dư đã xóa khỏi `rune-race-sky.css` (popup nhắc đăng ký, banner in-app browser, thông báo Google); hai keyframes dùng chung với hộp thoại "bị kick" đổi tên `overlay-fade-in`/`dialog-rise`.
- [x] SEO: `SITE_URL` mặc định rỗng (không còn trỏ về `rune-race.onrender.com`); đặt `VITE_SITE_URL` nếu công khai máy chủ. `PRERENDER_PATHS` chuyển sang `lib/prerenderPaths.ts`.
- [x] `type-check` gốc giờ chạy cho `shared`, `game-engine`, `bot-ai` rồi `server` và `web` (trước đây chỉ web + admin; server chưa có script `type-check`).
- [x] Tài liệu cập nhật: `README.md` (viết lại phần tự chạy, bỏ link "Play now"/Render, lời tuyên bố "instance chính thức"), `docs/techstack.md`, `apps/server/docs/*` (http-api, overview, README, architecture, client-integration, socket-contract), `apps/web/docs/*` (README, architecture, backend-integration, runtime-flow), `.env.example`.
- [x] **`docs/legal/*` (4 file) đã viết lại cho khớp thực tế** (không còn Google/Supabase/Render/email; "người vận hành" là người chạy máy chủ; ghi rõ tài khoản là tên đăng nhập + mật khẩu hash scrypt; lúc đó còn ghi trang tải font/icon từ Google Fonts và jsDelivr — đã sửa lại sau khi web offline thật; bỏ điều khoản "mã nguồn không được sao chép" vì mâu thuẫn GPL v3). **Cần người chịu trách nhiệm đọc lại** — đây là văn bản pháp lý, tôi chỉ sửa cho đúng dữ kiện.
- [x] Kiểm tra sau dọn dẹp: `pnpm type-check` (shared, game-engine, bot-ai, server, web) sạch; test: server 105, game-engine 92, bot-ai 9 xanh; `pnpm build:app` thành công (dist 7.5 MB, không ghi file nào vào `apps/web/public`); chạy server thật: trang pháp lý hiển thị nội dung mới, tạo khách + vào phòng, không còn request `site-banner`/`feature-flags`, console không lỗi; chơi trọn một ván bằng script (thống kê + coin đúng); build lại image Docker (OK) và bản portable (OK, chạy từ zip giải nén).

**Còn tồn đọng / cần biết**:

- ~~Trang web tải phông chữ (Google Fonts) và biểu tượng (jsDelivr) từ Internet~~ — **đã sửa, xem "Web offline thật" bên dưới.**
- File `.env` cũ chưa bị đụng tới: `.env`, `apps/server/.env`, `apps/web/.env` còn khóa Supabase (`SUPABASE_SECRET_KEY`, `DATABASE_URL`...). Không còn code nào đọc chúng; nên xóa hoặc đổi khóa trên dashboard Supabase.
- Các thư mục script cục bộ đã bị gitignore (`scripts/import-users`, `scripts/backfill-*`, `scripts/redistribute-*`, `scripts/export-*`, `scripts/reports/`) vẫn nằm trên đĩa, không bị xóa vì có thể chứa dữ liệu người dùng và báo cáo cũ; chúng phụ thuộc Supabase nên không còn chạy được.
- `packages/shared/src/player-id.ts` còn hàm `isLegacyLocalPlayerId` không ai gọi.
- Tên các keyframes/class và vài chuỗi UI vẫn còn chữ "ẩn danh" (chơi ẩn danh = chơi khách); không sai nên giữ.

### Web offline thật - XONG

Trước đây trang tải phông chữ từ Google Fonts và biểu tượng từ jsDelivr, nên trong mạng LAN không có Internet giao diện mất font và icon. Đã rà soát: đó là hai nguồn ngoài duy nhất (code không dùng `Environment`/`Text`/`Html` của drei; các `.glb` không dùng Draco/KTX2 và không có URI từ xa; link Facebook ở trang About chỉ tải khi bấm).

- [x] Thêm `@fontsource/be-vietnam-pro` (400/500/600/700/800), `@fontsource/fredoka-one` và `bootstrap-icons` (ghim 1.11.3, đúng bản CDN cũ) vào `apps/web`, import trong `main.tsx`; bỏ `preconnect` và hai `<link>` CDN khỏi `index.html`. Dùng file CSS theo từng độ đậm vì chúng khai báo `unicode-range`, nên trình duyệt chỉ tải các subset (latin / latin-ext / vietnamese) mà trang cần.
- [x] `useGLTF.setDecoderPath('/draco/')`: bộ giải mã Draco mặc định của drei nằm trên CDN của Google. Hiện không model nào dùng Draco nên chưa bao giờ được gọi, nhưng chuỗi URL vẫn nằm trong bundle; chuyển về server để một model Draco thêm sau này không âm thầm phụ thuộc Internet (khi đó cần chép bộ giải mã vào `public/draco/`).
- [x] `bản build` tăng từ 7.5 lên 8.3 MB (17 file woff2 + 16 file woff dự phòng + icon).
- [x] Văn bản pháp lý (§9 chính sách riêng tư và điều khoản, bản Việt và Anh) và `docs/self-hosting.md` được sửa lại: không còn bên thứ ba nào nhận địa chỉ IP khi tải trang game.
- [x] Kiểm tra: build sạch, không còn `fonts.googleapis`/`jsdelivr` trong HTML/CSS của `dist` (chuỗi `gstatic` còn lại trong bundle JS là URL mặc định của drei, đã nói ở trên). Trên trình duyệt qua server: trang chủ và cả một phiên `/play` → phòng → ván (bàn cờ, 4 ngựa, xô, xúc xắc, âm thanh) chỉ gọi tới `localhost:3000` (44 request, 0 request Draco), mọi font face và `bootstrap-icons` ở trạng thái `loaded`, console không lỗi mới. Build lại image Docker (OK, có 17 woff2 trong image) và bản portable (OK, giải nén bằng `tar`, 17/17 woff2 được phục vụ).
- Giới hạn: tôi không ngắt mạng thật khi thử; bằng chứng là mọi request đều tới server cục bộ. Trình duyệt đã có sẵn font trong cache cũng không ảnh hưởng vì danh sách host lấy từ các request thực.
- Còn nguyên: `GET /api/profile/<id khách>` trả `404` (khách không có hồ sơ công khai) và hiện một dòng lỗi tài nguyên trong console khi vào ván có khách; có từ trước, không liên quan.

### Giai đoạn 8 - Chơi với máy hoàn toàn trong trình duyệt - XONG

- [x] **Kiểm tra**: `game-engine`, `bot-ai`, `shared` không dùng API riêng của Node (grep sạch); `game-engine` còn có sẵn điều kiện export `browser`. Nên chế độ chơi với máy chạy được hẳn trong tab.
- [x] **`LocalGame`** (`packages/bot-ai/src/local/local-game.ts`, export từ `@rune-race/bot-ai`): thay cho `GameStore` + `BotManager` của server cho đúng một ván. Giữ `GameState` chính thức, áp mọi lệnh qua game-engine, điều khiển bot theo đúng vòng lặp của `BotManager` (quyết định → chờ theo `getActionDelayMs` + thời gian animation → quyết định lại lúc chạy → thử lại tối đa 5 lần), áp dụng timeout lượt (tự tung xúc xắc sau 10 giây, tự chọn nước đi sau 20 giây) và đóng giai đoạn đặt rune bằng tick 1 giây, y như server. Người chơi nhận `ClientGameSnapshot` qua `buildClientGameSnapshot`, nên rune bí mật của bot vẫn bị ẩn. Không dùng `crypto.randomUUID` (không có trên trang HTTP thuần trong LAN).
- [x] **Web**: route `/local?bots=1..3&runes=0|1` (`LocalGamePage` + hook `useLocalGame`, cùng hình dạng với `useGameSocket` nên dùng lại nguyên `GameView`); trang Play có thêm hình tròn thứ năm "Chơi với máy" (chọn số bot và bật/tắt Rune). Rời game quay về `/play`; tải lại trang bắt đầu ván mới (không lưu ván dở). `GameView` có prop `coinsEnabled` (tắt cho ván này: không tính xu, không lưu thống kê).
- [x] `apps/web` thêm phụ thuộc `@rune-race/bot-ai`; `tsconfig` của `bot-ai` thêm `lib: DOM` (cho kiểu `setTimeout`).
- [x] **Test**: 10 test mới cho `LocalGame` (dùng fake timer): dựng ván, số bot hợp lệ, bot tự chơi và tự tung xúc xắc thay người chơi đang treo, lệnh sai bị từ chối, subscriber nhận snapshot tăng dần, `stop()` dọn hết timer, và **chơi trọn một ván tới `finished`** ở cả chế độ cổ điển và rune. bot-ai 19 test xanh; `pnpm type-check` sạch; `pnpm build:app` thành công; test server 105 và game-engine 92 vẫn xanh.
- [x] **Thử trên trình duyệt** (dev server): hình tròn mới + form hiển thị đúng; ván 3 bot có Rune: bot đặt rune, đếm ngược giai đoạn đặt chạy, lượt xoay vòng; ván cổ điển 1 bot: bot đi trước, tới lượt mình hiện nút "Tung xúc xắc" cùng đếm ngược "Tự tung sau 8s", bấm tung thì xúc xắc chạy và lượt sang bot.
- Giới hạn: tôi chưa chơi tay trọn một ván trên trình duyệt (bằng chứng cho ván trọn vẹn là test). Ván chơi với máy vẫn gọi `/api/players/<id>/cosmetics` để lấy skin nhà đang dùng (thất bại thì dùng skin mặc định). Khung chat trong chế độ này là giả lập (thêm sau: `LocalChat`): bot bình luận theo diễn biến ván và trả lời bằng câu soạn sẵn, không gửi gì ra ngoài. Tab bị ẩn thì trình duyệt làm chậm timer nên ván chậm lại.

## 4. Rủi ro và lưu ý

- **`node:sqlite` là module khá mới của Node**: trên Node 26.13 nó nạp không có cảnh báo, nhưng các bản Node 22.x/24.x cũ hơn có thể vẫn coi là experimental (in cảnh báo) và API có thể khác chút. Docker nên ghim phiên bản Node; interface `Storage` giúp đổi sang `better-sqlite3` nhẹ nếu cần.
- **Token trên HTTP LAN**: HTTP thuần thì token đi không mã hóa trong mạng. Chấp nhận được cho LAN nhà; nếu mở ra Internet thì đặt sau reverse proxy HTTPS (Caddy/Tailscale Funnel).
- **Secret token**: sinh tự động, lưu trong `DATA_DIR`. Mất file này thì mọi phiên đăng nhập cũ hết hạn, nhưng dữ liệu không mất.
- **Không có dữ liệu cũ**: mọi người chơi bắt đầu từ DB trống và phải đăng ký lại.
- **Phạm vi test hiện có** chủ yếu ở `game-engine`, `bot-ai`, vài test server. Lớp web gần như chưa có test, nên giai đoạn 3 cần kiểm tra tay.

## 5. Thứ tự và công sức ước lượng

| Giai đoạn | Việc | Ước lượng |
|---|---|---|
| 0 | ~~Lưu trữ Supabase~~ (bỏ qua) | - |
| 1 | Storage + SQLite | 1-1.5 ngày |
| 2 | Auth server | 0.5-1 ngày |
| 3 | Web auth | 1 ngày |
| 4 | Serve web, cấu hình | 0.5 ngày |
| 5 | Đóng gói | 0.5-1 ngày |
| 6 | ~~Import dữ liệu cũ~~ (bỏ qua) | - |
| 7 | Dọn dẹp + tài liệu | 0.5 ngày |
| 8 | Chơi với bot trong trình duyệt (tùy chọn) | 0.5-1 ngày |

Giai đoạn 1 và 2 nên làm tuần tự (cùng chạm vào `lib/auth.ts` và các route). Giai đoạn 3 chỉ bắt đầu được sau khi API auth ở giai đoạn 2 chạy ổn. Giai đoạn 0 và 6 đã bỏ qua, nên bắt đầu thẳng từ giai đoạn 1.
