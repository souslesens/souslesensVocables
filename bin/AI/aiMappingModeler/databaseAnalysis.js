import { readFileSync } from "fs";
import { readFile } from "fs/promises";
import { basename, dirname, join } from "path";
import { fileURLToPath } from "url";
import { getSchemaDescription, getRepeatedValueRows } from "../../databases/dbConnector.js";
import { databaseModel } from "../../../model/databases.js";
import SocketManager from "../../socketManager.js";
import { nonNameCharacterRegex, readDatabaseChecks } from "../ontologyFromDb/ontology/ontologyRuns.js";
import { readMappingModelerFile, updateMappingModelerFile } from "../ontologyFromDb/mappings/mappingRuns.js";
import { modelMaxOutputTokens, createMessage, getAnswerText, getCutAnswerError, jsonBlockRegex } from "../ontologyFromDb/ontology/ontologyAnswer.js";
import { describeDatabase, getSampleTexts } from "../ontologyFromDb/databaseDescription.js";
import { indexSchemaColumns, readTableSamples, getLinkCandidatesPrompt, measureLinkCandidates, saveTableInspections, getOverlapsText } from "../ontologyFromDb/databaseReading.js";
import { readSchemaFile } from "../ontologyFromDb/schemaFile.js";
import { generateMasterDataProposals } from "./masterData.js";
import { getEmptySemantizer, hasProposedKeys, getDecidedSemantizer } from "./semantizerView.js";

const currentDirectory = dirname(fileURLToPath(import.meta.url));
// per source, the SQL schema files its mapping reads in place of a database, as data/CSV holds its CSV files
const schemaFileDirectory = join(currentDirectory, "../../../data/schemaFile");
const keyDetectionPromptPath = join(currentDirectory, "prompts/key_detection_from_db.md");
const repeatJudgementPromptPath = join(currentDirectory, "prompts/key_repeat_judgement.md");
const tableGroupsPromptPath = join(currentDirectory, "prompts/table_groups.md");
// the groups the tree shows apart from the main list of tables, named as in table_groups.md
const tableGroupNames = ["definition", "computed"];
const aiForeignKeyPrefix = "found_in_the_data_";
// readSchemaFile reads the plain dumps of Postgres only
const schemaFileDriver = "postgres";
// the analysis reads the database to the end
const neverStopped = new AbortController().signal;
// per identifier whose values repeat, the values held by the most rows and the rows read for each
const repeatedValueLimit = 3;
const repeatedRowLimit = 5;
// OpenRouter id, fixed here as in the suggestions: the page does not choose the model; as good as Claude Opus 5.5 on the
// pazflor keys, for a third of its price
const semantizerModelId = "openai/gpt-6.1-sol";
const semantizerReasoningEffort = "medium";
// the socket channel of the steps, read by socketIoProxy.js
const databaseAnalysisChannel = "aiDatabaseAnalysis";

// per database, its analysis, run once per server start: { isRunning, semantizer, error, clientSocketIds, lastStepText }; the suggestions read its keys
const analysesByDatabaseId = {};

// what the AI proposed and the user decided on the database, written in options.config.databaseSources[databaseId].semantizer;
// null when the mapping was never saved or holds none
async function readSavedSemantizer(source, databaseId) {
    const mapping = await readMappingModelerFile(source);
    const databaseSource = mapping?.options?.config?.databaseSources?.[databaseId];
    const savedSemantizer = databaseSource?.semantizer || null;
    return savedSemantizer;
}

// written whole on the mapping read right before, but for the readings of the tables, written apart by tableReading.js;
// a mapping never saved, or one whose config does not list the database yet, gets nothing; undefined clears the semantizer
function writeMappingSemantizer(source, databaseId, semantizer) {
    const mappingUpdate = updateMappingModelerFile(source, function (mapping) {
        const databaseSource = mapping?.options?.config?.databaseSources?.[databaseId];
        if (!databaseSource) {
            return false;
        }
        const tableReadings = databaseSource.semantizer?.aiProposals?.tableReadings;
        const writtenSemantizer = semantizer ? structuredClone(semantizer) : tableReadings ? getEmptySemantizer() : undefined;
        if (writtenSemantizer && tableReadings) {
            writtenSemantizer.aiProposals.tableReadings = tableReadings;
        }
        databaseSource.semantizer = writtenSemantizer;
        return true;
    });
    return mappingUpdate;
}

