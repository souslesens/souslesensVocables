import { readSemantizerPrompt, semantizerModelId, semantizerReasoningEffort, getEmptySemantizer } from "../semantizer.js";
import { askJsonAnswer, readText } from "../../AI/llm/modelAnswer.js";
import { getRepeatedValueRows } from "../../databases/dbConnector.js";
import { getSampleTexts, describeDatabase } from "../../AI/databaseReading/databaseDescription.js";
import { readDatabaseSchema } from "../../AI/databaseReading/databaseSchema.js";
import { databaseModel } from "../../../model/databases.js";
import { nonNameCharacterRegex, readDatabaseMeasures } from "../../AI/databaseReading/databaseMeasures.js";
import {
    getQualifiedColumnName,
    readTableSamples,
    measureRelationCandidates,
    getRelationCandidatesPrompt,
    saveTableInspections,
    getColumnMeasuresPromptText,
} from "../../AI/databaseReading/databaseReading.js";
import { getSemantizerState } from "../semantizerState.js";
import { generateMasterDataProposals } from "../steps/masterData.js";
import { describeExecutionError } from "../../errorText.js";

// the groups the tree shows apart from the main list of tables, named as in definition_and_computed_tables.md
const tableGroupNames = ["definition", "computed"];
// the analysis reads the database to the end
const neverStopped = new AbortController().signal;
// per identifier whose values repeat, the values held by the most rows and the rows read for each
const repeatedValueLimit = 3;
const repeatedRowLimit = 5;

const aiForeignKeyPrefix = "found_in_the_data_";

// the decisions of the answers, the first answer before the one completing it, entries that are not objects left out
function readKeyAnswers(answers) {
    const keyDecisions = { primaryKeys: [], tablesWithoutIdentifier: [], pairDecisions: [] };
    answers.forEach(function (answer) {
        Object.keys(keyDecisions).forEach(function (answerListName) {
            const answerList = Array.isArray(answer?.[answerListName]) ? answer[answerListName] : [];
            const decisionObjects = answerList.filter((decision) => decision && typeof decision == "object");
            keyDecisions[answerListName] = keyDecisions[answerListName].concat(decisionObjects);
        });
    });
    // a pair is decided once the model says whether it is a foreign key
    keyDecisions.pairDecisions = keyDecisions.pairDecisions.filter((pairDecision) => typeof pairDecision.isForeignKey == "boolean");
    return keyDecisions;
}

// a decision on a table still to decide, that no decision before took, naming known columns only
function isValidIdentifierDecision(answeredTable, tablesToDecide, decidedTables, columnsByQualifiedName) {
    const columns = Array.isArray(answeredTable.columns) ? answeredTable.columns : [];
    const areKnownColumns = columns.every((column) => columnsByQualifiedName.has(getQualifiedColumnName(answeredTable.table, column)));
    const isValid = tablesToDecide.includes(answeredTable.table) && !decidedTables.includes(answeredTable.table) && areKnownColumns;
    return isValid;
}

// per table declaring no primary key, the first valid decision: one known identifier column, or a table without identifier
// with no column or the several columns identifying its rows together; { primaryKeys, tablesWithoutIdentifier, undecidedTables }
function readIdentifiers(keyDecisions, tablesToDecide, columnsByQualifiedName) {
    const primaryKeys = [];
    const tablesWithoutIdentifier = [];
    const decidedTables = [];
    keyDecisions.primaryKeys.forEach(function (answeredTable) {
        if (!isValidIdentifierDecision(answeredTable, tablesToDecide, decidedTables, columnsByQualifiedName) || !Array.isArray(answeredTable.columns) || answeredTable.columns.length != 1) {
            return;
        }
        decidedTables.push(answeredTable.table);
        primaryKeys.push({ table: answeredTable.table, columns: answeredTable.columns, reason: String(answeredTable.reason || "") });
    });
    keyDecisions.tablesWithoutIdentifier.forEach(function (answeredTable) {
        const columns = Array.isArray(answeredTable.columns) ? answeredTable.columns : [];
        if (!isValidIdentifierDecision(answeredTable, tablesToDecide, decidedTables, columnsByQualifiedName) || columns.length == 1) {
            return;
        }
        decidedTables.push(answeredTable.table);
        tablesWithoutIdentifier.push({ table: answeredTable.table, columns: columns, reason: String(answeredTable.reason || "") });
    });
    const undecidedTables = tablesToDecide.filter((table) => !decidedTables.includes(table));
    return { primaryKeys, tablesWithoutIdentifier, undecidedTables };
}

