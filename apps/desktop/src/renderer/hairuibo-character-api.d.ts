/**
 * Character-library methods implemented by preload/index.ts, typed from the IPC contract.
 * Legacy raw replies are normalized by character-shapes.ts or the consuming resolver.
 */
interface HairuiboCharacterApi {
  getCharacterCollection: HairuiboCall<'hairuibo:character:collection-get'>;
  createCharacterCollection: HairuiboCall<'hairuibo:character:collection-create'>;
  updateCharacterCollection: HairuiboCall<'hairuibo:character:collection-update'>;
  deleteCharacterCollection: HairuiboCall<'hairuibo:character:collection-delete'>;
  createCharacter: HairuiboCall<'hairuibo:character:create'>;
  updateCharacter: HairuiboCall<'hairuibo:character:update'>;
  renameCharacter: HairuiboCall<'hairuibo:character:rename'>;
  copyCharacter: HairuiboCall<'hairuibo:character:copy'>;
  transferCharacterBetweenProjects?: HairuiboCall<'hairuibo:character:ip-transfer'>;
  syncCharacterIpAppearance?: HairuiboCall<'hairuibo:character:ip-sync-appearance'>;
  copyCharacterLookAcrossWorks?: HairuiboCall<'hairuibo:character:ip-copy-look-across-works'>;
  listCharacterIpCrossProjectAppearances?: HairuiboCall<'hairuibo:character:ip-cross-project-appearances'>;
  listCharacterLookReuseOptions?: HairuiboCall<'hairuibo:character:look-reuse-options'>;
  reuseCharacterLook?: HairuiboCall<'hairuibo:character:look-reuse'>;
  checkCharacterDeleteGuard: HairuiboCall<'hairuibo:character:delete-guard'>;
  deleteCharacter: HairuiboCall<'hairuibo:character:delete'>;
  getCharacterWithStates: HairuiboCall<'hairuibo:character:get-with-states'>;
  getEffectiveProfile: HairuiboCall<'hairuibo:character:effective-profile'>;
  listCharacterStates: HairuiboCall<'hairuibo:character:state-list'>;
  getCharacterState: HairuiboCall<'hairuibo:character:state-get'>;
  createCharacterState: HairuiboCall<'hairuibo:character:state-create'>;
  updateCharacterState: HairuiboCall<'hairuibo:character:state-update'>;
  deleteCharacterState?: HairuiboCall<'hairuibo:character:state-delete'>;
  listTimelineEvents: HairuiboCall<'hairuibo:character:timeline-list'>;
  getTimelineEvent: HairuiboCall<'hairuibo:character:timeline-get'>;
  createTimelineEvent: HairuiboCall<'hairuibo:character:timeline-create'>;
  updateTimelineEvent: HairuiboCall<'hairuibo:character:timeline-update'>;
  removeTimelineParticipant: HairuiboCall<'hairuibo:character:timeline-remove-participant'>;
  resolveCharacterPortrait: HairuiboCall<'hairuibo:character:resolve-portrait'>;
  queryCharacterStateReferences: HairuiboCall<'hairuibo:character:query-state-references'>;
  listCharacterExpressions: HairuiboCall<'hairuibo:dbentry:character-expression-list'>;
  bindCharacterExpression: HairuiboCall<'hairuibo:dbentry:character-expression-bind'>;
  unbindCharacterExpression: HairuiboCall<'hairuibo:dbentry:character-expression-unbind'>;
  updateCharacterExpressionReference: HairuiboCall<'hairuibo:dbentry:character-expression-update-reference'>;
  setCharacterDefaultExpression: HairuiboCall<'hairuibo:dbentry:character-expression-set-default'>;
  createExpression: HairuiboCall<'hairuibo:dbentry:expression-create'>;
  refreshCharacterExpressionSync: HairuiboCall<'hairuibo:dbentry:character-expression-refresh-sync'>;
  attachAssetReference: HairuiboCall<'hairuibo:asset:attach-reference'>;
  detachAssetReference: HairuiboCall<'hairuibo:asset:detach-reference'>;
  getAsset: HairuiboCall<'hairuibo:asset:get'>;
}
