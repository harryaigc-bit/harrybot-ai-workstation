/**
 * The taxonomy of the reference library: which of the ten libraries every row of the delivered database belongs to, and
 * its category path (cat_primary / cat_secondary / cat_tertiary). Pure data and functions; no database access here.
 *
 * The ten libraries are the product's (动作 表情 场景 镜头 光影 服装 道具 声音 俗语 对话); the first-level categories of
 * 镜头库 and 光影库 are the product's fixed seeds (pre-m14 library catalog migration). 人物脸参考 (face_references) is the
 * 造型库 of 服装库. Every classification is derived from the row's own data (its category / name / era / code); nothing
 * is invented.
 */

export const LIBRARIES = [
  ['ACTION', '动作库'],
  ['EXPRESSION', '表情库'],
  ['SCENE', '场景库'],
  ['SHOT', '镜头库'],
  ['LIGHTING', '光影库'],
  ['COSTUME', '服装库'],
  ['PROP', '道具库'],
  ['SOUND', '声音库'],
  ['IDIOM', '俗语库'],
  ['DIALOGUE', '对话库'],
];

/** The first-level categories the product seeds (镜头库 5, 光影库 6) — kept, in order, even where the package has no rows yet. */
export const SEEDED = {
  SHOT: ['景别', '焦段', '运镜', '构图', '镜头目的'],
  LIGHTING: ['布光方案', '光位方向', '光质', '明暗关系', '色彩与色温', '叙事光影'],
};

const ids = (...parts) => parts.flat();
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

// ------------------------------------------------------------------ 光影库

/** shot_techniques of category 布光 (47) → 光影库, by id. [primary, secondary] */
export const LIGHTING_TECHNIQUES = new Map([
  ...[30, 39, 121, 123, 131, 132].map((id) => [id, ['布光方案', '基础布光']]),
  ...[35, 45, 126, 127, 128, 129].map((id) => [id, ['布光方案', '人像布光']]),
  ...[136, 246, 248, 252, 255, 256].map((id) => [id, ['布光方案', '特殊光源布光']]),
  ...[31, 118, 119, 120, 122, 134, 135, 245, 250, 253].map((id) => [id, ['光位方向', '灯光角色']]),
  ...[42, 43, 249, 254].map((id) => [id, ['光位方向', '光线方向']]),
  ...[40, 41, 247].map((id) => [id, ['光质', '硬光与柔光']]),
  ...[124, 125, 133].map((id) => [id, ['光质', '自然与环境光']]),
  ...[32, 33].map((id) => [id, ['明暗关系', '高调与低调']]),
  ...[34, 36].map((id) => [id, ['明暗关系', '明暗对照与剪影']]),
  ...[130].map((id) => [id, ['色彩与色温', '色温']]),
  ...[37, 38].map((id) => [id, ['色彩与色温', '黄金时刻与蓝调时刻']]),
  ...[44, 251].map((id) => [id, ['叙事光影', '光影氛围']]),
]);

/** visual_styles (110) → 光影库 / 影视光影风格, by id → family. */
const STYLE_FAMILIES = {
  布光与明暗风格: ids(range(19, 30), 47, 49, 50, 51),
  色彩与调色风格: ids(range(31, 36), 46, 48, 67),
  类型电影风格: ids(range(1, 8), 60, 62, 92, 110, 59, 57, 73, 74, 72, 107, 104, 103, 58, 105, 78),
  朋克与复古未来美学: ids(range(9, 18), 94, 95),
  美术与场面调度风格: ids(range(37, 41), 68, 85, 86, 87, 106, 109, 56, 102),
  镜头与剪辑美学: ids(range(42, 45), 88, 93, 108, 97),
  动画与插画风格: ids(range(52, 55), 63, 64, 75, 76, 82, 83, 84, 96, 98, 99, 100, 101),
  地域与流派风格: ids(61, 65, 66, 69, 70, 71, 77, 79, 80, 81, 89, 90, 91),
};
export const STYLE_FAMILY_BY_ID = new Map(
  Object.entries(STYLE_FAMILIES).flatMap(([family, list]) => list.map((id) => [id, family])),
);

// ------------------------------------------------------------------ 场景库

