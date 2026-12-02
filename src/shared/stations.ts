/**
 * The Yamanote line: all 30 stations in loop order (JY01 Tokyo … JY30 Yurakucho, then back to
 * Tokyo). Stage 3 builds the daily 5-stop routes from this list.
 *
 * Every station has a real landmark near it (drawn as a silhouette by tools/art/landmarks.py, key
 * `landmark-${id}-${theme}`, no logos or real text), its eki stamp (`stamp-${stamp}.png`), and the
 * kind of crowd you'd see waiting on its platform. "Generic city" is the fallback for any future
 * station without a landmark (art: null); all 30 have one today.
 */

export type CastId = 'salaryman' | 'student' | 'grandma' | 'tourist' | 'fashion' | 'kimono' | 'gamer';

export type StationDef = {
  /** JY01 … JY30. */
  code: string;
  id: string;
  name: string;
  kana: string;
  kanji: string;
  landmark: {
    /** The real place the silhouette shows. */
    real: string;
    /** Art key in tools/art/landmarks.py, or null for the generic city. */
    art: string | null;
  };
  /** Stamp file stem: `stamp-${stamp}.png`. */
  stamp: string;
  /** Who waits on the platform, left to right (7 people). */
  crowd: readonly CastId[];
};

export type Station = StationDef & { index: number; prev: string; next: string };

const S = 'salaryman', T = 'student', G = 'grandma', U = 'tourist', F = 'fashion', K = 'kimono', X = 'gamer';

