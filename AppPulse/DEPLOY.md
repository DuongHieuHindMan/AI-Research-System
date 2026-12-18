# Hướng dẫn Deploy Gplay Research lên Server riêng + Cloudflare

## Yêu cầu trên Server
- **Node.js >= 22.5** (khuyên dùng Node 22 LTS hoặc 24/26 — đã tích hợp sẵn `node:sqlite`, không cần `npm install`).

---

## Bước 1: Tạo Google OAuth 2.0 Client ID (cho đăng nhập Gmail thật)
1. Vào [Google Cloud Console → Credentials](https://console.cloud.google.com/apis/credentials).
2. Chọn **Create Credentials → OAuth client ID → Web application**.
3. Trong mục **Authorized JavaScript origins**, thêm domain của bạn:
   - `https://apppulse.yourdomain.com` (đúng domain bạn trỏ qua Cloudflare).
4. Copy **Client ID** (dạng `xxxx-xxxx.apps.googleusercontent.com`).

---

## Bước 2: Copy mã nguồn lên Server & cấu hình `.env`
Copy toàn bộ thư mục `AppPulse` (mã nguồn của Gplay Research) lên server (ví dụ `/opt/apppulse`), sau đó tạo/sửa file `.env`:

```env
PORT=3080
HOST=127.0.0.1

# Gmail Owner (toàn quyền kể cả khi truy cập từ xa qua domain); nhiều Owner thì cách nhau bằng dấu phẩy
OWNER_EMAIL=your-gmail@gmail.com, partner@gmail.com

# Dán Google Client ID vừa tạo ở Bước 1 (khi có biến này, cổng LAN tự tắt và chỉ chấp nhận Google Sign-In thật)
GOOGLE_CLIENT_ID=xxxx-xxxx.apps.googleusercontent.com
```

*(Lưu ý: đặt `HOST=127.0.0.1` trên server để chặn truy cập trực tiếp qua IP VPS, chỉ cho phép đi qua Cloudflare Tunnel hoặc Reverse Proxy.)*

---

## Bước 3: Chạy Gplay Research chạy nền 24/7 trên Server

### Cách A: Linux systemd (khuyên dùng cho VPS Ubuntu/Debian)
Tạo file `/etc/systemd/system/apppulse.service`:

```ini
[Unit]
Description=Gplay Research Market Intelligence
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/apppulse
ExecStart=/usr/bin/node /opt/apppulse/server.js
Restart=always
RestartSec=3
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
```

Kích hoạt & chạy:
```bash
sudo systemctl daemon-reload
sudo systemctl enable --now apppulse
sudo systemctl status apppulse
```

### Cách B: Dùng PM2 (Linux hoặc Windows Server)
```bash
pm2 start server.js --name apppulse
pm2 save
```

---

## Bước 4: Nối Domain trên Cloudflare

### Cách 1: Cloudflare Tunnel (`cloudflared`) — khuyên dùng (không cần mở port 80/443, ẩn IP server)
1. Vào **Cloudflare Zero Trust → Networks → Tunnels → Create a tunnel → Cloudflared**.
2. Chạy lệnh cài service `cloudflared` mà Cloudflare hiển thị lên server của bạn.
3. Trong tab **Public Hostname**, thêm:
   - **Subdomain / Domain:** `apppulse.yourdomain.com`
   - **Service:** `HTTP` → `127.0.0.1:3080`
4. Lưu lại → truy cập ngay `https://apppulse.yourdomain.com`!

### Cách 2: Trỏ DNS A Record (Proxy cam Cloudflare ON) + Nginx/Caddy
1. Trên Cloudflare DNS: tạo bản ghi `A` trỏ `apppulse.yourdomain.com` → `<IP Server>` (bật **Proxied** mây cam, SSL mode **Full (strict)**).
2. Cấu hình Caddy (`/etc/caddy/Caddyfile`):
   ```caddy
   apppulse.yourdomain.com {
       reverse_proxy 127.0.0.1:3080
   }
   ```

---

## Bước 5: Cấp quyền cho các Gmail khác
1. Mở `https://apppulse.yourdomain.com` và đăng nhập bằng Gmail bạn điền ở `OWNER_EMAIL`.
2. Bấm biểu tượng bánh răng **Admin Tools** → **Truy cập & Người dùng** → tab **Người dùng**.
3. Thêm danh sách Gmail được phép truy cập (ô **Được xem** hoặc **Admin**). Mọi Gmail ngoài danh sách sẽ bị chặn hoàn toàn ở cổng đăng nhập (`401` trên mọi API).

---

## Đồng bộ dữ liệu tự động hằng ngày (Cron trên Linux)
Chạy `crontab -e` và thêm dòng sau để tự động kéo dữ liệu mới mỗi sáng lúc 6h00:
```cron
0 6 * * * cd /opt/apppulse && /usr/bin/node src/sync.js --run --countries=us,jp,kr,vn,gb >> /opt/apppulse/data/sync.log 2>&1
```

### Server nội bộ (đang dùng): không cần cron
Web chạy bằng systemd user service [deploy/apppulse.service](deploy/apppulse.service) và tự đồng bộ theo lịch trong app: nguồn miễn phí mỗi ngày lúc 6h00 sáng VN, AppstoreSpy theo chu kỳ trong Admin Tools. **Không** thêm dòng cron ở trên: dữ liệu sẽ bị kéo hai lần và tốn thêm credit. Chỉ một máy được chạy app với key AppstoreSpy.
```bash
cp deploy/apppulse.service ~/.config/systemd/user/ && loginctl enable-linger
systemctl --user daemon-reload && systemctl --user enable --now apppulse
systemctl --user restart apppulse        # sau khi cập nhật code
journalctl --user -u apppulse -f         # xem log
```
Fill tay một vài nguồn: `TZ=Asia/Ho_Chi_Minh node src/sync.js --free-only --sources=web,steam`

### Quy trình làm việc nhóm và deploy lên server nội bộ (192.168.100.11)
GitHub là bản code chuẩn duy nhất; không ai sửa code trực tiếp trên server.
1. **Trước khi code và trước khi push:** `git pull`.
2. **Code và test trên máy mình.** Chạy thử server thì để trống `APPSTORESPY_API_KEY` trong `.env` máy mình (chỉ server giữ key, nếu không máy mình sẽ tự đồng bộ theo lịch và tiêu credit) và dùng cổng khác, ví dụ `PORT=3099`.
3. **Commit và push:** `git commit` rồi `git push`.
4. **Deploy** (Git Bash, từ thư mục repo):
   ```bash
   bash AppPulse/deploy/deploy-lan.sh            # thêm --skip-tests để bỏ qua test
   ```
   Script từ chối deploy nếu máy đang thiếu commit trên GitHub hoặc còn commit chưa push, chạy test, rồi gửi **toàn bộ** code của commit đó lên server bằng một kết nối ssh (chỉ hỏi mật khẩu một lần). Trên server: sao lưu code cũ vào `~/apppulse-backup-*.tgz` (giữ 10 bản gần nhất), chép code mới, ghi commit vào `.deployed-commit`, khởi động lại service. `.env`, `data/` trên server không bị đụng tới; file lạ không có trong git chỉ được liệt kê, không bị xoá.
5. **Quay lại bản trước** (trên server): `cd /data/longterm/apppulse/app && tar -xzf ~/apppulse-backup-<ngày-giờ>.tgz && systemctl --user restart apppulse`.
