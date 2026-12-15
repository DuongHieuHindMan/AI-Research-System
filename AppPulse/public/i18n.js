// Interface wording, one dictionary per language. Only Vietnamese exists yet: another language is another dictionary
// with the same keys, plus a way to choose it. Started with the terms several views share, so a table column, a detail
// box and a filter always say the same thing; the rest of the interface text moves here when a second language comes.
// Game genres, store names and chart names (Top Grossing, Top Free) stay as the stores write them.
const STRINGS = {
  vi: {
    game: 'Game',
    genre: 'Thể loại',
    released: 'Ngày phát hành',
    updated: 'Ngày cập nhật',
    chartFree: 'Top Free',
    revenue: 'Doanh thu',
    revenueMonth: 'Doanh thu tháng',
    revenueTotal: 'Tổng doanh thu',
    downloads: 'Lượt tải',
    downloadsMonth: 'Lượt tải tháng',
    downloadsTotal: 'Tổng lượt tải',
    downloadsDay: 'Lượt tải ngày',
    trend: 'Xu hướng 12 tháng',
    score: 'Điểm đánh giá',
    ratings: 'Lượt đánh giá',
    ratingsDay: 'Lượt đánh giá/ngày',
    reviews: 'Nhận xét',
    price: 'Giá',
    iap: 'Mua trong app',
    ads: 'Quảng cáo',
    contentRating: 'Độ tuổi',
    topCountries: 'Quốc gia top',
    developer: 'Nhà phát triển',
    version: 'Phiên bản',
  },
};

const lang = 'vi';

/** The wording of a term in the interface language; an unknown key comes back as is, so a gap shows on screen. */
export const t = key => STRINGS[lang][key] ?? key;
