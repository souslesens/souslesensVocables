import userManager, { findUserSource } from "../../../../bin/user.js";
import { analysesByDatabaseId, startDatabaseAnalysis, followDatabaseAnalysis, getDatabaseAnalysis, clearDatabaseAnalysis } from "../../../../bin/semantizer/database/databaseAnalysis.js";
import { readDatabaseSchema } from "../../../../bin/AI/databaseReading/databaseSchema.js";
import { getDeclaredKeyMultiplicities } from "../../../../bin/semantizer/database/databaseStructure.js";
import { getSemantizerState } from "../../../../bin/semantizer/semantizerState.js";
import { deleteVersionConversations } from "../../../../bin/AI/conversations.js";
import { semantizerConversationKind } from "../../../../bin/semantizer/chat/semantizerChat.js";
import { prepareSource } from "../../../../bin/AI/sourcePreparation.js";
import { changeProposal } from "../../../../bin/semantizer/semantizer.js";
import { describeExecutionError } from "../../../../bin/errorText.js";

export default function () {
    let operations = {
        GET,
        POST,
        PATCH,
        DELETE,
    };

    async function GET(req, res, _next) {
        try {
            const userInfo = await userManager.getUser(req.user);
            const { schema } = await readDatabaseSchema(req.query.source, req.query.databaseId, userInfo);
            let databaseAnalysis = { status: "none", semantizer: null };
            // a page that names no source shows the declared keys only
            if (req.query.source) {
                const found = await findUserSource(req, req.query.source);
                if (found.error) {
                    return res.status(found.status).json({ error: found.error });
                }
                followDatabaseAnalysis(req.query.databaseId, req.query.clientSocketId);
                databaseAnalysis = await getDatabaseAnalysis(req.query.source, req.query.databaseId);
            }
            const foreignKeyMultiplicities = getDeclaredKeyMultiplicities(schema);
            res.status(200).json({
                primaryKeys: schema.primaryKeys,
                foreignKeys: schema.foreignKeys,
                foreignKeyMultiplicities: foreignKeyMultiplicities,
                semantizerState: getSemantizerState(databaseAnalysis.semantizer),
                databaseAnalysisStatus: databaseAnalysis.status,
                databaseAnalysisError: databaseAnalysis.error,
                databaseAnalysisWarnings: analysesByDatabaseId[req.query.databaseId]?.warnings || [],
            });
        } catch (error) {
            console.error(error);
            res.status(error.status || 500).json({ error: describeExecutionError(error) });
        }
    }

    GET.apiDoc = {
        security: [{ restrictLoggedUser: [] }],
        summary: "Read the keys of a database, declared and found by the AI, and the proposals of Semantizer on it",
        description:
            "Used by Semantizer to show which columns of a table are primary keys, foreign keys, or both, declared by the schema or found by the AI in the data, and the proposals of each step with their decisions. " +
            "The database analysis runs once per database, in the background, started when the tool prepares the source; databaseAnalysisStatus tells whether it is running, done, failed, or not started.",
        operationId: "getSemantizerProposals",
        parameters: [
            { name: "databaseId", in: "query", type: "string", required: true },
            { name: "source", in: "query", type: "string", required: false, description: "the source whose mapping holds the detected keys" },
            {
                name: "clientSocketId",
                in: "query",
                type: "string",
                required: false,
                description: "the socket of the page, told each step of a running database analysis on the aiDatabaseAnalysis channel",
            },
        ],
        responses: {
            200: {
                description:
                    "{ primaryKeys: [{ table_name, column_name }], foreignKeys: [{ constraint_name, table_name, column_name, referenced_table, referenced_column }], " +
                    "foreignKeyMultiplicities: { 'table|constraint_name': { table, referencedTable } } the UML multiplicities of each declared foreign key, each next to the table it counts, " +
                    "semantizerState: the semantizer of the mapping as decided, the items the user deleted left out, his decisions and his additions applied: { primaryKeys: [{ table, columns, reason }], foreignKeys: [{ table, column, referencedTable, referencedColumn, reason }], " +
                    "tablesWithoutIdentifier, rejectedPairs, tableGroups: [{ table, group: definition | computed, reason }], " +
                    "masterData: { domain, entities: [{ id, label, definition, reason, tables, evidence: { purpose, sql, columns, rows, error } ?, readings: [{ id, label, rowIs, inData, askBusiness, definition, classKey }], decision: { status: retained | replaced, readingId, superClassId } | null, isUserAddition ?, isClassReplaced ? }], " +
                    "classificationByClass: { classKey: { classKind: existingClass | newClass | unclassified, classId, classLabel, classSource, superClassOptions: [{ id, superClassId, superClassLabel, superClassSource, definition, probability, impact }], reason } }, localClasses, changeLog, model, proposedAt }, " +
                    "coreReferenceData: step 2 of Semantizer, the same shape as masterData, orchestrations, relations, mapping: steps 3, 4 and 6 } " +
                    "or null, databaseAnalysisStatus, databaseAnalysisError, databaseAnalysisWarnings: what the analysis run since the server start could not do, with the cause }",
            },
            403: { description: "The user may not read this database." },
            404: { description: "The source is unknown to the user." },
        },
        tags: ["Semantizer"],
    };

    async function POST(req, res, _next) {
        try {
            const source = req.body.source;
            const upperOntologies = req.body.upperOntologies || [];
            const databaseIds = req.body.databaseIds || [];
            const found = await findUserSource(req, source);
            if (found.error) {
                return res.status(found.status).json({ error: found.error });
            }
            const unknownSources = upperOntologies.filter((upperOntology) => !found.userSources[upperOntology]);
            if (unknownSources.length > 0) {
                return res.status(404).json({ error: "sources not found: " + unknownSources.join(", ") });
            }
            databaseIds.forEach(function (databaseId) {
                startDatabaseAnalysis(source, databaseId, found.userInfo);
                followDatabaseAnalysis(databaseId, req.body.clientSocketId);
            });
            const preparedSource = await prepareSource(source, upperOntologies, databaseIds, { user: found.userInfo, userSources: found.userSources });
            res.status(200).json({ databaseErrors: preparedSource.databaseErrors });
        } catch (error) {
            console.error("semantizer/proposals POST route error:", error);
            res.status(500).json({ error: describeExecutionError(error) });
        }
    }

    POST.apiDoc = {
        security: [{ restrictAdmin: [] }],
        summary: "Prepare the upper ontologies of a source for Semantizer and start the analysis of its databases",
        description:
            "Reads the classes and the model of the upper ontologies and the schemas of the databases once, when Semantizer opens a database, " +
            "so that a step pays only the calls to the model. POST a source, its upper ontologies, most abstract first, and its database ids. " +
            "For a database whose mapping holds no semantizer yet, starts in the background, once, the analysis that finds the keys its schema does not declare, " +
            "groups its tables and proposes its master data; GET tells when it ends.",
        operationId: "postSemantizerProposals",
        parameters: [
            {
                name: "body",
                in: "body",
                required: true,
                schema: {
                    type: "object",
                    required: ["source"],
                    properties: {
                        source: { type: "string" },
                        upperOntologies: { type: "array", items: { type: "string" } },
                        databaseIds: { type: "array", items: { type: "string" } },
                        clientSocketId: { type: "string", description: "the socket of the page, told each step of the analysis on the aiDatabaseAnalysis channel" },
                    },
                },
            },
        ],
        responses: {
            200: { description: "{ databaseErrors }, the databases whose schema could not be read" },
            404: { description: "The source or an upper ontology is unknown to the user." },
        },
        tags: ["Semantizer"],
    };

    // the changes the chat makes with change_proposal, made by the user on a card: same names, same inputs, same log
    async function PATCH(req, res, _next) {
        try {
            const { source, databaseId, change, changeInput, clientSocketId } = req.body;
            const found = await findUserSource(req, source);
            if (found.error) {
                return res.status(found.status).json({ error: found.error });
            }
            const cardInput = changeInput || {};
            cardInput.rationale = "changed by the user on the card";
            const changed = await changeProposal(
                source,
                databaseId,
                change,
                cardInput,
                { userRequest: null, queries: [] },
                {
                    user: found.userInfo,
                    userSources: found.userSources,
                    clientSocketId: clientSocketId,
                },
            );
            if (changed.error) {
                return res.status(409).json({ error: changed.error });
            }
            res.status(200).json({ summary: changed.summary, step: changed.step, semantizerState: changed.semantizerState });
        } catch (error) {
            console.error("semantizer/proposals PATCH route error:", error);
            res.status(error.status || 500).json({ error: describeExecutionError(error) });
        }
    }

    PATCH.apiDoc = {
        security: [{ restrictLoggedUser: [] }],
        summary: "Change a proposal of Semantizer from a card, as the change_proposal tool of the chat does",
        description:
            "Removes or renames an entity, takes another class of the upper ontologies, undoes a decision, and the same on the relations. The change is logged in the changeLog of the semantizer and written in the mapping.",
        operationId: "patchSemantizerProposals",
        parameters: [
            {
                name: "body",
                in: "body",
                required: true,
                schema: {
                    type: "object",
                    required: ["source", "databaseId", "change"],
                    properties: {
                        source: { type: "string" },
                        databaseId: { type: "string" },
                        change: {
                            type: "string",
                            description: "a change name of the change_proposal tool: remove_entity, update_class, undo_decision, add_superclass_option, undo_relation_decision...",
                        },
                        clientSocketId: {
                            type: "string",
                            description:
                                "the socket of the page, told on the aiDatabaseAnalysis channel once the relations of a class decided on a superclass the AI did not propose are proposed again",
                        },
                        changeInput: {
                            type: "object",
                            description: "the inputs of the change_proposal tool, step included: entity, reading, newLabel, existingClassIri, superClassIri, relation, propertyIri...",
                        },
                    },
                },
            },
        ],
        responses: {
            200: {
                description: "{ summary, step, semantizerState }: the step changed, by its key in the decided semantizer, and the semantizer of the database as decided once the change is saved",
            },
            404: { description: "The source is unknown to the user." },
            409: { description: "The change does not apply to the proposals, its message says why." },
        },
        tags: ["Semantizer"],
    };

    // Semantizer started again from scratch: the keys, the proposals and the chat about them
    async function DELETE(req, res, _next) {
        try {
            const found = await findUserSource(req, req.query.source);
            if (found.error) {
                return res.status(found.status).json({ error: found.error });
            }
            const cleared = await clearDatabaseAnalysis(req.query.source, req.query.databaseId);
            if (cleared.error) {
                return res.status(409).json({ error: cleared.error });
            }
            await deleteVersionConversations(req.query.source, semantizerConversationKind, req.query.databaseId);
            res.status(200).json({ done: true });
        } catch (error) {
            console.error(error);
            res.status(error.status || 500).json({ error: describeExecutionError(error) });
        }
    }

    DELETE.apiDoc = {
        security: [{ restrictLoggedUser: [] }],
        summary: "Delete the keys found by the AI for a database, and every step of Semantizer on them",
        description:
            "Removes the semantizer from the mapping of the source (keys, table groups, master data, core reference data, orchestration classes, relations and mapping with their decisions) and the chat conversations of the workflow on the database. " +
            "The next opening of the database in the workflow detects them again from scratch.",
        operationId: "deleteSemantizerProposals",
        parameters: [
            { name: "databaseId", in: "query", type: "string", required: true },
            { name: "source", in: "query", type: "string", required: true, description: "the source whose mapping holds the detected keys" },
        ],
        responses: {
            200: { description: "{ done: true }" },
            404: { description: "The source is unknown to the user." },
            409: { description: "The AI is still reading the database." },
        },
        tags: ["Semantizer"],
    };

    return operations;
}
