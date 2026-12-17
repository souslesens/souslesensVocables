import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { databaseModel } from "../../../../../model/databases.js";
import { findUserSource } from "../../../../../bin/AI/ontologyFromDb/ontology/ontologyRuns.js";
import { getDatabaseAnalysis, describeKeyedDatabase, semantizerModelId, readDatabaseSchema } from "../../../../../bin/AI/aiMappingModeler/databaseAnalysis.js";
import { getDecidedSemantizer } from "../../../../../bin/AI/aiMappingModeler/semantizerView.js";
import { runEvidenceQuery, changeProposal, runSqlTool, findByLabel } from "../../../../../bin/AI/aiMappingModeler/masterData.js";
import { getPreparedSource, getNotPreparedError } from "../../../../../bin/AI/aiMappingModeler/sourcePreparation.js";
import { runAgentLoop, searchUpperOntologiesTool, getUpperOntologyTermsTool, getUpperOntologyReaders, getReadingToolOutcome } from "../../../../../bin/AI/ontologyFromDb/revision/revisionAgent.js";
import { describeClassAnchors, readAllowedLinkProperties } from "../../../../../bin/AI/aiMappingModeler/linksProposal.js";
import { getModelLabel } from "../../../../../bin/AI/ontologyFromDb/ontology/restrictionCheck.js";
import { describeExecutionError } from "../../../../../bin/errorText.js";

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const workflowChatPromptPath = join(currentDirectory, "../../../../../bin/AI/aiMappingModeler/prompts/workflow_chat.md");

