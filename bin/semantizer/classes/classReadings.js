import { runReadOnlyQuery } from "../../databases/dbConnector.js";
import { readSemantizerPrompt, semantizerModelId, semantizerReasoningEffort } from "../semantizer.js";
import { readText, readJsonAnswer } from "../../AI/llm/modelAnswer.js";
import { getEvidenceText, runSqlTool } from "../../AI/databaseReading/sqlEvidence.js";
import { runAgentLoop } from "../../AI/agent/agentLoop.js";
import { getStepEntities, findByLabel } from "../semantizerState.js";

const maxReadings = 3;
// the rows a reading shows as its example: a few, read by a person at a glance
const exampleRowLimit = 3;
// the queries the model runs to test the readings of one class, more cost time, fewer leave a reading untested
const maxReadingQueries = 6;

// the one reading of an entity whose data leave nothing open: its class keeps its label and definition
function getDefaultReading(entity) {
    const defaultReading = { label: "", rowIs: "", inData: "", askBusiness: "", definition: entity.definition, classKey: entity.label };
    return defaultReading;
}

// a proposal saved before the readings shared the class of their entity gives each reading its own class
function hasClassPerReading(readings) {
    const classKeys = readings.map((reading) => reading.classKey);
    const isClassPerReading = new Set(classKeys).size > 1;
    return isClassPerReading;
}

// at most maxReadings readings of one answered entity, null when none holds a definition; the readings share the class of
// the entity: the superclass chosen settles what a row denotes
function readReadings(answeredEntity, entity) {
    const answeredReadings = Array.isArray(answeredEntity?.readings) ? answeredEntity.readings : [];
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
            classKey: entity.label,
        };
    });
    return readings;
}

// the readings of what a row denotes, each class tested by the model with queries of its own before it answers, all the
// classes at once; an entity without data read, or that the model leaves without a reading, keeps one reading
async function layOutReadings(entities, domain, connection, clientDriver, tellStep) {
    const evidencedEntities = entities.filter((entity) => entity.evidence && !entity.evidence.error);
    tellStep("the model tests what a row denotes for " + evidencedEntities.length + " classes with queries of its own, a few minutes");
    const answeredEntities = await Promise.all(evidencedEntities.map((entity) => testEntityReadings(entity, domain, connection, clientDriver)));
    evidencedEntities.forEach(function (entity, entityIndex) {
        const testedEntity = answeredEntities[entityIndex];
        entity.readings = readReadings(testedEntity.answer, entity);
        // the example of a reading: rows of a query the model ran and saw, never a query written blind
        (entity.readings || []).forEach(function (reading) {
            const exampleQuery = testedEntity.queries[reading.exampleQueryNumber - 1];
            if (exampleQuery && exampleQuery.rows.length > 0) {
                reading.example = { purpose: exampleQuery.purpose, columns: exampleQuery.columns, rows: exampleQuery.rows.slice(0, exampleRowLimit) };
            }
            delete reading.exampleQueryNumber;
        });
        if (!entity.readings && testedEntity.error) {
            const untestedReading = getDefaultReading(entity);
            untestedReading.testError = testedEntity.error;
            entity.readings = [untestedReading];
        }
    });
    entities.forEach(function (entity) {
        if (!entity.readings) {
            entity.readings = [getDefaultReading(entity)];
        }
    });
}

// { answer, queries, error } of one class: the model runs at most maxReadingQueries queries, numbered from 1, then answers its
// readings; an answer the model could not give is null
async function testEntityReadings(entity, domain, connection, clientDriver) {
    const readingLabels = (entity.readings || []).map((reading) => reading.label);
    // an entity read again keeps the labels of its readings, which the decisions of the user name
    const keptReadingsText = readingLabels.some(Boolean) ? "\n\nReadings to keep: " + readingLabels.join("; ") : "";
    const system =
        readSemantizerPrompt("class_readings").replaceAll("{maxReadingQueries}", String(maxReadingQueries)) +
        "\n\n# Domain\n\n" +
        domain +
        "\n\n# Class\n\n## " +
        entity.label +
        "\n" +
        entity.definition +
        "\nTables: " +
        (entity.tables || []).join(", ") +
        "\n" +
        getEvidenceText(entity.evidence) +
        keptReadingsText +
        "\n";
    const queries = [];
    let answerText = null;
    let testError = null;
    try {
        answerText = await runAgentLoop({
            system: system,
            conversation: [{ role: "user", content: "Test the readings of " + entity.label + " in the data, then answer." }],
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
        testError = loopError.message;
    }
    const readAnswer = answerText ? readJsonAnswer(answerText) : { error: testError || "no answer" };
    if (readAnswer.error) {
        console.warn("[semantizer/classReadings] readings of " + entity.label + " not tested by the AI: " + readAnswer.error);
    }
    const testedEntity = { answer: readAnswer.answer || null, queries: queries, error: readAnswer.error || null };
    return testedEntity;
}

// { entity, reading, classification } of the entity and the reading the chat names in a step view, or { error } naming
// what the step holds; an entity with a class per reading needs its reading named
function findEntityReading(stepView, entityLabel, readingLabel) {
    const stepEntities = getStepEntities(stepView);
    const entity = findByLabel(stepEntities, entityLabel);
    if (!entity) {
        const entityLabels = stepEntities.map((stepEntity) => stepEntity.label);
        return { error: "no entity " + JSON.stringify(entityLabel) + " in the step, it holds: " + entityLabels.join(", ") };
    }
    let reading = null;
    if (readingLabel) {
        const lowerCaseReadingLabel = String(readingLabel).toLowerCase();
        reading = entity.readings.find((candidateReading) => candidateReading.label.toLowerCase() == lowerCaseReadingLabel);
    } else if (!hasClassPerReading(entity.readings)) {
        reading = entity.readings[0];
    }
    if (!reading) {
        const readingLabels = entity.readings.map((entityReading) => entityReading.label);
        return { entity, error: "name one reading of " + entity.label + ": " + readingLabels.join(", ") };
    }
    const classification = stepView.classificationByClass[reading.classKey] || { classKind: "unclassified", reason: "not classified" };
    return { entity, reading, classification };
}

export { layOutReadings, getDefaultReading, hasClassPerReading, findEntityReading };
