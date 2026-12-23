import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import async from "async";
import * as dbConnector from "../../databases/dbConnector.js";
import { modelMaxOutputTokens, createMessage, getCutAnswerError, getAnswerText, readJsonAnswer } from "../llm/modelAnswer.js";
import { saveDatabaseMeasures } from "./databaseMeasures.js";
import { describeDatabase, getSampleTexts } from "./databaseDescription.js";

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const relationCandidatesPromptPath = join(currentDirectory, "../prompts/relation_candidates_from_db.md");

// OpenRouter id, fixed here: the page does not choose the model
const relationCandidatesModelId = "anthropic/claude-haiku-5.5";
const relationCandidatesReasoningEffort = "medium";
const sampleRowCount = 5;
// database measures run before the call, a few at once: 8 saturate a postgres server on the biggest tables
const parallelCheckCount = 4;
const maxMeasuredPairs = 150;
const maxPairsPlaceholderRegex = /\{maxPairs\}/g;
// one pair of the relation candidates answer, in the key order the prompt asks for
const streamedPairRegex = /\{\s*"left"\s*:\s*"([^"]+)"\s*,\s*"right"\s*:\s*"([^"]+)"\s*\}/g;

// a pair and its reverse are one measure, kept under this key in databaseMeasures.json
function getPairKey(leftColumn, rightColumn) {
    const sortedColumns = [leftColumn, rightColumn].sort();
    const pairKey = sortedColumns.join("=");
    return pairKey;
}

// table.column, the form of the prompt and of the relation candidates
function getQualifiedColumnName(table, column) {
    const qualifiedColumnName = table + "." + column;
    return qualifiedColumnName;
}

// { columnsByTable, columnsByQualifiedName }
function indexSchemaColumns(schema) {
    const columnsByQualifiedName = new Map();
    const columnsByTable = {};
    schema.columns.forEach(function (column) {
        columnsByQualifiedName.set(getQualifiedColumnName(column.table_name, column.column_name), column);
        if (!columnsByTable[column.table_name]) {
            columnsByTable[column.table_name] = [];
        }
        columnsByTable[column.table_name].push(column);
    });
    return { columnsByTable: columnsByTable, columnsByQualifiedName: columnsByQualifiedName };
}

// the samples of every table, as earlier runs read them when its columns did not change; a schema file holds none
async function readTableSamples(connection, clientDriver, columnsByTable, databaseMeasures, isSchemaFile, stopSignal) {
    const tableInspections = {};
    await async.eachLimit(Object.keys(columnsByTable), parallelCheckCount, async function (tableName) {
        const columnNames = columnsByTable[tableName].map((column) => column.column_name).join(",");
        const cachedInspection = databaseMeasures.inspectionsByTable[tableName];
        // a table whose columns changed since the earlier runs is read again
        const inspection = cachedInspection && cachedInspection.columnNames == columnNames ? { ...cachedInspection } : { columnNames: columnNames };
        tableInspections[tableName] = inspection;
        if (inspection.sampleTexts || isSchemaFile || stopSignal.aborted) {
            return;
        }
        // a view without select right, or a broken one, must not stop the whole description
        try {
            const sampleRows = await dbConnector.getSampleData(connection, tableName, sampleRowCount, clientDriver);
            inspection.sampleTexts = getSampleTexts(sampleRows, columnsByTable[tableName]);
        } catch (sampleError) {
            inspection.sampleError = sampleError.message;
        }
    });
    return tableInspections;
}

// the schema and the samples, without the profiles, even those of earlier runs: the relation candidates read the same text at every run
function getRelationCandidatesPrompt(database, schema, columnsByTable, tableInspections) {
    const sampleInspections = {};
    for (const [tableName, inspection] of Object.entries(tableInspections)) {
        sampleInspections[tableName] = { sampleTexts: inspection.sampleTexts, sampleError: inspection.sampleError };
    }
    const samplesDatabaseText = describeDatabase(database, schema, columnsByTable, sampleInspections);
    const relationCandidatesTemplate = readFileSync(relationCandidatesPromptPath, "utf8");
    const relationCandidatesPrompt = relationCandidatesTemplate.replace(maxPairsPlaceholderRegex, String(maxMeasuredPairs)) + "\n\n# Database\n\n" + samplesDatabaseText;
    return relationCandidatesPrompt;
}

// the profiles of the tables, then the pairs worth measuring, given by the caller or proposed by a small model that reads
// the database only, each measured as soon as it is known; reading.endStep(step, start, details) and reading.sendProgress
// tell the progress, steps "profiles", "relationCandidates" and "pairs"
async function measureRelationCandidates(reading) {
    const profilesDone = profileTables(reading);
    const pairMeasures = startPairMeasures(reading, profilesDone);
    const candidatesReading = await readRelationCandidates(reading, pairMeasures);
    await profilesDone;
    await endPairMeasures(reading, pairMeasures);
    const measuredRelationCandidates = {
        relationCandidates: candidatesReading.relationCandidates,
        relationCandidatesAnswer: candidatesReading.relationCandidatesAnswer,
        relationCandidatesModel: candidatesReading.relationCandidatesModel,
        relationCandidatesError: candidatesReading.relationCandidatesError,
        relationCandidatesUsage: candidatesReading.relationCandidatesUsage,
        measuredOverlaps: pairMeasures.measuredOverlaps,
    };
    return measuredRelationCandidates;
}

// the profile of each table not profiled by an earlier run, a few tables at once; resolves when every table is done
function profileTables(reading) {
    const { connection, clientDriver, columnsByTable, tableInspections, isSchemaFile, stopSignal, sendProgress, endStep } = reading;
    const tableNames = Object.keys(columnsByTable);
    let profiledTableCount = 0;
    let cachedProfileCount = 0;
    const profilesDone = async
        .eachLimit(isSchemaFile ? [] : tableNames, parallelCheckCount, async function (tableName) {
            if (stopSignal.aborted) {
                return;
            }
            const inspection = tableInspections[tableName];
            if (inspection.profile) {
                cachedProfileCount++;
            } else {
                const columnNames = columnsByTable[tableName].map((column) => column.column_name);
                try {
                    inspection.profile = await dbConnector.getColumnProfile(connection, clientDriver, tableName, columnNames);
                } catch (profileError) {
                    inspection.profileError = profileError.message;
                }
            }
            profiledTableCount++;
            sendProgress({ type: "progress", step: "profiles", done: profiledTableCount, total: tableNames.length, item: tableName });
        })
        .then(() => endStep("profiles", reading.preparationStart, { cachedTableCount: cachedProfileCount }));
    return profilesDone;
}

// the queue measuring each pair as soon as it is queued, while the model still writes the next ones, paused until the
// profiles are done: both at once saturate a postgres server
function startPairMeasures(reading, profilesDone) {
    const pairMeasures = {
        measuredPairKeys: new Set(),
        // indexed by the order the pairs were proposed in, so the prompt lists them the same way at every run
        measuredOverlaps: [],
        measuredPairCount: 0,
        cachedOverlapCount: 0,
        pairsStart: Date.now(),
        queue: null,
    };
    reading.sendProgress({ type: "stepStart", step: "pairs" });
    pairMeasures.queue = async.queue(async function ({ pair, pairKey, pairIndex }) {
        if (reading.stopSignal.aborted) {
            return;
        }
        pairMeasures.measuredOverlaps[pairIndex] = await measurePairOverlap(reading, pairMeasures, pair, pairKey);
        pairMeasures.measuredPairCount++;
        const pairText = pair.left + " = " + pair.right;
        reading.sendProgress({ type: "progress", step: "pairs", done: pairMeasures.measuredPairCount, total: pairMeasures.measuredPairKeys.size, item: pairText });
    }, parallelCheckCount);
    pairMeasures.queue.pause();
    // resumed on a failure too: the failure is met where profilesDone is awaited
    profilesDone.then(
        () => pairMeasures.queue.resume(),
        () => pairMeasures.queue.resume(),
    );
    return pairMeasures;
}

// a pair and its reverse are one measure, at most maxMeasuredPairs of them
function queuePairMeasure(pairMeasures, pair) {
    // the answer of a model may hold a pair of another shape
    if (!pair || typeof pair.left != "string" || typeof pair.right != "string") {
        return;
    }
    const pairKey = getPairKey(pair.left, pair.right);
    if (pairMeasures.measuredPairKeys.has(pairKey) || pairMeasures.measuredPairKeys.size >= maxMeasuredPairs) {
        return;
    }
    pairMeasures.measuredPairKeys.add(pairKey);
    pairMeasures.queue.push({ pair: pair, pairKey: pairKey, pairIndex: pairMeasures.measuredPairKeys.size - 1 });
}

// { left, right, leftDistinctValues, rightDistinctValues, sharedDistinctValues } or with an error; the distinct values of
// each column come from the profiles, one query per pair is left, its count kept in the database measures
async function measurePairOverlap(reading, pairMeasures, pair, pairKey) {
    const { connection, clientDriver, columnsByQualifiedName, tableInspections, databaseMeasures } = reading;
    const measuredOverlap = { left: pair.left, right: pair.right };
    const leftColumn = columnsByQualifiedName.get(pair.left);
    const rightColumn = columnsByQualifiedName.get(pair.right);
    if (!leftColumn || !rightColumn) {
        measuredOverlap.error = "unknown column";
        return measuredOverlap;
    }
    measuredOverlap.leftDistinctValues = tableInspections[leftColumn.table_name].profile?.columnsByName[leftColumn.column_name]?.distinctCount;
    measuredOverlap.rightDistinctValues = tableInspections[rightColumn.table_name].profile?.columnsByName[rightColumn.column_name]?.distinctCount;
    const cachedSharedValues = databaseMeasures.overlapsByPairKey[pairKey];
    if (cachedSharedValues !== undefined) {
        measuredOverlap.sharedDistinctValues = cachedSharedValues;
        pairMeasures.cachedOverlapCount++;
        return measuredOverlap;
    }
    try {
        measuredOverlap.sharedDistinctValues = await dbConnector.getSharedDistinctValueCount(
            connection,
            clientDriver,
            leftColumn.table_name,
            leftColumn.column_name,
            rightColumn.table_name,
            rightColumn.column_name,
        );
        databaseMeasures.overlapsByPairKey[pairKey] = measuredOverlap.sharedDistinctValues;
    } catch (overlapError) {
        measuredOverlap.error = overlapError.message;
    }
    return measuredOverlap;
}

// { relationCandidates, relationCandidatesAnswer, relationCandidatesModel, relationCandidatesError, relationCandidatesUsage }:
// the pairs given by the caller, none for a schema file, otherwise those the model writes, each queued as soon as the
// stream holds it whole, then those of the final answer the stream missed
async function readRelationCandidates(reading, pairMeasures) {
    const { isSchemaFile, stopSignal, sendProgress, endStep } = reading;
    const candidatesReading = {
        // no value to measure a pair on: the relations of a schema file are its declared keys
        relationCandidates: isSchemaFile ? { pairs: [] } : reading.givenRelationCandidates,
        relationCandidatesAnswer: null,
        relationCandidatesModel: null,
        relationCandidatesError: null,
        relationCandidatesUsage: { input_tokens: 0, output_tokens: 0 },
    };
    const relationCandidatesStart = Date.now();
    if (!candidatesReading.relationCandidates) {
        sendProgress({ type: "stepStart", step: "relationCandidates", model: relationCandidatesModelId });
        let streamedCandidatesText = "";
        let pairScanPosition = 0;
        try {
            const candidatesMessage = {
                messages: [{ role: "user", content: reading.relationCandidatesPrompt }],
                maxTokens: modelMaxOutputTokens,
                model: relationCandidatesModelId,
                reasoningEffort: relationCandidatesReasoningEffort,
                abortSignal: stopSignal,
                onTextDelta: function (textDelta) {
                    streamedCandidatesText += textDelta;
                    // a pair cut in the middle is left for the next delta
                    const unscannedText = streamedCandidatesText.slice(pairScanPosition);
                    let scannedLength = 0;
                    for (const pairMatch of unscannedText.matchAll(streamedPairRegex)) {
                        queuePairMeasure(pairMeasures, { left: pairMatch[1], right: pairMatch[2] });
                        scannedLength = pairMatch.index + pairMatch[0].length;
                    }
                    pairScanPosition += scannedLength;
                },
            };
            const candidatesCompletion = await createMessage(candidatesMessage, candidatesReading.relationCandidatesUsage);
            candidatesReading.relationCandidatesModel = candidatesCompletion.model;
            candidatesReading.relationCandidatesAnswer = getAnswerText(candidatesCompletion);
            candidatesReading.relationCandidatesError = getCutAnswerError(candidatesCompletion, candidatesReading.relationCandidatesAnswer);
            if (!candidatesReading.relationCandidatesError) {
                const readCandidates = readJsonAnswer(candidatesReading.relationCandidatesAnswer);
                candidatesReading.relationCandidates = readCandidates.answer;
                candidatesReading.relationCandidatesError = readCandidates.error || null;
            }
        } catch (candidatesError) {
            candidatesReading.relationCandidatesError = "the list of pairs could not be read: " + candidatesError.message;
        }
    }
    if (!candidatesReading.relationCandidatesError && !Array.isArray(candidatesReading.relationCandidates?.pairs)) {
        candidatesReading.relationCandidatesError = "the relation candidates hold no pairs array";
    }
    if (candidatesReading.relationCandidatesError) {
        console.warn("[ai/databaseReading] relation candidates: " + candidatesReading.relationCandidatesError);
    }
    const pairCount = candidatesReading.relationCandidates?.pairs?.length ?? pairMeasures.measuredPairKeys.size;
    endStep("relationCandidates", relationCandidatesStart, { pairCount: pairCount, error: candidatesReading.relationCandidatesError, isStopped: stopSignal.aborted });
    // pairs given by the caller, or written in a shape the streamed reading missed
    if (Array.isArray(candidatesReading.relationCandidates?.pairs)) {
        candidatesReading.relationCandidates.pairs.forEach((pair) => queuePairMeasure(pairMeasures, pair));
    }
    return candidatesReading;
}

async function endPairMeasures(reading, pairMeasures) {
    // drain() never resolves on a queue that is already idle
    if (!pairMeasures.queue.idle()) {
        await pairMeasures.queue.drain();
    }
    const sharingOverlaps = pairMeasures.measuredOverlaps.filter((overlap) => overlap.sharedDistinctValues > 0);
    reading.endStep("pairs", pairMeasures.pairsStart, { sharingCount: sharingOverlaps.length, cachedPairCount: pairMeasures.cachedOverlapCount });
}

// only what was read without error is kept, a failed check is tried again at the next run
async function saveTableInspections(databaseFolder, databaseMeasures, tableInspections) {
    for (const [tableName, inspection] of Object.entries(tableInspections)) {
        if (inspection.sampleTexts && inspection.profile) {
            databaseMeasures.inspectionsByTable[tableName] = { columnNames: inspection.columnNames, sampleTexts: inspection.sampleTexts, profile: inspection.profile };
        }
    }
    await saveDatabaseMeasures(databaseFolder, databaseMeasures);
}

// the measured overlaps as the prompts read them; given pairs to decide ({ id, left, right }), each sharing line starts with
// the id of its pair
function getColumnMeasuresPromptText(measuredRelationCandidates, isSchemaFile, pairsToDecide) {
    const { relationCandidates, relationCandidatesError, measuredOverlaps } = measuredRelationCandidates;
    const pairIdText = pairsToDecide ? "id of the pair to decide then " : "";
    let overlapsText = "\n## Overlaps measured between candidate columns\n\n";
    if (isSchemaFile) {
        overlapsText = "";
    } else if (relationCandidatesError && measuredOverlaps.length == 0) {
        overlapsText += "The first reading of the database failed (" + relationCandidatesError + "): no overlap was measured, every relation hypothesis without a declared key stays unchecked.\n";
    } else if (measuredOverlaps.length == 0) {
        overlapsText += "The first reading of the database proposed no pair of columns to measure.\n";
    } else {
        if (relationCandidatesError) {
            overlapsText += "The first reading of the database stopped early (" + relationCandidatesError + "): only the pairs it proposed before are measured.\n";
        }
        overlapsText +=
            "Pairs of columns proposed as possible relations by a first reading of the database, measured before this call. " +
            "Line format: " +
            pairIdText +
            "column = reference: shared distinct values / distinct values of the column / distinct values of the reference, ? when the column could not be counted.\n";
    }
    const repeatingTablePairs = relationCandidatesError ? [] : (relationCandidates.repeatingTables || []).filter((tablePair) => Array.isArray(tablePair) && tablePair.length == 2);
    if (repeatingTablePairs.length > 0) {
        const repeatingPairTexts = repeatingTablePairs.map(([repeatingTable, repeatedTable]) => repeatingTable + " ~ " + repeatedTable);
        overlapsText += "Tables repeating the columns of another one (copies, views or extracts), not compared with each other: " + repeatingPairTexts.join(", ") + "\n";
    }
    const sharingOverlaps = measuredOverlaps.filter((overlap) => overlap.sharedDistinctValues > 0);
    sharingOverlaps.forEach(function (overlap) {
        const overlapPair = pairsToDecide?.find((pair) => pair.left == overlap.left && pair.right == overlap.right);
        const pairIdPrefix = overlapPair ? overlapPair.id + " " : "";
        const measuresText = overlap.sharedDistinctValues + " / " + (overlap.leftDistinctValues ?? "?") + " / " + (overlap.rightDistinctValues ?? "?");
        overlapsText += pairIdPrefix + overlap.left + " = " + overlap.right + ": " + measuresText + "\n";
    });
    const disjointOverlaps = measuredOverlaps.filter((overlap) => overlap.sharedDistinctValues === 0);
    if (disjointOverlaps.length > 0) {
        const disjointPairTexts = disjointOverlaps.map((overlap) => overlap.left + " = " + overlap.right);
        overlapsText += "No shared value: " + disjointPairTexts.join(", ") + "\n";
    }
    const failedOverlaps = measuredOverlaps.filter((overlap) => overlap.error);
    if (failedOverlaps.length > 0) {
        const failedPairTexts = failedOverlaps.map((overlap) => overlap.left + " = " + overlap.right + " (" + overlap.error + ")");
        overlapsText += "Not measured: " + failedPairTexts.join(", ") + "\n";
    }
    return overlapsText;
}

export { getPairKey, getQualifiedColumnName, indexSchemaColumns, readTableSamples, getRelationCandidatesPrompt, measureRelationCandidates, saveTableInspections, getColumnMeasuresPromptText };