// per database, the last change of its semantizer: the next one reads the semantizer once this one is written
const semantizerChangesByDatabaseId = {};

// every change of the semantizer of a database goes through here, one at a time, so that a change never saves over one
// written after its reading. changeSemantizer(semantizer) changes the semantizer in place and returns its result; null or
// { error } leaves the file as it is
function changeMappingSemantizer(source, databaseId, changeSemantizer) {
    // a failed change was told to its caller, the next one still runs
    const previousChange = (semantizerChangesByDatabaseId[databaseId] || Promise.resolve()).catch(function () {});
    const change = previousChange.then(async function () {
        const savedSemantizer = await readSavedSemantizer(source, databaseId);
        // keys found before the mapping listed the database are only in the analysis
        const analysisSemantizer = analysesByDatabaseId[databaseId]?.semantizer || null;
        const semantizer = hasProposedKeys(savedSemantizer) ? savedSemantizer : analysisSemantizer;
        const changeResult = await changeSemantizer(semantizer);
        if (changeResult && !changeResult.error) {
            await writeMappingSemantizer(source, databaseId, semantizer);
        }
        return changeResult;
    });
    semantizerChangesByDatabaseId[databaseId] = change;
    return change;
}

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
    return keyDecisions;
}

// per table declaring no primary key, the first valid decision: one known identifier column, or a table without identifier
// with no column or the several columns identifying its rows together; { primaryKeys, tablesWithoutIdentifier, undecidedTables }
function readIdentifiers(keyDecisions, tablesToDecide, columnsByQualifiedName) {
    const primaryKeys = [];
    const tablesWithoutIdentifier = [];
    const decidedTables = [];
    const isValidDecision = function (answeredTable) {
        const columns = Array.isArray(answeredTable.columns) ? answeredTable.columns : [];
        const areKnownColumns = columns.every((column) => columnsByQualifiedName.has(answeredTable.table + "." + column));
        const isValid = tablesToDecide.includes(answeredTable.table) && !decidedTables.includes(answeredTable.table) && areKnownColumns;
        return isValid;
    };
    keyDecisions.primaryKeys.forEach(function (answeredTable) {
        if (!isValidDecision(answeredTable) || !Array.isArray(answeredTable.columns) || answeredTable.columns.length != 1) {
            return;
        }
        decidedTables.push(answeredTable.table);
        primaryKeys.push({ table: answeredTable.table, columns: answeredTable.columns, reason: String(answeredTable.reason || "") });
    });
    keyDecisions.tablesWithoutIdentifier.forEach(function (answeredTable) {
        const columns = Array.isArray(answeredTable.columns) ? answeredTable.columns : [];
        if (!isValidDecision(answeredTable) || columns.length == 1) {
            return;
        }
        decidedTables.push(answeredTable.table);
        tablesWithoutIdentifier.push({ table: answeredTable.table, columns: columns, reason: String(answeredTable.reason || "") });
    });
    const undecidedTables = tablesToDecide.filter((table) => !decidedTables.includes(table));
    return { primaryKeys, tablesWithoutIdentifier, undecidedTables };
}

function getUndecidedPairs(keyDecisions, pairsToDecide) {
    const validPairDecisions = keyDecisions.pairDecisions.filter((pairDecision) => typeof pairDecision.isForeignKey == "boolean");
    const decidedPairIds = validPairDecisions.map((pairDecision) => pairDecision.pair);
    const undecidedPairs = pairsToDecide.filter((pair) => !decidedPairIds.includes(pair.id));
    return undecidedPairs;
}