/** [secondary, pattern on the English place name] in order; the first match wins. */
const INDOOR = [
  [
    '居家生活',
    /^(attic|alcove|basement|bathroom|bedchamber|bedroom|childs_room|closet|dorm_room|home_office|home_theater|kitchen|living_room|nursery|pantry|shower|sauna|jacuzzi|playroom|recreation_room|utility_room|television_room|storage_room|wet_bar|dining_room|staircase|entrance_hall|corridor|bow_window|laundromat|youth_hostel|hotel_room|elevator_lobby)/,
  ],
  [
    '商业购物',
    /^(bakery|bazaar|bookstore|butchers_shop|candy_store|clothing_store|delicatessen|department_store|drugstore|fabric_store|flea_market|florist_shop|general_store|gift_shop|hardware_store|ice_cream_parlor|jewelry_shop|market|pet_shop|pharmacy|shoe_shop|shopping_mall|supermarket|toyshop|auto_showroom|beauty_salon|repair_shop)/,
  ],
  [
    '餐饮与夜生活',
    /^(bar|beer_hall|cafeteria|coffee_shop|dining_hall|discotheque|fastfood_restaurant|food_court|pizzeria|pub|restaurant|sushi_bar|banquet_hall|ballroom|galley)/,
  ],
  [
    '办公教育与科研',
    /^(classroom|kindergarden_classroom|lecture_room|art_school|art_studio|artists_loft|biology_laboratory|chemistry_lab|physics_laboratory|clean_room|computer_room|server_room|conference|office|archive|library|legislative_chamber|auditorium|television_studio|music_studio|reception|lobby|waiting_room|booth)/,
  ],
  [
    '医疗与特殊场所',
    /^(hospital_room|operating_room|nursing_home|veterinarians_office|jail_cell|bank_vault|burial_chamber|catacomb|kennel)/,
  ],
  [
    '文化展演',
    /^(art_gallery|aquarium|museum|natural_history_museum|science_museum|stage|throne_room|orchestra_pit|arena\/performance|church|archaelogical_excavation|movie_theater|amusement_arcade|arcade|ball_pit|bowling_alley|atrium)/,
  ],
  [
    '体育健身',
    /^(arena\/hockey|arena\/rodeo|basketball_court|boxing_ring|gymnasium|ice_skating_rink|locker_room|martial_arts_gym|swimming_pool|swimming_hole)/,
  ],
  [
    '交通工具与枢纽',
    /^(airplane_cabin|airport_terminal|berth|bus_interior|bus_station|car_interior|cockpit|elevator|escalator|garage|hangar|parking_garage|subway_station|train_interior|train_station|ticket_booth|mezzanine)/,
  ],
  ['工业与工程', /^(assembly_line|auto_factory|engine_room|stable|oast_house)/],
];
const OUTDOOR = [
  [
    '体育场馆与游乐',
    /^(athletic_field|baseball_field|football_field|soccer_field|golf_course|stadium|volleyball_court|ice_skating_rink|bullring|amphitheater|stage|carrousel|amusement_park|arena|racecourse|raceway|water_park|swimming_pool|ski_resort|ski_slope|playground|sandbox)/,
  ],
  [
    '宗教与历史建筑',
    /^(castle|cemetery|church|mausoleum|mosque|synagogue|temple|pagoda|palace|ruin|kasbah|medina|lighthouse|arch$|tower)/,
  ],
  [
    '交通设施',
    /^(airfield|heliport|highway|railroad_track|runway|viaduct|bridge|rope_bridge|loading_dock|hangar|desert_road|field_road|forest_road|crosswalk|gas_station|parking|driveway)/,
  ],
  [
    '工业与工程',
    /^(construction_site|excavation|industrial_area|junkyard|landfill|oilrig|trench|army_base|fire_station|water_tower|dam|aqueduct|lock_chamber|wind_farm|windmill|shed|boathouse)/,
  ],
  [
    '水域与海滨',
    /^(beach|canal|coast|creek|harbor|hot_spring|islet|lagoon|lake|marsh|moat|ocean|pier|pond|river|swamp|underwater|waterfall|watering_hole|wave|boat_deck|raft|boardwalk|landing_deck|fishpond|fountain|swimming_hole)/,
  ],
  [
    '森林与植被',
    /^(bamboo_forest|forest|rainforest|botanical_garden|topiary_garden|corn_field|field|hayfield|wheat_field|tree_farm|vineyard|orchard|rice_paddy)/,
  ],
  [
    '山地荒野与冰雪',
    /^(badlands|butte|canyon|cliff|crevasse|glacier|grotto|mountain|rock_arch|valley|volcano|desert|tundra|snowfield|ice_floe|ice_shelf|iceberg|igloo|sky)/,
  ],
  [
    '乡村与农业',
    /^(barn|barndoor|corral|farm|pasture|greenhouse|kennel|village|chalet|cabin|cottage|hunting_lodge|tree_house|stable)/,
  ],
  [
    '园林与公共空间',
    /^(formal_garden|japanese_garden|zen_garden|park|picnic_area|gazebo|pavilion|roof_garden|vegetable_garden|beer_garden|restaurant_patio|plaza|promenade|courtyard|patio|yard|lawn|porch|balcony|campus|schoolhouse|library|museum|doorway)/,
  ],
  [
    '城市街区',
    /^(alley|apartment_building|building_facade|downtown|embassy|hotel|motel|office_building|shopfront|skyscraper|slum|street|residential_neighborhood|bazaar|market|general_store|diner|courthouse|phone_booth|fire_escape|inn|house|mansion|manufactured_home|beach_house|hospital|office)/,
  ],
];

