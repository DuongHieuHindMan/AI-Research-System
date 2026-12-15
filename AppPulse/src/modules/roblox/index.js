// Roblox: generic platform (games + game_metrics). Adding it needed nothing outside this folder.
export default {
  id: 'roblox',
  label: 'Roblox',
  order: 70,
  api: 'roblox',
  icon: '/img/roblox.svg',
  columns: [
    { metric: 'ccu', label: 'CCU' },
    { metric: 'visits', label: 'Lượt chơi' },
    { metric: 'favorites', label: 'Yêu thích' },
    { metric: 'likes', label: 'Like' },
    { metric: 'rank_top_earning', label: 'Hạng doanh thu 7 ngày' },
  ],
  sync: { label: 'Đồng bộ Roblox (Explore charts · Games API)' },
};
