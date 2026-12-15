# Kế hoạch: tách AppPulse theo nền tảng (platform modules)

Nhánh: `refactor/platform-modules` · Bắt đầu: 15/12/2026

## Mục tiêu (kiểm được bằng lệnh)

| # | Tiêu chí | Cách kiểm |
|---|---|---|
| G1 | Thêm 1 nền tảng mới chỉ tạo file trong `src/modules/<id>/` | `git diff --stat` khi thêm Roblox (bước 7) |
| G2 | Thêm 1 nguồn cho nền tảng có sẵn = 1 file trong `src/modules/<id>/sources/` | Thêm thử 1 nguồn, `git diff --stat` |
| G3 | Lõi không nhắc tên nền tảng nào | `node --test` (test `core-is-platform-free`) |
| G4 | Một nguồn lỗi không xóa dữ liệu của nguồn khác | Test `sync-runner` với nguồn giả lỗi |
| G5 | API cũ trả về y hệt trước khi tách | `node --test` (test snapshot `tests/__snapshots__/api.json`) |

## Kiến trúc

```
src/
  db.js                 kết nối SQLite + bảng dùng chung (users, favorites, settings, sync_runs…)
  core/
    registry.js         quét src/modules/*/index.js và */sources/*.js, chạy migrate()
    schema.js           bảng chung: games, game_metrics, source_runs
    sync-runner.js      chạy từng nguồn (song song, timeout, bắt lỗi riêng), ghi source_runs + game_metrics, gọi save()
    router.js           khớp route do module khai báo; /api/platforms (manifest)
    generic.js          route + save mặc định cho nền tảng không có bảng riêng (dùng bảng games)
  modules/<id>/
    index.js            khai báo nền tảng (hợp đồng bên dưới)
    sources/*.js        mỗi file 1 nguồn
    repo.js             query riêng của nền tảng (nếu có)
public/
  app.js                đọc /api/platforms để dựng các mục, không viết cứng danh sách nền tảng
  generic-ui.js         giao diện mặc định cho nền tảng không có UI riêng
```

### Hợp đồng nguồn — `src/modules/<id>/sources/<source>.js`

```js
export default {
  id: 'itch', label: 'itch.io',
  order: 30,                 // tùy chọn, thứ tự chạy/hiển thị
  timeoutMs: 120000,         // tùy chọn
  async fetch(ctx) {         // ctx: { db, platform, settings }
    return [ /* item */ ];   // hoặc { items: [...], metrics: [{ game_id, metric, value, kind }] }
  },
};
```

### Hợp đồng nền tảng — `src/modules/<id>/index.js`

```js
export default {
  id: 'web', label: 'Web Game', order: 30,
  api: 'webgames',                  // tiền tố /api/<api> (giữ tương thích URL cũ)
  migrate(db) {},                   // tạo bảng riêng (nếu có)
  sync: { label: 'Đồng bộ Web Game (…)', save(results, ctx) {} },  // không có save → lưu vào bảng chung games
  metricsOf(item) {},               // tùy chọn: { rank: 3, ccu: 1200 } → ghi vào game_metrics theo ngày
  routes: [{ method: 'GET', path: /^\/api\/webgames$/, handler: ctx => ctx.json(...) }],
  listItems() {},                   // mục "Tất cả game"
  counts() {},                      // { web: 145 } cho /api/meta
  linkMobile(index) {},             // ghép với game mobile sau khi đồng bộ
  ui: { script: './webgames-ui.js', init: 'initWebGames' },  // không có → generic-ui.js
  columns: [{ metric: 'rank', label: 'Hạng' }],               // cho generic-ui
};
```

### Dữ liệu

- **Bảng riêng của nền tảng cũ** (`steam_games`, `web_games`, `console_games`, `minigames`, `google_trends`, `youtube_videos`, `apps`…) giữ nguyên để API và UI không đổi, nhưng **do module tạo** (`migrate`), không còn nằm trong `db.js`.
- **Nền tảng mới** (Roblox…) không cần bảng riêng: dùng `games` + `game_metrics`.
- **`game_metrics(platform, game_id, source, metric, value, kind, day)`**: 1 giá trị/ngày cho mỗi game × nguồn × chỉ số. `kind` ∈ `exact | estimate | rank | band`. Đây là lịch sử mà trước đây bị mất vì mỗi lần sync xóa rồi ghi lại.
- **`source_runs`**: log từng nguồn mỗi lần sync (ok/lỗi, số dòng, thời gian).

Khác với bản kế hoạch trong chat: chưa thay các bảng riêng bằng 1 bảng `games` chung và chưa làm bảng `game_links`, vì đổi cấu trúc đó làm thay đổi output API mà UI đang đọc. Có thể làm sau khi UI chuyển sang đọc `game_metrics`.

## Các bước

| Bước | Việc | Trạng thái |
|---|---|---|
| 0 | Sao lưu DB, gỡ DB khỏi git, fixture đã xóa dữ liệu cá nhân, test snapshot API | ✅ |
| 1 | Lõi: registry, schema chung, sync-runner, router, manifest; `runFreeSourcesSync` lặp qua registry | ✅ |
| 2 | Module mẫu: Web Game (sửa lỗi xóa nhầm khi 1 portal lỗi) | ✅ |
| 3 | Chuyển Steam, Console, Trends, Mini-game sang module | ✅ |
| 4 | `listExtraPlatformGames`, `getMeta`, ghép mobile → gọi qua registry; xóa code cũ trong `db.js`, `sync.js`, `server.js` | ✅ |
| 5 | Frontend đọc `/api/platforms`; `generic-ui.js` | ⬜ |
| 6 | Mobile thành module; nguồn ước lượng (Sensor Tower, AppMagic…) thành adapter, ghi `game_metrics` | ⬜ |
| 7 | Nghiệm thu: thêm Roblox chỉ trong `src/modules/roblox/` | ⬜ |

## Cách làm việc hằng ngày

- **Chạy test:** `npm test` (dùng bản sao `tests/fixtures/apppulse.db`, không đụng DB thật).
- **Cập nhật snapshot** khi CỐ Ý đổi output API: `UPDATE_SNAPSHOTS=1 npm test`, rồi xem diff `tests/__snapshots__/api.json` trước khi commit.
- **Tạo lại fixture** từ DB của bạn: `npm run fixture` (tự thay email thật bằng `userN@example.test`, xóa visits/telegram).
- **Máy mới:** `npm start` (tự tạo DB trống) rồi `npm run sync:free`. DB không còn nằm trong git.
- **Bản sao lưu trước khi tách:** `data/backup/apppulse-before-refactor-20261215.db` (không commit).

## Nhật ký

- 15/12/2026 — Bước 0 xong. Snapshot 29 endpoint GET, chạy 2 lần liên tiếp cho kết quả giống nhau. Khóa `telegram` trong settings chỉ là cấu hình bật/tắt (`ready`, `kinds`), không phải token.
- 15/12/2026 — Bước 1–4 xong. 5 module (`web`, `steam`, `console`, `trends`, `mini`), 11 nguồn. Đã xóa `src/sources/{steam,minigames,webgames,console,trends}.js`, các hàm `list*` và DDL tương ứng trong `db.js`, các route cũ trong `server.js`, `sync*Source()` trong `sync.js`. Sync miễn phí thật (mạng) trên DB trống: 11/11 nguồn ok, ghi 1,500+ dòng `game_metrics`. Hook mới ngoài kế hoạch: `clearMock()` (Steam xóa dòng demo khi `--clear-mock`). Nền tảng dùng bảng chung chỉ được đếm trong `/api/meta` khi đã có dữ liệu.