const superClassOptionInputs = {
    superClassIri: { type: "string", description: "IRI of a class of the upper ontologies, found with search_upper_ontologies, or label of a local class added with add_local_class." },
    definition: { type: "string", description: "Definition of that superclass, from the upper ontology." },
    probability: { type: "number", description: "0 to 100, how likely the data make it." },
    impact: { type: "string", description: "What choosing it changes in the ontology." },
};
// one tool for every change, so that the agent does not carry a tool per change; made only when the user asks, the prompt says so
const changeProposalTool = {
    name: "change_proposal",
    description:
        "Change a proposal of Semantizer as the user asks: the master data of step 1, the core reference data of step 2, the orchestration classes of step 3, the links of step 4 or the class mappings of step 6. Saved in the mapping and drawn at once. The change names what to do:\n" +
        "- apply_decision: decide an entry, the reading chosen and, for a new class, the superclass chosen among its options (superClass).\n" +
        "- undo_decision: its reading and superclass become open again, and an upper class taken as the class gives back the classes proposed before.\n" +
        "- add_superclass_option: add a class of the upper ontologies, or a local class, as superclass option of the class (superClassIri, definition, probability, impact).\n" +
        "- add_local_class: add a local class of the ontology the user needs above entries, as a client above reseller and individual customer, no entry named " +
        "(newLabel, definition, superClassIri its own superclass); then add it as superclass option of each entry and decide it.\n" +
        "- remove_superclass_option: remove an option (superClass); a decision on it is undone.\n" +
        "- update_class: rename the class (newLabel), change its definition (definition), or take a class of the upper ontologies as the class itself (existingClassIri). " +
        "A renamed imported class becomes a local class without superclass options.\n" +
        "- add_reading: add a reading of what one row denotes (newLabel, rowIs, inData, askBusiness, definition of its class, superClassOptions).\n" +
        "- remove_reading: remove a reading with its class; a decision on it is undone.\n" +
        "- remove_entry: remove the entry with its readings and classes.\n" +
        "- add_entry: add a class (steps 1 and 2) or an orchestration class (step 3) the AI missed (newLabel, definition, tables holding its rows, the main one first, superClassOptions), " +
        "after reading the tables in the data; it is decided as any entry.\n" +
        "- set_entry_tables: change the tables holding the rows of an entry (entry, tables, the main one first); a table whose rows are other things, only naming the class in a column, is not one of them; " +
        "the links of step 4 are computed again from the tables.\n" +
        "On step 4 every change names its link by its id:\n" +
        "- apply_link_decision: decide the link (link), choosing one of its propertyOptions (property = its propertyIri); the decision shows on the link in the graph.\n" +
        "- undo_link_decision: an undecided link (link).\n" +
        "- add_link_property_option: add a property of the upper ontologies to the options of the link (link, propertyIri, definition, probability, inverse), " +
        "chosen among those allowed_properties_between, called first, lists for its two classes.\n" +
        "- remove_link_property_option: remove one of its options (link, property); the decision on it, if any, is undone.\n" +
        "- remove_link: remove the link from the proposals (link).\n" +
        "- add_link: add a link between two classes of steps 1 to 3 (fromClass, toClass), on a foreign key (table, columns, referencedTable, referencedColumns) whose values are checked in the data, " +
        "or on a row of a table holding both classes (sameRowTable); then add its property with add_link_property_option.\n" +
        "On step 6 every change names its class by classLabel, as in the mapping proposals:\n" +
        "- apply_class_mapping: apply the mapping of the class: its instance (identifierColumns, uriType, prefixURI, labelColumn) and, per column entry, the option chosen (columnChoices).\n" +
        "- undo_class_mapping: the mapping of the class and the choices of its columns are open again.",
    input_schema: {
        type: "object",
        properties: {
            change: {
                type: "string",
                enum: [
                    "apply_decision",
                    "undo_decision",
                    "add_superclass_option",
                    "remove_superclass_option",
                    "update_class",
                    "add_reading",
                    "remove_reading",
                    "remove_entry",
                    "add_local_class",
                    "apply_link_decision",
                    "undo_link_decision",
                    "add_link_property_option",
                    "remove_link_property_option",
                    "remove_link",
                    "add_entry",
                    "set_entry_tables",
                    "add_link",
                    "apply_class_mapping",
                    "undo_class_mapping",
                ],
            },
            rationale: {
                type: "string",
                description:
                    "Why this change, in one or two sentences: what the user asked and the facts that support it, citing the numbers read in the data. Logged with the change for the next steps.",
            },
            step: {
                type: "string",
                enum: ["masterData", "coreReferenceData", "events", "links", "mapping"],
                description: "The step whose proposals change, the step the user has open when left out.",
            },
            entry: {
                type: "string",
                description:
                    "Label of the master data, of the core reference data, of the orchestration class or, on step 4, of the link, as in the proposals; every change but add_local_class, add_entry and add_link names one.",
            },
            link: { type: "string", description: "The id of the link the change acts on, on step 4. Copy it from the links proposals the user sees." },
            property: { type: "string", description: "On step 4, the propertyIri or the label of the option of the link the change acts on." },
            propertyIri: { type: "string", description: "On step 4, the IRI of the property added to the link, one allowed_properties_between lists." },
            inverse: { type: "boolean", description: "On step 4, when the property holds from the other class to the link's one." },
            tables: { type: "array", items: { type: "string" }, description: "On steps 1 to 3, the tables holding the rows of the entry, as the database names them, the main one first." },
            fromClass: { type: "string", description: "On step 4, add_link: the class the link goes from, as the links name it." },
            toClass: { type: "string", description: "On step 4, add_link: the class the link goes to." },
            table: { type: "string", description: "On step 4, add_link: the table of the foreign key columns." },
            columns: { type: "array", items: { type: "string" }, description: "On step 4, add_link: the foreign key columns of table." },
            referencedTable: { type: "string", description: "On step 4, add_link: the table the key points at." },
            referencedColumns: { type: "array", items: { type: "string" }, description: "On step 4, add_link: the columns of referencedTable the key points at, in the order of columns." },
            sameRowTable: { type: "string", description: "On step 4, add_link: the table whose rows hold both classes, instead of a foreign key." },
            classLabel: { type: "string", description: "On step 6, the class whose mapping changes, as in the mapping proposals." },
            instance: {
                type: "object",
                description: "On step 6, how one row gives one instance; the one proposed when left out.",
                properties: {
                    identifierColumns: { type: "array", items: { type: "string" } },
                    uriType: { type: "string", enum: ["fromLabel", "blankNode", "randomIdentifier"] },
                    prefixURI: { type: "string" },
                    labelColumn: { type: "string" },
                },
            },
            columnChoices: {
                type: "array",
                description: "On step 6, the option chosen per column entry: columns as the entry joins them with a comma and a space, optionId the id of the option in options.",
                items: { type: "object", properties: { columns: { type: "string" }, optionId: { type: "string" } }, required: ["columns", "optionId"] },
            },
            reading: { type: "string", description: "Label of one of its readings; leave it out when it has a single one." },
            superClass: { type: "string", description: "Label or IRI of one of the superclass options." },
            ...superClassOptionInputs,
            definition: { type: "string", description: "Definition of the class, or of the superclass added by add_superclass_option." },
            newLabel: { type: "string", description: "New label of the class, or label of the reading added." },
            existingClassIri: { type: "string", description: "IRI of a class of the upper ontologies that is the class itself." },
            rowIs: { type: "string", description: "What one row is under the reading added." },
            inData: { type: "string", description: "What in the data points to the reading added." },
            askBusiness: { type: "string", description: "The question that settles the reading added." },
            superClassOptions: { type: "array", items: { type: "object", properties: superClassOptionInputs, required: ["superClassIri", "definition", "probability", "impact"] } },
        },
        required: ["change", "rationale"],
    },
};
const allowedPropertiesBetweenTool = {
    name: "allowed_properties_between",
    description:
        "The object properties of the upper ontologies whose domain and range fit two classes or their ancestors, both ways: inverse when the property goes from toClass to fromClass. " +
        "A class whose superclass is not decided is tested under each of its superclass options: onlyUnder lists the combinations a property fits under, absent when it fits under all. " +
        "A property with neither domain nor range fits any classes and is not listed.",
    input_schema: {
        type: "object",
        properties: {
            fromClass: { type: "string", description: "A class of steps 1 to 3 as the proposals name it, or the IRI of a class of the upper ontologies." },
            toClass: { type: "string", description: "The other class, named the same way." },
        },
        required: ["fromClass", "toClass"],
    },
};
// rows of a query kept in the change log, enough to show what the data said
const loggedRowCount = 5;
// the last tool results go back to the model whole, an older one is replaced: a follow-up question reads the recent ones
const keptToolResultCount = 5;
const droppedToolResultText = "result dropped from the conversation, run the tool again if it is needed";

