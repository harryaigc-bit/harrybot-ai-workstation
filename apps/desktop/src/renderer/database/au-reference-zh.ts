/**
 * Chinese display text of the FACS Action Units for the 表情库 › 2D 资料 page.
 *
 * The Global database (t_facs_unit) and the FACS knowledge pack hold the AU facts in English only, so the page
 * needs this display table for the Chinese name, face-region tag and description of each card. It is DISPLAY
 * TEXT: it never replaces or edits the stored AU records, and an AU that is not in the table is still shown (with
 * its English name and the stored description).
 *
 * - The first 14 AUs carry the full text of the frozen design (workstation.html, AUINFO / D.au / REG).
 * - The other AUs have only a Chinese name, a region and a one-line description, translated from the stored English
 *   description of the unit; they have no design text yet. AU21 (颈部) has no region in the design and gets
 *   the extra region `neck`.
 */
export type AuRegion = 'brow' | 'eye' | 'nose' | 'mouth' | 'neck';

export const AU_REGIONS: readonly AuRegion[] = ['brow', 'eye', 'nose', 'mouth', 'neck'];

export const AU_REGION_LABEL: Readonly<Record<AuRegion, string>> = {
  brow: '眉 / 额头',
  eye: '眼 / 眼睑',
  nose: '鼻 / 脸颊',
  mouth: '口 / 唇 / 下颌',
  neck: '颈部',
};

export interface AuText {
  readonly name: string;
  readonly region: AuRegion;
  readonly brief: string;
  /** Long-form text of the design (only the 14 AUs the design describes). */
  readonly muscle?: string;
  readonly motion?: string;
  readonly change?: string;
  readonly laterality?: string;
  readonly note?: string;
}

