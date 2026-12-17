// Constants shared by the Mini-game sources and enrichment.
export const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
export const TAPTAP_XUA = 'V%3D1%26PN%3DTapTap%26VN_CODE%3D20601%26LOC%3DCN%26LANG%3Dzh_CN%26CH%3Ddefault%26UID%3D0%26NT%3D1%26SR%3D1920x1080%26DEB%3DChrome%26DEM%3DWindows%26OSV%3D10%26PLT%3DPC';

export const GRAVITY_PAGES = [
  { platform: 'wx', url: 'https://rank.gravity-engine.com/', listMap: { bestseller: 'bestseller', popularity: 'popular', most_played: 'most_played' } },
  { platform: 'dy', url: 'https://rank.gravity-engine.com/douyin/day/', listMap: { bestseller: 'bestseller', popularity: 'popular' } },
];

export const MOMO_LISTS = [
  { platform: 'wx', list: 'bestseller', url: 'https://www.momorank.com/rankings/bestseller' },
  { platform: 'wx', list: 'popular', url: 'https://www.momorank.com/rankings/popular' },
  { platform: 'wx', list: 'most_played', url: 'https://www.momorank.com/rankings/most_played' },
  { platform: 'dy', list: 'popular', url: 'https://www.momorank.com/douyin/rankings/popular' },
  { platform: 'dy', list: 'bestseller', url: 'https://www.momorank.com/douyin/rankings/bestseller' },
];

// Every list the UI draws per platform; save() fills the missing ones with an empty entry.
export const EXPECTED_LISTS = { wx: ['bestseller', 'popular', 'most_played'], dy: ['bestseller', 'popular'] };

export const chartHeaders = { 'user-agent': UA, 'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8' };
export const today = () => new Date().toLocaleDateString('en-CA');
