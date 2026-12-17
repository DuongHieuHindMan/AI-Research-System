// Douyin mini-game charts (引力引擎 popularity + new-game, top 20 each). Parser shared with tiktok-games.
import { eachGeo, getText } from '../util.js';
import { parseGravity } from './tiktok-games.js';

export default {
  id: 'douyin-games',
  label: 'Douyin mini game',
  order: 36,
  timeoutMs: 30000,
  async fetch() {
    const base = 'https://rank.gravity-engine.com/douyin/day/';
    return eachGeo('Douyin mini game', ['CN'], async geo => parseGravity(await getText(base), base, ['popularity', 'fresh_game']).map(r => ({ ...r, geo })));
  },
};