export const AU_TEXT: Readonly<Record<number, AuText>> = {
  1: {
    name: '内眉上扬',
    region: 'brow',
    brief: '内侧眉梢向上提起，额头中央出现短横纹。',
    muscle: '额肌内侧部',
    motion: '让两侧眉毛的内端（靠近鼻梁的一端）向上提起，眉尾基本不动。',
    change: '眉头抬高并略向中间聚拢；额头中部出现短而斜的横纹；上眼睑内侧皮肤略显松垂。',
    laterality: '可单侧出现（L / R）。两侧强度不一致时，眉头会一高一低。',
    note: '与 AU2 区分：AU1 只抬内侧，AU2 抬外侧。常与 AU4 同时出现，表现为悲伤、担忧。',
  },
  2: {
    name: '外眉上扬',
    region: 'brow',
    brief: '外侧眉梢向上提起，眉弓呈拱形。',
    muscle: '额肌外侧部',
    motion: '让眉毛外侧（靠近太阳穴一端）向上提起，内端变化较小。',
    change: '眉尾抬高，整条眉弓向上拱起；眉与上眼睑之间的皮肤被拉展，额头两侧出现横纹。',
    laterality: '单侧外眉上扬很常见（一侧眉毛挑起），L / R 可独立控制。',
    note: '与 AU1 同时出现形成整体抬眉（惊讶）；单独出现更像“挑眉”。',
  },
  4: {
    name: '皱眉',
    region: 'brow',
    brief: '眉毛下压并向中间聚拢，眉间出现竖纹。',
    muscle: '皱眉肌、降眉间肌、鼻根肌',
    motion: '让眉毛向下并向鼻梁方向聚拢，眉头彼此靠近。',
    change: '眉间出现垂直皱纹；眉毛位置降低，上眼睑被压低，眼睛显得更窄；眉头内侧下拉。',
    laterality: '多为双侧；单侧时只有一侧眉头下压。',
    note: '常与 AU7、AU23 同现表示愤怒；与 AU1 同现则偏向悲伤、忧虑。',
  },
  5: {
    name: '上睑提升',
    region: 'eye',
    brief: '上眼睑上提，眼睛睁大，露出更多眼白。',
    muscle: '提上睑肌',
    motion: '向上睁开上眼睑，使眼裂变大。',
    change: '上眼睑缘上移，上方眼白（巩膜）露出；上眼睑沟变浅或消失，目光显得“瞪大”。',
    laterality: '通常双侧；单侧仅用于特殊表演。',
    note: '与 AU1+AU2 同现为惊讶，与 AU4 同现更接近恐惧；注意区分正常睁眼与 AU5 的瞪大。',
  },
  6: {
    name: '脸颊提升',
    region: 'nose',
    brief: '脸颊上提，眼周皮肤向眼睛聚拢，出现鱼尾纹。',
    muscle: '眼轮匝肌眶部',
    motion: '脸颊向上提起，挤压下眼睑与眼周。',
    change: '脸颊隆起，下眼睑下方出现皱褶，眼外角出现鱼尾纹，眉毛略微下沉，眼裂变窄。',
    laterality: '常见双侧；强度可有轻微不对称。',
    note: '与 AU12 同现为带眼部参与的真诚微笑；只有 AU12 时更像礼貌性微笑。与 AU7 区分：AU6 看脸颊与眼周皱褶，AU7 看眼睑收紧。',
  },
  7: {
    name: '眼睑收紧',
    region: 'eye',
    brief: '眼睑收紧，眼裂变窄，目光显得锐利。',
    muscle: '眼轮匝肌睑部',
    motion: '收紧上下眼睑，使眼睛眯起，但脸颊不上提。',
    change: '下眼睑上抬并绷紧，眼裂变窄，眼神聚焦，显得审视或警惕。',
    laterality: '通常双侧；单侧眯眼可用于表现怀疑。',
    note: '常与 AU4、AU23 同现表示愤怒；与 AU6 的区别在于脸颊不被提起。',
  },
  9: {
    name: '皱鼻',
    region: 'nose',
    brief: '鼻梁皱起，鼻翼上提，常伴上唇上提。',
    muscle: '提上唇鼻翼肌',
    motion: '向上牵拉鼻翼与鼻根，使鼻梁两侧起皱。',
    change: '鼻梁出现横向皱纹，鼻翼上提，上唇可能被带动上抬，眉头略降。',
    laterality: '可偏向一侧。',
    note: '厌恶的核心 AU，常与 AU15、AU16 同现。',
  },
  12: {
    name: '嘴角上扬',
    region: 'mouth',
    brief: '嘴角向后上方斜拉，鼻唇沟加深，形成微笑。',
    muscle: '颧大肌',
    motion: '把嘴角向斜后上方牵拉。',
    change: '嘴角抬高并外移，鼻唇沟加深，脸颊被带起；强度大时露出上排牙齿。',
    laterality: '单侧 AU12 常见于“嘴角一边上扬”的冷笑、轻蔑或讥讽；L / R 可独立控制。',
    note: '与 AU6 同现更显真诚；强度过高容易显得夸张。',
  },
  15: {
    name: '嘴角下压',
    region: 'mouth',
    brief: '嘴角向下拉，嘴唇两端下垂，显得失落。',
    muscle: '降口角肌',
    motion: '把嘴角向下牵拉。',
    change: '嘴角低于唇线中点，嘴唇两端下垂，下巴可能出现轻微隆起。',
    laterality: '两侧可不对称。',
    note: '与 AU1、AU4 同现为悲伤；与 AU9、AU16 同现为厌恶。',
  },
  16: {
    name: '下唇下压',
    region: 'mouth',
    brief: '下唇向下拉，露出下排牙齿。',
    muscle: '降下唇肌',
    motion: '把下唇中部向下牵拉。',
    change: '下唇下移并略外翻，露出下牙与牙龈；下巴区皮肤被拉动。',
    laterality: '通常双侧。',
    note: '说话和厌恶时都会出现；与 AU26 区分：AU16 只拉动下唇，下颌不一定下降。',
  },
  20: {
    name: '嘴角横拉',
    region: 'mouth',
    brief: '嘴角向两侧水平拉开，嘴唇变扁。',
    muscle: '笑肌',
    motion: '把嘴角向水平方向拉伸。',
    change: '嘴唇被拉长变薄，嘴角向耳侧移动，下唇可出现水平紧绷。',
    laterality: '可单侧。',
    note: '与 AU1、AU2、AU4、AU5 同现为恐惧；与 AU12 区分：AU20 是水平拉，没有上提。',
  },
  23: {
    name: '嘴唇收紧',
    region: 'mouth',
    brief: '嘴唇收紧变薄，唇红缩小。',
    muscle: '口轮匝肌',
    motion: '收紧嘴唇，使唇红向内收。',
    change: '唇红区变窄，嘴唇线条变硬，下巴常出现轻微皱褶。',
    laterality: '一般双侧。',
    note: '愤怒中常见，常与 AU4、AU7 同现。',
  },
  25: {
    name: '双唇分开',
    region: 'mouth',
    brief: '双唇分开，可见牙齿间隙。',
    muscle: '口周肌群放松（下颌可不动）',
    motion: '放松双唇使其分开，下颌不一定下降。',
    change: '上下唇之间出现缝隙，可看到牙齿；脸部其他区域变化不大。',
    laterality: '双侧。',
    note: '常作为 AU26、AU16 的前置动作；单独使用表现为微张口。',
  },
  26: {
    name: '下颌下降',
    region: 'mouth',
    brief: '下颌下降，嘴张开，上下牙分开。',
    muscle: '咬肌、翼内肌放松',
    motion: '放松咀嚼肌，使下颌自然下落。',
    change: '嘴张开，上下牙分开，下巴下移，脸部纵向变长；与 AU25 共同形成张口。',
    laterality: '通常双侧；下颌左右偏移不属于此 AU。',
    note: '惊讶时常见；说话时随音节变化。',
  },
  // ---- no design text: name, region and one line translated from the stored English description ----
  10: { name: '上唇提升', region: 'mouth', brief: '上唇向上提起。' },
  11: { name: '鼻唇沟加深', region: 'nose', brief: '鼻唇沟加深。' },
  13: {
    name: '嘴角尖锐上提',
    region: 'mouth',
    brief: '嘴角以比 AU12 更尖锐的角度上提，唇红边缘保持较低。',
  },
  14: { name: '酒窝', region: 'nose', brief: '把脸颊组织向内收紧，形成酒窝。' },
  17: { name: '下巴上提', region: 'mouth', brief: '下巴隆起上提，把下唇向上推。' },
  18: { name: '嘴唇皱缩', region: 'mouth', brief: '嘴唇皱缩并向前突出。' },
  21: { name: '颈部收紧', region: 'neck', brief: '收紧可见的颈部区域。' },
  22: { name: '嘴唇漏斗形', region: 'mouth', brief: '嘴唇向前突出，呈漏斗形。' },
  24: { name: '嘴唇压紧', region: 'mouth', brief: '双唇相互压紧。' },
  27: { name: '嘴巴大张', region: 'mouth', brief: '下颌被拉低，嘴巴大幅张开。' },
  28: { name: '吸唇', region: 'mouth', brief: '嘴唇向内吸入。' },
  31: { name: '咬紧下颌', region: 'mouth', brief: '咬紧下颌。' },
  38: { name: '鼻孔扩张', region: 'nose', brief: '鼻孔变宽。' },
  39: { name: '鼻孔收缩', region: 'nose', brief: '鼻孔变窄。' },
  43: { name: '闭眼', region: 'eye', brief: '上眼睑下降直至眼睛闭合（可选编码）。' },
  45: { name: '眨眼', region: 'eye', brief: '编码一次眨眼过程（可选编码，手册不分强度等级）。' },
  46: { name: '单眼眨眼', region: 'eye', brief: '编码单侧眨眼（可选编码，手册不分强度等级）。' },
};

/** The text of a stored unit (`AU12`, `12`), or undefined for an AU the table does not know. */
export function auTextOf(auNumber: string): AuText | undefined {
  const digits = /\d+/u.exec(auNumber)?.[0];
  return digits === undefined ? undefined : AU_TEXT[Number(digits)];
}