export function sceneCategory(indoorOutdoor, tagEn) {
  const name = String(tagEn ?? '').replace(/^\/[a-z]\//, '');
  const rules = indoorOutdoor === '室内' ? INDOOR : OUTDOOR;
  const hit = rules.find(([, pattern]) => pattern.test(name));
  return [indoorOutdoor === '室内' ? '室内场景' : '室外场景', hit ? hit[0] : '其他场景'];
}

// ------------------------------------------------------------------ 表情库

export function auGroup(code) {
  const text = String(code);
  if (text === 'AU0') return '中性';
  const n = Number(/^AU(\d+)/.exec(text)?.[1] ?? NaN);
  if (Number.isNaN(n)) return '可见性与评分标记';
  if ([1, 2, 4, 5, 6, 7].includes(n)) return '上脸部动作（眉与眼）';
  if (n >= 9 && n <= 28) return '下脸部动作（鼻、口、下颌）';
  if (n >= 41 && n <= 46) return '眼睑动作';
  if (n >= 51 && n <= 58) return '头部动作';
  if (n >= 61 && n <= 68) return '眼球动作';
  if (n >= 70 && n <= 74) return '可见性与评分标记';
  return '其他动作单元';
}

const INSTANCE_GROUPS = {
  中性与空洞: [1, 56],
  愉悦与微笑: [2, 3, 4, 5, 15, 43, 44, 52, 55],
  矛盾与混合情绪: [6, 7, 8, 9, 10, 11],
  悲伤与失落: [16, 17, 18, 19, 20, 21],
  愤怒与敌意: [22, 23, 24, 25, 50, 51, 53],
  恐惧与焦虑: [26, 27, 28, 29, 54],
  惊讶: [30, 31, 32],
  厌恶与轻蔑: [12, 13, 14, 33, 34, 35],
  认知与注意: [36, 37, 38, 39, 40, 48, 49],
  身体状态与自我意识情绪: [41, 42, 45, 46, 47],
};
export const INSTANCE_GROUP_BY_INDEX = new Map(
  Object.entries(INSTANCE_GROUPS).flatMap(([group, list]) => list.map((i) => [i, group])),
);

const DYNAMIC_GROUPS = {
  由抑到放: [1, 2, 5, 6, 8, 9, 10, 16, 20, 23],
  伪装与破绽: [3, 4, 12, 13, 14, 18],
  失控与收束: [7, 11, 15, 19, 22, 24],
  回避与沉默: [17, 21, 25, 26, 27],
};
export const DYNAMIC_GROUP_BY_INDEX = new Map(
  Object.entries(DYNAMIC_GROUPS).flatMap(([group, list]) => list.map((i) => [i, group])),
);

// ------------------------------------------------------------------ 道具库

const PROP_GROUPS = {
  家具与陈设: ['家具', '家具屏风', '灯具', '灯具烛台', '镜', '钟表'],
  器皿与茶具: ['容器', '茶具'],
  兵器与护具: ['冷兵器', '盔甲', '防具'],
  乐器: ['乐器'],
  仪器与器材: ['摄影器材', '科学仪器', '办公文具', '通讯设备', '锁具钥匙', '模型'],
  服饰与饰品: ['首饰', '面具', '服饰配件', '扇', '雨具'],
};
export const PROP_GROUP_BY_CATEGORY = new Map(
  Object.entries(PROP_GROUPS).flatMap(([group, list]) => list.map((c) => [c, group])),
);

// ------------------------------------------------------------------ 俗语库

export function slangCategory(era) {
  const text = String(era ?? '');
  const current = /现行/.test(text);
  const primary = current ? '现行流行语' : '已少用的网络用语';
  const rules = [
    ['台湾用语传入', /台湾/],
    ['影视梗', /周星驰|电影|《|寻秦记|日剧/],
    ['直播与饭圈', /直播|饭圈|选秀|偶像|蔡徐坤|嘻哈|电竞|B站|贴吧|主播/],
    ['谐音与数字梗', /谐音|数字|杯具/],
    ['论坛与聊天室', /BBS|论坛|聊天/],
    ['古语与方言', /古语|古已有之|方言/],
    ['网络新成语与年度热词', /成语|年度|热词|流行语/],
  ];
  const hit = rules.find(([, pattern]) => pattern.test(text));
  if (hit) return [primary, hit[0]];
  const decade = /((?:19|20)\d)\d?年/.exec(text);
  if (decade) return [primary, `${decade[1]}0年代起`];
  return [primary, '其他来源'];
}

// ------------------------------------------------------------------ 对话库

const GENRE_ZH = {
  'action': '动作',
  'adventure': '冒险',
  'animation': '动画',
  'biography': '传记',
  'comedy': '喜剧',
  'crime': '犯罪',
  'documentary': '纪录',
  'drama': '剧情',
  'family': '家庭',
  'fantasy': '奇幻',
  'film-noir': '黑色电影',
  'history': '历史',
  'horror': '恐怖',
  'music': '音乐',
  'musical': '歌舞',
  'mystery': '悬疑',
  'romance': '爱情',
  'sci-fi': '科幻',
  'sport': '运动',
  'thriller': '惊悚',
  'war': '战争',
  'western': '西部',
};
export const firstGenre = (genre) => {
  const first =
    String(genre ?? '')
      .split(',')[0]
      ?.trim()
      .toLowerCase() ?? '';
  return GENRE_ZH[first] ?? (first === '' ? null : '其他类型');
};

export function caseDecade(name) {
  const year = /[（(](\d{4})[）)]/.exec(String(name ?? ''))?.[1];
  return year ? `${year.slice(0, 3)}0年代` : '年代待补';
}

// ------------------------------------------------------------------ 动作库 / 镜头库

/** shot_techniques categories → [lib, primary, secondary]; 布光 is decided per id (LIGHTING_TECHNIQUES). */
export function techniqueHome(category) {
  switch (category) {
    case '运镜':
      return ['SHOT', '运镜', null];
    case '构图':
      return ['SHOT', '构图', null];
    case '声音设计':
      return ['SOUND', '声音设计技法', null];
    default:
      return ['SHOT', '镜头技法', category];
  }
}

/**
 * 动作 subcategories like "内家拳·太极拳24式" or "街舞 · Breaking" are a path: the part before the dot is the second level
 * (内家拳), the rest the third (太极拳24式). Names with parentheses ("工具使用（AVA … · OBJECT_MANIPULATION）") are kept whole.
 */
export function splitSubcategory(value) {
  const text = (value ?? '').trim();
  if (text === '') return [null, null];
  if (/[（(]/.test(text)) return [text, null];
  const [head, ...rest] = text.split(/\s*·\s*/);
  return [head, rest.length > 0 ? rest.join('·') : null];
}