function getUndecidedPairs(keyDecisions, pairsToDecide) {
    const decidedPairIds = keyDecisions.pairDecisions.map((pairDecision) => pairDecision.pair);
    const undecidedPairs = pairsToDecide.filter((pair) => !decidedPairIds.includes(pair.id));
    return undecidedPairs;
}

// the foreign keys of the first decision of each pair: not declared, one per column, referring to the identifier of its
// table; every pair not kept, undecided ones included, with the reason of the model or of the check, so that a missing
// foreign key can be explained; { foreignKeys, rejectedPairs, checkRejectedPairs }, all as { table, column, referencedTable,
// referencedColumn, reason }: rejectedPairs the model refused, checkRejectedPairs a check refused or the model left out
function readForeignKeys(keyDecisions, pairsToDecide, aiPrimaryKeys, schema, columnsByQualifiedName, missingDecisionsError) {
    const declaredKeyColumns = schema.primaryKeys.map((keyColumn) => getQualifiedColumnName(keyColumn.table_name, keyColumn.column_name));
    const declaredForeignKeyColumns = schema.foreignKeys.map((keyColumn) => getQualifiedColumnName(keyColumn.table_name, keyColumn.column_name));
    const aiKeyColumns = aiPrimaryKeys.map((primaryKey) => getQualifiedColumnName(primaryKey.table, primaryKey.columns[0]));
    const foreignKeys = [];
    const rejectedPairs = [];
    const checkRejectedPairs = [];
    pairsToDecide.forEach(function (pair) {
        const pairDecision = keyDecisions.pairDecisions.find((answeredPair) => answeredPair.pair == pair.id);
        const modelReason = pairDecision ? String(pairDecision.reason || "") : "";
        // the left column of a measured pair is the one proposed as referring
        const isReferringColumnInPair = pairDecision && [pair.left, pair.right].includes(pairDecision.referringColumn);
        const columnName = isReferringColumnInPair ? pairDecision.referringColumn : pair.left;
        const referencedName = columnName == pair.left ? pair.right : pair.left;
        const referringColumn = columnsByQualifiedName.get(columnName);
        const referencedColumn = columnsByQualifiedName.get(referencedName);
        const candidateForeignKey = {
            table: referringColumn.table_name,
            column: referringColumn.column_name,
            referencedTable: referencedColumn.table_name,
            referencedColumn: referencedColumn.column_name,
        };
        if (pairDecision && !pairDecision.isForeignKey) {
            rejectedPairs.push({ ...candidateForeignKey, reason: modelReason });
            return;
        }
        let rejectionReason = null;
        if (!pairDecision) {
            rejectionReason = missingDecisionsError ? "the model did not decide it, asking again failed: " + missingDecisionsError : "the model did not decide it, even when asked again.";
        } else if (!isReferringColumnInPair) {
            rejectionReason = "the referring column given, " + pairDecision.referringColumn + ", is none of the pair. " + modelReason;
        } else if (!declaredKeyColumns.includes(referencedName) && !aiKeyColumns.includes(referencedName)) {
            rejectionReason = referencedName + " is not the identifier of its table. " + modelReason;
        } else if (declaredForeignKeyColumns.includes(columnName) || foreignKeys.some((foreignKey) => getQualifiedColumnName(foreignKey.table, foreignKey.column) == columnName)) {
            rejectionReason = columnName + " already has a foreign key. " + modelReason;
        }
        if (rejectionReason !== null) {
            checkRejectedPairs.push({ ...candidateForeignKey, reason: rejectionReason });
            return;
        }
        foreignKeys.push({ ...candidateForeignKey, reason: modelReason });
    });
    return { foreignKeys, rejectedPairs, checkRejectedPairs };
}