const DEFS: readonly StationDef[] = [
  { code: 'JY01', id: 'tokyo', name: 'Tokyo', kana: 'とうきょう', kanji: '東京',
    landmark: { real: 'Marunouchi red-brick station building with its two domes', art: 'tokyo' },
    stamp: 'tokyo-station', crowd: [S, U, S, U, G, S, U] },
  { code: 'JY02', id: 'kanda', name: 'Kanda', kana: 'かんだ', kanji: '神田',
    landmark: { real: 'Izakaya under the brick viaduct arches, Kanda Myojin gate behind', art: 'kanda' },
    stamp: 'kanda', crowd: [S, S, S, T, S, G, S] },
  { code: 'JY03', id: 'akihabara', name: 'Akihabara', kana: 'あきはばら', kanji: '秋葉原',
    landmark: { real: 'Electric Town buildings covered in sign panels', art: 'akihabara' },
    stamp: 'akihabara-joystick', crowd: [X, X, U, X, T, X, S] },
  { code: 'JY04', id: 'okachimachi', name: 'Okachimachi', kana: 'おかちまち', kanji: '御徒町',
    landmark: { real: 'Ameyoko market stalls under the tracks', art: 'okachimachi' },
    stamp: 'okachimachi', crowd: [G, U, S, G, U, T, S] },
  { code: 'JY05', id: 'ueno', name: 'Ueno', kana: 'うえの', kanji: '上野',
    landmark: { real: "Ueno Park: Kan'ei-ji five-storey pagoda, cherry trees, lanterns", art: 'ueno' },
    stamp: 'ueno-panda', crowd: [U, U, K, G, T, U, S] },
  { code: 'JY06', id: 'uguisudani', name: 'Uguisudani', kana: 'うぐいすだに', kanji: '鶯谷',
    landmark: { real: "Kan'ei-ji temple hall; a bush warbler (uguisu) on a plum branch", art: 'uguisudani' },
    stamp: 'uguisudani', crowd: [G, S, G, K, S, G, S] },
  { code: 'JY07', id: 'nippori', name: 'Nippori', kana: 'にっぽり', kanji: '日暮里',
    landmark: { real: 'Yanaka: old shophouses, temples, the cemetery wall and its cats', art: 'nippori' },
    stamp: 'nippori', crowd: [U, G, U, S, K, U, T] },
  { code: 'JY08', id: 'nishinippori', name: 'Nishi-Nippori', kana: 'にしにっぽり', kanji: '西日暮里',
    landmark: { real: 'Dokanyama hill with Suwa shrine; the school clock building', art: 'nishinippori' },
    stamp: 'nishinippori', crowd: [T, T, T, S, T, G, T] },
  { code: 'JY09', id: 'tabata', name: 'Tabata', kana: 'たばた', kanji: '田端',
    landmark: { real: 'The rail yard and its resting bullet trains', art: 'tabata' },
    stamp: 'tabata', crowd: [S, T, S, X, S, G, S] },
  { code: 'JY10', id: 'komagome', name: 'Komagome', kana: 'こまごめ', kanji: '駒込',
    landmark: { real: 'Rikugien garden: the great weeping cherry, pond and stone lantern', art: 'komagome' },
    stamp: 'komagome', crowd: [K, G, U, G, S, K, T] },
  { code: 'JY11', id: 'sugamo', name: 'Sugamo', kana: 'すがも', kanji: '巣鴨',
    landmark: { real: 'Jizo-dori arch and Koganji temple, "Harajuku for grandmas"', art: 'sugamo' },
    stamp: 'sugamo', crowd: [G, G, G, K, G, G, S] },
  { code: 'JY12', id: 'otsuka', name: 'Otsuka', kana: 'おおつか', kanji: '大塚',
    landmark: { real: 'The Toden Arakawa streetcar crossing past rose bushes', art: 'otsuka' },
    stamp: 'otsuka', crowd: [S, G, S, T, S, G, S] },
  { code: 'JY13', id: 'ikebukuro', name: 'Ikebukuro', kana: 'いけぶくろ', kanji: '池袋',
    landmark: { real: 'Sunshine 60 over Sunshine City; the owl statue', art: 'ikebukuro' },
    stamp: 'ikebukuro', crowd: [T, X, F, S, X, T, S] },
  { code: 'JY14', id: 'mejiro', name: 'Mejiro', kana: 'めじろ', kanji: '目白',
    landmark: { real: 'The Gakushuin woods and an old school hall', art: 'mejiro' },
    stamp: 'mejiro', crowd: [T, S, T, G, K, T, S] },
  { code: 'JY15', id: 'takadanobaba', name: 'Takadanobaba', kana: 'たかだのばば', kanji: '高田馬場',
    landmark: { real: "Waseda's Okuma Auditorium and its clock tower", art: 'takadanobaba' },
    stamp: 'takadanobaba', crowd: [T, T, T, X, T, S, T] },
  { code: 'JY16', id: 'shinokubo', name: 'Shin-Okubo', kana: 'しんおおくぼ', kanji: '新大久保',
    landmark: { real: 'Koreatown: shopfronts stacked with signs and flag garlands', art: 'shinokubo' },
    stamp: 'shinokubo', crowd: [F, F, T, F, U, F, T] },
  { code: 'JY17', id: 'shinjuku', name: 'Shinjuku', kana: 'しんじゅく', kanji: '新宿',
    landmark: { real: 'West Shinjuku skyscrapers, the cocoon tower, a clock tower; Fuji on clear days', art: 'shinjuku' },
    stamp: 'shinjuku-towers', crowd: [S, U, S, F, S, U, T] },
  { code: 'JY18', id: 'yoyogi', name: 'Yoyogi', kana: 'よよぎ', kanji: '代々木',
    landmark: { real: 'The Docomo tower with its clock; the national gymnasium roof', art: 'yoyogi' },
    stamp: 'yoyogi-ginkgo', crowd: [T, T, S, T, S, T, S] },
  { code: 'JY19', id: 'harajuku', name: 'Harajuku', kana: 'はらじゅく', kanji: '原宿',
    landmark: { real: "Meiji Jingu's forest and its great plain-wood torii", art: 'harajuku' },
    stamp: 'harajuku-torii', crowd: [F, U, F, K, F, U, T] },
  { code: 'JY20', id: 'shibuya', name: 'Shibuya', kana: 'しぶや', kanji: '渋谷',
    landmark: { real: 'Big screens, the cylinder tower and the scramble crossing', art: 'shibuya' },
    stamp: 'shibuya-dog', crowd: [F, T, U, S, F, T, U] },
  { code: 'JY21', id: 'ebisu', name: 'Ebisu', kana: 'えびす', kanji: '恵比寿',
    landmark: { real: 'Garden Place tower and the chateau in its square', art: 'ebisu' },
    stamp: 'ebisu', crowd: [S, F, S, U, S, K, S] },
  { code: 'JY22', id: 'meguro', name: 'Meguro', kana: 'めぐろ', kanji: '目黒',
    landmark: { real: 'The Meguro River lined with cherry trees and lanterns', art: 'meguro' },
    stamp: 'meguro', crowd: [S, K, U, S, F, G, S] },
  { code: 'JY23', id: 'gotanda', name: 'Gotanda', kana: 'ごたんだ', kanji: '五反田',
    landmark: { real: 'The Ikegami line platform on the station building roof', art: 'gotanda' },
    stamp: 'gotanda', crowd: [S, S, S, T, S, S, G] },
  { code: 'JY24', id: 'osaki', name: 'Osaki', kana: 'おおさき', kanji: '大崎',
    landmark: { real: 'Gate City and ThinkPark towers linked by a deck', art: 'osaki' },
    stamp: 'osaki', crowd: [S, S, X, S, S, T, S] },
  { code: 'JY25', id: 'shinagawa', name: 'Shinagawa', kana: 'しながわ', kanji: '品川',
    landmark: { real: 'The Intercity towers and the Shinkansen platform', art: 'shinagawa' },
    stamp: 'shinagawa', crowd: [S, S, U, S, S, U, S] },
  { code: 'JY26', id: 'takanawa', name: 'Takanawa Gateway', kana: 'たかなわげーとうぇい', kanji: '高輪ゲートウェイ',
    landmark: { real: 'The white folded-paper station roof', art: 'takanawa' },
    stamp: 'takanawa', crowd: [U, S, T, U, S, F, S] },
  { code: 'JY27', id: 'tamachi', name: 'Tamachi', kana: 'たまち', kanji: '田町',
    landmark: { real: 'Shibaura canal with roofed yakatabune boats', art: 'tamachi' },
    stamp: 'tamachi', crowd: [S, T, S, T, S, S, G] },
  { code: 'JY28', id: 'hamamatsucho', name: 'Hamamatsucho', kana: 'はままつちょう', kanji: '浜松町',
    landmark: { real: "The red and white lattice tower; Zojo-ji's great gate", art: 'hamamatsucho' },
    stamp: 'hamamatsucho-tower', crowd: [U, S, U, S, K, U, S] },
  { code: 'JY29', id: 'shimbashi', name: 'Shimbashi', kana: 'しんばし', kanji: '新橋',
    landmark: { real: 'The SL plaza steam locomotive, salaryman bars around it', art: 'shimbashi' },
    stamp: 'shimbashi', crowd: [S, S, S, S, S, S, S] },
  { code: 'JY30', id: 'yurakucho', name: 'Yurakucho', kana: 'ゆうらくちょう', kanji: '有楽町',
    landmark: { real: 'Tokyo International Forum glass hall; yakitori under the brick arches', art: 'yurakucho' },
    stamp: 'yurakucho', crowd: [S, K, U, S, S, G, S] },
];

