# Nguồn dữ liệu game theo nền tảng

> Download, doanh thu IAP, người chơi, ngày phát hành · dữ liệu chụp ngày 14/12/2026 (chuẩn hóa 15/12/2026)

## Mục lục

- [Chú thích & Lưu ý](#chú-thích--lưu-ý)
- [Tổng quan theo nền tảng](#tổng-quan-theo-nền-tảng)
- [Danh sách nguồn tổng hợp](#danh-sách-nguồn-tổng-hợp)
- [1. Play Store](#1-play-store) (16 chỉ số)
- [2. App Store](#2-app-store) (15 chỉ số)
- [3. Steam](#3-steam) (16 chỉ số)
- [4. WeChat mini game](#4-wechat-mini-game) (15 chỉ số)
- [5. Web game](#5-web-game) (9 chỉ số)
- [6. PlayStation](#6-playstation) (13 chỉ số)
- [7. Nintendo](#7-nintendo) (10 chỉ số)
- [8. Roblox](#8-roblox) (15 chỉ số)
- [9. Quảng cáo (mẫu quảng cáo)](#9-quảng-cáo-mẫu-quảng-cáo) (18 chỉ số) — [Mới] 17/12/2026

## Chú thích & Lưu ý

### Mức kiểm chứng & trạng thái

| Ký hiệu | Ý nghĩa |
| --- | --- |
| **Kiểm chứng A** | Tôi tự chạy API hoặc tự đọc trang gốc |
| **Kiểm chứng B** | Subagent đọc trang gốc, tôi chưa đọc lại |
| **Kiểm chứng C** | Chỉ có nguồn bên thứ ba hoặc chưa xác nhận |
| **Có** | Lấy được miễn phí |
| **Có (trả phí)** | Cần tool trả phí |
| **Có (chủ game)** | Chỉ chủ game xem được |
| **Một phần / Chưa rõ** | Chỉ có một phần hoặc chưa chắc |
| **Không** | Không có nguồn |
| **[Mới]** | Nguồn bổ sung trong lần cập nhật này |

### Lưu ý sử dụng

- **Ước lượng**: Số của bên thứ ba, không phải số thật của store
- **Doanh thu**: Mỗi tool định nghĩa khác (trừ phí store hay chưa, có DLC/quảng cáo không). Không cộng hay so trực tiếp
- **Giá**: Giá và gói có thể đổi; Sensor Tower / VGI chỉ báo giá riêng
- **Phạm vi**: Hiện gồm 8 nền tảng ở mục lục, cộng mục 9 (Quảng cáo) dùng chung cho mọi nền tảng; chưa tách sheet cho Xbox và Epic Games Store (VGI, PlayTracker, Newzoo ở mục PlayStation có phủ thêm Xbox)

## Tổng quan theo nền tảng

| Nền tảng | Download / số bán tổng | Theo ngày | Doanh thu IAP | Ngày phát hành | Số nguồn |
| --- | --- | --- | --- | --- | --- |
| [1. Play Store](#1-play-store) | Mốc installs và bộ đếm maxInstalls (công khai) | Ước lượng trả phí, hoặc tự chụp maxInstalls mỗi ngày | Chỉ có ước lượng | Chính xác (released) | 10 (5 free, 3 trả phí, 2 hỗn hợp) |
| [2. App Store](#2-app-store) | Apple không công bố, chỉ có ước lượng | Ước lượng trả phí | Chỉ có ước lượng | Chính xác (releaseDate) | 11 (6 free, 3 trả phí, 2 hỗn hợp) |
| [3. Steam](#3-steam) | Ước lượng số bản bán | Có nhưng trả phí (API của VGI). CCU theo ngày miễn phí | Ước lượng DLC/IAP ở Gamalytic Pro (thử nghiệm). Bảng top seller của Steam chỉ có thứ hạng | Chính xác | 10 (7 free, 2 trả phí, 1 hỗn hợp) |
| [4. WeChat mini game](#4-wechat-mini-game) | Không có số theo game; chỉ có ước lượng MAU trên báo | Không có | Không có; chỉ có thứ hạng 畅销榜 và ước lượng trên báo | Không tìm thấy nguồn | 12 (8 free, 4 trả phí) |
| [5. Web game](#5-web-game) | Tùy portal: lượt xem hoặc lượt chơi. Poki và CrazyGames chỉ có số phiếu bầu | Có: StatKraken lưu số liệu portal mỗi ngày (từ 02/2026) | Không có | Có trên trang game của một số portal | 9 (9 free, 0 trả phí) |
| [6. PlayStation](#6-playstation) | Ước lượng trả phí; PlayTracker cho số người sở hữu | VGI ghi có chuỗi theo ngày; chưa rõ API có dữ liệu console | VGI có "add-on spend" từ 15/10/2025 | Không có API chính thức | 12 (8 free, 4 trả phí) |
| [7. Nintendo](#7-nintendo) | Số bán trọn đời gồm bản tải về, chỉ cho game first-party; bán lẻ đĩa tại Nhật theo tuần | Không có | Không có | Có (khu vực Mỹ) | 9 (7 free, 2 trả phí) |
| [8. Roblox](#8-roblox) | Không có download; có tổng visits công khai | Có: CCU và visits theo ngày qua tracker (RoMonitor, Rotrends, Statroblox) | Roblox không công bố. Có bảng Top Earning (thứ hạng) và ước lượng của profitable.app, Statroblox | Có ngày tạo (created), không phải ngày ra mắt | 14 (9 free, 1 trả phí, 4 hỗn hợp) |
| [9. Quảng cáo](#9-quảng-cáo-mẫu-quảng-cáo) | Không áp dụng. Dữ liệu là mẫu quảng cáo (creative, copy), nhà quảng cáo, kênh | Ngày chạy đầu / cuối của creative (miễn phí); số ngày chạy, impressions ước lượng (trả phí) | Không. Chỉ có **chi phí mua quảng cáo** ước lượng (trả phí), không phải doanh thu | Ngày creative chạy lần đầu | 20 (8 free, 12 trả phí) |

## Danh sách nguồn tổng hợp

Tổng cộng **107 nguồn** trên 8 nền tảng và mục Quảng cáo (`✔` = đã tự chạy/đọc trong phiên).

| Nền tảng | Nguồn | Dữ liệu lấy được | Phí | Đã kiểm tra | Nền tảng / nguồn khác lấy được |
| --- | --- | --- | --- | --- | --- |
| 1. Play Store | ✔ google-play-scraper (Node) ([link](https://github.com/facundoolano/google-play-scraper)) | Install, ngày phát hành, bảng top | Miễn phí | Có | Chỉ Google Play. Cùng tác giả có app-store-scraper cho App Store |
| 1. Play Store | google-play-scraper (Python) ([link](https://github.com/JoMingyu/google-play-scraper)) | Install, ngày phát hành | Miễn phí | Chưa | Chỉ Google Play |
| 1. Play Store | AppMagic ([link](https://appmagic.rocks)) | Download và doanh thu theo tháng, làm tròn | Miễn phí | Chưa | App Store + Google Play |
| 1. Play Store | Sensor Tower ([link](https://sensortower.com/pricing)) | Ước lượng theo ngày | Trả phí | Chưa | App Store + Google Play; module VGI: Steam, PlayStation, Xbox; Web Insights: website |
| 1. Play Store | ✔ Appfigures (từ gói Boost) ([link](https://appfigures.com/platform/pricing)) | Ước lượng theo ngày | Trả phí | Có | App Store + Google Play |
| 1. Play Store | AppTweak (Enterprise) ([link](https://developers.apptweak.com)) | Ước lượng theo ngày | Trả phí | Chưa | App Store + Google Play |
| 1. Play Store | ✔ AppGazers ([link](https://appgazers.com/pricing)) | Download và doanh thu ước lượng; free, $9.99, $29.99/tháng | Miễn phí / Trả phí | Có | App Store, Google Play, Chrome Web Store |
| 1. Play Store | ✔ 点点数据 (diandian) ([link](https://www.diandian.com)) | Download, doanh thu, người dùng hoạt động (mạnh ở Trung Quốc) | Miễn phí / Trả phí | Có | App Store, Google Play, WeChat mini game / mini program |
| 1. Play Store | ✔ TapTap ([link](https://taptap.cn/top/download?os=android)) | Bảng xếp hạng Android Trung Quốc | Miễn phí | Có | Android + iOS Trung Quốc; có cả game PC |
| 1. Play Store | ✔ Google Play Console (game của bạn) ([link](https://developer.android.com/distribute/console)) | Install, gỡ cài đặt, DAU/MAU, retention, doanh thu, crash | Miễn phí | Có | Chỉ game Google Play của bạn |
| 2. App Store | ✔ iTunes Lookup API ([link](https://itunes.apple.com/lookup?id=<appId>&country=us)) | Ngày phát hành, số lượt đánh giá | Miễn phí | Có | Chỉ App Store |
| 2. App Store | ✔ iTunes RSS (top Games) ([link](https://itunes.apple.com/us/rss/topfreeapplications/limit=200/genre=6014/json)) | Bảng top Games (legacy; xem thêm rss.marketingtools.apple.com) | Miễn phí | Có | Chỉ App Store |
| 2. App Store | AppMagic ([link](https://appmagic.rocks)) | Download và doanh thu theo tháng, làm tròn | Miễn phí | Chưa | App Store + Google Play |
| 2. App Store | Sensor Tower ([link](https://sensortower.com/pricing)) | Ước lượng theo ngày | Trả phí | Chưa | App Store + Google Play; module VGI: Steam, PlayStation, Xbox; Web Insights: website |
| 2. App Store | ✔ Appfigures (từ gói Boost) ([link](https://appfigures.com/platform/pricing)) | Ước lượng theo ngày | Trả phí | Có | App Store + Google Play |
| 2. App Store | 七麦数据 (Qimai) ([link](https://www.qimai.cn)) | Ước lượng cho iOS Trung Quốc | Trả phí | Chưa | App Store (175 quốc gia) + bảng xếp hạng 8 store Android Trung Quốc |
| 2. App Store | ✔ AppGazers ([link](https://appgazers.com/pricing)) | Download và doanh thu ước lượng | Miễn phí / Trả phí | Có | App Store, Google Play, Chrome Web Store |
| 2. App Store | ✔ 点点数据 (diandian) ([link](https://www.diandian.com)) | Download, doanh thu (mạnh ở iOS Trung Quốc) | Miễn phí / Trả phí | Có | App Store, Google Play, WeChat mini game / mini program |
| 2. App Store | ✔ app-store-scraper (Node) ([link](https://github.com/facundoolano/app-store-scraper)) | Bảng xếp hạng, đánh giá, ngày phát hành, giá | Miễn phí | Có | Chỉ App Store (cùng tác giả google-play-scraper) |
| 2. App Store | ✔ Apple Marketing Tools RSS ([link](https://rss.marketingtools.apple.com/)) | Bảng Top Free / Paid Games chính thức (đã bỏ Top Grossing) | Miễn phí | Có | App Store, Apple Music, Podcasts, Books |
| 2. App Store | ✔ App Store Connect Analytics (game của bạn) ([link](https://developer.apple.com/app-store-connect/analytics/)) | Impressions, lượt tải, người dùng, retention, doanh thu | Miễn phí | Có | Chỉ game App Store của bạn |
| 3. Steam | ✔ Steam appdetails ([link](https://store.steampowered.com/api/appdetails?appids=<id>)) | Ngày phát hành, giá | Miễn phí | Có | Chỉ Steam |
| 3. Steam | ✔ Steam GetMostPlayedGames ([link](https://api.steampowered.com/ISteamChartsService/GetMostPlayedGames/v1/)) | Top CCU | Miễn phí | Có | Chỉ Steam |
| 3. Steam | Steam top sellers ([link](https://store.steampowered.com/charts/topselling)) | Thứ hạng theo doanh thu | Miễn phí | Chưa | Chỉ Steam |
| 3. Steam | Markan ([link](https://markan.games/developers/)) | Ước lượng số bán trọn đời | Miễn phí | Chưa | Steam; trường storeListings có cả Google Play cho bản port |
| 3. Steam | SteamDB charts ([link](https://steamdb.info/charts/)) | Lịch sử CCU (không có API) | Miễn phí | Chưa | Chỉ Steam |
| 3. Steam | ✔ Gamalytic ([link](https://gamalytic.com/pricing)) | Ước lượng số bán, doanh thu. Free 250 request/ngày; $30 và $90/tháng | Miễn phí / Trả phí | Có | Chỉ Steam |
| 3. Steam | ✔ Video Game Insights (VGI) ([link](https://app.sensortower.com/vgi/pricing)) | Doanh thu và số bản theo ngày | Trả phí | Có | Steam, PlayStation, Xbox (không có Nintendo); cùng hợp đồng Sensor Tower có mobile |
| 3. Steam | GameDiscoverCo Plus ([link](https://gamediscover.co/docs/mcp)) | Số bán, doanh thu, wishlist, CCU theo giờ | Trả phí | Chưa | Chủ yếu Steam |
| 3. Steam | ✔ Steam appreviews API ([link](https://partner.steamgames.com/doc/store/getreviews)) | Số review tích cực / tiêu cực, nội dung review, giờ chơi | Miễn phí | Có | Chỉ Steam |
| 3. Steam | ✔ Steamworks Sales & Financial API (game của bạn) ([link](https://partner.steamgames.com/doc/finance)) | Bản bán ròng, hoàn tiền, doanh thu ròng, traffic, wishlist | Miễn phí | Có | Chỉ game Steam của bạn |
| 4. WeChat mini game | ✔ 引力引擎 ([link](https://rank.gravity-engine.com/wechat/day)) | 3 bảng xếp hạng, top 20 không cần đăng nhập | Miễn phí | Có | WeChat mini game, Douyin mini game, TikTok |
| 4. WeChat mini game | Bảng xếp hạng chính thức trong WeChat | Thứ hạng (发现 → 游戏 → 排行榜) | Miễn phí | Chưa | Chỉ WeChat |
| 4. WeChat mini game | DataEye研究院 (bài trên news.qq.com) ([link](https://news.qq.com/rain/a/20261201A081YH00)) | Top 100 hằng tháng, ước lượng doanh thu | Miễn phí | Chưa | WeChat + Douyin mini game |
| 4. WeChat mini game | DataEye ADX ([link](https://www.dataeye.com)) | Dữ liệu mua quảng cáo | Trả phí | Chưa | Mini game + game mobile (quảng cáo), 80,000+ game |
| 4. WeChat mini game | QuestMobile ([link](https://www.questmobile.com.cn)) | Ước lượng MAU | Trả phí | Chưa | App Trung Quốc (iOS + Android), mini program / mini game WeChat, Douyin |
| 4. WeChat mini game | CADPA ([link](https://www.cadpa.org.cn/3277/202512/41770.html)) | Quy mô thị trường | Miễn phí | Chưa | Toàn thị trường game Trung Quốc: mobile, PC, console, mini game |
| 4. WeChat mini game | ✔ Bảng tháng DataEye × 引力引擎 ([link](https://news.qq.com/rain/a/20261102A06CD800)) | Top 100 畅销 (IAP) / 畅玩 (quảng cáo) hằng tháng | Miễn phí | Có | WeChat + Douyin mini game |
| 4. WeChat mini game | ✔ 点点数据 (diandian) ([link](https://www.diandian.com/zh/news/9suLFLIpA7ZtNl9vmfmD)) | Bảng xếp hạng mini game có lịch sử | Trả phí | Có | App Store, Google Play, WeChat mini game / mini program |
| 4. WeChat mini game | ✔ MomoRank (Douyin) ([link](https://momorank.com/douyin)) | Bảng xếp hạng Douyin mini game hằng ngày | Miễn phí | Có | Douyin mini game (chưa xác nhận WeChat) |
| 4. WeChat mini game | ✔ WeChat 小游戏数据分析 (game của bạn) ([link](https://developers.weixin.qq.com/minigame/analysis/)) | Người dùng, retention, doanh thu của game mình | Miễn phí | Có | Chỉ game WeChat của bạn |
| 4. WeChat mini game | ✔ 有米云 AppGrowing ([link](https://appgrowing.cn/)) | Mẫu quảng cáo, xu hướng chạy ads mini game & mobile | Trả phí | Có | Mini game + app/game mobile Trung Quốc & quốc tế |
| 4. WeChat mini game | ✔ 巨量算数 (Ocean Engine) ([link](https://trendinsight.oceanengine.com/)) | Chỉ số phổ biến / tìm kiếm trên hệ sinh thái Douyin | Miễn phí | Có | Douyin / thị trường Trung Quốc |
| 5. Web game | Newgrounds ([link](https://www.newgrounds.com)) | Lượt xem, ngày đăng (trên trang game) | Miễn phí | Chưa | Chỉ Newgrounds |
| 5. Web game | Kongregate ([link](https://www.kongregate.com)) | Lượt chơi | Miễn phí | Chưa | Chỉ Kongregate |
| 5. Web game | YouTube Playables ([link](https://www.youtube.com/playables)) | Lượt chơi | Miễn phí | Chưa | Chỉ YouTube Playables |
| 5. Web game | Poki ([link](https://poki.com)) | Phiếu bầu, ngày phát hành | Miễn phí | Chưa | Chỉ Poki |
| 5. Web game | CrazyGames ([link](https://www.crazygames.com)) | Phiếu bầu, ngày phát hành | Miễn phí | Chưa | Chỉ CrazyGames |
| 5. Web game | ✔ StatKraken ([link](https://www.statkraken.com/platform/combined)) | Chuỗi lượt chơi / phiếu bầu theo ngày, 7 portal | Miễn phí | Có | Poki, CrazyGames, Coolmath, Armor Games, Y8, Yandex Games, YouTube Playables |
| 5. Web game | ✔ game-analytics.ru ([link](https://game-analytics.ru/)) | Phiếu bầu, mức tăng 30 ngày (Yandex, CrazyGames, Poki, Playables) | Miễn phí | Có | Yandex Games, CrazyGames, Poki, YouTube Playables |
| 5. Web game | ✔ itch.io (Web games) ([link](https://itch.io/games/platform-web)) | Danh mục và xếp hạng game web/HTML5 indie | Miễn phí | Có | PC downloadable + Web HTML5 indie |
| 5. Web game | ✔ Poki for Developers (game của bạn) ([link](https://developers.poki.com/)) | Tài liệu & cổng phát hành game web trên Poki | Miễn phí | Có | Chỉ game Poki của bạn |
| 6. PlayStation | ✔ gamedata.live ([link](https://gamedata.live/playstation)) | Số người đang chơi ước lượng (khoảng) | Miễn phí | Có | PlayStation, Xbox, Steam |
| 6. PlayStation | ✔ RAWG API ([link](https://rawg.io/apidocs)) | Ngày phát hành, nhà phát triển | Miễn phí | Có | Mọi nền tảng (50 platform, gồm mobile) |
| 6. PlayStation | ✔ MobyGames API ([link](https://www.mobygames.com/api/subscribe/)) | Ngày phát hành; $9.99 / $99.99 mỗi tháng | Trả phí | Có | Mọi nền tảng |
| 6. PlayStation | ✔ PS Blog top downloads ([link](https://blog.playstation.com/tag/playstation-store/)) | Thứ hạng hằng tháng | Miễn phí | Có | Chỉ PlayStation |
| 6. PlayStation | PlayTracker Insight ([link](https://playtracker.net/insight/)) | Ước lượng người sở hữu và người chơi | Miễn phí | Chưa | Steam, PlayStation, Xbox (danh sách theo bên thứ ba) |
| 6. PlayStation | Alinea Substack ([link](https://alineaanalytics.substack.com)) | Top 10 kèm ước lượng | Miễn phí | Chưa | Steam, PlayStation, Xbox |
| 6. PlayStation | IGDB API ([link](https://api-docs.igdb.com)) | Ngày phát hành (cần tài khoản Twitch) | Miễn phí | Chưa | Mọi nền tảng: PC, console, mobile |
| 6. PlayStation | ✔ Video Game Insights (VGI) ([link](https://app.sensortower.com/vgi/pricing)) | Ước lượng số bán, doanh thu, add-on spend | Trả phí | Có | Steam, PlayStation, Xbox (không có Nintendo); cùng hợp đồng Sensor Tower có mobile |
| 6. PlayStation | Alinea Analytics ([link](https://alineaanalytics.com)) | Ước lượng số bán, doanh thu | Trả phí | Chưa | Steam, PlayStation, Xbox |
| 6. PlayStation | Newzoo ([link](https://newzoo.com)) | MAU, số bán (ước lượng) | Trả phí | Chưa | PC, PlayStation, Xbox; Switch chỉ có MAU |
| 6. PlayStation | TrueTrophies (Game Trends) ([link](https://www.truetrophies.com/layout/charts.aspx?chart=2)) | Top 40 game PS4/PS5 chơi nhiều nhất tuần (~3M tài khoản) | Miễn phí | Chưa | Chỉ PlayStation (có trang anh em TrueAchievements cho Xbox) |
| 6. PlayStation | PSPrices ([link](https://psprices.com/)) | Giá, lịch sử giảm giá theo khu vực | Miễn phí | Chưa | PlayStation, Switch, Xbox |
| 7. Nintendo | ✔ RAWG API ([link](https://rawg.io/apidocs)) | Ngày phát hành, nhà phát triển | Miễn phí | Có | Mọi nền tảng (50 platform, gồm mobile) |
| 7. Nintendo | ✔ MobyGames API ([link](https://www.mobygames.com/api/subscribe/)) | Ngày phát hành; $9.99 / $99.99 mỗi tháng | Trả phí | Có | Mọi nền tảng |
| 7. Nintendo | Nintendo IR ([link](https://www.nintendo.co.jp/ir/en/finance/software/index.html)) | Số bán game first-party, cập nhật theo quý | Miễn phí | Chưa | Chỉ Nintendo |
| 7. Nintendo | Famitsu qua Gematsu ([link](https://gematsu.com/tag/famitsu-sales)) | Bán lẻ Nhật theo tuần | Miễn phí | Chưa | Mọi console tại Nhật (PS5, Switch…), bán lẻ đĩa |
| 7. Nintendo | ✔ Top 15 eShop châu Âu (Nintendo Everything đăng lại) ([link](https://nintendoeverything.com/?s=top+15+best-selling+eshop)) | Chỉ thứ hạng, hằng tháng | Miễn phí | Có | Chỉ Nintendo |
| 7. Nintendo | nintendo-switch-eshop (npm) ([link](https://github.com/favna/nintendo-switch-eshop)) | Danh sách game khu vực Mỹ | Miễn phí | Chưa | Chỉ Nintendo (Mỹ) |
| 7. Nintendo | IGDB API ([link](https://api-docs.igdb.com)) | Ngày phát hành | Miễn phí | Chưa | Mọi nền tảng: PC, console, mobile |
| 7. Nintendo | DekuDeals ([link](https://www.dekudeals.com)) | Ngày phát hành, giá | Miễn phí | Chưa | Switch, PlayStation, Xbox (giá, ngày phát hành) |
| 7. Nintendo | Newzoo ([link](https://newzoo.com)) | Chỉ có MAU cho Switch | Trả phí | Chưa | PC, PlayStation, Xbox; Switch chỉ có MAU |
| 8. Roblox | ✔ Roblox API: placeId → universeId ([link](https://apis.roblox.com/universes/v1/places/920587237/universe)) | universeId để gọi các endpoint khác | Miễn phí | Có | Chỉ Roblox |
| 8. Roblox | Roblox API: games (CCU, visits, created) ([link](https://games.roblox.com/v1/games?universeIds=383310974)) | CCU, visits, ngày tạo (trả placeholder từ IP VN; cần IP ngoài VN) | Miễn phí | Chưa | Chỉ Roblox |
| 8. Roblox | ✔ Roblox API: votes, favorites ([link](https://games.roblox.com/v1/games/votes?universeIds=383310974)) | Like/dislike, favorite | Miễn phí | Có | Chỉ Roblox |
| 8. Roblox | ✔ Roblox API: game passes ([link](https://apis.roblox.com/game-passes/v1/universes/383310974/game-passes?passView=Full&pageSize=50)) | Game pass và giá Robux | Miễn phí | Có | Chỉ Roblox |
| 8. Roblox | ✔ Roblox Top Earning chart ([link](https://apis.roblox.com/explore-api/v1/get-sort-content?sessionId=1&sortId=top-earning)) | Thứ hạng theo Robux chi trong 7 ngày | Miễn phí | Có | Chỉ Roblox |
| 8. Roblox | RoMonitor Stats ([link](https://romonitorstats.com/)) | Lịch sử CCU, visits; dữ liệu nền tảng từ 01/2020 | Miễn phí / Trả phí | Chưa | Chỉ Roblox |
| 8. Roblox | Rotrends ([link](https://www.rotrends.com/games)) | CCU, visits, phiên trung bình, favorite, rating, ngày tạo, hạng doanh thu | Miễn phí | Chưa | Chỉ Roblox |
| 8. Roblox | profitable.app ([link](https://profitable.app/roblox)) | Doanh thu ước lượng 30 ngày và trọn đời (USD) | Trả phí | Chưa | Chỉ Roblox |
| 8. Roblox | Statroblox ([link](https://statroblox.com/roblox-game-stats)) | CCU 5 phút, doanh thu ước lượng có khoảng; Pro $9/tháng | Miễn phí / Trả phí | Chưa | Chỉ Roblox |
| 8. Roblox | ✔ Roblox Creator Hub Analytics (game của bạn) ([link](https://create.roblox.com/docs/production/analytics)) | DAU, retention, doanh thu, ARPPU, benchmark | Miễn phí | Có | Chỉ Roblox |
| 8. Roblox | ✔ Creator Exchange ([link](https://creatorexchange.io/)) | Ước lượng doanh thu Robux, CCU game Roblox | Miễn phí / Trả phí | Có | Chỉ Roblox |
| 8. Roblox | ✔ RoWatcher ([link](https://rowatcher.com/)) | CCU, lượt truy cập, ước lượng doanh thu | Miễn phí | Có | Chỉ Roblox |
| 8. Roblox | ✔ CCUCheck ([link](https://ccucheck.com/)) | Theo dõi CCU và ước lượng doanh thu (Pro $29) | Miễn phí / Trả phí | Có | Chỉ Roblox |
| 8. Roblox | ✔ Rolimon's ([link](https://www.rolimons.com/)) | Lịch sử game & kinh tế vật phẩm Limited Roblox | Miễn phí | Có | Chỉ Roblox |
| 9. Quảng cáo | Meta Ad Library + Ad Library API ([link](https://www.facebook.com/ads/library/api)) | Creative, Page, ngày chạy, nơi hiển thị; impressions ước tính cho quảng cáo ở EU/UK | Miễn phí | Chưa | Facebook, Instagram, Messenger, Audience Network |
| 9. Quảng cáo | TikTok Commercial Content API ([link](https://developers.tiktok.com/products/commercial-content-api/)) | Ngày đăng / lần cuối, targeting, số người xem quảng cáo | Miễn phí (đăng ký) | Chưa | Chỉ quảng cáo TikTok ở EU |
| 9. Quảng cáo | TikTok Creative Center – Top Ads ([link](https://ads.tiktok.com/business/creativecenter/inspiration/topads/pc/en)) | Top quảng cáo theo ngành / khu vực (chưa xác minh chỉ số) | Miễn phí | Chưa | Chỉ TikTok |
| 9. Quảng cáo | Google Ads Transparency Center + BigQuery ([link](https://console.cloud.google.com/marketplace/product/bigquery-public-data/google-ads-transparency-center)) | Advertiser, định dạng, khoảng impressions theo khu vực, ngày hiển thị đầu / cuối | Miễn phí | Chưa | Google Search, YouTube, Display, Play (quảng cáo app) |
| 9. Quảng cáo | ✔ 巨量创意 (Ocean Engine) ([link](https://cc.oceanengine.com/inspiration)) | Creative hot, landing page, insight ngành (cần tài khoản 巨量引擎) | Miễn phí (đăng nhập) | Có | Douyin, Toutiao, 穿山甲 (Trung Quốc) |
| 9. Quảng cáo | X Ads Repository ([link](https://ads.x.com/ads-repository)) | Creative, ngày chạy, số người xem (khoảng) | Miễn phí | Chưa | Chỉ X |
| 9. Quảng cáo | Snap Ads Gallery ([link](https://adsgallery.snap.com/)) | Quảng cáo ở EU và một số khu vực trong 12 tháng | Miễn phí | Chưa | Chỉ Snapchat |
| 9. Quảng cáo | Microsoft Ad Library + API ([link](https://learn.microsoft.com/en-us/advertising/guides/ad-library-api?view=bingads-13)) | Nội dung quảng cáo, advertiser (quảng cáo tìm kiếm ở EEA) | Miễn phí | Chưa | Chỉ Bing |
| 9. Quảng cáo | ✔ AppGrowing (有米云) CN / Global ([link](https://appgrowing.cn/page/pricing)) | Creative, BXH game đang chạy ads, số ngày chạy, chi phí ads ước lượng; có MCP/API | Trả phí | Có | Mobile game/app, mini game WeChat/Douyin, CN + global |
| 9. Quảng cáo | SocialPeta / 广大大 ([link](https://guangdada.net/faq)) | Creative, advertiser, landing page, phân tích creative bằng AI | Trả phí (báo giá) | Chưa | App + web, toàn cầu |
| 9. Quảng cáo | DataEye ADX 国内 / 海外 ([link](https://www.dataeye.com/oversea.html)) | Creative game & phim ngắn, BXH media / công ty | Trả phí | Chưa | 98 media TQ; 31 media ngoài TQ |
| 9. Quảng cáo | Sensor Tower Ad Intelligence + Pathmatics ([link](https://sensortower.com/product/digital-advertising/pathmatics)) | Creative, advertiser, chi phí / impressions ước lượng; API qua Sensor Tower Connect | Trả phí (báo giá) | Chưa | Mobile ad network, web, social, CTV |
| 9. Quảng cáo | Insightrackr ([link](https://www.insightrackr.com/)) | Creative, BXH app theo đầu tư quảng cáo, có tab Game | Trả phí | Chưa | 200+ media, 148 quốc gia |
| 9. Quảng cáo | Apptica Ad Intelligence ([link](https://apptica.com/en/ad-intelligence)) | Banner, video, playable ads; ad network; publisher | Trả phí | Chưa | App Store + Google Play |
| 9. Quảng cáo | MobileAction ([link](https://mobileaction.co/pricing/)) | Xu hướng creative theo danh mục / network, Apple Search Ads; có API riêng | Trả phí | Chưa | App Store + Google Play |
| 9. Quảng cáo | BigSpy ([link](https://bigspy.com/pricing)) | Creative social + ad network, lọc ngành Game | Trả phí | Chưa | FB, IG, Google, YouTube, X, TikTok, Pangle, AppLovin |
| 9. Quảng cáo | PiPiADS ([link](https://www.pipiads.com/pricing)) | Creative TikTok / Facebook theo credit; API qua sales | Trả phí | Chưa | TikTok, Facebook |
| 9. Quảng cáo | AdSpy ([link](https://adspy.com/)) | Creative Facebook / Instagram | Trả phí | Chưa | Facebook, Instagram |
| 9. Quảng cáo | Minea ([link](https://minea.com/pricing)) | Quảng cáo Meta, AI phân tích ad (thiên e-commerce) | Trả phí | Chưa | Meta |
| 9. Quảng cáo | Foreplay ([link](https://www.foreplay.co/pricing)) | Swipe file: lưu và chia sẻ creative tham khảo | Trả phí | Chưa | Facebook, TikTok, Instagram, LinkedIn |

## 1. Play Store

| Nhóm chỉ số | Chỉ số | Lấy được? | Loại số liệu | Độ chi tiết | Nguồn | Phí | Kiểm chứng | Ghi chú |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Download | Tổng install (mốc) | Có | Mốc làm tròn | Trọn đời | google-play-scraper: installs / minInstalls ([link](https://github.com/facundoolano/google-play-scraper)) | Miễn phí | A | Ví dụ Royal Match: "100,000,000+" |
| Download | Bộ đếm install (maxInstalls / realInstalls) | Có | Xấp xỉ | Trọn đời | google-play-scraper: maxInstalls ([link](https://github.com/facundoolano/google-play-scraper)) | Miễn phí | A | Royal Match: 389,267,151. Google không ghi tài liệu về độ chính xác. Tự chụp mỗi ngày rồi lấy chênh lệch để ra install theo ngày |
| Download | Download theo ngày, theo quốc gia | Có (trả phí) | Ước lượng | Ngày / quốc gia | Sensor Tower; Appfigures (từ gói Boost $599.99/tháng); AppTweak (Enterprise) ([link](https://sensortower.com/pricing)) | Trả phí | B | Sensor Tower không ước lượng cho store Android bên thứ ba ở Trung Quốc |
| Download | Download theo tháng, toàn cầu | Có | Ước lượng (làm tròn) | Tháng / toàn cầu | AppMagic gói free ([link](https://appmagic.rocks)) | Miễn phí | B | AppMagic tự công bố sai số khoảng 10%, kém tin cậy dưới 10K download/tháng |
| Download | Download + doanh thu ước lượng | Có | Ước lượng | Chưa rõ | AppGazers (Free; Basic $9.99, Pro $29.99/tháng) ([link](https://appgazers.com/pricing)) | Miễn phí / trả phí | A | [Mới] Có MCP server và Chrome extension. Chưa có đánh giá độc lập về độ chính xác |
| Download | Download, doanh thu, người dùng hoạt động | Có (trả phí) | Ước lượng | Theo khu vực | 点点数据 (diandian) ([link](https://www.diandian.com)) | Free giới hạn / trả phí | A | [Mới] Mạnh về thị trường Trung Quốc; bản 5.6 (06/2026) thêm bảng xu hướng người dùng hoạt động |
| Doanh thu | Doanh thu IAP + subscription | Có (trả phí) | Ước lượng | Ngày / quốc gia (trả phí); tháng (free) | Sensor Tower; AppMagic; Appfigures ([link](https://sensortower.com/pricing)) | Trả phí / free theo tháng | B | Định nghĩa khác nhau: AppMagic và Appfigures đã trừ phí store; tài liệu Sensor Tower tự mâu thuẫn (net vs gross). Không cộng chéo |
| Doanh thu | Doanh thu quảng cáo | Không | Không có | – | – | – | B | Sensor Tower, AppMagic, Appfigures đều không ước lượng doanh thu quảng cáo |
| Doanh thu | Có IAP không, khoảng giá IAP | Có | Chính xác | Hiện tại | google-play-scraper: offersIAP, IAPRange ([link](https://github.com/facundoolano/google-play-scraper)) | Miễn phí | A | Royal Match: "$0.49 - $99.99 per item" |
| Người dùng | DAU / MAU, retention, thời gian chơi | Có (trả phí) | Ước lượng | Ngày / tuần | Sensor Tower Mobile App Insights, Advanced Usage Insights ([link](https://sensortower.com/pricing)) | Trả phí | A | Usage Insights dựa trên panel người dùng |
| Đánh giá | Số rating, điểm trung bình | Có | Chính xác | Hiện tại | google-play-scraper: ratings, score ([link](https://github.com/facundoolano/google-play-scraper)) | Miễn phí | A | Royal Match: 11,111,410 rating |
| Xếp hạng | Top free / top grossing Games | Có | Thứ hạng | Hiện tại / quốc gia | google-play-scraper: list(TOP_FREE / GROSSING, GAME) ([link](https://github.com/facundoolano/google-play-scraper)) | Miễn phí | A | Lịch sử hạng phải tự lưu hoặc mua tool |
| Xếp hạng | Bảng xếp hạng Android Trung Quốc | Có | Thứ hạng | 20 phút / Trung Quốc | TapTap 热门榜, 预约榜, 新品榜… ([link](https://taptap.cn/top/download?os=android)) | Miễn phí | A | [Mới] Google Play không có ở Trung Quốc; TapTap xếp theo độ hot download, có cả bảng đặt trước |
| Thông tin | Ngày phát hành | Có | Chính xác | – | google-play-scraper: released ([link](https://github.com/facundoolano/google-play-scraper)) | Miễn phí | A | Royal Match: Feb 25, 2021 |
| Thông tin | Ngày cập nhật gần nhất | Có | Chính xác | – | google-play-scraper: updated ([link](https://github.com/facundoolano/google-play-scraper)) | Miễn phí | A | – |
| Game của bạn | Install, gỡ cài đặt, DAU/MAU, retention, doanh thu, crash/ANR | Có (chủ game) | Chính xác | Ngày / quốc gia | Google Play Console ([link](https://developer.android.com/distribute/console)) | Miễn phí | A | [Mới] Chỉ chủ app/game xem được; bổ sung để đồng bộ nhóm chỉ số với WeChat/Web/Roblox |

## 2. App Store

| Nhóm chỉ số | Chỉ số | Lấy được? | Loại số liệu | Độ chi tiết | Nguồn | Phí | Kiểm chứng | Ghi chú |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Download | Tổng download | Không | Không có | – | Apple không công bố | – | A | iTunes Lookup không có trường download/install nào |
| Download | Download theo ngày, theo quốc gia | Có (trả phí) | Ước lượng | Ngày / quốc gia | Sensor Tower; Appfigures (từ Boost); AppTweak (Enterprise) ([link](https://sensortower.com/pricing)) | Trả phí | B | – |
| Download | Download theo tháng, toàn cầu | Có | Ước lượng (làm tròn) | Tháng / toàn cầu | AppMagic gói free ([link](https://appmagic.rocks)) | Miễn phí | B | – |
| Download | Download iOS Trung Quốc | Có (trả phí) | Ước lượng | Chưa rõ | 七麦数据 (Qimai) ([link](https://www.qimai.cn)) | Trả phí (hội viên) | B | Chỉ iPhone/iPad; giá và độ chi tiết chưa xác nhận |
| Download | Download + doanh thu ước lượng | Có | Ước lượng | Chưa rõ | AppGazers (Free; Basic $9.99, Pro $29.99/tháng) ([link](https://appgazers.com/pricing)) | Miễn phí / trả phí | A | [Mới] Chưa có đánh giá độc lập về độ chính xác |
| Download | Download, doanh thu, người dùng hoạt động | Có (trả phí) | Ước lượng | Theo khu vực | 点点数据 (diandian) ([link](https://www.diandian.com)) | Free giới hạn / trả phí | A | [Mới] Mạnh về iOS Trung Quốc, thay thế/đối chiếu với 七麦 |
| Doanh thu | Doanh thu IAP + subscription | Có (trả phí) | Ước lượng | Ngày / quốc gia | Sensor Tower; AppMagic; Appfigures; Qimai ([link](https://sensortower.com/pricing)) | Trả phí | B | Định nghĩa net/gross khác nhau giữa tool |
| Doanh thu | Doanh thu quảng cáo | Không | Không có | – | – | – | B | – |
| Người dùng | DAU / MAU, retention | Có (trả phí) | Ước lượng | Ngày / tuần | Sensor Tower ([link](https://sensortower.com/pricing)) | Trả phí | A | – |
| Đánh giá | Số lượt đánh giá | Có | Chính xác | Hiện tại / quốc gia | iTunes Lookup: userRatingCount ([link](https://itunes.apple.com/lookup?id=1482155847&country=us)) | Miễn phí | A | Royal Match US: 3,917,389 |
| Xếp hạng | Top free / paid / grossing Games | Có | Thứ hạng | Hiện tại / quốc gia, top 200 | iTunes RSS genre=6014 ([link](https://itunes.apple.com/us/rss/topgrossingapplications/limit=200/genre=6014/json)) | Miễn phí | A | Feed legacy, Apple có thể ngừng; bảng Free/Paid mới dùng Apple Marketing Tools (rss.marketingtools.apple.com) — bản mới đã bỏ Top Grossing |
| Xếp hạng | Top free / paid / grossing Games (qua scraper) | Có | Thứ hạng | Hiện tại / quốc gia | app-store-scraper (Node) ([link](https://github.com/facundoolano/app-store-scraper)) | Miễn phí | A | [Mới] Tách thành nguồn riêng (trước chỉ nhắc trong Play Store); lấy chart, review, ngày phát hành |
| Thông tin | Ngày phát hành | Có | Chính xác | – | iTunes Lookup: releaseDate ([link](https://itunes.apple.com/lookup?id=1482155847&country=us)) | Miễn phí | A | Royal Match: 2021-02-25 |
| Thông tin | Ngày ra bản mới nhất, giá | Có | Chính xác | – | iTunes Lookup: currentVersionReleaseDate, price ([link](https://itunes.apple.com/lookup?id=1482155847&country=us)) | Miễn phí | A | – |
| Game của bạn | Impressions, lượt tải, người dùng, retention, doanh thu, crash | Có (chủ game) | Chính xác | Ngày / quốc gia | App Store Connect Analytics ([link](https://developer.apple.com/app-store-connect/analytics/)) | Miễn phí | A | [Mới] Chỉ chủ app/game xem được |

## 3. Steam

| Nhóm chỉ số | Chỉ số | Lấy được? | Loại số liệu | Độ chi tiết | Nguồn | Phí | Kiểm chứng | Ghi chú |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Số bán | Số bản bán trọn đời | Có | Ước lượng | Trọn đời | Markan (thấp/giữa/cao); Gamalytic; VGI ([link](https://markan.games/developers/)) | Miễn phí / trả phí | B | Gamalytic tự công bố 77% ước lượng trong sai số ±30% (2023) |
| Số bán | Số bản bán theo ngày | Có (trả phí) | Ước lượng | Ngày | VGI API ([link](https://app.sensortower.com/vgi/api-information)) | Trả phí | A | API là phần mua thêm |
| Số bán | Owners (dải) | Có | Ước lượng thô | Trọn đời | SteamSpy ([link](https://steamspy.com/api.php)) | Miễn phí | B | Kém tin cậy từ khi Steam đổi quyền riêng tư 04/2018; bỏ qua số dưới 30,000 |
| Số bán | Quy đổi từ số review | Có | Ước lượng thô | Trọn đời | Số review × hệ số (trung vị ~29–35) ([link](https://markan.games/developers/)) | Miễn phí | B | Gamalytic 2023: trung vị ~35; GameDiscoverCo 2022: 29. Không có nguồn gốc cho "30–50" |
| Số bán | Số bán, doanh thu, wishlist theo thời gian; CCU theo giờ | Có (trả phí) | Ước lượng | Chưa rõ | GameDiscoverCo Plus (có MCP) ([link](https://gamediscover.co/docs/mcp)) | Trả phí (~$19/tháng) | C | [Mới] Giá chỉ có từ nguồn bên thứ ba; họ tự ghi số ước lượng là "directional" |
| Doanh thu | Doanh thu bán game | Có | Ước lượng | Trọn đời (free); ngày (VGI) | Gamalytic (gross); VGI (gross); Markan (net = giá × số bán × 0.348) ([link](https://gamalytic.com/pricing)) | Free / $30 / $90 / tháng | A | Gross = chưa trừ phần Steam giữ; không cộng chéo giữa tool |
| Doanh thu | Doanh thu DLC / in-game (tương đương IAP) | Một phần | Ước lượng | Chưa rõ | Gamalytic Pro (thử nghiệm); VGI add-on spend; Markan MCP (khoảng thô) ([link](https://gamalytic.com/pricing)) | Trả phí | B | Với game F2P, Gamalytic tính mọi nguồn doanh thu; độ chính xác thấp hơn |
| Doanh thu | Top seller theo doanh thu | Có | Thứ hạng | Hiện tại / tuần | Steam charts topselling ([link](https://store.steampowered.com/charts/topselling)) | Miễn phí | B | Xếp theo mọi nguồn doanh thu, gồm DLC và giao dịch trong game |
| Người chơi | CCU hiện tại | Có | Chính xác | Thời điểm gọi | Steam API GetNumberOfCurrentPlayers ([link](https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=730)) | Miễn phí | A | – |
| Người chơi | Top 100 theo peak CCU | Có | Chính xác | Ngày | Steam API GetMostPlayedGames ([link](https://api.steampowered.com/ISteamChartsService/GetMostPlayedGames/v1/)) | Miễn phí | A | Có last_week_rank, không có tên game |
| Người chơi | Lịch sử CCU | Có | Chính xác | Giờ / ngày | SteamDB; SteamCharts (từ 07/2012); Gamalytic API; VGI ([link](https://steamdb.info/charts/)) | Miễn phí / trả phí | B | SteamDB không có API và cấm scrape |
| Người chơi | Thời gian chơi, phân bổ theo quốc gia | Có (trả phí) | Ước lượng | Top 20 quốc gia | VGI (game >500 review); Gamalytic ([link](https://app.sensortower.com/vgi/pricing)) | Trả phí | B | – |
| Quan tâm | Followers, wishlist | Có (trả phí) | Ước lượng / chính xác | Ngày | VGI (followers); Gamalytic (wishlist ước lượng) ([link](https://app.sensortower.com/vgi/pricing)) | Trả phí | B | – |
| Đánh giá | Số review tích cực / tiêu cực | Có | Chính xác | Hiện tại | Steam appreviews API; Markan get; SteamSpy ([link](https://partner.steamgames.com/doc/store/getreviews)) | Miễn phí | A | Endpoint store.steampowered.com/appreviews/<id>?json=1 đôi khi trả HTML/redirect nếu thiếu tham số hoặc gặp trang kiểm tra tuổi |
| Thông tin | Ngày phát hành, giá, thể loại, DLC | Có | Chính xác | – | Steam appdetails ([link](https://store.steampowered.com/api/appdetails?appids=1245620)) | Miễn phí | A | Endpoint không có trong tài liệu chính thức của Valve |
| Game của bạn | Số bản bán ròng, hoàn tiền, doanh thu ròng, traffic, wishlist | Có (chủ game) | Chính xác | Ngày / quốc gia | Steamworks Sales & Financial API ([link](https://partner.steamgames.com/doc/finance)) | Miễn phí | A | [Mới] Chỉ chủ game xem được qua Steamworks backend hoặc IPartnerFinancialsService |

## 4. WeChat mini game

| Nhóm chỉ số | Chỉ số | Lấy được? | Loại số liệu | Độ chi tiết | Nguồn | Phí | Kiểm chứng | Ghi chú |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Xếp hạng | Bảng 人气 / 畅销 / 畅玩 | Có | Thứ hạng | Ngày / tuần / tháng | 引力引擎 ([link](https://rank.gravity-engine.com/wechat/day)) | Miễn phí (top 20) | A | Đăng nhập để xem đủ 100 và lịch sử; có cả Douyin |
| Xếp hạng | Bảng xếp hạng chính thức | Có | Thứ hạng | 7 ngày gần nhất | WeChat: 发现 → 游戏 → 排行榜 | Miễn phí | B | WeChat nói bảng 畅销 phản ánh số người trả tiền và mức doanh thu |
| Xếp hạng | Bảng 100 hằng tháng (畅销 / 畅玩 / 人气) | Có | Thứ hạng | Tháng | DataEye × 引力引擎 (bài trên news.qq.com) ([link](https://news.qq.com/rain/a/20261102A06CD800)) | Miễn phí | A | [Mới] 畅销榜 chủ yếu xếp theo IAP, 畅玩榜 chủ yếu theo IAA; link là bài mẫu tháng 11/2026 (xem bảng cập nhật tại rank.gravity-engine.com) |
| Xếp hạng | Bảng xếp hạng mini game, có lịch sử hạng | Có (trả phí) | Thứ hạng | Ngày | 点点数据 (diandian) ([link](https://www.diandian.com/zh/news/9suLFLIpA7ZtNl9vmfmD)) | Trả phí | A | [Mới] Ra mắt bản 5.6, 18/06/2026; lọc theo thể loại và nhãn |
| Xếp hạng | Bảng xếp hạng Douyin mini game | Có | Thứ hạng | Ngày | MomoRank ([link](https://momorank.com/douyin)) | Miễn phí | A | [Mới] Xếp tổng hợp từ lượt truy cập, quảng cáo và trả phí (theo mô tả của site); có công ty và biến động hạng |
| Thông tin | Công ty, thể loại, biến động hạng, số ngày giữ top | Có | Chính xác | Ngày | 引力引擎 ([link](https://rank.gravity-engine.com/wechat/day)) | Miễn phí | A | – |
| Người dùng | Số người đã chơi | Một phần | Mốc làm tròn | Trọn đời | Trang xếp hạng PC của WeChat ("1000万+人玩过") | Miễn phí | C | – |
| Người dùng | MAU theo game | Một phần | Ước lượng (báo chí) | Tháng | QuestMobile ([link](http://www.gamelook.com.cn/2025/10/581075)) | Trả phí (báo cáo) | B | Ví dụ 《王者征途》 13.977 triệu MAU tháng 8 |
| Doanh thu | Doanh thu (流水) theo game | Một phần | Ước lượng (báo chí) | Tháng | DataEye研究院 ([link](https://news.qq.com/rain/a/20250902A01U4Z00)) | Miễn phí (bài báo) | B | Không tool nào bán công khai số này theo game; link là bài tổng hợp mẫu trên news.qq.com (12/2026) |
| Marketing | Mẫu quảng cáo, mức chi mua người dùng | Có (trả phí) | Ước lượng | Ngày | DataEye ADX; 有米云 AppGrowing ([link](https://www.dataeye.com)) | Trả phí (DataEye ADX 国内 từ ¥12.000 / sản phẩm / năm, theo trang hãng) | B | Giá DataEye: [dataeye.com/adxray](https://www.dataeye.com/adxray.html) (tính theo từng sản phẩm theo dõi, xác minh 17/12/2026); AppGrowing (appgrowing.cn) mạnh theo dõi mẫu quảng cáo mini game. Xem thêm [mục 9](#9-quảng-cáo-mẫu-quảng-cáo) |
| Quan tâm | Chỉ số phổ biến / tìm kiếm | Có | Chỉ số | Ngày | 阿拉丁指数; 巨量算数 (Douyin) ([link](https://trendinsight.oceanengine.com/)) | Miễn phí | B | Chỉ số tương đối, không phải số người dùng. 巨量算数 (trendinsight.oceanengine.com) truy cập ổn định; 阿拉丁指数 (aldzs.com) timeout khi kiểm tra từ ngoài TQ |
| Thị trường | Doanh thu toàn thị trường, tỷ lệ IAP / quảng cáo | Có | Số công bố | Năm | CADPA (中国音数协) ([link](https://www.cadpa.org.cn/3277/202512/41770.html)) | Miễn phí | B | 2025: ¥53.535 tỷ; IAP 68.11%, quảng cáo 31.89% |
| Thông tin | Ngày phát hành | Không | Không có | – | – | – | B | Ngày cấp 版号 / đăng ký không phải ngày ra mắt |
| Download | Download | Không áp dụng | – | – | – | – | – | Mini game không cài đặt |
| Game của bạn | Người dùng mới, hoạt động, retention, thời lượng; doanh thu ngày, người trả tiền lần đầu, tỷ lệ trả tiền; chân dung, kênh | Có (chủ game) | Chính xác | Ngày / thời gian thực | WeChat 小游戏数据分析 (backend, 小游戏助手, API) ([link](https://developers.weixin.qq.com/minigame/analysis/)) | Miễn phí | A | Doanh thu = IAP trước chia sẻ + quảng cáo sau chia sẻ + phần khác (theo tài liệu WeChat, sửa 17/04/2026) |

## 5. Web game

| Nhóm chỉ số | Chỉ số | Lấy được? | Loại số liệu | Độ chi tiết | Nguồn | Phí | Kiểm chứng | Ghi chú |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Lượt chơi | Lượt chơi / lượt xem | Một phần | Chính xác (do portal hiển thị) | Trọn đời | Newgrounds (views); Kongregate (plays); YouTube Playables (plays) ([link](https://www.newgrounds.com)) | Miễn phí | B | Poki và CrazyGames không hiện lượt chơi |
| Đánh giá | Điểm, số phiếu bầu | Có | Chính xác | Trọn đời | Poki; CrazyGames; Newgrounds ([link](https://poki.com)) | Miễn phí | B | Poki Subway Surfers: 4.4 (21,720,146 votes) |
| Lượt chơi | Chuỗi lượt chơi / phiếu bầu theo ngày | Có | Chính xác (đọc từ portal) | ~1–4 ngày / từ 02/2026 | StatKraken: Poki, CrazyGames, Coolmath (phiếu bầu); Armor Games, Y8 (lượt chơi); Yandex Games… ([link](https://www.statkraken.com/platform/combined)) | Miễn phí | A | 74,203 game trên 7 portal. Trước đó trả lỗi 503, nay đã hoạt động lại |
| Lượt chơi | Phiếu bầu và mức tăng 30 ngày | Có | Chính xác (đọc từ portal) | 30 ngày | game-analytics.ru: Yandex Games, CrazyGames, Poki, YouTube Playables ([link](https://game-analytics.ru/)) | Miễn phí | A | [Mới] Giao diện tiếng Nga; mạnh về Yandex Games |
| Thông tin | Ngày phát hành / đăng | Có | Chính xác | – | Poki; CrazyGames; Newgrounds; GameDistribution ([link](https://gamedistribution.com)) | Miễn phí | B | Kongregate không thấy ngày |
| Doanh thu | Doanh thu theo game | Không | Không có | – | – | – | B | Poki: chỉ quảng cáo, không IAP; CrazyGames: IAP qua Xsolla, chỉ theo lời mời |
| Lưu lượng | Lưu lượng truy cập domain | Có | Ước lượng | Tháng | Similarweb ([link](https://www.similarweb.com)) | Free giới hạn / trả phí | C | Theo domain, không theo game |
| Xếp hạng | Danh mục & xếp hạng game web/HTML5 indie | Có | Thứ hạng | Hiện tại | itch.io (Web games) ([link](https://itch.io/games/platform-web)) | Miễn phí | A | [Mới] Portal game web/indie lớn; có xếp hạng phổ biến/mới/bán chạy, không công khai tổng lượt chơi |
| Game của bạn | Người chơi, thời gian chơi, retention, doanh thu | Có (chủ game) | Chính xác | Ngày | CrazyGames Developer Portal; Poki for Developers ([link](https://docs.crazygames.com)) | Miễn phí | B | CrazyGames trả tiền hằng tháng, tối thiểu €100; Poki for Developers xem tại developers.poki.com |

## 6. PlayStation

| Nhóm chỉ số | Chỉ số | Lấy được? | Loại số liệu | Độ chi tiết | Nguồn | Phí | Kiểm chứng | Ghi chú |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Số bán | Số bản bán, doanh thu | Có (trả phí) | Ước lượng | Ngày (VGI) | VGI; Alinea; Newzoo ([link](https://app.sensortower.com/vgi/pricing)) | Trả phí | B | Chưa rõ API của VGI có dữ liệu console không |
| Doanh thu | Chi tiêu trong game (add-on spend) | Có (trả phí) | Ước lượng | Từ 15/10/2025 | VGI ([link](https://app.sensortower.com/vgi/pricing)) | Trả phí | B | Alinea có doanh thu DLC; Ampere chưa xác nhận |
| Người chơi | Người sở hữu, người chơi hoạt động | Có | Ước lượng | Trễ 7–14 ngày | PlayTracker Insight ([link](https://playtracker.net/insight/)) | Free / €12 / €80 mỗi tháng | B | Ước lượng từ mẫu người dùng của họ; giá từ bên thứ ba |
| Người chơi | DAU / MAU | Có (trả phí) | Ước lượng | Ngày / tháng | Newzoo; VGI ([link](https://newzoo.com)) | Trả phí | B | – |
| Người chơi | Số người sở hữu theo trophy | Có | Mẫu | Trọn đời | PSNProfiles ([link](https://psnprofiles.com)) | Miễn phí | B | Chỉ là mẫu người dùng PSNProfiles, không phải số bán |
| Người chơi | Số người đang chơi (khoảng) | Có | Ước lượng (khoảng) | 15 phút / 7 ngày | gamedata.live (cả Xbox) ([link](https://gamedata.live/playstation)) | Miễn phí | A | [Mới] Ví dụ GTA VI: 230K–900K người chơi. Không công bố phương pháp, chỉ dùng tham khảo |
| Người chơi | Top 40 game PS4/PS5 nhiều người chơi nhất tuần | Có | Thứ hạng (mẫu ~3 triệu tài khoản) | Tuần / toàn cầu | TrueTrophies (Game Trends) ([link](https://www.truetrophies.com/layout/charts.aspx?chart=2)) | Miễn phí | B | [Mới] Dựa trên hoạt động chơi thực tế hằng tuần, phản ánh độ sôi động hiện tại tốt hơn PSNProfiles |
| Xếp hạng | Top download PS Store | Có | Thứ hạng | Tháng / Mỹ-Canada, châu Âu | PlayStation Blog ([link](https://blog.playstation.com/tag/playstation-store/)) | Miễn phí | B | Top 20 PS5 và PS4 hằng tháng; link tag giữ được lâu dài thay cho bài đơn lẻ (vd bài tháng 11/2026) |
| Xếp hạng | Bảng bán chạy (gồm digital) | Có | Thứ hạng | Tháng / Mỹ; châu Âu | Circana (Mỹ); GSD (châu Âu) ([link](https://circana.com/post/top-10-video-games)) | Miễn phí (bảng) / trả phí | C | Sony có chia sẻ dữ liệu digital cho Circana |
| Thông tin | Ngày phát hành | Có | Chính xác | – | IGDB API ([link](https://api-docs.igdb.com)) | Miễn phí (tài khoản Twitch) | B | Sony không có API store công khai |
| Thông tin | Giá, lịch sử giảm giá | Có | Chính xác | Ngày | DekuDeals; PSPrices ([link](https://www.dekudeals.com)) | Miễn phí | B | Theo dõi giá/giảm giá theo khu vực; PSPrices xem tại psprices.com |
| Thông tin | Ngày phát hành, nhà phát triển, thể loại | Có | Chính xác | – | RAWG API (key miễn phí); MobyGames API ($9.99/tháng phi thương mại, $99.99 thương mại) ([link](https://rawg.io/apidocs)) | Miễn phí / trả phí | A | [Mới] Thay thế hoặc đối chiếu với IGDB |
| Game của bạn | Số bản bán, doanh thu, người chơi, telemetry | Có (chủ game) | Chính xác | Ngày / khu vực | PlayStation Partners Portal | Miễn phí (đối tác Sony) | C | [Mới] Chỉ studio có tài khoản PlayStation Partners được cấp quyền mới xem được |

## 7. Nintendo

| Nhóm chỉ số | Chỉ số | Lấy được? | Loại số liệu | Độ chi tiết | Nguồn | Phí | Kiểm chứng | Ghi chú |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Số bán | Số bán trọn đời (gồm bản tải về) | Một phần | Số công bố | Quý / toàn cầu | Nintendo IR ([link](https://www.nintendo.co.jp/ir/en/finance/software/index.html)) | Miễn phí | B | Chỉ game first-party có trong danh sách |
| Số bán | Bán lẻ đĩa tại Nhật | Có | Ước lượng | Tuần / Nhật | Famitsu qua Gematsu ([link](https://gematsu.com/tag/famitsu-sales)) | Miễn phí | B | Suy ra digital: tổng Nintendo công bố − Famitsu (vd Zelda Nhật ~273,000); dùng link tag để theo dõi mỗi tuần |
| Số bán | Ước lượng download eShop theo game | Không | Không có | – | – | – | B | VGChartz ngừng ước lượng phần mềm từ cuối 2018 |
| Xếp hạng | Top eShop | Có | Thứ hạng | Tháng / châu Âu (top 15), Nhật (top 20) | Nintendo, đăng lại trên Nintendo Everything ([link](https://nintendoeverything.com/?s=top+15+best-selling+eshop)) | Miễn phí | C | Chỉ tính download trả phí; dùng link tìm kiếm/archive thay cho bài đơn lẻ (vd tháng 10/2026) |
| Xếp hạng | Bảng bán chạy Mỹ | Một phần | Thứ hạng | Tháng / Mỹ | Circana ([link](https://circana.com/post/top-10-video-games)) | Miễn phí (bảng) | C | Nintendo không chia sẻ dữ liệu digital |
| Người chơi | MAU | Có (trả phí) | Ước lượng | Tháng | Newzoo ([link](https://newzoo.com)) | Trả phí | B | Với Switch, Newzoo chỉ có MAU |
| Người chơi | Chỉ số engagement | Chưa rõ | Ước lượng | – | Ampere Analysis ([link](https://www.ampereanalysis.com)) | Trả phí | C | Có Switch 1 và 2, chưa xác nhận chỉ số cụ thể |
| Thông tin | Ngày phát hành, giá | Có | Chính xác | – | nintendo-switch-eshop (chỉ Mỹ); IGDB; DekuDeals ([link](https://github.com/favna/nintendo-switch-eshop)) | Miễn phí | B | Bản 9.0.0 đã bỏ hàm châu Âu, Nhật và hàm lấy giá |
| Thông tin | Ngày phát hành, nhà phát triển, thể loại | Có | Chính xác | – | RAWG API; MobyGames API ([link](https://www.mobygames.com/api/subscribe/)) | Miễn phí / trả phí | A | [Mới] Dùng khi nintendo-switch-eshop chỉ có khu vực Mỹ |
| Game của bạn | Số bản bán eShop, doanh thu, tương tác | Có (chủ game) | Chính xác | Tháng / khu vực | Nintendo Developer Portal | Miễn phí (đối tác Nintendo) | C | [Mới] Chỉ developer đã ký NDA / phát hành trên eShop mới xem được |

## 8. Roblox

| Nhóm chỉ số | Chỉ số | Lấy được? | Loại số liệu | Độ chi tiết | Nguồn | Phí | Kiểm chứng | Ghi chú |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Tra cứu | Đổi placeId (trong URL game) sang universeId | Có | Chính xác | – | Roblox API universes/v1/places/{placeId}/universe ([link](https://apis.roblox.com/universes/v1/places/920587237/universe)) | Miễn phí | A | Adopt Me! placeId 920587237 → universeId 383310974. Hầu hết endpoint khác cần universeId |
| Người chơi | CCU hiện tại, tổng visits, ngày tạo, ngày cập nhật | Có | Chính xác | Thời điểm gọi | Roblox API games/v1/games?universeIds= (trường playing, visits, created, updated) ([link](https://games.roblox.com/v1/games?universeIds=383310974)) | Miễn phí | C | Gọi từ máy này (IP Việt Nam) trả "[TITLE UNAVAILABLE]", số 0 do tuân thủ khu vực/Roblox VNG; cần gọi từ IP ngoài VN hoặc đọc qua tracker bên dưới |
| Người chơi | Lịch sử CCU, visits theo ngày | Có | Chính xác (tracker tự lưu) | 5 phút – ngày | RoMonitor Stats; Rotrends (≤90 ngày); Statroblox (5 phút từ 08/2026); CCUCheck; Rolimon's ([link](https://romonitorstats.com/)) | Miễn phí / trả phí | B | RoMonitor có dữ liệu toàn nền tảng từ 01/2020; xem thêm Rotrends, Statroblox |
| Người chơi | Thời gian phiên trung bình | Có | Ước lượng | Hiện tại | Rotrends (cột Avg Session) ([link](https://www.rotrends.com/games)) | Miễn phí | B | Ví dụ Adopt Me! 37.9 phút (trang Rotrends, 12/2026) |
| Người chơi | CCU toàn nền tảng | Có | Tổng của game được theo dõi | Thời điểm / đỉnh | Rotrends; RoMonitor Stats ([link](https://www.rotrends.com/)) | Miễn phí | B | Rotrends: 22,255,576 CCU, đỉnh 47,296,412 |
| Đánh giá | Lượt like / dislike | Có | Chính xác | Hiện tại | Roblox API games/v1/games/votes ([link](https://games.roblox.com/v1/games/votes?universeIds=383310974)) | Miễn phí | A | Adopt Me!: 9,713,967 like / 1,519,560 dislike |
| Quan tâm | Số favorite | Có | Chính xác | Hiện tại | Roblox API games/v1/games/{universeId}/favorites/count ([link](https://games.roblox.com/v1/games/383310974/favorites/count)) | Miễn phí | A | Adopt Me!: 30,007,805 |
| Doanh thu | Danh sách game pass và giá (Robux) | Có | Chính xác | Hiện tại | Roblox API game-passes/v1/universes/{id}/game-passes ([link](https://apis.roblox.com/game-passes/v1/universes/383310974/game-passes?passView=Full&pageSize=50)) | Miễn phí | A | Có tên, giá, ngày tạo từng pass. Không có số lượt mua |
| Doanh thu | Bảng Top Earning (Robux chi trong 7 ngày) | Có | Thứ hạng | 7 ngày / theo thiết bị, quốc gia | Roblox explore-api sortId=top-earning ([link](https://apis.roblox.com/explore-api/v1/get-sort-content?sessionId=1&sortId=top-earning)) | Miễn phí | A | Roblox ghi: game xếp theo tổng Robux chi trong 7 ngày gần nhất. Chỉ có thứ hạng, không có số |
| Doanh thu | Hạng doanh thu (earning rank) | Có | Thứ hạng | Hiện tại | Rotrends ([link](https://www.rotrends.com/)) | Miễn phí | B | Không có số tiền |
| Doanh thu | Doanh thu ước lượng (USD) 30 ngày và trọn đời | Có (trả phí) | Ước lượng | 30 ngày / trọn đời | profitable.app ($49/tháng, $29/tháng nếu trả năm) ([link](https://profitable.app/roblox)) | Trả phí | B | Ví dụ trên trang: Adopt Me! $365.5M trọn đời, $3.2M 30 ngày. Roblox không công bố doanh thu; mọi số là ước lượng |
| Doanh thu | Doanh thu ước lượng (Robux) có khoảng sai số | Có | Ước lượng | 30 ngày | Statroblox (free 3 game; Pro $9/tháng); Creator Exchange ($9.99 / $49.99); RoWatcher (free); CCUCheck Pro ($29) ([link](https://statroblox.com/roblox-game-stats)) | Miễn phí / trả phí | C | Giá từ bài so sánh do Statroblox tự viết (bên có lợi ích). Creator Exchange tự nhận sai số ~10% cho game trong Top Earning |
| Thông tin | Ngày tạo, nhà phát triển, thể loại | Có | Chính xác | – | Rotrends (cột Created); Roblox API games/v1/games (created) ([link](https://www.rotrends.com/games)) | Miễn phí | B | "Created" là ngày tạo place, có thể sớm hơn ngày ra mắt thật |
| Download | Download / install | Không áp dụng | – | – | – | – | – | Game Roblox không cài riêng; dùng visits thay thế. App Roblox thì xem ở Play Store / App Store |
| Game của bạn | DAU, người dùng mới, thời gian phiên, retention D1/D7/D30, doanh thu Robux theo ngày, tỷ lệ trả tiền, ARPPU, nguồn người chơi, benchmark | Có (chủ game) | Chính xác | Ngày | Roblox Creator Hub Analytics ([link](https://create.roblox.com/docs/production/analytics)) | Miễn phí | A | Benchmark so với game tương tự khi có từ 100 DAU. Watchlist game người khác chỉ hiện like ratio, CCU, ngày cập nhật, tên, chủ |

## 9. Quảng cáo (mẫu quảng cáo)

[Mới] 17/12/2026. Mục này dùng chung cho mọi nền tảng (mobile, PC, web, mini game). Dữ liệu là quảng cáo: creative, nhà quảng cáo, kênh, ngày chạy và (trả phí) chi phí ads ước lượng; **không có** download hay doanh thu của game.

- **Miễn phí:** chỉ có số reach / impressions cho quảng cáo chạy ở **EU / UK** (luật DSA). Quảng cáo ở nơi khác thường chỉ xem được creative và ngày chạy.
- **Trả phí:** có số ngày chạy, impressions và chi phí ads ước lượng toàn cầu; tool chuyên game là AppGrowing, SocialPeta / 广大大, DataEye ADX, Sensor Tower, Insightrackr, Apptica.

| Nhóm chỉ số | Chỉ số | Lấy được? | Loại số liệu | Độ chi tiết | Nguồn | Phí | Kiểm chứng | Ghi chú |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Creative | Quảng cáo đang chạy trên Meta: creative, copy, Page, ngày bắt đầu, nơi hiển thị | Có | Chính xác | Hiện tại / toàn cầu | Meta Ad Library (web) ([link](https://www.facebook.com/ads/library/)) | Miễn phí | B | Quảng cáo vào thư viện trong vòng 24h sau lần hiển thị đầu. Ngày bắt đầu cho biết creative đã chạy bao lâu |
| Creative | Creative + ngày chạy + impressions / reach ước tính, nhân khẩu học | Có | Chính xác (creative) / ước lượng (reach) | Ngày / EU, UK | Meta Ad Library API, endpoint `/ads_archive` ([link](https://www.facebook.com/ads/library/api)) | Miễn phí | B | Cần xác minh danh tính tại facebook.com/ID. API chỉ trả quảng cáo **giao tới EU/UK** (1 năm) và quảng cáo chính trị toàn cầu; game chạy nơi khác không có. Rate limit và tên trường chưa kiểm |
| Creative | Quảng cáo TikTok: ngày đăng, lần cuối hiển thị, targeting, số người xem | Có | Chính xác / ước lượng | EU | TikTok Commercial Content API ([link](https://developers.tiktok.com/products/commercial-content-api/)) | Miễn phí (đăng ký, phản hồi ~2 ngày làm việc) | B | Chỉ quảng cáo ở EU; lưu tới 1 năm sau lần hiển thị cuối. Tra theo advertiser hoặc từ khóa |
| Creative | Top Ads TikTok theo ngành / khu vực | Chưa rõ | – | – | TikTok Creative Center ([link](https://ads.tiktok.com/business/creativecenter/inspiration/topads/pc/en)) | Miễn phí | C | 17/12/2026: trang render bằng JS; trình duyệt cloud bị HTTP 403. Bộ lọc, chỉ số (CTR, like…) và yêu cầu đăng nhập chưa xác minh |
| Creative | Advertiser, định dạng, khoảng impressions theo khu vực, ngày hiển thị đầu / cuối | Có | Khoảng | Theo khu vực / EEA, Thổ Nhĩ Kỳ | Google Ads Transparency Center + BigQuery `bigquery-public-data.google_ads_transparency_center` ([link](https://console.cloud.google.com/marketplace/product/bigquery-public-data/google-ads-transparency-center)) | Miễn phí (1 TB truy vấn / tháng) | B | Dataset chỉ có quảng cáo ở EEA và Thổ Nhĩ Kỳ, không chứa ảnh/video (chỉ link sang Transparency Center). Phạm vi trang web ngoài EEA chưa xác minh |
| Creative | Creative hot Douyin / Toutiao, landing page hot, insight ngành | Có (đăng nhập) | – | TQ | 巨量创意 ([link](https://cc.oceanengine.com/inspiration)) | Miễn phí (tài khoản 巨量引擎) | A | 17/12/2026: mở trang bị chuyển sang trang đăng nhập. Chưa xem được nội dung hay bộ lọc ngành game |
| Creative | Thư viện quảng cáo DSA khác: creative, ngày chạy, người xem (khoảng) | Có | Khoảng | EU, 12 tháng | X Ads Repository ([link](https://ads.x.com/ads-repository)); Snap Ads Gallery ([link](https://adsgallery.snap.com/)); Microsoft Ad Library + API ([link](https://learn.microsoft.com/en-us/advertising/guides/ad-library-api?view=bingads-13)); LinkedIn Ad Library ([link](https://www.linkedin.com/ad-library)); Pinterest Ads Repository ([link](https://ads.pinterest.com/ads-repository/)) | Miễn phí | B | Ít giá trị cho game mobile: Microsoft chỉ là quảng cáo tìm kiếm Bing; LinkedIn / Pinterest hầu như không có game. Microsoft và Pinterest có API |
| Ad intelligence | Creative, BXH game / mini game / nhà phát hành đang chạy ads, số ngày chạy, chi phí ads ước lượng, AI phân tích creative | Có (trả phí) | Ước lượng | Ngày / quốc gia, media | AppGrowing (有米云) ([link](https://appgrowing.cn/page/pricing)) | CN ¥12.800 / ¥26.800 / ¥69.800 mỗi năm; Global ~$2.990–4.990 / năm | B | Có MCP / API (JSON-RPC, Bearer key), mỗi dòng trừ 100 điểm. Ước lượng chi phí ads chỉ ở gói 至尊版. Giá Global từ bên thứ ba (chdh.me) |
| Ad intelligence | Creative, advertiser, landing page, phân tích creative bằng AI | Có (trả phí) | Ước lượng | Chưa rõ | SocialPeta / 广大大 ([link](https://guangdada.net/faq)) | Báo giá (chỉ gói VIP) | B | Trang giá không đọc được; API chưa xác minh. Đối thủ trực tiếp của AppGrowing cho game |
| Ad intelligence | Creative game & phim ngắn TQ, BXH media / công ty, nhận diện công ty chủ thể | Có (trả phí) | Ước lượng | TQ, 98 media | DataEye ADX 国内 (ADXray) ([link](https://www.dataeye.com/adxray.html)) | Từ ¥12.000 / sản phẩm / năm | B | Không thấy API |
| Ad intelligence | Creative game đi nước ngoài, BXH theo nước / media / công ty, dịch copy | Có (trả phí) | Ước lượng | Ngoài TQ, 31 media | DataEye ADX 海外 ([link](https://www.dataeye.com/oversea.html)) | Từ ¥20.000 / sản phẩm / năm | B | Không thấy API |
| Ad intelligence | Creative, advertiser, chi phí / impressions ước lượng | Có (trả phí) | Ước lượng | Toàn cầu | Sensor Tower Ad Intelligence + Pathmatics ([link](https://sensortower.com/product/digital-advertising/pathmatics)) | Báo giá riêng | B | API qua Sensor Tower Connect ([link](https://sensortower.com/product/connect)). data.ai đã gộp vào Sensor Tower (03/2024). Chưa đọc trang Ad Intelligence bản mobile |
| Ad intelligence | Creative, BXH app theo đầu tư quảng cáo và download, tab Game | Có (trả phí) | Ước lượng | 148 quốc gia, 200+ media | Insightrackr ([link](https://www.insightrackr.com/)) | ~$100–300 / tháng (bên thứ ba) | C | Giá từ Capterra / G2, các nguồn không khớp. API chưa xác minh |
| Ad intelligence | Banner, video, **playable ads**; ad network; publisher / nguồn traffic | Có (trả phí) | Ước lượng | App Store + Google Play | Apptica Ad Intelligence ([link](https://apptica.com/en/ad-intelligence)) | Chưa rõ | C | Trang giá trả 404. Tự nhận 420.000+ advertiser |
| Ad intelligence | Xu hướng creative theo danh mục / nước / network; Apple Search Ads | Có (trả phí) | Ước lượng | Theo nước | MobileAction ([link](https://mobileaction.co/pricing/)) | Giá Ad Intelligence chưa rõ (gói ASO Lite $15 / tháng) | B | Có MobileAction API (80+ datapoint), giá không công bố |
| Creative (spy tool) | Creative social + ad network, lọc ngành Game | Có (trả phí) | – | Theo media | BigSpy ([link](https://bigspy.com/pricing)) | $69 / $159 / $399 / $499 mỗi tháng | B | FB, IG, Google, YouTube, X, TikTok, Pangle (từ Growth), AppLovin (chỉ e-commerce). Không thấy API |
| Creative (spy tool) | Creative TikTok / Facebook theo credit | Có (trả phí) | – | Theo media | PiPiADS ([link](https://www.pipiads.com/pricing)) | $24,5 / $49,5 / $450 mỗi tháng (trả năm, khuyến mãi tới 31/12/2026); trial 500 credit | B | API chỉ qua sales. Thiên e-commerce |
| Creative (spy tool) | Creative Meta; swipe file | Có (trả phí) | – | Theo media | AdSpy $149 / tháng ([link](https://adspy.com/)); Minea $49–199 / tháng ([link](https://minea.com/pricing)); Foreplay từ $59 / tháng ([link](https://www.foreplay.co/pricing)) | Trả phí | B | Thiên e-commerce, không chuyên game. Foreplay dùng để lưu và chia sẻ creative trong team |

## Quy ước cập nhật

- Khi thêm hoặc sửa nguồn: cập nhật cả bảng **Danh sách nguồn tổng hợp** và bảng chi tiết của nền tảng tương ứng, đồng thời cập nhật số lượng ở **Tổng quan** nếu thay đổi số nguồn.
- Ghi rõ mức kiểm chứng (`A` / `B` / `C`) và ngày kiểm tra khi bổ sung công cụ hoặc endpoint mới.
