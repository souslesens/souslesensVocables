# Semantizer

## Purpose

Semantizer builds a domain ontology and its MappingModeler mapping from a relational database, step by step, with
an AI proposing and the user deciding. Each step proposes one layer of the model, the user reviews it on cards and a
graph, and the next step starts from what was decided.

The tool never asks the AI for the whole ontology at once. Each step asks a narrow question, grounded in the schema,
in samples of the data and in the upper ontologies the source imports.

## The steps in plain words

### Words used below

| Word | Meaning |
|---|---|
| Primary key (PK) | The column that identifies the thing a row describes, as the number of an order. |
| Foreign key (FK) | A column pointing at the primary key of another table, as the customer number written on an order. |
| Declared key | A key the database itself declares, with a constraint. It is certain. |
| AI key | A key the database does not declare, found by the AI in the data. Its constraint name starts with `found_in_the_data_`. It is a proposal. |
| Domain | One sentence naming the business of the database, as "transport of dangerous goods". Every later prompt starts from it. |
| Upper ontologies | The ontologies the source imports (IOF, BFO...). Every new class is placed under one of their classes. |
| Reading | What one row of a table really stands for: a physical object, a kind of object in a catalog, a role, a period... The table name often does not say. |
| Superclass option | A class of the upper ontologies the new class could go under, with a probability. The user picks one. |
| Proposal | What the AI proposes at a step. Each item of a proposal waits for the decision of the user. |

### The whole workflow

```mermaid
flowchart TD
    subgraph P[Preparation]
        p1[Enriched ontology model<br/>of each import, as text]:::program
    end
    subgraph K[Finding the keys]
        k0[Samples and profiles<br/>of every column]:::program --> k1[Candidate pairs<br/>of columns, up to 150]:::ai
        k1 --> k1b[Shared distinct values<br/>of each pair, in SQL]:::program --> k2[PK of each table,<br/>each pair: FK or not]:::ai
        k2 --> k3[Repeated identifiers judged,<br/>code and computed tables<br/>set apart]:::ai
    end
    P -->|classes and properties<br/>of the upper ontologies| S1
    subgraph S1[1. Master data]
        a1[Domain + main objects<br/>and their tables]:::ai --> a2[Readings tested<br/>on the data]:::ai --> a3[Superclass options]:::ai --> a4[Choose reading<br/>and superclass]:::user
    end
    subgraph S23[2. Core reference data, 3. Orchestration classes]
        b1[Same pipeline as step 1,<br/>starting from your choices]:::ai --> b2[Choose reading<br/>and superclass]:::user
    end
    subgraph S4[4. Relations]
        c1[One relation per key<br/>between two classes]:::program --> c2[Property options<br/>per superclass combination]:::ai --> c3[Choose the property]:::user
    end
    subgraph S5[5. Ontology]
        d1[Classes written<br/>in the source]:::program
    end
    subgraph S6[6. Mapping]
        e1[Identifier of a row,<br/>option per column]:::ai --> e2[Choose the options]:::user
    end
    subgraph S7[7. Build]
        f1[MappingModeler mapping<br/>written]:::program
    end
    K -->|PK and FK, declared and AI| S1
    S1 -->|decided classes| S23
    S23 -->|decided classes| S4
    S4 -->|decided relations| S5
    S5 --> S6
    S6 -->|decided mappings| S7

    classDef program fill:#eeeeee,stroke:#888888
    classDef ai fill:#dbe8ff,stroke:#4a6fd0
    classDef user fill:#dcf5dc,stroke:#3a8a3a
```

Grey: a program, no AI. Blue: the AI proposes. Green: the user decides.

### Before the steps: preparation

```mermaid
flowchart LR
    imports[Imports of the source<br/>at most 1000 classes each<br/>most abstract first]:::program --> enriched[Enriched ontology model<br/>of each import<br/>getEnrichedOntologyModel]:::program
    enriched --> classesText[Classes text<br/>IRI, label, definition, axioms<br/>also most specific first]:::program
    enriched --> modelText[Model text<br/>classes + object properties<br/>definition, domain, range, inverse]:::program
    allImports[Every import, whatever its size]:::program --> models[OntologyModels<br/>to check a property<br/>fits domain and range]:::program
    schema[Schema of the database]:::program
    classesText & modelText & models & schema --> memory[(Kept in memory<br/>per source)]
    classDef program fill:#eeeeee,stroke:#888888
```

- **The enriched ontology model** of an import is its ontology model as `OntologyModels` builds it, with its
  restrictions filled, each class given its axioms in Manchester syntax, and the definitions and examples of each class
  and object property.
- **Two texts are written from it.** The classes text (each class with its IRI, label, definition and axioms) is read by
  the classification of steps 1 to 3. The model text adds the object properties with their domain and range, read by
  step 4. A term imported by several ontologies is written once, under the most abstract one.
- **Only the imports of at most 1000 classes are written in the prompts**, sorted most abstract first. Every import,
  even a bigger one, is still loaded in `OntologyModels`, to check that a proposed property fits its two classes.
