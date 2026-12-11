# MappingModeler+

## Purpose

MappingModeler+ builds a domain ontology and its MappingModeler mapping from a relational database, step by step, with
an AI proposing and the user deciding. Each step guesses one layer of the model, the user reviews it on cards and a
graph, and the next step starts from what was decided.

The tool never asks the AI for the whole ontology at once. Each step asks a narrow question, grounded in the schema,
in samples of the data and in the upper ontologies the source imports.

## System context

```mermaid
flowchart LR
    user([User])
    subgraph browser[Browser]
        page[MappingModelerPlus<br/>steps, cards, graph]
        build[AIMappingBuild<br/>steps Ontology and Build]
        chat[MappingModelerPlusChat<br/>chat dock]
    end
    subgraph server[Node server]
        routes[API routes<br/>/ai/aiMappingModeler<br/>/ai/mappingModelerPlus]
        engine[bin/AI/aiMappingModeler<br/>guesses and decisions]
        socket[SocketManager<br/>channel aiKeyDetection]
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
    engine -->|aiKeys| file
    engine -->|read upper ontologies| store
    engine -.->|step progress| socket -.-> page
    build -->|new classes and properties| store
    build -->|MappingModeler mapping| file
```

The server guesses, the browser writes. Every guess runs on the server and is stored in the mapping file. The two
steps that write the result (Ontology and Build) run in the browser, with the same calls as the rest of SousLeSens:
`Sparql_generic.insertTriples` for the new classes, `/data/file` for the mapping.

## Modules

| Side    | Module                                         | Role                                                                                                                                                  |
| ------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser | `mappingModelerPlus/mappingModelerPlus.js`     | The workflow: step tabs, run buttons, cards of each guess, graph of each step, decisions sent to the server                                           |
| Browser | `mappingModelerPlus/aiMappingBuild.js`         | Step Ontology (writes the new classes in the source) and step Build (writes the MappingModeler mapping)                                               |
| Browser | `mappingModelerPlus/mappingModelerPlusChat.js` | Chat dock, streamed answers, conversation history                                                                                                     |
| Browser | `aiMappingModeler/*`                           | Modules shared with the AI panel of MappingModeler: schema graph, data sources, column suggestions                                                    |
| Server  | `sourcePreparation.js`                         | Reads once the upper ontologies the source imports and the samples of the database                                                                    |
| Server  | `keyDetection.js`                              | Detects primary and foreign keys found in the data, then runs step 1. Also holds the LLM call and the read and write of `aiKeys` that every step uses |
| Server  | `masterData.js`                                | Steps 1 and 2 (master data, important classes) and every change of a guess, from a card or from the chat                                              |
| Server  | `linksGuess.js`                                | Step 3 (orchestration classes) and step 4 (the properties of the upper ontologies for each link between two classes)                                  |
| Server  | `mappingGuess.js`                              | Step 6: how each row and each column of a table becomes RDF                                                                                           |
| Server  | `prompts/*.md`                                 | One prompt per question asked to the AI                                                                                                               |

## Workflow

```mermaid
flowchart TD
    prep[Preparation<br/>upper ontologies, samples] --> keys[Key detection<br/>keys found in the data]
    keys --> s1[1. Master data]
    s1 --> s2[2. Important classes]
    s2 --> s3[3. Orchestration classes]
    s3 --> s4[4. Semantic relations]
    s4 --> s5[5. Ontology<br/>written in the source]
    s5 --> s6[6. Mapping]
    s6 --> s7[7. Build<br/>MappingModeler mapping]

    classDef browserStep fill:#e8f0fe,stroke:#4a6fd0
    class s5,s7 browserStep
```

Steps 1 to 4 and 6 are guesses: the server asks the AI, stores the guess, and the user decides on each entry. Steps 5
and 7 have no guess of their own: they write what the steps before decided, taking the most probable option of the AI
where the user did not decide.

A step starts from the decisions of the steps before it. Guessing a step again replaces its guess and keeps the
decisions of the steps before.

## Where the state lives

Everything the AI guessed and the user decided is stored in the mapping file of the source, under
`options.config.databaseSources[databaseId].aiKeys`.

```mermaid
flowchart LR
    aiKeys[aiKeys] --> keysFound[primaryKeys<br/>foreignKeys<br/>tablesWithoutIdentifier<br/>tableGroups]
    aiKeys --> g1[masterDataGuess]
    aiKeys --> g2[importantClassesGuess]
    aiKeys --> g3[eventsGuess]
    aiKeys --> g4[linksGuess]
    aiKeys --> g6[mappingGuess]
```

A guess holds the proposals of the AI and, on each entry, the decision of the user. The file is read again right before
each write and written whole, through a temporary file renamed in place.

The progress of a running step is not stored: it goes to the page through the socket channel `aiKeyDetection`.

## Chat

The chat answers questions on the guesses and changes them when the user asks. It runs one agent loop per message, on
the server, with the model the guesses were made with.

```mermaid
sequenceDiagram
    participant chat as MappingModelerPlusChat
    participant route as POST /ai/mappingModelerPlus/chat
    participant agent as runAgentLoop
    participant tools as Tools
    participant page as MappingModelerPlus

    chat->>route: source, databaseId, screen, messages
    route->>route: system prompt = workflow_chat.md + every guess + screen + schema with keys
    route->>agent: system, conversation, 4 tools
    loop at most 12 turns
        agent->>tools: run_sql, search_upper_ontologies, get_upper_ontology_terms, change_guess
        tools-->>chat: table event (each query), guessChange event (each change)
        chat->>page: onGuessChange: card and graph drawn again
    end
    agent-->>chat: answer event
    chat->>chat: conversation saved, tables left out
```

- **Context.** The model reads every guess of steps 1 to 6 and what the user has open (`screen`: step, card, choices).
  It never reads the database rows unless it queries them with `run_sql`, read-only.
- **One tool for every change.** `change_guess` carries all changes of all steps (19 kinds), so the agent does not hold
  a tool per change. It calls `changeGuess` of `masterData.js`, the same function the cards call through `/guessChange`.
- **Why a change was made is kept.** Each change is logged in the `changeLog` of its guess with the user request, the
  rationale of the model and the first rows of the queries it read. The next steps read that log in their prompt.
- **Stream.** The route answers one JSON event per line (`textDelta`, `toolCall`, `toolResult`, `table`,
  `guessChange`, `answer`, `error`). A closed page aborts the model call under way.
- **Server restart.** The upper ontologies of the source are forgotten: the page prepares the source again and sends
  the question again, once.
