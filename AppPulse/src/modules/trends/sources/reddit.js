// Reddit hot posts of r/gaming, r/Games, r/IndieGaming via app-only OAuth (free app: REDDIT_CLIENT_ID / REDDIT_CLIENT_SECRET).
// Reddit has no public "trending searches" endpoint, so a term is a post title scored by upvotes (global, geo WW).
import { disabledResult, getJson, hasEnv, UA } from '../util.js';

const SUBS = ['gaming', 'Games', 'IndieGaming'];

export function parseReddit(json) {
  const kids = json?.data?.children;
  if (!Array.isArray(kids)) throw new Error('reddit: thiếu data.children (API đổi định dạng?)');
  return kids.map(k => k.data).filter(d => d?.title && !d.stickied).map((d, idx) => ({
    geo: 'WW', term: d.title, rank: idx + 1, score: Number(d.ups) || 0, score_label: `${(Number(d.ups) || 0).toLocaleString('en-US')} upvote`,
    category: `r/${d.subreddit}`, is_game: 1, url: `https://www.reddit.com${d.permalink}`,
  }));
}

export default {
  id: 'reddit',
  label: 'Reddit',
  order: 60,
  needsKey: ['REDDIT_CLIENT_ID', 'REDDIT_CLIENT_SECRET'],
  timeoutMs: 60000,
  async fetch() {
    if (!hasEnv(...this.needsKey)) return disabledResult('Reddit', this.needsKey);
    const basic = Buffer.from(`${process.env.REDDIT_CLIENT_ID.trim()}:${process.env.REDDIT_CLIENT_SECRET.trim()}`).toString('base64');
    const ua = `${UA} AppPulse/1.0`;
    const tok = await (await fetch('https://www.reddit.com/api/v1/access_token', {
      method: 'POST', headers: { authorization: `Basic ${basic}`, 'user-agent': ua, 'content-type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=client_credentials', signal: AbortSignal.timeout(15000),
    })).json();
    if (!tok.access_token) throw new Error(`reddit: không lấy được token (${tok.error ?? 'không rõ'})`);
    const items = [];
    const report = [];
    for (const sub of SUBS) {
      const rows = parseReddit(await getJson(`https://oauth.reddit.com/r/${sub}/hot?limit=25`, { headers: { authorization: `bearer ${tok.access_token}`, 'user-agent': ua } }));
      items.push(...rows);
      report.push({ source: `Reddit r/${sub}`, count: rows.length, error: null });
    }
    return { items, report };
  },
};