- Kept in memory per source. A restart of the server forgets it, and the page prepares the source again on its own.

#### The enriched ontology model

`bin/enrichedOntologyModel.js` starts from the ontology model `OntologyModels` builds for Lineage and adds what a
model needs to read an ontology: definitions, examples, axioms, parents.

| Part | Field | Content | From |
|---|---|---|---|
| Model | `graphUri` | named graph of the ontology | OntologyModels |
| Model | `classesCount` | number of named `owl:Class` | OntologyModels |
| Class | `id`, `label` | IRI and label | OntologyModels |
| Class | `superClass`, `superClassLabel` | direct named superclass | OntologyModels |
| Class | `parents` | path of the class in the Lineage tree of the source, imports left out | added |
| Class | `definitions` | `skos:definition`, IOF `naturalLanguageDefinition`, English or untagged | added |
| Class | `examples` | `skos:example` | added |
| Class | `axioms` | `subClassOf`, `equivalentTo`, `disjointWith`, `disjointUnionOf` in Manchester syntax | added |
| Object property | `id`, `label` | IRI and label | OntologyModels |
| Object property | `inverseProp`, `superProp` | inverse and parent property | OntologyModels |
| Object property | `definitions`, `examples` | as for classes | added |
| Constraint, per property | `domain`, `range` and their labels | `rdfs:domain`, `rdfs:range` | OntologyModels |
| Restriction, per property | `domain`, `range`, `constraintType`, `cardinalityValue` | restrictions under `subClassOf`, those Lineage did not read already | completed |
| Datatype property | `id`, `label`, `domain`, `range` | `nonObjectProperties` | OntologyModels |

The model is cached for the life of the server (`enrichedOntologyModelsCache`). The prompts receive it as text, one
entry per class (label, Definition, Example, SubClassOf, EquivalentTo, DisjointWith, DisjointUnionOf) and, for step 4,
one entry per object property (Definition, Example, Domain, Range, InverseOf, SubPropertyOf). The datatype properties
are not written in these texts.

### Before the steps: preparing a database

```mermaid
flowchart TD
    open[User opens a database<br/>in Semantizer]:::user --> prepRoute[POST /semantizer/proposals<br/>source, upper ontologies, databaseId]:::program
    prepRoute --> prepSource[prepareSource<br/>ontology texts + schema<br/>in memory per source]:::program
    prepRoute --> start[startDatabaseAnalysis<br/>once per database<br/>and server start]:::program

    subgraph input[Where the schema comes from]
        live[Live database<br/>information_schema, public schema:<br/>columns, PK, FK, comments]:::program
        file[SQL schema file<br/>plain pg_dump uploaded by POST /databases/schemaFile<br/>saved in data/schemaFile/source/<br/>CREATE TABLE, ALTER TABLE, COMMENT read]:::program
    end
    start --> readSchema[readDatabaseSchema<br/>schemaFile named in the mapping?]:::program
    readSchema -->|no| live
    readSchema -->|yes, no rows| file
    live & file --> schema[schema<br/>columns, primaryKeys, foreignKeys, comments<br/>indexed by table and by table.column]:::program

    schema --> saved{semantizer saved<br/>in the mapping?}
    saved -->|complete| reuse[Reused as they are]:::program
    saved -->|tableGroups or<br/>masterData missing| complete[Only the missing steps run]:::ai
    saved -->|none| detect[Database analysis<br/>see next section]:::ai
    detect <--> measures[(databaseMeasures.json<br/>data/semanticVirtualDB/database/<br/>samples, profiles, pair measures)]
    complete & detect --> write[(semantizer written<br/>in the mapping file)]
    reuse & write --> merged[addProposedKeysToSchema<br/>AI keys added to the schema,<br/>a declared key always wins]:::program
    merged --> prompts[Database text of every prompt<br/>describeKeyedDatabase]:::program
    start -.->|progress, socket aiDatabaseAnalysis| open

    classDef program fill:#eeeeee,stroke:#888888
    classDef ai fill:#dbe8ff,stroke:#4a6fd0
    classDef user fill:#dcf5dc,stroke:#3a8a3a
```

| Structure | Content | Lives in |
|---|---|---|
| `schema` | `columns` [table, column, data type, nullable], `primaryKeys` [table, column], `foreignKeys` [constraint, table, column, referenced table, referenced column], `comments` | read at each use, never stored |
| `columnsByTable`, `columnsByQualifiedName` | the same columns indexed by table and by `table.column` | memory |
| `tableInspections` | per table: 5 sample rows as text, and per column the filled count and the distinct count | `databaseMeasures.json` |
| `databaseMeasures` | `inspectionsByTable`, and `overlapsByPairKey`: the shared distinct values of each measured pair | `data/semanticVirtualDB/<database>/databaseMeasures.json` |
| `semantizer.aiProposals` (keys part) | `primaryKeys` [table, columns, reason], `tablesWithoutIdentifier` [table, columns, reason], `foreignKeys` [table, column, referenced table, referenced column], `rejectedPairs` (refused by the model), `tableGroups` [table, group, reason] | mapping file of the source |
| `semantizer.computed` (keys part) | `rejectedPairs` refused by a check of the code, `repeatedValueChecks` {table: what reading the repeated values of its primary key showed} | mapping file of the source |
| database text of the prompts | each table with its columns, types, keys declared and AI, comments, then the tables pointing at each table and the tables without identifier | built for each prompt |

