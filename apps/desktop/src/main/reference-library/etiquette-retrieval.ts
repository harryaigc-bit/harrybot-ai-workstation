export const ETIQUETTE_ACTION_CATEGORY = '礼仪与阶层仪态';
export const ETIQUETTE_IDIOM_CATEGORY = '中西社交礼仪与老钱防穿帮词典';

export interface EtiquetteEntry {
  table: 'actions' | 'slang';
  id: number;
  title: string;
}

type SceneCue = readonly [setting: RegExp, beat: RegExp, entry: RegExp];

const EARLY_CHINA = /先秦|周代|周秦|春秋|战国|秦代|秦朝|秦汉|汉代|西汉|东汉|汉魏|魏晋/u;
const TANG_SONG = /隋唐|唐宋|唐代|大唐|盛唐|唐朝|两宋|北宋|南宋|宋代|大宋/u;
const SONG = /两宋|北宋|南宋|宋代|大宋|汴京/u;
const MING = /明代|明朝|大明(?!宫)|明制/u;
const QING = /清代|清朝|清宫|大清|满洲/u;
const CHINESE_TRADITION = /中式|中国传统|古装|古代|祠堂|宗祠|武林|江湖/u;
const WESTERN_COURT = /英伦|英王室|英国王室|英式|欧陆|西方宫廷|法国宫廷|欧洲宫廷|维多利亚/u;
const AFFLUENT = /老钱|old money|静奢|现代豪门|名流晚宴|贵族晚宴|精英社交/iu;
const JAPAN = /日本|日方|日式|东京|京都|和室|神社|幕府/u;
const KOREA = /韩国|韩方|韩式|朝鲜王朝|韩服|韩国财阀/u;
const MIDDLE_EAST = /中东|阿拉伯|伊斯兰|海湾王室/u;
const COURT = /朝堂|朝会|觐见|奏对|上奏|朝贺|上朝/u;
const WEDDING = /大婚|婚礼|成婚|嫁娶|迎娶|成亲/u;