// the foreign keys of the first decision of each pair: not declared, one per column, referring to the identifier of its
// table; every pair not kept, undecided ones included, with the reason of the model or of the check, so that a missing
// foreign key can be explained; { foreignKeys, rejectedPairs, checkRejectedPairs }, all as { table, column, referencedTable,
// referencedColumn, reason }: rejectedPairs the model refused, checkRejectedPairs a check refused or the model left out
function readForeignKeys(keyDecisions, pairsToDecide, aiPrimaryKeys, schema, columnsByQualifiedName, missingDecisionsError) {
    const declaredKeyColumns = schema.primaryKeys.map((keyColumn) => keyColumn.table_name + "." + keyColumn.column_name);
    const declaredForeignKeyColumns = schema.foreignKeys.map((keyColumn) => keyColumn.table_name + "." + keyColumn.column_name);
    const aiKeyColumns = aiPrimaryKeys.map((primaryKey) => primaryKey.table + "." + primaryKey.columns[0]);
    const foreignKeys = [];
    const rejectedPairs = [];
    const checkRejectedPairs = [];
    pairsToDecide.forEach(function (pair) {
        const pairDecision = keyDecisions.pairDecisions.find((answeredPair) => answeredPair.pair == pair.id && typeof answeredPair.isForeignKey == "boolean");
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
        } else if (declaredForeignKeyColumns.includes(columnName) || foreignKeys.some((foreignKey) => foreignKey.table + "." + foreignKey.column == columnName)) {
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

// { answer } or { error }: the JSON answer of the model the analysis relies on
async function askKeyModel(prompt) {
    const messageParams = { messages: [{ role: "user", content: prompt }], model: semantizerModelId, maxTokens: modelMaxOutputTokens, reasoningEffort: semantizerReasoningEffort };
    let completion;
    try {
        completion = await createMessage(messageParams, { input_tokens: 0, output_tokens: 0 });
    } catch (callError) {
        return { error: "the model could not be called: " + callError.message };
    }
    const answerText = getAnswerText(completion);
    const cutAnswerError = getCutAnswerError(completion, answerText);
    if (cutAnswerError) {
        return { error: cutAnswerError };
    }
    const readAnswer = readJsonAnswer(answerText);
    return readAnswer;
}

// { answer } or { error }: the JSON object of an answer, in a code fence or not
function readJsonAnswer(answerText) {
    const jsonBlockMatch = answerText.match(jsonBlockRegex);
    try {
        const answer = JSON.parse(jsonBlockMatch ? jsonBlockMatch[1] : answerText);
        return { answer: answer };
    } catch {
        return { error: "the model gave an unreadable answer" };
    }
}

// the rows sharing the most repeated values of each identifier: copies of one row keep it and a read that fails says why,
// both written in repeatedValueChecks by table; rows that differ give a text for the judgement; [{ table, text }]
async function readRepeatedIdentifiers(connection, clientDriver, primaryKeys, columnsByTable, tableInspections, repeatedValueChecks, tellStep) {
    const repeatTexts = [];
    if (!connection) {
        return repeatTexts;
    }
    for (const [primaryKeyIndex, primaryKey] of primaryKeys.entries()) {
        tellStep("AI keys 3/6: checking the repeated values of the identifiers, table " + (primaryKeyIndex + 1) + "/" + primaryKeys.length);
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
        if (judgement.identifierColumn && judgement.identifierColumn != primaryKey.columns[0] && columnsByQualifiedName.has(primaryKey.table + "." + judgement.identifierColumn)) {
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
    const declaredForeignKeyColumns = schema.foreignKeys.map((keyColumn) => keyColumn.table_name + "." + keyColumn.column_name);
    const undeclaredPrimaryKeys = proposedKeys.primaryKeys.filter((primaryKey) => !declaredKeyTables.includes(primaryKey.table));
    const undeclaredForeignKeys = proposedKeys.foreignKeys.filter((foreignKey) => !declaredForeignKeyColumns.includes(foreignKey.table + "." + foreignKey.column));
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

// the database with the AI keys beside the declared ones, the tables pointing at each table and the tables without identifier
function describeKeyedDatabase(database, schema, columnsByTable, tableInspections, proposedKeys) {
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
        describeDatabase(database, schemaWithProposedKeys, columnsByTable, tableInspections) +
        "\n## Tables pointing at each table\n\n" +
        (referencingLines.length > 0 ? referencingLines.join("\n") : "none") +
        "\n\n## Tables where no column identifies the object\n\n" +
        (withoutIdentifierLines.length > 0 ? withoutIdentifierLines.join("\n") : "none") +
        "\n";
    return keyedDatabaseText;
}

// the definition and computed tables the model names, [{ table, group, reason }], one per known table; null when the model
// failed: the keys are kept without groups, asked again at the next server start
async function suggestTableGroups(database, schema, columnsByTable, tableInspections, proposedKeys, tellStep) {
    const tableGroupsPrompt = readFileSync(tableGroupsPromptPath, "utf8") + "\n\n# Database\n\n" + describeKeyedDatabase(database, schema, columnsByTable, tableInspections, proposedKeys);
    tellStep("AI keys 4/6: the model groups the " + Object.keys(columnsByTable).length + " tables, about a minute");
    const groupsAnswer = await askKeyModel(tableGroupsPrompt);
    if (groupsAnswer.error) {
        console.warn("[aiMappingModeler/databaseAnalysis] " + database.database + ": tables not grouped by the AI: " + groupsAnswer.error);
        return null;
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
    return tableGroups;
}

// the database, its connection and its schema, indexed by table; a SQL schema file the mapping names has no connection,
// every reading of the rows is then skipped
async function readDatabaseSchema(source, databaseId, userInfo) {
    // a page may ask the keys of a database without naming a source
    const mapping = source ? await readMappingModelerFile(source) : null;
    const schemaFileName = mapping?.options?.config?.databaseSources?.[databaseId]?.schemaFile;
    let database = { database: databaseId, driver: schemaFileDriver };
    let connection = null;
    let schema = null;
    if (schemaFileName) {
        const schemaFileText = await readFile(join(schemaFileDirectory, basename(source), basename(schemaFileName)), "utf8");
        schema = readSchemaFile(schemaFileText).schema;
    } else {
        database = await databaseModel.getDatabase(databaseId);
        connection = await databaseModel.getUserConnection(userInfo.user, databaseId);
        schema = await getSchemaDescription(connection, database.driver);
    }
    const { columnsByTable, columnsByQualifiedName } = indexSchemaColumns(schema);
    const databaseSchema = { database, connection, schema, columnsByTable, columnsByQualifiedName };
    return databaseSchema;
}

// the database, its schema and the samples of its tables, those of earlier runs read from the saved database checks
async function readDatabaseSamples(source, databaseId, userInfo, tellStep) {
    const { database, connection, schema, columnsByTable, columnsByQualifiedName } = await readDatabaseSchema(source, databaseId, userInfo);
    const clientDriver = databaseModel.getClientDriver(database.driver);
    const databaseFolder = database.database.replace(nonNameCharacterRegex, "_");
    const databaseChecks = await readDatabaseChecks(databaseFolder);
    tellStep("AI keys 1/6: reading the samples of " + Object.keys(columnsByTable).length + " tables");
    const tableInspections = await readTableSamples(connection, clientDriver, columnsByTable, databaseChecks, !connection, neverStopped);
    const databaseSamples = { database, connection, schema, clientDriver, databaseFolder, databaseChecks, columnsByTable, columnsByQualifiedName, tableInspections };
    return databaseSamples;
}

function hasEveryAiStep(semantizer) {
    const isComplete = Boolean(semantizer.aiProposals.tableGroups && semantizer.aiProposals.masterData);
    return isComplete;
}

// the steps a semantizer saved before them misses, null when none of them got an answer: the groups read the samples, the
// master data read the groups
async function completeSavedSemantizer(source, databaseId, userInfo, savedSemantizer, tellStep) {
    const completedSemantizer = structuredClone(savedSemantizer);
    const aiProposals = completedSemantizer.aiProposals;
    let isCompleted = false;
    const databaseReading = aiProposals.tableGroups ? await readDatabaseSchema(source, databaseId, userInfo) : await readDatabaseSamples(source, databaseId, userInfo, tellStep);
    const { database, connection, schema, columnsByTable, tableInspections } = databaseReading;
    if (!aiProposals.tableGroups) {
        const tableGroups = await suggestTableGroups(database, schema, columnsByTable, tableInspections, getDecidedSemantizer(completedSemantizer), tellStep);
        if (!tableGroups) {
            return null;
        }
        aiProposals.tableGroups = tableGroups;
        isCompleted = true;
    }
    const masterDataProposal = await generateMasterDataProposals(source, database, connection, schema, columnsByTable, getDecidedSemantizer(completedSemantizer), tellStep);
    if (masterDataProposal) {
        aiProposals.masterData = masterDataProposal;
        isCompleted = true;
    }
    const completedOrNull = isCompleted ? completedSemantizer : null;
    return completedOrNull;
}

function getAiStepsText(semantizer) {
    const aiProposals = semantizer.aiProposals;
    const tableGroupsText = aiProposals.tableGroups ? aiProposals.tableGroups.length + " definition or computed tables" : "tables not grouped";
    const masterDataText = aiProposals.masterData ? aiProposals.masterData.items.length + " master data" : "master data not proposed";
    const aiStepsText = tableGroupsText + ", " + masterDataText;
    return aiStepsText;
}

// { semantizer } or { error }: the readings of the ontology generation, profiles, link candidates and overlaps, kept in the same
// databaseChecks.json, then a model reasoning on them, without any ontology: the identifiers first, checked on the rows,
// then the foreign keys referring to them; tellStep(text) tells each step to the pages waiting for the keys
async function detectDatabaseKeys(source, databaseId, userInfo, tellStep) {
    const { database, connection, schema, clientDriver, databaseFolder, databaseChecks, columnsByTable, columnsByQualifiedName, tableInspections } = await readDatabaseSamples(
        source,
        databaseId,
        userInfo,
        tellStep,
    );
    const tableCount = Object.keys(columnsByTable).length;
    // the profiles, the links the model proposes and the measures of the pairs run at once
    const readingProgress = { profiledTableCount: 0, measuredPairCount: 0, proposedPairCount: 0, isModelProposingLinks: false };
    const tellReading = function () {
        const modelText = readingProgress.isModelProposingLinks ? ", the model proposes links" : "";
        const tablesText = readingProgress.profiledTableCount + "/" + tableCount + " tables profiled";
        const pairsText = readingProgress.measuredPairCount + "/" + readingProgress.proposedPairCount + " pairs measured";
        const readingText = "AI keys 1/6: reading the database, " + tablesText + ", " + pairsText + modelText;
        tellStep(readingText);
    };
    const tellReadingProgress = function (progressEvent) {
        if (progressEvent.type == "stepStart" && progressEvent.step != "linkCandidates") {
            return;
        }
        if (progressEvent.step == "linkCandidates") {
            readingProgress.isModelProposingLinks = true;
        } else if (progressEvent.step == "profiles") {
            readingProgress.profiledTableCount = progressEvent.done;
        } else if (progressEvent.step == "pairs" && progressEvent.type == "progress") {
            readingProgress.measuredPairCount = progressEvent.done;
            readingProgress.proposedPairCount = progressEvent.total;
        }
        tellReading();
    };
    const endReadingStep = function (step) {
        if (step == "linkCandidates") {
            readingProgress.isModelProposingLinks = false;
            tellReading();
        }
    };
    const measuredLinks = await measureLinkCandidates({
        connection: connection,
        clientDriver: clientDriver,
        columnsByTable: columnsByTable,
        columnsByQualifiedName: columnsByQualifiedName,
        tableInspections: tableInspections,
        databaseChecks: databaseChecks,
        isSchemaFile: !connection,
        stopSignal: neverStopped,
        sendProgress: tellReadingProgress,
        endStep: endReadingStep,
        preparationStart: Date.now(),
        linkCandidatesPrompt: getLinkCandidatesPrompt(database, schema, columnsByTable, tableInspections),
        givenLinkCandidates: null,
    });
    try {
        if (connection) {
            await saveTableInspections(databaseFolder, databaseChecks, tableInspections);
        }
    } catch (writeError) {
        console.warn("[aiMappingModeler/databaseAnalysis] database checks not saved: " + writeError.message);
    }
    const sharingOverlaps = measuredLinks.measuredOverlaps.filter((overlap) => overlap.sharedDistinctValues > 0);
    const pairsToDecide = sharingOverlaps.map((overlap, pairIndex) => ({ id: "P" + (pairIndex + 1), left: overlap.left, right: overlap.right }));
    const keyPrompt =
        readFileSync(keyDetectionPromptPath, "utf8") +
        "\n\n# Database\n\n" +
        describeDatabase(database, schema, columnsByTable, tableInspections) +
        getOverlapsText(measuredLinks, !connection, pairsToDecide);
    const declaredKeyTables = schema.primaryKeys.map((keyColumn) => keyColumn.table_name);
    const allTables = Object.keys(columnsByTable);
    const tablesToDecide = allTables.filter((table) => !declaredKeyTables.includes(table));
    tellStep("AI keys 2/6: the model decides the identifiers of " + tablesToDecide.length + " tables and " + pairsToDecide.length + " pairs, about a minute");
    const keyAnswer = await askKeyModel(keyPrompt);
    if (keyAnswer.error) {
        return { error: keyAnswer.error };
    }
    let keyDecisions = readKeyAnswers([keyAnswer.answer]);
    const firstUndecidedTables = readIdentifiers(keyDecisions, tablesToDecide, columnsByQualifiedName).undecidedTables;
    const firstUndecidedPairs = getUndecidedPairs(keyDecisions, pairsToDecide);
    // what the first answer left out or decided wrongly is asked once more, with that answer given back
    let missingDecisionsError = null;
    if (firstUndecidedTables.length > 0 || firstUndecidedPairs.length > 0) {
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
        tellStep("AI keys 2/6: asking the model again for " + firstUndecidedTables.length + " tables and " + firstUndecidedPairs.length + " pairs left out");
        const missingAnswer = await askKeyModel(missingDecisionsPrompt);
        missingDecisionsError = missingAnswer.error || null;
        keyDecisions = readKeyAnswers([keyAnswer.answer, missingAnswer.answer]);
    }
    const identifiers = readIdentifiers(keyDecisions, tablesToDecide, columnsByQualifiedName);
    const repeatedValueChecks = {};
    const repeatTexts = await readRepeatedIdentifiers(connection, clientDriver, identifiers.primaryKeys, columnsByTable, tableInspections, repeatedValueChecks, tellStep);
    if (repeatTexts.length > 0) {
        const repeatTableTexts = repeatTexts.map((repeatText) => repeatText.text);
        const judgementPrompt = readFileSync(repeatJudgementPromptPath, "utf8") + "\n\n# Tables\n\n" + repeatTableTexts.join("\n");
        tellStep("AI keys 3/6: the model judges the repeated values of " + repeatTexts.length + " identifiers");
        const judgementAnswer = await askKeyModel(judgementPrompt);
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
    const tableGroups = await suggestTableGroups(database, schema, columnsByTable, tableInspections, getDecidedSemantizer(semantizer), tellStep);
    if (!tableGroups) {
        return { semantizer: semantizer };
    }
    semantizer.aiProposals.tableGroups = tableGroups;
    // the keys found so far are saved whatever happens to the master data
    try {
        const masterDataProposal = await generateMasterDataProposals(source, database, connection, schema, columnsByTable, getDecidedSemantizer(semantizer), tellStep);
        if (masterDataProposal) {
            semantizer.aiProposals.masterData = masterDataProposal;
        }
    } catch (proposalError) {
        console.warn("[aiMappingModeler/databaseAnalysis] " + database.database + ": master data not proposed: " + proposalError.message);
    }
    return { semantizer: semantizer };
}

// { semantizer } or { error }: the semantizer a mapping already holds, completed by the steps added after its keys were
// found, otherwise an analysis whose semantizer goes in the mapping
async function findDatabaseKeys(source, databaseId, userInfo, tellStep, analysis) {
    const savedSemantizer = await readSavedSemantizer(source, databaseId);
    const hasSavedKeys = hasProposedKeys(savedSemantizer);
    if (hasSavedKeys && hasEveryAiStep(savedSemantizer)) {
        return { semantizer: savedSemantizer };
    }
    if (hasSavedKeys) {
        // the suggestions read the saved keys while the missing steps run
        analysis.semantizer = savedSemantizer;
        let completedSemantizer = null;
        try {
            completedSemantizer = await completeSavedSemantizer(source, databaseId, userInfo, savedSemantizer, tellStep);
        } catch (completionError) {
            console.warn("[aiMappingModeler/databaseAnalysis] " + databaseId + ": the AI steps after the keys failed: " + completionError.message);
        }
        if (!completedSemantizer) {
            tellStep("Saved AI keys not completed: " + getAiStepsText(savedSemantizer));
            return { semantizer: savedSemantizer };
        }
        tellStep("AI keys 6/6: saving in the mapping");
        // added to the semantizer read again: it holds the decisions taken while the steps ran, and a step proposed again meanwhile
        const completedChange = await changeMappingSemantizer(source, databaseId, function (semantizer) {
            semantizer.aiProposals.tableGroups = semantizer.aiProposals.tableGroups || completedSemantizer.aiProposals.tableGroups;
            semantizer.aiProposals.masterData = semantizer.aiProposals.masterData || completedSemantizer.aiProposals.masterData;
            return { semantizer: semantizer };
        });
        tellStep("Saved AI keys completed: " + getAiStepsText(completedChange.semantizer));
        return completedChange;
    }
    const detected = await detectDatabaseKeys(source, databaseId, userInfo, tellStep);
    if (!detected.semantizer) {
        return detected;
    }
    tellStep("AI keys 6/6: saving in the mapping");
    // null: written here, nothing to write after
    await changeMappingSemantizer(source, databaseId, async function () {
        await writeMappingSemantizer(source, databaseId, detected.semantizer);
        return null;
    });
    const { primaryKeys, tablesWithoutIdentifier, foreignKeys } = detected.semantizer.aiProposals;
    tellStep("AI keys found: " + primaryKeys.length + " PK, " + tablesWithoutIdentifier.length + " tables without identifier, " + foreignKeys.length + " FK, " + getAiStepsText(detected.semantizer));
    return detected;
}

// once per database and server start, whether a page still waits for the keys or not; a failed analysis is not run again
// before the server restarts, its error is told to the pages
function startDatabaseAnalysis(source, databaseId, userInfo) {
    if (analysesByDatabaseId[databaseId]) {
        return;
    }
    // registered before the first await: a page opening meanwhile joins this analysis instead of paying for another one
    const analysis = { isRunning: true, semantizer: null, error: null, clientSocketIds: new Set(), lastStepText: null };
    analysesByDatabaseId[databaseId] = analysis;
    const tellStep = function (stepText) {
        analysis.lastStepText = stepText;
        analysis.clientSocketIds.forEach((clientSocketId) => SocketManager.message(clientSocketId, databaseAnalysisChannel, { databaseId: databaseId, message: stepText }));
    };
    findDatabaseKeys(source, databaseId, userInfo, tellStep, analysis)
        .then(function (foundKeys) {
            analysis.semantizer = foundKeys.semantizer || null;
            analysis.error = foundKeys.error || null;
        })
        .catch(function (analysisError) {
            analysis.error = analysisError.message;
        })
        .finally(function () {
            analysis.isRunning = false;
            if (analysis.error) {
                console.warn("[aiMappingModeler/databaseAnalysis] " + databaseId + ": " + analysis.error);
            }
            // the pages read the keys once, instead of polling
            analysis.clientSocketIds.forEach((clientSocketId) => SocketManager.message(clientSocketId, databaseAnalysisChannel, { databaseId: databaseId, isFinished: true }));
        });
}

// a page joining during a long step, as the call deciding the keys, gets that step at once
function followDatabaseAnalysis(databaseId, clientSocketId) {
    const analysis = analysesByDatabaseId[databaseId];
    if (!analysis || !analysis.isRunning || !clientSocketId || analysis.clientSocketIds.has(clientSocketId)) {
        return;
    }
    analysis.clientSocketIds.add(clientSocketId);
    if (analysis.lastStepText) {
        SocketManager.message(clientSocketId, databaseAnalysisChannel, { databaseId: databaseId, message: analysis.lastStepText });
    }
}

// { status: "done" | "running" | "failed" | "none", semantizer, error }, semantizer as stored, null before its keys; keys
// missing from the mapping of the source, never written for this source or its database, are written in it
async function getDatabaseAnalysis(source, databaseId) {
    let savedSemantizer = null;
    try {
        savedSemantizer = await readSavedSemantizer(source, databaseId);
    } catch (readError) {
        const mappingReadError = "the mapping of " + source + " could not be read: " + readError.message;
        return { status: "failed", semantizer: null, error: mappingReadError };
    }
    if (!hasProposedKeys(savedSemantizer)) {
        savedSemantizer = null;
    }
    if (savedSemantizer && hasEveryAiStep(savedSemantizer)) {
        return { status: "done", semantizer: savedSemantizer };
    }
    const analysis = analysesByDatabaseId[databaseId];
    // saved keys missing a step: it was never asked, or is asked now, or failed
    const savedAnalysis = { status: "done", semantizer: savedSemantizer };
    if (!analysis) {
        const notStartedAnalysis = savedSemantizer ? savedAnalysis : { status: "none", semantizer: null };
        return notStartedAnalysis;
    }
    if (analysis.isRunning) {
        return { status: "running", semantizer: savedSemantizer };
    }
    // the mapping holds the changes made since the analysis ended, its copy does not
    if (savedSemantizer) {
        return savedAnalysis;
    }
    if (analysis.error) {
        return { status: "failed", semantizer: null, error: analysis.error };
    }
    // the analysis ended before the mapping listed the database: its semantizer is written as it is
    const writtenSemantizer = await changeMappingSemantizer(source, databaseId, (semantizer) => semantizer);
    return { status: "done", semantizer: writtenSemantizer };
}

// { error } while the keys are being detected; otherwise the keys and every AI step on them leave the mapping and the
// server, so that the next opening of the database detects them again from scratch; the readings of the tables stay
async function clearDatabaseAnalysis(source, databaseId) {
    const analysis = analysesByDatabaseId[databaseId];
    if (analysis && analysis.isRunning) {
        return { error: "the AI is reading this database, delete when it is done" };
    }
    delete analysesByDatabaseId[databaseId];
    // null: written here, nothing to write after
    await changeMappingSemantizer(source, databaseId, async function () {
        await writeMappingSemantizer(source, databaseId, undefined);
        return null;
    });
    return {};
}

// the decided semantizer the analysis of the database found, null before it ends: its keys do not change after
function getKnownDecidedSemantizer(databaseId) {
    const analysis = analysesByDatabaseId[databaseId];
    const knownDecidedSemantizer = analysis ? getDecidedSemantizer(analysis.semantizer) : null;
    return knownDecidedSemantizer;
}

// the UML multiplicities of each declared foreign key, by "table|constraint", each written next to the table it counts.
// A row holds one value of the key, so one referenced row at most, none when a key column may be null. A referenced
// row may be named by any number of rows, by one at most when the key is the whole primary key of its table. The keys
// the AI found in the data hold none of these guarantees and get none
function getDeclaredKeyMultiplicities(schema) {
    const keyColumnsByForeignKey = {};
    schema.foreignKeys.forEach(function (keyColumn) {
        const foreignKeyId = keyColumn.table_name + "|" + keyColumn.constraint_name;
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

export {
    startDatabaseAnalysis,
    followDatabaseAnalysis,
    getDatabaseAnalysis,
    clearDatabaseAnalysis,
    getKnownDecidedSemantizer,
    addProposedKeysToSchema,
    askKeyModel,
    readJsonAnswer,
    describeKeyedDatabase,
    semantizerModelId,
    readSavedSemantizer,
    writeMappingSemantizer,
    changeMappingSemantizer,
    readDatabaseSchema,
    schemaFileDirectory,
    databaseAnalysisChannel,
    aiForeignKeyPrefix,
    getDeclaredKeyMultiplicities,
};
