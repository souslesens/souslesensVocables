import { readFileSync } from "fs";
import { join } from "path";
import { databaseModel } from "../../../model/databases.js";
import { getDatabaseAnalysis } from "../database/databaseAnalysis.js";
import { describeKeyedDatabase, readDatabaseSchema } from "../database/databaseSchema.js";
import { promptsDirectory, semantizerModelId, semantizerReasoningEffort } from "../semantizerModel.js";
import { getDecidedSemantizer } from "../semantizerView.js";
import { runEvidenceQuery, runSqlTool } from "../evidence.js";
import { changeProposal } from "../changes/changeProposal.js";
import { getPreparedSource, getNotPreparedError } from "../sourcePreparation.js";
import { runAgentLoop, getConversationWithRecentToolResults } from "../../AI/agent/agentLoop.js";
import { searchUpperOntologiesTool, getUpperOntologyTermsTool, getUpperOntologyReaders } from "../../AI/agent/readingTools.js";
import { changeProposalTool, allowedPropertiesBetweenTool, readAllowedPropertiesBetween, getToolOutcome } from "./chatTools.js";

const semantizerChatPromptPath = join(promptsDirectory, "semantizer_chat.md");
// the kind of its conversations in bin/AI/conversations.js, the database id as version name
const semantizerConversationKind = "semantizer";
// rows of a query kept in the change log, enough to show what the data said
const loggedRowCount = 5;

// the answer of the chat to the last question of messages, its events sent through sendProgress:
// { answerText, toolTurns }, { answerText: null } when the page closed meanwhile, or { status, error, isSourceNotPrepared? }
// chatRequest { source, databaseId, screen, messages, clientSocketId }, userContext { user, userSources }
async function answerChat(chatRequest, userContext, sendProgress, isRequestClosed, abortSignal) {
    const { source, databaseId, screen, messages, clientSocketId } = chatRequest;
    const decidedSemantizer = getDecidedSemantizer((await getDatabaseAnalysis(source, databaseId)).semantizer);
    if (!decidedSemantizer?.masterData) {
        return { status: 409, error: "the master data of this database are not proposed yet" };
    }
    // the superclasses the chat proposes are searched in the upper ontologies the proposals were classified in, which a
    // restart of the server forgets
    const preparedSource = await getPreparedSource(source);
    if (!preparedSource) {
        return { status: 409, error: getNotPreparedError(source), isSourceNotPrepared: true };
    }
    const { database, connection, schema, columnsByTable } = await readDatabaseSchema(source, databaseId, userContext.user);
    // describeDatabase reads an inspection per table, an empty one gives neither profile nor sample rows
    const schemaOnlyInspections = {};
    Object.keys(columnsByTable).forEach((tableName) => (schemaOnlyInspections[tableName] = {}));
    const system =
        readFileSync(semantizerChatPromptPath, "utf8") +
        "\n# Master data proposals, step 1\n\n" +
        JSON.stringify(decidedSemantizer.masterData) +
        "\n\n# Core reference data proposals, step 2\n\n" +
        JSON.stringify(decidedSemantizer.coreReferenceData || "not proposed yet") +
        "\n\n# Orchestration classes proposals, step 3\n\n" +
        JSON.stringify(decidedSemantizer.orchestrations || "not proposed yet") +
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
    const userMessages = messages.filter((message) => message.role == "user");
    const userRequest = userMessages.length > 0 ? userMessages[userMessages.length - 1].content : "";
    const upperOntologyReaders = getUpperOntologyReaders(preparedSource.checkedOntologies, userContext, {});
    const toolFunctionsByName = {
        run_sql: async function (toolInput) {
            const queryResult = await runEvidenceQuery(connection, clientDriver, String(toolInput.sql || ""));
            if (!queryResult.error) {
                sendProgress({ type: "resultTable", purpose: toolInput.purpose, sql: toolInput.sql, columns: queryResult.columns, rows: queryResult.rows });
                answerQueries.push({ purpose: toolInput.purpose, sql: toolInput.sql, columns: queryResult.columns, rows: queryResult.rows.slice(0, loggedRowCount) });
            }
            return queryResult;
        },
        change_proposal: async function (toolInput) {
            toolInput.step = toolInput.step || screen?.step;
            const changed = await changeProposal(
                source,
                databaseId,
                toolInput.change,
                toolInput,
                { userRequest: userRequest, queries: answerQueries.slice() },
                { user: userContext.user, userSources: userContext.userSources, clientSocketId: clientSocketId },
            );
            if (changed.error) {
                return { error: changed.error };
            }
            sendProgress({ type: "proposalChange", summary: changed.summary, step: changed.step, decidedSemantizer: changed.decidedSemantizer });
            return { summary: changed.summary };
        },
        search_upper_ontologies: upperOntologyReaders.search_upper_ontologies,
        get_upper_ontology_terms: upperOntologyReaders.get_upper_ontology_terms,
        allowed_properties_between: (toolInput) => readAllowedPropertiesBetween(source, databaseId, toolInput, preparedSource, userContext),
    };
    const toolTurns = [];
    const answerText = await runAgentLoop({
        system: system,
        conversation: getConversationWithRecentToolResults(messages),
        toolTurns: toolTurns,
        tools: [runSqlTool, searchUpperOntologiesTool, getUpperOntologyTermsTool, allowedPropertiesBetweenTool, changeProposalTool],
        toolFunctionsByName: toolFunctionsByName,
        getToolOutcome: getToolOutcome,
        sendProgress: sendProgress,
        isRequestClosed: isRequestClosed,
        abortSignal: abortSignal,
        // the model the proposals were made with
        model: semantizerModelId,
        reasoningEffort: semantizerReasoningEffort,
    });
    return { answerText: answerText, toolTurns: toolTurns };
}

export { semantizerConversationKind, answerChat };
