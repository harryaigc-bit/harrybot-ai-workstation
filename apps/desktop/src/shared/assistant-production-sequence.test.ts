import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ASSISTANT_PRODUCTION_SEQUENCE } from './assistant-production-sequence';

const skillRoot = resolve(
  __dirname,
  '../../resources/skills/hairuibo-creative-production',
);

const expectedSkillFiles = [
  'SKILL.md',
  'agents/openai.yaml',
  'references/01-需求与任务拆解.md',
  'references/02-简介大纲剧本.md',
  'references/03-人物表演服装与声音.md',
  'references/04-世界观地图与资料复用.md',
  'references/05-视觉资产与入库验收.md',
  'references/06-分段素材与角色绑定.md',
  'references/07-导演提示词与视频交接.md',
  'references/08-进度验收与恢复.md',
  'references/09-Google-Flow与Omni视频提示词规范.md',
  'references/10-电影台与抖音短剧台.md',
  'references/core-workflow.md',
  'references/core-model.md',
  'references/core-story.md',
  'references/core-space.md',
  'references/core-visual.md',
  'references/core-production.md',
  'references/core-knowledge.md',
  'knowledge/candidates-v0.1.json',
  'knowledge/PROVENANCE.txt',
];

describe('hairuibo-creative-production skill & ASSISTANT_PRODUCTION_SEQUENCE', () => {
  it('contains all bundled skill files in apps/desktop/resources/skills', () => {
    for (const relPath of expectedSkillFiles) {
      const fullPath = join(skillRoot, relPath);
      expect(existsSync(fullPath), `Missing skill file: ${relPath}`).toBe(true);
    }

    const skillMd = readFileSync(join(skillRoot, 'SKILL.md'), 'utf8');
    expect(skillMd).toContain('creative-core-1.0');
    expect(skillMd).toContain('C01–C18');
    expect(skillMd).toContain('09-Google-Flow与Omni视频提示词规范.md');
    expect(skillMd).toContain('references/10-电影台与抖音短剧台.md');

    const promptHandoff = readFileSync(
      join(skillRoot, 'references/07-导演提示词与视频交接.md'),
      'utf8',
    );
    expect(promptHandoff).toContain('t2v');
    expect(promptHandoff).toContain('i2v');
    expect(promptHandoff).toContain('fl2v');
    expect(promptHandoff).toContain('r2v');
    expect(promptHandoff).toContain('v2v');
    expect(promptHandoff).toContain('rv2v');
    expect(promptHandoff).toContain('google_omni_flash_1_2');
    expect(promptHandoff).toContain('电影台');
    expect(promptHandoff).toContain('短剧台');
    expect(promptHandoff).toContain('09-Google-Flow与Omni视频提示词规范.md');
    expect(promptHandoff).toContain('10-电影台与抖音短剧台.md');

    const flowSpec = readFileSync(
      join(skillRoot, 'references/09-Google-Flow与Omni视频提示词规范.md'),
      'utf8',
    );
    expect(flowSpec).toContain('Google Flow');
    expect(flowSpec).toContain('Omni');

    const outlineRef = readFileSync(
      join(skillRoot, 'references/02-简介大纲剧本.md'),
      'utf8',
    );
    expect(outlineRef).toContain('expectedRevision');
    expect(outlineRef).toContain('saved=true');
    expect(outlineRef).toContain('10-电影台与抖音短剧台.md');
    expect(outlineRef).not.toContain('作为可选开关存在');
  });

  it('aligns ASSISTANT_PRODUCTION_SEQUENCE with P0 rules, gates, MCP rules, and real modes', () => {
    expect(ASSISTANT_PRODUCTION_SEQUENCE).toContain('创作内核 1.0');
    expect(ASSISTANT_PRODUCTION_SEQUENCE).toContain('C18 制作验收');
    expect(ASSISTANT_PRODUCTION_SEQUENCE).toContain('P0-1');
    expect(ASSISTANT_PRODUCTION_SEQUENCE).toContain('P0-4');
    expect(ASSISTANT_PRODUCTION_SEQUENCE).toContain('门禁6');
    expect(ASSISTANT_PRODUCTION_SEQUENCE).toContain('expectedRevision');
    expect(ASSISTANT_PRODUCTION_SEQUENCE).toContain('saved=true');
    expect(ASSISTANT_PRODUCTION_SEQUENCE).toContain('人物设定：角色名');
    expect(ASSISTANT_PRODUCTION_SEQUENCE).toContain('场景需求：场景名');
    expect(ASSISTANT_PRODUCTION_SEQUENCE).toContain('道具需求：道具名');
    expect(ASSISTANT_PRODUCTION_SEQUENCE).toContain('defaultStateId.metadata.characterBehaviors');
    expect(ASSISTANT_PRODUCTION_SEQUENCE).toContain('lookBinding');
    expect(ASSISTANT_PRODUCTION_SEQUENCE).toContain('sceneLooks');
    expect(ASSISTANT_PRODUCTION_SEQUENCE).toContain('科技与特殊机制');
    expect(ASSISTANT_PRODUCTION_SEQUENCE).toContain('mapEditor');
    expect(ASSISTANT_PRODUCTION_SEQUENCE).toContain('generate_character_voiceprint');
    expect(ASSISTANT_PRODUCTION_SEQUENCE).toContain("upscale.status = 'pending'");
    expect(ASSISTANT_PRODUCTION_SEQUENCE).toContain('portfolio.PREPARATION');
    expect(ASSISTANT_PRODUCTION_SEQUENCE).toContain('portfolio.WORKSPACE_SAVE');
    expect(ASSISTANT_PRODUCTION_SEQUENCE).toContain('t2v / i2v / fl2v / r2v / v2v / rv2v');
    expect(ASSISTANT_PRODUCTION_SEQUENCE).toContain('google_omni_flash_1_2');
    expect(ASSISTANT_PRODUCTION_SEQUENCE).toContain('电影台');
    expect(ASSISTANT_PRODUCTION_SEQUENCE).toContain('短剧台');
  });
});
