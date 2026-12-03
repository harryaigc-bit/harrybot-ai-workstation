// Derive the assistant's callable UI contract from the same typed preload used by the app.
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const config = ts.readConfigFile(path.join(root, 'tsconfig.json'), ts.sys.readFile);
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
const program = ts.createProgram(parsed.fileNames, parsed.options);
const checker = program.getTypeChecker();
const file = program.getSourceFile(path.join(root, 'src/preload/index.ts'));
let declaration;
function visit(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText() === 'hairuiboAPI') declaration = node;
  ts.forEachChild(node, visit);
}
visit(file);
if (!declaration) throw Error('Preload API not found');
const actions = [];
const excluded =
  /^(getAppVersion|createProject|openProject|closeProject|switchProject|renameProject|archiveProject|unarchiveProject|deleteProject|duplicateProject|rebindProject|relocateProject|backupProject|restoreProject|exportProject|importProject|pickProjectPath|resolveProjectRoot|removeProjectRegistration|settings|referenceLibrary|readAssetVersion|readModelAsset|readAssetModel|readAssetBytes)/;
const blocked =
  /(?:credential|apiKey|resolve.provider|purge|forceDelete|archiveDrafts|cleanup.*Expired|environment|install|uninstall|shutdown|terminal|openPath|reveal|shell|connect|disconnect|setDirty|decideClose|configure|setting)/i;