// the rows sharing the most repeated values of each identifier: copies of one row keep it and a read that fails says why,
// both written in repeatedValueChecks by table; rows that differ give a text for the judgement; [{ table, text }]
async function readRepeatedIdentifiers(connection, clientDriver, primaryKeys, columnsByTable, tableInspections, repeatedValueChecks, tellStep) {
    const repeatTexts = [];
    if (!connection) {
        return repeatTexts;
    }
    for (const [primaryKeyIndex, primaryKey] of primaryKeys.entries()) {
        tellStep("Database analysis 3/6: checking the repeated values of the identifiers, table " + (primaryKeyIndex + 1) + "/" + primaryKeys.length);
        const identifierColumn = primaryKey.columns[0];
        const profile = tableInspections[primaryKey.table]?.profile;
        const columnProfile = profile?.columnsByName[identifierColumn];
        // the distinct values are counted on the filled rows only
        if (columnProfile && columnProfile.distinctCount == columnProfile.filledCount) {
            continue;
        }
        let repeatedValues;
        try {
            repeatedValues = await getRepeatedValueRows(connection, clientDriver, primaryKey.table, identifierColumn, repeatedValueLimit, repeatedRowLimit);
        } catch (readError) {
            repeatedValueChecks[primaryKey.table] = "Its repeated values could not be read: " + readError.message;
            continue;
        }
        let differingRowsText = "";
        repeatedValues.forEach(function (repeatedValue) {
            // a value cut in the sample texts may hide a difference, as a binary column does
            const rowTexts = getSampleTexts(repeatedValue.rows, columnsByTable[primaryKey.table]);
            const differentRowTexts = [...new Set(rowTexts)];
            if (differentRowTexts.length > 1) {
                differingRowsText += "Value " + JSON.stringify(repeatedValue.value) + ", held by " + repeatedValue.rowCount + " rows, of which these differ:\n" + differentRowTexts.join("\n") + "\n";
            }
        });
        if (repeatedValues.length > 0 && !differingRowsText) {
            repeatedValueChecks[primaryKey.table] = "The rows sharing its most repeated values are copies of one row.";
            continue;
        }
        if (differingRowsText) {
            const columnNames = columnsByTable[primaryKey.table].map((column) => column.column_name);
            const rowCountText = profile ? profile.rowCount + " rows, " + columnProfile.distinctCount + " distinct values" : "rows not counted";
            const tableText = "## Table " + primaryKey.table + ", identifier " + identifierColumn + ": " + rowCountText + "\nColumns: " + columnNames.join(" | ") + "\n" + differingRowsText;
            repeatTexts.push({ table: primaryKey.table, text: tableText });
        }
    }
    return repeatTexts;
}

// an identifier whose repeated values name different objects gives way to the column the judgement names instead, otherwise
// leaves its table without identifier; only the tables sent to the judgement are read in its answer
function applyRepeatJudgements(identifiers, answer, judgedTables, columnsByQualifiedName) {
    const judgements = Array.isArray(answer?.judgements) ? answer.judgements : [];
    const sentJudgements = judgements.filter((judgement) => judgement && judgedTables.includes(judgement.table));
    sentJudgements.forEach(function (judgement) {
        const primaryKey = identifiers.primaryKeys.find((aiPrimaryKey) => aiPrimaryKey.table == judgement.table);
        const judgementReason = String(judgement.reason || "");
        if (judgement.isSameObject !== false) {
            primaryKey.reason += " " + judgementReason;
            return;
        }
        const differentObjectsText = "Its column " + primaryKey.columns[0] + " names different objects: " + judgementReason;
        if (judgement.identifierColumn && judgement.identifierColumn != primaryKey.columns[0] && columnsByQualifiedName.has(getQualifiedColumnName(primaryKey.table, judgement.identifierColumn))) {
            primaryKey.columns = [judgement.identifierColumn];
            primaryKey.reason = differentObjectsText + " " + judgement.identifierColumn + " names them, its repeated values were not read.";
            return;
        }
        identifiers.tablesWithoutIdentifier.push({ table: primaryKey.table, columns: [], reason: differentObjectsText });
    });
    const tableNamesWithoutIdentifier = identifiers.tablesWithoutIdentifier.map((tableWithoutIdentifier) => tableWithoutIdentifier.table);
    identifiers.primaryKeys = identifiers.primaryKeys.filter((primaryKey) => !tableNamesWithoutIdentifier.includes(primaryKey.table));
}

