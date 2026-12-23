import { runReadOnlyQuery } from "../../databases/dbConnector.js";
import { readSemantizerPrompt, semantizerModelId, semantizerReasoningEffort } from "../semantizer.js";
import { readText, readJsonAnswer } from "../../AI/llm/modelAnswer.js";
import { getEvidenceText, runSqlTool } from "../../AI/databaseReading/sqlEvidence.js";
import { runAgentLoop } from "../../AI/agent/agentLoop.js";
import { getStepItems, findByLabel } from "../semantizerState.js";

const maxReadings = 3;
// the rows a reading shows as its example: a few, read by a person at a glance
const exampleRowLimit = 3;
// the queries the model runs to test the readings of one class, more cost time, fewer leave a reading untested
const maxReadingQueries = 6;

// the one reading of an entry whose data leave nothing open: its class keeps its label and definition
function getDefaultReading(classStepEntry) {
    const defaultReading = { label: "", rowIs: "", inData: "", askBusiness: "", definition: classStepEntry.definition, classKey: classStepEntry.label };
    return defaultReading;
}

// a proposal saved before the readings shared the class of their entry gives each reading its own class
function hasClassPerReading(readings) {
    const classKeys = readings.map((reading) => reading.classKey);
    const isClassPerReading = new Set(classKeys).size > 1;
    return isClassPerReading;
}

// at most maxReadings readings of one answered entry, null when none holds a definition; the readings share the class of
// the entry: the superclass chosen settles what a row denotes
function readReadings(answeredEntry, classStepEntry) {
    const answeredReadings = Array.isArray(answeredEntry?.readings) ? answeredEntry.readings : [];
    const definedReadings = answeredReadings.filter((answeredReading) => answeredReading && readText(answeredReading.label) && readText(answeredReading.definition));
    const keptReadings = definedReadings.slice(0, maxReadings);
    if (keptReadings.length == 0) {
        return null;
    }
    const readings = keptReadings.map(function (answeredReading) {
        const readingLabel = readText(answeredReading.label);
        return {
            label: readingLabel,
            rowIs: readText(answeredReading.rowIs),
            inData: readText(answeredReading.inData),
            exampleQueryNumber: Number(answeredReading.exampleQuery) || null,
            askBusiness: readText(answeredReading.askBusiness),
            definition: readText(answeredReading.definition),
            classKey: classStepEntry.label,
        };
    });
    return readings;
}

// the readings of what a row denotes, each class tested by the model with queries of its own before it answers, all the
// classes at once; an entry without data read, or that the model leaves without a reading, keeps one reading
async function layOutReadings(stepItems, domain, connection, clientDriver, tellStep) {
    const evidencedEntries = stepItems.filter((proposalItem) => proposalItem.evidence && !proposalItem.evidence.error);
    tellStep("the model tests what a row denotes for " + evidencedEntries.length + " classes with queries of its own, a few minutes");
    const answeredEntries = await Promise.all(evidencedEntries.map((proposalItem) => testEntryReadings(proposalItem, domain, connection, clientDriver)));
    evidencedEntries.forEach(function (proposalItem, entryIndex) {
        const testedEntry = answeredEntries[entryIndex];
        proposalItem.readings = readReadings(testedEntry.answer, proposalItem);
        // the example of a reading: rows of a query the model ran and saw, never a query written blind
        (proposalItem.readings || []).forEach(function (reading) {
            const exampleQuery = testedEntry.queries[reading.exampleQueryNumber - 1];
            if (exampleQuery && exampleQuery.rows.length > 0) {
                reading.example = { purpose: exampleQuery.purpose, columns: exampleQuery.columns, rows: exampleQuery.rows.slice(0, exampleRowLimit) };
            }
            delete reading.exampleQueryNumber;
        });
    });
    stepItems.forEach(function (proposalItem) {
        if (!proposalItem.readings) {
            proposalItem.readings = [getDefaultReading(proposalItem)];
        }
    });
}

