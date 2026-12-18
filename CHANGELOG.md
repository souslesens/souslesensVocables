# Changelog

All notable changes to this project will be documented in this file. See [standard-version](https://github.com/conventional-changelog/standard-version) for commit guidelines.

## [3.21.0](https://github.com/souslesens/souslesensVocables/compare/3.20.0...3.21.0) (2026-12-18)


### Features

* **sources:** add resource options and loading to source delete modal ([9997cfc](https://github.com/souslesens/souslesensVocables/commit/9997cfc969b670127b4e0bff6c4e7626d25e5766))
* **sources:** delete optional Elasticsearch index and RDF graph ([c07e73f](https://github.com/souslesens/souslesensVocables/commit/c07e73f30199f3f17cfa73c64ebcc1cc9451bc73))
* **sources:** migrate PRIVATE source groups to userSources ([b46b7d5](https://github.com/souslesens/souslesensVocables/commit/b46b7d5a30713d008a9becc6faa89199424f5bcf))
* **sources:** move OntoCreator sources to userSources group ([105d095](https://github.com/souslesens/souslesensVocables/commit/105d095587c20aaf7736a13161e2a6c104f8d5a7))


### Bug Fixes

* **axioms:** Node Axioms from the axioms graph opens in the window already showing the axioms ([d033548](https://github.com/souslesens/souslesensVocables/commit/d033548b48416295b76f231bed41cca69d6e7647))
* **mainapp:** harmonize ConfigEditor table scroll areas ([41cc854](https://github.com/souslesens/souslesensVocables/commit/41cc8544117a15e8f3ad1bf1cfa37742c4f51053))
* **mainapp:** keep logs download button visible ([52ea662](https://github.com/souslesens/souslesensVocables/commit/52ea662d77124d8020c582f4b88276641b2516cc))
* **sources:** check external resources by default ([5325297](https://github.com/souslesens/souslesensVocables/commit/53252975339c0785774c2ab08898015b65c832fc))

## [3.20.0](https://github.com/souslesens/souslesensVocables/compare/3.19.0...3.20.0) (2026-12-07)


### Features

* **ai:** a mapping version is revised in a conversation and validated before MappingModeler opens it ([7d553aa](https://github.com/souslesens/souslesensVocables/commit/7d553aaea89eb2714e031871b8343e0ac61c18bd))
* **ai:** a MappingModeler mapping is generated from the validated ontology version, with checked and switchable versions ([a09c90a](https://github.com/souslesens/souslesensVocables/commit/a09c90a6b3cab5dd1edaa25de073349c5c6f0f03))
* **ai:** a running ontology generation can be stopped, its model call is cut at once ([76a4679](https://github.com/souslesens/souslesensVocables/commit/76a46794ef5aac0bcc54656d27647acf40fdedc2))
* **ai:** a source keeps one ontology in a draft graph, the chatbot changes it at once and can undo ([26a17c2](https://github.com/souslesens/souslesensVocables/commit/26a17c25edc32bf5682a96ef94b9f295a3fa3011))
* **ai:** an ontology can be generated from a Postgres schema file in place of a database ([b725995](https://github.com/souslesens/souslesensVocables/commit/b7259959aa5626dc4fe0f8d908437bf2b8c0d496))
* **ai:** build an ontology from a database schema, with streamed OpenRouter answers ([bc51348](https://github.com/souslesens/souslesensVocables/commit/bc51348696ef9c38d946520db02baa380d818764))
* **aiMappingModeler:** new AI Mapping Modeler tool, a renamed copy of MappingModeler ([3eff5b5](https://github.com/souslesens/souslesensVocables/commit/3eff5b530a13867d3c1f74e86ec9184e170b88f1))
* **aiMappingModeler:** the columns of a table get class, restriction and implicit object suggestions from a model ([963c3e1](https://github.com/souslesens/souslesensVocables/commit/963c3e1dd3a58eecda48a28801ee71199dd0c3c7))
* **ai:** ontology versions are checked against their upper ontologies, revised by an agent and validated as a TBOX source ([4d2741a](https://github.com/souslesens/souslesensVocables/commit/4d2741a3d442a9f622344732a4ae20c9b0e0ebc3))
* **ai:** refused restrictions get a second turn, a version is checked from its graph and validated only without problems ([54920c0](https://github.com/souslesens/souslesensVocables/commit/54920c002b4655337a1ae2ea8a4aa204b414ea4a))
* **ai:** revision conversations are saved and listed with every version they discussed or saved ([35bc50f](https://github.com/souslesens/souslesensVocables/commit/35bc50f8ab994d1049141e0b70a5b1525aef8ba6))
* **ai:** the database description given to the models carries the SQL comments of tables and columns ([082c8ed](https://github.com/souslesens/souslesensVocables/commit/082c8ed5f14cefe0a784c410263cacd024f41a79))
* **ai:** the mapping reads the validated ontology from the graph of its TBOX source, whatever answer format built it ([63e42df](https://github.com/souslesens/souslesensVocables/commit/63e42df58babd6b201eba7f65bdba92c7cb8415c))
* **api:** GET /ontologyModels/enriched returns the ontology model with its restrictions, axioms, definitions and examples ([d269bdd](https://github.com/souslesens/souslesensVocables/commit/d269bdddfcc7d18f3d55d98a171fb931532b1e9c))
* **llm:** a local claudeCode provider answers through the claude -p CLI ([40a70e2](https://github.com/souslesens/souslesensVocables/commit/40a70e227f29247bf9eb3bdcb68f3de25c0010bc))
* **llm:** OpenRouter streams answers that call tools, and caches the system prompt of an agent loop ([d55bd0e](https://github.com/souslesens/souslesensVocables/commit/d55bd0ef88225765d27f1f943c7ef267a60cbe3d))
* **llm:** the Claude Code adapter streams the answer and the reasoning ([4119c8b](https://github.com/souslesens/souslesensVocables/commit/4119c8b60bffe9156cf429d09f7712931132ca98))
* **llm:** the claudeCode provider takes the path of the claude CLI, for Windows where spawn cannot run claude.cmd ([1b5730d](https://github.com/souslesens/souslesensVocables/commit/1b5730d56b848390bca7b9c30f9ecdb9374c1280))
* **mainapp:** add Excel sheet parsing helpers ([516ab43](https://github.com/souslesens/souslesensVocables/commit/516ab4382b7844dfa0ee8e199c7c9975f7426b99))
* **mainapp:** import multiple Excel sheets in upload modal ([a1b69be](https://github.com/souslesens/souslesensVocables/commit/a1b69bed392378a8ddfff98e3a191069740de4c8))
* **mainapp:** label Excel sheet and destination table columns ([9e1f842](https://github.com/souslesens/souslesensVocables/commit/9e1f8420505e2e0e2ef9a7f7df573e120278d219))
* **mainapp:** show arrow between sheet and destination table columns ([8506c4e](https://github.com/souslesens/souslesensVocables/commit/8506c4e4c745ae5b1df62b96e45029c4b9bbe7c1))
* **mapping-modeler:** drawClassesGraph can draw the implicit model in a given div ([4907073](https://github.com/souslesens/souslesensVocables/commit/49070736cfadd5bc1aea310bfd7cde3b7c76411f))
* **ontologyFromDb:** the harness verifies in code the building rules it can, and a verifier guards the coherence of the corrections ([82d11dc](https://github.com/souslesens/souslesensVocables/commit/82d11dce51389403656d44da97908bba8beae49b))
* **ontologyFromDb:** three reviewers score the generated ontology and the model corrects it from their findings ([2ad6e63](https://github.com/souslesens/souslesensVocables/commit/2ad6e6370e82aee8577887d056cb411bc12f9397))


### Bug Fixes

* **ai:** a failed restriction fix and the outcome of a run reach the pages that did not start it ([eaa42d6](https://github.com/souslesens/souslesensVocables/commit/eaa42d615eaebe6004c55a0f258c4c7f10b6b7d4))
* **ai:** a failed write can no longer lose a chatbot change or a validated triple ([ed934aa](https://github.com/souslesens/souslesensVocables/commit/ed934aac4028c44b10b4b44d84633cc8da80ca7e))
* **ai:** a mapping built on another ontology version than the validated one is no longer validatable ([891e111](https://github.com/souslesens/souslesensVocables/commit/891e111da2fdd32b7a7173cf99850522084c14e7))
* **ai:** an ontology version number is never given again, even once its run is deleted ([0b80fe5](https://github.com/souslesens/souslesensVocables/commit/0b80fe56f11851778ca62d2accc9a0e68bc5522e))
* **ai:** columns sharing a code list are no longer one identifier in the generated ontology ([a7ad311](https://github.com/souslesens/souslesensVocables/commit/a7ad31114f41920f94646a01a36ebc5d47dff414))
* **ai:** generating a version or a mapping counts against the LLM quota of the user ([5e117c5](https://github.com/souslesens/souslesensVocables/commit/5e117c5d735b4f9ea43c2dc711d450ec087604c3))
* **ai:** the AI tools read dbConnector and the database model at their new place ([45ddfef](https://github.com/souslesens/souslesensVocables/commit/45ddfef1f03cd13ee06250666ad53a41ae72ca68))
* **ai:** the text a model wrote before a failure is saved as the answer ([0b8a336](https://github.com/souslesens/souslesensVocables/commit/0b8a336b28f9e203b43633c830e6584a15e32760))
* **api:** data file routes refuse any path outside the data folder ([bc56419](https://github.com/souslesens/souslesensVocables/commit/bc56419eb3e15f11f8810683b732406f678c0591))
* **api:** resolve the logged-in user from the bearer token in restrictAdmin ([1dd3df8](https://github.com/souslesens/souslesensVocables/commit/1dd3df84faa78a2397ba44110b06bcb6b79cce59))
* **llm:** an OpenRouter request that receives nothing for too long is stopped ([1a290de](https://github.com/souslesens/souslesensVocables/commit/1a290de0ab2d5cf6095dda0ec55c3ad23b61317a))
* **llm:** claude -p dying without a reason gives an explicit error, an odd output line no longer crashes the server ([47c75f2](https://github.com/souslesens/souslesensVocables/commit/47c75f2c3073aeb301558a20c15682dbbcad2e47))
* **llm:** Claude models on OpenRouter go through Anthropic only, where a stop also stops the billing ([7686c18](https://github.com/souslesens/souslesensVocables/commit/7686c18d23cbd8edb3cb07d2f36a27af3dd6dcf0))
* **llm:** the claude CLI no longer gets the NODE_OPTIONS of the server, which made it exit at once under the VS Code debugger ([2001929](https://github.com/souslesens/souslesensVocables/commit/20019290ac9afcb83092204f10733b65d5e150a6))
* **mainapp:** align sheet targets in two columns and show table name error ([4eddc58](https://github.com/souslesens/souslesensVocables/commit/4eddc581092f5589c03506aeac7c8200debd6b96))
* **mainapp:** count rows by range span in Excel sheet summaries ([5aa7649](https://github.com/souslesens/souslesensVocables/commit/5aa7649a34310197f41473383acf9c47786b8ebd))
* **mainapp:** guard against stale sheet selection in upload modal ([e80a6c4](https://github.com/souslesens/souslesensVocables/commit/e80a6c4ad30caf8e529aeb8253d395d2b7135633))
* **mainapp:** handle corrupt workbook and unselected sheet table errors ([2f7fa7d](https://github.com/souslesens/souslesensVocables/commit/2f7fa7d460dcc15a0d0fd9b1115a1ad28564000c))
* **mapping-modeler:** the implicit model drawn in a given div shows up on a large mapping ([cc2cc3a](https://github.com/souslesens/souslesensVocables/commit/cc2cc3a6381d6d117e23a7ec54a11b9cc6ff87ed))

## [3.19.0](https://github.com/souslesens/souslesensVocables/compare/3.18.0...3.19.0) (2026-11-27)


### Features

* **ai:** the ontology model text can be compacted, without anonymous nodes, with grouped restrictions, cut definitions and a depth limit ([a5e8975](https://github.com/souslesens/souslesensVocables/commit/a5e89754a31fcfb34e921bda1b1a6ef8ff48342b))
* **ai:** upperOntologyModel.js and the annotations query of enrichedOntologyModel.js, copied as OK/2026_11_14 has them at bdfa41089 ([61e8dd4](https://github.com/souslesens/souslesensVocables/commit/61e8dd4b1d247c9a0ad63081110e0853c1566112))
* **api:** add local CSV-to-database route as Python API fallback ([604856e](https://github.com/souslesens/souslesensVocables/commit/604856edadf679ff3ea9bcc11af2a7e9bb01568a))
* **api:** GET /ontologyModels/enriched returns the ontology model with its restrictions, axioms, definitions and examples ([1e6f237](https://github.com/souslesens/souslesensVocables/commit/1e6f2378445060c19f53ed669c80c90bb51e5763))
* **containers:** Add selected node to container adds every node selected on the whiteboard ([58cd55a](https://github.com/souslesens/souslesensVocables/commit/58cd55abda551054a90031377bc67ef9320f1d5d))
* **containers:** the top containers hang under a root node of the tree, no longer under a root container written in the graph ([ef873c5](https://github.com/souslesens/souslesensVocables/commit/ef873c55fda11b47da033d388a73ea35da0dd9a9))
* **containers:** the tree root node is labelled rootContainer ([c6218a0](https://github.com/souslesens/souslesensVocables/commit/c6218a0622bb7b1cc84b7dc1850ff8765f72a377))
* **download-graph-modal:** explain that imports must be included to open the graph in Protégé ([90a1cc8](https://github.com/souslesens/souslesensVocables/commit/90a1cc825afb431200a02548e9e52d2848fa9cb2))
* **graph-management:** the Delete button is labelled Clear ([51f100e](https://github.com/souslesens/souslesensVocables/commit/51f100ebdf892643ce06578b7bc615ab2e05fc6d))
* **indexation:** the bot lists the default predicates in its first choice ([5652b77](https://github.com/souslesens/souslesensVocables/commit/5652b77214160ef2f62b63ad856c899f16fc2d97))
* **lineage:** a source can be versioned in a git repository, as tags and branches pushed with the user's token ([0260ef5](https://github.com/souslesens/souslesensVocables/commit/0260ef5c07fd9ba49cdd279c48797efb4ea687df))
* **lineage:** a version must follow Semantic Versioning and be higher than the last one ([7b725c6](https://github.com/souslesens/souslesensVocables/commit/7b725c60f665fc924621594b140d3130be228b7d))
* **lineage:** a version writes its description in the commit and in a CHANGELOG.md of the source folder ([c43c730](https://github.com/souslesens/souslesensVocables/commit/c43c730d0ead8663365d75e01a5de71050461b4c))
* **lineage:** Refresh indexes no longer asks for a confirmation ([9225b35](https://github.com/souslesens/souslesensVocables/commit/9225b35db8ef94b6260eec02905281b87fe5935e))
* **lineage:** the changelog entry of a version has its time and links to the tag and to the changes since the previous version ([c04025e](https://github.com/souslesens/souslesensVocables/commit/c04025e9523161ea5efefc95132ef337d1ddbb8f))
* **lineage:** the changelog heading of a version links to its tag ([b4dc2ba](https://github.com/souslesens/souslesensVocables/commit/b4dc2ba0fd8bc4133733ffb00752b08f89cd4aa2))
* **lineage:** the Selection dialog checks the nodes selected on the whiteboard ([aaedf5a](https://github.com/souslesens/souslesensVocables/commit/aaedf5a931556735f1509cb0b258108091d8368f))
* **llm:** a codex provider runs the callers' models on Codex through the developer's ChatGPT login ([bf6f6e1](https://github.com/souslesens/souslesensVocables/commit/bf6f6e1a7a04137d4fc61d4875748235ff5f3cd4))
* **llm:** a local claudeCode provider answers through the claude -p CLI ([664c15e](https://github.com/souslesens/souslesensVocables/commit/664c15e4671df706b8ee2fcc695c7b97f2e72ca5))
* **llm:** openai/gpt-6.1-terra runs on sonnet with claudeCode and on gpt-6.1-terra with codex ([df27b52](https://github.com/souslesens/souslesensVocables/commit/df27b52331c293372c75b7904c02e6541426c41d))
* **llm:** the Claude Code adapter streams the answer and the reasoning ([c92337e](https://github.com/souslesens/souslesensVocables/commit/c92337e76da0b9b580a79e5b03493f875773d803))
* **llm:** the claudeCode adapter takes an abortSignal that stops claude -p at once ([b65e6d0](https://github.com/souslesens/souslesensVocables/commit/b65e6d0114cdfdfe5f6d3c7126e5d063fcf7b15f))
* **llm:** the claudeCode provider runs the OpenRouter models of the callers on their Claude equivalent ([14da2b0](https://github.com/souslesens/souslesensVocables/commit/14da2b05ad7b97cfca478c2e83dd6bacde96be58))
* **llm:** the claudeCode provider takes the path of the claude CLI, for Windows where spawn cannot run claude.cmd ([ca927d6](https://github.com/souslesens/souslesensVocables/commit/ca927d6493c0e0bb337526891edf19bee5fb4b52))
* **mainapp:** add CSV upload to a database from the ConfigEditor ([5c0c51a](https://github.com/souslesens/souslesensVocables/commit/5c0c51a0bc33024e675bffb43516ebb0d54ece51))
* **mainapp:** support Excel upload and prefill table name in CSV modal ([c18ed06](https://github.com/souslesens/souslesensVocables/commit/c18ed061a5d7b63680717f0d332b25f3b6df043d))
* **metadata:** the AI writes the description of a source that has none, from its ontology model ([ff5de4c](https://github.com/souslesens/souslesensVocables/commit/ff5de4c7837938186145229370dc4b8dfb5f8ec3))
* **ontology:** the classes of the enriched ontology model carry their parents in the Lineage tree ([9e487c8](https://github.com/souslesens/souslesensVocables/commit/9e487c8001c4417e5c9ba0cd462204bc8d1c073b))


### Bug Fixes

* **containers:** a new container keeps its label and its Container type in the tree ([b95dc15](https://github.com/souslesens/souslesensVocables/commit/b95dc156f3c7c3b8cbc3c58acbfc81a7b433ec41))
* **containers:** the search tree shows the top containers matching the term ([df648ec](https://github.com/souslesens/souslesensVocables/commit/df648ec88b95f8a7d2f724627ea6fd9d8692f1fe))
* **indexation:** a class is indexed when it has a label among the default or chosen predicates, not only rdfs:label ([d4bbac7](https://github.com/souslesens/souslesensVocables/commit/d4bbac7c15250ff95b45062e9e400e7b02860531))
* **indexation:** a class with no label is indexed under the name of its URI, as a last resort ([faa27de](https://github.com/souslesens/souslesensVocables/commit/faa27de1c6b0d9082b15b8f937bc9089a2600543))
* **lineage:** a new restriction id always holds a letter, so it is never written as a real blank node ([48b119c](https://github.com/souslesens/souslesensVocables/commit/48b119c63baf93e142ac0ee601ceb1eaaed05b3e))
* **lineage:** beyond 1000 restrictions the first 1000 are drawn instead of none ([adecead](https://github.com/souslesens/souslesensVocables/commit/adecead72895c2d9d76dd56f4980a1ece775cdaa))
* **lineage:** only an administrator or the owner of a source can version it ([5df09b7](https://github.com/souslesens/souslesensVocables/commit/5df09b7477ddbe6b35506ee631fb74b092b7b99c))
* **lineage:** the predicates graph keeps 1000 results, as its alert says, instead of 3000 ([f5375d9](https://github.com/souslesens/souslesensVocables/commit/f5375d96e3b6c4bfe9c60c3c6b4ff516d8ef1d00))
* **lineage:** the Relations bot draws only the restrictions of the chosen property ([fae0857](https://github.com/souslesens/souslesensVocables/commit/fae0857c4a476b2a9774097d2a7d35b0913f611c))
* **lineage:** the source file of a version no longer carries the user and password of its SPARQL server ([e2f48cc](https://github.com/souslesens/souslesensVocables/commit/e2f48ccc8d28240780370feb36228fdd7fbf60da))
* **lineage:** Ungroup removes the group node from the selection, Children and Parents no longer run on a removed node ([62ee5d4](https://github.com/souslesens/souslesensVocables/commit/62ee5d439fed2194efb4612c4318d352b652975f))
* **llm:** claude -p dying without a reason gives an explicit error, an odd output line no longer crashes the server ([b0b6dd6](https://github.com/souslesens/souslesensVocables/commit/b0b6dd620eaff268daa132b08f94b29d21dbe8fc))
* **mappingModeler:** a click on the graph closes the context menu of a node ([8e9931f](https://github.com/souslesens/souslesensVocables/commit/8e9931f0e0d275192f951f351f24eeed31c9e205))
* **ontology:** the axioms of the upper ontologies name their terms by label, the imported ones included ([4ac9da8](https://github.com/souslesens/souslesensVocables/commit/4ac9da88144ec31e41ac9d5ac4973f3c69d8db18))
* **ontology:** the definitions of the 2026 IOF releases are read as definitions ([47569b7](https://github.com/souslesens/souslesensVocables/commit/47569b78a13f7921cd3a05b7a970cac68099d0a1))
* **predicates:** a property with an rdfs:Resource range or no range gets a text field that also takes a URI ([7590ef3](https://github.com/souslesens/souslesensVocables/commit/7590ef36aa33b36d70ecfc7112ef67e0d62f894e))
* **restriction:** a cardinality restriction id always holds a letter, so it is never written as a real blank node ([3308d26](https://github.com/souslesens/souslesensVocables/commit/3308d26eedd48e1dd44538afb585009d8f249fe3))

## [3.18.0](https://github.com/souslesens/souslesensVocables/compare/3.17.0...3.18.0) (2026-11-09)


### ⚠ BREAKING CHANGES

* **api:** `GET /api/v1/kg/model` is replaced by `GET /api/v1/databases/model`.

### Features

* **config-editor:** move plugin configuration into the repository modal ([083befe](https://github.com/souslesens/souslesensVocables/commit/083befe06296f18d3b4851f7e5881f52cebe70f0))
* **graph:** a shift click on a selected node deselects it ([c0f4c35](https://github.com/souslesens/souslesensVocables/commit/c0f4c353fff0a7491e8d6a55c98dcb247eb6914e))
* **lineage:** the selection is cleared at the end of the actions that use it ([11c29fe](https://github.com/souslesens/souslesensVocables/commit/11c29fecfdb9d6a5e5d4b9c9ad1b26b20ca68a4f))
* **lineage:** the whiteboard buttons and the lateral panel work in tools other than Lineage ([5eff8fc](https://github.com/souslesens/souslesensVocables/commit/5eff8fccd7edc081f44dc6b7085991464ab08e84))
* **plugins:** a plugin declares its tool params in its code, over pluginsConfig.json ([d38e6e3](https://github.com/souslesens/souslesensVocables/commit/d38e6e3821a9cdee25a9858f2275cda65911592a))
* **plugins:** derive plugin names from a repository ([dc36b1d](https://github.com/souslesens/souslesensVocables/commit/dc36b1df3a965d9d78acba6e3e5d36a43005623d))
* **source-selector:** a tool can offer a new source, created by the OntoCreator bot and opened in that tool ([452ba77](https://github.com/souslesens/souslesensVocables/commit/452ba77f02845a849fbe3f116e935a08494633f5))
* **sql-extractor:** each filter shows its SQL condition on the real column next to its property ([9ecf708](https://github.com/souslesens/souslesensVocables/commit/9ecf70885dbd722c85dfbd6c0839b13ead9ea6d7))
* **sql-extractor:** the classes of a mapping not written to the MappingModeler file can be drawn ([3c48d28](https://github.com/souslesens/souslesensVocables/commit/3c48d28897a1a4c3ded7d83a3f587c19fe0c174b))


### Bug Fixes

* **admin:** restrictAdmin lets a source creator in on the source routes only, read from the path ([305d8b6](https://github.com/souslesens/souslesensVocables/commit/305d8b6adab1d4e789115a8d5e155070f448f35a))
* **ask:** repair the ask routes ([347c8e3](https://github.com/souslesens/souslesensVocables/commit/347c8e3933627e3e4d02a2d359e19ee6d6df4847))
* **axioms:** anonymous inverse properties and restriction targets are resolved, the extraction runs server side ([ee27edf](https://github.com/souslesens/souslesensVocables/commit/ee27edfcc9c5830c935636331d6a94805dd9bd8b))
* **databases:** the tables of a Postgres database are read in the public schema whatever its search_path ([a77c2a8](https://github.com/souslesens/souslesensVocables/commit/a77c2a8bcf75a594a5abec3a5e55f086715d7c39))
* **lineage:** datatype properties are drawn for the selected class nodes, not the top concepts ([b824976](https://github.com/souslesens/souslesensVocables/commit/b824976735f632bd6c5835ade0df6a844cb0ee4c))
* **lineage:** the Draw Axioms menu entry is spelled right ([17de2de](https://github.com/souslesens/souslesensVocables/commit/17de2de845ba28c101a936bdfbfeab34f4477a61))
* **lineage:** the vertical and horizontal views walk subClassOf down to the children ([4f57caf](https://github.com/souslesens/souslesensVocables/commit/4f57caffa4ee8951e29ee35e3a6969d198c2db1d))
* **mapping-modeler:** a deleted class is removed from its own source and from the Classes tree ([009da65](https://github.com/souslesens/souslesensVocables/commit/009da65b6acc16b3fea900cd818d8b72c1fe9a17))
* **mapping-modeler:** reloading a mapping keeps the current data source ([336d5df](https://github.com/souslesens/souslesensVocables/commit/336d5df90c298d8ddb9190e24af9b642b0469b67))
* **mapping-modeler:** the node infos of a superclass drawn from a query open on the current source ([b345a5d](https://github.com/souslesens/souslesensVocables/commit/b345a5df1152feca7cadf3da52616b7d50b069da))
* **mappingModeler:** Node Infos opens on a class of the graph ([6125b1f](https://github.com/souslesens/souslesensVocables/commit/6125b1fd702028ffd981447054665428f20fb142))
* **ui:** jsTree text, arrows and filter icons stay readable in a dark theme ([86f7d72](https://github.com/souslesens/souslesensVocables/commit/86f7d7260f85bed27022e9bda8472b5a8971344f))


* **api:** move the KG database model route to the databases API ([ca4a134](https://github.com/souslesens/souslesensVocables/commit/ca4a1341b23e523d604c9c90d5f710b50a3ef077))

## [3.17.0](https://github.com/souslesens/souslesensVocables/compare/3.16.0...3.17.0) (2026-10-22)


### Features

* **lineage:** Children expands every whiteboard node and offers a predicate menu ([c111583](https://github.com/souslesens/souslesensVocables/commit/c1115835f4ab2ce38d8a32f630c851ba6044eb7c))
* **lineage:** Relations, Children and Parents apply to the selected nodes when a selection exists ([d7feca1](https://github.com/souslesens/souslesensVocables/commit/d7feca1781a4bf620dd48be692abfa90358b6d17))
* **lineage:** the Axioms button draws the axioms of the selected or all whiteboard nodes ([ea105a0](https://github.com/souslesens/souslesensVocables/commit/ea105a098bc65e4cb0fe4ada094c505c34dc8b62))
* **lineage:** the Reasoner dialog runs the SPARQL rules of bin/reasoner instead of jowl ([2253fec](https://github.com/souslesens/souslesensVocables/commit/2253fec669b9c46a7ea96f06cfdaee8af135f88f))
* **mappingsToSql:** Claude Fauconnet integration ([d3cbc6b](https://github.com/souslesens/souslesensVocables/commit/d3cbc6b37ff0bd2b70d24c95245c75e3defc824c))
* **mappingsToSql:** instances typed by generated subclasses take the parent class, their subclass becomes a class property ([3352361](https://github.com/souslesens/souslesensVocables/commit/3352361820bbcd83d39393a6b0d38e2f6cfbbcc5))
* **mappingsToSql:** tables are joined only on a class of the selected path ([30253a8](https://github.com/souslesens/souslesensVocables/commit/30253a83c5d3a880dafc16d354bbdd9dc4becb6e))
* **sql-extractor:** a result over 10000 rows offers a CSV export of every row or the display of the first ones ([674f221](https://github.com/souslesens/souslesensVocables/commit/674f221e7b510a8e404c999235cceeb0f27105e5))
* **sql-extractor:** a right click on a class removes it from the path, with what it cuts off ([c7a3ef5](https://github.com/souslesens/souslesensVocables/commit/c7a3ef5693c6203767cff47d8359f48fb5fdf30e))
* **sql-extractor:** a right click on a datatype property opens the filter bot on it ([53e08ec](https://github.com/souslesens/souslesensVocables/commit/53e08ec732f4bb525d3db8d7e809f27092a292d4))
* **sql-extractor:** path recording starts with the panel, the start recording button is gone ([bfa195f](https://github.com/souslesens/souslesensVocables/commit/bfa195f2afed720d091d8716b628b42141a9a477))
* **sql-extractor:** the get SQL dialog has a button to copy the query ([e20bf9c](https://github.com/souslesens/souslesensVocables/commit/e20bf9cbed8a7dc7622e56f4651c18e479a960b1))
* **sql-extractor:** the large result bot offers a sample of a chosen size ([0ea3fd4](https://github.com/souslesens/souslesensVocables/commit/0ea3fd48168636ca71f4b27d4374778de00cd2ac))
* **sql-extractor:** the path tree has a root that checks every class and property at once ([d5d3fd7](https://github.com/souslesens/souslesensVocables/commit/d5d3fd7d5d256559522b132a1b31aea6535ad234))
* **sqlDataExtractor:** clearAll takes the source to redraw ([c05cdc8](https://github.com/souslesens/souslesensVocables/commit/c05cdc8f60ab44477ef84fecfe597363115426f3))
* **sqlDataExtractor:** run the generated SQL, filter it with the KGquery filter bot, typed and picked dates ([dfb93ed](https://github.com/souslesens/souslesensVocables/commit/dfb93ed2e9c735fe5b1e7e6b62fa0a6276f862da))
* **sqlDataExtractor:** the path between clicked classes is found and highlighted as in KGquery ([8c9ab29](https://github.com/souslesens/souslesensVocables/commit/8c9ab2952d11b0ff2cdad8d49d8682d18170a94d))


### Bug Fixes

* **api:** correct shaclValidate apiDoc contract and test formatting ([58dd601](https://github.com/souslesens/souslesensVocables/commit/58dd601f410297c5c4338a31b5ba412d17ec2de9))
* **api:** harden shaclValidate route with validation and async handling ([7a6719c](https://github.com/souslesens/souslesensVocables/commit/7a6719ccba56798374f5cf0f239323a8d0673f98))
* **auth:** le logout auth0 renvoie l'utilisateur sur souslesens ([9a20e16](https://github.com/souslesens/souslesensVocables/commit/9a20e16ece0304034a9c80694514dd4a6b87a42a))
* **elasticsearch:** the indexsource route indexes once, under the sole right check that works ([9e7c4be](https://github.com/souslesens/souslesensVocables/commit/9e7c4be10f9c151d45598cd71d1ce30cd1e62d37))
* **KGbuilder:** isPredicate on a mapping edge generates a predicate instead of a restriction ([a619776](https://github.com/souslesens/souslesensVocables/commit/a6197763a3d0d916834532544079364eff94aa13))
* **KGbuilder:** relationType Predicate replaces isPredicate on a mapping edge ([340cdd9](https://github.com/souslesens/souslesensVocables/commit/340cdd93bb20c67204c83aad3664e64fdb0e49c7))
* **legend:** the legend button no longer shows above the dialogs ([7e26dcf](https://github.com/souslesens/souslesensVocables/commit/7e26dcf3ab2034f2e956a46e3ef0a11976030c74))
* **lineage_whiteboard:** typo in checkbox node selection message ([bbb5a9d](https://github.com/souslesens/souslesensVocables/commit/bbb5a9d78e69c676bd6cffc866bcdac7e3936bf8))
* **lineage:** node colors use the main source scope, not the active source ([0cbd63b](https://github.com/souslesens/souslesensVocables/commit/0cbd63b3cdb6f7b851f1ea7999c9027d2a55fcb0))
* **lineage:** the Axioms button lists classes with a subClassOf, equivalentClass or disjointWith axiom ([13159a8](https://github.com/souslesens/souslesensVocables/commit/13159a8a353fb056809b6611e5930fe989c5b477))
* **lineage:** the classes tab no longer lists object properties ([e2070e2](https://github.com/souslesens/souslesensVocables/commit/e2070e26abf3db35b3bad1c79225482d510c82e4))
* **lineage:** the Whiteboard section no longer shows the Clear all trash button ([5cba818](https://github.com/souslesens/souslesensVocables/commit/5cba8183c28e90589682d7c09caaee418ec88c95))
* **mappingModeler:** changing the datasource or the source resets the current table ([72409df](https://github.com/souslesens/souslesensVocables/commit/72409dfe5523e9225058b8f29ab2187f7d8d80a2))
* **mappingModeler:** propose restrictions inherited between subclasses in the Relations tab, grouped by source ([4ed1c10](https://github.com/souslesens/souslesensVocables/commit/4ed1c10bc10ebbf15a079a49ce5952f5e450ffcb))
* **mappingModeler:** saveVisjsGraph takes back its callback-only signature ([1cbe1b4](https://github.com/souslesens/souslesensVocables/commit/1cbe1b4f072d24d2357256359d15b09ebe5e1a13))
* **ontocreator:** reuse OntoCreator after deleting a source, without reloading the page ([32d1038](https://github.com/souslesens/souslesensVocables/commit/32d1038535fd238ecd43c0aa49cb22fa473116b3))
* **ontologyModels:** a class without a named parent also takes the single named class of the intersection it is equivalent to ([24bca3c](https://github.com/souslesens/souslesensVocables/commit/24bca3cf86baa4cb3d74f9ac962df1b0e55465a8))
* **ontologyModels:** a class without a named parent takes the single named class of its intersection superClass ([250fc8b](https://github.com/souslesens/souslesensVocables/commit/250fc8b8d23ae7d1ec566b4e747f4bb779191a57))
* **ontologyModels:** sources above the max classes search their classes and ancestors in the search index ([0730534](https://github.com/souslesens/souslesensVocables/commit/07305341c46742ba03b3e8766fbf97c8b53330c4))
* **reasoner:** a failing or slow rule is reported instead of failing the whole run ([db4bc32](https://github.com/souslesens/souslesensVocables/commit/db4bc32aab2540ed137506e167f5806a83881034))
* **search:** a failing source no longer abandons the next ones nor the model cache refresh ([22520b9](https://github.com/souslesens/souslesensVocables/commit/22520b9209d0111150c34e2ccbc933f91a5902f4))
* **search:** a full index refresh recreates the index first, so a source without classes no longer keeps a stale one ([7e81cf1](https://github.com/souslesens/souslesensVocables/commit/7e81cf1748003a491f03a1df796b59192f1ddca1))
* **search:** the imports refresh follows an explicit option, not a checkbox of the admin tool ([5af868d](https://github.com/souslesens/souslesensVocables/commit/5af868d6c1746f85b08be6fcb672fa2880e6d82a))
* **shacl:** parse SHACL shapes in memory instead of temp files ([a95f9d1](https://github.com/souslesens/souslesensVocables/commit/a95f9d11216464e95ae19cd2191bd8583bba5c90))
* **sources:** a subgroup can no longer be named like a source, the migration renames the existing ones ([11bad94](https://github.com/souslesens/souslesensVocables/commit/11bad94ef89eb4e4860d06db65fdb229ead81f05))
* **sparql_OWL:** main classes no longer list anonymous classes stored as _: IRIs ([9285812](https://github.com/souslesens/souslesensVocables/commit/9285812c7c2ad504979081fa691db40d6f7d26fb))
* **sql-extractor:** a text column joined on another type compares the text of the other side, types read once per source ([14583c3](https://github.com/souslesens/souslesensVocables/commit/14583c3411a53efe896cbd8a9ea75b8970d3f8f1))
* **sql-extractor:** each datatype property is read and filtered on a single column, taken from the path tables or joined apart ([829ae41](https://github.com/souslesens/souslesensVocables/commit/829ae4120b98991808bc61bcd5d346bf436b4c83))
* **sql-extractor:** every datatype property of adventureworks runs and filters, dates compared by day ([8429845](https://github.com/souslesens/souslesensVocables/commit/84298459825e776cdf1916d7c615e08eeac98308))
* **sql-extractor:** every postgres type sorts, filters and lists whatever the mapping range says, dates shown by their column type ([b6db6ea](https://github.com/souslesens/souslesensVocables/commit/b6db6ea6e6377d584060f50a4c83ceadfc64880c))
* **sql-extractor:** one column per value of a class, a property on the class column read on the path without LEFT JOIN ([922f28a](https://github.com/souslesens/souslesensVocables/commit/922f28a0768dad1450d57bc41a48f3e4c8560b18))
* **sql-extractor:** the query selects distinct rows, sorted on its selected columns, xml read as text ([b75d2af](https://github.com/souslesens/souslesensVocables/commit/b75d2af968d3045684fe42ffb83cee49873d2ced))
* **taxonomy:** a class with no rdfs:subClassOf is indexed under the single named class of the intersection it is equivalent to ([f1d77f1](https://github.com/souslesens/souslesensVocables/commit/f1d77f13e9dc58787ba8f37f3149b9eb85601dd1))
* **taxonomy:** blank node parents are no longer counted, classes with no rdfs:subClassOf are indexed as roots ([cc6205c](https://github.com/souslesens/souslesensVocables/commit/cc6205ce782edd7c795a714c815b784f9f8f29a9))

## [3.16.0](https://github.com/souslesens/souslesensVocables/compare/3.15.0...3.16.0) (2026-10-06)


### Features

* **ask:** describe a class from its URI with sls_uri_infos ([6d6df8a](https://github.com/souslesens/souslesensVocables/commit/6d6df8aedcf4e0e894eb97ab1f5194074ad88c72))
* **createSLSVsource_bot:** merge upload from file and URL into one choice ([8d43aab](https://github.com/souslesens/souslesensVocables/commit/8d43aabd205ba9ffe0f2b5863107ad5871d7e861))
* **docs:** architecture schema ([4f07d49](https://github.com/souslesens/souslesensVocables/commit/4f07d49420bfb755c412e8e3b66b3fde5bd8c5ae))
* **lineage:** open the graph popup menu with a long press on touch screens ([5bc7b40](https://github.com/souslesens/souslesensVocables/commit/5bc7b40734c8a3005e2236ef000ee39cd8b0c896))
* **mcp:** search every readable index when indexes is omitted ([191b69e](https://github.com/souslesens/souslesensVocables/commit/191b69e4c3ea0bab8c943d4f0df28d58a41d97d5))
* **sources:** write the default topClassFilter at creation when left empty ([8de0ec6](https://github.com/souslesens/souslesensVocables/commit/8de0ec6300a15686ce7ba46f3c606d09fdaa2e6f))
* **UI:** keep only the tool and source selectors in the phone header ([f646eba](https://github.com/souslesens/souslesensVocables/commit/f646ebaab3e23c95722ec082160291ec7516e906))
* **userSettings:** publish an owned source into a group with readwrite rights ([a222bca](https://github.com/souslesens/souslesensVocables/commit/a222bca6a44891f4cbe2e90bfe25fd01254bc049))


### Bug Fixes

* **ask:** expose and correct claude's modifications ([e22ea3d](https://github.com/souslesens/souslesensVocables/commit/e22ea3d723d3b664c128317d7fbd8b318a92ba51))
* **ask:** find untyped ontology nodes and pick descriptions deterministically ([ae1ca2c](https://github.com/souslesens/souslesensVocables/commit/ae1ca2c4aba011d76e668009bddfff3b202a47cd))
* **createSLSVsource:** validate source name and graphUri like the ConfigEditor form ([d74ea76](https://github.com/souslesens/souslesensVocables/commit/d74ea76fad1aa2515cd0addc4a5da85f652fcbc3))
* **KGquery_graph:** keep dragged node positions in the cached model after saving ([6c788d0](https://github.com/souslesens/souslesensVocables/commit/6c788d09bf7e81cb8c22d2b9c565e0a7b3b8e3fe))
* **lineage_sources:** let the owner refresh indexes and ontology model of a read-only source ([2e2c445](https://github.com/souslesens/souslesensVocables/commit/2e2c445adae96aed514fd1baca199f4abf0c7196))
* **lineage:** let admins refresh indexes and ontology model of read-only sources ([6eb9c60](https://github.com/souslesens/souslesensVocables/commit/6eb9c60f8f2011db671bf6b1128d7875ca27e4ea))
* **lineage:** show the Edit source button to admins on read-only sources ([54b9b35](https://github.com/souslesens/souslesensVocables/commit/54b9b351762a5ec026a79144ea6d7fe229179160))
* **mappingModeler:** keep every source in the Class tree while ontology models reload ([5b52fc5](https://github.com/souslesens/souslesensVocables/commit/5b52fc574d3789fd002902fb679a134f2557da50))
* **mappingModeler:** keep the suggestions tree open while filtering classes ([9074404](https://github.com/souslesens/souslesensVocables/commit/907440431bfc8799a14f46bcf794717920335f6a))
* **mappingModeler:** show sample data from the clicked node ([679b838](https://github.com/souslesens/souslesensVocables/commit/679b838189126d7f18b33731a4d7c5168074fbd9))
* **metadata:** keep the graph node typed owl:Ontology after metadata edits ([add6e9b](https://github.com/souslesens/souslesensVocables/commit/add6e9beb6cbb2910581db9f304a73ad853fff8e))
* **searchUtil:** refresh ontology model cache after a full reindex ([899b479](https://github.com/souslesens/souslesensVocables/commit/899b479167fd515d690c3d0a20efca3be51aa084))
* **sparql_OWL:** limit the ancestors sub-select so Virtuoso keeps the class as entry point ([10b9f74](https://github.com/souslesens/souslesensVocables/commit/10b9f74164ea94797485afdbac49c45dd9c5d477))
* **userSettings:** use the mirrored reply arrow for the publish action ([349a8ad](https://github.com/souslesens/souslesensVocables/commit/349a8ade369d5740d8a738046db62fb65511cce9))
* **userSettings:** use the share icon for the publish action ([899734a](https://github.com/souslesens/souslesensVocables/commit/899734ac0a22484d4aa6fa430a9256a4b3ad921a))
* **users:** keep tokens and passwords across account edits, fix OntoCreator upload rights ([abbb757](https://github.com/souslesens/souslesensVocables/commit/abbb75750acd6eee847aff82ccda860014d84592))
* **shaclValidate:** harden the route with input validation and async error handling, remove the GET stub

## [3.15.0](https://github.com/souslesens/souslesensVocables/compare/3.14.1...3.15.0) (2026-09-25)


### Features

* add virtuoso_sparql_load and virtuoso_sparql_pending_queries metrics ([dcefe05](https://github.com/souslesens/souslesensVocables/commit/dcefe058542f1e5a9df2411334c1d870053ba44c))
* **ai:** run one LLM turn with tool calling, for a browser-side agent loop ([300e1a8](https://github.com/souslesens/souslesensVocables/commit/300e1a8fbe22aaf6defe9938f6327b2922aa6563))
* **config:** add virtuoso load protection settings to ConfigEditor ([f4b08f8](https://github.com/souslesens/souslesensVocables/commit/f4b08f863e44a6ad602985293d671445e178d94f))
* **configEditor:** rename profile sharing option and clarify help ([18aacc9](https://github.com/souslesens/souslesensVocables/commit/18aacc95076a7fe7d3e2dedc68dd253dc8a44003))
* **lineage:** datatype property graph node ([fd31ca6](https://github.com/souslesens/souslesensVocables/commit/fd31ca63a50f306500e7c291b2979e7d4b361ca2))
* **lineage:** dock the sls-chatbot plugin in the lateral panel ([e8c8edc](https://github.com/souslesens/souslesensVocables/commit/e8c8edcb31867ef142c003c7cc8682c660894c75))
* **mcp:** answer "which sources contain this term" with one aggregation ([d684563](https://github.com/souslesens/souslesensVocables/commit/d684563e4798a7be1b0ebc0eed2a4e735be337b9))
* **mcp:** erreur gestion on ask ([0f441c6](https://github.com/souslesens/souslesensVocables/commit/0f441c6b92382b22ad86409afc97ae45ac75e9a4))
* **mcp:** exposse ask ([be257ac](https://github.com/souslesens/souslesensVocables/commit/be257ac264f6b12085c35678afdbd1e90e35c4a2))
* **mcp:** let the SLS page speak MCP from the browser ([b7d9ed3](https://github.com/souslesens/souslesensVocables/commit/b7d9ed3bd937ad886ce7fc8a6cf7e658b6e2dbf1))
* **mcp:** make truncation actionable instead of a dead end ([5810fc2](https://github.com/souslesens/souslesensVocables/commit/5810fc243ef416d92a6fbc436a03d1714ef742e7))
* **mcp:** promote four query functions to first-class tools ([719956a](https://github.com/souslesens/souslesensVocables/commit/719956a1a48db1d296c9af26682c3aaeba450d41))
* **mcp:** read oversized documents from the inside with _select and _grep ([7d8d593](https://github.com/souslesens/souslesensVocables/commit/7d8d59372e2de57300b11c9b4c4f3564a79388b8))
* **mcp:** read-only MCP server whose catalog is derived from the code ([d62b8c4](https://github.com/souslesens/souslesensVocables/commit/d62b8c405c2cc7c0450bb130033ab29b8a77dad8))
* **mcp:** report row ceiling and truncation notices for SPARQL and Elastic tools ([9fda151](https://github.com/souslesens/souslesensVocables/commit/9fda151d8449e7e85e1143a977517541d05a4d7f))
* **mcp:** required params ask ([efa67e0](https://github.com/souslesens/souslesensVocables/commit/efa67e088c0d3d68f9b3d3932a6c64e76f12ded2))
* **mcp:** server instructions, source cards, and metadata kept through flattening ([fdaa9e0](https://github.com/souslesens/souslesensVocables/commit/fdaa9e043079817a058593cd520682777c94db2f))
* **mcp:** SPARQL select tool, result store and paged reads ([b68fe37](https://github.com/souslesens/souslesensVocables/commit/b68fe37b8c784419bfac53ed4fd5bd4ec2d826b1))
* **mcp:** validate x-mcp declarations and cap concurrency towards SLS ([565eee0](https://github.com/souslesens/souslesensVocables/commit/565eee05fd47ae2e224c54b8e9d3fdb5513ed028))
* **metrics:** add restrictVirtuosoLoad middleware to monitor Virtuoso server load ([a211857](https://github.com/souslesens/souslesensVocables/commit/a2118572819b33aa960c89675d3218110160921a))
* **profiles:** add access control CSV export ([cd96969](https://github.com/souslesens/souslesensVocables/commit/cd96969f986f384299d171b627f6578ab7117366))
* **profiles:** add per-profile Virtuoso load threshold for restrictVirtuosoLoad ([9a7a67e](https://github.com/souslesens/souslesensVocables/commit/9a7a67e8064fc7bd134e06fe0b7e8f78b6db29ef))
* **profiles:** rename shared users toggle to users visibility ([db916bd](https://github.com/souslesens/souslesensVocables/commit/db916bddd823d66d84f705bc92630d331dc62e1e))
* **quotas:** cap the triples and the user data entries a user may hold ([4de25cb](https://github.com/souslesens/souslesensVocables/commit/4de25cb7b56e0968b2e088d082324f4d1f49dada))
* **userQuotas:** reword the sources row and reorder the quota table ([a1863d3](https://github.com/souslesens/souslesensVocables/commit/a1863d3336ad909537b8c788d946e76a28210fdd))


### Bug Fixes

* **ai:** make llm.<provider>.maxTokens the only authority on one turn's output ([a44b2d0](https://github.com/souslesens/souslesensVocables/commit/a44b2d0d25fcfb5d17e721d4211de725d19076c0))
* **ai:** put the completion route behind admin, like the other LLM routes ([ef35742](https://github.com/souslesens/souslesensVocables/commit/ef357428abf2c8d38aabdf8d7eeeb82c095018ba))
* **ask:** expose and correct claude's modifications ([1923d98](https://github.com/souslesens/souslesensVocables/commit/1923d98fd493b033aed4c349a2dbcc35c753e86e))
* **configEditor:** allow null dataSource in source schema validation ([8380389](https://github.com/souslesens/souslesensVocables/commit/8380389958f5f88df675291fe2bd5729dff4dfab))
* **deps:** pin zod to 3.25.30 so react-zorm typings stop exploding ([e17cbc5](https://github.com/souslesens/souslesensVocables/commit/e17cbc54a87b9f9dcbc3458a66cf9a99eb5588ae))
* **lineage:** preserve per-row source and signal axioms draw completion ([0cf2427](https://github.com/souslesens/souslesensVocables/commit/0cf242761ada542c54af4771cd8dc2eadc4aab01))
* **mainapp:** bundle a single copy of zod ([0827ae8](https://github.com/souslesens/souslesensVocables/commit/0827ae8205dfca3f8baeaf49f8bf5044c5c5c2d4))
* **mainapp:** say when no database is reachable instead of an empty selector ([5b1e91e](https://github.com/souslesens/souslesensVocables/commit/5b1e91e0339337cfea69e9c06df74770780b05cc))
* **mappingModeler:** refuse read only sources with an alert ([22174a7](https://github.com/souslesens/souslesensVocables/commit/22174a754c080c7f8550581f60c178bc51660305))
* **mcp:** count every word of a phrase, not any of them ([4abc5af](https://github.com/souslesens/souslesensVocables/commit/4abc5af2a91c09ba48928d06b944fa4d9c3623d3))
* **mcp:** dedupe OWL/generic query functions, hide promoted ones from discovery ([188983c](https://github.com/souslesens/souslesensVocables/commit/188983ce8415cb4f8f08e68b3b82cc33c65259db))
* **mcp:** elastic mcp dedup ([1976f69](https://github.com/souslesens/souslesensVocables/commit/1976f69b8e7cf956df9066b75c311f0925745995))
* **mcp:** elastic mcp params and dedup + basic prefixes on select ([0333017](https://github.com/souslesens/souslesensVocables/commit/03330174f5112387a1710f618e74c0a3c70fc53c))
* **mcp:** keep fixing the anomalies found in the MCP audit ([d8c061d](https://github.com/souslesens/souslesensVocables/commit/d8c061db4dff6c7eeccd8976d656fe4ac2aff7bc))
* **mcp:** mcp some reverts + use only sourceLabel on MCP + elegates comment ([9dd97dd](https://github.com/souslesens/souslesensVocables/commit/9dd97dd36f9e6ded0cdbb7080cf2fdd1528c6566))
* **mcp:** only list the Elasticsearch indices the caller can actually search ([ed20df3](https://github.com/souslesens/souslesensVocables/commit/ed20df33a8d05026b1cef06a8070f0a536f1f54e))
* **mcp:** refuse to start when the backend declares no x-mcp tool at all ([ed875d5](https://github.com/souslesens/souslesensVocables/commit/ed875d5e374690c0aece74a0f11ca5bfba74fba9))
* **mcp:** say when a match total is a floor, not a figure ([09f5595](https://github.com/souslesens/souslesensVocables/commit/09f559547872c46e9879b915e8e4e6bf92e30c2d))
* **mcp:** sparql_owl descendants ([9b0ba47](https://github.com/souslesens/souslesensVocables/commit/9b0ba471d704424b99169952daf79905db888c86))
* **OntoCreator:** return clear error when source already exists ([83583ef](https://github.com/souslesens/souslesensVocables/commit/83583ef5fb51e44351151bdadfec241c435316d0))
* **Pierre:** mcp fix getNodesAncestors descendants parameters and row celling , depthCeilling parameters for agents ([95465a3](https://github.com/souslesens/souslesensVocables/commit/95465a3bdc506cec6eff2efc6d49738b5305035d))
* **quotas:** report the source quota as unlimited for admins ([9590171](https://github.com/souslesens/souslesensVocables/commit/95901710c93687adaa35f85b2472313d396eae73))
* **quotas:** resolve limits from profiles only, exempt admins, deny by default ([b379617](https://github.com/souslesens/souslesensVocables/commit/b379617d60eb08e703de55466d1ab1012c47b873))
* **search:** scope named individuals to source graph while resolving imported types ([def83d4](https://github.com/souslesens/souslesensVocables/commit/def83d4427460341b019cb675197910e23fb13cb))
* **security:** protect read-only sources and guard the unprotected write routes ([b727614](https://github.com/souslesens/souslesensVocables/commit/b727614fb7a248eeb4ce6f6a49bd47c6b4adbe0e))
* **security:** read accessControl off the source, not off its name ([e07d30d](https://github.com/souslesens/souslesensVocables/commit/e07d30d207a7e337dfb253b7b0d5c4bab2a3af4a))
* **sources:** sanitize tabs from CSV export ([274162d](https://github.com/souslesens/souslesensVocables/commit/274162d6272a93e0d4b1943e1c930c4c94057557))
* **sparql_owl:** metadataoptions for restrictions and  top class fix parameters ([789a979](https://github.com/souslesens/souslesensVocables/commit/789a9790b4090640771ca2aeb3535fb2da34edd2))
* **sparql:** exclude blank taxonomy children and fix dropped query clauses ([f16dd86](https://github.com/souslesens/souslesensVocables/commit/f16dd86658b4398c47d7e15cdc7b7275befa94fa))
* **sparql:** indexes multiple parent auto reference and cyclic errors ([67e97e5](https://github.com/souslesens/souslesensVocables/commit/67e97e59171d742575449d50b462c445e4950479))
* **sparql:** indexes multiple parent auto reference and cyclic errors ([8f9fd5a](https://github.com/souslesens/souslesensVocables/commit/8f9fd5a2b8b93e72a5de955057417de4aa66efaf))
* **sparql:** indexes multiple parent auto reference and cyclic errors ([4f3628e](https://github.com/souslesens/souslesensVocables/commit/4f3628ef71d208d8f30729419327fbd40fc0a371))

### [3.14.1](https://github.com/souslesens/souslesensVocables/compare/3.14.0...3.14.1) (2026-08-17)


### Bug Fixes

* **ci:** update docker actions and remove unused QEMU setup ([6522f61](https://github.com/souslesens/souslesensVocables/commit/6522f617cf376444330d5d15ac73921523067fd1))

## [3.14.0](https://github.com/souslesens/souslesensVocables/compare/3.12.0...3.14.0) (2026-08-17)


### Features

* **axioms:** confirm save before closing dialog with unsaved axiom ([1d37e18](https://github.com/souslesens/souslesensVocables/commit/1d37e18cd286499ae2cdaa4db0e404564534f212))
* **axioms:** highlight superclass in classes tree during intersection/union editing ([40e797d](https://github.com/souslesens/souslesensVocables/commit/40e797d150968fdc28ed95174b6e2a27abf4d75d))
* **mappingModeler:** cap N-Triples export size via per-profile setting ([61afa27](https://github.com/souslesens/souslesensVocables/commit/61afa27a3e2698fe17a0f67267fa8a3f9b0474d9))
* **mappingModeler:** group blank node mappings in triple factory ([6eef29c](https://github.com/souslesens/souslesensVocables/commit/6eef29ca1944f4969d4da7f7b7c3db9735e87572))
* **mappingModeler:** reuse model restrictions on relation creation ([7d73df7](https://github.com/souslesens/souslesensVocables/commit/7d73df714ce1d04aee386e3a1177bbd019bbcf2a))
* **mappingModeler:** support deleting restrictions in delete specific triples ([bd3c9d2](https://github.com/souslesens/souslesensVocables/commit/bd3c9d2d35a4944931065eb1f575652cbc54678b))
* **OntoCreator:** refuse source creation on tool entry (v1) ([be55081](https://github.com/souslesens/souslesensVocables/commit/be5508174bc81e187ba648433b89b927c39bf726))
* **profiles:** port source creation rights to the profile level (v1) ([767684e](https://github.com/souslesens/souslesensVocables/commit/767684e670cdfee938a1351b210856d7c329d4ca))
* **source:** improve default topClassFilter query to include subclass check ([86ed26f](https://github.com/souslesens/souslesensVocables/commit/86ed26fa9810a48e7a39730b67778115afb0a564))
* **sparql:** centralize the default topClassFilter ([142b948](https://github.com/souslesens/souslesensVocables/commit/142b948481e08d6bd2d894b6cd41e6fe4dab01fb))


### Bug Fixes

* **browse:** ask for prefix search instead of appending a wildcard ([1b42e98](https://github.com/souslesens/souslesensVocables/commit/1b42e9827997ee6ee30525158d5fcd0c949a251f))
* **configEditor:** validate source index names ([d69ece5](https://github.com/souslesens/souslesensVocables/commit/d69ece56bac5c6da9cbd6def8f51bd63cc03fe0b))
* **databases:** throw explicit error instead of silent null on unauthorized db access ([63a11b0](https://github.com/souslesens/souslesensVocables/commit/63a11b0b461efed9b8dd48c113f319ae0642aa4f))
* dynamic loading config ([5734596](https://github.com/souslesens/souslesensVocables/commit/57345960039741918590566efaddf9888c6362f1))
* **KGbuilder:** guard against edge with no column mapping ([49cf118](https://github.com/souslesens/souslesensVocables/commit/49cf1181c1d6b92c1fb520d6d05996c9ab24c79b))
* **KGquery:** clarify batch retrieval progress message ([d723cc4](https://github.com/souslesens/souslesensVocables/commit/d723cc4d228638b27dcb0d05fca36e20e4ae43e1))
* **KGquery:** display the graph of the selected source on source change ([82940ac](https://github.com/souslesens/souslesensVocables/commit/82940ac1cf0ada27edb077ff6196a42f3008e41f))
* **KGquery:** superclass label for merged nodes ([59838dd](https://github.com/souslesens/souslesensVocables/commit/59838ddc5fe6061a2e3f5280e19c44d7f053d86f))
* **KGquery:** use rdfs:label for regrouping superclass nodes ([3a14bdb](https://github.com/souslesens/souslesensVocables/commit/3a14bdbf203b2f9832641749fcefc00db8be37e6))
* **lineage:** keep source color on chips inside the popup ([6a1343a](https://github.com/souslesens/souslesensVocables/commit/6a1343affb39fdd1708a47523542d44437fac83a)), closes [#f4f4f4](https://github.com/souslesens/souslesensVocables/issues/f4f4f4)
* **lineage:** scroll relation tree pane instead of whole dialog ([fcaf5fc](https://github.com/souslesens/souslesensVocables/commit/fcaf5fcaebc3bdcc1779a23d0c5e2479f22432e6))
* **logo:** restore instance logo size to match footer button ([971e1c0](https://github.com/souslesens/souslesensVocables/commit/971e1c0c84e9ef53e56269653102690e847b8c34))
* **mappingModeler:** link class columns with rdfs:subClassOf ([62a655f](https://github.com/souslesens/souslesensVocables/commit/62a655f19b9da7ef9746ab2c007004c75a60313a))
* **mappingModeler:** redraw graph after adding resource node ([79c6ee4](https://github.com/souslesens/souslesensVocables/commit/79c6ee44849cd8f5b4e562baed4b2f7527159ef6))
* **mappingModeler:** restore dropped cardinality in KG restriction triples ([760c0a9](https://github.com/souslesens/souslesensVocables/commit/760c0a9a2c0961f1dbb3c5ef090dfa3aea5131e6))
* **migrations:** keep only the topClassFilter resets that cannot hide a concept ([f8a73e3](https://github.com/souslesens/souslesensVocables/commit/f8a73e3644e79f26a935a36aebba86507ab84521))
* **sources:** reset generic topClassFilter to use default query ([e7fa9e2](https://github.com/souslesens/souslesensVocables/commit/e7fa9e212ae55d7d039ffee397a0f72ae5cb3f3a))
* **sparql:** base the default top classes on named parent classes ([77d4cc7](https://github.com/souslesens/souslesensVocables/commit/77d4cc72a451a3a635c1823db9dee80d60e23345))
* **sparql:** keep unlabelled concepts when a source sets pref_lang ([13105a2](https://github.com/souslesens/souslesensVocables/commit/13105a23e41df5d1b4617cb364501185e085467c))
* **ui:** darken paletteIntense colors ([d4cae26](https://github.com/souslesens/souslesensVocables/commit/d4cae262ec95707e2634ef9e52185ad338d1eb57)), closes [#343434](https://github.com/souslesens/souslesensVocables/issues/343434) [#b51d8](https://github.com/souslesens/souslesensVocables/issues/b51d8)

## [3.12.0](https://github.com/souslesens/souslesensVocables/compare/3.11.0...3.12.0) (2026-07-17)


### Bug Fixes

* **admin:** overflow admin buttons ([4a4c4cb](https://github.com/souslesens/souslesensVocables/commit/4a4c4cbe649ee350df9083041bf4e65ee96333bf))
* **Axioms:** improve delay of classes loading ([b69b23c](https://github.com/souslesens/souslesensVocables/commit/b69b23c9a0e905034c87ed7c119096b81beb2e34))
* **Axioms:** little fixes of non blank nodes generation and fluidification of save/UI ([2e4a737](https://github.com/souslesens/souslesensVocables/commit/2e4a737806527bcfcc3893f9a078c69340d3909e))
* **ConfigEditor:** no identical name in databases ([c9dfeaa](https://github.com/souslesens/souslesensVocables/commit/c9dfeaa3cb106abc324075ef64cadcc510abf9ed))
* **lineage:** color in predicate display (ctrl+shift) for classes. ([c77e585](https://github.com/souslesens/souslesensVocables/commit/c77e585938264d65c06d628b67f3bb66a860e522))
* **upload:** sanitize CSV filenames on select and on server ([cdc76de](https://github.com/souslesens/souslesensVocables/commit/cdc76de333c2becb34feded2fcc6d3b2a2e9033f))

## [3.11.0](https://github.com/souslesens/souslesensVocables/compare/3.10.0...3.11.0) (2026-07-07)


### Bug Fixes

* **lineage:** introduced bug in parent node ([3e1a6b5](https://github.com/souslesens/souslesensVocables/commit/3e1a6b5ffd9d2a743f128ed818cf723d388ffc30))
* **lineage:** parents return also others sources parents. ([152a469](https://github.com/souslesens/souslesensVocables/commit/152a469a7ea804fa84dcd83a8cd697e7e4ed7bc2))
* **MappingModeler:** tree and relations génération were erased by merge ([cd95010](https://github.com/souslesens/souslesensVocables/commit/cd950104c0af91599db8b97643f5a38e98032dcc))
* **sparql_owl:** getNodeParents broader graphs and limit to 9 universal plafond of virtuoso ([476904e](https://github.com/souslesens/souslesensVocables/commit/476904e439379c781e72323adcc219c526b00d98))
* **SParql_OWL:** getNOdeParents wasn't filtering by graph ([0518c17](https://github.com/souslesens/souslesensVocables/commit/0518c17db2c2c45b5ad2cc4d0ce31c56efc3e5e3))

## [3.10.0](https://github.com/souslesens/souslesensVocables/compare/3.9.0...3.10.0) (2026-07-01)


### Features

* **AI:** add --in-place mode to encryptKey (encrypt apiKey directly in mainConfig.json) ([71cb4fc](https://github.com/souslesens/souslesensVocables/commit/71cb4fcf204dbf6d10e270b5bb017263a07eb4bf))
* **AI:** alignment route + Ollama adapter for panorama AI treatment ([68ac211](https://github.com/souslesens/souslesensVocables/commit/68ac2119d22af312f353eefb35ec08ffd12b2bf8))
* **AI:** support encrypted LLM API key (AES-256-GCM via SLS_SECRET_KEY) ([910d317](https://github.com/souslesens/souslesensVocables/commit/910d31788b8e77fc27743a9c830b4af2a1ad8de0))


### Bug Fixes

* **AI:** classify non-exacts in batches to avoid LLM output truncation ([c6463e0](https://github.com/souslesens/souslesensVocables/commit/c6463e03ab7da10e81a19783e10d83e764b275b5))
* **getSourceTaxonomy:** buildParentChain self referenced on hierarchy ([04ec030](https://github.com/souslesens/souslesensVocables/commit/04ec0301353a224247c6b99d91e3164c5439b19c))
* **mappingModeler:** don't hide subclassOf links on column mappings ([204c40d](https://github.com/souslesens/souslesensVocables/commit/204c40d2198e626437514b2539dc51050d474b44))
* **mappingModeler:** subclassof and rdf:type treament as relations in jstree ([3e66801](https://github.com/souslesens/souslesensVocables/commit/3e668015e6044254bbfb8558fde40609d13c16b9))
* **remoteCodeRunner:** bug retrunQueryStr ([37cf557](https://github.com/souslesens/souslesensVocables/commit/37cf5576f0e3f497cc6e4bb07b447c8e13c2a62d))
* **userDataWidget:** update user query ([bce1569](https://github.com/souslesens/souslesensVocables/commit/bce1569d99fd95c65bea9f910011e0f474152b3d))

## [3.9.0](https://github.com/souslesens/souslesensVocables/compare/3.8.0...3.9.0) (2026-06-26)


### Features

* **mainapp:** chunk upload on mappingModeler-upload-app and kg-upload-app ([4f712b2](https://github.com/souslesens/souslesensVocables/commit/4f712b241d8efb67d6280a053193f5ab1bb9978b))
* open LogsTable on admin tool ([71d8c43](https://github.com/souslesens/souslesensVocables/commit/71d8c431407753d5dd94c5169cb2ef0a26c6cbff))


### Bug Fixes

* **csv:** respect line limit when reading CSV files ([a7a9b7c](https://github.com/souslesens/souslesensVocables/commit/a7a9b7cbd2a31d46edf5d8c3d03b264d3e886e38))
* **getSourceTaxonomy:** buildParentChain self referenced on hierarchy ([63e036d](https://github.com/souslesens/souslesensVocables/commit/63e036d72eba23fac087e4469a572d77fa29ffd9))
* **mappingCOlumnGraph:** subclassOf link not hided now by is classColumn for definedColumns ([09d4db4](https://github.com/souslesens/souslesensVocables/commit/09d4db45f8b61d06a2adf6ba598f63ab0e5de807))
* **mappingModeler:** don't hide subclassOf links on column mappings ([28be0a3](https://github.com/souslesens/souslesensVocables/commit/28be0a35cd3fb2847d9ae6bde0960755d3e38dde))
* **mappingModeler:** subclassof and rdf:type treament as relations in jstree ([00d884b](https://github.com/souslesens/souslesensVocables/commit/00d884b8d6698a0d78380a591615ebe3d4cb132c))
* **remoteCodeRunner:** bug retrunQueryStr ([5957466](https://github.com/souslesens/souslesensVocables/commit/5957466e26613d4e4a714ca7aad2757908fb8015))

## [3.8.0](https://github.com/souslesens/souslesensVocables/compare/3.7.0...3.8.0) (2026-06-19)


### Features

* **Lineage_sources:** compact mode improve ([decf1bf](https://github.com/souslesens/souslesensVocables/commit/decf1bf2ad95bae02476fe47f39e240116deedfb))


### Bug Fixes

* **admin/snapshot:** context superposition only page by page ([b77a54e](https://github.com/souslesens/souslesensVocables/commit/b77a54ed6d198eeebf2dfd4587e7184d4f5f60af))
* **admin:** snapshot by job to avoid timeout ([f2f520a](https://github.com/souslesens/souslesensVocables/commit/f2f520ac973c103e4c153ffc64c317a0efff0d7b))
* **Config editor:** tab sources responsive ([40ccd50](https://github.com/souslesens/souslesensVocables/commit/40ccd507e2a7d7138855c73f92adf93f9a43ee64))
* **ConfigEditor:** can supress corrupted sources + revert sourceSelector ([132be60](https://github.com/souslesens/souslesensVocables/commit/132be60c5459559764f511232225a931cbc8c6cb))
* **graph management:** responsive ([81ed817](https://github.com/souslesens/souslesensVocables/commit/81ed81745ba7165f4d858a80d242d7b680a608f7))
* **MappingModeler:** choose restriction type ([5bee56d](https://github.com/souslesens/souslesensVocables/commit/5bee56db885863354fca676eaada7f4a6419b7bc))
* **MappingModeler:** isolated otherPredicates treatment ([f4f155d](https://github.com/souslesens/souslesensVocables/commit/f4f155d3652592fd653456fad99e8948dbe68322))
* **OntologyModel:**  getInferredClassValueDataTypes 100 by 100 to avoid timeout ([8620a8b](https://github.com/souslesens/souslesensVocables/commit/8620a8be8c6f0dc246c7ad3c3f0d682e75cd021a))
* **OntologyModel:**  getInferredClassValueDataTypes optimization by chunks ([2b26325](https://github.com/souslesens/souslesensVocables/commit/2b263251a2e323824633ec41e4dd38b1729c2027))
* **snapshot:** batches with pause to not overload node ([d5f34e7](https://github.com/souslesens/souslesensVocables/commit/d5f34e759068a5922bd435b727a3a35dad4627dc))
* **snapshot:** playright docker file ([7c3138c](https://github.com/souslesens/souslesensVocables/commit/7c3138c3cebfea10efc69f91cee5d6a3754e1da5))
* **Sourcelector:** corrupted sources don't break jstree ([1d33260](https://github.com/souslesens/souslesensVocables/commit/1d3326070797a8dcf3689ee6dad63393c03aa2af))
* **SourceSelector:** sanitize jstree group for uri groups ([ee46561](https://github.com/souslesens/souslesensVocables/commit/ee46561c4f79df76af63fd96cd278dadfabfc64c))

## [3.7.0](https://github.com/souslesens/souslesensVocables/compare/3.6.0...3.7.0) (2026-05-28)


### Features

* add a deletion button in user data management table ([3ffcb59](https://github.com/souslesens/souslesensVocables/commit/3ffcb59843989dc1cccafaae671562e5f8b7ff08))
* add a modal to show a formular for adding user data ([e0fe5d7](https://github.com/souslesens/souslesensVocables/commit/e0fe5d71b4d699b55d22b96fa61f12e3f2ccaac5))
* add user data management tool ([9fd153a](https://github.com/souslesens/souslesensVocables/commit/9fd153a34247b2236004f240790bab9dd213ae05))
* **api:** add allowedsources route ([61431e5](https://github.com/souslesens/souslesensVocables/commit/61431e59d5596a90cc06c5c481f2654b0b5ce6cf))
* **api:** add allowedsources/<profile> route ([58062df](https://github.com/souslesens/souslesensVocables/commit/58062df82cf131f7ffa5422333bc4e887161e2c6))
* improve button with confirmation ([957ae74](https://github.com/souslesens/souslesensVocables/commit/957ae74e09da96910940d59522741bea1dc298fe))
* **mainapp:** make type/tool/source optional and update data types list ([9765fb8](https://github.com/souslesens/souslesensVocables/commit/9765fb8d754d0e474bad58657a6ce33a49d86dd6))
* replace user data modal by a dialog box ([7c1a1b7](https://github.com/souslesens/souslesensVocables/commit/7c1a1b781c395e958a74581ee79089cc9b0dbc16))
* **upload:** display warning when graph contains blank nodes ([41d7e5e](https://github.com/souslesens/souslesensVocables/commit/41d7e5e50720006f757d589b7a6ffcf1e45fb0ec))
* **user-settings:** integrate UsersDataManagement as editable tab in UserSettings ([8024b9d](https://github.com/souslesens/souslesensVocables/commit/8024b9d41fb8b4709f0d040b0b22ff633b5240c4))
* **user-settings:** integrate UsersDataManagement as tab in UserSettings ([9ca3fb3](https://github.com/souslesens/souslesensVocables/commit/9ca3fb30cf1190576adaf5dc1d61fdc78c4f27fc))
* **users-data-management:** launch lineage tool with saved data ([d60137b](https://github.com/souslesens/souslesensVocables/commit/d60137b3731a0f2a3c8c11dff550a21939b8749c))
* **users-data:** add KGquery tool support to Launch button ([dbe6e6c](https://github.com/souslesens/souslesensVocables/commit/dbe6e6caaf5e71d0244868a346576daca301daf9))
* **users-data:** add SPARQL tool support to Launch button ([bd9eca1](https://github.com/souslesens/souslesensVocables/commit/bd9eca11fc1af7072e0fd78051a43a100f03a92c))
* **usersdata:** add autocomplete for shared profiles and users ([bfeb679](https://github.com/souslesens/souslesensVocables/commit/bfeb679ebe918f8267585dd109dda133f2d76c9b))
* **UserSettings:** add UserDataDialog ([afcdebf](https://github.com/souslesens/souslesensVocables/commit/afcdebfbdad2f61ae40532bd7b7b786b34465ca1))
* **userSettings:** sort usersdata table ([ed08177](https://github.com/souslesens/souslesensVocables/commit/ed08177a1f948b630a1f5b28ff8160bffc1d642b))
* **userSettings:** use same form for add a new userData ([377ca09](https://github.com/souslesens/souslesensVocables/commit/377ca099c01570dcfed7832132da26ed19eec7d4))
* **userSettings:** usersData filtering ([7ae7bec](https://github.com/souslesens/souslesensVocables/commit/7ae7bec6642bc5c6a602478b209ced6cf52d799f))
* **usersSettings:** validade usersdata json ([979bfad](https://github.com/souslesens/souslesensVocables/commit/979bfad46f7d4e3532cc298ca5069963c63d87fd))


### Bug Fixes

* **auth:** preserve URL parameters after login redirect ([6287e07](https://github.com/souslesens/souslesensVocables/commit/6287e07acfeda44fa5c9004be54d5d660c0b9bfc))
* **kgquery_graph:** max spatialisation time ([c8ac06f](https://github.com/souslesens/souslesensVocables/commit/c8ac06fa65fdae313495ca9a14b5b4fda4ef2166))
* **kgquery_graph:** subclasses ([de1d53a](https://github.com/souslesens/souslesensVocables/commit/de1d53a66e6f5d4187ea753fcfbfccd73c3e3940))
* **kgquery_graph:** subclasses pop up max length ([32f42d1](https://github.com/souslesens/souslesensVocables/commit/32f42d166453c6c61ab64c57fd19fe497085dbe1))
* **KGqueryNodeInfos:** responsive tab + add URI ([97e08ba](https://github.com/souslesens/souslesensVocables/commit/97e08bab03f0f84cbdc6fa96509065187dcdf1d3))
* **mainapp:** resolve ESLint errors and improve TypeScript type safety ([c8051da](https://github.com/souslesens/souslesensVocables/commit/c8051da479ac568b3f34bc160283884730b27bf0))
* **mainapp:** resolve TypeScript errors and remove unused yasgui-wrapper ([f1ab028](https://github.com/souslesens/souslesensVocables/commit/f1ab028df0bef8971ad2c12a575e0e593c504bb7))
* **MappingModeler:** overflow triples ([c700684](https://github.com/souslesens/souslesensVocables/commit/c700684efad38e282a695ad950856f3103826499))
* **swagger:** additional properties and boolean string treatment ([6419e12](https://github.com/souslesens/souslesensVocables/commit/6419e12fa9c1e90f51f2c29685c7155ead119ee9))
* **swagger:** admin/profile api ([a696f60](https://github.com/souslesens/souslesensVocables/commit/a696f60f2d23ce3075a3bcf9ae3095ea1872e55e))
* **swagger:** admin/profile api ([a7ca5ab](https://github.com/souslesens/souslesensVocables/commit/a7ca5ab539684c9ee2f68daf6b6c7e0bbfef58d1))
* **swagger:** ontocreator routes for adding source openapi schema ([b0db18a](https://github.com/souslesens/souslesensVocables/commit/b0db18aa8f8be168a6a297acab0656e6c2a1bb71))
* **userSettings:** don't reset url params ([3268677](https://github.com/souslesens/souslesensVocables/commit/326867795fa06fa31ba457b7f3a5cf4d9216aa6e))

## [3.6.0](https://github.com/souslesens/souslesensVocables/compare/3.5.0...3.6.0) (2026-04-28)

## [3.5.0](https://github.com/souslesens/souslesensVocables/compare/3.4.0...3.5.0) (2026-04-27)


### ⚠ BREAKING CHANGES

* **model:** refactor plugin symlink management logic

### Bug Fixes

* **claude:** imrpove and simply code ([0897b17](https://github.com/souslesens/souslesensVocables/commit/0897b172902a574e7f32c2aec4de9f549215ede7))
* **datatable:** acceptable dataTable but double overflow on them ([d0ca7a5](https://github.com/souslesens/souslesensVocables/commit/d0ca7a5602dd1bc82de6181ece1080f02c8fbc5f))
* **Datatable:** Double overflow in Datatable dialog ([aef2114](https://github.com/souslesens/souslesensVocables/commit/aef2114f4dbe03c5c4e7cefa70730afec8aeb494))
* **DataTable:** showDataTable correct view ([13a30ef](https://github.com/souslesens/souslesensVocables/commit/13a30ef0745b762cc39f109bf1f993f25d11221a))
* **dialogs:** recenter dialogs after content display ([a7fc957](https://github.com/souslesens/souslesensVocables/commit/a7fc957c045b59ed1488d4fe8e1b4bd75a54b0d2))
* Faire le  showSample avec knex ([43c774e](https://github.com/souslesens/souslesensVocables/commit/43c774e073091e82b295ed3890e37a4df72a14ea))
* Fenetre problème de redimensionnement responsive encore ([762296d](https://github.com/souslesens/souslesensVocables/commit/762296d3acb43dce749b8b4012e0f90640c4a187))
* **index_topContolPanel:** onHover extension for this component if too long ([78ab39b](https://github.com/souslesens/souslesensVocables/commit/78ab39b4db2ab4ee0e1155ecfe468329e12f7524))
* **index.html:** home page responsive ([3f1dff1](https://github.com/souslesens/souslesensVocables/commit/3f1dff178f616eda17a2dc6fb73d447753114967))
* **jest:** jest npm command ([4861962](https://github.com/souslesens/souslesensVocables/commit/4861962cfa0458638d1cd2d487fa14f2745e5de0))
* **jstree:** finish jstree oveflow problems ([986d49f](https://github.com/souslesens/souslesensVocables/commit/986d49f72e7b938995da73bc4a8f1199f421dc9f))
* **jstree:** finish jstree oveflow problems ([01c5adb](https://github.com/souslesens/souslesensVocables/commit/01c5adbbaa4c3edff5a18d0c5e151d92da8aae98))
* **jstree:** jstree overflow dialog ([916bbac](https://github.com/souslesens/souslesensVocables/commit/916bbac258044641aac13d5493f069a8d95a4944))
* **KGquerydialogs:** fix display and recenter them and fix overflow ([ad3f581](https://github.com/souslesens/souslesensVocables/commit/ad3f5819446043c7cd0005744e5edcfac641f13b))
* **KGquery:** prevent zoom by added mutation observer ([5b01817](https://github.com/souslesens/souslesensVocables/commit/5b0181770de19483b1b88caafa9b90955775e513))
* **KGQueryQueryTab:** fix sets UI ([ca25bc5](https://github.com/souslesens/souslesensVocables/commit/ca25bc5113050534aa3ae9200c0e58d67581f263))
* **KGqueryQueryTab:** fixed div height for sets to avoid zoom and dezoom problems ([bd4846c](https://github.com/souslesens/souslesensVocables/commit/bd4846caf9cfdfce5367ea3c458677babec93635))
* **Lineage_drawnSource:** try responsive for sources ([c4cf969](https://github.com/souslesens/souslesensVocables/commit/c4cf9694c0c58f4169000e49eef8f4568f0db762))
* **lineage_sources:** sources duplication ([fb94e8a](https://github.com/souslesens/souslesensVocables/commit/fb94e8a0c7c5e7f3ad3dd03a89691e8ef5de8b18))
* **lineageCreateRelation:** dialog double overflow ([48bdc5e](https://github.com/souslesens/souslesensVocables/commit/48bdc5edc1f4e49c3cf86b816d2dea48d0a0cbd4))
* **lineage:** race condition causing duplicate sources via generation guard pattern ([00c1236](https://github.com/souslesens/souslesensVocables/commit/00c123619cd0c9796c74cce49281cb7441e87460))
* **lineages_source_popup:** close sources pop up when close source pop up ([2cc7189](https://github.com/souslesens/souslesensVocables/commit/2cc71893d9cada0ff2f0fd9c836408ec53c6e666))
* **MappingModeler:** overflow ([bca06f6](https://github.com/souslesens/souslesensVocables/commit/bca06f6185b4ef1fe8f35a54a21084b09db4d8fc))
* **model:** refactor plugin symlink management logic ([9985d3f](https://github.com/souslesens/souslesensVocables/commit/9985d3fd1ed3bd4f970fe0d11c85b12ed602b28a))
* **responsive:** change source overflowing mode error ([cb4cd96](https://github.com/souslesens/souslesensVocables/commit/cb4cd9660753d328cd3e312352f51c5da89ea09e))
* **responsive:** color of font sources and hover improve ([5ef0898](https://github.com/souslesens/souslesensVocables/commit/5ef08988c57ec222a1ec9cf78a847a5123e699e3))
* **responsive:** compact mode with active source ([fab3f05](https://github.com/souslesens/souslesensVocables/commit/fab3f052886acb42d0e16631c07a650829758b82))
* **responsive:** gestion of lateral Pannel size dynamic increase ([cf5926f](https://github.com/souslesens/souslesensVocables/commit/cf5926fb68ba446eae1f2ba81816d10e88cb94c6))
* **responsive:** lateral Panel scroll with adjustement in other files ([b48907d](https://github.com/souslesens/souslesensVocables/commit/b48907d933f63dbc035c26d335c28c3551fa1c5d))
* **responsive:** lineage_sourcesPopup continue ([d1d0b31](https://github.com/souslesens/souslesensVocables/commit/d1d0b310f41495e7386345fe5a9c11e1249a5ab7))
* **responsive:** lineage_sourcesPopup gestion for overflow sources ([e124259](https://github.com/souslesens/souslesensVocables/commit/e12425975785844407e26a897ae346281d068275))
* **responsive:** popUpDiv display none for 1st time init ([a022f7d](https://github.com/souslesens/souslesensVocables/commit/a022f7dfaaecd40160f0a75deb1f7533993c901f))
* **responsive:** visjsConfigwrapper fix responsibe + test source before changing current source in higlight + improve on mouseleave lineagesourcespopup ([af0f7eb](https://github.com/souslesens/souslesensVocables/commit/af0f7ebaecea52bf819cb5d073e8123a32dded6e))
* **sparql:** z-index for save dialog ([ec29357](https://github.com/souslesens/souslesensVocables/commit/ec29357d96ca5a25c218564b93e3ec930f98b224))
* **UI:** cancel sls logo after launch tool + sideBySide and createRelationDialog ([ba59d7f](https://github.com/souslesens/souslesensVocables/commit/ba59d7f36abe74fccc5227b963cce8f6c17e245d))
* **UI:** center and double sidebar generical resolution ([2d81926](https://github.com/souslesens/souslesensVocables/commit/2d819260e7c5e003467147aeceb8fa778682e12a))
* **UI:** conflict on dialog rebase ([9b90f1e](https://github.com/souslesens/souslesensVocables/commit/9b90f1ecb90f0c024484acfd714d13bd289fff92))
* **UI:** no content overflow ([5521ebb](https://github.com/souslesens/souslesensVocables/commit/5521ebbab129e05564f6cf1694013d02a0af011a))
* **UI:** overflow conflict between jstreeWidget and Datable responsive ([638dfb9](https://github.com/souslesens/souslesensVocables/commit/638dfb90b272c26a07e3ed8fbd315e0428bb27fd))
* **UI:** resetWindowsSize ([65e888f](https://github.com/souslesens/souslesensVocables/commit/65e888f2095527fb93e1a43eb3ebdf8968208867))

## [3.4.0](https://github.com/souslesens/souslesensVocables/compare/3.3.0...3.4.0) (2026-04-23)


### Bug Fixes

* **exec:** apply filter sparql query on query not template ([a9f472d](https://github.com/souslesens/souslesensVocables/commit/a9f472d95f60c697bbedf00d5c2b833e1309e158))
* **searchUtil:** request of taxonomy indexation ([5a75720](https://github.com/souslesens/souslesensVocables/commit/5a75720850b9ce5e81af502c81ed534a2950ade6))
* **userRequestFIltering:** add filtering cases + improve methods and write tests ([e508df3](https://github.com/souslesens/souslesensVocables/commit/e508df30d79fd3ed7b59ebcc978131258527a1ee))
* **userRequestFiltering:** update for let more valid requests pass and protect SPARQL injection ([c15fd63](https://github.com/souslesens/souslesensVocables/commit/c15fd63e96edb1cb1f1f0b221987d45bfcebd3cc))

## [3.3.0](https://github.com/souslesens/souslesensVocables/compare/3.2.1...3.3.0) (2026-04-21)


### ⚠ BREAKING CHANGES

* **api:** replace manual SPARQL FROM clause validation with UserRequestFiltering
* **api,model:** add FROM clause validation for SPARQL queries

### Features

* **api,model:** add FROM clause validation for SPARQL queries ([07257d3](https://github.com/souslesens/souslesensVocables/commit/07257d331afbdd45f158166be337da3e2b8117df))


* **api:** replace manual SPARQL FROM clause validation with UserRequestFiltering ([98443a9](https://github.com/souslesens/souslesensVocables/commit/98443a91b4aead0bc7cd19a0d10160584dc3a8fd))

### [3.2.1](https://github.com/souslesens/souslesensVocables/compare/3.2.0...3.2.1) (2026-04-20)


### Bug Fixes

* **migrations:** fix undefined variable in token migration script ([b6b686b](https://github.com/souslesens/souslesensVocables/commit/b6b686bd5e2b4b5416d1672341e381b27c812188))
* **utils:** ignore empty graphUri in addFromsToSparqlQuery ([a11acea](https://github.com/souslesens/souslesensVocables/commit/a11acea239e52038d0595ef15961edaa62878690))
* **utils:** validate graphUri using URL constructor ([802fd32](https://github.com/souslesens/souslesensVocables/commit/802fd3238448e2a1fd6a14609a18ba4551f4f593))

## [3.2.0](https://github.com/souslesens/souslesensVocables/compare/3.1.0...3.2.0) (2026-04-17)

> [!IMPORTANT]
> Updating to 3.2.0 require a data migration. Execute the following script after upgrade.

```bash
npm run migrate
```


### Features

* **/metrics:** enable/disable metrics + manage basic auth ([93e56fd](https://github.com/souslesens/souslesensVocables/commit/93e56fdb168936c529ca4dd10c900163b63b7d89))
* add method to the quota system ([c044d36](https://github.com/souslesens/souslesensVocables/commit/c044d369d864cce669f32031cfbb0f6f7df6919d))
* **api:** add /api/v1/routesinfo ([373da66](https://github.com/souslesens/souslesensVocables/commit/373da661fce6738d39a1217017fa900d5a229dab))
* **api:** add restrictQuota middleware on routes that uses Virtuoso or Elasticsearch ([7add995](https://github.com/souslesens/souslesensVocables/commit/7add995063cf9f01fac30134387f02f2b6a6adce))
* **api:** detect mimetype at upload ([5f68367](https://github.com/souslesens/souslesensVocables/commit/5f68367e29bc0308f8592edc39779ad87d3a08ad))
* **api:** POST rdf/graph: if mimetype is nt, upload chunk directly ([8f4edae](https://github.com/souslesens/souslesensVocables/commit/8f4edaef40f01820d740e68c5aad866d07c4c6ce))
* **api:** use addFromsToSparqlQuery with yasguiQuery ([8c946e5](https://github.com/souslesens/souslesensVocables/commit/8c946e5b5cea19c9498acdce74879388b5339045))
* **api:** users/data/exec: use addFromsToSparqlQuery to restrict results from user sources ([5dcc530](https://github.com/souslesens/souslesensVocables/commit/5dcc530171925624273adf273cfd13ee0011b68c))
* **app:** use wholeQuota option ([fd66215](https://github.com/souslesens/souslesensVocables/commit/fd66215aac6c89f01f103cdcdcbbf2a3c8e4f037))
* delete graph with DELETE route ([969737c](https://github.com/souslesens/souslesensVocables/commit/969737ceadd6e21bb35348fcb70d7b000951e5aa))
* expose api usage metrics on /metrics ([cc54cb4](https://github.com/souslesens/souslesensVocables/commit/cc54cb45ddbcc283c5fd4654cd4ec99d5dbbe5fd))
* **mainapp:** add range to fetch logs ([4dca72b](https://github.com/souslesens/souslesensVocables/commit/4dca72beb75c7e3e71900ef1286a0fbec1a8fa4c))
* **mainapp:** ConfigEditor/Settings: configure generalQuota" ([43dd43b](https://github.com/souslesens/souslesensVocables/commit/43dd43b1a47c39dcba45b93c724acdebb9b45b1d))
* **mainapp:** crud quota in configEditor ([1fa2698](https://github.com/souslesens/souslesensVocables/commit/1fa269886a839655c078db5ab1481e2f97e048e2))
* **mainapp:** download json profiles ([cf16e37](https://github.com/souslesens/souslesensVocables/commit/cf16e3754afaf6f676b542a820e08d0f2d3c57f2))
* **mainapp:** upload JSON button on profile page ([98ad522](https://github.com/souslesens/souslesensVocables/commit/98ad522e80ffff80543665143d3b0cb906c4c63f))
* **mainapp:** upload json on database table ([14ae84e](https://github.com/souslesens/souslesensVocables/commit/14ae84e41ebfb5d8a95fed8d655b8dd3897c5118))
* **mainapp:** UploadGraphModal: send chunk of 10000 lines ([5a85e1c](https://github.com/souslesens/souslesensVocables/commit/5a85e1ca96575a729031d32819b5dc8d96cf0d51))
* **migrations:** add quota table ([afc678c](https://github.com/souslesens/souslesensVocables/commit/afc678c539d8feb7ab3337c25c5e2a44db6942f5))
* **migrations:** add quota table to profiles ([4fa0a86](https://github.com/souslesens/souslesensVocables/commit/4fa0a8664fca6a15bf5f22c86397d6b679a1e766))
* **migrations:** migrate mainConfig.json to add generalQuota ([2fa1ebf](https://github.com/souslesens/souslesensVocables/commit/2fa1ebf6fc20f5f2e39ddade73383be6e7a57598))
* **migrations:** migrate metrics config ([96c1e27](https://github.com/souslesens/souslesensVocables/commit/96c1e27615d7921c24bbca690557edebfca11c41))
* **model/config:** add generalQuota ([273c141](https://github.com/souslesens/souslesensVocables/commit/273c1418582d731eab45210481bf3561f8297211))
* **model/profile:** add getMaxQuotaForRoute function ([fd3585d](https://github.com/souslesens/souslesensVocables/commit/fd3585d8244f719ffac975948e364869450d15de))
* **model/profiles:** return quota ([ec114b7](https://github.com/souslesens/souslesensVocables/commit/ec114b70cc38e8d031f9b727a25867c7063de52e))
* **model/quota:** add getRouteUsage function ([649447e](https://github.com/souslesens/souslesensVocables/commit/649447ec00964862718128bc4d60079f14715cba))
* **model:** add quota model ([eca79a8](https://github.com/souslesens/souslesensVocables/commit/eca79a8e7e18b6f670ef853bc34479c8535098d6))
* **profiles:** add quota caching to avoid repeated config lookups ([1fea830](https://github.com/souslesens/souslesensVocables/commit/1fea83013a46c33c5ebfd4c1159fdb5747591168))
* **quota:** add tryConsume method with rate limit headers support ([e5b18cf](https://github.com/souslesens/souslesensVocables/commit/e5b18cf53d4ec4cb1d78c1e7ea10d35e353086a8))
* **quota:** add wholeProfile option ([14adb07](https://github.com/souslesens/souslesensVocables/commit/14adb07d8c74fde937132fa0cdf0db97d3817356))
* **quota:** general quota applies for whole users ([1c17762](https://github.com/souslesens/souslesensVocables/commit/1c17762091f922125d95fbb2e13cc18c1b5a4090))
* restrictQuota middleware ([bd4df6e](https://github.com/souslesens/souslesensVocables/commit/bd4df6e58725e15f40ecad6b710f31e00b22395f))
* **searchWidget:** language treatment ([a747f9b](https://github.com/souslesens/souslesensVocables/commit/a747f9b8b4b0b210a20c103bc4eb3b1d4b3fd016))
* **SPARQL:** update modal to save the query to users data ([401fc79](https://github.com/souslesens/souslesensVocables/commit/401fc791c008965fbc584a1f4d475b4bcc72d4a2))
* **ui:** add help tooltips to API rate limits sections ([57be5d3](https://github.com/souslesens/souslesensVocables/commit/57be5d3d651e569eb4056e24f2bfb2e662b4ea57))
* **UploadGraphModal:** add deleting state to the progress bar ([1c9b076](https://github.com/souslesens/souslesensVocables/commit/1c9b07607d5d93dd4de4b1f8ba3d132cf9bcac3d))
* use generalQuota if no profile quota ([87a5292](https://github.com/souslesens/souslesensVocables/commit/87a52922f2e549adb799977fd092fce2c3ee4dca))
* **utils:** add a addFromsToSparqlQuery function ([91bc530](https://github.com/souslesens/souslesensVocables/commit/91bc53085d2ced4b85d92bf91b45d089432fe6fa))


### Bug Fixes

* **api:** delete profile ([d0340ed](https://github.com/souslesens/souslesensVocables/commit/d0340edb4bce5120ead58510019364765cefd02b))
* **auth:** resolve disabled authentication mode to properly create admin user in database ([0ec498b](https://github.com/souslesens/souslesensVocables/commit/0ec498b05bc39e5b9eb029ace819393db303034f))
* **config:** clear quota cache when generalQuota config changes ([bde1992](https://github.com/souslesens/souslesensVocables/commit/bde1992ccf523e67cb81fe47ce4c200432051cee))
* conflit on tests/model.utils.test.js ([81efada](https://github.com/souslesens/souslesensVocables/commit/81efada687b01039561487d9229b3f5433cd73b7))
* **mainapp:** display quotas in profile editor ([a255b36](https://github.com/souslesens/souslesensVocables/commit/a255b3635231b6c2cb130ea3341144a2273d3300))
* **mainapp:** fix ConfigEditor/Settings form ([7f91804](https://github.com/souslesens/souslesensVocables/commit/7f91804f378166247b0f1439fe40dddee3603e6b))
* **model/tools:** remove plugins only if repo is multiplugin ([6bfe33a](https://github.com/souslesens/souslesensVocables/commit/6bfe33a5de7500a71e872279e27b31b240cf8ea8))
* **nodeInfos:** Lang gestion in nodeInfos ([bb11c7b](https://github.com/souslesens/souslesensVocables/commit/bb11c7b7b021b9a51af73e66ceb8ad8e5378ab92))
* null guard on lineageVisjsGraph.data before accessing nodes ([aa5b8e7](https://github.com/souslesens/souslesensVocables/commit/aa5b8e75eea5188ad6f6398bdfdb5e8aff3208d1))
* preserve container nodes when clicking relation button ([0d9116a](https://github.com/souslesens/souslesensVocables/commit/0d9116a123ecb556dbde2a9b6ee98d6c179fc892))
* preserve container nodes when clicking relation button ([94d1b2d](https://github.com/souslesens/souslesensVocables/commit/94d1b2dbd83d28f4776df57c568e6b010d02c7ab))
* preserve other-source nodes when clicking relation with multiple sources ([1455b06](https://github.com/souslesens/souslesensVocables/commit/1455b06235f0d119feeeb53f63de152803d45af2))
* **profiles:** add missing quotaModel import ([668994a](https://github.com/souslesens/souslesensVocables/commit/668994a1b9cc78b61956755c336d3ef66e97a125))
* **quota:** update bucket capacity when config changes ([1133840](https://github.com/souslesens/souslesensVocables/commit/1133840444b30204a087e96e5a45d56ea622add5))
* remove only active source nodes when other sources present on whiteboard ([f019185](https://github.com/souslesens/souslesensVocables/commit/f019185bd19eb88b422bb7a8c69a096bed7b7b97))
* replace & with && ([b4e9b57](https://github.com/souslesens/souslesensVocables/commit/b4e9b5755d51a1228d994e74e39f739ebf22f7b6))
* **SPARQL:** fix with and height ([874e4a9](https://github.com/souslesens/souslesensVocables/commit/874e4a98c94d6d119e7f4ad52326103a35f3c350))
* **utils:** correct sleep function and redoIfFailure test ([d87f13e](https://github.com/souslesens/souslesensVocables/commit/d87f13e1e7b1383f956dc6c0c6616ece571118c1))

## [3.1.0](https://github.com/souslesens/souslesensVocables/compare/3.0.0...3.1.0) (2026-03-11)

## [3.0.0](https://github.com/souslesens/souslesensVocables/compare/2.24.1...3.0.0) (2026-02-26)

> [!IMPORTANT]
> Updating to 3.0.0 require a data migration. Execute the following script after upgrade.

```bash
npm run migrate
```


### Features

* **api/config:** return sparqlDownloadLimit ([3dcec4b](https://github.com/souslesens/souslesensVocables/commit/3dcec4b9d4e901da670de52c5fb694adfc1bce12))
* **api:** /v1/rdf/graph: add withImports option to include imports ([cd281bd](https://github.com/souslesens/souslesensVocables/commit/cd281bd8eb7c07aba6750bac2b73a488a61dec9c))
* **api:** add withImports to get graph info with imports ([f6c4892](https://github.com/souslesens/souslesensVocables/commit/f6c48928197c0c8d9a746bafd42d194fd2637463))
* **api:** GET /api/v1/rdf/graph take only offset, and return the next offset ([d86f64b](https://github.com/souslesens/souslesensVocables/commit/d86f64b7500f0733640462d6aff5a87158678e6d))
* **api:** GET rdf/graph includes contributor and import triples ([19d347b](https://github.com/souslesens/souslesensVocables/commit/19d347b4d08d411a61012c98dfb52a49937ce935))
* **api:** GET rdf/graph: contributor is owner, not logged user ([e7d74d4](https://github.com/souslesens/souslesensVocables/commit/e7d74d44ab190894e5188744ecf0bbe7b2729870))
* **app.js:** load upper ontology at start ([da40ae5](https://github.com/souslesens/souslesensVocables/commit/da40ae59310ccb4f7593212a3257e94d5e0e8530))
* **config:** add graphDownloadUrl + reformat file ([62dddcc](https://github.com/souslesens/souslesensVocables/commit/62dddcc53f7529c43418f31b7e4e2dcf57fbfc85))
* **config:** add sparqlDownloadLimit option ([2a849f6](https://github.com/souslesens/souslesensVocables/commit/2a849f6e9eed43faac39f8be0c6b524c2dff95ef))
* **DownloadGraphModal:** display triple number on modal ([8c84db3](https://github.com/souslesens/souslesensVocables/commit/8c84db35992e0c36b82227d5f1f0e08db6078399))
* **DownloadGraphModal:** don't allow xml and ttl download if graph is bigger than limit ([09bae45](https://github.com/souslesens/souslesensVocables/commit/09bae4524c933e2ae79a6571f0b90cc4d14f5b21))
* **DownloadGraphModal:** fetch graphInfo (graph size) at modal open ([c79b5c7](https://github.com/souslesens/souslesensVocables/commit/c79b5c76fbd122ec0903c89fb463dbabbc80cf16))
* **DownloadGraphModal:** remove a formControl to reduce margin ([7fc22a0](https://github.com/souslesens/souslesensVocables/commit/7fc22a0d6fa65bd93ade8b066d34b333821db52c))
* **DownloadGraphModal:** remove unsued method ([0e9fa43](https://github.com/souslesens/souslesensVocables/commit/0e9fa43ee0b08942c3918285075a138eb23b4550))
* **DownloadGraphModal:** uniformize api with sls-py-api ([821eefb](https://github.com/souslesens/souslesensVocables/commit/821eefbba02e36e363dd0d33d5127766edca2ce9))
* **DownloadGraphModal:** use sls-py-api v2 route to download graph ([d48804b](https://github.com/souslesens/souslesensVocables/commit/d48804b6c608164791f7e6222462f0e78101088a))
* **downloadModal:** add import download graph with imports ([3ddbc4b](https://github.com/souslesens/souslesensVocables/commit/3ddbc4bc00cbd81be1850749acafe3a8caae853d))
* **mainapp:** add roundMinMax function ([20eacbc](https://github.com/souslesens/souslesensVocables/commit/20eacbc57a347b8261304ce0af2dfaf93209b451))
* **migartion:** migrate mainConfig.json file to add sparqlDownloadLimit ([8bfeeed](https://github.com/souslesens/souslesensVocables/commit/8bfeeed7da6e2d78a9269af1a85e92e9fec2bbf8))
* **model/rdfData:** add ask method ([fd15dc1](https://github.com/souslesens/souslesensVocables/commit/fd15dc1074fcaf8f0700d4af919d74b90d35ac95))
* **model/rdfData:** add formatTripleToNt method ([4ddd48a](https://github.com/souslesens/souslesensVocables/commit/4ddd48a3eb87ef4e7d1c366a92c4ba242dcc4265))
* **model/rdfData:** add genContributorTriple and genImportTriples method ([283f923](https://github.com/souslesens/souslesensVocables/commit/283f923312f2b0421e028f578a3ae233c467465f))
* remove imports things ([2856883](https://github.com/souslesens/souslesensVocables/commit/28568834182bd19d727f3ea232e3683db811ecc5))


### Bug Fixes

* auth with token ([b296c04](https://github.com/souslesens/souslesensVocables/commit/b296c04ccdae17e0343ded4cc08dc083b2ba3245))
* **axiom:** open by default ([b2ac635](https://github.com/souslesens/souslesensVocables/commit/b2ac635d398efc25c46e73c921d52b7dfce3709a))
* **axioms:** add axiom cache update ([8e81975](https://github.com/souslesens/souslesensVocables/commit/8e819752a8b8c5d78023440136f700646d939fda))
* **axioms:** bug of empty tree ([26774ff](https://github.com/souslesens/souslesensVocables/commit/26774ffa5f1367a4e95910e8a8d6027b00e9d06c))
* **axioms:** cache convertor for addAxioms ([73aa96b](https://github.com/souslesens/souslesensVocables/commit/73aa96bffc49f5765679669b01bf49c469b86a97))
* **axioms:** can choose a class for rootAxiom ([7da1518](https://github.com/souslesens/souslesensVocables/commit/7da1518cdd6e2d95c199f03d1a116d94081684a1))
* **axioms:** connective fixing ([2cfe142](https://github.com/souslesens/souslesensVocables/commit/2cfe142e778a137985d2db7ab84dcf09ad480064))
* **axioms:** contextual get triples ([62017d9](https://github.com/souslesens/souslesensVocables/commit/62017d96ff27f8c951b1e2ed0be3388b71157a35))
* **axioms:** delete triples cache and gestion of blanks nodes fixing ([f51d50e](https://github.com/souslesens/souslesensVocables/commit/f51d50e7e21fd3a77712dce6d30992f671943c0d))
* **axioms:** legend zoom fixing ([6c70eeb](https://github.com/souslesens/souslesensVocables/commit/6c70eeb76b165343576884e3175fbf075ff316b8))
* **axioms:** max 2 nodes per connective + no blank nodes on suggestions ([a7ba3c5](https://github.com/souslesens/souslesensVocables/commit/a7ba3c59ebce156ed79511c0976f4e4aee1fdca2))
* **axioms:** rdf and owl properties inferred type object property correction ([ebb357c](https://github.com/souslesens/souslesensVocables/commit/ebb357c2980f4894979599a61bd1a0b695971e7a))
* **axioms:** repair elastic + repair createClass ([6056b4b](https://github.com/souslesens/souslesensVocables/commit/6056b4b3d4ba7b32167f4df9c8cc28a459d97d0d))
* **axioms:** z-index node infos ([cfb0f0c](https://github.com/souslesens/souslesensVocables/commit/cfb0f0cf3448d8d91c821e5d2223deab938cb87b))
* **axiom:** update add Cache ([1006b66](https://github.com/souslesens/souslesensVocables/commit/1006b66ea62bca4dbbc2d9655e2c86b69d2c665a))
* **common:** copyToClipboard error gestion ([0a0f1dc](https://github.com/souslesens/souslesensVocables/commit/0a0f1dc14a2e4b9d46af3a5beac9e2a0532f876f))
* **ConfigEditor:** sno space in source name can introduce problems ([d43ad7f](https://github.com/souslesens/souslesensVocables/commit/d43ad7f4d70af672654649baf0ace88d8a044afd))
* **Databases:** upload Databases destroy actual knex connexion after update ([f5e57c3](https://github.com/souslesens/souslesensVocables/commit/f5e57c39e1d07b144c92ae81cdff58f4e72cf654))
* **ECMA script:** jest continue ([2a3aa6f](https://github.com/souslesens/souslesensVocables/commit/2a3aa6fc561a1e50f9293d8c228b39c9b8dbee10))
* **ECMA script:** jest continue ([fe6bbea](https://github.com/souslesens/souslesensVocables/commit/fe6bbea0bda0e46e45350109e8ea86050566a3e0))
* **ECMAscript:** cpntinue ([5fb623c](https://github.com/souslesens/souslesensVocables/commit/5fb623ce249c4c012770775c1f356d678443d13d))
* **ECMAScript:** find and replace sloppy defined vars ([dde8e21](https://github.com/souslesens/souslesensVocables/commit/dde8e210775e033ca70c32717d32c6216350db53))
* **ECMAScript:** find and replace sloppy defined vars ([fa49688](https://github.com/souslesens/souslesensVocables/commit/fa49688273504f12c41926ac64f30aff1663a456))
* **ECMAScript:** find and replace sloppy defined vars ([a6f5d0e](https://github.com/souslesens/souslesensVocables/commit/a6f5d0e4ed7aade30099db27c8f9620de3f51df9))
* **ECMAScript:** find and replace sloppy defined vars ([f630683](https://github.com/souslesens/souslesensVocables/commit/f63068381ca91c38d0b3fda2d9c2eaa7eb3a5abf))
* **ECMAScript:** jest continue ([99f00d1](https://github.com/souslesens/souslesensVocables/commit/99f00d10121582a78aeef626e0d4b57a619f5aaf))
* **ECMAScript:** jest continue ([fd36ce5](https://github.com/souslesens/souslesensVocables/commit/fd36ce5f7853053304e144b029803d1f57eb4491))
* **ECMAScript:** jest continue ([5967e8a](https://github.com/souslesens/souslesensVocables/commit/5967e8a0cb040a3a476744be9c78e03db27bdf5c))
* **ECMAScript:** jest continue ([0a3cbc6](https://github.com/souslesens/souslesensVocables/commit/0a3cbc69f2db3daf169034c47ebb275ccecdd3bb))
* **ECMAscript:** manage packages files ([8440006](https://github.com/souslesens/souslesensVocables/commit/8440006a08fbe869ffdb8f289f9b790fea74b741))
* **ecmascript:** remigrate new files ([90b1d16](https://github.com/souslesens/souslesensVocables/commit/90b1d16a64b9d8cdb2034f8181ef3d87ec6e8264))
* **elasticRestProxy:** mdp fixing!! ([fbadca4](https://github.com/souslesens/souslesensVocables/commit/fbadca4aad619f82011c72f3d48b788b3ca45ce2))
* **getTaxonomy:** affinate algorithm and filter blanks nodes from taxonomy ([77f75ec](https://github.com/souslesens/souslesensVocables/commit/77f75ec181ffe4b43b690a70ea46c4f71305eba7))
* **jest:** try fix jest ([11e9cec](https://github.com/souslesens/souslesensVocables/commit/11e9cec8e2294d68f3b3a1707a12a25dad900419))
* **KGqueryNodeInfos:** use it multiple time ([af25da8](https://github.com/souslesens/souslesensVocables/commit/af25da8aeb3533a5db9994256db34285147ca71c))
* **launch.json claude:** supress all useless configs ([afd565a](https://github.com/souslesens/souslesensVocables/commit/afd565af2d190f18f69f332c5f55f51d21529ff2))
* **migrations:** use yargs from yargs/yargs ([d28efc8](https://github.com/souslesens/souslesensVocables/commit/d28efc8d6fd6d17b2e783f4b8b37792ba43653d5))
* **NamedIndividual:** fix shape of namedIndividual more precisely namedIndividual = owl:NamedIndividual explicit or type smthng + no subclassOf ([4491737](https://github.com/souslesens/souslesensVocables/commit/4491737055b13fc8d2dec3a5452a53b204707118))
* **Ontocreator:** UploadFromFileFn was overriding worklflows ([4654805](https://github.com/souslesens/souslesensVocables/commit/465480536d8ed87eb69c2770a04e930f2cc49a72))
* **ontologyModels:** true label for object defined in others ontologies ([10e55e4](https://github.com/souslesens/souslesensVocables/commit/10e55e4d233c0e87d24e6317535868509f0e9eda))
* **remoteCodeRunner:** clean remoteCodeRunner ([48eed0a](https://github.com/souslesens/souslesensVocables/commit/48eed0a20a1b377b622272e74e9652aa334e6042))
* **remoteCodeRunner:** refacto ([471dbc4](https://github.com/souslesens/souslesensVocables/commit/471dbc49ae2681aa3841fb083fc0b66d24c618cb))
* **RemoteCodeRunner:** Security ([97141d7](https://github.com/souslesens/souslesensVocables/commit/97141d7243f200492f4a52c8c8677554375a18d3))
* **searchutil:** ELK queries for exact match without case and for multiple words with and operator ([a8f637c](https://github.com/souslesens/souslesensVocables/commit/a8f637c867b39df01d7fe4c2dc5dae798e164e53))
* **searchUtil:** mulitple space cleaning before search ([8b80cc6](https://github.com/souslesens/souslesensVocables/commit/8b80cc64bc3d86d2234a1aa5599b682ba86f6671))
* **searchWidget:** homogeneize showtopConcepts ([bd69271](https://github.com/souslesens/souslesensVocables/commit/bd692718e7aa7d89e75ac5a6e906791137180f4c))
* **searchwidget:** open tree node fixes ([f4b8921](https://github.com/souslesens/souslesensVocables/commit/f4b8921e64db646196b42c4f746562f4d19baf2c))
* **tripleGenerator:** orderBy for batch reading ([6d5648b](https://github.com/souslesens/souslesensVocables/commit/6d5648bb923deb90b7b44ebd14cbb9d99d61aa03))

### [2.24.1](https://github.com/souslesens/souslesensVocables/compare/2.24.0...2.24.1) (2026-02-02)


### Bug Fixes

* **Databases:** upload Databases destroy actual knex connexion after update ([da852b1](https://github.com/souslesens/souslesensVocables/commit/da852b17bd3c0b623dfc506ba7a8f68a50a9d2ce))

## [2.24.0](https://github.com/souslesens/souslesensVocables/compare/2.23.1...2.24.0) (2026-02-02)


### Bug Fixes

* **databases:** treat select !='*' case for order by ([af3f43d](https://github.com/souslesens/souslesensVocables/commit/af3f43db58e90b0f1a3bec839b64a23d6ad303b6))
* **DownloadGraphModal:**  add section on turtle and xml for ontologies where there isn't ([24c047f](https://github.com/souslesens/souslesensVocables/commit/24c047f9117722029af426e9baeb8df249d921b3))
* **downloadgraphmodal:** lint ([aaea023](https://github.com/souslesens/souslesensVocables/commit/aaea02367638c1f5193ae5195e57fbaf5fe5302e))
* **mappingColumnGraph:** jsdoc ([448c66e](https://github.com/souslesens/souslesensVocables/commit/448c66ed84454d6cf848d414a42b0011ea1551a9))
* **sourceSelector:** source Selector bug when group end by '/' ([81e2fe4](https://github.com/souslesens/souslesensVocables/commit/81e2fe4c4eafeae895e17027b6817188f7c7315b))
* **sparql_common:** missing var ([a112b51](https://github.com/souslesens/souslesensVocables/commit/a112b51ffab256a2bde0df572ee24f85d58cd19b))
* **tripleGenerator:** orderBy for batch reading ([790e7d3](https://github.com/souslesens/souslesensVocables/commit/790e7d30671e15196a887079384956a779e6280a))

### [2.23.1](https://github.com/souslesens/souslesensVocables/compare/2.23.0...2.23.1) (2026-01-06)


### Bug Fixes

* **uploadModal:** on Ontocreator tool ([589154d](https://github.com/souslesens/souslesensVocables/commit/589154dc01f9c32af216fceb56b45ac3ba1c2473))

## [2.23.0](https://github.com/souslesens/souslesensVocables/compare/2.22.0...2.23.0) (2026-01-06)

## [2.22.0](https://github.com/souslesens/souslesensVocables/compare/2.21.0...2.22.0) (2025-12-23)

> [!IMPORTANT]
> Updating to 2.22.0 require a data migration. Execute the following script after upgrade.

```bash
npm run migrate
```


### Features

* **migrations:** add missing tokens to users ([9f5656f](https://github.com/souslesens/souslesensVocables/commit/9f5656f3fbdbd8e2c3e10973ba647189b34117a3))
* **model/tools:** add publicTool boolean to the NATIVE_TOOLs const ([36a2986](https://github.com/souslesens/souslesensVocables/commit/36a2986c370e7099588ebb664c40e35bcdbe0b4d))
* **model/users:** add option to get users from users table and not view ([ef4ddc6](https://github.com/souslesens/souslesensVocables/commit/ef4ddc60431e30f11486c2ebe3a144804f092661))


### Bug Fixes

* **Lineage:** pass apiUrl to the download component ([467a896](https://github.com/souslesens/souslesensVocables/commit/467a89688d2a7c1dc6a78d47fecb7246400e583e))
* **mainapp:** fix typing error ([00d8fa2](https://github.com/souslesens/souslesensVocables/commit/00d8fa2ee1ea494304e86df224a8b13f2aebf2b3))
* **mainapp:** pass apiUrl to uploadGraphModal on configEditor ([0393bfc](https://github.com/souslesens/souslesensVocables/commit/0393bfcce8dd4d07f53d1367b686c63559b3a6c1))

## [2.21.0](https://github.com/souslesens/souslesensVocables/compare/2.20.0...2.21.0) (2025-12-11)


### ⚠ BREAKING CHANGES

* **api/mainapp:** DELETE route can't have a body, pass source with query

### Features

* **mainapp:** add an error state to the ButtonWithConfirmation ([a0b54a0](https://github.com/souslesens/souslesensVocables/commit/a0b54a0f035a7aa01bb7cbefe29fcb607252c382))
* **mainapp:** ButtonWithConfirmation have a spinner at loading state ([5a69dff](https://github.com/souslesens/souslesensVocables/commit/5a69dff58dfba9c807ae98b1bfae8e81757c06f4))
* **mainapp:** graph-management display an error when delete btn fail ([61c4039](https://github.com/souslesens/souslesensVocables/commit/61c4039217cc68f1479a0d1ac4cb407c8f396ef4))
* **mainapp:** graphManagement: reload graphSize on upload / delete ([6fe0197](https://github.com/souslesens/souslesensVocables/commit/6fe019726bf6ccdca17d8228a5f343298c77f92c))
* **model/rdfData:** deleteGraphWithApi method ([bd8b5a1](https://github.com/souslesens/souslesensVocables/commit/bd8b5a1429907f6ed0125bbead1d86f1598da8c9))


### Bug Fixes

* **api/mainapp:** DELETE route can't have a body, pass source with query ([52a3919](https://github.com/souslesens/souslesensVocables/commit/52a3919932a396cea3e7fbe06eeee496b64545ff))

## [2.20.0](https://github.com/souslesens/souslesensVocables/compare/2.19.0...2.20.0) (2025-12-05)


### Features

* **api:** DELETE /rdf/graph route ([444a657](https://github.com/souslesens/souslesensVocables/commit/444a657335a1ba746c11ba41529698e92b455ee1))
* **appjs/UploadGraphModal:** add a processing state ([db98519](https://github.com/souslesens/souslesensVocables/commit/db985197234345731288408bb21008a7e727c021))
* **graph-management:** add a Delete Graph button ([da9f739](https://github.com/souslesens/souslesensVocables/commit/da9f7394c3f59a366932c703ce690e70b7d01c24))
* **mainapp/DownloadGraphModal:** add a processing step ([8530e79](https://github.com/souslesens/souslesensVocables/commit/8530e79f925ecb785aafcd35ca95da0ea8a140aa))

## [2.19.0](https://github.com/souslesens/souslesensVocables/compare/2.18.0...2.19.0) (2025-11-14)


### Features

* **userSettings:** add docs ([ccc66c0](https://github.com/souslesens/souslesensVocables/commit/ccc66c003d22c381c4d8b97b5259fcffbcbd05b1))
* **userSettings:** Rename Profile to API Token ([cb42cc3](https://github.com/souslesens/souslesensVocables/commit/cb42cc3693cacb93563973e556a5b3783bf1d6b2))

## [2.18.0](https://github.com/souslesens/souslesensVocables/compare/2.17.0...2.18.0) (2025-11-07)

> [!IMPORTANT]
> Updating to 2.18.0 require a data migration. Execute the following script after upgrade.

```bash
npm run migrate
```


### ⚠ BREAKING CHANGES

* **api:** add format parameters to the exec query

### Features

* add UserSettings link on user-menu ([5f9b4a2](https://github.com/souslesens/souslesensVocables/commit/5f9b4a2962ec096d8f30af41a706b91f3b771b0f))
* **api:** add format parameters to the exec query ([43acd7c](https://github.com/souslesens/souslesensVocables/commit/43acd7cec3410369caa4db3614694f18b4484a22))
* rename UserManagement to UserSettings ([4e880bb](https://github.com/souslesens/souslesensVocables/commit/4e880bbc95b1b28d79132ef78cd8b145ef020370))


### Bug Fixes

* **auth:** auth0: fetch groups only if useAuth0Roles ([f29b997](https://github.com/souslesens/souslesensVocables/commit/f29b99745332da78fb23f6150b3acf7995eb3f1e))
* **auth:** auth0: fix logout url ([2ac14d1](https://github.com/souslesens/souslesensVocables/commit/2ac14d1d91395504c2adffa200ebec75317fe05f))
* **model/databases:** batchSelectGenerator take a connection, not a databaseId ([5eca546](https://github.com/souslesens/souslesensVocables/commit/5eca5460ead805efe00fba436f0a014a2e33c2da))

## [2.17.0](https://github.com/souslesens/souslesensVocables/compare/2.16.0...2.17.0) (2025-10-28)

> [!IMPORTANT]
> Updating to 2.17.0 require a data migration. Execute the following script after upgrade.

```bash
npm run migrate
```


### ⚠ BREAKING CHANGES

* **model/databases:** replace refreshConnection with refreshAdminConnection and refreshUserConnection
* **model/databases:** batchSelect function take a database connection instead of a database id
* **model/databases:** query function take a database connection instead of a database id
* **model/databases:** replace getConnection with getUserConnection and getAdminConnection

### Features

* **api:** /api/v1/database/{id} return info only if database is allowed. ([5b3a2d5](https://github.com/souslesens/souslesensVocables/commit/5b3a2d5b66f4212bdf8839afd9457b352ba99675))
* **api:** /api/v1/databases return authorized databases ([ee627a1](https://github.com/souslesens/souslesensVocables/commit/ee627a10686246bf435680c8b17e7dcf2a84c215))
* **api:** /api/v1/test/{id} use getAdminConnection to connect to the database ([4e8e080](https://github.com/souslesens/souslesensVocables/commit/4e8e080dd8ebc04fa4825a8f9d4e3363ba00d322))
* **appjs:** add Allowed Databases form tho the profile form ([4075bbd](https://github.com/souslesens/souslesensVocables/commit/4075bbd0b5956a0858ca7bdcf48f2fc8890c61d7))
* **appjs:** add allowedDatabases to the data model ([e91b074](https://github.com/souslesens/souslesensVocables/commit/e91b074f8d106d272c7b00abfe27a85686aec3c9))
* **appjs:** add useDatabase hook to get all databases ([3d87dd9](https://github.com/souslesens/souslesensVocables/commit/3d87dd9c7c75d88464bc9ca077ae3b508cac4835))
* **appjs:** better render databases value on the allowed databases form ([0a30451](https://github.com/souslesens/souslesensVocables/commit/0a304513c49a01944cab2f881714bd1d7d8ca27f))
* **migrations:** add allowed_databases column to profiles table ([d354a52](https://github.com/souslesens/souslesensVocables/commit/d354a52c06bd444ebddb0fb8ffb520b95f8302ba))
* **model/databases:** add a batchSelectGenerator function ([e51f17b](https://github.com/souslesens/souslesensVocables/commit/e51f17b38da2376362ceb7fa52f40046cd05ed70))
* **model/databases:** add isDatabaseAllowed function to check if a user can access a database ([969b107](https://github.com/souslesens/souslesensVocables/commit/969b1078232ca6d9246203a9b3ef74a9a9ac9dfc))
* **model/databases:** batchSelect function take a database connection instead of a database id ([293965b](https://github.com/souslesens/souslesensVocables/commit/293965b00201ad766f0b76405ac007770c3039b3))
* **model/databases:** query function take a database connection instead of a database id ([a9b6857](https://github.com/souslesens/souslesensVocables/commit/a9b685733bf261c731a792b03d54e2dd155e65db))
* **model/databases:** replace getConnection with getUserConnection and getAdminConnection ([19dbc9d](https://github.com/souslesens/souslesensVocables/commit/19dbc9d78e34dff29c92bdc5c922dcc9547b2268))
* **model/databases:** replace refreshConnection with refreshAdminConnection and refreshUserConnection ([d9fc0bc](https://github.com/souslesens/souslesensVocables/commit/d9fc0bcbb5737d8a07a3f8574cd097ccc2a87697))
* use getUserConnection on KGbuilder ([775530b](https://github.com/souslesens/souslesensVocables/commit/775530b9d0f7515680c3cb6f1ddf97b5020e4057))
* **utils:** add redoIfFailure function ([bb7596e](https://github.com/souslesens/souslesensVocables/commit/bb7596e1e44328d9e664f4cf1277ee1466aef8aa))


### Bug Fixes

* **api:** remove /api/v1/kg/database route ([731730b](https://github.com/souslesens/souslesensVocables/commit/731730b990df58b39a5a53509d6f6565cc9e4276))
* **mainapp:** fix filterSearchBar function on user table ([b11b441](https://github.com/souslesens/souslesensVocables/commit/b11b441d4a7abdaed2ecd2be070174736a71bb8c))
* **migrations:** remove console.log ([bfdcb3c](https://github.com/souslesens/souslesensVocables/commit/bfdcb3c569005b0ea55cc3bffeda3865ed3f2cdb))
* **migrations:** sort migrations script with -V (sort by version number) ([1efec87](https://github.com/souslesens/souslesensVocables/commit/1efec871f2d97eda3a950802e65199efab68af9e))
* **model/database:** always sort query results in batchSelect ([07f2a12](https://github.com/souslesens/souslesensVocables/commit/07f2a12635944a804cddae6491941249192481de))
* **model/databases:** remove databaseID from batchSelect and recurseBatchSelect functions ([d465035](https://github.com/souslesens/souslesensVocables/commit/d465035e54a56355043bda5af7a75b23c33e18ad))
* **model/databases:** s/getAdminConnection/getAdminRestrictedConnection/ ([57a7ca6](https://github.com/souslesens/souslesensVocables/commit/57a7ca6e9da9742f79d772e004e0f2a1a6b678c7))

## [2.16.0](https://github.com/souslesens/souslesensVocables/compare/2.15.0...2.16.0) (2025-10-20)

> [!IMPORTANT]
> Updating to 2.16.0 require a data migration. Execute the following script after upgrade.

```bash
npm run migrate
```


### Features

* **auth0:** add useAuth0Roles option to use or not auth0 roles as sls profiles ([edbe3b9](https://github.com/souslesens/souslesensVocables/commit/edbe3b978b9c0a4f3cd0a34c70f97a515e03813d))
* **auth:** customize auth0 username (nickname, email or name) ([b9ad596](https://github.com/souslesens/souslesensVocables/commit/b9ad596eeef10479d9e8abcaa84abc0593df267e))
* **migrations:** add usernameMapping and useAuth0Roles to mainConfig.json ([f70146a](https://github.com/souslesens/souslesensVocables/commit/f70146a8003905472225b62da497bbb46a393948))


### Bug Fixes

* **model/config:** don't deepPartial auth0 config ([f6d3dc7](https://github.com/souslesens/souslesensVocables/commit/f6d3dc73528c13824b8335cb1e4ebb30275c4d6f))

## [2.15.0](https://github.com/souslesens/souslesensVocables/compare/2.14.2...2.15.0) (2025-09-25)


### Features

* **ConfigEditor:** move editable and published switches ([3d5dcfa](https://github.com/souslesens/souslesensVocables/commit/3d5dcfa0f00e2dbf926db57e06affb051f073eaa))
* download all external libraries locally ([df76753](https://github.com/souslesens/souslesensVocables/commit/df767536ee89c1ce3e77150d75fabddbba91d548))
* **mainapp:** change Create Database button to Register Database ([5e50bfc](https://github.com/souslesens/souslesensVocables/commit/5e50bfc2175584fadf1e7c7b581417e7891a7829))
* **mainapp:** ConfigEditor User: add filters to filter on profiles ([c6aefc8](https://github.com/souslesens/souslesensVocables/commit/c6aefc88a8acd24e4230fc10680d06f471d74530))
* **mainapp:** display error message when uploading bad json source ([fa5e5e7](https://github.com/souslesens/souslesensVocables/commit/fa5e5e74387a9a944aeb218d37a3c1177fc52faf))
* **mainapp:** improve JSON.parse error message ([d8b2dbc](https://github.com/souslesens/souslesensVocables/commit/d8b2dbcaee04e419eb6761055f06adfb15aadce6))
* **mainapp:** move editable and published switch from Source editor modal ([e043831](https://github.com/souslesens/souslesensVocables/commit/e0438319a4208573f54f60bb44ce0bcc3de07cf4))
* **scripts:** update init_configs.js script ([b15f413](https://github.com/souslesens/souslesensVocables/commit/b15f41368a6f896e0946aaec2fbf9854b014d60c))


### Bug Fixes

* **api:** add id to API doc ([65fbd09](https://github.com/souslesens/souslesensVocables/commit/65fbd09e14286790f871975efc03553b2ed7c0c6))
* **api:** users/data/{id}/exec if no params are passed ([675e3c1](https://github.com/souslesens/souslesensVocables/commit/675e3c166fb22de38969c84ea2dccbc2c8a9b92d))
* **ConfigEditor:** fix database search ([6858e1a](https://github.com/souslesens/souslesensVocables/commit/6858e1a23c5b46f63a2b2e1f7244d017761602f2))
* **external:** move jquery to jquery directory ([220bf0e](https://github.com/souslesens/souslesensVocables/commit/220bf0e9f2088d286b023273ff38f89bd0984fd6))
* **model/users:** fix deleteUserAccount function ([369a53a](https://github.com/souslesens/souslesensVocables/commit/369a53ab173684789237f950394a823676ce6a40))

### [2.14.2](https://github.com/souslesens/souslesensVocables/compare/2.14.1...2.14.2) (2025-07-24)


### Bug Fixes

* **model/tools:** reload availableToolsNames ([be641c2](https://github.com/souslesens/souslesensVocables/commit/be641c27bbb2ad4325208e58bcce8df4c24cc438))

### [2.14.1](https://github.com/souslesens/souslesensVocables/compare/2.14.0...2.14.1) (2025-07-24)


### Bug Fixes

* **configEditor:** fix mainConfig.json updates when a plugin change ([fd2cc4c](https://github.com/souslesens/souslesensVocables/commit/fd2cc4c74604f10b3b17f3bae097eb36c3a71438))

## [2.14.0](https://github.com/souslesens/souslesensVocables/compare/2.13.1...2.14.0) (2025-07-18)


### Features

* **api:** add /users/me to get the current logged user ([98b567e](https://github.com/souslesens/souslesensVocables/commit/98b567eca0e86c0d93b22f21bfd70a0654e30465))


### Bug Fixes

* **api:** fix /users/me route for disabled auth ([874bbdf](https://github.com/souslesens/souslesensVocables/commit/874bbdf363698b95a0674464dfde8319c5d413ca))
* **mainapp:** PluginsForm ([a11fa30](https://github.com/souslesens/souslesensVocables/commit/a11fa300d473c0116fd92f718dded6a6256bf378))
* **model/tools:** correctly unlink the plugin symlinks when removing a repository ([6e356d4](https://github.com/souslesens/souslesensVocables/commit/6e356d4c112dc83b2b2b46cef2f42351d00b51bf))
* **plugins:** cleanup tools_available from mainConfig.json at PUT or DELETE ([3ae6e58](https://github.com/souslesens/souslesensVocables/commit/3ae6e5821c6b4ef15fab33143efb09fb14a6e3f7))

### [2.13.1](https://github.com/souslesens/souslesensVocables/compare/2.13.0...2.13.1) (2025-07-09)

## [2.13.0](https://github.com/souslesens/souslesensVocables/compare/2.12.2...2.13.0) (2025-07-08)

### [2.12.2](https://github.com/souslesens/souslesensVocables/compare/2.12.1...2.12.2) (2025-07-02)

### [2.12.1](https://github.com/souslesens/souslesensVocables/compare/2.12.0...2.12.1) (2025-07-02)

## [2.12.0](https://github.com/souslesens/souslesensVocables/compare/2.11.1...2.12.0) (2025-07-01)


### Features

* **api:** add a logged user route to fetch the prefixes ([f0c20ac](https://github.com/souslesens/souslesensVocables/commit/f0c20ac4b130499545cabda718ab8e8f1290c4dd))
* **mainapp:** add the Group column to GraphManagement ([808e8d4](https://github.com/souslesens/souslesensVocables/commit/808e8d441d827ef2ab5dbd35cd20343ad47338eb)), closes [#1359](https://github.com/souslesens/souslesensVocables/issues/1359)
* **mainapp:** add the Triple unit for the Graph Size column in GraphManagement ([76f6dc5](https://github.com/souslesens/souslesensVocables/commit/76f6dc59a3ae690fcc595d0b44ecf150c3d07016)), closes [#1360](https://github.com/souslesens/souslesensVocables/issues/1360)


### Bug Fixes

* **deflate.js:** remove onmessage and onconnect + don't call function ([f800339](https://github.com/souslesens/souslesensVocables/commit/f8003391b3fffca317c9244666e64880401510d9))
* **mainapp:** correctly sort the date in the Logs table view ([23cee7d](https://github.com/souslesens/souslesensVocables/commit/23cee7d1b8b7b691da2163a5dccc7909fe764360))

### [2.11.1](https://github.com/souslesens/souslesensVocables/compare/2.11.0...2.11.1) (2025-06-25)

## [2.11.0](https://github.com/souslesens/souslesensVocables/compare/2.10.0...2.11.0) (2025-06-25)

## [2.10.0](https://github.com/souslesens/souslesensVocables/compare/2.9.0...2.10.0) (2025-06-17)


### Features

* **api/users:** /profiles return all profiles if user is admin ([ef78756](https://github.com/souslesens/souslesensVocables/commit/ef78756ae3dcce9e3f58645d2055cb3d8188e279))
* **api/users:** /users return all users if user is admin ([213f9d3](https://github.com/souslesens/souslesensVocables/commit/213f9d3014cbd295f5b988340dd54df1483c388a))


### Bug Fixes

* **model/user:** isAdmin always return true if auth is disabled ([2895ea5](https://github.com/souslesens/souslesensVocables/commit/2895ea56b52d43c780b6f50f12d64fc292997215))

## [2.9.0](https://github.com/souslesens/souslesensVocables/compare/2.8.0...2.9.0) (2025-06-10)


### Features

* add sparql exec route ([eb900ec](https://github.com/souslesens/souslesensVocables/commit/eb900ec6c0ac261664dae228176fc44218091d9d)), closes [#1173](https://github.com/souslesens/souslesensVocables/issues/1173)

## [2.8.0](https://github.com/souslesens/souslesensVocables/compare/2.7.0...2.8.0) (2025-06-06)

> [!IMPORTANT]
> Updating to 2.8.0 require a data migration. Execute the following script after upgrade.

```bash
npm run migrate
```


### Features

* add links to profiles from the users table ([3691421](https://github.com/souslesens/souslesensVocables/commit/369142122b2d5f2546a046d37c2a51e9304cd18f)), closes [#1263](https://github.com/souslesens/souslesensVocables/issues/1263)
* add modification date to UserData ([3f59a93](https://github.com/souslesens/souslesensVocables/commit/3f59a9361b7dff8714ba4b020bf7827b42602d8f)), closes [#1205](https://github.com/souslesens/souslesensVocables/issues/1205)
* add readwrite to userData ([b81a646](https://github.com/souslesens/souslesensVocables/commit/b81a6462ec6146316755c0a2216d29f3c5616f3b))
* **configEditor:** add group:xxx function on searchbar ([e72b30b](https://github.com/souslesens/souslesensVocables/commit/e72b30b191922443c626386234437b86e987b663))
* **ConfigEditor:** select to help filtering groups ([d04afa6](https://github.com/souslesens/souslesensVocables/commit/d04afa669e1f64a67a176c6f14c19e82dad62825))


### Bug Fixes

* **api/userData:** fix GET/PUT/DELETE permissions on userData routes ([591ba72](https://github.com/souslesens/souslesensVocables/commit/591ba723ef30df9e7e7d58a5bf05acebb76a39a2))
* **api/userData:** fix getting data where data_content is into a file ([0c9f231](https://github.com/souslesens/souslesensVocables/commit/0c9f23128de0f89d6218b8c3b0a00489f5f7292b))
* Avoid getting a userdata belonging to someone else ([83b813e](https://github.com/souslesens/souslesensVocables/commit/83b813e33685bbe451b4453fa69c296fceb64f62))
* **ConfigEditor:** Filters by groups ([57e19ab](https://github.com/souslesens/souslesensVocables/commit/57e19abb67efa9aeaee5739bc69524fafbbf4ca1))
* **openApi:** userDataContent can be any json ([480d322](https://github.com/souslesens/souslesensVocables/commit/480d322fe91091a4fcd42e18f56b46b682e50081))
* owner can access and modify his data ([644cfff](https://github.com/souslesens/souslesensVocables/commit/644cfffbc40f5d420d937e4e5740b23d1f66d4db))
* round graph size values ([8a93ef4](https://github.com/souslesens/souslesensVocables/commit/8a93ef48aa4d76b3b6275bb28a169f0b3f4ae7d1)), closes [#1336](https://github.com/souslesens/souslesensVocables/issues/1336)

## [2.7.0](https://github.com/souslesens/souslesensVocables/compare/2.6.0...2.7.0) (2025-05-26)


### Bug Fixes

* do not block loading sources if a source is invalid ([a7aa51c](https://github.com/souslesens/souslesensVocables/commit/a7aa51c3317af91573ff4af15e56ecd6220692ed))

## [2.6.0](https://github.com/souslesens/souslesensVocables/compare/2.5.1...2.6.0) (2025-05-22)

### [2.5.1](https://github.com/souslesens/souslesensVocables/compare/2.5.0...2.5.1) (2025-05-21)


### Bug Fixes

* **api/userData:** parse user.id as int ([e3d3438](https://github.com/souslesens/souslesensVocables/commit/e3d3438237d6f28d8e88ef248e33791b618e56aa))

## [2.5.0](https://github.com/souslesens/souslesensVocables/compare/2.4.2...2.5.0) (2025-05-15)

### [2.4.2](https://github.com/souslesens/souslesensVocables/compare/2.4.1...2.4.2) (2025-03-31)

### [2.4.1](https://github.com/souslesens/souslesensVocables/compare/2.4.0...2.4.1) (2025-03-28)


### Bug Fixes

* fix mappingModeler load for no source ,icons size and import export JSON for mappingModeler

## [2.4.0](https://github.com/souslesens/souslesensVocables/compare/2.3.0...2.4.0) (2025-03-28)


### Bug Fixes

* **authentication:** create use account if not exists when first login with keycloak ([3338e3e](https://github.com/souslesens/souslesensVocables/commit/3338e3e8b9f02bb3fed410497b91c4714fd5edf5))
* return the data_content with userData ([2a54da4](https://github.com/souslesens/souslesensVocables/commit/2a54da4fffcf9d4238079119b08268135f7c71d8))

## [2.3.0](https://github.com/souslesens/souslesensVocables/compare/2.2.1...2.3.0) (2025-03-24)

> [!IMPORTANT]
> Updating to 2.3.0 require a data migration. Execute the following script after upgrade.

```bash
npm run migrate
```


### Features

* add a base URI to sources ([5ad0428](https://github.com/souslesens/souslesensVocables/commit/5ad0428e9c79909314258a54360ecbbf98d89760)), closes [#1104](https://github.com/souslesens/souslesensVocables/issues/1104)
* add a cancel button to graph upload ([4afa84b](https://github.com/souslesens/souslesensVocables/commit/4afa84bb21aad17393a2d870b0cb44479af00716))
* add a create source with upload graph button ([33c7e1f](https://github.com/souslesens/souslesensVocables/commit/33c7e1fb3a0a78cf2a3af86f391aa132499781a1)), closes [#1172](https://github.com/souslesens/souslesensVocables/issues/1172)
* add a new architecture schema ([456f840](https://github.com/souslesens/souslesensVocables/commit/456f840793ae7c9a2370571cdab01c5e1df502bc))
* add a procedure to convert docx to markdown ([c926775](https://github.com/souslesens/souslesensVocables/commit/c92677545dc00516f4bd076a37bc79612de02ab0))
* add data_tool and data_source on usersData ([921e81c](https://github.com/souslesens/souslesensVocables/commit/921e81cf57899696aa611926926c28be4b65d858))
* add details to installation procedure ([a1bbbf8](https://github.com/souslesens/souslesensVocables/commit/a1bbbf8c3f3cf6baf971c934ed212f5421f3b0bb))
* add filters on userData ([7171524](https://github.com/souslesens/souslesensVocables/commit/7171524be8e8a4236eeff57142995ed2d8bf3679))
* add icons for profile.ishared ([15dfac6](https://github.com/souslesens/souslesensVocables/commit/15dfac654c91ad3efa602d94fb2709703c4eb81d))
* add JSDoc to documentation ([93f0558](https://github.com/souslesens/souslesensVocables/commit/93f05589e25bdc1349569fd08a83820e3d3c889f))
* Add KGBuilder tutorial ([bf36739](https://github.com/souslesens/souslesensVocables/commit/bf367397e7cd6b81dbd112f9c7108c78c41cc115))
* add new tools tests ([0438e15](https://github.com/souslesens/souslesensVocables/commit/0438e155c4fe076ee9b356f72e2ad6b7a065dfd9))
* add shared_users boolean on profiles ([96c4056](https://github.com/souslesens/souslesensVocables/commit/96c4056a82ff209bd5cecc7da9e9ad3f909e4fba)), closes [#1080](https://github.com/souslesens/souslesensVocables/issues/1080)
* add source creation message ([dd74161](https://github.com/souslesens/souslesensVocables/commit/dd74161b7e3c0686879f953050d40cf02f0dad3a)), closes [#1165](https://github.com/souslesens/souslesensVocables/issues/1165)
* add source creation modal at source upload ([bdcac48](https://github.com/souslesens/souslesensVocables/commit/bdcac48ea0cbd99263d4582b6ac1b4da26a8f68a))
* add the possibility to upload graph add source creation ([aad4f7e](https://github.com/souslesens/souslesensVocables/commit/aad4f7ee58c73d25398e61029f1421126c63e29a)), closes [#1076](https://github.com/souslesens/souslesensVocables/issues/1076)
* add tools tests ([d7a31f4](https://github.com/souslesens/souslesensVocables/commit/d7a31f49dd24e0a0486d0c8ddd7422e164eebe80))
* **api:** adapt the /log routes to not use the symlink ([bb209b8](https://github.com/souslesens/souslesensVocables/commit/bb209b8009d094085252ab8964da13b0f4369dbc))
* **api:** add the description for each register API tags ([b0be329](https://github.com/souslesens/souslesensVocables/commit/b0be32964aa7c3c84565defc37164bb9d2921602))
* **api:** prevent passing an empty password ([23cbde1](https://github.com/souslesens/souslesensVocables/commit/23cbde1c69508701b77668806385321b491fa78c))
* **api:** returns userData identifier when the insert was successul ([4eec8dc](https://github.com/souslesens/souslesensVocables/commit/4eec8dc15c22c2ff9e1157be3766b2f2a5e5067a))
* better toc ([ab351dc](https://github.com/souslesens/souslesensVocables/commit/ab351dcbabdd9fcd6484b13b4aaa016cf9d79995))
* **bin:** adapt the logger with the new logs section in mainConfig ([35caeec](https://github.com/souslesens/souslesensVocables/commit/35caeec7aa04c77781e3f0b8199e14beb8ba0e19))
* check that baseUri end with / or # ([c3f18ff](https://github.com/souslesens/souslesensVocables/commit/c3f18ffe3616376d411eb6c4a9de0595692f0612))
* **config:** add the userData section in mainConfig ([de9e88b](https://github.com/souslesens/souslesensVocables/commit/de9e88b8308dc451cfed8c97766983996d9c0fa3))
* **config:** replace the logDir option with a logs object ([f5a2dde](https://github.com/souslesens/souslesensVocables/commit/f5a2dde2e42b1521fb00677fa848c2233df19d78))
* filter on data_group for usersData api ([37a9434](https://github.com/souslesens/souslesensVocables/commit/37a9434f1774216fdededbe1ea3b8f0013a1ed98)), closes [#1187](https://github.com/souslesens/souslesensVocables/issues/1187)
* filter on data_type for usersData api ([4f64149](https://github.com/souslesens/souslesensVocables/commit/4f64149d93e36351870423d92331a4930e499b11)), closes [#1195](https://github.com/souslesens/souslesensVocables/issues/1195)
* **mainapp:** ConfigEditor: graphUri and baseUri are URLs ([933533f](https://github.com/souslesens/souslesensVocables/commit/933533fcff16e0b8aeb5088e55f143b44edbdb1c))
* **mainapp:** improve user form password label ([61f0cb3](https://github.com/souslesens/souslesensVocables/commit/61f0cb366f51d12c1071470e54de48b5de8f5f72))
* **mainapp:** make login and password required in user form ([080932d](https://github.com/souslesens/souslesensVocables/commit/080932d5687d7f8113135eb985e4c92651983827))
* **model:** remove the data_content field from the view user_data_list ([acef57b](https://github.com/souslesens/souslesensVocables/commit/acef57ba4516bb0750e297789c57ef69e77a798c))
* take isShared in account in api/users route ([d2dd552](https://github.com/souslesens/souslesensVocables/commit/d2dd552ff9f4f30794179a01a267eddf10c6ff35)), closes [#1080](https://github.com/souslesens/souslesensVocables/issues/1080)
* upgrade libs ([1c4aace](https://github.com/souslesens/souslesensVocables/commit/1c4aacecc27a10c5a86a74ef5b512649caa220c6))
* upgrade lint libs ([8b45661](https://github.com/souslesens/souslesensVocables/commit/8b4566115acb1aaff87c04d1e989489e4daecc35))
* upgrade some js libs ([f00143a](https://github.com/souslesens/souslesensVocables/commit/f00143a7ceda99dadda265042310efb4a4409f98))
* upgrade to node 22 ([c4effb5](https://github.com/souslesens/souslesensVocables/commit/c4effb5690c6837c8eac571fb7abfe5f8baa99fc))
* upgrade vite ([1bf1059](https://github.com/souslesens/souslesensVocables/commit/1bf1059fec678d5081b880078901ee7c360ab47f))
* upload a graph from URL ([051a39b](https://github.com/souslesens/souslesensVocables/commit/051a39bb5fbe1ad4b5a16c7aa17087b78547ebe7)), closes [#1077](https://github.com/souslesens/souslesensVocables/issues/1077)
* **userData:** allow to store the data_content on the file system ([e524ff8](https://github.com/souslesens/souslesensVocables/commit/e524ff8d9ce8d499f0feda4390d91bee1c9a4e58))
* **userData:** do not allow content over the maximum size with database ([7295b2d](https://github.com/souslesens/souslesensVocables/commit/7295b2d8ed9ab86a02e5f17691e90d837b79c422))


### Bug Fixes

* adapt title for user creation ([6919be8](https://github.com/souslesens/souslesensVocables/commit/6919be848b1b0a56596181d8b9ff7848aceda651))
* add misssing useMemo deps ([d9cf647](https://github.com/souslesens/souslesensVocables/commit/d9cf6477f39d8ca737e27c35859cc0ffc4f51905))
* **api:** add the missing tags for /triples2rdf and /users/{id} routes ([98e4c47](https://github.com/souslesens/souslesensVocables/commit/98e4c47255407895c0a208917f935c79902dc49f))
* better handling git message ([bd49572](https://github.com/souslesens/souslesensVocables/commit/bd49572ecff274d4c28b2228b29977a54bb977a3))
* complete api doc for userData ([fa8d769](https://github.com/souslesens/souslesensVocables/commit/fa8d76983666dbd12a2bf52bcfeb55fb473742f8))
* correct some eslint errors ([5476d97](https://github.com/souslesens/souslesensVocables/commit/5476d97e7737ac877cf3ce9d27a8b8932f416d59))
* do not make special case on admin on non-admin routes ([9f3f144](https://github.com/souslesens/souslesensVocables/commit/9f3f144c38366aca67613c1360f911c54072f7ff))
* don't let users delete other people's data ([2488a77](https://github.com/souslesens/souslesensVocables/commit/2488a77ffa822bdc78d67cc871bdaa449bae0965))
* fixed some errors in api and model ([685ee25](https://github.com/souslesens/souslesensVocables/commit/685ee25d68989fee3e51d7e0e1aee246868892c5))
* fixed some errors in bin ([0f6e704](https://github.com/souslesens/souslesensVocables/commit/0f6e70461c3912259ff322ce194a8b5d0c477d63))
* **jsdoc:** exclude lineage_whiteboard.js (broken jsdocs) ([8fd013a](https://github.com/souslesens/souslesensVocables/commit/8fd013aa7dde3fd483c74e771387d468971a682a))
* **mainapp:** close icon for close button in UploadGraphModal ([f087db8](https://github.com/souslesens/souslesensVocables/commit/f087db80c941bb6d529f881ed22b0356925c2bf2))
* **mainapp:** do not send blank password on edit ([6fc74ea](https://github.com/souslesens/souslesensVocables/commit/6fc74ea3df6092e118c0890378206dfe5dbc1376))
* **mainapp:** use the Alert widget with the ProfilesTable component ([5669948](https://github.com/souslesens/souslesensVocables/commit/5669948c21f3daa87042e861f9351769bd637bf4))
* move tutorials section to user documentation ([0707fea](https://github.com/souslesens/souslesensVocables/commit/0707fea4da3e90477ac25fcca34b0c7dc379a98b))
* open graph in new tab ([395a65c](https://github.com/souslesens/souslesensVocables/commit/395a65c2d33bd75313b0772d2b877700eaa78c33))
* remove dead code ([27d0ee4](https://github.com/souslesens/souslesensVocables/commit/27d0ee46e71b45c19f287d7c4cb9c5add3807356))
* remove duplicate dependencies ([8ea587b](https://github.com/souslesens/souslesensVocables/commit/8ea587baa76f135493d2e399855a400493e6e1b7))
* remove loop unsuported by sqlite ([b46a5c6](https://github.com/souslesens/souslesensVocables/commit/b46a5c6234bf6ddc89b592ad3f621f11dd36eacb))
* remove trailing whitespaces ([2d66e99](https://github.com/souslesens/souslesensVocables/commit/2d66e99adde3ed529ec560021258db6bdbb821a8))
* remove unused file ([9f89b84](https://github.com/souslesens/souslesensVocables/commit/9f89b8483978a5fe02a4ddc41d5feb391c9f1e0a))
* remove unused packages ([816da90](https://github.com/souslesens/souslesensVocables/commit/816da90bf1745eca4d68c58a44dc3e9fe11bde11))
* remove useless defaultValue ([ed6d75c](https://github.com/souslesens/souslesensVocables/commit/ed6d75c6f73da732ba18c504b6db8223c998c980))
* rename autocomplete to autoComplete ([9d6ca96](https://github.com/souslesens/souslesensVocables/commit/9d6ca96e8f0e76de7e7502a7504f59eec02fd529))
* rename GraphManagement-logo path ([731696f](https://github.com/souslesens/souslesensVocables/commit/731696fb1cc2419505caa622ac4585e8f7ef32ac))
* rename incorect paths ([15afad6](https://github.com/souslesens/souslesensVocables/commit/15afad6ce8205d7c37e071e11a15e7b6f231a3dc))
* rename uri by url ([6105935](https://github.com/souslesens/souslesensVocables/commit/6105935f09945278c271ffe63acfce8013050662))
* rename variable ([ed1aa0a](https://github.com/souslesens/souslesensVocables/commit/ed1aa0a63855efece00d1a5c6f8cae3b9ddd9161))
* replace vertical option that doesnt exist ([fdd2013](https://github.com/souslesens/souslesensVocables/commit/fdd2013493590fa19a5fcd08d336a87e992f5123))
* run eslint ([d781eca](https://github.com/souslesens/souslesensVocables/commit/d781ecad664742cc2e9a8c756011181ec9dca72d))
* run prettier in bin directory ([ac68aa6](https://github.com/souslesens/souslesensVocables/commit/ac68aa6c043ce91b81e6e7ed21eda903ca3477b1))
* **sentry:** update sentry init ([facfedb](https://github.com/souslesens/souslesensVocables/commit/facfedbc735b6f85fca329b4ec60590b616e7284))
* sort documentation ([2d9a118](https://github.com/souslesens/souslesensVocables/commit/2d9a11824ae575651050627c214858e3c116e481))
* uris can be empty ([2aeb4d7](https://github.com/souslesens/souslesensVocables/commit/2aeb4d7bd23ec4e854450282cbcb017b68fa66d2))
* use a compatible page size ([07ae624](https://github.com/souslesens/souslesensVocables/commit/07ae6240a5a3f3d6f00d1a92fe9d1cff05af5190))
* use edit icon for profiles ([3042da3](https://github.com/souslesens/souslesensVocables/commit/3042da3237e8f01debe664da1f968357d9e92557))
* use edit icon for users ([47e2596](https://github.com/souslesens/souslesensVocables/commit/47e2596329085a84059d8ecddca949a0ef40c032))
* use hasOwn instead of repositoryInfo.hasOwnProperty ([a3f9331](https://github.com/souslesens/souslesensVocables/commit/a3f9331a892515808ef2edbfa67bd326af22c5f9))
* user in request ([4d03b30](https://github.com/souslesens/souslesensVocables/commit/4d03b30c240352de31326a219618aa4390932e9d))

### [2.2.1](https://github.com/souslesens/souslesensVocables/compare/2.2.0...2.2.1) (2025-02-12)


### Bug Fixes

* avoid cyclical imports ([6950981](https://github.com/souslesens/souslesensVocables/commit/69509815b81ea90c3f241b86259484bb509d8eaa))

## [2.2.0](https://github.com/souslesens/souslesensVocables/compare/2.1.0...2.2.0) (2025-02-11)


### Features

* remove data in UserData when a profile is deleted ([815e4cc](https://github.com/souslesens/souslesensVocables/commit/815e4cc14e741686dcdf271a49a56a6a1a2d0fad)), closes [#1072](https://github.com/souslesens/souslesensVocables/issues/1072)
* remove data in UserData when a user is deleted ([68cce76](https://github.com/souslesens/souslesensVocables/commit/68cce76863f1f122d175a502d5b959c026924f58)), closes [#1072](https://github.com/souslesens/souslesensVocables/issues/1072)

## [2.1.0](https://github.com/souslesens/souslesensVocables/compare/2.0.0...2.1.0) (2025-02-07)

> [!IMPORTANT]
> Updating to 2.1.0 require a data migration. Execute the following script after upgrade.

```bash
npm run migrate
```


### Features

* add jest-coverage-comment github action ([e5fe272](https://github.com/souslesens/souslesensVocables/commit/e5fe2720b0239efa3796e8ae9a0a8d65394f4793))
* add source tests ([492d5ec](https://github.com/souslesens/souslesensVocables/commit/492d5ecc346c6a4a5ba928bd86149fb5a466b871))
* add tests for userData ([ec5cb7b](https://github.com/souslesens/souslesensVocables/commit/ec5cb7bb6064d00116a18e5fc985cb8ae6141d62))
* add tests for userData model ([946ab88](https://github.com/souslesens/souslesensVocables/commit/946ab887bde4209c9daf910e2146c12535942ed9))
* **database:** add the userdata schema into database ([a6b3e18](https://github.com/souslesens/souslesensVocables/commit/a6b3e18f583b59f88b5c7a478cf4c83361885eda))
* **database:** migrate profiles entries into database ([622e09d](https://github.com/souslesens/souslesensVocables/commit/622e09d7acf4533b276046370ecbcb8cb937d5d3))
* **database:** migrate users entries into database ([94571ce](https://github.com/souslesens/souslesensVocables/commit/94571cee590c0da51173cc5899b63941652543a9))
* remove non existing users and profiles from userData at insert and update ([828c64a](https://github.com/souslesens/souslesensVocables/commit/828c64aa165ab39cee30d4fe35e4ea4d5ad6fb42)), closes [#1073](https://github.com/souslesens/souslesensVocables/issues/1073)


### Bug Fixes

* authentication with keycloak ([8cf5851](https://github.com/souslesens/souslesensVocables/commit/8cf5851524fcf8ac2a83930c2d231d082addd0d4))
* indent userData test file properly ([01e513b](https://github.com/souslesens/souslesensVocables/commit/01e513bf43cc6d4a71e095ce5df2ad09bd05412d))
* **mainapp:** always manage the value of the groups field in the sources editor ([eaf555d](https://github.com/souslesens/souslesensVocables/commit/eaf555d5a01cb03e906e2fbdfb85247dea614c8b))
* **migrations:** bcrypt password only if user is local/json ([8f58ba5](https://github.com/souslesens/souslesensVocables/commit/8f58ba5adfed40fa2988f5f6d5bac2bbf8ea6865))
* remove useless file ([72ac8cc](https://github.com/souslesens/souslesensVocables/commit/72ac8cc4a3d6537f5cc3b02e768f5cc141f44ca9))
* use select for db deletion ([b016f0b](https://github.com/souslesens/souslesensVocables/commit/b016f0b462a427bad2ba20fceee665b5c8ff9f24))

## [2.0.0](https://github.com/souslesens/souslesensVocables/compare/1.100.2...2.0.0) (2025-01-30)

> [!IMPORTANT]
> Updating to 2.0.0 require manual migrations. See
> [documentation](https://souslesens.github.io/souslesensVocables/migrations/migrate-to-v2.html)
> for details.


### Features

* add a button to upload source ([3243287](https://github.com/souslesens/souslesensVocables/commit/324328744da1dadf1196df10102e6380a3605dab)), closes [#1075](https://github.com/souslesens/souslesensVocables/issues/1075)
* add filter to source control access ([4516616](https://github.com/souslesens/souslesensVocables/commit/4516616c83f0efd7d8e89195ae803c7b97c2a10b))
* **api/userData:** owned_by is set server side ([fb5acbb](https://github.com/souslesens/souslesensVocables/commit/fb5acbbdfa3063a11e68ec2fce4d2ef7bc52133f))
* **api/userData:** user can PUT only thier own sources ([47219d2](https://github.com/souslesens/souslesensVocables/commit/47219d2fe06f503f4ad75fce5dd578a350b6f9c1))
* **api/user:** Move profiles to admin section ([11c8fec](https://github.com/souslesens/souslesensVocables/commit/11c8fecfbaebe367610b4030ab220e8d2c1f1718))
* **api/user:** Move user api to admin section ([c8f0bd7](https://github.com/souslesens/souslesensVocables/commit/c8f0bd77ac9105c620cf71ee8b01aafa9678bb68))
* **database:** add the userdata schema into database ([926b4a1](https://github.com/souslesens/souslesensVocables/commit/926b4a135761626376974a5f1a9f67626e8e5a8e))
* **database:** migrate profiles entries into database ([aa5c53e](https://github.com/souslesens/souslesensVocables/commit/aa5c53eb4f5a765e148bbb20871b5bf7a848ff6f))
* **database:** migrate users entries into database ([8f8a1e4](https://github.com/souslesens/souslesensVocables/commit/8f8a1e4c0f2ded2267dba283e6b3b3d2761c4404))
* upgrade dev dependencies ([e8d5541](https://github.com/souslesens/souslesensVocables/commit/e8d5541c8d3ec977044cf10cbfd5a9c94f32bfff))
* upgrade some js libs ([fd0bae8](https://github.com/souslesens/souslesensVocables/commit/fd0bae8db0e5cd9a6521e65d88648f10df964f03))


### Bug Fixes

* **api/userData:** GET route is open for users ([991b55a](https://github.com/souslesens/souslesensVocables/commit/991b55aa99c1f29172bb2324337f5f30d3b158ff))
* **api/userData:** POST request don't need the id (autogenerated) ([c497992](https://github.com/souslesens/souslesensVocables/commit/c4979922e62050b9917e2e3d7037e75508079e2c))
* authentication with keycloak ([f79ab96](https://github.com/souslesens/souslesensVocables/commit/f79ab96872d4fbabd3b93cb0010867c1bacf363b))
* make userData request works with several groups for a user ([811f007](https://github.com/souslesens/souslesensVocables/commit/811f0074fc15d70497a27443376b569c93a099c3))
* **migrations:** bcrypt password only if user is local/json ([841a40b](https://github.com/souslesens/souslesensVocables/commit/841a40bb4a39cdd43462a4735394e2fadde2341d))
* **model/profiles:** fix config variable ([e020284](https://github.com/souslesens/souslesensVocables/commit/e0202841b6eda6aad1df418fc59a3e1651538f7c))
* **model/source:** replace missing profileModel._read with profileModel.getAllProfiles ([df5bff7](https://github.com/souslesens/souslesensVocables/commit/df5bff7082b4da94d44cd92c404a67db4170d640))
* **model/userData:** data_content can be anything ([b7b7ec1](https://github.com/souslesens/souslesensVocables/commit/b7b7ec1cda6cc801c23673365fe411d4e89bb699))
* **model/userData:** taking permission into account in the UserData request ([e2d50f1](https://github.com/souslesens/souslesensVocables/commit/e2d50f1658c65fc26524bf62abb225f80a9a95a5)), closes [#1071](https://github.com/souslesens/souslesensVocables/issues/1071)
* **model/users:** return first user when checking isAdmin ([f6d7d5d](https://github.com/souslesens/souslesensVocables/commit/f6d7d5de27946c2c939ac29a9ea66d84a5284263))
* remove useless uitests [cypress] ([c0af01d](https://github.com/souslesens/souslesensVocables/commit/c0af01d7edcc0c6a9923467ad8a2027fbad229f2))
* use snackbar for import info ([797a05b](https://github.com/souslesens/souslesensVocables/commit/797a05be7ad7bf98b274c7acf463376e1313d4b8))

### [1.100.2](https://github.com/souslesens/souslesensVocables/compare/1.100.1...1.100.2) (2025-01-15)

### [1.100.1](https://github.com/souslesens/souslesensVocables/compare/1.100.0...1.100.1) (2025-01-14)


### Bug Fixes

* tripleFactory mappingModeler ([c24d609](https://github.com/souslesens/souslesensVocables/commit/c24d6096caac17acc6f31890a8acdd56b71e3638))

## [1.100.0](https://github.com/souslesens/souslesensVocables/compare/1.99.0...1.100.0) (2025-01-13)

> [!IMPORTANT]
> Updating to 1.100.0 require a data migration. Execute the following script after upgrade.

```bash
npm run migrate
```


### Various Changes

* **postgresql:** prepare v2 migration by adding database config to mainConfig.json ([b4ba32c2](https://github.com/souslesens/souslesensVocables/commit/b4ba32c283e57ba6e225295c2faf0e70fc76329a))

## [1.99.0](https://github.com/souslesens/souslesensVocables/compare/1.98.2...1.99.0) (2025-01-06)


### Bug Fixes

* **mainapp:** avoid to raise a ZodError when starting the application ([155c314](https://github.com/souslesens/souslesensVocables/commit/155c3140cb31f69ff99aa13c2e7880f13f46ea34))
* **mainapp:** typing ([4848622](https://github.com/souslesens/souslesensVocables/commit/4848622465726ad552a70c129ab1569263ce51eb))

### [1.98.2](https://github.com/souslesens/souslesensVocables/compare/1.98.1...1.98.2) (2024-12-20)

### [1.98.1](https://github.com/souslesens/souslesensVocables/compare/1.98.0...1.98.1) (2024-12-20)

## [1.98.0](https://github.com/souslesens/souslesensVocables/compare/1.97.0...1.98.0) (2024-12-20)


### Features

* **api:** GET and POST metadata ([7139090](https://github.com/souslesens/souslesensVocables/commit/713909009988bb0308a7abcbb756b27c4adb1c8e))
* **mainapp/graphManagement:** disable metadata editing for read only sources ([ba37ba7](https://github.com/souslesens/souslesensVocables/commit/ba37ba752eaa6d012d8932e7ff2ba1d82a923b77))
* **mainapp/graphManagement:** display metadata modal ([98b4cdf](https://github.com/souslesens/souslesensVocables/commit/98b4cdf8522a7dc92acc018fb45802b7b4d3adbb))

## [1.97.0](https://github.com/souslesens/souslesensVocables/compare/1.96.0...1.97.0) (2024-12-20)


### Features

* **graphManagement:** standard searchbar ([d6f29c2](https://github.com/souslesens/souslesensVocables/commit/d6f29c2c9956666c51480c43af16a797a05278dc))


### Bug Fixes

* **docs:** build doc on master branch only ([35765bc](https://github.com/souslesens/souslesensVocables/commit/35765bc5246e92eed30eef672db648e7c00c6566))
* **mainapp/configeditor:** do not validate own source prefix in edit mode ([d5b1781](https://github.com/souslesens/souslesensVocables/commit/d5b1781509a55fe98e82679b3dde527bb03a8698))
* **mainapp/plugin:** do not show the error snack when fetching was successful ([9cb0cc8](https://github.com/souslesens/souslesensVocables/commit/9cb0cc8e85a88af6d6021dc9ed9056db1aab1001))
* **mainapp:** correctly select the group in edit mode with the Source editor ([fb9047f](https://github.com/souslesens/souslesensVocables/commit/fb9047fa952bcfefa6d55147730b9f55b803fd56))
* **mainapp:** disable autocomplete on searchbars ([47870ac](https://github.com/souslesens/souslesensVocables/commit/47870ac196eeb3965b4e62bd4a1b6ef827336a03))

## [1.96.0](https://github.com/souslesens/souslesensVocables/compare/1.95.0...1.96.0) (2024-12-11)

> [!IMPORTANT]
> Updating to 1.96.0 require a data migration. Execute the following script after upgrade.

```bash
npm run migrate
```


### Bug Fixes

* **graphManagement:** copy paste file durring upload instead of rename ([391206f](https://github.com/souslesens/souslesensVocables/commit/391206f61c8594a9c76d9ab96c866b94956c6380))
* **graphManagement:** default is ok when downloading ([d23ada4](https://github.com/souslesens/souslesensVocables/commit/d23ada4a6f3d35eab838fcf54b38636e7501efd1))

## [1.95.0](https://github.com/souslesens/souslesensVocables/compare/1.94.0...1.95.0) (2024-11-28)

## [1.94.0](https://github.com/souslesens/souslesensVocables/compare/1.93.1...1.94.0) (2024-11-27)

> [!IMPORTANT]
> Updating to 1.94.0 require a manual operation to upgrade to virtuoso 7.2.14. Execute the following
> script **before** upgrade.

```bash
docker compose exec virtuoso sh
# on the virtuoso container
isql-v
# on the isql console
exec('checkpoint');
# back on the virtuoso container
rm virtuoso.trx
# back on host
docker compose up -d
```

### Features

* **api/jowl:** activate jowlServer when the enabled flag is true ([b0c791b](https://github.com/souslesens/souslesensVocables/commit/b0c791be979a1dc2bd58445f0398148919a925bb))
* **mainapp:** activate slsApi when the enabled flag is true ([8a28581](https://github.com/souslesens/souslesensVocables/commit/8a28581879e88375aa3ebf56edec790444f94e8f))


### Various changes

* **compose:** upgrade virtuoso version to 7.2.14 ([218f9709](https://github.com/souslesens/souslesensVocables/commit/218f9709215c5efbe0e0f945ab18d0ef52026939))


### [1.93.1](https://github.com/souslesens/souslesensVocables/compare/1.93.0...1.93.1) (2024-11-25)


### Bug Fixes

* **package:** restore node-graphviz in package.json ([28fed65](https://github.com/souslesens/souslesensVocables/commit/28fed65c8fab69dfaaf9312fd59a7e9e52f8906e))

## [1.93.0](https://github.com/souslesens/souslesensVocables/compare/1.92.0...1.93.0) (2024-11-25)


### Features

* **model/config:** improve the readibility of the validation errors report ([e51b4f2](https://github.com/souslesens/souslesensVocables/commit/e51b4f29efc988ee64966c85d669c44c926aeab7))


### Bug Fixes

* **model/config:** do not retrieve empty values for the root category ([255bb08](https://github.com/souslesens/souslesensVocables/commit/255bb084c565e1b81226c102ed8375068d9a1e27))

## [1.92.0](https://github.com/souslesens/souslesensVocables/compare/1.91.2...1.92.0) (2024-11-20)


### Features

* Add graph download button in lineage ([6e70270](https://github.com/souslesens/souslesensVocables/commit/6e70270c371bf2a2539c5bfac014182808a1ebb8))
* **mainapp:** catch sls-api errors ([2a90e2f](https://github.com/souslesens/souslesensVocables/commit/2a90e2f3ff4bb1e52785dc6ae953f1bf43b6b3f3))

### [1.91.2](https://github.com/souslesens/souslesensVocables/compare/1.91.1...1.91.2) (2024-11-18)

### [1.91.1](https://github.com/souslesens/souslesensVocables/compare/1.91.0...1.91.1) (2024-11-18)


### Bug Fixes

* **public:** use an empty list for the selector when the config is missing ([7884c3d](https://github.com/souslesens/souslesensVocables/commit/7884c3dfee40ec1efc7dbd75829c0e2bc521863c))

## [1.91.0](https://github.com/souslesens/souslesensVocables/compare/1.90.0...1.91.0) (2024-11-18)


### Features

* **express:** use zod to validate the mainConfig.json at startup ([31f98d1](https://github.com/souslesens/souslesensVocables/commit/31f98d121923686839f4ee4f0cb73d0ad79b23b0))
* **mainapp:** update ElasticSearch indexes when uploading a graph ([5ebd876](https://github.com/souslesens/souslesensVocables/commit/5ebd8763ce3c580a777f0815bb427678fec2e90e))
* optional entries in mainconfig ([b9566f5](https://github.com/souslesens/souslesensVocables/commit/b9566f52e846bc7b7fb32ba7e6e8733374aa94ae))
* **public/vocables:** sort tools selector from the tools_available field ([37f7494](https://github.com/souslesens/souslesensVocables/commit/37f749430456c38fa6854fb52bbf31d14f536286))
* strict mainconfig validation ([db19adf](https://github.com/souslesens/souslesensVocables/commit/db19adf63e38dd6030c23c7439cbaad9809240ea))


### Bug Fixes

* **configEditor:** SourcesDialog: prefix must be uniq ([99cab17](https://github.com/souslesens/souslesensVocables/commit/99cab170faf1e988ed608c8fb2f01be7e2a71163))
* **mainapp:** ensure to checkout the plugin repository with an empty version ([f6e7b0b](https://github.com/souslesens/souslesensVocables/commit/f6e7b0b821eea47b19d697a51693b5110047d572))
* **mainapp:** show the reason of the error when a plugin cannot be fetched ([2a6c0da](https://github.com/souslesens/souslesensVocables/commit/2a6c0daf4776f7e6a9f94d176b60382686dffde6))

## [1.90.0](https://github.com/souslesens/souslesensVocables/compare/1.89.0...1.90.0) (2024-10-22)


### Features

* **mainapp:** reload the sources in the window.Config constant ([5876ba0](https://github.com/souslesens/souslesensVocables/commit/5876ba0ae97298c98e99724cef2bd8f0ba830f28))

## [1.89.0](https://github.com/souslesens/souslesensVocables/compare/1.88.0...1.89.0) (2024-10-18)

## [1.88.0](https://github.com/souslesens/souslesensVocables/compare/1.87.0...1.88.0) (2024-10-16)

> [!IMPORTANT]
> Updating to 1.88.0 require a data migration. Execute the following script after upgrade.

```bash
npm run migrate
```


### Features

* **mainapp:** add prefix field on SourcesDialog ([e12c334](https://github.com/souslesens/souslesensVocables/commit/e12c334916c3250900c6e557a2f57e411062e37e))
* **mainapp:** add the Lineage Predicates accordion to Source form dialog ([9261836](https://github.com/souslesens/souslesensVocables/commit/926183658cb85a6c7f35a99c277ecad2bb039e09))
* **migrations:** add prefix field in sources.json ([e8950a1](https://github.com/souslesens/souslesensVocables/commit/e8950a1de9240dbf83ddd88e0aa4dd34b722ef7e))


### Bug Fixes

* **mainapp:** add the missing imports field in the Source form dialog ([5d89cb8](https://github.com/souslesens/souslesensVocables/commit/5d89cb84e121cebfbe4398ccf132b69114fc17c1))
* **mainapp:** fix group validation ([33f8134](https://github.com/souslesens/souslesensVocables/commit/33f8134c214c6ddba8adc4eb8a1447392ead777f))
* **mainapp:** handle predicates correctly ([7859f0b](https://github.com/souslesens/souslesensVocables/commit/7859f0bbd0cc9f15bea963a5c4d1aa9a4ec71b71))
* **mainapp:** set error string to helperText ([c741a88](https://github.com/souslesens/souslesensVocables/commit/c741a88014de3b7d4e223f009386ff607bd41f3c))

## [1.87.0](https://github.com/souslesens/souslesensVocables/compare/1.86.3...1.87.0) (2024-10-11)


### Features

* **lineage:** add edit source dialog ([7940f8b](https://github.com/souslesens/souslesensVocables/commit/7940f8b1a42e0e761661937550f5d108cffac36a))
* **lineage:** check if source is owned by user to show the edit source btn ([3d6b53d](https://github.com/souslesens/souslesensVocables/commit/3d6b53dc4c4f67e5e6fa72524eb53198050c1a04))
* **mainapp:** move the UserSources delete dialog to a dedicated component ([d9dd873](https://github.com/souslesens/souslesensVocables/commit/d9dd8732a7c9a6593f892e3186c6b9ae02c4498a))
* **mainapp:** rewrite the form to edit Source in the ConfigEditor ([1ca4a35](https://github.com/souslesens/souslesensVocables/commit/1ca4a35e8c2e19b1794d9d81368590bd14c9cb47))
* **public:** use upload graph modal in onto creator ([898e893](https://github.com/souslesens/souslesensVocables/commit/898e8934ecaefadde80e0b3246e721040e7174f0))

### [1.86.3](https://github.com/souslesens/souslesensVocables/compare/1.86.2...1.86.3) (2024-10-01)


### Bug Fixes

* **api:** add missing parameters in elasticsearch search query ([ee798bc](https://github.com/souslesens/souslesensVocables/commit/ee798bc4eddbce22347057d563ff4344b6e86b94))

### [1.86.2](https://github.com/souslesens/souslesensVocables/compare/1.86.1...1.86.2) (2024-10-01)


### Features

* **api:** add route to perfom a batched search query on elasticsearch ([53d6f44](https://github.com/souslesens/souslesensVocables/commit/53d6f44ba1ae5491262bab97817489449dfcf30a))
* **vocables:** use elastic/search api to search terms on multiple sources ([1449b00](https://github.com/souslesens/souslesensVocables/commit/1449b00cc7a758f85f82b95bca3539a972bca111))


### [1.86.1](https://github.com/souslesens/souslesensVocables/compare/1.86.0...1.86.1) (2024-09-30)


### Bug Fixes

* **graphManagement:** preventDefault when submit upload/download form ([76e0e06](https://github.com/souslesens/souslesensVocables/commit/76e0e06b158bf66cdbb729922d649d2d7901eb1c))

## [1.86.0](https://github.com/souslesens/souslesensVocables/compare/1.85.0...1.86.0) (2024-09-27)

> [!IMPORTANT]
> Updating to 1.86.0 require a data migration. Execute the following script after upgrade.

```bash
npm run migrate
```


### Features

* **ConfigEditor:** add AllowedTools in profiles table ([3c8ea46](https://github.com/souslesens/souslesensVocables/commit/3c8ea463c50994c8ab9f27414bb3f7969c80d5ce))

## [1.85.0](https://github.com/souslesens/souslesensVocables/compare/1.84.0...1.85.0) (2024-09-23)


### Features

* **api:** add api/sources for user ([7b9d068](https://github.com/souslesens/souslesensVocables/commit/7b9d068818e3c6451b2d8352f89b0e78ffd2d06a))
* **mainapp:** allow downloading graph management as csv ([060b2d0](https://github.com/souslesens/souslesensVocables/commit/060b2d0118d65523ba2f7e42e2a57b3319e069a6))


### Bug Fixes

* **api/config:** don't get all config even if user is admin ([95af912](https://github.com/souslesens/souslesensVocables/commit/95af9123fd9c024f6f5d0f3b4f63a2028a36fc12))
* **userManagement:** use user routes for fetching sources ([cba02fd](https://github.com/souslesens/souslesensVocables/commit/cba02fd59f2c73b2996bf3e80f67634e119b0110))

## [1.84.1](https://github.com/souslesens/souslesensVocables/compare/1.84.0...1.84.1) (2024-09-30)


### Bug Fixes

* **graphManagement:** preventDefault when submit upload/download form ([333509a](https://github.com/souslesens/souslesensVocables/commit/333509a13c56eb5ebe1381056b9bc47f92dff87f))

## [1.84.0](https://github.com/souslesens/souslesensVocables/compare/1.83.0...1.84.0) (2024-09-20)


### Bug Fixes

* **mainapp:** do not raise a require error when editing a profile ([4b9ebe4](https://github.com/souslesens/souslesensVocables/commit/4b9ebe4c298254eec2501bdd642db26ad022bef5)), closes [#885](https://github.com/souslesens/souslesensVocables/issues/885)

## [1.83.0](https://github.com/souslesens/souslesensVocables/compare/1.82.1...1.83.0) (2024-09-17)


### Features

* **mainapp:** add snackbar messages with the token renewal in UserManagement ([7c63fa2](https://github.com/souslesens/souslesensVocables/commit/7c63fa2656f062e77b4f1468165ef39653b0fc0a))
* **mainapp:** allow downloading individual db/source ([4e0fdd6](https://github.com/souslesens/souslesensVocables/commit/4e0fdd6e68dc0380d461a3f2060039d7ae4481de))
* **mainapp:** make json downloads prettier ([73ef151](https://github.com/souslesens/souslesensVocables/commit/73ef151bcce60863d96b8e34b4035d3ed227983f))
* **mainapp:** move UserManagement in the main dialog ([c336b18](https://github.com/souslesens/souslesensVocables/commit/c336b187eb2d3f2a6e200e7323ffd7e3714a2b15))
* **mainapp:** revamp the UserManagement to allow sources edition ([1162940](https://github.com/souslesens/souslesensVocables/commit/1162940a41ef8506095430dac7a202695863369b))
* **model:** load default graph on start ([7f0c947](https://github.com/souslesens/souslesensVocables/commit/7f0c947822fa1e9f773e635338fa2e9cc5e715c0))


### Bug Fixes

* **api:** the token renewal needs to fetch the login identifier from the body ([c3d00a1](https://github.com/souslesens/souslesensVocables/commit/c3d00a1e2e75652a4e519dff5daccd88d8de5f0d))
* **app:** check config.auth before isAuthenticated ([345eab6](https://github.com/souslesens/souslesensVocables/commit/345eab6bb987e70883014f4c5e9e05aba8090cf3))
* **mainapp:** use the repository object when updating Plugin Repository ([a9a8721](https://github.com/souslesens/souslesensVocables/commit/a9a8721fdbc166b2d69270a27a21efb11530976c))

### [1.82.1](https://github.com/souslesens/souslesensVocables/compare/1.82.0...1.82.1) (2024-09-03)


### Bug Fixes

* plugins route are create dynamically ([740003e](https://github.com/souslesens/souslesensVocables/commit/740003ee108f0bb6d0612233ca0a01032c4bb3b1))
* req.isAuthenticated is a function and it must be called ([df46ed2](https://github.com/souslesens/souslesensVocables/commit/df46ed255ad9e57a4288240c19519f518371f71d))

## [1.82.0](https://github.com/souslesens/souslesensVocables/compare/1.81.1...1.82.0) (2024-09-03)


### Features

* **auth:** implements Auth0 authentication strategy with passport ([98005e7](https://github.com/souslesens/souslesensVocables/commit/98005e70e79fa327c31e34b09ce1dfb72f0ab885))
* **auth:** implements auth0 roles retrieving from API ([cfb1770](https://github.com/souslesens/souslesensVocables/commit/cfb1770aa53354178034bac078e422ab80a98445))
* **mainapp:** add json download for sources and databases ([9f9ec2c](https://github.com/souslesens/souslesensVocables/commit/9f9ec2c1561a8efbc620af2f0afcfc7b67845f11))
* **mainapp:** replace filter autocomplete by input ([e6596a4](https://github.com/souslesens/souslesensVocables/commit/e6596a4289ac72775b6536f944a5131c8f8193b5))
* **packages:** install the module passport-auth0 ([a76ee05](https://github.com/souslesens/souslesensVocables/commit/a76ee05dc64f849388ba891310f09f69b2f84722))

### [1.81.1](https://github.com/souslesens/souslesensVocables/compare/1.81.0...1.81.1) (2024-08-27)

> [!IMPORTANT]
> Updating to 1.81.1 require a data migration. Execute the following script after upgrade.

```bash
npm run migrate
```


### Bug Fixes

* **Dockerfile:** install git ([83364fd](https://github.com/souslesens/souslesensVocables/commit/83364fdd5fc7acd7dccd2630e38ba4e8f978c745))
* **migrations:** create missing plugins.json file if missing ([367c3e8](https://github.com/souslesens/souslesensVocables/commit/367c3e8059288b2d35cb66e8a783e4480995afe0))

## [1.81.0](https://github.com/souslesens/souslesensVocables/compare/1.80.1...1.81.0) (2024-08-26)


### Features

* **api:** add the routes to manage repositories of plugins ([cadde8d](https://github.com/souslesens/souslesensVocables/commit/cadde8d3c700cbfec9d4b83d17d02dbf111e4382))
* **api:** rename the admin endpoint /plugins to /plugins/config ([9e08934](https://github.com/souslesens/souslesensVocables/commit/9e08934d772a96bc3b33c1b7a94bdf979b6a537c))
* **mainapp:** allow to sort and filter the repositories table ([75c095b](https://github.com/souslesens/souslesensVocables/commit/75c095b32b860add26f7e7f660bff99809a8b2f5))
* **mainapp:** implements the plugins repositories management interface ([f3a93f2](https://github.com/souslesens/souslesensVocables/commit/f3a93f2ba3623d6c2520457246f1ce7fe5c16966))
* **mainapp:** implements the repositories API with Plugin module ([e575fd2](https://github.com/souslesens/souslesensVocables/commit/e575fd24e934116bba1bfda1ad6e7a5381c32a88))


### Bug Fixes

* **api:** always fetch repositories ([9416c8e](https://github.com/souslesens/souslesensVocables/commit/9416c8e0e261033b77f3faa1dea1f11ed50be4e2))
* **api:** don't create symlink for multiple plugins repo ([88ed68d](https://github.com/souslesens/souslesensVocables/commit/88ed68dda3d9e7d7d79f58e339609d4db9610f70))
* **mainapp:** add the name property on the PasswordField component ([cd212f6](https://github.com/souslesens/souslesensVocables/commit/cd212f6afa0a09b3483e9a00d41a0803d0a4dbe8))
* **model:** fetch, not pull plugins repo ([97e296e](https://github.com/souslesens/souslesensVocables/commit/97e296e1a4c1199b36df7bcdf1ba9b98fe294895))
* **test:** change tools number ([f2fefae](https://github.com/souslesens/souslesensVocables/commit/f2fefae8ff7e96d3af80a06b1d5bca84c38529a9))

### [1.80.1](https://github.com/souslesens/souslesensVocables/compare/1.80.0...1.80.1) (2024-08-01)


### Bug Fixes

* **ConfigEditor:** Missing Mui module usage with the SourcesTable component ([cf66f00](https://github.com/souslesens/souslesensVocables/commit/cf66f00d3f3338c2d938d6be621575166d70ba1d))
* **ConfigEditor:** Missins Mui module usage with CircularProgress ([7e15474](https://github.com/souslesens/souslesensVocables/commit/7e154742a9e6afe9980bb69f8bb3c48d24899aae))
* **ConfigEditor:** the logs API will now return a message with 500 error ([44b5113](https://github.com/souslesens/souslesensVocables/commit/44b51134814536462631dd968db665155b7e2d12))
* **model/profiles:** load the config before setting the theme ([ddc01df](https://github.com/souslesens/souslesensVocables/commit/ddc01df20a31d593f9bafb1e3e5f11f129d70a35))

## [1.80.0](https://github.com/souslesens/souslesensVocables/compare/1.79.0...1.80.0) (2024-07-24)


### Bug Fixes

* **model/databases:** use one connection when batchSelect ([4ebb4e4](https://github.com/souslesens/souslesensVocables/commit/4ebb4e4ea2133387fa16a79ad366b791f741b379))
* **model/tools:** only retrieve plugins directory when using git repo ([ca629d9](https://github.com/souslesens/souslesensVocables/commit/ca629d90e99f260ca7f40c88e3cec9e424dba6ab))

## [1.79.0](https://github.com/souslesens/souslesensVocables/compare/1.78.2...1.79.0) (2024-07-19)


### Features

* **ConfigEditor:** add an API entry to save the plugins configuration ([b7100f1](https://github.com/souslesens/souslesensVocables/commit/b7100f1bd04353e3830e33e23ae02d36611cd4a6))
* **configEditor:** add the plugin tab ([e3734c8](https://github.com/souslesens/souslesensVocables/commit/e3734c8fbc1ae3b6306f4433f003252d46009424))
* **ConfigEditor:** implements the PluginsForm ([39cfc15](https://github.com/souslesens/souslesensVocables/commit/39cfc156650435eadece41dcc954823d72fe37fa))
* **model/config:** add readMainConfig function and use it ([856b4b5](https://github.com/souslesens/souslesensVocables/commit/856b4b5a31f31df5c6fe974556662bb86ef3f804))
* **model/tools:** convert the option during writeConfig ([b7e189f](https://github.com/souslesens/souslesensVocables/commit/b7e189f1c341dc65e4a1a0c6401d26b5dada2841))
* **model/utils:** add convertType function to cast string in JS types ([ce3ccc9](https://github.com/souslesens/souslesensVocables/commit/ce3ccc90fa4df3eaa0f6a796294cb00ff4f56e0b))


### Bug Fixes

* **model/tools:** add the config property to all the plugins ([dd3047a](https://github.com/souslesens/souslesensVocables/commit/dd3047ab233093f2b527a16795a09c340e219a8e))
* **tests:** configure jest to use CONFIG_PATH environment variable ([d8456aa](https://github.com/souslesens/souslesensVocables/commit/d8456aa14968c552d326fb5b5f6b8f27e39db4b2))

### [1.78.2](https://github.com/souslesens/souslesensVocables/compare/1.78.1...1.78.2) (2024-07-11)


### Bug Fixes

* **KGquery:** Graph is a KG feature, not a tool ([14515c0](https://github.com/souslesens/souslesensVocables/commit/14515c0a6badf6c1b1a7633c1e519cf70dbc3c6e))
* **model/databases:** fix fonction name ([66779d4](https://github.com/souslesens/souslesensVocables/commit/66779d4229254f04cff4e173cb75835f6129d190))

### [1.78.1](https://github.com/souslesens/souslesensVocables/compare/1.78.0...1.78.1) (2024-07-09)


### Bug Fixes

* **model/databases:** use one connection when batchSelect ([ce492ec](https://github.com/souslesens/souslesensVocables/commit/ce492ec564c7d1332a3aecb004e0216514846630))

## [1.78.0](https://github.com/souslesens/souslesensVocables/compare/1.77.1...1.78.0) (2024-07-04)


### Features

* add mainConfig.js model and allow editing settings ([2f1e01a](https://github.com/souslesens/souslesensVocables/commit/2f1e01a0786ceb2037407d2b398814f102bea377))
* center save button of Settings form ([617a74f](https://github.com/souslesens/souslesensVocables/commit/617a74f62aa8078112113fe93f21389a7164d804))
* **ConfigEditor:** add a settings tab to configure basic mainConfig options ([cc9905a](https://github.com/souslesens/souslesensVocables/commit/cc9905a6c899063732878580e299326a75350801))
* extract tool logic into model/tools.js ([a585c3d](https://github.com/souslesens/souslesensVocables/commit/a585c3d2ab9bcf417dc78156ddc9fece5e743eb1))
* **mainapp:** add a Tool.ts file to connect to admin/all-tools endpoint ([f8615e7](https://github.com/souslesens/souslesensVocables/commit/f8615e744cbaff664dcaa36fd1a3fb82b1405633))
* make all known tools retrievable on admin/all-tools route ([9f4998a](https://github.com/souslesens/souslesensVocables/commit/9f4998a5b4f2fa2ee12f2779924809cb3e3e8e9b))
* manage tools server side ([6f5be84](https://github.com/souslesens/souslesensVocables/commit/6f5be84b407de34c835755348d2ef7e7d7b785e6))
* remove dividers ([4feaa9f](https://github.com/souslesens/souslesensVocables/commit/4feaa9fbcda655179a49bf3c98f75c74525333a5))
* show feedback when saving settings ([e0667af](https://github.com/souslesens/souslesensVocables/commit/e0667afcbd86757aa88f8c8d0d4f9a0f6dbe1ed5))
* use checkboxes to render settings Select options ([5b5c287](https://github.com/souslesens/souslesensVocables/commit/5b5c287f9e7d04b8e58c2cd870426efdb000ebe2))


### Bug Fixes

* add missing theme property to Profile type declaration ([9d05bee](https://github.com/souslesens/souslesensVocables/commit/9d05bee5e0638e8adb936f0932b5bc85ac916d6b))
* correct specification of Profile zod schema ([39d22f0](https://github.com/souslesens/souslesensVocables/commit/39d22f090f2a7f012b71f306442c54f6b7dc4d2f))
* pass models to model constructors and update tests ([17466a7](https://github.com/souslesens/souslesensVocables/commit/17466a7886bd6d37277ad2c8f4cc827a20af2e09))

### [1.77.1](https://github.com/souslesens/souslesensVocables/compare/1.77.0...1.77.1) (2024-07-04)


### Bug Fixes

* **api:** allow user to get rdf graphs (only allowed graphs) ([a52db6a](https://github.com/souslesens/souslesensVocables/commit/a52db6a5f65bba7d1c0f91177aa45e5ec2d38ba9))

## [1.77.0](https://github.com/souslesens/souslesensVocables/compare/1.76.0...1.77.0) (2024-07-03)


### Features

* **KGquery:** Add a generic configuration to define links between tools ([62573d1](https://github.com/souslesens/souslesensVocables/commit/62573d1111a42c51a97c912066ffcdf9bac4eeda)), closes [#777](https://github.com/souslesens/souslesensVocables/issues/777)
* **tools:** toTools is defined plugin side ([a709430](https://github.com/souslesens/souslesensVocables/commit/a709430986392f41a091db28b6cc83ae69c3bb81))

## [1.76.0](https://github.com/souslesens/souslesensVocables/compare/1.75.2...1.76.0) (2024-07-01)


### Bug Fixes

* **logs:** don't zip old logs ([f5aa6a7](https://github.com/souslesens/souslesensVocables/commit/f5aa6a75b02657f0bce113e5f2254436f835aff1))

### [1.75.2](https://github.com/souslesens/souslesensVocables/compare/1.75.1...1.75.2) (2024-06-27)


### Features

* **KGbuilder:** batch select data in database ([63c9120](https://github.com/souslesens/souslesensVocables/commit/63c912077daf1a9206a631cd944feabe5b8c3e9a))

### [1.75.1](https://github.com/souslesens/souslesensVocables/compare/1.75.0...1.75.1) (2024-06-19)

## [1.75.0](https://github.com/souslesens/souslesensVocables/compare/1.74.2...1.75.0) (2024-06-19)

### [1.74.2](https://github.com/souslesens/souslesensVocables/compare/1.74.1...1.74.2) (2024-06-12)

### [1.74.1](https://github.com/souslesens/souslesensVocables/compare/1.74.0...1.74.1) (2024-06-12)

## [1.74.0](https://github.com/souslesens/souslesensVocables/compare/1.73.0...1.74.0) (2024-06-12)


### Features

* **ConfigEditor:** move all the promises in the same block ([fe46d7e](https://github.com/souslesens/souslesensVocables/commit/fe46d7e90c278e9cdc954376c08bc88127d25e9c))
* **ConfigEditor:** store the tab index in the URL for futher usage ([db9b8c4](https://github.com/souslesens/souslesensVocables/commit/db9b8c441e43fdcd83650046f81d29054efa9ff6))
* **graphManagement:** set chunk size to 10Mo ([1dac8f8](https://github.com/souslesens/souslesensVocables/commit/1dac8f88e92030c3fb4652855c233e06be44f519))
* **UI:** set or replace tool params when a tool is selected ([45154b9](https://github.com/souslesens/souslesensVocables/commit/45154b98df0f1b6ba80cd659bf53e82db8829da0))


### Bug Fixes

* prevent infinite rendering by moving state update outside of render flow ([8bb95d2](https://github.com/souslesens/souslesensVocables/commit/8bb95d22a154c8655629ce352524ba37d8aa66eb))

## [1.73.0](https://github.com/souslesens/souslesensVocables/compare/1.72.1...1.73.0) (2024-06-05)


### Features

* **configEditor:** Do not allow to publish source in PRIVATE group ([2a69032](https://github.com/souslesens/souslesensVocables/commit/2a69032223546d0a21dda5aae671a1f82a5bd4b7))
* **ConfigEditor:** store database events in the main log ([c900052](https://github.com/souslesens/souslesensVocables/commit/c9000525bcf3de9a21b3bb9d47106d2d66c4821e))
* **ConfigEditor:** store profile events in the main log ([b2195d2](https://github.com/souslesens/souslesensVocables/commit/b2195d2de2475e5947409c97e9954de950446cee))
* **ConfigEditor:** store source events in the main log ([db113d5](https://github.com/souslesens/souslesensVocables/commit/db113d505621496ee0847f80783135cef2284533))
* **ConfigEditor:** store user events in the main log ([f7f179e](https://github.com/souslesens/souslesensVocables/commit/f7f179e4ffd5523ac2451c1b30d3740e599c6255))
* **GraphManagement:** write log events during upload and download process ([e7bab68](https://github.com/souslesens/souslesensVocables/commit/e7bab68ae2e7077a3db1ae0b8516c314b0bb357e))
* **logs:** add action to logs ([73fa031](https://github.com/souslesens/souslesensVocables/commit/73fa0312a66d27aa680bfa41e5480d3f83bafd06))
* **logs:** log tools with his source (if available) ([3025b71](https://github.com/souslesens/souslesensVocables/commit/3025b7108a556836d6709d2218b242d635d91586))
* **mainapp:** add a function to write event in the vocables.log ([b58ad96](https://github.com/souslesens/souslesensVocables/commit/b58ad96a151b9df8e11d13b5ed56fd551bb5f566))
* **migrations:** add a field to vocables log (action) ([0204031](https://github.com/souslesens/souslesensVocables/commit/02040310edc45b1a177f3a59d9937ce10a7cbdc8))
* **responsive:** remove useless logs ([7796e01](https://github.com/souslesens/souslesensVocables/commit/7796e015c27371b16b1e62a3c51e56570863eb78))

### [1.72.1](https://github.com/souslesens/souslesensVocables/compare/1.72.0...1.72.1) (2024-05-22)

## [1.72.0](https://github.com/souslesens/souslesensVocables/compare/1.71.0...1.72.0) (2024-05-21)


### Features

* **api:** add a route to retrieve the log from a period ([8db082c](https://github.com/souslesens/souslesensVocables/commit/8db082c6d1fb739c5a4acbbcfa0b547d69fe7843))
* **api:** logs: add a query parameter to get a log file ([cb2e590](https://github.com/souslesens/souslesensVocables/commit/cb2e5905e83ad4c82806e1094d1041f3afc9e1be))
* **ConfigEditor:** add the possibility to visualize logs period ([443bd57](https://github.com/souslesens/souslesensVocables/commit/443bd5753970654168e40ccafaf55fcbe7063976))
* **logger:** only keep 12 log files with winston ([6c92247](https://github.com/souslesens/souslesensVocables/commit/6c922470fba903c5a869e26b70ea8b7d0d661134))
* **logging:** rotate logs every month ([8e63158](https://github.com/souslesens/souslesensVocables/commit/8e631587247eec6a4ec7ac91050c056a851664e3))
* **migrations:** migrate log files ([9125f5d](https://github.com/souslesens/souslesensVocables/commit/9125f5d837af068114a46d7a8833189ee8bb3a83))

## [1.71.0](https://github.com/souslesens/souslesensVocables/compare/1.70.2...1.71.0) (2024-05-16)


### Features

* allow to configure tools served as plugins ([534e902](https://github.com/souslesens/souslesensVocables/commit/534e9024abb892deeb2e182c387923cea88202cd))
* **configEditor:** display graph size ([1b9bca0](https://github.com/souslesens/souslesensVocables/commit/1b9bca0aabb95c9069372d08dac0f40530c6c86a))
* **graphManagement:** display graph size ([a67628c](https://github.com/souslesens/souslesensVocables/commit/a67628c15ff87be3f5a6a3cd060e6dda4c65d00b))
* **graphManagement:** restore sorting table + add graph size sorting ([3c0bbba](https://github.com/souslesens/souslesensVocables/commit/3c0bbbaa0137c8e03a9a7ea3f7377407b34a11a0))
* **migrations:** create a empty pluginsConfig file if not exists ([f15323c](https://github.com/souslesens/souslesensVocables/commit/f15323cac400859b3a4fe8d1f442fd93a135339c))


### Bug Fixes

* **ConfigEditor:** add the missing identifier header in DatabasesTable ([b9300b5](https://github.com/souslesens/souslesensVocables/commit/b9300b53e723fbffd8bcb27f982948a0ddaf9f92))
* **ConfigEditor:** do not crash when select the Source tab again ([3200368](https://github.com/souslesens/souslesensVocables/commit/3200368ef44eb8964960703c1e25c6fc317b3045))
* **graphManagement:** restore searchbar ([0bb78d9](https://github.com/souslesens/souslesensVocables/commit/0bb78d95b335dedc34eca40e303cfd62247ca6c6))

### [1.70.2](https://github.com/souslesens/souslesensVocables/compare/1.70.1...1.70.2) (2024-05-02)


### Bug Fixes

* **api/health:** remove sqlserver from health check (externaly managed now) ([74dc868](https://github.com/souslesens/souslesensVocables/commit/74dc8681813a06b59472362d41b843dba79c9952))

### [1.70.1](https://github.com/souslesens/souslesensVocables/compare/1.70.0...1.70.1) (2024-05-02)


### Bug Fixes

* **graphManagement:** typo in infobox ([178e95c](https://github.com/souslesens/souslesensVocables/commit/178e95cfcaebbbc5feadf331317536a329641b1d))

## [1.70.0](https://github.com/souslesens/souslesensVocables/compare/1.69.0...1.70.0) (2024-04-30)


### Features

* **GraphManagement:** catch unexpected errors during upload/download ([cb5b8fd](https://github.com/souslesens/souslesensVocables/commit/cb5b8fd603891190c452c4138d032126c7fb66a1)), closes [#701](https://github.com/souslesens/souslesensVocables/issues/701)
* **graphManagement:** display message to warn user that upload/download can be long ([7743566](https://github.com/souslesens/souslesensVocables/commit/774356655e5bc24ab23a1b92a6537509ae2e389a))
* **GraphManagement:** don't allow closing upload/download dialog while processing ([a807c8a](https://github.com/souslesens/souslesensVocables/commit/a807c8a0ca53c71c5b3af93d07cf8fb2967d304d)), closes [#699](https://github.com/souslesens/souslesensVocables/issues/699)
* **GraphManagement:** set upload to 95% during last post ([9258bb9](https://github.com/souslesens/souslesensVocables/commit/9258bb9383b6cea00fa9ac000d0871c910ed5d71))
* **GraphManagement:** stop progressing to 100% inconditionally on download ([f6403fd](https://github.com/souslesens/souslesensVocables/commit/f6403fda08d24d7d36956f666fb10c54a3749135)), closes [#700](https://github.com/souslesens/souslesensVocables/issues/700)

## [1.69.0](https://github.com/souslesens/souslesensVocables/compare/1.68.1...1.69.0) (2024-04-30)

### [1.68.1](https://github.com/souslesens/souslesensVocables/compare/1.68.0...1.68.1) (2024-04-29)

## [1.68.0](https://github.com/souslesens/souslesensVocables/compare/1.67.0...1.68.0) (2024-04-29)

## [1.67.0](https://github.com/souslesens/souslesensVocables/compare/1.66.1...1.67.0) (2024-04-26)

### [1.66.1](https://github.com/souslesens/souslesensVocables/compare/1.66.0...1.66.1) (2024-04-25)

## [1.66.0](https://github.com/souslesens/souslesensVocables/compare/1.65.0...1.66.0) (2024-04-25)

## [1.65.0](https://github.com/souslesens/souslesensVocables/compare/1.64.0...1.65.0) (2024-04-24)

### Features

-   **ConfigEditor:** add missing sort column in database, profiles and users tables ([e60ee4b](https://github.com/souslesens/souslesensVocables/commit/e60ee4beddcc360d207eafd6703f425cf98554d9))
-   **configEditor:** set owner and published in source form ([ef1d820](https://github.com/souslesens/souslesensVocables/commit/ef1d820dca511cf46e041153f995461beeee2887))
-   **ConfigEditor:** show the database identifier in the table ([024165c](https://github.com/souslesens/souslesensVocables/commit/024165ca9d09b93fdb2d38766be71ffbbbb42588))
-   **mainapp:** migrate the GraphManagement component to MaterialUI ([6c59daa](https://github.com/souslesens/souslesensVocables/commit/6c59daa93e933141a1cb5dbbcf18326c541e3c6f))
-   **mainapp:** migrate the kg-upload-app component to MaterialUI ([50b0127](https://github.com/souslesens/souslesensVocables/commit/50b0127306c4f022dd0772170c02bac634c9cc07))
-   **mainapp:** migrate the UserManagement component to MaterialUI ([32c2ec0](https://github.com/souslesens/souslesensVocables/commit/32c2ec07fde91c1222919a801f413bab85082c0c))

### Bug Fixes

-   **configEditor:** fix group form ([f18840a](https://github.com/souslesens/souslesensVocables/commit/f18840aed68a6d5ffde744fe86673e88952017ae))
-   **model/users:** getUserAccounts: don't return tokens ([c886f72](https://github.com/souslesens/souslesensVocables/commit/c886f72a48c244f93ba938b18577b802611190b6))
-   remove a console.log ([33a6a29](https://github.com/souslesens/souslesensVocables/commit/33a6a29e38f41e214f1e17748f12eeb520f97047))
-   set owner=me and published=false if user is not admin ([c83f0cc](https://github.com/souslesens/souslesensVocables/commit/c83f0cc8a39de1b43900e12bd966decde2cfe784))

## [1.64.0](https://github.com/souslesens/souslesensVocables/compare/1.63.1...1.64.0) (2024-04-18)

### [1.63.1](https://github.com/souslesens/souslesensVocables/compare/1.63.0...1.63.1) (2024-04-17)

### Bug Fixes

-   add missing databases.json.default to config_templates ([bab4c66](https://github.com/souslesens/souslesensVocables/commit/bab4c66f61eecfa2c30811fc96e07bb9f6670d27))
-   **ConfigEditor:** fix default theme being selected instead of current theme in profile form ([a95c939](https://github.com/souslesens/souslesensVocables/commit/a95c9392bbea108b06d100109bfaf744fe55f0ff))
-   **migration:** use fast-glob instead of glob ([10b25d6](https://github.com/souslesens/souslesensVocables/commit/10b25d643f0ac2765107c83033dbb63a41fe5e4a))

## [1.63.0](https://github.com/souslesens/souslesensVocables/compare/1.62.1...1.63.0) (2024-04-16)

### Features

-   add the api routes and models for databases configuration ([acc24aa](https://github.com/souslesens/souslesensVocables/commit/acc24aa41db27ac70cc7acd32859ca81a6f1b3e9))
-   add the databases.json file to the config module ([412ade9](https://github.com/souslesens/souslesensVocables/commit/412ade9eec52c856fbce013f8eb2289cda3a4fd1))
-   **api:** add user databases route ([aee6943](https://github.com/souslesens/souslesensVocables/commit/aee694366089a268b337a9d6f99f9d28e62c012c))
-   **api:** implements database management with kgcreator ([6d1965d](https://github.com/souslesens/souslesensVocables/commit/6d1965d08dea6623d51fe57a8d94743d8c3309d7))
-   **api:** move database api to admin section and resrict usage to admin ([4a483a5](https://github.com/souslesens/souslesensVocables/commit/4a483a5d80d13324807cdca2e31c769d2b17131a))
-   **configEditor:** cleanup the sourcesTable component and show the source group ([e0d4104](https://github.com/souslesens/souslesensVocables/commit/e0d41047f3bef25ade894a0fbef4acb3ef7a1790))
-   **configEditor:** use the same interface for all the tabs ([2eba224](https://github.com/souslesens/souslesensVocables/commit/2eba2248a8457aaae709a5ef174fe6ed255cf5ad))
-   **database:** allow to try database connection from the configEditor ([06a9e5c](https://github.com/souslesens/souslesensVocables/commit/06a9e5cc1dc607c01a94fb6c756a53381ce79f40))
-   implements add and update database actions ([09ad09d](https://github.com/souslesens/souslesensVocables/commit/09ad09d4269f7785f7e39d66fc2476de9a86c314))
-   implements the databases tab in the configEditor ([09660e1](https://github.com/souslesens/souslesensVocables/commit/09660e1cf2c143e10e9bf238e538c924cf2a7814))
-   **kgcreator:** implement the new database system ([b2310bc](https://github.com/souslesens/souslesensVocables/commit/b2310bcb651cd529818352be6555f14a2aa1ac23))
-   **kg:** implements database management for KGBuilder ([cd2f329](https://github.com/souslesens/souslesensVocables/commit/cd2f3299d2bf7005f61a44134edc73561415f3a8))
-   **KG:** start to works on knex integration for the KGCreator tool ([196a0a5](https://github.com/souslesens/souslesensVocables/commit/196a0a50de551205041e84ada31cb916405fb2a4))
-   **mainapp:** add the PasswordField component to the configEditor ([c2fc82a](https://github.com/souslesens/souslesensVocables/commit/c2fc82a8e30d8d4a062f2b7cc50d885638140c24))
-   **migration:** migrate all config files ([e55eae8](https://github.com/souslesens/souslesensVocables/commit/e55eae895b24316a612ad5488bd1b77331e44b3f))
-   **migrations:** migrate databases ([038f780](https://github.com/souslesens/souslesensVocables/commit/038f78086682db41423e6449d6cb85525ba8395b))
-   **migrations:** migrate mappings files ([742f05d](https://github.com/souslesens/souslesensVocables/commit/742f05de42ae9f68a8d2192fb9bc419cf6031ec8))
-   **migrations:** migrate SQLServer from mainConfig.json to databases.json ([e291c95](https://github.com/souslesens/souslesensVocables/commit/e291c956e0300845a52e2dac595b5a12298a7b98))
-   **model/databases:** add query method and use it in api/v1/admin/databases/test ([fd93769](https://github.com/souslesens/souslesensVocables/commit/fd93769cf32cfc36d30ce016333c58c58d5ec8f9))
-   **model:** add an API route to retrieve a specific database ([63628f8](https://github.com/souslesens/souslesensVocables/commit/63628f882ce31ca7a3c0e0192e7090bd61705671))

### Bug Fixes

-   **api:** remove the useless \_type attribute from Database schema ([f44cfcf](https://github.com/souslesens/souslesensVocables/commit/f44cfcff245db936658793f28bf9e6b52105093c))
-   **UserManagement:** import after timeout ([00b0261](https://github.com/souslesens/souslesensVocables/commit/00b02610b59859247dd87c65f321c5ea5b4e5d4e))

### [1.62.1](https://github.com/souslesens/souslesensVocables/compare/1.60.1...1.62.1) (2024-04-03)

## Fixed

-   **user/model**: fix idAdmin method

## [1.62.0](https://github.com/souslesens/souslesensVocables/compare/1.61.0...1.62.0) (2024-04-03)

### Bug Fixes

-   **CHANGELOG:** fix duplicated release ([63cf72f](https://github.com/souslesens/souslesensVocables/commit/63cf72f78c2095fb5bd5a933ecd7692e4bfcfc1c))

## [1.61.0](https://github.com/souslesens/souslesensVocables/compare/1.60.0...1.61.0) (2024-03-29)

### Features

-   **ConfigEditor:** autocomplete group in the edit source form ([dc610d7](https://github.com/souslesens/souslesensVocables/commit/dc610d7d813c0782a420c4d0ac031225b05a8a55))
-   **configEditor:** sort sources by graphURI and Groups ([7e01253](https://github.com/souslesens/souslesensVocables/commit/7e012539972a0692e74f9474ee7dadaecb22e055))
-   **configEditor:** source is readOnly by default ([af79e14](https://github.com/souslesens/souslesensVocables/commit/af79e14ea4231bc426d1b485b5d0a116cc645612))
-   **graphManagement:** filter sources ([4cd1d51](https://github.com/souslesens/souslesensVocables/commit/4cd1d51c816f56485711b8c653587a238376b6da))
-   **graphManagement:** use mui table with sorting ([1027a84](https://github.com/souslesens/souslesensVocables/commit/1027a84959cc8f8e68e21fbd6179f380f406e85f))

### Bug Fixes

-   remove console.log ([54aee8e](https://github.com/souslesens/souslesensVocables/commit/54aee8e14bf7543da801a6ae488963aa9bf6cb64))

## Fixed

-   **user/model**: fix idAdmin method

## [1.60.0](https://github.com/souslesens/souslesensVocables/compare/1.59.0...1.60.0)

## [1.59.0](https://github.com/souslesens/souslesensVocables/compare/1.58.0...1.59.0)

## [1.58.1](https://github.com/souslesens/souslesensVocables/compare/1.57.0...1.58.1)

### Fixed

-   Rename KgqueryQueryTab.html to KGqueryQueryTab.html

## [1.58.0](https://github.com/souslesens/souslesensVocables/compare/1.57.0...1.58.0)

## [1.57.2](https://github.com/souslesens/souslesensVocables/compare/1.56.0...1.57.2)

### Fixed

-   /api/v1/databases is restrictLoggedUser

## [1.57.1](https://github.com/souslesens/souslesensVocables/compare/1.56.0...1.57.1)

### Fixed

-   /api/v1/users/theme return defaultTheme if no theme is found

## [1.57.0](https://github.com/souslesens/souslesensVocables/compare/1.56.0...1.57.0)

> [!IMPORTANT]
> Updating to 1.57 require a data migration. Execute the following script after upgrade.

```bash
npm run migrate
```

## [1.56.0](https://github.com/souslesens/souslesensVocables/compare/1.55.0...1.56.0)

> [!IMPORTANT]
> Updating to 1.56 require a data migration. Execute the following script after upgrade.

```bash
npm run migrate
```

### Changed

-   Theme: Theme is set on user's profile

## [1.55.1](https://github.com/souslesens/souslesensVocables/compare/1.54.0...1.55.1)

### Fixed

-   GraphManagement -> Graphmanagement and TimeLine -> Timeline

## [1.55.0](https://github.com/souslesens/souslesensVocables/compare/1.54.0...1.55.0)

## [1.54.0](https://github.com/souslesens/souslesensVocables/compare/1.53.0...1.54.0)

### Changed

-   Configure default theme in `mainConfig.json`
-   Show/Hide theme selector in `mainConfig.json`

> [!IMPORTANT]
> Updating to Unrelease require a data migration. Execute the following script after upgrade.

```bash
npm run migrate
```

## [1.53.0](https://github.com/souslesens/souslesensVocables/compare/1.52.0...1.53.0)

## [1.52.0](https://github.com/souslesens/souslesensVocables/compare/1.51.0...1.52.0)

## [1.51.0](https://github.com/souslesens/souslesensVocables/compare/1.50.0...1.51.0)

> [!IMPORTANT]
> Updating to Unrelease require a data migration. Execute the following script after upgrade.

```bash
npm run migrate
```

### Added

-   npm run migrate command to play migrations
-   Add allowSourceCreation and maxNumberCreatedSource to users.json entries
-   Add owner and published to sources.json entries

## [1.50.0](https://github.com/souslesens/souslesensVocables/compare/1.49.0...1.50.0) - 2023-12-22

### Added

-   Add a button to copy the token in the clipboard

### Changed

-   Sort the sources list in the GraphManagement tool

## [1.49.0](https://github.com/souslesens/souslesensVocables/compare/1.48.0...1.49.0) - 2023-12-19

### Added

-   Interface to manage token

### Changed

-   token are generated with ulid and hash of login to avoid collision

## [1.48.0](https://github.com/souslesens/souslesensVocables/compare/1.47.0...1.48.0) - 2023-12-18

### Changed

-   Use token to authenticate with API
-   Use Authorization barear intead of x-token

## [1.47.1](https://github.com/souslesens/souslesensVocables/compare/1.46.2...1.47.0) - 2023-12-12

## [1.47.0](https://github.com/souslesens/souslesensVocables/compare/1.46.2...1.47.0) - 2023-12-12

## [1.46.2](https://github.com/souslesens/souslesensVocables/compare/1.45.0...1.46.2) - 2023-12-05

### Fixed

-   Unit tests

## [1.46.1](https://github.com/souslesens/souslesensVocables/compare/1.45.0...1.46.1) - 2023-12-05

> [!IMPORTANT]
> Updating to Unrelease require a data migration. Execute the following script after upgrade.

```bash
node scripts/migrations/migration_1.45_users.js -f config/users/users.json -w
```

### Fixed

-   GraphManagement using `sls-api` use the user token

## [1.46.0](https://github.com/souslesens/souslesensVocables/compare/1.45.0...1.46.0) - 2023-12-05

### Added

-   GraphManagement tools: download and upload RDF graph
-   Add new entries in `mainConfig.json`:
    -   `souslesensUrlForVirtuoso`: Souslesens URL from virtuoso (optional, will use
        `souslesensUrl` if not defined)
    -   `slsApi`: `sls-api` info if an instance of `sls-api` is used.

Example:

```json
"souslesensUrlForVirtuoso" : "http://host.docker.internal:3010",
"slsApi": {
    "url": "http://localhost:8000"
}
```

## [1.45.0](https://github.com/souslesens/souslesensVocables/compare/1.44.0...1.45.0) - 2023-12-05

## [1.44.0](https://github.com/souslesens/souslesensVocables/compare/1.43.0...1.44.0) - 2023-11-27

> [!IMPORTANT]
> Updating to Unrelease require a data migration. Execute the following script after upgrade.

```bash
node scripts/migrations/migration_1.44_config.js -c config -w
```

### Changed

-   Remove `blender` field from `sources.json`
-   Remove `default_sparql_url` from `mainConfig.json`

## [1.43.1](https://github.com/souslesens/souslesensVocables/compare/1.42.0...1.43.1) - 2023-11-22

## [1.43.0](https://github.com/souslesens/souslesensVocables/compare/1.42.0...1.43.0) - 2023-11-20

### Fixed

-   Add trailing / to COPY instruction in Dockerfile
-   Disable name field when editing source/profile form
-   Source form: group cannot start with a /

### Changed

-   Replace groups in the Users table with profiles
-   Remove `blender` from profiles

### Added

-   help button on all fields of the source form

## [1.42.3](https://github.com/souslesens/souslesensVocables/compare/1.42.2...1.42.3) - 2023-10-11

### Fixed

-   KGcreator upload form is now displayed

## [1.42.2](https://github.com/souslesens/souslesensVocables/compare/1.42.1...1.42.2) - 2023-10-10

### Fixed

-   `npm ci` install both node app **and** mainapp.

## [1.42.1](https://github.com/souslesens/souslesensVocables/compare/1.42.0...1.42.1) - 2023-10-10

### Fixed

-   Remove unused `node-pty` from npm dependencies

## [1.42.0](https://github.com/souslesens/souslesensVocables/compare/1.41.0...1.42.0) - 2023-10-10

> [!IMPORTANT]
> This release change the `npm` command to start the application. See `package.json` and
> `README.md` to get the new commands

### Added

-   Add `ElasticSearch.skipSslVerify` option to mainConfig.json to disable ssl check when
    using an ElasticSearch instance with self-signed certificate
-   This `CHANGELOG.md`

### Changed

-   Rename `loginScheme` to `restrictLoggedUser`
-   Use vitejs to build mainapp
-   Reorder docker instruction to build image faster
-   Change `npm` commands

## [1.37.0](https://github.com/souslesens/souslesensVocables/compare/1.36.0...1.37.0)

> [!IMPORTANT]
> Updating to 1.37.0 require a data migration. Execute the following script after upgrade.

```bash
node scripts/migrations/migration_1.37_sources.js -c config -w
```

## [1.33.0](https://github.com/souslesens/souslesensVocables/compare/1.32.4...1.33.0)

> [!IMPORTANT]
> Updating to 1.33.0 require a data migration. Execute the following script after upgrade.

```bash
node scripts/migrations/remove_admin_profile_migration.js -c config -w
```

## [1.30.0](https://github.com/souslesens/souslesensVocables/compare/1.29.0...1.30.0)

> [!IMPORTANT]
> Updating to 1.30.0 require a data migration. Execute the following script after upgrade.

```bash
node scripts/migrations/controller-migration.js -c config -w
```

## [1.27.0](https://github.com/souslesens/souslesensVocables/compare/1.26.0...1.27.0)

> [!IMPORTANT]
> Updating to 1.27.0 require a data migration. Execute the following script after upgrade.

```bash
node scripts/migrations/sources_access_control_migration_treeview.js -c config -w
```