// the conversation as the model reads it, the tool results older than the last keptToolResultCount replaced
function getConversationWithRecentToolResults(messages) {
    let toolResultCount = 0;
    messages.forEach(function (message) {
        if (Array.isArray(message.content)) {
            toolResultCount += message.content.filter((block) => block.type == "tool_result").length;
        }
    });
    const droppedToolResultCount = toolResultCount - keptToolResultCount;
    let toolResultsSeen = 0;
    const conversation = messages.map(function (message) {
        if (!Array.isArray(message.content)) {
            return message;
        }
        const content = message.content.map(function (block) {
            if (block.type != "tool_result") {
                return block;
            }
            toolResultsSeen++;
            if (toolResultsSeen > droppedToolResultCount) {
                return block;
            }
            const droppedBlock = { type: "tool_result", tool_use_id: block.tool_use_id, content: droppedToolResultText };
            return droppedBlock;
        });
        const compactedMessage = { role: message.role, content: content };
        return compactedMessage;
    });
    return conversation;
}

// the IRI a superclass is matched with domains and ranges: a superclass named by its label, a class of the plan or a
// local class, climbs to the nearest class of the upper ontologies, as the client getClassOrSuperClassIriInSource does
function getUpperClassIri(superClassIri, upperClassesByClass, localClasses) {
    const walkedClasses = [];
    let currentClass = superClassIri;
    while (!walkedClasses.includes(currentClass)) {
        walkedClasses.push(currentClass);
        const localClass = localClasses.find((candidateLocalClass) => candidateLocalClass.label == currentClass);
        const planUpperClasses = upperClassesByClass[currentClass] || [];
        if (localClass) {
            currentClass = localClass.superClassId;
        } else if (planUpperClasses.length == 1 && !planUpperClasses[0].superClass) {
            currentClass = planUpperClasses[0].classIri;
        } else {
            break;
        }
    }
    return currentClass;
}

