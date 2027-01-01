# Tự chạy Rune Race (self-host)

Rune Race chạy bằng **một tiến trình Node duy nhất**: nó phục vụ giao diện web, API, Socket.IO và lưu dữ liệu trong một file SQLite. Không cần Supabase, Render, cơ sở dữ liệu hay tài khoản đám mây nào.

> **Cần Internet không?** Không. Phông chữ, biểu tượng, hình ảnh và mô hình 3D đều nằm trong bản build và do chính server phục vụ, nên trong mạng LAN không có Internet game vẫn hiển thị đầy đủ. (Chỉ liên kết Facebook ở trang "Về chúng tôi" cần Internet khi bấm vào.)

## Yêu cầu

- Node.js **22.13 trở lên** (dùng `node:sqlite` có sẵn, không cần build module native).
- pnpm (`corepack enable` là đủ).

Có ba cách chạy: từ mã nguồn (dưới đây), Docker, hoặc bản portable.

> **Chơi một mình:** trang Play có nút **Chơi với máy** (hình con robot): ván đấu với 1-3 bot chạy hẳn trong tab trình duyệt, không tính xu và không lưu lại. Server vẫn cần để mở trang.

## Cách 1: Từ mã nguồn

```bash
pnpm install
pnpm start
```

`pnpm start` build mọi thứ rồi khởi động server. Khi chạy xong, terminal in ra:

```
Rune Race is running.
  This computer:  http://localhost:3000
  Other devices:  http://192.168.1.20:3000
  Data folder:    C:\...\rune-race\data
```

- Mở **This computer** trên máy chủ.
- Gửi **Other devices** cho bạn bè cùng mạng LAN / Wi-Fi (hoặc cùng mạng Tailscale, ZeroTier) để họ vào chơi.
- Đã build rồi thì chạy lại nhanh bằng `pnpm start:server`.

Nếu Windows hỏi về tường lửa, cho phép Node.js truy cập mạng riêng (Private network).

## Cách 2: Docker

```bash
docker compose up -d --build
```

Mở `http://localhost:3000`, hoặc `http://<IP máy chủ>:3000` từ thiết bị khác. (Địa chỉ in trong log của container là mạng nội bộ của Docker, đừng dùng.)

- Dữ liệu nằm trong volume `rune-race_rune-race-data` (thư mục `/data` trong container: `rune-race.db` và `auth-secret`). Container chạy bằng user thường, không phải root.
- Đổi cổng: `PORT=8080 docker compose up -d`. Chạy sau reverse proxy: `TRUST_PROXY=true`.
- Cập nhật phiên bản mới: `git pull` rồi `docker compose up -d --build` (volume giữ nguyên dữ liệu).
- Đặt lại mật khẩu: `docker compose exec rune-race node dist/cli/reset-password.js <tên-đăng-nhập>`
- Xem log: `docker compose logs -f`.

Sao lưu (dừng container trước để chắc chắn dữ liệu đã được ghi hết vào file):

```bash
docker compose stop
docker run --rm -v rune-race_rune-race-data:/data -v "$PWD":/backup alpine tar czf /backup/rune-race-backup.tgz -C /data .
docker compose start
```

Khôi phục vào volume trống:

```bash
docker compose down
docker run --rm -v rune-race_rune-race-data:/data -v "$PWD":/backup alpine tar xzf /backup/rune-race-backup.tgz -C /data
docker compose up -d
```

(`docker compose down -v` **xóa luôn volume**, tức là xóa dữ liệu.)

## Cách 3: Bản portable (không cần cài gì)

Trên máy có mã nguồn: `pnpm package:portable` tạo `release/rune-race-portable-<hệ điều hành>-<cpu>.zip` (khoảng 50 MB). Gửi file zip này cho người khác: giải nén, chạy `start.bat` (Windows) hoặc `start.sh` (macOS/Linux). Bên trong có sẵn Node.js, giao diện web, server và `reset-password.bat`.

- Dữ liệu nằm trong thư mục `data` cạnh `start.bat`. **Sao lưu cả thư mục `data`.**
- Bản portable **chỉ chạy trên đúng hệ điều hành và loại CPU của máy đã tạo ra nó** (nó đóng gói chính file Node của máy đó). Muốn bản cho macOS thì tạo trên macOS.
- Không có file `.env` hay khóa bí mật nào được đóng gói (script từ chối đóng gói nếu thấy file `.env*`).

