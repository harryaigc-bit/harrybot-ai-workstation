# A04 explicit Creative Profile integration

Baseline: A03 `41ca411ba4daa6f93c9da7e23b2128057ec2fb92`, observed CLEAN. Profile selection is an explicit patch to the existing independent configuration. Omitted profile stays omitted, including for an existing MOVIE-type Project. Explicit removal returns to Core legacy behavior without writing MOVIE or changing Project facts.

`updatePromptConfiguration` clones and validates one user patch. The shared domain validator now owns the enum/field contract; the context adapter reuses it. MOVIE/SHORT_DRAMA, professionalLevel, tokenMode, generationMode, targetModel, modelVersion and outputMode remain independent. No Movie/ShortDrama policy, knowledge weighting or directing strategy is copied into the workstation.

Tests use the actual Core public `resolveCreativeStrategyContext` (`CreativeStrategyContext.profile`) and source-service contexts. MOVIE+quick/precision, SHORT_DRAMA+professional/economy preserve identical parsed Script, Character facts and source fingerprint. The legacy case proves Project.type does not imply a profile. Actual generation and full strategy differences remain assigned to A07/A13.

Evidence `.tmp/m09/logs/`: `a04-configuration-red.log` confirms12 meaningful RED failures; `a04-domain-green.log`14/14; `a04-profile-green.log`5/5; `a04-engine-all.log`36/36 plus installed Core3/3, exit0. Typecheck/build/lint pass without warnings; formatting/diff/import review pass. No historical migrations, M08 seals or Core files change.

`CREATIVE_PROFILE_INTEGRATION_PASS=YES`; `LEGACY_NO_PROFILE_PASS=YES`.
