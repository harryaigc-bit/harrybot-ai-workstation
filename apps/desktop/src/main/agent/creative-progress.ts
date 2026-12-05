const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};

/** Summarize acknowledged business writes, never infer the model's private reasoning. */
export class CreativeProgress {
  private readonly groups = new Map<string, Set<string>>();
  private count(group: string, id: string): number {
    const items = this.groups.get(group) ?? new Set<string>();
    items.add(id);
    this.groups.set(group, items);
    return items.size;
  }
  saved(
    tool: string,
    input: Record<string, unknown>,
    output: unknown,
  ): { key: string; text: string } | null {
    const result = record(output);
    if (tool === 'save_creative_work' && result['pendingReview'] === true)
      return { key: 'creative-revision', text: '修订候选已保存，可在写作台预览并确认' };
    if (tool === 'save_creative_work' && result['saved'] === true) {
      const patches = record(input['patches']);
      const count = Array.isArray(patches['screenplayPatches']) ? patches['screenplayPatches'].length : 0;
      return { key: 'creative-work', text: count ? `已保存 ${count} 场绑定正文` : '已保存本批创作资料' };
    }
    if (tool === 'write_screenplay' && result['saved'] === true)
      return {
        key: 'script',
        text: Number.isInteger(result['totalBlocks'])
          ? `剧本已保存：${result['totalBlocks']} 段`
          : '剧本已保存',
      };
    if (tool === 'write_work' && result['saved'] === true) {
      const title = record(result['work'])['title'];
      return {
        key: 'work',
        text:
          typeof title === 'string'
            ? `作品资料已保存：「${title.slice(0, 80)}」`
            : '作品资料已保存',
      };
    }
    if (tool !== 'execute_creative_action' || result['completed'] !== true) return null;
    const action = String(input['action'] ?? '');
    const parameters = record(input['parameters']);
    const value = record(result['result']);
    const entity = [value, ...Object.values(value).map(record)].find(
      (item) => typeof item['id'] === 'string',
    );
    const id = String(
      entity?.['id'] ??
        parameters['stateId'] ??
        parameters['characterId'] ??
        parameters['name'] ??
        parameters['title'] ??
        'current',
    );
    if (action === 'createCharacter')
      return { key: 'characters', text: `已建立角色：${this.count('characters', id)} 名` };
    if (/^(updateCharacter|createCharacterState)/.test(action))
      return { key: 'profiles', text: `角色资料已保存：${this.count('profiles', id)} 份` };
    if (/^(create|update)CharacterRelation$/.test(action))
      return { key: 'relations', text: `人物关系已保存：${this.count('relations', id)} 条` };
    const outline = /^(create|update)(Act|Sequence|Scene|Beat)$/.exec(action);
    if (outline) {
      this.count(outline[2] ?? '', id);
      const labels = { Act: '幕', Sequence: '组', Scene: '场', Beat: '节拍' };
      const counts = Object.entries(labels).flatMap(([group, label]) => {
        const size = this.groups.get(group)?.size;
        return size ? [`${size} ${label}`] : [];
      });
      return { key: 'outline', text: `作品结构已保存：${counts.join(' · ')}` };
    }
    if (/^(create|update)WritingNote$/.test(action))
      return { key: 'notes', text: `写作笔记已保存：${this.count('notes', id)} 条` };
    if (action === 'mapEditor.buildLocation' && value['applied'] === true) {
      const buildings = Number(value['buildingCount'] ?? 0);
      const roads = Number(value['roadCount'] ?? 0);
      const waters = Number(value['waterCount'] ?? 0);
      const landscape = Number(value['landscapeCount'] ?? 0);
      const details = [
        buildings > 0 ? `${buildings} 栋建筑` : '',
        roads > 0 ? `${roads} 条道路` : '',
        waters > 0 ? `${waters} 处水系` : '',
        landscape > 0 ? `${landscape} 处景观构件` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      return {
        key: 'map-build',
        text: details ? `已构建 3D 故事场景：${details}` : '已构建 3D 故事场景',
      };
    }
    if (action === 'mapEditor.save' && value['saved'] === true)
      return { key: 'map', text: `地图已保存：版本 ${Number(value['revision'])}` };
    if (action === 'portfolio.MUTATE') {
      const cmd = record(parameters['command']);
      const kind = String(cmd['action'] ?? 'mutate');
      const count = this.count('portfolio', `${kind}:${String(cmd['segmentId'] ?? cmd['nodeId'] ?? cmd['actOrEpisodeId'] ?? id)}`);
      return { key: 'portfolio', text: `作品集制作已保存：${count} 项` };
    }
    if (
      /^(get|list|find|query|search|read|count|has|is|check|inspect|resolve|validate|load)/i.test(
        action,
      ) ||
      /\.(LOAD|CONTEXT|SOURCE|SOURCES|DETAIL|LIST|RECORDS|CHECK|STATE|MODEL_OPTIONS|SOURCE_OPTIONS|CALL_LOG|WORKSPACE_LOAD|DRAFT_LOAD)$/.test(
        action,
      )
    )
      return null;
    if (
      /^(add|create|update|set|save|bind|attach|apply|remove|delete|rename)|\.(SAVE|EDIT|MUTATE|CREATE|IMPORT|save|create|open|buildLocation|sceneCommand|setElevation|brush)/.test(
        action,
      )
    )
      return { key: 'other', text: `已执行创作变更：${this.count('other', `${action}:${id}`)} 项` };
    return null;
  }
}