// the schema with the keys the AI found beside the declared ones, and the keys of the AI kept: { schema, proposedKeys };
// keys found before the schema declared them are left out. proposedKeys: { primaryKeys, foreignKeys, tablesWithoutIdentifier }
// as the decided semantizer gives them
function addProposedKeysToSchema(schema, proposedKeys) {
    const declaredKeyTables = schema.primaryKeys.map((keyColumn) => keyColumn.table_name);
    const declaredForeignKeyColumns = schema.foreignKeys.map((keyColumn) => getQualifiedColumnName(keyColumn.table_name, keyColumn.column_name));
    const undeclaredPrimaryKeys = proposedKeys.primaryKeys.filter((primaryKey) => !declaredKeyTables.includes(primaryKey.table));
    const undeclaredForeignKeys = proposedKeys.foreignKeys.filter((foreignKey) => !declaredForeignKeyColumns.includes(getQualifiedColumnName(foreignKey.table, foreignKey.column)));
    const aiPrimaryKeys = [];
    undeclaredPrimaryKeys.forEach(function (primaryKey) {
        primaryKey.columns.forEach((columnName) => aiPrimaryKeys.push({ table_name: primaryKey.table, column_name: columnName }));
    });
    // describeDatabase groups the columns of a foreign key by its constraint name
    const aiForeignKeys = undeclaredForeignKeys.map((foreignKey) => ({
        constraint_name: aiForeignKeyPrefix + foreignKey.column,
        table_name: foreignKey.table,
        column_name: foreignKey.column,
        referenced_table: foreignKey.referencedTable,
        referenced_column: foreignKey.referencedColumn,
    }));
    const schemaWithProposedKeys = {
        ...schema,
        primaryKeys: schema.primaryKeys.concat(aiPrimaryKeys),
        foreignKeys: schema.foreignKeys.concat(aiForeignKeys),
    };
    // keys detected before the tables without identifier were told apart hold none
    const aiTablesWithoutIdentifier = proposedKeys.tablesWithoutIdentifier || [];
    const undeclaredTablesWithoutIdentifier = aiTablesWithoutIdentifier.filter((tableWithoutIdentifier) => !declaredKeyTables.includes(tableWithoutIdentifier.table));
    const keptProposedKeys = { primaryKeys: undeclaredPrimaryKeys, tablesWithoutIdentifier: undeclaredTablesWithoutIdentifier, foreignKeys: undeclaredForeignKeys };
    const schemaAndProposedKeys = { schema: schemaWithProposedKeys, proposedKeys: keptProposedKeys };
    return schemaAndProposedKeys;
}

// the database with the AI keys beside the declared ones, the tables pointing at each table and the tables without identifier;
// the schema alone when tableInspections is null
function describeKeyedDatabase(database, schema, columnsByTable, tableInspections, proposedKeys) {
    // describeDatabase reads an inspection per table, an empty one gives neither profile nor sample rows
    const describedInspections = tableInspections || {};
    if (!tableInspections) {
        Object.keys(columnsByTable).forEach((tableName) => (describedInspections[tableName] = {}));
    }
    const { schema: schemaWithProposedKeys, proposedKeys: keptProposedKeys } = addProposedKeysToSchema(schema, proposedKeys);
    const referencingTablesByTable = {};
    schemaWithProposedKeys.foreignKeys.forEach(function (keyColumn) {
        if (keyColumn.table_name == keyColumn.referenced_table) {
            return;
        }
        if (!referencingTablesByTable[keyColumn.referenced_table]) {
            referencingTablesByTable[keyColumn.referenced_table] = new Set();
        }
        referencingTablesByTable[keyColumn.referenced_table].add(keyColumn.table_name);
    });
    const referencingLines = Object.entries(referencingTablesByTable).map(([table, referencingTables]) => table + ": " + [...referencingTables].join(", "));
    const withoutIdentifierLines = keptProposedKeys.tablesWithoutIdentifier.map((tableWithoutIdentifier) => tableWithoutIdentifier.table + ": " + tableWithoutIdentifier.reason);
    const keyedDatabaseText =
        describeDatabase(database, schemaWithProposedKeys, columnsByTable, describedInspections) +
        "\n## Tables pointing at each table\n\n" +
        (referencingLines.length > 0 ? referencingLines.join("\n") : "none") +
        "\n\n## Tables where no column identifies the object\n\n" +
        (withoutIdentifierLines.length > 0 ? withoutIdentifierLines.join("\n") : "none") +
        "\n";
    return keyedDatabaseText;
}

// the definition and computed tables the model names, { tableGroups: [{ table, group, reason }] }, one per known table; { error } when the
// model failed: the keys are kept without groups, asked again at the next server start
async function suggestTableGroups(database, schema, columnsByTable, tableInspections, proposedKeys, tellStep) {
    const tableGroupsPrompt = readSemantizerPrompt("definition_and_computed_tables") + "\n\n# Database\n\n" + describeKeyedDatabase(database, schema, columnsByTable, tableInspections, proposedKeys);
    tellStep("Database analysis 4/6: the model groups the " + Object.keys(columnsByTable).length + " tables, about a minute");
    const groupsAnswer = await askJsonAnswer(tableGroupsPrompt, semantizerModelId, semantizerReasoningEffort);
    if (groupsAnswer.error) {
        return { error: groupsAnswer.error };
    }
    const answeredGroups = Array.isArray(groupsAnswer.answer?.tableGroups) ? groupsAnswer.answer.tableGroups : [];
    const tableGroups = [];
    answeredGroups.forEach(function (answeredGroup) {
        const isValidGroup = answeredGroup && Object.hasOwn(columnsByTable, answeredGroup.table) && tableGroupNames.includes(answeredGroup.group);
        const isGroupedAlready = tableGroups.some((tableGroup) => tableGroup.table == answeredGroup?.table);
        if (!isValidGroup || isGroupedAlready) {
            return;
        }
        tableGroups.push({ table: answeredGroup.table, group: answeredGroup.group, reason: String(answeredGroup.reason || "") });
    });
    return { tableGroups: tableGroups };
}

