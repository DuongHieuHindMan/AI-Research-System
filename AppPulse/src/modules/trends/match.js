// Finds the game a video title talks about by matching word n-grams of the title against known game titles (termKey form).
// Longest n-gram wins (leftmost on ties). A single word needs >= 6 letters, or >= 3 plus an explicit video-type marker; generic words never match alone.
import { termKey } from './util.js';

const STOP = new Set(`a an the and or of in on at to for with from by vs versus is are was be it its this that these those my your our we you i me he she they
review reviews gameplay walkthrough playthrough trailer teaser official update updates news patch guide guides tutorial tips tricks best top worst new newest first final last part episode ep chapter
full game games gaming gamer play played playing player players let lets stream live short shorts video videos channel mobile android ios pc ps4 ps5 xbox switch steam nintendo playstation console free paid price sale
ranking ranked tier list vs versus review preview impressions hands on first look release date story ending endings boss bosses mode modes level levels world worlds survival adventure action strategy simulator simulation
tycoon puzzle racing shooter horror indie classic remake remaster remastered edition deluxe ultimate complete collection season seasons battle royale online offline multiplayer coop co op
need know want got get make made things thing way ways one two three four five six seven eight nine ten
journey inside control alone escape defense legend legends empire empires rising dark light fight fighter fighters hero heroes quest master masters world warrior warriors soldier soldiers
unboxing explained everything about why how what when who where which nobody everyone anyone someone something nothing really actually finally secret secrets hidden easter eggs ending breakdown analysis reaction reacts`.split(/\s+/));

const MARK = /\b(review|gameplay|walkthrough|playthrough|let'?s play|first look|hands[- ]on|preview|impressions|trailer|đánh giá|trải nghiệm|hướng dẫn)\b|[|【\[]/i;

/**
 * -> { key, words } of the best catalog match in a video title, or null. Names of 3+ words match on the catalog alone; a 1-2 word name
 * ("Valley", "Road Trip", "Nicole") must also pass `popular(key)`: the catalog holds ~150k titles, many of them ordinary phrases.
 */
export function matchGame(title, keys, popular = () => true) {
  const marker = MARK.test(title);
  const w = termKey(title).split(' ').filter(Boolean);
  // Vietnamese words lose their tone marks in termKey ("cấm" -> "cam"): a short span with marks in the raw title is not an English game name
  const raw = String(title).normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const plain = raw.length === w.length ? raw.map(t => termKey(t) === t) : null;
  for (let n = Math.min(8, w.length); n >= 1; n--) {
    for (let i = 0; i + n <= w.length; i++) {
      const toks = w.slice(i, i + n);
      if (toks.every(t => STOP.has(t))) continue;
      const cand = toks.join(' ');
      if (n === 1 && !(cand.length >= 6 || (marker && cand.length >= 3))) continue;
      if (!keys.has(cand)) continue;
      if (n <= 2 && ((plain && !plain.slice(i, i + n).every(Boolean)) || !popular(cand))) continue;
      return { key: cand, words: n };
    }
  }
  return null;
}