const roots = new Set([
  'promptWorkspace',
  'portfolio',
  'workflow',
  'comfyui',
  'execution',
  'worldMapV2',
]);
const formats = ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.InTypeAlias;
function structure(type, depth = 0) {
  const label = checker.typeToString(type, declaration, formats);
  if (depth > 5) return { description: label };
  if (type.isUnion())
    return {
      anyOf: type.types
        .filter((t) => !(t.flags & ts.TypeFlags.Undefined))
        .map((t) => structure(t, depth + 1)),
    };
  if (type.isStringLiteral() || type.isNumberLiteral()) return { const: type.value };
  if (type.flags & ts.TypeFlags.StringLike) return { type: 'string' };
  if (type.flags & ts.TypeFlags.NumberLike) return { type: 'number' };
  if (type.flags & ts.TypeFlags.BooleanLike)
    return {
      type: 'boolean',
      ...(label === 'true' ? { const: true } : label === 'false' ? { const: false } : {}),
    };
  if (type.flags & ts.TypeFlags.Null) return { type: 'null' };
  if (checker.isArrayType(type) || checker.isTupleType(type))
    return { type: 'array', items: structure(checker.getTypeArguments(type)[0], depth + 1) };
  const properties = checker.getPropertiesOfType(type);
  if (properties.length)
    return {
      type: 'object',
      properties: Object.fromEntries(
        properties.map((p) => [
          p.name,
          structure(checker.getTypeOfSymbolAtLocation(p, declaration), depth + 1),
        ]),
      ),
      required: properties.filter((p) => !(p.flags & ts.SymbolFlags.Optional)).map((p) => p.name),
    };
  const index = checker.getIndexTypeOfType(type, ts.IndexKind.String);
  return index
    ? { type: 'object', additionalProperties: structure(index, depth + 1) }
    : { description: label };
}
function fields(type) {
  if (type.isUnion()) return type.types.map(fields);
  return checker.getPropertiesOfType(type).map((property) => ({
    name: property.name,
    required: !(property.flags & ts.SymbolFlags.Optional),
    type: checker.typeToString(
      checker.getTypeOfSymbolAtLocation(property, declaration),
      declaration,
      formats,
    ),
  }));
}
function collect(type, prefix = '') {
  for (const property of checker.getPropertiesOfType(type)) {
    const name = property.name;
    const key = prefix ? `${prefix}.${name}` : name;
    if (
      excluded.test(key) ||
      ['comfyui.COLAB', 'comfyui.CONNECT', 'comfyui.RECONNECT', 'workflow.OPEN_RECORD', 'workflow.IMPORT', 'listProjectWorks', 'copyLocationToGlobal', 'copyWorldMapPlaceToGlobal', 'execution.OPEN_RESULT', 'importFromArchive', 'importFromStaging', 'importSelectiveUpdate'].includes(key) ||
      blocked.test(name) ||
      /^on[A-Z]/.test(name)
    )
      continue;
    const value = checker.getTypeOfSymbolAtLocation(property, declaration);
    const signature = value.getCallSignatures()[0];
    if (!signature) {
      if (!prefix && roots.has(name)) collect(value, name);
      continue;
    }
    const parameters = signature.getParameters();
    if (parameters.length > 1 || !parameters.length) continue;
    const arg = checker.getTypeOfSymbolAtLocation(parameters[0], declaration);
    if (
      !checker.getPropertiesOfType(arg).length &&
      !checker.getIndexTypeOfType(arg, ts.IndexKind.String) &&
      !(arg.isUnion() && arg.types.some((t) => checker.getPropertiesOfType(t).length))
    )
      continue;
    const module =
      prefix ||
      (/(?:WorldMap|Location)/.test(name)
        ? 'map'
        : /^(?:.*Character|.*State|.*Collection|.*Relation)/.test(name)
          ? 'characters'
          : /^(?:.*Story|.*Act|.*Sequence|.*Scene|.*Beat|.*Work|.*Script|.*WorldEntry|.*Writing|.*Note|.*Event|.*Arc)/.test(
                name,
              )
            ? 'writing'
            : /(?:Asset|Tag|Reference|Link)/.test(name)
              ? 'assets'
              : /(?:expression|Action|Facs|FACS|Entry|Library|Database|Dialogue|Template)/i.test(
                    name,
                  )
                ? 'database'
                : 'other');
    if (module === 'other') continue;
    // Only direct calls to the typed preload channel can opt into the general library.
    const body = signature.declaration?.body;
    const call = body && ts.isBlock(body) && body.statements.length === 1 &&
      ts.isReturnStatement(body.statements[0]) ? body.statements[0].expression : undefined;
    const channel = call && ts.isCallExpression(call) && call.expression.getText() === 'invokeChannel'
      ? checker.getTypeAtLocation(call.arguments[0]).value : undefined;
    const hasProjectId = Boolean(checker.getPropertyOfType(arg, 'projectId'));
    if (typeof channel === 'string') {
      const shared = /^(?:hairuibo:dbentry:(?!workscope-)|hairuibo:library:)/.test(channel);
      const isReadQuery = /^(?:get|list|find|search|count|has|is|query|check|compare|evaluate|validate|inspect|load|deleteGuard|dbEntryDeleteGuard|facsExtensionSetDeleteGuard|resolveExpressionActionContexts|facsKnowledge|expressionAuthoringLoad)/.test(name);
      const isProjectBindingMutation = hasProjectId && [
        'bindDbEntryToProject',
        'unbindDbEntryFromProject',
        'copyDbEntryToProject',
        'copyGlobalSceneTemplateToProject',
        'forkDbEntryBinding',
        'updateDbEntryFromSource',
        'refreshDbEntryBindingState',
      ].includes(name);
      if (shared && !isReadQuery && !isProjectBindingMutation) continue;
    }
    const generalChannel = typeof channel === 'string' && /^hairuibo:(?:asset|character):/.test(channel)
      && hasProjectId ? channel : undefined;
    actions.push({ action: key, module, ...(generalChannel ? {generalChannel} : {}), parameters: fields(arg), requestSchema: structure(arg) });
  }
}
collect(checker.getTypeAtLocation(declaration));
const mapFile = program.getSourceFile(path.join(root, 'src/renderer/worldmap/creative-api.ts'));
const mapFactory = mapFile.statements.find(
  (node) => ts.isFunctionDeclaration(node) && node.name?.text === 'createMapCreativeApi',
);
collect(
  checker.getReturnTypeOfSignature(checker.getSignatureFromDeclaration(mapFactory)),
  'mapEditor',
);
actions.sort((a, b) => a.action.localeCompare(b.action));
const out = path.join(root, 'src/shared/creative-actions.json');
async function writeCatalog() {
  const prettier = require('prettier');
  const content = await prettier.format(JSON.stringify(actions), {
    ...(await prettier.resolveConfig(out)),
    filepath: out,
  });
  fs.writeFileSync(out, content);
  console.log(
    JSON.stringify({
      actions: actions.length,
      modules: [...new Set(actions.map((a) => a.module))],
      output: out,
    }),
  );
}
writeCatalog().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