// what the readings of the database could not do, told to the user: the model decided the keys without it
function getReadingWarnings(tableInspections, relationCandidatesError, measuredOverlaps) {
    const readingWarnings = [];
    for (const [tableName, inspection] of Object.entries(tableInspections)) {
        const inspectionError = inspection.sampleError || inspection.profileError;
        if (inspectionError) {
            readingWarnings.push("table " + tableName + " not read: " + inspectionError);
        }
    }
    if (relationCandidatesError) {
        readingWarnings.push("relations between the tables not proposed by the first model: " + relationCandidatesError);
    }
    const failedOverlaps = measuredOverlaps.filter((overlap) => overlap.error);
    failedOverlaps.forEach((overlap) => readingWarnings.push("pair " + overlap.left + " = " + overlap.right + " not measured: " + overlap.error));
    return readingWarnings;
}

// the database, its schema and the samples of its tables, those of earlier runs read from the saved database measures
async function readDatabaseSamples(source, databaseId, userInfo, tellStep) {
    const { database, connection, schema, columnsByTable, columnsByQualifiedName } = await readDatabaseSchema(source, databaseId, userInfo);
    const clientDriver = databaseModel.getClientDriver(database.driver);
    const databaseFolder = database.database.replace(nonNameCharacterRegex, "_");
    const databaseMeasures = await readDatabaseMeasures(databaseFolder);
    tellStep("Database analysis 1/6: reading the samples of " + Object.keys(columnsByTable).length + " tables");
    const tableInspections = await readTableSamples(connection, clientDriver, columnsByTable, databaseMeasures, !connection, neverStopped);
    const databaseSamples = { database, connection, schema, clientDriver, databaseFolder, databaseMeasures, columnsByTable, columnsByQualifiedName, tableInspections };
    return databaseSamples;
}

// the step text of the first reading of the database, whose profiles, relations proposed by the model and measures of the
// pairs run at once
function tellDatabaseReading(databaseReadingProgress, tellStep) {
    const modelText = databaseReadingProgress.isModelProposingRelations ? ", the model proposes relations" : "";
    const tablesText = databaseReadingProgress.profiledTableCount + "/" + databaseReadingProgress.tableCount + " tables profiled";
    const pairsText = databaseReadingProgress.measuredPairCount + "/" + databaseReadingProgress.proposedPairCount + " pairs measured";
    const readingText = "Database analysis 1/6: reading the database, " + tablesText + ", " + pairsText + modelText;
    tellStep(readingText);
}

function followDatabaseReading(progressEvent, databaseReadingProgress, tellStep) {
    if (progressEvent.type == "stepStart" && progressEvent.step != "relationCandidates") {
        return;
    }
    if (progressEvent.step == "relationCandidates") {
        databaseReadingProgress.isModelProposingRelations = true;
    } else if (progressEvent.step == "profiles") {
        databaseReadingProgress.profiledTableCount = progressEvent.done;
    } else if (progressEvent.step == "pairs" && progressEvent.type == "progress") {
        databaseReadingProgress.measuredPairCount = progressEvent.done;
        databaseReadingProgress.proposedPairCount = progressEvent.total;
    }
    tellDatabaseReading(databaseReadingProgress, tellStep);
}