- **A declared key always wins.** An AI primary key is kept only for a table that declares none, an AI foreign key only
  for a column that declares none.
- **Deleting the keys** (`DELETE /semantizer/proposals`) removes the `semantizer` from the mapping, every proposal included, the
  readings of the tables kept: the next
  opening of the database detects them again from scratch. The measures of `databaseMeasures.json` stay.
- A database analysis that failed is not run again before the server restarts.

### Before the steps: finding the keys

Many databases declare few keys, views declare none. Without keys there are no relations between tables, so the tool
first looks for the missing ones in the data.

```mermaid
flowchart TD
    s[1. Samples<br/>5 rows per table]:::program --> p[2. Profiles<br/>per column: distinct values, nulls]:::program
    s --> c[3. Candidate pairs<br/>a small model reads schema + samples<br/>and names up to 150 pairs of columns<br/>that may hold the same values]:::ai
    c --> m[4. Measure each pair in SQL<br/>distinct values shared /<br/>distinct values of each column]:::program
    p --> m
    m --> d[5. Decision<br/>the PK of each table without one,<br/>the tables no column identifies,<br/>each measured pair: FK or not]:::ai
    d --> r[6. Repeated identifiers<br/>rows sharing a value of a chosen PK<br/>read, then judged: one object or not]:::ai
    r --> g[7. Table groups<br/>code tables, computed tables]:::ai
    g --> st1[8. Step 1: master data]:::ai
    st1 --> save[(9. Saved in the semantizer)]
    classDef program fill:#eeeeee,stroke:#888888
    classDef ai fill:#dbe8ff,stroke:#4a6fd0
```

- **A pair is two columns of two tables**, as `order.customer_id` and `customer.id`. The small model (Claude Haiku 5.5)
  only proposes which pairs are worth measuring. It decides nothing.
- **Measuring a pair** counts the distinct values both columns share. If `order.customer_id` has 800 distinct values,
  `customer.id` 1000, and they share 795, nearly every value of the first is found in the second: it is very likely a
  foreign key. If they share 40, it is not.
- **The decision** is taken by the model of the proposals (`openai/gpt-6.1-sol`) from the schema, the samples, the
  profiles and the measures. It decides every measured pair and never adds a pair that was not measured. The pairs or
  tables it left out are asked again once.
- **Repeated identifiers**: when the values of a chosen PK repeat, a program reads a few rows sharing the same value
  (3 values, 5 rows each), and the model judges whether they describe one object (copies of a row, an object over
  several rows) or whether the column does not identify the object.
- **Table groups**: code tables (statuses, units, countries, their code and label) and computed tables (aggregates,
  exports) are shown apart, so the user starts from the tables of the business.
- Samples, profiles and measures are cached per database in `databaseMeasures.json`: a second run only reads the tables
  whose columns changed.
- A source given as a SQL schema file has no rows: no samples, no measures, its keys are the declared ones only.

### Step 1: master data

Runs at the end of the database analysis, not from a route of its own (`generateMasterDataProposals` in `bin/semantizer/steps/masterData.js`).

```mermaid
flowchart TD
    in[Prompt master_data_identification.md<br/>+ rules of the master-data skill<br/>+ database text: schema, declared and AI keys,<br/>tables pointing at each table,<br/>tables without identifier, code and computed tables<br/>no rows]:::program
    in --> g[1. Proposal, one call<br/>domain: one sentence<br/>per master data: label, definition, reason,<br/>tables, evidence query when the schema<br/>leaves open what a row denotes]:::ai
    g --> r[2. readProposedEntities<br/>a table the schema does not hold is dropped<br/>the evidence query runs: 20 rows]:::program
    r --> t[3. layOutReadings: one agent per master data, all at once<br/>prompt class_readings.md<br/>up to 6 run_sql to test its readings,<br/>looking for rows that contradict them<br/>answers 1 to 3 readings]:::ai
    t --> c[4. classifyClasses: one call for all<br/>prompt class_classification.md<br/>+ upper ontology classes, most specific first<br/>existing class, or new class with<br/>up to 3 superclass options adding up to 100,<br/>a split when two readings fall in disjoint branches]:::ai
    c -->|entities refused| c2[asked again once,<br/>then unclassified]:::ai
    c --> s[(masterData<br/>written in semantizer.aiProposals)]
    c2 --> s
    s --> u[Card of each master data:<br/>choose the reading and the superclass,<br/>or leave it to the relations of step 4]:::user
    u --> next[Decisions feed step 2,<br/>and a change is carried<br/>to the proposals already made]:::program

    classDef program fill:#eeeeee,stroke:#888888
    classDef ai fill:#dbe8ff,stroke:#4a6fd0
    classDef user fill:#dcf5dc,stroke:#3a8a3a
```