// { superClassCombinations, properties } the properties fitting the two classes of toolInput each way, under each
// combination of superclass options their undecided classes may take, or { error }
async function readAllowedPropertiesBetween(source, databaseId, toolInput, preparedSource, userContext) {
    // read again: a change made earlier in the answer may have decided a superclass
    const databaseAnalysis = await getDatabaseAnalysis(source, databaseId);
    const decidedSemantizer = getDecidedSemantizer(databaseAnalysis.semantizer);
    const classStepViews = [decidedSemantizer.masterData, decidedSemantizer.coreReferenceData, decidedSemantizer.events].filter((classStepView) => classStepView);
    const upperClassesByClass = describeClassAnchors(classStepViews).upperClassesByClass;
    const planClassLabels = Object.keys(upperClassesByClass);
    const localClasses = classStepViews.flatMap((classStepView) => classStepView.localClasses || []);
    const linkUpperClassesByClass = {};
    const linkClasses = [];
    for (const classReference of [String(toolInput.fromClass || ""), String(toolInput.toClass || "")]) {
        const lowerCaseClassReference = classReference.toLowerCase();
        const planClassLabel = planClassLabels.find((classLabel) => classLabel.toLowerCase() == lowerCaseClassReference);
        const linkClass = planClassLabel || findByLabel(localClasses, classReference)?.label || classReference;
        const upperClasses = planClassLabel ? upperClassesByClass[planClassLabel] : [{ classIri: linkClass, superClass: null }];
        linkUpperClassesByClass[linkClass] = [];
        for (const upperClass of upperClasses) {
            const upperClassIri = getUpperClassIri(upperClass.classIri, upperClassesByClass, localClasses);
            const isUpperOntologyClass = preparedSource.checkedOntologies.some((ontology) => preparedSource.ontologyModels[ontology]?.classes?.[upperClassIri]);
            if (!isUpperOntologyClass) {
                const superClassText = upperClass.superClass ? " under its superclass option " + upperClass.superClass : "";
                const notUpperClassError =
                    JSON.stringify(classReference) + superClassText + " leads to no class of the upper ontologies: name a class of steps 1 to 3, a local class or the IRI of an upper class";
                return { error: notUpperClassError };
            }
            linkUpperClassesByClass[linkClass].push({ classIri: upperClassIri, superClass: upperClass.superClass });
        }
        linkClasses.push(linkClass);
    }
    const link = { fromClass: linkClasses[0], toClass: linkClasses[1] };
    const { linkAlternatives, fittingByLink } = await readAllowedLinkProperties([link], linkUpperClassesByClass, preparedSource, source, userContext);
    const superClassCombinations = linkAlternatives[0].map(function (alternative) {
        const assumptionTexts = alternative.assumptions.map((assumption) => assumption.class + " subClassOf " + assumption.superClass);
        const superClassCombination = assumptionTexts.join(", ");
        return superClassCombination;
    });
    const fittingByPropertyKey = {};
    linkAlternatives[0].forEach(function (alternative, alternativeIndex) {
        const fromIri = alternative.fromIris[0];
        const toIri = alternative.toIris[0];
        const ways = [{ classPairKey: fromIri + " " + toIri, inverse: false }];
        // a class linked to itself: the other way lists the same properties
        if (link.fromClass != link.toClass) {
            ways.push({ classPairKey: toIri + " " + fromIri, inverse: true });
        }
        ways.forEach(function (way) {
            fittingByLink[0][way.classPairKey].forEach(function (propertyIri) {
                const propertyKey = propertyIri + " " + way.inverse;
                if (!fittingByPropertyKey[propertyKey]) {
                    const propertyLabel = getModelLabel(propertyIri, preparedSource.checkedOntologies, preparedSource.ontologyModels);
                    fittingByPropertyKey[propertyKey] = { property: { propertyIri: propertyIri, propertyLabel: propertyLabel, inverse: way.inverse }, superClassCombinations: [] };
                }
                fittingByPropertyKey[propertyKey].superClassCombinations.push(superClassCombinations[alternativeIndex]);
            });
        });
    });
    const properties = Object.values(fittingByPropertyKey).map(function (fitting) {
        // fitting under every combination, or between two decided classes, it holds whatever is decided
        if (fitting.superClassCombinations.length < superClassCombinations.length) {
            fitting.property.onlyUnder = fitting.superClassCombinations;
        }
        return fitting.property;
    });
    const testedCombinations = superClassCombinations.filter((superClassCombination) => superClassCombination);
    return { superClassCombinations: testedCombinations, properties: properties };
}

