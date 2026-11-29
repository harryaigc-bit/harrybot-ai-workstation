/**
 * Generated from docs/pre-m14/PRE_M14_FINAL_INTERFACE_ATLAS.csv: the 数据库 Preload methods, typed from the
 * sealed IPC contract. Regenerate with .tmp/m14/design/gen_database_api.py.
 */
interface HairuiboDatabaseApi {
  getLibraryOverview: HairuiboCall<'hairuibo:library:overview'>;
  getLibraryCategoryTree: HairuiboCall<'hairuibo:library:category-tree'>;
  createLibraryCategory: HairuiboCall<'hairuibo:library:category-create'>;
  renameLibraryCategory: HairuiboCall<'hairuibo:library:category-rename'>;
  moveLibraryCategory: HairuiboCall<'hairuibo:library:category-move'>;
  deleteLibraryCategory: HairuiboCall<'hairuibo:library:category-delete'>;
  listLibraryEntries: HairuiboCall<'hairuibo:library:entry-list'>;
  getLibraryEntry: HairuiboCall<'hairuibo:library:entry-get'>;
  createLibraryEntry: HairuiboCall<'hairuibo:library:entry-create'>;
  updateLibraryEntry: HairuiboCall<'hairuibo:library:entry-update'>;
  setLibraryEntryCategory: HairuiboCall<'hairuibo:library:entry-set-category'>;
  deleteLibraryEntry: HairuiboCall<'hairuibo:library:entry-delete'>;
  workScopeCopy: HairuiboCall<'hairuibo:dbentry:workscope-copy'>;
  workScopeListBindings: HairuiboCall<'hairuibo:dbentry:workscope-list-bindings'>;
  workScopeCompareBinding: HairuiboCall<'hairuibo:dbentry:workscope-compare-binding'>;
  workScopeGetBindingWithSource: HairuiboCall<'hairuibo:dbentry:workscope-get-binding-with-source'>;
  syncResolveStatus: HairuiboCall<'hairuibo:dbentry:sync-resolve-status'>;
  syncExecuteDecision: HairuiboCall<'hairuibo:dbentry:sync-execute-decision'>;
  getDialogueCaseByEntryId: HairuiboCall<'hairuibo:dbentry:dialogue-case-get-by-entry-id'>;
  getDialogueTimeline: HairuiboCall<'hairuibo:dbentry:dialogue-get-timeline'>;
  listGlobalSceneTemplates: HairuiboCall<'hairuibo:dbentry:scene-template-list'>;
  createGlobalSceneTemplate: HairuiboCall<'hairuibo:dbentry:scene-template-create'>;
  updateGlobalSceneTemplate: HairuiboCall<'hairuibo:dbentry:scene-template-update'>;
  createDbEntry: HairuiboCall<'hairuibo:dbentry:create'>;
  updateDbEntry: HairuiboCall<'hairuibo:dbentry:update'>;
  createAction: HairuiboCall<'hairuibo:dbentry:action-create'>;
  updateAction: HairuiboCall<'hairuibo:dbentry:action-update'>;
  createActionSequence: HairuiboCall<'hairuibo:dbentry:action-sequence-create'>;
  createActionPhase: HairuiboCall<'hairuibo:dbentry:action-phase-create'>;
  updateExpression: HairuiboCall<'hairuibo:dbentry:expression-update'>;
  listFacsUnits: HairuiboCall<'hairuibo:dbentry:facs-unit-list'>;
  listFacsExtensionSets: HairuiboCall<'hairuibo:dbentry:facs-extension-set-list'>;
}
