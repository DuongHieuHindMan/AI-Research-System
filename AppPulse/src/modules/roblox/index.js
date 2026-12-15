// Roblox: generic platform (games + game_metrics). Adding it needed nothing outside this folder.
// Roblox itself publishes players, visits, favourites and votes; revenue, session length and per-device players are
// third-party estimates, kept apart by source and kind so the UI can show where each number comes from.
import { migrateIds } from './lib.js';

// Roblox's per-genre trending charts (CCUCheck /charts keys trending-in-<genre>).
const TRENDING = {
  action: 'Action', adventure: 'Adventure', entertainment: 'Entertainment', obby_and_platformer: 'Obby & Platformer',
  party_and_casual: 'Party & Casual', puzzle: 'Puzzle', roleplay_and_avatar_sim: 'Roleplay & Avatar Sim', rpg: 'RPG', shooter: 'Shooter',
  shopping: 'Shopping', simulation: 'Simulation', sports_and_racing: 'Sports & Racing', strategy: 'Strategy', survival: 'Survival',
};

export default {
  id: 'roblox',
  label: 'Roblox',
  order: 70,
  api: 'roblox',
  icon: '/img/roblox.svg',
  migrate: migrateIds,
  // Which source the list shows when several report the same metric on the same day with the same kind.
  sourcePriority: ['ccucheck', 'search', 'details', 'explore', 'rotrends', 'gamedata', 'creatorexchange'],
  columns: [
    { metric: 'ccu', label: 'CCU' },
    { metric: 'visits', label: 'Lượt chơi' },
    { metric: 'favorites', label: 'Yêu thích' },
    { metric: 'like_percent', label: 'Like %' },
    { metric: 'rank_top_earning', label: 'Hạng doanh thu (Top Earning)' },
    { metric: 'revenue_day_robux', label: 'Doanh thu ngày (Robux, ước lượng)' },
    { metric: 'dev_revenue_month_usd', label: 'Dev nhận/tháng (USD, khoảng)' }, // band: <metric>_min / <metric>_max
    { metric: 'avg_session_min', label: 'Phiên TB (phút)' },
  ],
  // Names for the metrics that have no column (detail drawer).
  metricLabels: {
    likes: 'Like', dislikes: 'Dislike', visits_day: 'Lượt chơi hôm qua', all_time_peak_ccu: 'CCU đỉnh (từ khi theo dõi)',
    ccu_peak_24h: 'CCU đỉnh 24h', ccu_avg_30d: 'CCU trung bình 30 ngày', ccu_change_7d_pct: 'CCU thay đổi 7 ngày (%)',
    ccu_mobile: 'CCU trên Mobile', ccu_pc: 'CCU trên PC', ccu_console: 'CCU trên Console',
    player_spend_month_usd: 'Người chơi chi/tháng (USD)', hours_day: 'Giờ chơi/ngày',
    revenue_per_visit_robux: 'Doanh thu/lượt chơi (Robux)', minutes_30d: 'Phút chơi 30 ngày',
    rank_top_trending: 'Hạng Top Trending', rank_up_and_coming: 'Hạng Up-and-Coming', rank_most_popular: 'Hạng Most Popular',
    rank_top_playing_now: 'Hạng Top Playing Now', rank_top_rated: 'Hạng Top Rated', rank_top_revisited: 'Hạng Top Revisited',
    rank_fun_with_friends: 'Hạng Fun with Friends', rank_top_paid_access: 'Hạng Top Paid Access',
    ...Object.fromEntries(Object.entries(TRENDING).map(([k, name]) => [`rank_trending_in_${k}`, `Hạng Trending · ${name}`])),
  },
  sync: { label: 'Đồng bộ Roblox (CCUCheck · Rotrends · Creator Exchange · gamedata.live · Roblox search)' },
};