## Cấu hình (biến môi trường hoặc file `.env` ở thư mục gốc)

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `PORT` | `3000` | Cổng |
| `HOST` | `0.0.0.0` | `0.0.0.0` = thiết bị khác vào được; `127.0.0.1` = chỉ máy này |
| `DATA_DIR` | `<thư mục gốc>/data` | Nơi lưu `rune-race.db` và `auth-secret` |
| `AUTH_SECRET` | tự sinh | Khóa ký đăng nhập (>= 32 ký tự). Bỏ trống thì dùng file `auth-secret` |
| `WEB_DIST` | `apps/web/dist` | Thư mục giao diện đã build |
| `TRUST_PROXY` | `false` | Đặt `true` khi chạy sau reverse proxy để giới hạn tốc độ theo IP thật |
| `CLIENT_ORIGIN` | (trống) | Chỉ cần khi giao diện được host ở nơi khác (ví dụ Vite dev) |
| `VITE_API_URL` | (trống) | Lúc **build** giao diện. **Phải để trống** khi server tự phục vụ web; đặt giá trị khác (ví dụ `http://localhost:3000`) sẽ làm bản build chỉ dùng được trên máy chủ |

## Sao lưu

Sao lưu **cả hai** file trong `DATA_DIR`:

- `rune-race.db` (kèm `rune-race.db-wal` và `rune-race.db-shm` nếu có, hoặc tắt server trước khi chép)
- `auth-secret`

> **Chỉ sao lưu DB mà thiếu `auth-secret` thì mọi tài khoản khách mất quyền truy cập vĩnh viễn** (khách không có mật khẩu; token đăng nhập là thứ duy nhất chứng minh họ là chủ tài khoản). Nếu dùng `AUTH_SECRET` thì lưu giá trị đó ở nơi an toàn.

## Quên mật khẩu

Không có email nên không có "quên mật khẩu" tự động. Người chạy máy chủ đặt lại giúp:

```bash
pnpm reset-password <tên-đăng-nhập>              # tự sinh mật khẩu mới và in ra một lần
pnpm reset-password <tên-đăng-nhập> <mật-khẩu>   # tự chọn (8-128 ký tự)
```

Chạy được khi server đang bật. Các phiên đăng nhập cũ của tài khoản đó vẫn dùng được tới khi hết hạn (tối đa 30 ngày). Tài khoản khách không có mật khẩu nên không đặt lại được.

## Mở ra Internet

Server chỉ nói HTTP. Để mở ra ngoài mạng nội bộ, đặt nó sau một reverse proxy có HTTPS (Caddy, Cloudflare Tunnel, Tailscale Funnel...) và đặt `TRUST_PROXY=true`. Đừng mở cổng 3000 thẳng ra Internet: mật khẩu và token sẽ đi không mã hóa.

## Chỉ host chế độ chơi với máy (trang tĩnh)

Ván chơi với máy chạy hoàn toàn trong trình duyệt, nên có thể host riêng nó thành một trang tĩnh: không server, không cơ sở dữ liệu, không tài khoản, không phòng online, không Xu. Trang vẫn giữ các trang giới thiệu (`/`, `/about`, `/guide`, `/privacy`, `/terms`) để lưu giữ dự án, còn trang chơi ở `/play`.

```bash
pnpm build:solo
```

Kết quả nằm ở `apps/web/dist-solo`. Host tĩnh nào cũng được, miễn là mọi đường dẫn không phải file đều trả về `index.html` (để tải lại `/play` hay `/about` không bị 404).

Trên Render, [`render.yaml`](../render.yaml) đã khai báo sẵn dịch vụ `rune-race-solo`:

1. Push nhánh có file này lên GitHub.
2. Render Dashboard → **New** → **Blueprint** → chọn repo và đúng nhánh đó.

## Chế độ phát triển

`pnpm dev` chạy server (tsx watch) cùng Vite (cổng 5173, proxy `/api` và `/socket.io` sang server). `pnpm dev:host` cho phép thiết bị khác trong LAN vào bản dev.
