import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { ReferenceLibrary } from './reference-library';
import { createTestPackage, type TestPackage } from './test-package';
import { briefHits, briefLibraryContext, briefPhrases, findBriefHits } from './brief-retrieval';

describe('brief retrieval (the 提示词 reads the reference library)', () => {
  let pkg: TestPackage;
  let library: ReferenceLibrary;
  beforeEach(() => {
    pkg = createTestPackage({ manifest: true });
    library = ReferenceLibrary.open(pkg.directory);
  });
  afterEach(() => {
    library.close();
    pkg.cleanup();
  });

  const key = (hit: { table: string; id: number }): string => `${hit.table}:${hit.id}`;

  it('finds the entries the brief names, in each library', () => {
    const hits = findBriefHits(
      library,
      '雨夜里他先练一套咏春拳，然后喝水；背景是雨声，画面用本地风格。',
    );
    const byKey = new Map(hits.map((hit) => [key(hit), hit]));
    expect(byKey.get('actions:1')).toMatchObject({
      title: '咏春拳',
      via: 'name',
      library: 'ACTION',
    });
    expect(byKey.get('actions:2')).toMatchObject({ title: '喝水', via: 'name' });
    expect(byKey.get('sounds:1')).toMatchObject({ title: '雨声', via: 'name', library: 'SOUND' });
    expect(byKey.get('visual_styles:2')).toMatchObject({ title: '本地风格', via: 'name' });
    // nothing the brief does not name
    expect(byKey.has('visual_styles:1')).toBe(false);
    expect(byKey.has('costumes:1')).toBe(false);
  });

  it('finds an entry by a phrase of its own text through the full-text index (search_index)', () => {
    const hits = findBriefHits(library, '他摆好架势，守中线连环冲拳。');
    expect(hits.find((hit) => key(hit) === 'actions:1')).toMatchObject({
      via: 'full-text',
      matched: '守中线连环冲拳',
    });
  });

  it('matches an AU code as a whole word and keeps the @ references whatever the brief says', () => {
    const hits = findBriefHits(library, '眉头用 AU1 处理', [{ table: 'visual_styles', id: 1 }]);
    expect(hits.find((hit) => key(hit) === 'expressions:1')).toMatchObject({ via: 'name' });
    expect(hits.find((hit) => key(hit) === 'visual_styles:1')).toMatchObject({
      via: 'reference',
      title: '海盗朋克',
    });
    expect(findBriefHits(library, 'AU10 的动作').some((hit) => key(hit) === 'expressions:1')).toBe(
      false,
    );
  });

  it('reads each hit in full for the prompt context (the facts the Director Core receives)', () => {
    const context = briefLibraryContext(library, '练一套咏春拳，背景是雨声');
    expect(context?.entries.map((entry) => entry.sourceId)).toEqual(
      expect.arrayContaining(['reflib:actions:1', 'reflib:sounds:1']),
    );
    const action = context?.entries.find((entry) => entry.sourceId === 'reflib:actions:1');
    expect(action?.libraryLabel).toBe('动作库');
    expect(action?.facts.some((fact) => fact.value.includes('守中线连环冲拳'))).toBe(true);
    // no provenance / link fields in the prompt facts
    expect(action?.facts.some((fact) => /来源|链接/u.test(fact.label))).toBe(false);
  });

  it('without a package there is nothing to retrieve (and the brief hits say so)', () => {
    expect(briefHits(null, '咏春拳')).toEqual({ available: false, packageVersion: null, hits: [] });
    expect(briefLibraryContext(null, '咏春拳')).toBeUndefined();
    expect(briefHits(library, '').hits).toEqual([]);
  });

  it('splits a brief into phrases at punctuation and function words', () => {
    expect(briefPhrases('雨夜，海港码头。主角穿一件风衣，打出一式太极“白鹤亮翅”')).toEqual(
      expect.arrayContaining(['海港码头', '白鹤亮翅']),
    );
  });

  it('prefers v2.0.0 distilled prompts, suppresses bloated legacy templates, and reads director_facs_catalog', async () => {
    const Database = (await import('better-sqlite3')).default;
    const db = new Database(join(pkg.directory, 'database.db'));
    db.exec(`
      ALTER TABLE actions ADD COLUMN video_atomic_prompt_zh TEXT;
      ALTER TABLE actions ADD COLUMN video_atomic_prompt_en TEXT;
      UPDATE actions
        SET video_atomic_prompt_zh = '右手立掌前推同时左掌护肘，重心稳落前脚掌，袖口随发力抖动。',
            video_atomic_prompt_en = 'Step forward rooted on the front ball of the foot as the right palm drives upright along the centerline while the left hand guards the elbow, sleeve snapping crisply with the kinetic impulse.'
        WHERE id = 1;

      CREATE TABLE shot_techniques (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        technique_no TEXT,
        category TEXT,
        name_zh TEXT,
        name_en TEXT,
        difficulty TEXT,
        mood TEXT,
        definition_zh TEXT,
        definition_en TEXT,
        prompt_text TEXT,
        example_note TEXT,
        diagram_path TEXT,
        diagram_credit TEXT,
        source TEXT,
        source_url TEXT,
        video_prompt_zh TEXT,
        video_prompt_en TEXT
      );
      INSERT INTO shot_techniques (name_zh, name_en, definition_zh, prompt_text, source, video_prompt_zh, video_prompt_en)
      VALUES (
        '希区柯克变焦',
        'Dolly Zoom',
        '同步反向变焦制造空间压缩感',
        'Cinematic film still using the dolly zoom effect on a shocked character',
        'test',
        '摄影机急推同时镜头反向拉焦，前景人物占比锁定而走廊纵深急速坍缩逼近。',
        'The camera dollies rapidly forward while zooming out simultaneously, keeping the protagonist framed at constant scale as the corridor walls collapse inward behind them in vertiginous compression.'
      );

      CREATE TABLE dialogues (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        movie_title_zh TEXT,
        movie_title TEXT,
        release_year INTEGER,
        genre TEXT,
        character_a TEXT,
        character_b TEXT,
        system_case TEXT,
        speech_rate TEXT,
        dialogue_text TEXT,
        dialogue_zh TEXT,
        video_analysis TEXT,
        micro_expression TEXT,
        action TEXT,
        prompt TEXT,
        source TEXT,
        source_url TEXT,
        distilled_prompt_zh TEXT,
        distilled_prompt_en TEXT
      );
      INSERT INTO dialogues (movie_title_zh, character_a, character_b, dialogue_zh, prompt, source, distilled_prompt_zh, distilled_prompt_en)
      VALUES (
        '教父',
        '桑尼',
        '黑根',
        '我们让老头子先轻松几个星期。',
        '${'冗长表单段落。'.repeat(120)}',
        'test',
        '昏暗书房中景，桑尼俯身前倾压低声线对黑根说：我们让老头子先轻松几个星期。随后指节叩击桌面。',
        'Medium shot inside a dim paneled study; Sonny leans forward intently across the mahogany desk speaking to Hagen with gritty cadence: let the old man relax for a few weeks, then taps his knuckles twice on the blotter.'
      );

      CREATE TABLE expression_instances (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        instance_index INTEGER NOT NULL,
        name_zh TEXT NOT NULL,
        name_en TEXT,
        description_zh TEXT,
        usage_zh TEXT,
        au_recipe TEXT,
        image_path TEXT,
        image_credit TEXT,
        source TEXT,
        source_url TEXT,
        director_facs_json TEXT
      );
      INSERT INTO expression_instances (instance_index, name_zh, description_zh, au_recipe, source, director_facs_json)
      VALUES (
        1,
        '隐忍杀意',
        '眉心微聚、下颌紧绷',
        '[{"au":"AU4","intensity":"D"}]',
        'test',
        '{"sourceId":"reflib:expression_instances:1","label":"隐忍杀意","keywords":["隐忍杀意","杀意"],"actionUnits":[{"code":"AU4","intensity":4}],"visibleEffects":["眉心紧压下沉","下颌咬肌绷紧"],"observableActions":["眼睑微微收窄后定格"],"gaze":["冷直盯住目标"],"release":["喉结轻动半寸"],"conflicts":["AU12"]}'
      );

      CREATE TABLE director_facs_catalog (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        payload_json TEXT NOT NULL
      );
      INSERT INTO director_facs_catalog (payload_json) VALUES (
        '{"sourceId":"facs:catalog:77","label":"震惊失语","keywords":["震惊失语","瞠目结舌"],"actionUnits":[{"code":"AU1","intensity":4},{"code":"AU26","intensity":3}],"visibleEffects":["内眉骤然抬起，唇缝微启停滞"],"gaze":["视线短瞬定住"]}'
      );
    `);
    db.close();
    library.close();
    library = ReferenceLibrary.open(pkg.directory);

    const ctx = briefLibraryContext(
      library,
      '他使出咏春拳，配合希区柯克变焦，引用《教父》对话，露出隐忍杀意，随后震惊失语。',
    );
    expect(ctx).toBeDefined();
    const action = ctx?.entries.find((e) => e.table === 'actions');
    expect(action?.distilledPrompt?.en).toContain('along the centerline');
    expect(action?.facts.some((f) => f.label === '提示词')).toBe(false);

    const tech = ctx?.entries.find((e) => e.table === 'shot_techniques');
    expect(tech?.distilledPrompt?.zh).toContain('摄影机急推');
    expect(tech?.facts.some((f) => f.value.includes('Cinematic film still'))).toBe(false);

    const dlg = ctx?.entries.find((e) => e.table === 'dialogues');
    expect(dlg?.distilledPrompt?.en).toContain('dark paneled study'.replace('dark', 'dim'));
    expect(dlg?.facts.some((f) => f.value.includes('冗长表单段落'))).toBe(false);

    const expr = ctx?.entries.find((e) => e.table === 'expression_instances');
    expect(expr?.directorFacs).toMatchObject({ label: '隐忍杀意' });

    expect(ctx?.facsCatalog?.some((c) => c['sourceId'] === 'facs:catalog:77')).toBe(true);
  });

  it('retrieves v2.1.0 gold_prompt_exemplars by targetModel+mode, sensoryRecipes, and actingGuide errata', async () => {
    const Database = (await import('better-sqlite3')).default;
    const db = new Database(join(pkg.directory, 'database.db'));
    db.exec(`
      CREATE TABLE dialogues (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        movie_title_zh TEXT,
        movie_title TEXT,
        genre TEXT,
        character_a TEXT,
        character_b TEXT,
        dialogue_zh TEXT,
        micro_expression TEXT,
        prompt TEXT,
        source TEXT,
        corrected_acting_guide TEXT,
        distilled_prompt_zh TEXT,
        distilled_prompt_en TEXT
      );
      INSERT INTO dialogues (movie_title_zh, character_a, character_b, dialogue_zh, micro_expression, prompt, source, corrected_acting_guide, distilled_prompt_zh, distilled_prompt_en)
      VALUES (
        '暴雨对峙',
        '林晚',
        '沈川',
        '签了它。',
        '眉头压低、唇线发抖',
        '冗长旧模板',
        'test',
        '压低声线、视线冷直锁定对方指节',
        '中景冷光会议室，林晚推过协议冷声说：签了它。',
        'Medium cold boardroom shot, Lin Wan slides the agreement and speaks coldly.'
      );

      CREATE TABLE gold_prompt_exemplars (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        exemplar_code TEXT NOT NULL UNIQUE,
        title_zh TEXT NOT NULL,
        genre TEXT NOT NULL,
        dramatic_beat TEXT NOT NULL,
        generation_mode TEXT NOT NULL,
        recommended_duration_sec INTEGER NOT NULL,
        scene_brief_zh TEXT NOT NULL,
        prompt_minimax_h3 TEXT NOT NULL,
        prompt_seedance_2 TEXT NOT NULL,
        prompt_kling_3 TEXT NOT NULL,
        prompt_veo_3_1 TEXT NOT NULL,
        prompt_google_omni_1_2 TEXT NOT NULL,
        why_it_works TEXT,
        source TEXT NOT NULL
      );
      INSERT INTO gold_prompt_exemplars (exemplar_code, title_zh, genre, dramatic_beat, generation_mode, recommended_duration_sec, scene_brief_zh, prompt_minimax_h3, prompt_seedance_2, prompt_kling_3, prompt_veo_3_1, prompt_google_omni_1_2, why_it_works, source)
      VALUES (
        'GS001',
        '都市商战·会议室摔协议摊牌',
        '短剧高频',
        '争执对峙',
        'r2v',
        8,
        '总裁长桌尽头推进股权协议逼视',
        'MINIMAX_EXEMPLAR_TEXT',
        'SEEDANCE_EXEMPLAR_TEXT',
        'KLING_EXEMPLAR_TEXT',
        'VEO_EXEMPLAR_TEXT',
        'OMNI_EXEMPLAR_TEXT',
        '动词紧凑且有声音收口',
        'test'
      );

      CREATE TABLE director_sensory_recipes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        recipe_code TEXT NOT NULL UNIQUE,
        name_zh TEXT NOT NULL,
        applicable_genre TEXT NOT NULL,
        lighting_prompt_zh TEXT NOT NULL,
        lighting_prompt_en TEXT NOT NULL,
        soundscape_prompt_zh TEXT NOT NULL,
        soundscape_prompt_en TEXT NOT NULL,
        source TEXT NOT NULL
      );
      INSERT INTO director_sensory_recipes (recipe_code, name_zh, applicable_genre, lighting_prompt_zh, lighting_prompt_en, soundscape_prompt_zh, soundscape_prompt_en, source)
      VALUES (
        'SR04',
        '高层阴天落地窗侧逆光',
        '现代职场/商战',
        '阴天冷白窗光斜切长桌（6000K）',
        'Cool overcast daylight cutting across the table',
        '纸张滑擦声与安静空调底噪',
        'Paper sliding and quiet HVAC hum',
        'test'
      );
    `);
    db.close();
    library.close();
    library = ReferenceLibrary.open(pkg.directory);

    const ctx = briefLibraryContext(
      library,
      '暴雨对峙商战会议室摔协议摊牌',
      [],
      { generationMode: 'r2v', targetModel: 'google_omni_flash_1_2' },
    );
    expect(ctx?.goldExemplars?.[0]).toMatchObject({
      exemplarCode: 'GS001',
      targetModel: 'google_omni_flash_1_2',
      exemplarPrompt: 'OMNI_EXEMPLAR_TEXT',
    });
    expect(ctx?.sensoryRecipes?.[0]).toMatchObject({ recipeCode: 'SR04' });
    const dlg = ctx?.entries.find((e) => e.table === 'dialogues');
    expect(dlg?.actingGuide).toBe('压低声线、视线冷直锁定对方指节');
    expect(dlg?.facts.some((f) => f.label === '微表情')).toBe(false);
  });
});