// { keyDecisions, missingDecisionsError } or { error }: what the first answer left out or decided wrongly is
// asked once more, with that answer given back
async function askKeyDecisions(keyPrompt, tablesToDecide, pairsToDecide, columnsByQualifiedName, tellStep) {
    tellStep("Database analysis 2/6: the model decides the identifiers of " + tablesToDecide.length + " tables and " + pairsToDecide.length + " pairs, about a minute");
    const keyAnswer = await askJsonAnswer(keyPrompt, semantizerModelId, semantizerReasoningEffort);
    if (keyAnswer.error) {
        return { error: keyAnswer.error };
    }
    const firstKeyDecisions = readKeyAnswers([keyAnswer.answer]);
    const firstUndecidedTables = readIdentifiers(firstKeyDecisions, tablesToDecide, columnsByQualifiedName).undecidedTables;
    const firstUndecidedPairs = getUndecidedPairs(firstKeyDecisions, pairsToDecide);
    if (firstUndecidedTables.length == 0 && firstUndecidedPairs.length == 0) {
        return { keyDecisions: firstKeyDecisions, missingDecisionsError: null };
    }
    const undecidedPairLines = firstUndecidedPairs.map((pair) => pair.id + " " + pair.left + " = " + pair.right);
    const missingDecisionsPrompt =
        keyPrompt +
        "\n# Decisions your first answer left out\n\nYour first answer: " +
        JSON.stringify(keyAnswer.answer) +
        "\nIt left out, or decided against the rules, the tables and the pairs below. Answer the same JSON with the decisions for these only, every one of them.\nTables: " +
        (firstUndecidedTables.length > 0 ? firstUndecidedTables.join(", ") : "none") +
        "\nPairs:\n" +
        (undecidedPairLines.length > 0 ? undecidedPairLines.join("\n") : "none") +
        "\n";
    tellStep("Database analysis 2/6: asking the model again for " + firstUndecidedTables.length + " tables and " + firstUndecidedPairs.length + " pairs left out");
    const missingAnswer = await askJsonAnswer(missingDecisionsPrompt, semantizerModelId, semantizerReasoningEffort);
    const keyDecisions = readKeyAnswers([keyAnswer.answer, missingAnswer.answer]);
    const missingDecisionsError = missingAnswer.error || null;
    return { keyDecisions, missingDecisionsError };
}