function getToolOutcome(toolName, toolResult) {
    if (toolResult.error) {
        return "failed: " + toolResult.error;
    }
    if (toolName == "run_sql") {
        return toolResult.rows.length + " rows";
    }
    if (toolName == "allowed_properties_between") {
        return toolResult.properties.length + " properties";
    }
    const toolOutcome = getReadingToolOutcome(toolName, toolResult) ?? toolResult.summary;
    return toolOutcome;
}

export default function () {
    let operations = {
        POST,
    };

    async function POST(req, res, _next) {
        // a closed page stops the loop at the next turn, no model call is paid for nobody
        let isRequestClosed = false;
        const modelAbortController = new AbortController();
        res.on("close", function () {
            isRequestClosed = true;
            modelAbortController.abort();
        });
        function sendProgress(progressEvent) {
            if (!res.headersSent) {
                res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
                res.flushHeaders();
            }
            res.write(JSON.stringify(progressEvent) + "\n");
        }

        try {
            const { source, databaseId, screen, messages, clientSocketId } = req.body;
            const found = await findUserSource(req, source);
            if (found.error) {
                return res.status(found.status).json({ error: found.error });
            }
            const decidedSemantizer = getDecidedSemantizer((await getDatabaseAnalysis(source, databaseId)).semantizer);
            if (!decidedSemantizer?.masterData) {
                return res.status(409).json({ error: "the master data of this database are not proposed yet" });
            }
            // the superclasses the chat proposes are searched in the upper ontologies the proposals were classified in, which a
            // restart of the server forgets
            const preparedSource = await getPreparedSource(source);
            if (!preparedSource) {
                return res.status(409).json({ error: getNotPreparedError(source), isSourceNotPrepared: true });
            }
            const { database, connection, schema, columnsByTable } = await readDatabaseSchema(source, databaseId, found.userInfo);
            // describeDatabase reads an inspection per table, an empty one gives neither profile nor sample rows
            const schemaOnlyInspections = {};
            Object.keys(columnsByTable).forEach((tableName) => (schemaOnlyInspections[tableName] = {}));
            const system =
                readFileSync(workflowChatPromptPath, "utf8") +
                "\n# Master data proposals, step 1\n\n" +
                JSON.stringify(decidedSemantizer.masterData) +
                "\n\n# Core reference data proposals, step 2\n\n" +
                JSON.stringify(decidedSemantizer.coreReferenceData || "not proposed yet") +
                "\n\n# Orchestration classes proposals, step 3\n\n" +
                JSON.stringify(decidedSemantizer.events || "not proposed yet") +
                "\n\n# Links proposals, step 4\n\n" +
                JSON.stringify(decidedSemantizer.links || "not proposed yet") +
                "\n\n# Mapping proposals, step 6\n\n" +
                JSON.stringify(decidedSemantizer.mapping || "not proposed yet") +
                "\n\n# What the user has open\n\n" +
                JSON.stringify(screen || {}) +
                "\n\n# Database\n\n" +
                describeKeyedDatabase(database, schema, columnsByTable, schemaOnlyInspections, decidedSemantizer);

            const clientDriver = databaseModel.getClientDriver(database.driver);
            // the queries read while answering this question, logged with the changes it makes: the server keeps them, the
            // model cannot write them
            const answerQueries = [];
            const runSql = async function (toolInput) {
                const queryResult = await runEvidenceQuery(connection, clientDriver, String(toolInput.sql || ""));
                if (!queryResult.error) {
                    sendProgress({ type: "resultTable", purpose: toolInput.purpose, sql: toolInput.sql, columns: queryResult.columns, rows: queryResult.rows });
                    answerQueries.push({ purpose: toolInput.purpose, sql: toolInput.sql, columns: queryResult.columns, rows: queryResult.rows.slice(0, loggedRowCount) });
                }
                return queryResult;
            };
            const userMessages = messages.filter((message) => message.role == "user");
            const userRequest = userMessages.length > 0 ? userMessages[userMessages.length - 1].content : "";
            const runProposalChange = async function (toolInput) {
                toolInput.step = toolInput.step || screen?.step;
                const changed = await changeProposal(
                    source,
                    databaseId,
                    toolInput.change,
                    toolInput,
                    { userRequest: userRequest, queries: answerQueries.slice() },
                    { user: found.userInfo, userSources: found.userSources, clientSocketId: clientSocketId },
                );
                if (changed.error) {
                    return { error: changed.error };
                }
                sendProgress({ type: "proposalChange", summary: changed.summary, step: changed.step, decidedSemantizer: changed.decidedSemantizer });
                return { summary: changed.summary };
            };
            const toolFunctionsByName = { run_sql: runSql, change_proposal: runProposalChange };
            const upperOntologyReaders = getUpperOntologyReaders(preparedSource.checkedOntologies, { user: found.userInfo, userSources: found.userSources }, {});
            toolFunctionsByName.search_upper_ontologies = upperOntologyReaders.search_upper_ontologies;
            toolFunctionsByName.get_upper_ontology_terms = upperOntologyReaders.get_upper_ontology_terms;
            toolFunctionsByName.allowed_properties_between = (toolInput) =>
                readAllowedPropertiesBetween(source, databaseId, toolInput, preparedSource, { user: found.userInfo, userSources: found.userSources });
            const toolTurns = [];
            const answerText = await runAgentLoop({
                system: system,
                conversation: getConversationWithRecentToolResults(messages),
                toolTurns: toolTurns,
                tools: [runSqlTool, searchUpperOntologiesTool, getUpperOntologyTermsTool, allowedPropertiesBetweenTool, changeProposalTool],
                toolFunctionsByName: toolFunctionsByName,
                getToolOutcome: getToolOutcome,
                usage: { input_tokens: 0, output_tokens: 0 },
                sendProgress: sendProgress,
                isRequestClosed: () => isRequestClosed,
                abortSignal: modelAbortController.signal,
                // the model the proposals were made with
                model: semantizerModelId,
            });
            if (answerText === null) {
                return;
            }
            sendProgress({ type: "answer", text: answerText, toolTurns: toolTurns });
            res.end();
        } catch (error) {
            // the page stopped the answer: the model call under way was aborted on purpose
            if (isRequestClosed) {
                return;
            }
            console.error("semantizer/chat route error:", error);
            if (!res.headersSent) {
                return res.status(error.status || 500).json({ error: describeExecutionError(error) });
            }
            sendProgress({ type: "error", error: describeExecutionError(error) });
            res.end();
        }
    }

    POST.apiDoc = {
        security: [{ restrictQuota: [], restrictLoggedUser: [] }],
        summary: "Answer the questions of the user of Semantizer about the proposals of its steps and the data of the database",
        description:
            "POST the source, the database opened, what the user has open on the screen and the conversation. The model sees the proposals of every step of the database, " +
            "the screen and the schema with its keys, and reads the data with read-only SELECTs. Answers one JSON event per line: " +
            "textDelta, toolCall, toolResult, resultTable { purpose, sql, columns, rows } for each query read, proposalChange { summary, step, decidedSemantizer } for each change of the proposals the user asked for, " +
            "then answer { text, toolTurns } or error { error }. toolTurns are the tool calls and results of the answer, to put in the conversation before its text: " +
            "the next question sends them back, and the model reads the last " +
            keptToolResultCount +
            " tool results whole.",
        operationId: "semantizerChat",
        parameters: [
            {
                name: "body",
                in: "body",
                required: true,
                schema: {
                    type: "object",
                    required: ["source", "databaseId", "messages"],
                    properties: {
                        source: { type: "string" },
                        databaseId: { type: "string" },
                        clientSocketId: {
                            type: "string",
                            description: "the socket of the page, told on the aiDatabaseAnalysis channel once the relations of a class decided by the chat are proposed again",
                        },
                        screen: { type: "object", description: "what the user has open: the database, the step, the card of an entry and the choices on it" },
                        messages: {
                            type: "array",
                            items: {
                                type: "object",
                                properties: {
                                    role: { type: "string", enum: ["user", "assistant"] },
                                    content: { description: "The text of a turn, or the content blocks of a tool turn as the answer event gave them" },
                                },
                                required: ["role", "content"],
                            },
                        },
                    },
                },
            },
        ],
        responses: {
            200: { description: "One JSON event per line, the last one answer or error." },
            404: { description: "The source is unknown to the user." },
            409: {
                description: "The master data of the database are not proposed yet, or the ontologies of the source are not prepared since the server started: { error, isSourceNotPrepared: true }.",
            },
        },
        tags: ["AI"],
    };

    return operations;
}