| Structure | Fields |
|---|---|
| `masterData` | `domain`, `entities` [entities], `classificationByClass` {class key: classification}, `model`, `proposedAt`, `changeLog` |
| entity | `id`, `label`, `definition`, `reason`, `tables` (main one first), `evidence` {purpose, sql, columns, rows}, `readings`, `decision`, `isUserAddition`, `isClassReplaced` |
| reading | `id`, `label`, `rowIs` (what one row is), `inData` (what the queries found), `example` {purpose, columns, 3 rows}, `askBusiness` (the question to ask the business), `definition`, `classKey` |
| classification | `existingClass`: `classId`, `classLabel`, `classSource`; or `newClass`: `classLabel`, `superClassOptions` [`id`, `superClassId`, `superClassLabel`, `superClassSource`, `definition`, `probability`, `impact`], `split`; or `unclassified`: `reason` |
| decision | `status` (`retained`, `replaced` when what is chosen is the user's), `readingId`, `superClassId`; or `isLeftToRelations` when the user lets the relations of step 4 settle the superclass; null while undecided |

- **What the master data are** is set by the rules of the `master-data` skill: the objects the business transacts with
  or manages, not transactional nor reference data, one entity per object even over several tables, labelled by its
  business term in the singular.
- **The proposal reads no row.** Rows are read only by the evidence query of an entity and by its readings agent.
- **A reading must come from the data.** The agent looks for rows that contradict each reading; a reading the data
  contradict is dropped or kept with the contradiction said in `inData`. Its example is the rows of a query the agent
  really ran.
- **Readings share one class.** The superclass the user picks settles which reading holds.
- **The next steps name a class by its id.** A class renamed or removed after step 2 is proposed shows renamed or gone in
  step 3 and in the relations of step 4 at once, without proposing them again; a change of its tables computes the relations
  again.
- **On failure** (ontologies not prepared, model error, classification refused) the step is only logged on the server
  and `masterData` stays empty; it is asked again at the next opening, after a server restart.

### Step 2: core reference data

- **In:** the decided master data, and why you decided them (what you asked in the chat is kept).
- **The AI:** the other objects of the business around the master data, with the same readings and superclass options.
- **You:** decide them as in step 1.

### Step 3: orchestration classes

- **In:** the decided classes of steps 1 and 2.
- **The AI:** the things that join them over time: orders, notifications, assignments, contracts. Some have a table,
  some are only implicit in columns of another table.
- **You:** decide them as before.

### Step 4: semantic relations

Runs when you click, from `generateRelationProposals` in `bin/semantizer/steps/relations.js`. One AI call only: the program finds the relations, the AI
only names their property.

```mermaid
flowchart TD
    in[Classes of steps 1 to 3 with their tables,<br/>every key declared or AI, the domain]:::program
    in --> l[1. computeRelations, no AI<br/>one relation per foreign key between the classes of its two tables,<br/>one per column of an implicit orchestration class of step 3,<br/>one per other class sharing the row of a main class]:::program
    l --> a[2. Superclasses of each end<br/>decided: one; undecided: each superclass option<br/>a superclass picked in the step 4 graph counts as undecided]:::program
    a --> k[3. Combinations: one per pair of superclasses<br/>the two ends may take]:::program
    k -->|more than 180| e[Refused: decide first the superclass<br/>of the classes making the most combinations,<br/>the 5 first are named]:::user
    k -->|180 or less| f[4. readFittingPropertiesByClassPair<br/>per pair of upper classes, both ways,<br/>the properties whose domain and range fit,<br/>read by OntologyModels as the plugin does,<br/>10 pairs at a time]:::program
    f --> p[5. One AI call, relation_properties.md<br/>+ object properties of the upper ontologies<br/>+ domain + each relation with its evidence<br/>and, per combination, the allowed properties]:::ai
    p --> r[6. readPropertyOptions<br/>an option outside the allowed properties dropped,<br/>at most 3 per combination,<br/>cardinality one or several unless the key is declared]:::program
    r --> s[(relations<br/>written in semantizer.aiProposals)]
    s --> u[Relations graph: you pick the property of each relation,<br/>or choose a superclass of a class as a trial]:::user
    u -->|superclass decided| g[Relations of that class with no option fitting<br/>the two decided superclasses<br/>are asked again to the AI, the others keep theirs]:::ai
    g --> s

    classDef program fill:#eeeeee,stroke:#888888
    classDef ai fill:#dbe8ff,stroke:#4a6fd0
    classDef user fill:#dcf5dc,stroke:#3a8a3a
```

| Structure | Fields |
|---|---|
| `relations` | `relations`, `model`, `proposedAt`, `changeLog` |
| relation | `id` (kept when the relations are computed again), `fromClass`, `toClass`, `viaOrchestration` (the orchestration class it goes through), one of `foreignKey`, `rowColumns`, `sameRowTable` (what carries it), `propertyOptions`, `hasNoAllowedProperty`, `cardinality`, `inverseCardinality`, `fittingPropertiesByClassPair`, `decision` |
| `foreignKey` | `table`, `columns`, `referencedTable`, `referencedColumns`, `isFoundInData` (AI key), `multiplicities` (declared key only) |
| property option | `id`, `propertyIri`, `propertyLabel`, `propertySource`, `reason`, `probability`, `isInverse` (the property goes from `toClass` to `fromClass`), `assumes` [{`class`, `superClass`}] (the superclasses the option is valid under) |
| decision | `status`, `propertyIri` |

- **Which classes are related is never an AI choice.** A relation needs a key or a shared row in the database.
- **The AI chooses only among allowed properties.** Domain and range are checked before the call, and an option
  outside the allowed list is dropped after it. `hasNoAllowedProperty` marks a relation where no property fits any
  combination: the graph shows "no proposal".
- **Combinations grow fast.** A relation between two classes with 3 superclass options each makes 9 combinations. Past
  180 in total (about 4 minutes of AI), the generation is refused until some superclasses are decided.
- **Deciding a superclass later** does not propose every relation again: only the relations of that class left with no option
  fitting the two decided superclasses (`proposeRelationsAgain`).
- **Multiplicities:** read from the schema for a declared key, asked to the AI for an AI key, an implicit orchestration class or a
  shared row.

### Step 5: ontology

- **No AI.** It shows the ontology the decisions make, and writes in the source the new classes with their superclass
  and definition. Where you did not decide, the most probable option of the AI is taken. A class already in the source
  with the same label is reused.
- A relation with no property proposed blocks the writing: choose one or remove the relation first.

### Step 6: mapping

Runs when you click, from `generateMappingProposals` in `bin/semantizer/steps/mapping.js`. One AI call per class, three at a time.

```mermaid
flowchart TD
    in[Decided classes of steps 1 to 3 with their tables,<br/>the primary keys, the relations of step 4, the domain]:::program
    in --> c[1. getMappedClasses, no AI<br/>one class mapping per class, its main table first,<br/>a class taken by several entities mapped once,<br/>a class with no table listed in classesWithoutTables]:::program
    c --> rr[2. getRowResources<br/>the other classes one row gives:<br/>a class sharing the table, the target of a foreign key,<br/>an orchestration class read in its columns]:::program
    rr --> imp{implicit orchestration class?}
    imp -->|yes| bn[No AI call:<br/>one blank node per row of its table]:::program
    imp -->|no| pr[3. readAvailableProperties<br/>datatype and annotation properties<br/>of the upper ontologies and of the vocabularies of base,<br/>read by OntologyModels]:::program
    pr --> ev[4. readColumnEvidence, per table<br/>row count, filled and distinct count per column,<br/>5 sample rows, the 6 most frequent values<br/>when a column has 50 distinct values or less]:::program
    ev --> m[5. One AI call per class, 3 at a time<br/>class_mapping.md + domain + class and its superclass<br/>+ table and identifier + resources of the row<br/>+ evidence of each column + properties available]:::ai
    m --> rd[6. readClassMapping<br/>the instance: identifier columns, URI type, label column<br/>per column: options of the 9 kinds,<br/>an option that does not fit keeps a problem,<br/>a column the AI forgot is left unmapped]:::program
    rd --> s[(mapping<br/>written in semantizer.aiProposals)]
    bn --> s
    s --> u[Card of each class: you choose the instance<br/>and the option of each column]:::user

    classDef program fill:#eeeeee,stroke:#888888
    classDef ai fill:#dbe8ff,stroke:#4a6fd0
    classDef user fill:#dcf5dc,stroke:#3a8a3a
```

| Structure | Fields |
|---|---|
| `mapping` | `classMappings`, `classesWithoutTables` (computed on read), `model`, `proposedAt`, `changeLog` |
| class mapping | `classLabel`, `table`, `otherTables`, `isImplicit`, `identifierColumns` (the primary key found before), `rowResources` [{`classLabel`, `via`}], `instance`, `columnMappings`, `unmappedColumns`, `error`, `decision` |
| `instance` | `identifierColumns`, `uriType` (`fromLabel`, `blankNode` or `randomIdentifier`), `prefixURI`, `labelColumn`, `reason` |
| column mapping | `columns` (one or several read together), `reason`, `evidences` (stored once per table in `semantizer.computed.columnEvidences`), `options`, `decision` |
| column evidence | `column`, `type`, `rowCount`, `filledCount`, `distinctCount`, `frequentValues` [{`value`, `rowCount`}], `sampleValues`; `isSchemaOnly` for a schema file |
| option | `id`, `kind`, `propertyIri`, `propertyLabel`, `propertySource`, `newPropertyName`, `onClass` (the class of the row it goes on), `range`, `dateFormat`, `detail`, `probability`, `problem` |
| decision | class: `status`, `instance` {`identifierColumns`, `uriType`, `prefixURI`, `suffixURI`, `labelColumn`}; column: `optionId` |

The 6 kinds of option: `existingProperty`, `newProperty`, `subclassPerValue`, `implicitClass` (code lists included),
`unmapped`, `other`.

- **The AI sees the data, not only the schema.** Each column comes with its counts, samples and most frequent values,
  so a code list is recognised by its values.
- **The properties offered are the datatype and annotation properties only.** The object properties were chosen in
  step 4.
- **An option is checked, never dropped.** A property that does not exist, a class that is not in the row, a date held
  as text with no format: the option stays, with its `problem` shown on the card.
- **Every column is accounted for.** A column the AI forgot lands in `unmappedColumns` with "not answered by the
  model", and you can still map it on the card.

### Step 7: build

- **No AI.** It writes the MappingModeler mapping from steps 4 and 6: one node per class with its columns, the
  relations of step 4 as object properties between classes, and the new datatype properties in the source. The
  current mapping file is exported before it is replaced.

## System context

```mermaid
flowchart LR
    user([User])
    subgraph browser[Browser]
        page[Semantizer<br/>steps, cards, graph]
        build[AIMappingBuild<br/>steps Ontology and Build]
        chat[SemantizerChat<br/>chat dock]
    end
    subgraph server[Node server]
        routes[API routes<br/>/semantizer]
        engine[bin/semantizer<br/>proposals and decisions]
        socket[SocketManager<br/>channel aiDatabaseAnalysis]
    end
    llm[(LLM<br/>through llmClient)]
    db[(Relational database<br/>or SQL schema file)]
    file[(Mapping file of the source<br/>data/graphs/mappings_source_ALL.json)]
    store[(Triple store<br/>source and upper ontologies)]

    user --> page
    page --> routes
    chat -->|streamed answer| routes
    routes --> engine
    engine --> llm
    engine --> db
    engine -->|semantizer| file
    engine -->|read upper ontologies| store
    engine -.->|step progress| socket -.-> page
    build -->|new classes and properties| store
    build -->|MappingModeler mapping| file
```

The server proposes, the browser writes. Every proposal is generated on the server and is stored in the mapping file. The two
steps that write the result (Ontology and Build) run in the browser, with the same calls as the rest of SousLeSens:
`Sparql_generic.insertTriples` for the new classes, `/data/file` for the mapping.

## Routes

| Route | Methods | Role |
| ----- | ------- | ---- |
| `/api/v1/semantizer/proposals` | GET, POST, PATCH, DELETE | Read the keys and the proposals, start the analysis, change a proposal, start again from scratch |
| `/api/v1/semantizer/steps/{step}` | POST | Propose step `coreReferenceData`, `orchestrations`, `relations` or `mapping` |
| `/api/v1/semantizer/steps/mapping/properties` | GET | The properties a column may take in step 6 |
| `/api/v1/semantizer/chat` | POST, GET, PUT | Ask a question, list the conversations, save one |
| `/api/v1/databases/schemaFile` | GET, POST | Read the columns of a SQL schema file, save one, for every tool |

## Modules

| Side    | Module                                         | Role                                                                                                                                                  |
| ------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser | `semantizer/semantizer.js`     | The workflow: step tabs, run buttons, cards of each proposal, graph of each step, decisions sent to the server                                           |
| Browser | `semantizer/semantizer_OntologyBuild.js`, `semantizer_MappingBuild.js` | Step Ontology (writes the new classes in the source) and step Build (writes the MappingModeler mapping)                                               |
| Browser | `semantizer/semantizer_SuperClasses.js` | `climbSuperClasses`: a class climbs its decided superclasses to the nearest class of an ontology; the server imports it too, for the combinations of step 4 |
| Browser | `semantizer/semantizerChat.js` | Chat dock, streamed answers, conversation history                                                                                                     |
| Server  | `bin/AI/sourcePreparation.js` | Reads once the upper ontologies the source imports and the samples of the database; `getPreparedSource` and `getTermSource` read it |
| Server  | `bin/AI/databaseReading/sqlEvidence.js` | `runSqlTool`, the read-only SELECT an agent runs on the database, and `getEvidenceText`, its rows as the prompts quote them |
| Server  | `bin/semantizer/semantizer.js` | The steps and their id prefixes, the model of every step, asked through `askJsonAnswer` of `bin/AI/llm/modelAnswer.js`, `readSemantizerPrompt`, and the `semantizer` of a database read and written in the mapping file, one change at a time; `readSemantizerState` reads it with its decisions applied; `changeProposal`, every change of a proposal from a card or from the chat, handed to the file of its domain, then logged in the `changeLog` |
| Server  | `bin/semantizer/semantizerState.js` | `getSemantizerState`: the stored semantizer as the pages, the prompts and the chat read it, the decisions applied |
| Server  | `bin/semantizer/database/*` | `databaseAnalysis.js`: the analysis run when a database is opened (keys, then step 1), its progress and status; `databaseStructure.js`: what the declared schema lacks, identifiers, foreign keys, repeated identifiers, definition and computed tables, then the schema with the AI keys and its description for the prompts, and the table and column names a change gives, read as the database writes them |
| Server  | `bin/semantizer/steps/*` | One file per step: master data, core reference data, orchestration classes, relations, mapping (with the changes of a class mapping); steps 2 and 3 are a description run by `generateClassStepProposals` |
| Server  | `bin/semantizer/classes/*` | What steps 1 to 3 share: readings of a row, classification under the upper ontologies, `readClassStepProposal` and `classifyClassStepProposal`; their changes too: `classClassification.js` the decisions, superclass options, classes, readings, removed and split entities (`changeProposalEntity`) and local classes, `classReadings.js` the entity and reading a change names (`findProposalReading`), `classStepProposal.js` the entities the user adds and their tables |
| Server  | `bin/semantizer/relations/*` | `relationJoins.js`: the relations the keys allow, their stored form and evidence; `relationCombinations.js`: the combinations of superclasses of each relation, the properties fitting each, proposed by the model, and proposed again after a decision; their changes too: `relationJoins.js` a relation the user adds, its key checked in the data, `relationCombinations.js` the decisions and property options (`changeProposalRelation`) |
| Server  | `bin/semantizer/chat/*` | The chat: system prompt, tools, agent loop call |
| Server  | `bin/semantizer/steps/stepProposals.js` | Steps 2 to 6 run by `POST /semantizer/steps/{step}`, their progress told on the socket; `readStepInputs` reads what each step builds on, `generateClassStepProposals` runs steps 2 and 3 |
| Server  | `bin/semantizer/prompts/*.md` | One prompt per question asked to the AI; `shared/` holds the blocks several prompts include as `{prompt:name}`, read by `readSemantizerPrompt` |

## Workflow

```mermaid
flowchart TD
    prep[Preparation<br/>upper ontologies, samples] --> keys[Database analysis<br/>keys found in the data]
    keys --> s1[1. Master data]
    s1 --> s2[2. Core reference data]
    s2 --> s3[3. Orchestration classes]
    s3 --> s4[4. Semantic relations]
    s4 --> s5[5. Ontology<br/>written in the source]
    s5 --> s6[6. Mapping]
    s6 --> s7[7. Build<br/>MappingModeler mapping]

    classDef browserStep fill:#e8f0fe,stroke:#4a6fd0
    class s5,s7 browserStep
```

Steps 1 to 4 and 6 are proposals: the server asks the AI, stores the proposal, and the user decides on each item. Steps 5
and 7 have no proposal of their own: they write what the steps before decided, taking the most probable option of the AI
where the user did not decide.

A step starts from the decisions of the steps before it. Proposing a step again replaces its proposal and keeps the
decisions of the steps before.

### What each step does

```mermaid
flowchart TD
    subgraph classes[Steps 1 to 3: the classes, one shared pipeline]
        direction LR
        c1[Propose the entities<br/>and their tables<br/>one prompt per step] --> c2[Read the tables<br/>of each entity<br/>in the data] --> c3[Readings: what one row<br/>denotes, tested with SQL<br/>one agent per entity] --> c4[Classify<br/>superclass options in the<br/>upper ontologies]
    end
    subgraph relations[Step 4: the relations]
        direction LR
        l1[Compute the relations<br/>declared and AI keys,<br/>tables of step 3<br/>no AI] --> l2[Propose properties<br/>per combination of<br/>superclasses, at most 180]
    end
    subgraph mapping[Step 6: the mapping]
        direction LR
        m1[Read the properties<br/>available] --> m2[Profile the columns<br/>of each table] --> m3[Map each class<br/>one call per class,<br/>in parallel]
    end
    classes -->|decided classes| relations
    relations -->|decided relations| s5[Step 5: write the classes<br/>and relations in the source]
    s5 --> mapping
    mapping -->|decided mappings| s7[Step 7: write the<br/>MappingModeler mapping]
```

Steps 1 to 3 differ by their first prompt only (`master_data_identification.md`, `core_reference_data_identification.md`,
`orchestrations_identification.md`); the readings and the classification are the same functions of `bin/semantizer/classes/`. Step 4 asks the AI
nothing about which classes are related: the relations come from the keys and the tables, the AI only proposes the property
of each relation. A step that runs long reads the semantizer again right before writing its proposal, so a change made meanwhile
from a card or the chat is kept.

### Steps 1 to 3: proposing classes

```mermaid
flowchart TD
    input[Prompt of the step<br/>+ domain + schema with keys<br/>+ decided classes of the steps before<br/>+ change log: why the user decided them]
    input --> proposal[1. One model call<br/>entities: label, definition, reason,<br/>tables, one evidence query]
    proposal --> read[2. readProposedEntities<br/>tables not in the schema dropped<br/>evidence query run, 20 rows]
    read --> readings[3. layOutReadings<br/>one agent per entity, all at once<br/>up to 6 SQL queries each<br/>up to 3 readings: what a row denotes]
    readings --> classify[4. classifyClasses<br/>one call for every class<br/>existing class of the upper ontologies,<br/>or new class with superclass options<br/>and probabilities]
    classify -->|refused entities| again[asked again once] --> unclassified[still refused:<br/>unclassified]
    classify --> saved[proposal written in semantizer.aiProposals]
    saved --> user[User decides on the card:<br/>reading + superclass]
```

- **The data back every reading.** The model does not infer what a row denotes from the schema: it runs its own queries
  first, and the example shown on a reading is the rows of one of those queries, never a query written blind. A source
  given as a SQL schema file has no rows, so each entity keeps one default reading.
- **Evidence queries are guarded on the server**: one `SELECT` or `WITH`, in a read-only transaction, on the public
  schema, stopped after 10 s, 20 rows of 60 characters at most, Postgres only.
- **Readings share the class of their entity.** Choosing the superclass settles which reading holds. When two readings
  hold at once under disjoint superclasses, the classification may propose a `split`: a second class over the same rows.
- **The steps chain through decisions.** Step 2 reads the decided master data and the change log of step 1; step 3
  reads the decided classes of steps 1 and 2. A decided class is offered as a possible local superclass to the classes
  of the next steps.
- Step 1 runs at the end of the database analysis, not from a route of its own.

## Where the state lives

Everything the AI proposed and the user decided is stored in the mapping file of the source, under
`options.config.databaseSources[databaseId].semantizer`.

```mermaid
flowchart LR
    semantizer[semantizer] --> computed[computed<br/>facts read by the code:<br/>rejectedPairs, repeatedValueChecks,<br/>columnEvidences]
    semantizer --> aiProposals[aiProposals<br/>what the AI answered:<br/>keys, tableGroups,<br/>masterData, coreReferenceData, orchestrations,<br/>relations, mapping]
    semantizer --> userAdditions[userAdditions<br/>classes, relations and local classes<br/>the user added]
    semantizer --> changeLog[changeLog<br/>every change, with its step]
```

- **A proposal is never changed by the user.** What the user does on an item of the AI goes in its `decision`: the
  `status` (`retained`, `replaced` when the choice is outside the options of the AI, `deleted`), what is `retained`, by
  id, and his edits (a label, a definition, the tables, the readings and the options he added or removed).
- **What the user adds** goes in `userAdditions`, with the shape of an item of the AI, edited in place, removed when
  deleted.
- **Everything is named by id**: classes, readings, options, relations. The later steps name a class by its id, so a
  renamed class keeps its relations and its mapping.
- **A step proposed again** replaces its proposal and the decisions on it; the additions of the user stay, but for a relation
  whose class is gone, which is dropped and said.
- **One function reads it as decided**: `getSemantizerState` in `semantizerState.js`. The pages, the prompts and the
  chat read its result, the former shape: `primaryKeys`, `foreignKeys`, `masterData`, `coreReferenceData`,
  `orchestrations`, `relations`, `mapping`, with the items deleted left out and the additions of the user after
  those of the AI.
- **Only the server writes it.** The file is read again right before each write and written whole, through a temporary
  file renamed in place; the save of MappingModeler copies the semantizer of the file, never the one the page loaded.

The progress of a running step is not stored: it goes to the page through the socket channel `aiDatabaseAnalysis`.

## Chat

The chat answers questions on the proposals and changes them when the user asks. It runs one agent loop per message, on
the server, with the model the proposals were made with.

```mermaid
sequenceDiagram
    participant chat as SemantizerChat
    participant route as POST /semantizer/chat
    participant agent as runAgentLoop
    participant tools as Tools
    participant page as Semantizer

    chat->>route: source, databaseId, screen, messages
    route->>route: system prompt = chat.md + every proposal + screen + schema with keys
    route->>agent: system, conversation, 4 tools
    loop at most 12 turns
        agent->>tools: run_sql, search_upper_ontologies, get_upper_ontology_terms, change_proposal
        tools-->>chat: table event (each query), proposalChange event (each change)
        chat->>page: onProposalChange: card and graph drawn again
    end
    agent-->>chat: answer event
    chat->>chat: conversation saved, tables left out
```

- **Context.** The model reads every proposal of steps 1 to 6 and what the user has open (`screen`: step, card, choices).
  It never reads the database rows unless it queries them with `run_sql`, read-only.
- **One tool for every change.** `change_proposal` carries all changes of all steps (19 kinds), so the agent does not hold
  a tool per change. It calls `changeProposal` of `bin/semantizer/semantizer.js`, the same function the cards call through `PATCH /semantizer/proposals`.
- **Why a change was made is kept.** Each change is logged in the `changeLog` of its proposal with the user request, the
  rationale of the model and the first rows of the queries it read. The next steps read that log in their prompt.
- **Stream.** The route answers one JSON event per line (`textDelta`, `toolCall`, `toolResult`, `table`,
  `proposalChange`, `answer`, `error`). A closed page aborts the model call under way.
- **Server restart.** The upper ontologies of the source are forgotten: the page prepares the source again and sends
  the question again, once.
