// Xbox "Most played": the list xbox.com/games/browse shows when sorted by Most Played, from the JSON that page itself
// requests (emerald.xboxservices.com, no key, no robots.txt). Microsoft's own ordering by players, so kind 'rank';
// it publishes no player counts. 1 request = the top 25 products; editions of one game appear as separate products.
import { collector } from '../../../lib/collector.js';
import { getText, titleKey } from '../util.js';

const URL = 'https://emerald.xboxservices.com/xboxcomfd/browse?locale=en-US';
const HEADERS = { 'content-type': 'application/json', 'x-ms-api-version': '1.1', 'ms-cv': 'AppPulse.0', origin: 'https://www.xbox.com', referer: 'https://www.xbox.com/' };
const CHANNEL = 'BROWSE_CHANNELID=_FILTERS=ORDERBY=MOSTPLAYED';
const BODY = JSON.stringify({
  Filters: Buffer.from(JSON.stringify({ orderby: { id: 'orderby', choices: [{ id: 'MostPlayed' }] } })).toString('base64'),
  ReturnFilters: false, ChannelKeyToBeUsedInResponse: CHANNEL,
});

/** Browse answer -> { items, metrics }; rank = position in the channel, a title listed twice keeps its better one. */
export function parse(json) {
  const order = json?.channels?.[CHANNEL]?.products, byId = new Map((json?.productSummaries ?? []).map(s => [s.productId, s]));
  if (!Array.isArray(order) || !order.length || !byId.get(order[0].productId)?.title) throw new Error('Xbox Most played: câu trả lời đổi cấu trúc (thiếu channel hoặc productSummaries)');
  const c = collector(), seen = new Set();
  order.forEach(({ productId }, i) => {
    const s = byId.get(productId), id = titleKey(s?.title);
    if (!id || seen.has(id)) return;
    seen.add(id);
    const url = `https://www.xbox.com/en-US/games/store/-/${productId}`;
    c.item({
      id, title: s.title, developer: s.developerName || s.publisherName, released: s.releaseDate?.slice(0, 10), icon: s.images?.boxArt?.url,
      extra: { links: { 'xbox-mostplayed': url }, platforms: { xbox: true } },
    });
    c.add(id, 'rank_xbox_most_played', i + 1, 'rank');
  });
  return c.done();
}

export default {
  id: 'xbox-mostplayed', label: 'Xbox Most played (xbox.com)', order: 80, shared: true,
  fetch: async () => parse(JSON.parse(await getText(URL, { method: 'POST', headers: HEADERS, body: BODY }))),
};
