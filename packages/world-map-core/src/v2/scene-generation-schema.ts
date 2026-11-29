import { isRecord } from './terrain-validation';
export function exactRecord(
  value: unknown,
  required: readonly string[],
  optional: readonly string[] = [],
): value is Record<string, unknown> {
  return (
    isRecord(value) &&
    required.every((k) => Object.hasOwn(value, k)) &&
    Object.keys(value).every((k) => required.includes(k) || optional.includes(k))
  );
}
export function generationText(value: unknown, maximum: number): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= maximum &&
    [...value].every((c) => c.charCodeAt(0) >= 32 || c === '\n' || c === '\t') &&
    !/(?:<\/?script|\b(?:eval|require|function)\s*\(|=>|\b(?:drop|alter|create)\s+table\b|\bselect\b[\s\S]*\bfrom\b|\binsert\s+into\b|\bupdate\b[\s\S]*\bset\b|(?:https?|file):\/\/|[A-Za-z]:[\\/]|(?:^|\s)(?:\.\.\/|\\\\|\/(?:[^/\s]+\/)+[^/\s]+))/i.test(
      value,
    )
  );
}
export function strictSceneData(input: unknown): boolean {
  if (input === undefined) return true;
  if (
    !exactRecord(
      input,
      ['schemaVersion', 'layers', 'objects', 'assets', 'displayUnit', 'abstractUnitsPerMeter'],
      ['generation'],
    ) ||
    !Array.isArray(input['layers']) ||
    input['layers'].length > 64 ||
    !Array.isArray(input['objects']) ||
    input['objects'].length > 4096 ||
    !Array.isArray(input['assets']) ||
    input['assets'].length > 64
  )
    return false;
  for (const layer of input['layers'])
    if (
      !exactRecord(layer, ['id', 'name', 'category', 'visible', 'locked', 'order']) ||
      !generationText(layer['name'], 128)
    )
      return false;
  let points = 0,
    bytes = 0;
  for (const object of input['objects']) {
    if (
      !exactRecord(object, [
        'id',
        'name',
        'kind',
        'layerId',
        'parentId',
        'transform',
        'anchor',
        'geometry',
        'color',
      ]) ||
      !generationText(object['name'], 128) ||
      !exactRecord(object['transform'], ['east', 'north', 'up', 'rotation', 'scale']) ||
      !exactRecord(
        object['geometry'],
        ['type', 'points', 'width', 'depth', 'height', 'curved'],
        ['assetVersionId'],
      )
    )
      return false;
    const geometry = object['geometry'];
    if (
      !Array.isArray(geometry['points']) ||
      geometry['points'].length > 1024 ||
      (points += geometry['points'].length) > 32768 ||
      !geometry['points'].every((p) => exactRecord(p, ['east', 'north']))
    )
      return false;
  }
  for (const asset of input['assets']) {
    if (
      !exactRecord(asset, ['versionId', 'format', 'bytes']) ||
      !(asset['bytes'] instanceof Uint8Array) ||
      asset['bytes'].length > 16 * 1024 * 1024 ||
      (bytes += asset['bytes'].length) > 32 * 1024 * 1024
    )
      return false;
  }
  return true;
}
export function strictSnapshotData(input: unknown): boolean {
  if (
    !exactRecord(input, ['snapshotVersion', 'terrain', 'samples'], ['scene', 'sparse']) ||
    !(input['samples'] instanceof Uint8Array) ||
    input['samples'].length > 41943040 ||
    !strictSceneData(input['scene'])
  )
    return false;
  const t = input['terrain'];
  if (
    !exactRecord(
      t,
      ['schemaVersion', 'identity', 'regionId', 'coordinates', 'bounds', 'baseElevation'],
      ['noData'],
    ) ||
    !exactRecord(t['identity'], ['projectId', 'worldMapId', 'documentId']) ||
    !exactRecord(t['coordinates'], [
      'frame',
      'unit',
      'originEast',
      'originNorth',
      'spacingEast',
      'spacingNorth',
    ]) ||
    !exactRecord(t['bounds'], ['minX', 'minY', 'maxX', 'maxY']) ||
    (t['noData'] !== undefined &&
      (!Array.isArray(t['noData']) ||
        t['noData'].length > 16384 ||
        !t['noData'].every((p) => exactRecord(p, ['x', 'y']))))
  )
    return false;
  if (input['sparse'] !== undefined) {
    const s = input['sparse'];
    if (
      !exactRecord(
        s,
        ['tileSize', 'pageIds', 'logicalSampleCount'],
        ['provenance', 'continuation'],
      ) ||
      !Array.isArray(s['pageIds']) ||
      s['pageIds'].length > 128
    )
      return false;
    const provenance = (p: unknown): boolean =>
      exactRecord(p, ['algorithm', 'seed', 'amplitude', 'wavelength', 'baseElevation']) &&
      generationText(p['seed'], 128);
    if (s['provenance'] !== undefined && !provenance(s['provenance'])) return false;
    if (s['continuation'] !== undefined) {
      const c = s['continuation'];
      if (
        !exactRecord(c, [
          'sourceDraftRevision',
          'anchorBounds',
          'boundary',
          'mode',
          'parameters',
        ]) ||
        !exactRecord(c['anchorBounds'], ['minX', 'minY', 'maxX', 'maxY']) ||
        !provenance(c['parameters']) ||
        !Array.isArray(c['boundary']) ||
        c['boundary'].length > 8192 ||
        !c['boundary'].every((p) => exactRecord(p, ['valid', 'elevation', 'x', 'y']))
      )
        return false;
    }
  }
  return true;
}