// { semantizer, warnings } or { error }: the readings of the ontology generation, profiles, relation candidates and overlaps, kept in the same
// databaseMeasures.json, then a model reasoning on them, without any ontology: the identifiers first, checked on the rows,
// then the foreign keys referring to them; tellStep(text) tells each step to the pages waiting for the keys
async function detectDatabaseKeys(source, databaseId, userInfo, tellStep) {
    const { database, connection, schema, clientDriver, databaseFolder, databaseMeasures, columnsByTable, columnsByQualifiedName, tableInspections } = await readDatabaseSamples(
        source,
        databaseId,
        userInfo,
        tellStep,
    );
    const databaseReadingProgress = { tableCount: Object.keys(columnsByTable).length, profiledTableCount: 0, measuredPairCount: 0, proposedPairCount: 0, isModelProposingRelations: false };
    const measuredRelationCandidates = await measureRelationCandidates({
        connection: connection,
        clientDriver: clientDriver,
        columnsByTable: columnsByTable,
        columnsByQualifiedName: columnsByQualifiedName,
        tableInspections: tableInspections,
        databaseMeasures: databaseMeasures,
        isSchemaFile: !connection,
        stopSignal: neverStopped,
        sendProgress: (progressEvent) => followDatabaseReading(progressEvent, databaseReadingProgress, tellStep),
        endStep: function (step) {
            if (step == "relationCandidates") {
                databaseReadingProgress.isModelProposingRelations = false;
                tellDatabaseReading(databaseReadingProgress, tellStep);
            }
        },
        preparationStart: Date.now(),
        relationCandidatesPrompt: getRelationCandidatesPrompt(database, schema, columnsByTable, tableInspections),
        givenRelationCandidates: null,
    });
    const warnings = getReadingWarnings(tableInspections, measuredRelationCandidates.relationCandidatesError, measuredRelationCandidates.measuredOverlaps);
    try {
        if (connection) {
            await saveTableInspections(databaseFolder, databaseMeasures, tableInspections);
        }
    } catch (writeError) {
        warnings.push("database measures not saved: " + writeError.message);
    }
    const sharingOverlaps = measuredRelationCandidates.measuredOverlaps.filter((overlap) => overlap.sharedDistinctValues > 0);
    const pairsToDecide = sharingOverlaps.map((overlap, pairIndex) => ({ id: "P" + (pairIndex + 1), left: overlap.left, right: overlap.right }));
    const keyPrompt =
        readSemantizerPrompt("database_keys") +
        "\n\n# Database\n\n" +
        describeDatabase(database, schema, columnsByTable, tableInspections) +
        getColumnMeasuresPromptText(measuredRelationCandidates, !connection, pairsToDecide);
    const declaredKeyTables = schema.primaryKeys.map((keyColumn) => keyColumn.table_name);
    const allTables = Object.keys(columnsByTable);
    const tablesToDecide = allTables.filter((table) => !declaredKeyTables.includes(table));
    const askedKeyDecisions = await askKeyDecisions(keyPrompt, tablesToDecide, pairsToDecide, columnsByQualifiedName, tellStep);
    if (askedKeyDecisions.error) {
        return { error: askedKeyDecisions.error };
    }
    const { keyDecisions, missingDecisionsError } = askedKeyDecisions;
    const identifiers = readIdentifiers(keyDecisions, tablesToDecide, columnsByQualifiedName);
    const repeatedValueChecks = {};
    const repeatTexts = await readRepeatedIdentifiers(connection, clientDriver, identifiers.primaryKeys, columnsByTable, tableInspections, repeatedValueChecks, tellStep);
    if (repeatTexts.length > 0) {
        const repeatTableTexts = repeatTexts.map((repeatText) => repeatText.text);
        const judgementPrompt = readSemantizerPrompt("identifier_repeated_values") + "\n\n# Tables\n\n" + repeatTableTexts.join("\n");
        tellStep("Database analysis 3/6: the model judges the repeated values of " + repeatTexts.length + " identifiers");
        const judgementAnswer = await askJsonAnswer(judgementPrompt, semantizerModelId, semantizerReasoningEffort);
        if (judgementAnswer.error) {
            const judgementError = "repeated identifiers not judged: " + judgementAnswer.error;
            return { error: judgementError };
        }
        const judgedTables = repeatTexts.map((repeatText) => repeatText.table);
        applyRepeatJudgements(identifiers, judgementAnswer.answer, judgedTables, columnsByQualifiedName);
    }
    const { foreignKeys, rejectedPairs, checkRejectedPairs } = readForeignKeys(keyDecisions, pairsToDecide, identifiers.primaryKeys, schema, columnsByQualifiedName, missingDecisionsError);
    const semantizer = getEmptySemantizer();
    semantizer.computed = { rejectedPairs: checkRejectedPairs, repeatedValueChecks: repeatedValueChecks };
    semantizer.aiProposals = {
        model: semantizerModelId,
        detectedAt: new Date().toISOString(),
        primaryKeys: identifiers.primaryKeys,
        tablesWithoutIdentifier: identifiers.tablesWithoutIdentifier,
        foreignKeys: foreignKeys,
        rejectedPairs: rejectedPairs,
    };
    const suggestedGroups = await suggestTableGroups(database, schema, columnsByTable, tableInspections, getSemantizerState(semantizer), tellStep);
    if (suggestedGroups.error) {
        warnings.push("tables not grouped, so no master data proposed: " + suggestedGroups.error);
        return { semantizer, warnings };
    }
    semantizer.aiProposals.tableGroups = suggestedGroups.tableGroups;
    // the keys found so far are saved whatever happens to the master data
    try {
        const masterDataProposal = await generateMasterDataProposals(source, database, connection, schema, columnsByTable, getSemantizerState(semantizer), tellStep);
        if (masterDataProposal.error) {
            warnings.push("master data not proposed: " + masterDataProposal.error);
        } else {
            semantizer.aiProposals.masterData = masterDataProposal;
        }
    } catch (proposalError) {
        warnings.push("master data not proposed: " + describeExecutionError(proposalError));
    }
    return { semantizer, warnings };
}

// the schema with its AI keys, then the tables a first reading set apart, as the proposal prompts read them
function describeDatabaseForProposals(database, schema, columnsByTable, semantizerState) {
    const tableGroupLines = semantizerState.tableGroups.map((tableGroup) => tableGroup.table + ": " + tableGroup.group + ", " + tableGroup.reason);
    const databaseText =
        describeKeyedDatabase(database, schema, columnsByTable, null, semantizerState) +
        "\n## Definition and computed tables\n\n" +
        (tableGroupLines.length > 0 ? tableGroupLines.join("\n") : "none") +
        "\n";
    return databaseText;
}

// a foreign key of several columns is one constraint of its table; the page reads multiplicities by this id too
function getForeignKeyId(tableName, constraintName) {
    const foreignKeyId = tableName + "|" + constraintName;
    return foreignKeyId;
}