/** Match a recorded practice only where both the setting and the action being staged apply. */
const CUES: readonly SceneCue[] = [
  [EARLY_CHINA, /稽首|臣子觐见|朝臣行礼/u, /至高稽首/u],
  [EARLY_CHINA, /顿首|平辈致谢/u, /顿首礼/u],
  [EARLY_CHINA, /空首|君答臣/u, /空首礼/u],
  [EARLY_CHINA, /沃盥|宴饮|贵族宴会/u, /宴饮沃盥/u],
  [EARLY_CHINA, /脱履|跽坐|跪坐|席地/u, /脱履/u],
  [EARLY_CHINA, /介胄|甲士/u, /介胄不拜|介胄之士不拜/u],
  [/魏晋/u, /清谈|麈尾/u, /魏晋名士执麈尾/u],
  [TANG_SONG, /朝堂|朝会|朝贺|觐见|叉手|领命|行礼/u, /唐宋标志性叉手礼|跨朝代串礼/u],
  [/唐代|大唐|盛唐|唐朝/u, /女子.{0,8}行礼|敛衽|肃拜/u, /唐代女子敛衽/u],
  [SONG, /唱喏|高拱/u, /北宋士大夫高拱/u],
  [SONG, /点茶|奉茶|茶宴|茶雅集/u, /宋代点茶奉盏/u],
  [SONG, /万福/u, /两宋闺秀端庄万福/u],
  [MING, COURT, /明代朝堂百官|跨朝代串礼/u],
  [MING, /作揖|儒生|揖礼/u, /明代儒生文人|跨朝代串礼/u],
  [QING, /满臣|满族官员|满洲男臣|马蹄袖|打千/u, /清代满洲男臣|跨朝代串礼/u],
  [QING, /蹲安|(?:后妃|妃嫔).{0,8}(?:请安|行礼)/u, /清宫后妃标准蹲安/u],
  [QING, COURT, /跨朝代串礼|古装自称谦称/u],
  [/蒙元|元朝|元代|蒙古|草原/u, /献哈达|马奶酒|敬天地/u, /蒙元草原尊贵献礼/u],
  [/周秦|周代|先秦|秦代/u, WEDDING, /大婚同牢合卺/u],
  [/唐代|大唐|盛唐|唐朝/u, WEDDING, /盛唐大婚却扇/u],
  [CHINESE_TRADITION, /合卺|同牢/u, /大婚同牢合卺/u],
  [CHINESE_TRADITION, /丧礼|吊唁|稽颡/u, /传统丧礼孝子/u],
  [CHINESE_TRADITION, /祭祖|上香/u, /祠堂祭祖与道门上香/u],
  [CHINESE_TRADITION, /圆桌|鱼头|主宾座次/u, /中式圆桌座次|中式满席座次/u],
  [CHINESE_TRADITION, /叩指|叩指谢茶|壶嘴|茶七酒八/u, /叩指谢茶/u],
  [/武林|江湖|宗门|梨园/u, /会面|抱拳|拜会|金盆洗手/u, /传统武林江湖抱拳礼/u],
  [/武林|江湖|宗门|梨园/u, /拜师|敬师茶/u, /梨园与武林宗门拜师/u],
  [/武林|江湖/u, /茶碗阵|盘道/u, /盘道茶碗阵/u],
  [WESTERN_COURT, /女宾|屈膝礼|女王觐见|王室女性行礼/u, /古典淑女深屈膝礼/u],
  [WESTERN_COURT, /吻手|行吻手礼/u, /欧陆.*吻手礼/u],
  [WESTERN_COURT, /邀舞|宫廷舞会/u, /欧洲宫廷舞会邀舞/u],
  [WESTERN_COURT, /下午茶/u, /英式下午茶礼仪/u],
  [AFFLUENT, /香槟|葡萄酒|鱼子酱|杯柄/u, /香槟与白葡萄酒持杯|水晶杯持柄铁律/u],
  [AFFLUENT, /西装|解扣|扣纽扣/u, /西装纽扣礼仪|西装纽扣铁律/u],
  [AFFLUENT, /下午茶|轻搅茶匙/u, /英式下午茶礼仪/u],
  [AFFLUENT, /拍卖|竞价/u, /私人拍卖会竞价/u],
  [AFFLUENT, /落座|入席|坐姿/u, /松弛控场坐姿/u],
  [AFFLUENT, /餐巾|铺膝/u, /西餐餐巾/u],
  [AFFLUENT, /游艇|登船/u, /私人游艇登船礼/u],
  [JAPAN, /谈判|商务会面|名片/u, /递接名片礼/u],
  [JAPAN, /鞠躬|会释|敬礼/u, /日本三段阶层鞠躬/u],
  [JAPAN, /茶室|茶道|转碗|和室/u, /日本茶道与和室正坐|日本茶室解刀/u],
  [JAPAN, /神社.{0,10}(参拜|拍手)/u, /日本神社参拜/u],
  [KOREA, /举杯|敬酒|饮酒|奉杯/u, /韩国职场与家族敬酒/u],
  [KOREA, /宗家祭祖|岁拜|大拜/u, /韩国传统岁拜/u],
  [MIDDLE_EAST, /谈判|王室|奉酒|见面|祝安|右手递物/u, /中东阿拉伯世界祝安礼|伊斯兰右手铁律/u],
  [/泰国|泰式|南亚|印度/u, /合十|迎宾|行礼/u, /泰国与南亚合十礼/u],
  [/印度/u, /触足/u, /印度触足礼/u],
  [/俄罗斯|俄方|斯拉夫/u, /迎宾|面包蘸盐/u, /斯拉夫最高迎宾礼/u],
  [/外交|国宾|国宴/u, /国宴|祝酒|敬酒|举杯/u, /外交国宴元首级祝酒/u],
];

export function selectEtiquetteEntries(
  brief: string,
  entries: readonly EtiquetteEntry[],
): (EtiquetteEntry & { matched: string })[] {
  const staged = brief.replace(
    /(?:不要|不得|别用|不能|不可|严禁|避免|禁止|切忌)[^，。！？；,.;!?\n]*/gu,
    ' ',
  );
  const applicable = CUES.flatMap(([setting, beat, entry]) => {
    const world = setting.exec(staged)?.[0];
    const moment = beat.exec(staged)?.[0];
    if (!world || !moment) return [];
    return [{ entry, matched: world === moment ? world : world + ' · ' + moment }];
  });
  return entries.flatMap((entry) => {
    const cue = applicable.find((test) => test.entry.test(entry.title));
    return cue ? [{ ...entry, matched: cue.matched }] : [];
  });
}