/** All 30 stations in loop order, with the previous and next station on the loop. */
export const YAMANOTE: readonly Station[] = DEFS.map((d, i) => ({
  ...d,
  index: i,
  prev: (DEFS[(i + DEFS.length - 1) % DEFS.length] ?? d).id,
  next: (DEFS[(i + 1) % DEFS.length] ?? d).id,
}));

const BY_ID: ReadonlyMap<string, Station> = new Map(YAMANOTE.map((s) => [s.id, s]));

export function station(id: string): Station | undefined {
  return BY_ID.get(id);
}

/**
 * The neighbours on a station's name board for stop i of a route: the loop station behind you
 * (left, where the train came from) and the one ahead (right). The direction of travel comes from
 * the route's neighbouring stops; a one-stop route runs in loop order.
 */
export function boardNeighbours(ids: readonly string[], i: number): { back: Station; ahead: Station } | null {
  const here = station(ids[i] ?? '');
  if (!here) return null;
  const n = YAMANOTE.length;
  const step = (from: string | undefined, to: string | undefined): 1 | -1 | null => {
    const a = station(from ?? '');
    const b = station(to ?? '');
    if (!a || !b || a === b) return null;
    return (b.index - a.index + n) % n <= n / 2 ? 1 : -1;
  };
  const dir = step(ids[i - 1], ids[i]) ?? step(ids[i], ids[i + 1]) ?? 1;
  const back = station(dir === 1 ? here.prev : here.next);
  const ahead = station(dir === 1 ? here.next : here.prev);
  return back && ahead ? { back, ahead } : null;
}