// the UML multiplicities of each declared foreign key, by "table|constraint", each written next to the table it counts.
// A row holds one value of the key, so one referenced row at most, none when a key column may be null. A referenced
// row may be named by any number of rows, by one at most when the key is the whole primary key of its table. The keys
// the AI found in the data hold none of these guarantees and get none
function getDeclaredKeyMultiplicities(schema) {
    const keyColumnsByForeignKey = {};
    schema.foreignKeys.forEach(function (keyColumn) {
        const foreignKeyId = getForeignKeyId(keyColumn.table_name, keyColumn.constraint_name);
        keyColumnsByForeignKey[foreignKeyId] = (keyColumnsByForeignKey[foreignKeyId] || []).concat([keyColumn]);
    });
    const multiplicitiesByForeignKey = {};
    Object.entries(keyColumnsByForeignKey).forEach(function ([foreignKeyId, keyColumns]) {
        const table = keyColumns[0].table_name;
        const columnNames = keyColumns.map((keyColumn) => keyColumn.column_name);
        const tableColumns = schema.columns.filter((column) => column.table_name == table && columnNames.includes(column.column_name));
        const isKeyNullable = tableColumns.some((column) => column.is_nullable != "NO");
        const tablePrimaryKeyColumns = schema.primaryKeys.filter((primaryKey) => primaryKey.table_name == table);
        const isWholePrimaryKey = tablePrimaryKeyColumns.length == columnNames.length && tablePrimaryKeyColumns.every((primaryKey) => columnNames.includes(primaryKey.column_name));
        multiplicitiesByForeignKey[foreignKeyId] = { table: isWholePrimaryKey ? "0..1" : "0..*", referencedTable: isKeyNullable ? "0..1" : "1" };
    });
    return multiplicitiesByForeignKey;
}

// { databaseTable, sameCaseTables } of a table name the user or a model writes: the table as the database names it, the
// name as written first, then whatever its case when one table alone has it, as EQUI2 and equi2 are two tables; null
// when none or several have it
function findDatabaseTable(writtenTable, columnsByTable) {
    const databaseTables = Object.keys(columnsByTable);
    const lowerCaseTable = writtenTable.toLowerCase();
    const sameCaseTables = databaseTables.filter((databaseTable) => databaseTable.toLowerCase() == lowerCaseTable);
    const databaseTable = databaseTables.includes(writtenTable) ? writtenTable : sameCaseTables.length == 1 ? sameCaseTables[0] : null;
    return { databaseTable, sameCaseTables };
}

// { tables } as the database names them, or { error } on the first name it does not hold
function readTableNames(tableNames, columnsByTable) {
    const tables = [];
    for (const tableName of Array.isArray(tableNames) ? tableNames : []) {
        const writtenTable = readText(tableName);
        const { databaseTable, sameCaseTables } = findDatabaseTable(writtenTable, columnsByTable);
        if (!databaseTable) {
            return { error: "no table " + JSON.stringify(writtenTable) + " in the database" + (sameCaseTables.length > 1 ? ", write one of " + sameCaseTables.join(", ") : "") };
        }
        if (!tables.includes(databaseTable)) {
            tables.push(databaseTable);
        }
    }
    return { tables };
}

// the tables a model answer names that the database holds, as the database names them; the others left out
function readAnsweredTables(answeredTables, columnsByTable) {
    const existingTables = [];
    for (const answeredTable of Array.isArray(answeredTables) ? answeredTables : []) {
        const { databaseTable } = findDatabaseTable(readText(answeredTable), columnsByTable);
        if (databaseTable && !existingTables.includes(databaseTable)) {
            existingTables.push(databaseTable);
        }
    }
    return existingTables;
}

// { columns } of a table as the database names them, or { error }
function readColumnNames(table, columnNames, columnsByTable) {
    const tableColumns = (columnsByTable[table] || []).map((tableColumn) => tableColumn.column_name);
    const columns = [];
    for (const columnName of Array.isArray(columnNames) ? columnNames : []) {
        const writtenColumn = readText(columnName);
        const lowerCaseColumn = writtenColumn.toLowerCase();
        const databaseColumn = tableColumns.includes(writtenColumn) ? writtenColumn : tableColumns.find((tableColumn) => tableColumn.toLowerCase() == lowerCaseColumn);
        if (!databaseColumn) {
            return { error: "no column " + JSON.stringify(writtenColumn) + " in " + table };
        }
        columns.push(databaseColumn);
    }
    if (columns.length == 0) {
        return { error: "name the columns of " + table };
    }
    return { columns };
}

export {
    aiForeignKeyPrefix,
    addProposedKeysToSchema,
    describeKeyedDatabase,
    describeDatabaseForProposals,
    getForeignKeyId,
    getDeclaredKeyMultiplicities,
    readDatabaseSamples,
    suggestTableGroups,
    detectDatabaseKeys,
    readTableNames,
    readAnsweredTables,
    readColumnNames,
};
