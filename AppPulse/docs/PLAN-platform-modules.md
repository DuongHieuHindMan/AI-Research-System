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
  lib/
    gamedata.js         đọc gamedata.live (HTML) dùng chung cho mọi module, không nhắc tên nền tảng nào
    collector.js        gom item + dòng chỉ số (kể cả khoảng `_min`/`_max`) cho nguồn ghi vào bảng chung
  modules/<id>/
    index.js            khai báo nền tảng (hợp đồng bên dưới)
    sources/*.js        mỗi file 1 nguồn
    repo.js             query riêng của nền tảng (nếu có)
  modules/mobile/       Google Play + App Store (màn hình gốc, không phải 1 mục): không dùng sources/, tự đồng bộ bằng sync.run
    index.js            khai báo + DDL apps (+ index tìm kiếm apps_fts), pairs, waves, linked_groups, credit_log
    routes.js           mọi endpoint mobile (/api/apps…, /api/signals, /api/pair…, /api/spy/credits…)
    repo.js             listApps, listSignals, listWaves, listLinked, getAppDetail, getDeveloper, mobileMeta
    sync.js             runStoreSync (sync.run), finishStoreSync (sync.finish), upsertAppRow, importRealApp, rebuildPairsSignalsWavesAndLinks (afterSync)
    lib/*.js            fetcher của store (appstore.js, googleplay.js) và của AppstoreSpy trả phí (appstorespy.js); KHÔNG đặt trong sources/ vì registry coi đó là nguồn của runner
    estimates.js        quét estimates/, ghi cột cũ + game_metrics
    estimates/*.js      mỗi file 1 nguồn ước lượng (sensortower, appstorespy, app-ads, appmagic, apple-ads)
  bulk-crawl.js         CLI riêng: cào toàn bộ catalogue AppstoreSpy (dùng modules/mobile/lib + sync)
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

Quy ước cho nguồn của nền tảng dùng bảng chung (`games` + `game_metrics`):

- **`extra.links[<id nguồn>]`** = URL trang của game đó trên site của nguồn. `extra_json` của các nguồn được gộp (`json_patch`), nên mỗi nguồn giữ link riêng; ngăn chi tiết dùng link này ở mục "So sánh nguồn".
- **Khoảng ước lượng** = 2 chỉ số `kind: 'band'` tên `<chỉ số>_min` và `<chỉ số>_max` của cùng một nguồn. Cột khai báo tên gốc (`{ metric: 'dev_revenue_month_usd' }`): giao diện gộp thành `min–max`, API sắp xếp theo `_max`.
- **Cùng một chỉ số từ nhiều nguồn** được lưu song song (khóa có `source`). Giá trị hiển thị trong bảng được chọn theo: ngày mới nhất → `kind` (`exact` > `rank` > `estimate` > `band`) → `sourcePriority` của nền tảng → id nguồn. Mỗi ô có tooltip `Nguồn: <label> · <ngày>`; ô ước lượng ghi thêm tên nguồn ngay dưới số.

### Hợp đồng nền tảng — `src/modules/<id>/index.js`

```js
export default {
  id: 'web', label: 'Web Game', order: 30,
  api: 'webgames',                  // tiền tố /api/<api> (giữ tương thích URL cũ)
  free: false,                      // tùy chọn: sync miễn phí (runner nguồn) bỏ qua nền tảng này
  section: false,                   // tùy chọn: không phải 1 mục trên giao diện (manifest trả section: false)
  migrate(db) {},                   // tạo bảng riêng (nếu có)
  sync: {
    label: 'Đồng bộ Web Game (…)',
    save(results, ctx) {},          // không có save → lưu vào bảng chung games
    run(ctx) {},                    // tùy chọn: tự đồng bộ, KHÔNG qua runner nguồn (chỉ chạy trong sync đầy đủ)
    steps: 4,                       // tùy chọn, đi kèm run: số bước tiến độ mà run + finish báo (mặc định 1); hoặc hàm (options) => số
    finish(ctx) {},                 // tùy chọn, đi kèm run: chạy sau MỌI afterSync, trước khi ghi sync_runs (ctx giống run)
  },
  afterSync(ctx) {},                // tùy chọn: sau khi MỌI nền tảng đồng bộ xong (cả sync đầy đủ lẫn sync miễn phí)
  clearMock() {},                   // tùy chọn: xóa dữ liệu demo khi sync với --clear-mock
  metricsOf(item) {},               // tùy chọn: { rank: 3, ccu: 1200 } → ghi vào game_metrics theo ngày
  routes: [{ method: 'GET', path: /^\/api\/webgames$/, role: 'owner', handler: ctx => ctx.json(...) }],
  listItems() {},                   // mục "Tất cả game"
  counts() {},                      // { web: 145 } cho /api/meta (extraCounts)
  meta() {},                        // tùy chọn: { fields: {...}, games: n } cho /api/meta
  linkMobile(index) {},             // ghép với game mobile sau khi đồng bộ
  ui: { script: './webgames-ui.js', init: 'initWebGames' },  // không có → generic-ui.js
  columns: [{ metric: 'rank', label: 'Hạng' }],               // cho generic-ui
  metricLabels: { likes: 'Like' },                            // tùy chọn, generic-ui: tên của chỉ số không có cột (ngăn chi tiết)
  sourcePriority: ['a', 'b'],                                 // tùy chọn, bảng chung: nguồn được ưu tiên khi nhiều nguồn cùng báo 1 chỉ số
  cli: { '--flag': async () => {} },                          // tùy chọn: thêm cờ cho `node src/sync.js --flag`
  startupLog() {},                                            // tùy chọn: các dòng in ra khi server khởi động
};
```

Các hook thêm ở bước 6 (lõi và `src/sync.js` gọi chúng, không nhắc tên nền tảng nào):

- **`sync.run(ctx)`** — `ctx = { platform, options, settings, state, result, record, logStep }`.
  `options`: nguyên những gì `runRealSync(options)` nhận (`countries`, `stores`, `limitPerChart`, `clearMock`…), nền tảng tự đặt mặc định.
  `settings`: cấu hình `sync` trong bảng settings. `state`: `syncState` (nền tảng tự tăng `step`, đặt `phase`, `total`, `done`, `errors`).
  `result`: object sẽ ghi vào `sync_runs.result_json` (mobile điền `charts`, `details`, `spy`). `record`: object gộp vào `sync_runs.options_json` (mobile điền `kinds`, `stores`, `countries`, `depth`). `logStep(phase, done, total, errors, t0)`: thêm 1 dòng vào log.
  Thứ tự của `runRealSync`: `clearMock()` của mọi nền tảng (nếu có cờ) → mọi `sync.run` → mọi nền tảng miễn phí qua runner → mọi `afterSync`. Tắt một nền tảng bằng `settings[<id>] = false`.
- **`afterSync(ctx)`** — `ctx = { platform, state }`. Mobile dùng để ghép cặp store, tính tín hiệu, wave, store liên kết rồi gọi `linkMobile` của mọi nền tảng.
- **`meta()`** — trả `{ fields, games }`: `fields` được trộn thẳng vào `/api/meta`, `games` cộng vào `totalGames`. Mobile trả `counts`, `appCounts`, `categories`, `gameTaxonomy`, `appGenres`, `signals`, `spy`.
- **Route trả `false`** — handler trả đúng `false` nghĩa là "không phải của tôi": router thử route kế tiếp, rồi tới chuỗi còn lại của `server.js` (403 Owner hoặc 404).
- **`role: 'owner' | 'admin'`** trên route — router tự trả 403 với đúng câu của `server.js`.

### Hợp đồng nguồn ước lượng — `src/modules/mobile/estimates/<provider>.js`

Thêm/đổi nguồn ước lượng (Appfigures…) = thêm 1 file; `estimates.js` quét thư mục, không có danh sách nào phải sửa.

```js
export default {
  id: 'sensortower',            // a-z và "-": là `source` trong game_metrics và là URL /api/apps/:store/:id/<id>
  label: 'Sensor Tower',        // tùy chọn (mặc định = id)
  order: 10,                    // tùy chọn, thứ tự chạy (mặc định 100)
  mode: 'both',                 // 'batch' = chạy trong sync cho mọi app | 'on-demand' = chỉ khi mở chi tiết | 'both'
  enabled(ctx) {},              // tùy chọn, sync/import: trả false → bỏ qua nguồn trong lần chạy này (không tính bước, không gọi mạng)
  async fetch(apps, progress, ctx) { // apps: [{ store, id, title, developer, website_url, … }]
    return new Map();           // Map<`${store}:${id}`, data>; progress (tùy chọn): đặt .total, tăng .done
  },                            // ctx (tùy chọn): sync → { options, country }; import/refresh 1 app → { country, source, admin }; on-demand → không có
  metrics(data, app) {},        // tùy chọn: { downloads_month, revenue_month, … } → game_metrics (platform 'mobile', game_id `${store}:${id}`, source = id)
  kind: 'estimate',             // tùy chọn: kind của các metric trên (mặc định 'estimate'; app-ads dùng 'exact')
  apply(app, data) {},          // tùy chọn, chỉ trong sync/import: chép số vào app TRƯỚC khi ghi dòng (revenue_month, downloads_month, publisher_country…)
  column: 'sensortower_json',   // tùy chọn: cột cũ của bảng apps mà UI còn đọc; cũng là cache khi gọi on-demand
  columns(data, app) {},        // tùy chọn: { <cột của apps>: giá trị } nếu cần ghi khác `{ [column]: JSON }`
  isFresh(cached) {},           // tùy chọn, on-demand: true → trả cache, không gọi mạng
  stores: ['ios'],              // tùy chọn, on-demand: store được hỗ trợ; store khác nhận `unsupported`
  unsupported: { found: false },
  task: 'metrics',              // tùy chọn, batch: ghi 2 dòng { store, task, apps, asked } vào result.spy (lịch sử sync)
  phase: 'Lấy ước tính…',       // tùy chọn, batch: tên bước hiển thị khi sync
};
```

- Nguồn có sẵn: `sensortower` (both), `appstorespy` (batch, trả phí, cần `APPSTORESPY_API_KEY` trong `.env`), `app-ads` (batch), `appmagic`, `apple-ads` (on-demand).
- Trong sync: mỗi nguồn `batch`/`both` đang bật là 1 bước; nguồn ném lỗi bị bỏ qua (tính 1 lỗi), không dừng sync. Hai nguồn cùng `task` chỉ để lại 1 cặp dòng trong `result.spy` (nguồn chạy sau thay nguồn chạy trước). Sau khi mọi nguồn chạy xong mới ghi dòng `apps`, rồi ghi cột cũ (`columns`, chỉ với nguồn KHÔNG có `apply`: nguồn có `apply` đã được `upsertAppRow` ghi) và `game_metrics`.
- On-demand: cache còn mới → trả cache; không thì `fetch([app])`, ghi `columns` + `game_metrics`, trả dữ liệu mới (hoặc cache cũ nếu nguồn không trả gì).

### Dữ liệu

- **Bảng riêng của nền tảng cũ** (`steam_games`, `web_games`, `console_games`, `minigames`, `google_trends`, `youtube_videos`, `apps`…) giữ nguyên để API và UI không đổi, nhưng **do module tạo** (`migrate`), không còn nằm trong `db.js`.
- **Nền tảng mới** (Roblox…) không cần bảng riêng: dùng `games` + `game_metrics`.
- **`game_metrics(platform, game_id, source, metric, value, kind, day)`**: 1 giá trị/ngày cho mỗi game × nguồn × chỉ số. `kind` ∈ `exact | estimate | rank | band`. Đây là lịch sử mà trước đây bị mất vì mỗi lần sync xóa rồi ghi lại.
- **Mobile** ghi thêm vào `game_metrics` từ bước 6: `platform = 'mobile'`, `game_id = '<store>:<id>'`, `source` = id nguồn ước lượng (`sensortower`: `downloads_month`, `revenue_month` kind `estimate`; `appstorespy`: `revenue_month`, `revenue_lifetime`, `downloads_month`, `downloads_lifetime`, `downloads_exact`, `downloads_daily` kind `estimate`, cả app trong sync lẫn app lấy từ catalogue; `app-ads`: `admob_pubs`, `ad_networks` kind `exact`; `appmagic`, `apple-ads` khi gọi on-demand). Các cột cũ (`sensortower_json`, `appmagic_json`, `apple_ads_json`, `admob_json`, `apk_json`) vẫn được ghi vì UI còn đọc.
- **`source_runs`**: log từng nguồn mỗi lần sync (ok/lỗi, số dòng, thời gian).

### Roblox: các nguồn (`src/modules/roblox/sources/`)

Roblox chỉ công bố người chơi, lượt chơi, yêu thích, like. Doanh thu, thời lượng phiên, người chơi theo thiết bị là **ước lượng của bên thứ ba**: lưu với `kind` `estimate`/`band`, hiển thị kèm tên nguồn và link, chỉ để tham khảo.

| Nguồn | Lấy từ | Chỉ số | Request / lần sync |
|---|---|---|---|
| `ccucheck` | API chính thức `ccucheck.com/api/v1` (`/top`, `/charts`) | `ccu`, `visits`, `favorites`, `like_percent` (exact), `rank_<chart>` (rank: `rank_top_earning`, `rank_top_trending`, `rank_trending_in_<genre>`…); có key thêm `likes`, `dislikes`, `all_time_peak_ccu` | 3 (không key) · 46 (có key) |
| `rotrends` | `api.rotrends.com/explore/games/all` (JSON mà trang /games của họ gọi) | `ccu`, `visits`, `favorites`, `likes`, `dislikes`, `like_percent` (exact), `avg_session_min` (estimate) | 2 |
| `gamedata` | HTML `gamedata.live/roblox`, `/roblox-earnings`, `/game/<slug>` qua `src/lib/gamedata.js` | `dev_revenue_month_usd`, `player_spend_month_usd`, `ccu_mobile`/`ccu_pc`/`ccu_console` (band `_min`/`_max`), `hours_day`, `ccu_avg_30d` (estimate), `ccu`, `ccu_peak_24h`, `ccu_change_7d_pct`, `all_time_peak_ccu`, `visits`, `visits_day`, `favorites` (exact) | 4 + tối đa 15 trang game, cách nhau 1 giây |
| `creatorexchange` | `creatorexchange.io/api/v2/roblox/discover` (tab `top_earning`, `most_playing`) | `revenue_day_robux`, `revenue_per_visit_robux`, `minutes_30d` (estimate), `rank_top_earning` (rank), `ccu`, `visits`, `favorites`, `like_percent` (exact) | 2 |
| `search` | Roblox omni-search | `ccu`, `likes`, `dislikes` (exact) | 12 |
| `explore`, `details` | Roblox explore-api, Games API | đang hỏng phía Roblox (báo lỗi rõ, không ghi số giả) | |

- **`CCUCHECK_API_KEY`** (tùy chọn, trong `.env`): key miễn phí tạo ở `ccucheck.com/account/developer`, gửi bằng `Authorization: Bearer *** Không có key: 60 request/giờ theo IP (đủ cho ~20 lần sync/giờ). Có key (1000/ngày): đọc 500 game đầu bảng thay vì 200 và `/games/{id}` của 40 game đầu.
- **`sourcePriority`** của Roblox: `ccucheck, search, details, explore, rotrends, gamedata, creatorexchange`.
- **Bảng riêng `roblox_ids(ref, universe_id)`** (module tạo trong `migrate`): `ref` là place id hoặc `gamedata:<slug>`. Các site ngoài chỉ có place id hoặc slug, còn id của game trong `games` là universe id. API `apis.roblox.com/universes/v1/places/<id>/universe` chỉ cho 60 lần/phút theo IP, nên mỗi lần sync tra tối đa 40 place mới (CCUCheck, game đông người trước) + 15 slug mới (gamedata); cặp id đã biết từ `games.url` của các nguồn khác được dùng lại. DB trống cần vài lần sync để phủ hết bảng xếp hạng.
- **`src/lib/gamedata.js`** (dùng chung, module khác import được): `SITE`, `getPage(path, ms)`, `parseNum('45.8B')`, `parseRange('$980K–$7.4M') → [min, max]`, `parseChange('▼ 48%') → -48`, `text(html)`, `parseBoard(html) → [{ rank, slug, title, icon, src, note, cols: { <tiêu đề cột>: text } }]`, `parseGamePage(html) → { title, url, developer, released, platforms, players, twitch, boxes: { <nhãn>: { v, full } } }` (trang game chỉ có ước lượng: `url` và `players` là null, `twitch` = người xem Twitch; ném lỗi khi trang đổi cấu trúc). Module tự ánh xạ tiêu đề cột / nhãn sang chỉ số của mình.
- robots.txt: gamedata.live cấm `/api/` và `/search` (không dùng); creatorexchange.io cho phép đúng `/api/v2/roblox/discover`; rotrends cho `*` truy cập, cấm bot huấn luyện AI; ccucheck.com là API công khai có tài liệu, yêu cầu User-Agent ghi tên ứng dụng.

### Console: bảng store + số liệu tham khảo (`src/modules/console/sources/`)

Sony, Microsoft và Nintendo **không công bố** số người chơi hay số bán từng game (Nintendo chỉ công bố số bán các game bán chạy nhất của mình). Module có hai loại nguồn:

- **Nguồn store** (`ps`, `xbox`, `nintendo`): như cũ, `sync.save` ghi vào `console_games`, API `/api/console*` không đổi.
- **Nguồn tham khảo** (file nguồn có `shared: true`): `sync.save` chuyển cho `saveGeneric` của lõi → bảng chung `games` + `game_metrics` (`platform = 'console'`), nên có lịch sử theo ngày, nguồn và loại số (`kind`) cho từng chỉ số. Id game = `titleKey(tên)` trong `util.js` (bỏ ®™, dấu, dấu nháy, ghi chú trong ngoặc; **giữ** chữ chỉ phiên bản như "Deluxe Edition"), nhờ đó một game gộp được giữa các nguồn và nối với dòng `console_games` cùng tên. `extra.platforms = { ps, xbox, switch }` là object chứ không phải mảng, vì `json_patch` thay cả mảng khi gộp nguồn. `extra.asof[<nguồn>]` = kỳ số liệu (quý, tháng) khi nguồn không cập nhật hằng ngày.

| Nguồn | Lấy từ | Chỉ số | Request / lần sync |
|---|---|---|---|
| `gamedata` | HTML `gamedata.live/playstation`, `/xbox`, `/switch` (top 50 mỗi bảng) + `/game/<slug>` của 15 game đầu, qua `src/lib/gamedata.js` | `players_now_<ps\|xbox\|switch>`, `players_now_all` (band), `rank_gamedata_<sub>` (rank), `change_7d_pct`, `copies_sold` (estimate), `copies_sold_steam` (band), `steam_ccu`, `players_all_devices`, `twitch_viewers` (exact; Twitch chỉ là tín hiệu xu hướng) | 3 + tối đa 15, cách nhau 1 giây |
| `nintendo-ir` | `nintendo.co.jp/ir/en/finance/software/` (Switch 2, Switch) | `units_sold` (exact, số Nintendo công bố, cập nhật theo quý) | 2 |
| `nintendo-us` | index Algolia `store_game_en_us` mà nintendo.com tự gọi (app id + key tìm kiếm công khai) | `rank_eshop_us`, `rank_eshop_us_trending` (rank), `price_eshop_us` (exact); ngày phát hành, nhà phát hành | 1 |
| `psblog` | bài "PlayStation Store: top downloads" hằng tháng của PlayStation.Blog, tìm qua sitemap | `rank_psstore_<ps5\|ps4\|psvr2\|f2p>_<us\|eu>` (rank) | 2–4, cách nhau 5 giây |
| `xbox-mostplayed` | JSON mà `xbox.com/games/browse` (sắp theo Most played) tự gọi | `rank_xbox_most_played` (rank, top 25) | 1 |
| `rawg` | `api.rawg.io` — chỉ chạy khi có `RAWG_API_KEY` trong `.env`, không có key thì trả về rỗng | ngày phát hành, thể loại, nhà phát triển, `metacritic` (exact) | tối đa 10 game × 2 |

- **Cách gamedata.live ước lượng** (ghi trong chú thích giao diện): game không store nào đếm → người xem Twitch của 100 stream đầu × 15–60; game có trên Steam → người chơi Steam ÷ thị phần Steam giả định 10–30%; Fortnite → số Fortnite công bố. Loại cơ sở của từng game nằm ở `extra.basis.gamedata` (`Estimate` / `Steam` / `Fortnite`).
- **API mới** (không đụng `/api/console`): `GET /api/console/players?sub=ps|xbox|switch` (xếp theo cận trên của khoảng người chơi, kèm `store` = dòng store cùng tên nếu có; dùng `listGeneric` của lõi với tham số mới `has=1` = chỉ game có chỉ số đang sắp xếp), `GET /api/console/estimates` (ước lượng cho từng dòng store), `GET /api/console/ref?id=|title=` (mọi chỉ số theo từng nguồn của một game; game lạ trả 200 với `id: null`).
- **Giao diện** (`public/console-ui.js`): cột "Người chơi (ước lượng)" ở bảng store, nút chuyển "Top người chơi (ước lượng)" (lọc PS / Xbox / Switch, gồm cả game không có trong bảng store), mục "Số liệu tham khảo" trong ngăn chi tiết (dùng `compareSection` xuất từ `generic-ui.js`: giá trị, loại, ngày, link từng nguồn + chú thích).
- **Đã thử nhưng không dùng**: PlayTracker Insight (số ước lượng của game console bị khóa sau gói trả phí), DekuDeals và TrueTrophies/TrueAchievements (403 với request không phải trình duyệt), danh sách "Most Played" của `reco-public.rec.mp.microsoft.com` (không phân giải được DNS), bài top eShop châu Âu trên Nintendo Everything và Famitsu/Gematsu (bài viết tự do, không có cấu trúc ổn định), IGDB và MobyGames (cần tài khoản/key).
- robots.txt: `blog.playstation.com` cấm `/tag/`, `/category/`, `/search/`, `/page/` và yêu cầu `Crawl-delay: 5` (nguồn `psblog` chỉ đọc sitemap + bài viết, chờ 5 giây giữa các request); `nintendo.co.jp` không cấm `/ir/`; `emerald.xboxservices.com` và host Algolia không có robots.txt.

Khác với bản kế hoạch trong chat: chưa thay các bảng riêng bằng 1 bảng `games` chung và chưa làm bảng `game_links`, vì đổi cấu trúc đó làm thay đổi output API mà UI đang đọc. Có thể làm sau khi UI chuyển sang đọc `game_metrics`.

## Các bước

| Bước | Việc | Trạng thái |
|---|---|---|
| 0 | Sao lưu DB, gỡ DB khỏi git, fixture đã xóa dữ liệu cá nhân, test snapshot API | ✅ |
| 1 | Lõi: registry, schema chung, sync-runner, router, manifest; `runFreeSourcesSync` lặp qua registry | ✅ |
| 2 | Module mẫu: Web Game (sửa lỗi xóa nhầm khi 1 portal lỗi) | ✅ |
| 3 | Chuyển Steam, Console, Trends, Mini-game sang module | ✅ |
| 4 | `listExtraPlatformGames`, `getMeta`, ghép mobile → gọi qua registry; xóa code cũ trong `db.js`, `sync.js`, `server.js` | ✅ |
| 5 | Frontend đọc `/api/platforms`; `generic-ui.js` | ✅ |
| 6 | Mobile thành module; nguồn ước lượng (Sensor Tower, AppMagic…) thành adapter, ghi `game_metrics` | ✅ |
| 7 | Nghiệm thu: thêm Roblox chỉ trong `src/modules/roblox/` | ✅ |

## Cách làm việc hằng ngày

- **Chạy test:** `npm test` (dùng bản sao `tests/fixtures/apppulse.db`, không đụng DB thật).
- **Cập nhật snapshot** khi CỐ Ý đổi output API: `UPDATE_SNAPSHOTS=1 npm test`, rồi xem diff `tests/__snapshots__/api.json` trước khi commit.
- **Tạo lại fixture** từ DB của bạn: `npm run fixture` (tự thay email thật bằng `userN@example.test`, xóa visits/telegram).
- **Máy mới:** `npm start` (tự tạo DB trống) rồi `npm run sync:free`. DB không còn nằm trong git.
- **Bản sao lưu trước khi tách:** `data/backup/apppulse-before-refactor-20261215.db` (không commit).

## Nhật ký

- 15/12/2026 — Bước 0 xong. Snapshot 29 endpoint GET, chạy 2 lần liên tiếp cho kết quả giống nhau. Khóa `telegram` trong settings chỉ là cấu hình bật/tắt (`ready`, `kinds`), không phải token.
- 15/12/2026 — Bước 1–4 xong. 5 module (`web`, `steam`, `console`, `trends`, `mini`), 11 nguồn. Đã xóa `src/sources/{steam,minigames,webgames,console,trends}.js`, các hàm `list*` và DDL tương ứng trong `db.js`, các route cũ trong `server.js`, `sync*Source()` trong `sync.js`. Sync miễn phí thật (mạng) trên DB trống: 11/11 nguồn ok, ghi 1,500+ dòng `game_metrics`. Hook mới ngoài kế hoạch: `clearMock()` (Steam xóa dòng demo khi `--clear-mock`). Nền tảng dùng bảng chung chỉ được đếm trong `/api/meta` khi đã có dữ liệu.
- 15/12/2026 — Bước 6 xong. `src/modules/mobile/` giữ toàn bộ mobile (DDL, route, query, sync, 4 nguồn ước lượng trong `estimates/`); đã xóa `src/sources/`. `db.js` 884 → 158 dòng, `sync.js` 653 → 144, `server.js` 727 → 480, không còn nhắc bảng `apps`/`pairs`/`waves`/`linked_groups` hay fetcher của store. Hook mới: `sync.run`/`sync.steps`, `afterSync`, `meta`, route trả `false`. So sánh server cũ (HEAD) và mới trên 2 bản sao fixture: 48 request ngoài snapshot + 54 request theo quyền (user / chưa đăng nhập) trả về giống hệt. Sync thật `countries=['us']`, top 5: 29 app, 0 lỗi, 96 dòng `game_metrics` mobile. Còn lại ngoài module: `seed.js` ghi thẳng bảng mobile, `DEFAULT_SYNC_CFG` trong `server.js` liệt kê id nền tảng (bị snapshot `/api/settings/sync` khóa), proxy icon Google trong `server.js`.
- 15/12/2026 — Bước 5 xong. `public/sections.js` dựng mục store-switch, view và nạp `ui.script`/`ui.init` từ manifest (quy ước: module xuất `read*Params`, `reset*`, `load*`); `ui: null` dùng `generic-ui.js` (Roblox). `sync-ui.js` tạo ô chọn nền tảng và dòng lịch sử từ manifest; `STORE_NAME`/`STORE_LOGO` có fallback cho store lạ. `DEFAULT_SYNC_CFG` lấy từ registry (thêm `roblox: true` vào `/api/settings/sync`, snapshot chỉ đổi 1 dòng). Kiểm tra bằng trình duyệt headless trên DB tạm, không có lỗi console ở mọi mục.
- 15/12/2026 — Bước 7 xong. Commit Roblox chỉ chạm `src/modules/roblox/**` + `tests/roblox.module.test.js` (G1 đạt). Nguồn `search` chạy được (455–461 game, có CCU, like, dislike); `explore` (bảng xếp hạng) và `details` (`games.roblox.com/v1/games` trả placeholder) đang hỏng phía Roblox nên báo lỗi rõ ràng, không ghi số giả. Manifest thêm cờ `games` để mục không phải game (Trends) không bị cộng vào "Số game".
- 15/12/2026 — Merge `main` (e374803: AppstoreSpy, biểu đồ 12 tháng, list bằng SQL) vào nhánh này. AppstoreSpy nằm trọn trong `src/modules/mobile/`: fetcher `lib/appstorespy.js`; số doanh thu/lượt tải là nguồn ước lượng `estimates/appstorespy.js` (batch, ghi `game_metrics`); ba việc không khớp hợp đồng nguồn ước lượng nằm ở `sync.js`: mở rộng catalogue (tạo dòng `apps` mới, chạy ngay sau nguồn này để `app-ads` thấy các app đó), biểu đồ 12 tháng cho top game (cần cặp store + tín hiệu vừa tính → hook mới `sync.finish`), và credit trước/sau (`result.credits`, `options.source = 'spy'`). Route (`/api/apps/batch-monthly`, `spy-chart`, `/api/find` qua FTS, `/api/spy/credits`…) ở `routes.js`; list/sort/lọc bằng SQL, `apps_fts`, cache meta 15 giây ở `repo.js` + `index.js`. Lõi thêm 4 thứ không nhắc tên nền tảng: `sync.finish`, `sync.steps` dạng hàm, `cli` (`node src/sync.js --spy-catalogue`), `startupLog`. Khác `main`: `apps_fts` được `rebuild` 1 lần khi mới tạo (trên `main`, DB có sẵn dữ liệu tìm không ra app nào). So sánh server `main` và server sau merge trên 2 bản sao fixture: 188 request (181 GET) giống hệt, trừ `roblox: true` trong `/api/settings/sync`; test 22/22, snapshot đổi 8 endpoint mobile (list gọn hơn, thứ tự theo SQL, `pairedMobileGames`).
- 15/12/2026 — Roblox thêm 4 nguồn (`ccucheck`, `rotrends`, `gamedata`, `creatorexchange`), mỗi nguồn 1 file; `src/lib/gamedata.js` là bộ đọc gamedata.live dùng chung. Lõi (không nhắc tên nền tảng): chọn giá trị theo ngày → kind → `sourcePriority`, sắp xếp cột khoảng theo `_max`, manifest thêm `metricLabels`. `generic-ui.js`: tooltip nguồn ở mỗi ô, tên nguồn dưới số ước lượng, khoảng `min–max`, mục "So sánh nguồn" trong ngăn chi tiết (giá trị, loại, ngày, link từng nguồn). Sync thật trên DB tạm: lần 1 (DB trống) 5/7 nguồn ok, 588 game, 104 game có ≥ 2 nguồn; lần 2: 787 game, 266 game có ≥ 2 nguồn (CCUCheck 299, gamedata 109). Test 29/29, snapshot API không đổi.
- 15/12/2026 — Console thêm 6 nguồn tham khảo (`gamedata`, `nintendo-ir`, `nintendo-us`, `psblog`, `xbox-mostplayed`, `rawg`), ghi vào `games` + `game_metrics` qua `saveGeneric`; bảng store và `/api/console*` giữ nguyên. Lõi (không nhắc tên nền tảng): xuất `latestMetrics`, `listGeneric` nhận `has=1`. `src/lib/gamedata.js`: ô có nhiều phần tử được tách bằng dấu cách, trang game chỉ có ước lượng trả `twitch` thay cho `players`; `collector()` chuyển sang `src/lib/collector.js`. `generic-ui.js` xuất `compareSection`. Sync thật trên DB tạm: 9/9 nguồn ok (rawg bỏ qua vì không có key), 226 game tham khảo, 41 game có ≥ 2 nguồn; chỉ 7/100 dòng store trùng tên với game tham khảo (3 có ước lượng người chơi) vì bảng store là game mới/giảm giá còn bảng tham khảo là game đông người chơi. Test 36/36, snapshot API không đổi.
- 15/12/2026 — Console bỏ giới hạn số game: PS (10105 = 9889 Best Sellers theo `sales30` + 474 Free-to-Play, id cũ `d71e8e6d…` trả lại danh sách all-games nên chart F2P rỗng, nay `30749d2c…`), Xbox (628, SIGL Game Pass console; cả store 18269 game cần token nối tiếp 731 trang nên chưa làm), Nintendo (20550, Solr `start/rows=1000`, Deals trước) = 31283 dòng trong ~54 s (≈160 request, không có 429); `fetchAllPages`/`mapPool`/`getJson` ở `util.js`, một trang lỗi làm cả nguồn lỗi nên `save()` giữ hàng cũ, `CONSOLE_MAX_ITEMS` để giới hạn lại. `listConsoleGames` phân trang bằng SQL, `latestMetrics` bỏ metric của nguồn store (127k dòng/ngày không ai đọc), `listItems` có cache theo `COUNT|MAX(synced_at)`: `/api/console` ≤190 ms, `/api/apps` ≈35 ms (lần đầu ≈430 ms).
- 15/12/2026 — Web: 10 nguồn (GameDistribution, FreeToGame, itch.io, CrazyGames, Poki, GamePix, GameMonetize, Y8, Armor Games, game-analytics.ru), bỏ giới hạn (crawl theo trang, núm `APPPULSE_WEB_*_MAX_PAGES`; GameMonetize mặc định 100 trang vì Cloudflare 429). `web_games` thêm cột site/title_key/plays/votes/rating (migrate cộng thêm), `games`/`game_metrics` khóa theo titleKey. UI: tab con theo site + "Top theo lượt chơi / phiếu bầu"; API `/api/webgames?site=`, `/api/webgames/top`, `/api/webgames/ref/:id`. Smoke ~63k dòng. Bỏ qua: Coolmath (không có cấu trúc), Newgrounds (403), StatKraken (503), Kongregate.
- 16/12/2026 — Steam: 8 nguồn, mỗi nguồn 1 file (`steam-charts`, `steam-store`, `steamspy`, `steamspy-all`, `steam-details`, `gamalytic`, `gamedata`, `markan`) thay cho `steam-top.js`; bỏ các giới hạn trong code (núm `APPPULSE_STEAM*_*`, `APPPULSE_GAMALYTIC_MAX_PAGES`, `APPPULSE_GAMEDATA_STEAM_MAX_PAGES`, `APPPULSE_MARKAN_GAMES`). `steam_games` vẫn là catalog theo appid (thêm cột genre/publisher/copies_est/revenue_sales_est/*_src/details_at/synced_at, index CCU/sở hữu/số bản/tên), thêm `steam_lists` (danh sách + hạng) và `steam_state` (con trỏ crawl). Số liệu + nguồn ghi vào `game_metrics` (game_id = appid), `games.extra.links` cho nguồn nhỏ; nguồn lớn ghi metric chậm đổi (giá, khoảng sở hữu, số bản…) chỉ khi khác giá trị đã lưu (`sparse`). Ưu tiên cột nhiều nguồn: CCU Steam Charts > SteamSpy; số bản Gamalytic > Markan > gamedata.live; doanh thu gamedata.live > Markan. Route mới `/api/steam?tab=`, `/api/steam/top?by=copies|revenue`, `/api/steam/ref/:id` (`/api/steam` không có `tab` giữ nguyên cho snapshot). UI: chip theo danh sách có đếm + "Top ước lượng doanh thu / số bản" + ngăn "So sánh nguồn". Sync thật trên DB tạm (fixture): 8/8 nguồn ok, 143.415 app (Gamalytic 143.310, Store Top Sellers 6.5k + New & Trending 379, gamedata.live /sales 8.549, SteamSpy top 3x100, Charts 2x100), ~190 s, DB 87 → 102 MB sau 3 lần sync; steam-details bổ sung 10.000 app/lần. Điểm yếu thật: SteamSpy `request=all` lỗi nhiều trang ("Too many connections"/500) nên chỉ đọc được 2.010 app (trang 0–2) qua 3 lần sync, `genre`/`tag` trả `{}`; `/appreviews` đã redirect về trang chủ. Bỏ qua: SteamDB (Cloudflare, không API), VG Insights/GameDiscoverCo (trả phí), Gamalytic `/game/<id>` (cần key). API mỗi tab ≤ 125 ms (tìm kiếm ở tab Top ≈ 220 ms), `/api/apps` 58 ms (lần đầu ≈ 1,2 s); `GET /api/steam` cũ (không `tab`) vẫn quét cả bảng ≈ 1,4 s. Test 61/61; `tests/api.snapshot.test.js` bỏ `latestDay`/`countryDays` (phụ thuộc đồng hồ, đã hỏng từ trước khi sang ngày 16/12), file snapshot không đổi.
- 16/12/2026 — Trends → Trend Radar (kế hoạch `docs/PLAN-trend-radar.html`). Bảng mới `trend_terms(source, geo, term, term_key, rank, score, score_label, url, category, is_game, day)`, khóa `(source, geo, term_key, day)`, xóa dữ liệu > 90 ngày sau mỗi sync; `google_trends`/`youtube_videos` và `/api/trends` giữ nguyên (snapshot không đổi). 11 nguồn từ khóa, mỗi nguồn 1 file: `google-trends` (8 nước), `x-trends` (getdaytrends, dự phòng trends24), `youtube-api` và `reddit` (cần key trong `.env`, thiếu key thì báo disabled chứ không lỗi), `douyin`, `baidu`, `bilibili`, `weibo` (qua tophub), `wikipedia`, `tiktok-games` và `douyin-games` (引力引擎). API mới `/api/trends/radar` (điểm cơ hội = độ phủ × đà tăng ÷ (1 + nguồn cung)), `/api/trends/term`, `/api/trends/suggest` (autocomplete theo yêu cầu, cache 1 ngày). TikTok Creative Center: API cũ đã `deprecated`, chữ ký sinh bằng JS của trang → không làm; MomoRank trùng 引力引擎; 巨量算数 chặn bằng trang JS challenge. Không sửa lõi. Test: `tests/trends.radar.test.js` + fixture `tests/fixtures/trends/` (70/70).
- 16/12/2026 — Steam CCU live không còn giới hạn 100: nguồn mới `steam-ccu` (`src/modules/steam/sources/steam-ccu.js`) gọi `ISteamUserStats/GetNumberOfCurrentPlayers` (Valve, không key, chính xác) cho mọi app còn sống (trong một list, hoặc copies_est ≥ 1000, hoặc đánh giá ≥ 50, hoặc ccu trước đó > 0; DB live ≈ 57k app (hot 6,8k + cold 50k); đo thật ≈ 47 request/s, 0 lần 429 → 600 s ≈ 28k app, nên chia vòng (≈ 2 sync/vòng): HOT = trong list/ccu>0 ( ccu giảm dần) đo mỗi sync, COLD = phần còn lại theo appid từ con trỏ `ccu.next` trong `steam_state`, ngân sách 600 s/sync). Knob: `APPPULSE_STEAM_CCU_CONCURRENCY` (16, giảm một nửa khi 429), `APPPULSE_STEAM_CCU_MAX`, `APPPULSE_STEAM_CCU_BUDGET_S`. `steam-ccu` sở hữu list `charts-ccu` (mọi app có ccu>0, hạng tính trên các app đo trong lần sync) + metric `ccu_live`/`rank_ccu_live` và thắng `steam-charts` ở cột `steam_games.ccu`; `steam-charts` giữ `ccu_peak`, Most Played và `ccu_live` của top 100. Metric chỉ ghi cho app ccu>0 (hằng ngày). Không sửa lõi, snapshot không đổi, UI không đổi (chip lấy số đếm/ghi chú từ server). Test `tests/steam.ccu.test.js` (73/73).
- 16/12/2026 — Ngày ra mắt / ngày update gần nhất cho Steam, Console (PS), Web (itch), Roblox, đều keyless. (1) Roblox: `ccucheck` đọc `/games/{placeId}` cho `APPPULSE_CCUCHECK_DETAILS` game/lần sync (mặc định 15 không key = 18 request/sync, 40 có key; game chưa đọc trước, rồi cũ nhất, không đọc lại trong 3 ngày; lỗi/429 dừng phần chi tiết, không làm hỏng source) → `games.released` = `created_on_roblox`, `extra.updated`/`updated_src`/`details_at` = `updated_on_roblox`. (2) Steam: nguồn mới `steam-news` (`ISteamNews/GetNewsForApp`, bài mới nhất có tag `patchnotes` hoặc tiêu đề update/patch/hotfix/version…) → cột mới `steam_games.last_update/last_update_title/last_update_url/news_at`; ứng viên = app hot (trong list hoặc ccu>0), chưa kiểm tra trước rồi cũ nhất, ≥ 3 ngày mới hỏi lại, `APPPULSE_STEAM_NEWS_PER_SYNC` 3000, luồng 8 (đo 3000 request = 118 s, 0 lần 429). (3) itch: `web_games.updated` từ `updateDate`; `web/util.toIsoDay` đổi sang ngày UTC. (4) PS: list `categoryGridRetrieve` không có ngày, GraphQL chỉ nhận persisted query (không đoán được hash) → `src/modules/console/ps-dates.js` đọc `store.playstation.com/en-us/product/<id>` (~65 KB gzip, `releaseDate` trong `__NEXT_DATA__`), điền dần theo con trỏ `ps.dates.next` (bảng mới `console_state`), `APPPULSE_PS_DATES_PER_SYNC` 1500 / luồng 4 / ngân sách 300 s (đo 400 trang = 80 s, 0 lần 429); ngày đã có được giữ qua lần sync lại. (5) orbispatches.com: KHÔNG làm — danh sách patch tải bằng JS sau Cloudflare Turnstile, chỉ phủ PS4 (CUSA = 515/10.118 dòng PS), nên không có cột `console_games.updated`. Lõi: chỉ `src/core/generic.js` `toGame` thêm `updated` từ `extra.updated` (cần cho sort Roblox). Sửa kèm: worker nhàn rỗi trong `steam-ccu` không bao giờ thoát khi hạ luồng sau 429. API: trường mới chỉ xuất hiện khi có giá trị (snapshot không đổi). UI: cột Phát hành/Cập nhật Steam, Web (khi có dữ liệu), Roblox; drawer có nguồn + link. Test `tests/release-dates.test.js` (82/82).
- 16/12/2026 — Web: nguồn mới `yt-playables` (tab "YouTube Playables", game-analytics.ru/yt-playables: Запуски = lượt chơi, +30 дней, ngày phát hành) và `game-analytics` đọc thêm trang danh sách `/yg/games`, `/poki`, `/crazy-games` (25 game/trang, `?page=N`; núm `APPPULSE_WEB_GA_MAX_PAGES` mặc định 8 trang/portal, `APPPULSE_WEB_YT_MAX_PAGES` mặc định 30 trang = 750 game; site có ~146 trang YT, ~74 Poki). robots.txt: nhóm `User-agent: *` chỉ có `Crawl-delay: 10`, không Disallow (cấm `?page=`/`sortField=` chỉ áp cho Googlebot/Yandex/bing…) → được phân trang; mọi request đi qua `gaGet` (1 request/10 s cho cả 2 nguồn). Ngày phát hành lấy từ thuộc tính `title` của ô ngày (không dùng "2 г. назад"); lượt chơi YT ghi `estimate` (site làm tròn). Cột mới `web_games.gain_30d` (lượt chơi / phiếu bầu tăng 30 ngày), UI thêm cột "+30 ngày"; `plays` YT vào tab Top. Test mới trong `tests/web.module.test.js` (83/83), fixture `tests/fixtures/web/ga-*.html`; snapshot không đổi.
- 16/12/2026 — Trend Radar thêm tab **Streamer & Review** (không key, không Twitch Helix). Bảng module `stream_stats(day, source, game_key, …)` (viewers / hours / channels / mentions / views / extra JSON, giữ 90 ngày) + `review_videos`; không sửa lõi. 4 nguồn mới trong `src/modules/trends/sources/` (đánh dấu `kind: 'stream'`, `save()` bỏ qua chúng ở `trend_terms`): `twitchtracker` (`/games` = người xem TB 7 ngày, `/games/live`, `/time-watched`, `/average-channels`, top streamer của 25 game lớn; Cloudflare trả 429 sau ~10 request ở 1,1 s nên giãn 2,5 s, thử lại 1 lần sau 65 s, 429 tiếp thì giữ các trang đã đọc và ghi chú), `kick` (`/api/v1/subcategories` + `/stream/livestreams/en?subcategory=`; chỉ nhóm Games, dừng khi < 5 người xem), `douyu` (`/japi/weblist/apinc/allpage/6/<n>`, `ol` là độ nóng nên cộng theo game và đánh dấu ước lượng; chỉ cid1 1/9/15, 16 game có tên quốc tế), `youtube-reviews` (RSS của ~120 kênh trong `src/modules/trends/channels.json`, id đã xác minh bằng trang kênh + RSS, ghi đè qua setting `trends_channels` và `POST /api/trends/channels` quyền admin; khớp tên game bằng `match.js`: n-gram dài nhất, tên 1–2 từ phải "popular" (Steam copies/review/CCU, mobile ratings, game đang được stream) vì catalog 150k tên có rất nhiều cụm từ thường). Buzz = 10 × [log10(1+người xem) × (1+tăng trưởng ≤ 300%) + ½·log10(1+kênh) + log10(1+kênh review) × log10(1+lượt xem review)]. API `/api/trends/streams?sort=buzz|viewers|growth|reviews`, `/api/trends/stream?key=`, `/api/trends/channels`. Không có: Facebook Gaming, TikTok LIVE (không API công khai), SullyGnome/StreamsCharts (Cloudflare 403), Twitch GQL (từ chối client-id công khai), Bilibili (robots Disallow). Test `tests/trends.streams.test.js`.
- 17/12/2026 — Mục **Quảng cáo** (module `adcreatives`, api `/api/ads`, UI `public/ads-ui.js`): chip theo loại mẫu (Tất cả · Video · Hình ảnh · Playable · Văn bản/Text, thêm HTML5/GIF/Carousel/Chưa phân loại khi nguồn có), view "Theo game / nhà quảng cáo" và "Theo nguồn". Bảng module `ad_creatives(id=<source>:<creative>, type, advertiser, advertiser_key, game, title_key, text, thumb/preview/landing/page_url, media, regions, first/last_seen, days_running, impressions + label + kind, extra, fetched_at)` giữ 90 ngày, `ads_state` (con trỏ nhà phát hành đã đọc); không ghi vào `games`/`game_metrics` (nguồn chỉ biết tài khoản nhà quảng cáo, không biết game). Id module KHÔNG được là `ads` vì `public/app.js` đã có cột `'ads'` (test tĩnh frontend cấm shared file nêu id module). 3 nguồn: `google-ads` (không key; RPC JSON của adstransparency.google.com, robots.txt 404; nhà phát hành lấy từ DB: apps game, Steam, console, web → SearchSuggestions → SearchCreatives, mỗi sync đọc N nhà phát hành cũ nhất, núm `APPPULSE_ADS_GOOGLE_PUBLISHERS/PAGES/GAP_MS/BUDGET_MS`), `meta-ads` (cần `META_AD_LIBRARY_TOKEN`, chưa test live, loại mẫu 'unknown' vì API không có, không lưu `ad_snapshot_url` vì chứa token), `appgrowing` (cần `APPGROWING_API_KEY` + `APPGROWING_REGION=cn|global`, chưa test live, 1 trang/sync = 100 mục = 100 điểm, nguồn duy nhất gắn nhãn Playable). TikTok Creative Center vẫn 40101 (cần chữ ký) nên không làm. Google đã trả CAPTCHA/HTTP 429 cho client Node sau ~60 request trong ~25 phút (33 request/46 s) và vẫn chặn >1 giờ; nguồn dừng ở 429 và giữ dòng cũ, mặc định hạ còn 12 nhà phát hành/sync, cách 2 s. Snapshot `api.json` chỉ thêm 1 dòng `"adcreatives": true` ở `/api/settings/sync` (cấu hình đồng bộ sinh từ registry). Test `tests/ads.module.test.js` (12), fixture `tests/fixtures/ads/` (Google ghi thật, Meta/AppGrowing dựng từ shape tài liệu).
- 17/12/2026 — Sửa nguồn `google-ads` (BLOCKER review): khớp tên chính xác nhà phát hành ↔ tài khoản Google vẫn nhận nhầm cửa hàng cùng tên ("Nebula Studio LLC" bán dao mài, 138/163 dòng). Gốc: RPC không có trường nền tảng theo mẫu, nhưng `SearchCreatives` có bộ lọc `surface` của chính site (trường 14 của query, enum PLAY=1 MAPS=2 SEARCH=3 SHOPPING=4 YOUTUBE=5, đọc từ main.dart.js trên gstatic). Nay mỗi tài khoản khớp tên chỉ được giữ khi có mẫu chạy trên **Google Play** (cùng request lấy mẫu, không tốn thêm); không có → loại kèm lý do trong báo cáo sync và nhớ 14 ngày trong `ads_state`. YouTube không dùng vì cửa hàng dao cũng chạy YouTube. Cho phép sửa tay: setting `source:adcreatives/google-ads` = `{"allow":["AR…"],"block":["AR…"]}`. Transport đổi sang `curl.exe` (mặc định; Node vẫn bị CAPTCHA/429, curl không; `APPPULSE_ADS_GOOGLE_CLIENT=node` để dùng fetch, `APPPULSE_CURL` đổi binary; timeout 30 s, 429 → lỗi có `status`). Kabam Pte Ltd không có mẫu Play (chỉ Search/YouTube) nên bị loại trừ khi thêm vào `allow`.