// { answer, queries } of one class: the model runs at most maxReadingQueries queries, numbered from 1, then answers its
// readings; an answer the model could not give is null
async function testEntryReadings(proposalItem, domain, connection, clientDriver) {
    const readingLabels = (proposalItem.readings || []).map((reading) => reading.label);
    // an entry read again keeps the labels of its readings, which the decisions of the user name
    const keptReadingsText = readingLabels.some(Boolean) ? "\n\nReadings to keep: " + readingLabels.join("; ") : "";
    const system =
        readSemantizerPrompt("class_readings").split("{maxReadingQueries}").join(String(maxReadingQueries)) +
        "\n\n# Domain\n\n" +
        domain +
        "\n\n# Class\n\n## " +
        proposalItem.label +
        "\n" +
        proposalItem.definition +
        "\nTables: " +
        (proposalItem.tables || []).join(", ") +
        "\n" +
        getEvidenceText(proposalItem.evidence) +
        keptReadingsText +
        "\n";
    const queries = [];
    let answerText = null;
    try {
        answerText = await runAgentLoop({
            system: system,
            conversation: [{ role: "user", content: "Test the readings of " + proposalItem.label + " in the data, then answer." }],
            tools: [runSqlTool],
            toolFunctionsByName: {
                run_sql: async function (toolInput) {
                    if (queries.length >= maxReadingQueries) {
                        return { error: "no query left: answer now" };
                    }
                    const queryResult = await runReadOnlyQuery(connection, clientDriver, String(toolInput.sql || ""));
                    if (queryResult.error) {
                        return queryResult;
                    }
                    queries.push({ purpose: readText(toolInput.purpose), columns: queryResult.columns, rows: queryResult.rows });
                    const numberedResult = { queryNumber: queries.length, columns: queryResult.columns, rows: queryResult.rows };
                    return numberedResult;
                },
            },
            getToolOutcome: () => null,
            sendProgress: () => null,
            isRequestClosed: () => false,
            model: semantizerModelId,
            reasoningEffort: semantizerReasoningEffort,
        });
    } catch (loopError) {
        console.warn("[semantizer/classReadings] readings of " + proposalItem.label + " not tested by the AI: " + loopError.message);
    }
    const readAnswer = answerText ? readJsonAnswer(answerText) : { error: "no answer" };
    if (readAnswer.error) {
        console.warn("[semantizer/classReadings] readings of " + proposalItem.label + " not read: " + readAnswer.error);
    }
    const testedEntry = { answer: readAnswer.answer || null, queries: queries };
    return testedEntry;
}

// { proposalItem, reading, classification } of the entry and the reading the chat names in a step view, or { error } naming
// what the step holds; an entry with a class per reading needs its reading named
function findProposalReading(stepView, entryLabel, readingLabel) {
    const stepItems = getStepItems(stepView);
    const proposalItem = findByLabel(stepItems, entryLabel);
    if (!proposalItem) {
        const entryLabels = stepItems.map((otherEntry) => otherEntry.label);
        return { error: "no entry " + JSON.stringify(entryLabel) + " in the step, it holds: " + entryLabels.join(", ") };
    }
    let reading = null;
    if (readingLabel) {
        const lowerCaseReadingLabel = String(readingLabel).toLowerCase();
        reading = proposalItem.readings.find((candidateReading) => candidateReading.label.toLowerCase() == lowerCaseReadingLabel);
    } else if (!hasClassPerReading(proposalItem.readings)) {
        reading = proposalItem.readings[0];
    }
    if (!reading) {
        const readingLabels = proposalItem.readings.map((otherReading) => otherReading.label);
        return { proposalItem, error: "name one reading of " + proposalItem.label + ": " + readingLabels.join(", ") };
    }
    const classification = stepView.classificationByClass[reading.classKey] || { classKind: "unclassified", reason: "not classified" };
    return { proposalItem, reading, classification };
}

export { layOutReadings, getDefaultReading, hasClassPerReading, findProposalReading };
