import { readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { databaseModel } from "../../../model/databases.js";
import { askKeyModel, readJsonAnswer, describeKeyedDatabase, semantizerModelId, getDatabaseAnalysis, changeMappingSemantizer, readDatabaseSchema } from "./databaseAnalysis.js";
import { getTermIri } from "../ontologyFromDb/mappings/mappingAnswer.js";
import { readClassAnswer } from "./columnClassSuggestion.js";
import { runAgentLoop } from "../ontologyFromDb/revision/revisionAgent.js";
import { getPreparedSource, getNotPreparedError } from "./sourcePreparation.js";
import { readPromptWithSkillRules } from "../skills/skills.js";
import { changeProposalMapping, mappingChangeNames } from "./mappingProposal.js";
import {
    describeClassAnchors,
    readAllowedLinkProperties,
    isLinkOptionAllowed,
    computeLinks,
    getLinksToProposeAgain,
    proposeLinksAgain,
    toStoredLink,
    toStoredLinkOption,
    getLinkIdentityKey,
} from "./linksProposal.js";
import {
    proposalSteps,
    classSteps,
    userIdPrefix,
    classIdPrefixByStep,
    getNextId,
    getIds,
    assignIds,
    assignClassProposalIds,
    getUserId,
    isUserMade,
    isKept,
    getStepItems,
    getDecidedReading,
    getDecidedClassLabel,
    getClassIds,
    getClassLabels,
    getDecidedSemantizer,
} from "./semantizerView.js";

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const masterDataPromptPath = join(currentDirectory, "prompts/master_data_proposal.md");
const coreReferenceDataPromptPath = join(currentDirectory, "prompts/core_reference_data_proposal.md");
const masterDataReadingsPromptPath = join(currentDirectory, "prompts/master_data_readings.md");
const masterDataClassificationPromptPath = join(currentDirectory, "prompts/master_data_classification.md");
const columnClassPromptPath = join(currentDirectory, "prompts/column_class_suggestion.md");
// the rules of a new local class are written once, in section 3 of the column prompt, taken here without their number
const newClassSectionRegex = /^3\. (Otherwise declare a new local class[\s\S]*?)^4\. Answer/m;
const answerHeadingRegex = /^Answer\r?$/m;
const masterDataClassKinds = ["existingClass", "newClass"];
const entryChangeNames = ["add_reading", "undo_decision", "remove_entry", "split_entry"];
// an evidence query is one statement reading the data, whatever the model writes
const readingStatementStartRegex = /^\s*(select|with)\b/i;
const statementSeparatorRegex = /;/;
// models often end a statement with one
const trailingSemicolonRegex = /;\s*$/;
const maxReadings = 3;
const evidenceRowLimit = 20;
// the rows a reading shows as its example: a few, read by a person at a glance
const exampleRowLimit = 3;
// the queries the model runs to test the readings of one class, more cost time, fewer leave a reading untested
const maxReadingQueries = 6;

const runSqlTool = {
    name: "run_sql",
    description: "Run one read-only SELECT on the database the user opened. At most 20 rows come back, the user sees them as a table under the answer.",
    input_schema: {
        type: "object",
        properties: {
            purpose: { type: "string", description: "What the rows show, in one short sentence, written above the table." },
            sql: { type: "string", description: "One SELECT or WITH statement, table names without schema prefix." },
        },
        required: ["purpose", "sql"],
    },
};
const evidenceQueryTimeoutMs = 10000;
const evidenceValueMaxLength = 60;
// the knex client of the databases the evidence queries run on, as databaseModel.getClientDriver names it
const evidenceClientDriver = "pg";

function findByLabel(labelledEntries, label) {
    const lowerCaseLabel = String(label).toLowerCase();
    const labelledEntry = labelledEntries.find((entry) => entry && String(entry.label).toLowerCase() == lowerCaseLabel);
    return labelledEntry;
}

function readText(value) {
    const text = typeof value == "string" ? value.trim() : "";
    return text;
}

// { columns, rows } of at most evidenceRowLimit rows, values as text, or { error }: the query of the model runs in a read-only
// transaction, on the public schema the tables are read in, and is stopped after evidenceQueryTimeoutMs
async function runEvidenceQuery(connection, clientDriver, writtenSql) {
    if (!connection) {
        return { error: "the source is a SQL schema file, it holds no rows to query" };
    }
    if (clientDriver != evidenceClientDriver) {
        return { error: "evidence queries run on Postgres databases only" };
    }
    const sql = writtenSql.replace(trailingSemicolonRegex, "");
    if (!readingStatementStartRegex.test(sql) || statementSeparatorRegex.test(sql)) {
        return { error: "the query is not one SELECT" };
    }
    let queryResult;
    try {
        queryResult = await connection.transaction(async function (transaction) {
            await transaction.raw("set transaction read only");
            await transaction.raw("set local statement_timeout = " + evidenceQueryTimeoutMs);
            await transaction.raw("set local search_path to public");
            // on lines of their own: a comment ending the query of the model cannot swallow the limit
            // rows as arrays: two columns of the same name, as a.name and b.name, keep both values
            const limitedResult = await transaction.raw("select * from (\n" + sql + "\n) as evidence limit " + evidenceRowLimit).options({ rowMode: "array" });
            return limitedResult;
        });
    } catch (queryError) {
        return { error: queryError.message };
    }
    const columns = queryResult.fields.map((field) => field.name);
    const rows = queryResult.rows.map((resultRow) => resultRow.map((value) => String(value ?? "").slice(0, evidenceValueMaxLength)));
    return { columns, rows };
}

function getEvidenceText(evidence) {
    const headerLine = evidence.columns.join(" | ");
    const rowLines = evidence.rows.map((row) => row.join(" | "));
    const evidenceText = "Purpose: " + evidence.purpose + "\nQuery: " + evidence.sql + "\nResult:\n" + headerLine + "\n" + rowLines.join("\n");
    return evidenceText;
}

// the one reading of a master data whose data leave nothing open: its class keeps its label and definition
function getDefaultReading(masterDataEntry) {
    const defaultReading = { label: "", rowIs: "", inData: "", askBusiness: "", definition: masterDataEntry.definition, classKey: masterDataEntry.label };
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
function readReadings(answeredEntry, masterDataEntry) {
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
            classKey: masterDataEntry.label,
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
        readFileSync(masterDataReadingsPromptPath, "utf8").split("{maxReadingQueries}").join(String(maxReadingQueries)) +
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
    const runSql = async function (toolInput) {
        if (queries.length >= maxReadingQueries) {
            return { error: "no query left: answer now" };
        }
        const queryResult = await runEvidenceQuery(connection, clientDriver, String(toolInput.sql || ""));
        if (queryResult.error) {
            return queryResult;
        }
        queries.push({ purpose: readText(toolInput.purpose), columns: queryResult.columns, rows: queryResult.rows });
        const numberedResult = { queryNumber: queries.length, columns: queryResult.columns, rows: queryResult.rows };
        return numberedResult;
    };
    let answerText = null;
    try {
        answerText = await runAgentLoop({
            system: system,
            conversation: [{ role: "user", content: "Test the readings of " + proposalItem.label + " in the data, then answer." }],
            tools: [runSqlTool],
            toolFunctionsByName: { run_sql: runSql },
            getToolOutcome: () => null,
            usage: { input_tokens: 0, output_tokens: 0 },
            sendProgress: () => null,
            isRequestClosed: () => false,
            model: semantizerModelId,
        });
    } catch (loopError) {
        console.warn("[aiMappingModeler/masterData] readings of " + proposalItem.label + " not tested by the AI: " + loopError.message);
    }
    const readAnswer = answerText ? readJsonAnswer(answerText) : { error: "no answer" };
    if (readAnswer.error) {
        console.warn("[aiMappingModeler/masterData] readings of " + proposalItem.label + " not read: " + readAnswer.error);
    }
    const testedEntry = { answer: readAnswer.answer || null, queries: queries };
    return testedEntry;
}

// the upper ontology defining a class, the first checked ontology holding it; null for a class none of them holds
function getClassSource(classIri, preparedSource) {
    const classSource = preparedSource.checkedOntologies.find((ontology) => preparedSource.ontologyModels[ontology]?.classes?.[classIri]);
    return classSource || null;
}

// { classification } or { error }, read as the column suggestions read a class: { classKind: "existingClass", classId,
// classLabel, classSource } or { classKind: "newClass", classLabel, parentOptions: [{ parentId, parentLabel, parentSource,
// definition, probability, impact }] }; a class the answer itself declares is read as a class of the source
function readClassClassification(answeredEntry, preparedSource, declaredClasses, source) {
    if (!masterDataClassKinds.includes(answeredEntry.classKind)) {
        return { error: "unknown classKind " + JSON.stringify(answeredEntry.classKind) };
    }
    const classAnswer = readClassAnswer(
        { columnKind: answeredEntry.classKind, class: answeredEntry.class, label: answeredEntry.newLabel, parents: answeredEntry.parents },
        preparedSource,
        [],
        declaredClasses,
    );
    if (classAnswer.error) {
        return { error: classAnswer.error };
    }
    const suggestion = classAnswer.suggestion;
    // a new class labelled as an imported one is read as that imported class
    if (suggestion.columnKind == "existingClass") {
        const existingClassification = {
            classKind: "existingClass",
            classId: suggestion.classId,
            classLabel: suggestion.label,
            classSource: getClassSource(suggestion.classId, preparedSource) || source,
        };
        return { classification: existingClassification };
    }
    const parentOptions = suggestion.parentOptions.map((parentOption) => ({ ...parentOption, parentSource: getClassSource(parentOption.parentId, preparedSource) || source }));
    const newClassification = { classKind: "newClass", classLabel: suggestion.label, parentOptions: parentOptions };
    const split = readSplit(answeredEntry.split, preparedSource, source, declaredClasses);
    if (split) {
        newClassification.split = split;
    }
    return { classification: newClassification };
}

// { newLabel, definition, reason, parentOption } of the second class the answer proposes over the same rows, when two
// readings hold at once under disjoint superclasses; null when none is proposed or its superclass is not written
function readSplit(answeredSplit, preparedSource, source, declaredClasses) {
    const newLabel = readText(answeredSplit?.newLabel);
    if (!newLabel) {
        return null;
    }
    const certainProbability = 100;
    const splitParentAnswer = { class: answeredSplit.class, definition: answeredSplit.definition, probability: certainProbability, impact: answeredSplit.impact };
    const splitClassification = readClassClassification({ classKind: "newClass", newLabel: newLabel, parents: [splitParentAnswer] }, preparedSource, declaredClasses, source);
    if (splitClassification.error || splitClassification.classification.classKind != "newClass") {
        return null;
    }
    const splitParent = splitClassification.classification.parentOptions[0];
    const split = { newLabel: newLabel, definition: readText(answeredSplit.definition), reason: readText(answeredSplit.reason), parentOption: splitParent };
    return split;
}

// { classificationByLabel, refusalByLabel } of the labels still to classify, read in one answer of the model
function readClassClassifications(labelsToClassify, answer, preparedSource, source, declaredClasses) {
    const answeredEntries = Array.isArray(answer?.classes) ? answer.classes : [];
    const classificationByLabel = {};
    const refusalByLabel = {};
    labelsToClassify.forEach(function (label) {
        const answeredEntry = findByLabel(answeredEntries, label);
        if (!answeredEntry) {
            refusalByLabel[label] = "no classification given";
            return;
        }
        const readClassification = readClassClassification(answeredEntry, preparedSource, declaredClasses, source);
        if (readClassification.error) {
            refusalByLabel[label] = readClassification.error;
            return;
        }
        classificationByLabel[label] = readClassification.classification;
    });
    return { classificationByLabel, refusalByLabel };
}

// the new local classes one answer declares: another entry may take one as its superclass
function getDeclaredClasses(answer) {
    const answeredEntries = Array.isArray(answer?.classes) ? answer.classes : [];
    const declaredClasses = [];
    answeredEntries.forEach(function (answeredEntry) {
        const newLabel = readText(answeredEntry?.newLabel);
        if (answeredEntry?.classKind != "newClass" || !newLabel || findByLabel(declaredClasses, newLabel)) {
            return;
        }
        declaredClasses.push({ id: newLabel, label: newLabel });
    });
    return declaredClasses;
}

// { classificationByLabel } of the class of each reading of the entries under the upper ontologies of the source, keyed by
// classKey, or { error }; decidedClasses [{ label, definition }] are local classes a class may take as superclass; a label
// the model could not classify after a second turn gets { classKind: "unclassified", reason }
async function classifyClasses(source, domain, stepItems, decidedClasses, preparedSource, tellStep) {
    const newClassRulesMatch = readFileSync(columnClassPromptPath, "utf8").match(newClassSectionRegex);
    if (!newClassRulesMatch) {
        return { error: "the rules of a new local class are missing from column_class_suggestion.md" };
    }
    const classificationPromptText = readFileSync(masterDataClassificationPromptPath, "utf8").replace("{newClassRules}", newClassRulesMatch[1]);
    // the answer section is moved after the ontologies and the classes, which would stand between it and the question
    const answerSectionStart = classificationPromptText.search(answerHeadingRegex);
    if (answerSectionStart == -1) {
        return { error: "the Answer section is missing from master_data_classification.md" };
    }
    const classesToClassify = stepItems.map(function (proposalItem) {
        const readingTexts = proposalItem.readings.map(function (reading) {
            const rowText = reading.rowIs ? " a row is " + reading.rowIs : "";
            const dataText = reading.inData ? " In the data: " + reading.inData : "";
            const readingText = "\n  - reading " + reading.label + ":" + rowText + dataText;
            return readingText;
        });
        const readingsText = proposalItem.readings.length > 1 ? readingTexts.join("") : "";
        return { label: proposalItem.readings[0].classKey, definition: proposalItem.definition + readingsText };
    });
    const classLines = classesToClassify.map((classToClassify) => "- " + classToClassify.label + ": " + classToClassify.definition);
    const decidedClassLines = decidedClasses.map((decidedClass) => "- " + decidedClass.label + ": " + decidedClass.definition);
    const decidedClassesText = decidedClassLines.length > 0 ? "\n\n# Classes already decided\n\n" + decidedClassLines.join("\n") : "";
    const classificationPrompt =
        classificationPromptText.slice(0, answerSectionStart) +
        "\n# Upper ontologies, most specific first\n" +
        preparedSource.specificFirstClassesText +
        "\n\n# Domain\n\n" +
        domain +
        "\n\n# Classes\n\n" +
        classLines.join("\n") +
        decidedClassesText +
        "\n\n" +
        classificationPromptText.slice(answerSectionStart);
    tellStep("the model classifies " + classesToClassify.length + " classes under the upper ontologies, about a minute");
    const classificationAnswer = await askKeyModel(classificationPrompt);
    if (classificationAnswer.error) {
        return { error: classificationAnswer.error };
    }
    const allLabels = classesToClassify.map((classToClassify) => classToClassify.label);
    const decidedLocalClasses = decidedClasses.map((decidedClass) => ({ id: decidedClass.label, label: decidedClass.label }));
    const declaredClasses = decidedLocalClasses.concat(getDeclaredClasses(classificationAnswer.answer));
    const firstReading = readClassClassifications(allLabels, classificationAnswer.answer, preparedSource, source, declaredClasses);
    const refusedLabels = Object.keys(firstReading.refusalByLabel);
    let correctedReading = { classificationByLabel: {}, refusalByLabel: firstReading.refusalByLabel };
    if (refusedLabels.length > 0) {
        const refusalTexts = refusedLabels.map((label) => label + ": " + firstReading.refusalByLabel[label]);
        const correctionPrompt =
            classificationPrompt +
            "\n# Your first answer\n\n" +
            JSON.stringify(classificationAnswer.answer) +
            "\nThese entries were refused: " +
            refusalTexts.join("; ") +
            ". Answer the same JSON for these classes only, each class written exactly as the upper ontologies write it.\n";
        tellStep("asking the model again for " + refusedLabels.length + " classes not classified");
        const correctionAnswer = await askKeyModel(correctionPrompt);
        if (!correctionAnswer.error) {
            const correctionDeclaredClasses = declaredClasses.concat(getDeclaredClasses(correctionAnswer.answer));
            correctedReading = readClassClassifications(refusedLabels, correctionAnswer.answer, preparedSource, source, correctionDeclaredClasses);
        }
    }
    const classificationByLabel = { ...firstReading.classificationByLabel, ...correctedReading.classificationByLabel };
    const lastRefusals = Object.entries(correctedReading.refusalByLabel);
    lastRefusals.forEach(([label, refusal]) => (classificationByLabel[label] = { classKind: "unclassified", reason: refusal }));
    return { classificationByLabel };
}

// the schema with its AI keys, then the tables a first reading set apart, as the proposal prompts read them
function describeDatabaseForProposals(database, schema, columnsByTable, decidedSemantizer) {
    // describeDatabase reads an inspection per table, an empty one gives neither profile nor sample rows
    const schemaOnlyInspections = {};
    Object.keys(columnsByTable).forEach((tableName) => (schemaOnlyInspections[tableName] = {}));
    const tableGroupLines = decidedSemantizer.tableGroups.map((tableGroup) => tableGroup.table + ": " + tableGroup.group + ", " + tableGroup.reason);
    const databaseText =
        describeKeyedDatabase(database, schema, columnsByTable, schemaOnlyInspections, decidedSemantizer) +
        "\n## Definition and computed tables\n\n" +
        (tableGroupLines.length > 0 ? tableGroupLines.join("\n") : "none") +
        "\n";
    return databaseText;
}

// the entries the model answered, one per label, with the data of their evidence query read
// the tables of an entry are those the model named that exist, exactly as the description names them
async function readProposedItems(answeredEntries, connection, clientDriver, columnsByTable, tellStep) {
    const stepItems = [];
    for (const answeredEntry of answeredEntries) {
        if (!answeredEntry || !readText(answeredEntry.label) || findByLabel(stepItems, answeredEntry.label)) {
            continue;
        }
        const answeredTables = Array.isArray(answeredEntry.tables) ? answeredEntry.tables : [];
        const trimmedTables = answeredTables.map(readText);
        const tables = trimmedTables.filter((tableName) => Object.hasOwn(columnsByTable, tableName));
        const proposalItem = { label: readText(answeredEntry.label), definition: readText(answeredEntry.definition), reason: readText(answeredEntry.reason), tables: tables };
        // a core reference data names the master data it is about
        if (answeredEntry.aboutMasterData) {
            proposalItem.aboutMasterData = readText(answeredEntry.aboutMasterData);
        }
        const evidenceSql = readText(answeredEntry.evidenceQuery?.sql);
        if (evidenceSql) {
            tellStep("reading the data showing what a row of " + proposalItem.label + " denotes");
            const evidenceResult = await runEvidenceQuery(connection, clientDriver, evidenceSql);
            proposalItem.evidence = { purpose: readText(answeredEntry.evidenceQuery.purpose), sql: evidenceSql, ...evidenceResult };
        }
        stepItems.push(proposalItem);
    }
    return stepItems;
}

// { domain, items: [{ id, label, definition, reason, evidence, readings }], classificationByClass, model, proposedAt }, as
// aiProposals.masterData stores it: the master data proposed from the schema and the AI keys of decidedSemantizer, the data
// read by their evidence queries, the readings of what a row denotes laid out from those data, then the class of each
// reading classified under the upper ontologies, keyed by classKey. null when the ontologies are not prepared or a model
// failed, asked again at the next server start
async function generateMasterDataProposals(source, database, connection, schema, columnsByTable, decidedSemantizer, tellStep) {
    // checked first: the proposal alone would be thrown away
    const preparedSource = await getPreparedSource(source);
    if (!preparedSource) {
        console.warn("[aiMappingModeler/masterData] " + database.database + ": master data not proposed: " + getNotPreparedError(source));
        return null;
    }
    const proposalPrompt = readPromptWithSkillRules(masterDataPromptPath);
    if (proposalPrompt.error) {
        console.warn("[aiMappingModeler/masterData] " + database.database + ": master data not proposed: " + proposalPrompt.error);
        return null;
    }
    const tellProposalStep = (stepText) => tellStep("AI keys 5/6: " + stepText);
    const masterDataPrompt = proposalPrompt.prompt + "\n\n# Database\n\n" + describeDatabaseForProposals(database, schema, columnsByTable, decidedSemantizer);
    tellProposalStep("the model proposes the master data of the domain, about a minute");
    const masterDataAnswer = await askKeyModel(masterDataPrompt);
    if (masterDataAnswer.error) {
        console.warn("[aiMappingModeler/masterData] " + database.database + ": master data not proposed by the AI: " + masterDataAnswer.error);
        return null;
    }
    const answer = masterDataAnswer.answer || {};
    const answeredMasterData = Array.isArray(answer.masterData) ? answer.masterData : [];
    const masterData = await readProposedItems(answeredMasterData, connection, databaseModel.getClientDriver(database.driver), columnsByTable, tellProposalStep);
    const masterDataProposal = { domain: readText(answer.domain), items: masterData, classificationByClass: {}, model: semantizerModelId, proposedAt: new Date().toISOString() };
    if (masterData.length == 0) {
        return masterDataProposal;
    }
    await layOutReadings(masterData, masterDataProposal.domain, connection, databaseModel.getClientDriver(database.driver), tellProposalStep);
    const classified = await classifyClasses(source, masterDataProposal.domain, masterData, [], preparedSource, tellProposalStep);
    if (classified.error) {
        console.warn("[aiMappingModeler/masterData] " + database.database + ": master data not classified by the AI: " + classified.error);
        return null;
    }
    masterDataProposal.classificationByClass = classified.classificationByLabel;
    assignClassProposalIds("masterData", masterDataProposal, null);
    return masterDataProposal;
}

// the text of what an entry may still be: each reading with its class and every superclass option, the next steps keep
// them all as alternatives
function describeUndecidedEntry(stepView, masterDataEntry) {
    const readings = masterDataEntry.readings || [getDefaultReading(masterDataEntry)];
    const readingClassKeys = readings.map((reading) => reading.classKey);
    const classKeys = [...new Set(readingClassKeys)];
    const classTexts = classKeys.map(function (classKey) {
        const classification = stepView.classificationByClass?.[classKey] || masterDataEntry.classification || { classKind: "unclassified" };
        let classText = "not classified";
        if (classification.classKind == "existingClass") {
            classText = "the upper class " + classification.classLabel;
        } else if (classification.classKind == "newClass") {
            const optionTexts = classification.parentOptions.map((parentOption) => parentOption.parentLabel + " " + parentOption.probability + "%");
            classText = "class " + classification.classLabel + (optionTexts.length > 0 ? ", subClassOf one of " + optionTexts.join(", ") : "");
        }
        // the rows each class reads: all of them when the readings share the class
        const classReadings = readings.filter((reading) => reading.classKey == classKey && reading.rowIs);
        const rowTexts = classReadings.map((reading) => reading.rowIs);
        const rowsText = rowTexts.length > 0 ? " (a row is " + rowTexts.join(" Or ") + ")" : "";
        return classText + rowsText;
    });
    const undecidedLine = "- " + masterDataEntry.label + ": not decided yet, " + classTexts.join("; or ") + ". " + (masterDataEntry.definition || readings[0].definition || "");
    return undecidedLine;
}

// { decidedLines, decidedClasses, changeLogLines } of the entries of a step: one line per entry, an undecided one with
// its alternatives, and the local classes a class may take as superclass
function describeDecidedMasterData(stepView) {
    const decidedLines = [];
    const decidedClasses = [];
    getStepItems(stepView).forEach(function (masterDataEntry) {
        // left open by the user: the links settle its superclass
        if (!masterDataEntry.decision || masterDataEntry.decision.isLeftToLinks) {
            decidedLines.push(describeUndecidedEntry(stepView, masterDataEntry));
            return;
        }
        const readings = masterDataEntry.readings || [getDefaultReading(masterDataEntry)];
        const reading = getDecidedReading(masterDataEntry) || readings[0];
        const classification = stepView.classificationByClass?.[reading.classKey] || masterDataEntry.classification || { classKind: "unclassified" };
        // the meaning of the class: the reading picked on an older proposal, else the definition under the superclass chosen
        const isClassPerReading = hasClassPerReading(readings);
        let definition = isClassPerReading ? reading.definition : masterDataEntry.definition || reading.definition;
        // a decided entry while unclassified has no class yet
        let classText = "not classified";
        if (classification.classKind == "existingClass") {
            classText = "the upper class " + classification.classLabel;
        } else if (classification.classKind == "newClass") {
            const chosenParent = findParentOption(classification.parentOptions, masterDataEntry.decision.superClassId);
            classText = "class " + classification.classLabel + (chosenParent ? ", subClassOf " + chosenParent.parentLabel : "");
            if (chosenParent && !isClassPerReading) {
                definition = chosenParent.definition;
            }
            decidedClasses.push({ label: classification.classLabel, definition: definition });
        }
        const rowText = isClassPerReading && reading.rowIs ? " A row is " + reading.rowIs : "";
        decidedLines.push("- " + masterDataEntry.label + ": " + classText + ". " + definition + rowText);
    });
    (stepView.localClasses || []).forEach(function (localClass) {
        decidedClasses.push({ label: localClass.label, definition: localClass.definition });
        decidedLines.push("- local class " + localClass.label + ", subClassOf " + localClass.superClassLabel + ". " + localClass.definition);
    });
    // why the user took each decision, as the change log keeps it: the request, the rationale and the data read
    const changeLogLines = (stepView.changeLog || []).map(function (logLine) {
        const requestText = logLine.userRequest ? " The user asked: " + JSON.stringify(logLine.userRequest) + "." : "";
        const rationaleText = logLine.rationale ? " " + logLine.rationale : "";
        const queryTexts = logLine.queries.map(getEvidenceText);
        const queriesText = queryTexts.length > 0 ? "\n" + queryTexts.join("\n") : "";
        const changeLogLine = "- " + logLine.summary + "." + requestText + rationaleText + queriesText;
        return changeLogLine;
    });
    return { decidedLines, decidedClasses, changeLogLines };
}

// the step function of one phase of the proposals of steps 2 and 3, out of its phases: the model answer, the data read, the
// readings, the classes; the page draws its progress bar from "phase/phases"
const proposalPhaseCount = 4;
function getProposalPhaseStep(tellStep, phaseNumber, phaseCount = proposalPhaseCount) {
    const tellPhaseStep = (stepText) => tellStep(phaseNumber + "/" + phaseCount + " " + stepText);
    return tellPhaseStep;
}

// { decidedSemantizer, droppedLinksText } or { error }: step 2 of the workflow, run once every master data is decided; the
// core reference data around the decided master data, proposed from the schema, read and classified as the master data are,
// written in the mapping in place of those proposed before, with their decisions
async function generateCoreReferenceDataProposals(source, databaseId, userInfo, tellStep) {
    const decidedSemantizer = getDecidedSemantizer((await getDatabaseAnalysis(source, databaseId)).semantizer);
    const masterDataView = decidedSemantizer?.masterData;
    if (!masterDataView) {
        return { error: "the master data of this database are not proposed" };
    }
    const decidedMasterData = describeDecidedMasterData(masterDataView);
    const preparedSource = await getPreparedSource(source);
    if (!preparedSource) {
        return { error: getNotPreparedError(source) };
    }
    const { database, connection, schema, columnsByTable } = await readDatabaseSchema(source, databaseId, userInfo);
    const coreReferenceDataPrompt =
        readFileSync(coreReferenceDataPromptPath, "utf8") +
        "\n\n# Domain\n\n" +
        masterDataView.domain +
        "\n\n# Master data\n\n" +
        decidedMasterData.decidedLines.join("\n") +
        "\n\n# Why the user decided them\n\n" +
        (decidedMasterData.changeLogLines.length > 0 ? decidedMasterData.changeLogLines.join("\n") : "decided on the cards, no discussion") +
        "\n\n# Database\n\n" +
        describeDatabaseForProposals(database, schema, columnsByTable, decidedSemantizer);
    getProposalPhaseStep(tellStep, 1)("the model proposes the core reference data around the master data, about a minute");
    const coreReferenceDataAnswer = await askKeyModel(coreReferenceDataPrompt);
    if (coreReferenceDataAnswer.error) {
        return { error: coreReferenceDataAnswer.error };
    }
    const answeredClasses = Array.isArray(coreReferenceDataAnswer.answer?.coreReferenceData) ? coreReferenceDataAnswer.answer.coreReferenceData : [];
    const coreReferenceData = await readProposedItems(answeredClasses, connection, databaseModel.getClientDriver(database.driver), columnsByTable, getProposalPhaseStep(tellStep, 2));
    const coreReferenceDataProposal = { items: coreReferenceData, classificationByClass: {}, model: semantizerModelId, proposedAt: new Date().toISOString() };
    if (coreReferenceData.length > 0) {
        await layOutReadings(coreReferenceData, masterDataView.domain, connection, databaseModel.getClientDriver(database.driver), getProposalPhaseStep(tellStep, 3));
        const classified = await classifyClasses(source, masterDataView.domain, coreReferenceData, decidedMasterData.decidedClasses, preparedSource, getProposalPhaseStep(tellStep, 4));
        if (classified.error) {
            return { error: classified.error };
        }
        coreReferenceDataProposal.classificationByClass = classified.classificationByLabel;
    }
    const proposedAgain = await saveStepProposedAgain(source, databaseId, "coreReferenceData", coreReferenceDataProposal, schema);
    return proposedAgain;
}

// { decidedSemantizer, droppedLinksText }: the proposal of a step written in place of the one before, read again right
// before so that the decisions taken while the model worked are kept; the decisions of the proposal replaced go with it,
// the user additions stay. computedFacts, by their key in computed, are what the code read for the proposal
async function saveStepProposedAgain(source, databaseId, step, stepProposal, schema, computedFacts) {
    const savedStep = await changeMappingSemantizer(source, databaseId, function (savedSemantizer) {
        if (!savedSemantizer) {
            return { error: "the keys of this database were deleted while the model worked" };
        }
        Object.entries(computedFacts || {}).forEach(([factKey, fact]) => (savedSemantizer.computed[factKey] = fact));
        const decidedBefore = getDecidedSemantizer(savedSemantizer);
        if (step in classIdPrefixByStep) {
            assignClassProposalIds(step, stepProposal, savedSemantizer.aiProposals[step]);
        }
        if (step == "links") {
            assignIds(stepProposal.items, "l", getIds(savedSemantizer.aiProposals.links?.items));
        }
        savedSemantizer.aiProposals[step] = stepProposal;
        const droppedLinksText = carryStepProposedAgain(savedSemantizer, step, schema, decidedBefore);
        return { decidedSemantizer: getDecidedSemantizer(savedSemantizer), droppedLinksText };
    });
    return savedStep;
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

// { parentOption } of a class of the upper ontologies, or of a local class added by the chat, or { error }: a superclass
// the chat proposes must exist in one of them; a local class is identified by its label, as the classification identifies
// the classes it declares
function getParentOption(preparedSource, stepView, source, optionInput) {
    const superClass = readText(optionInput.superClassIri);
    const localClass = findByLabel(stepView.localClasses || [], superClass);
    const parentSource = localClass ? source : getClassSource(superClass, preparedSource);
    if (!parentSource) {
        return { error: JSON.stringify(superClass) + " is neither a class of the upper ontologies nor a local class added with add_local_class, search the upper ontologies for its IRI" };
    }
    const parentLabel = localClass ? localClass.label : preparedSource.ontologyModels[parentSource].classes[superClass].label;
    const parentOption = {
        parentId: localClass ? localClass.label : superClass,
        parentLabel: parentLabel,
        parentSource: parentSource,
        definition: readText(optionInput.definition),
        probability: Number(optionInput.probability) || 0,
        impact: readText(optionInput.impact),
    };
    return { parentOption };
}

// a list of userAdditions, made on its first item
function getUserAdditionList(semantizer, listName) {
    if (!semantizer.userAdditions[listName]) {
        semantizer.userAdditions[listName] = [];
    }
    return semantizer.userAdditions[listName];
}

// a class the user adds to a step, after those of the AI, with the next id of his classes of the step
function addUserEntry(semantizer, step, userEntry) {
    const userEntries = getUserAdditionList(semantizer, step);
    userEntry.id = getNextId(userIdPrefix + classIdPrefixByStep[step], getIds(userEntries));
    userEntries.push(userEntry);
}

// { summary } or { error }: a local class of the ontology the user needs between an upper class and the entries, as a
// client above the reseller and the individual customer; its own superclass is an upper class or another local class
function addLocalClass(preparedSource, semantizer, step, stepView, source, changeInput) {
    const label = readText(changeInput.newLabel);
    if (!label) {
        return { error: "a local class needs a label" };
    }
    if (findByLabel(stepView.localClasses, label)) {
        return { error: label + " is already a local class" };
    }
    const parent = getParentOption(preparedSource, stepView, source, changeInput);
    if (parent.error) {
        return { error: parent.error };
    }
    const localClasses = getUserAdditionList(semantizer, "localClasses");
    const { parentId, parentLabel, parentSource } = parent.parentOption;
    localClasses.push({
        id: getNextId(userIdPrefix + "c", getIds(localClasses)),
        step: step,
        label: label,
        definition: readText(changeInput.definition),
        superClassId: parentId,
        superClassLabel: parentLabel,
        superClassSource: parentSource,
    });
    const summary = "local class " + label + " added, subClassOf " + parentLabel;
    return { summary, entryLabel: label };
}

function findParentOption(parentOptions, superClass) {
    const lowerCaseSuperClass = String(superClass).toLowerCase();
    const parentOption = parentOptions.find((option) => option.parentId == superClass || String(option.parentLabel).toLowerCase() == lowerCaseSuperClass);
    return parentOption;
}

// the item of the AI or the user addition a view entry or link comes from, as stored
function findStoredItem(proposedItems, userItems, viewItem) {
    const storedItems = viewItem.isUserAddition ? userItems || [] : proposedItems;
    const storedItem = storedItems.find((candidateItem) => candidateItem.id == viewItem.id);
    return storedItem;
}

// the decision of an item of the AI, made on its first change
function getItemDecision(proposedItem) {
    if (!proposedItem.decision) {
        proposedItem.decision = {};
    }
    return proposedItem.decision;
}

// the edits of the user on one class of an entry of the AI, keyed by classKey as an entry may have a class per reading
function getClassEdit(proposedItem, classKey) {
    const decision = getItemDecision(proposedItem);
    if (!decision.classEdits) {
        decision.classEdits = {};
    }
    if (!decision.classEdits[classKey]) {
        decision.classEdits[classKey] = {};
    }
    return decision.classEdits[classKey];
}

// what the user chose for an entry or a link: on an item of the AI with its status, replaced when what is chosen is his
function setChoice(storedItem, isUserAddition, retained, isUserChoice) {
    if (isUserAddition) {
        storedItem.decision = { retained: retained };
        return;
    }
    const decision = getItemDecision(storedItem);
    decision.status = isUserChoice ? "replaced" : "retained";
    decision.retained = retained;
}

function clearChoice(storedItem, isUserAddition) {
    if (isUserAddition) {
        storedItem.decision = { retained: null };
        return;
    }
    if (!storedItem.decision) {
        return;
    }
    delete storedItem.decision.status;
    delete storedItem.decision.retained;
    // no decision left is a pending item, as one never decided
    if (Object.keys(storedItem.decision).length == 0) {
        delete storedItem.decision;
    }
}

// the reading added with a class of its own, else the entry: what holds that class in an entry of the user
function getUserClassHolder(storedEntry, classKey) {
    const readingWithOwnClass = storedEntry.readings.find((reading) => reading.classKey == classKey && reading.classification);
    return readingWithOwnClass || storedEntry;
}

// a superclass option the user adds to a class: on his own class, or in the edits of a class of the AI
function addSuperClassOption(storedEntry, isUserAddition, classKey, parentOption) {
    if (isUserAddition) {
        getUserClassHolder(storedEntry, classKey).classification.parentOptions.push(parentOption);
        return;
    }
    const classEdit = getClassEdit(storedEntry, classKey);
    if (classEdit.classification) {
        classEdit.classification.parentOptions.push(parentOption);
        return;
    }
    classEdit.addedSuperClassOptions = (classEdit.addedSuperClassOptions || []).concat([parentOption]);
}

// an item the user made leaves its list; one of the AI, found in no list of the user, stays in the proposal and
// markRemoved marks it in its decision
function removeItem(userItems, removedItemId, markRemoved) {
    const userItem = userItems.find((candidateItem) => candidateItem.id == removedItemId);
    if (!userItem) {
        markRemoved();
        return;
    }
    userItems.splice(userItems.indexOf(userItem), 1);
}

function removeSuperClassOption(storedEntry, isUserAddition, classKey, removedOption) {
    const classEdit = isUserAddition ? null : getClassEdit(storedEntry, classKey);
    let userOptions = classEdit ? classEdit.addedSuperClassOptions || [] : getUserClassHolder(storedEntry, classKey).classification.parentOptions;
    if (classEdit?.classification) {
        userOptions = classEdit.classification.parentOptions;
    }
    removeItem(userOptions, removedOption.id, function () {
        classEdit.removedSuperClassOptionIds = (classEdit.removedSuperClassOptionIds || []).concat([removedOption.id]);
    });
}

// { summary, entryLabel } of a change of one entry of a step, or { error }: a decision taken or undone, a superclass
// option or a reading added or removed, a class renamed, redefined or replaced by an upper class, the entry removed. The
// entry is found in the step view, the change written on the stored item: in its decision for an item of the AI, in place
// for a user addition
function changeProposalEntry(preparedSource, semantizer, step, stepView, source, changeName, changeInput) {
    // these changes act on the whole entry, they name none of its readings
    const isEntryChange = entryChangeNames.includes(changeName);
    const found = findProposalReading(stepView, changeInput.entry, isEntryChange ? null : changeInput.reading);
    if (!found.proposalItem) {
        return { error: found.error };
    }
    // the error of an entry with several readings, when the change names none
    if (found.error && !isEntryChange) {
        return { error: found.error };
    }
    const { proposalItem, reading, classification } = found;
    const isUserAddition = Boolean(proposalItem.isUserAddition);
    const storedEntry = findStoredItem(semantizer.aiProposals[step].items, semantizer.userAdditions[step], proposalItem);
    const parentOptions = classification && classification.classKind == "newClass" ? classification.parentOptions : [];
    let summary = null;
    if (changeName == "apply_decision" && changeInput.isLeftToLinks) {
        setChoice(storedEntry, isUserAddition, { readingId: reading.id, superClassId: null, isLeftToLinks: true }, isUserMade(reading));
        summary = proposalItem.label + " left open until the relations";
    } else if (changeName == "apply_decision") {
        const chosenParent = changeInput.superClass ? findParentOption(parentOptions, changeInput.superClass) : null;
        if (classification.classKind == "newClass" && !chosenParent) {
            const parentLabels = parentOptions.map((parentOption) => parentOption.parentLabel);
            return {
                error:
                    "name one superclass option of " +
                    proposalItem.label +
                    ": " +
                    parentLabels.join(", ") +
                    "; another class of the upper ontologies, or a local class, is added first with add_superclass_option",
            };
        }
        const retained = { readingId: reading.id, superClassId: chosenParent ? chosenParent.parentId : null };
        if (changeInput.isChosenInLinks) {
            retained.isChosenInLinks = true;
        }
        const isUserChoice = isUserMade(reading) || isUserMade(chosenParent) || Boolean(proposalItem.isClassReplaced);
        setChoice(storedEntry, isUserAddition, retained, isUserChoice);
        summary = proposalItem.label + " decided" + (chosenParent ? ": subClassOf " + chosenParent.parentLabel : "");
    } else if (changeName == "add_superclass_option") {
        if (classification.classKind != "newClass") {
            return { error: "the class of " + proposalItem.label + " is " + classification.classKind + ", it takes no superclass option" };
        }
        const optionParent = getParentOption(preparedSource, stepView, source, changeInput);
        if (optionParent.error) {
            return { error: optionParent.error };
        }
        if (findParentOption(parentOptions, optionParent.parentOption.parentId)) {
            return { error: optionParent.parentOption.parentLabel + " is already an option" };
        }
        const addedOption = { id: getUserId([parentOptions]), ...optionParent.parentOption };
        addSuperClassOption(storedEntry, isUserAddition, reading.classKey, addedOption);
        summary = addedOption.parentLabel + " added as a superclass option of " + proposalItem.label;
    } else if (changeName == "remove_superclass_option") {
        const removedParent = findParentOption(parentOptions, changeInput.superClass);
        if (!removedParent) {
            return { error: "no superclass option " + JSON.stringify(changeInput.superClass) + " for " + proposalItem.label };
        }
        removeSuperClassOption(storedEntry, isUserAddition, reading.classKey, removedParent);
        // a decision on the removed superclass is undone
        if (proposalItem.decision?.superClassId == removedParent.parentId) {
            clearChoice(storedEntry, isUserAddition);
        }
        summary = removedParent.parentLabel + " removed from the superclass options of " + proposalItem.label;
    } else if (changeName == "add_reading") {
        const readingLabel = readText(changeInput.newLabel);
        if (!readingLabel || findByLabel(proposalItem.readings, readingLabel)) {
            return { error: "a new reading needs a label of its own" };
        }
        const newParentOptions = [];
        for (const optionInput of changeInput.superClassOptions || []) {
            const optionParent = getParentOption(preparedSource, stepView, source, optionInput);
            if (optionParent.error) {
                return { error: optionParent.error };
            }
            newParentOptions.push(optionParent.parentOption);
        }
        const isClassPerReading = hasClassPerReading(proposalItem.readings);
        const classKey = isClassPerReading ? proposalItem.label + ", read as " + readingLabel.toLowerCase() : proposalItem.readings[0].classKey;
        const addedReading = {
            id: getUserId([proposalItem.readings]),
            label: readingLabel,
            rowIs: readText(changeInput.rowIs),
            inData: readText(changeInput.inData),
            askBusiness: readText(changeInput.askBusiness),
            definition: readText(changeInput.definition),
            classKey: classKey,
        };
        const hasOwnClass = isClassPerReading || classification.classKind != "newClass";
        if (hasOwnClass) {
            assignIds(newParentOptions, userIdPrefix);
            addedReading.classification = { classKind: "newClass", classLabel: proposalItem.label, parentOptions: newParentOptions };
        }
        if (isUserAddition) {
            storedEntry.readings.push(addedReading);
        } else {
            const decision = getItemDecision(storedEntry);
            decision.addedReadings = (decision.addedReadings || []).concat([addedReading]);
        }
        if (!hasOwnClass) {
            // the reading brings its superclasses to the class it shares
            const addedParentOptions = newParentOptions.filter((newParentOption) => !findParentOption(parentOptions, newParentOption.parentId));
            assignIds(addedParentOptions, userIdPrefix, getIds(parentOptions));
            addedParentOptions.forEach((addedParentOption) => addSuperClassOption(storedEntry, isUserAddition, classKey, addedParentOption));
        }
        summary = "reading " + readingLabel + " added to " + proposalItem.label;
    } else if (changeName == "update_class") {
        const newLabel = readText(changeInput.newLabel);
        const definition = readText(changeInput.definition);
        const existingClassIri = readText(changeInput.existingClassIri);
        if (!newLabel && !definition && !existingClassIri) {
            return { error: "give a new label, a definition or an existing class" };
        }
        if (newLabel && existingClassIri) {
            return { error: "an existing class keeps its own label, give a new label or an existing class" };
        }
        // a class taken instead of the one proposed, given back by undo_decision
        let replacingClassification = null;
        if (existingClassIri) {
            const classSource = getClassSource(existingClassIri, preparedSource);
            if (!classSource) {
                return { error: JSON.stringify(existingClassIri) + " is no class of the upper ontologies, search them for its IRI" };
            }
            const classLabel = preparedSource.ontologyModels[classSource].classes[existingClassIri].label;
            replacingClassification = { classKind: "existingClass", classId: existingClassIri, classLabel: classLabel, classSource: classSource };
        } else if (newLabel && classification.classKind != "newClass") {
            // an imported or unclassified class becomes a local class, its superclass options still to add
            replacingClassification = { classKind: "newClass", classLabel: newLabel, parentOptions: [] };
        }
        if (isUserAddition) {
            const classHolder = getUserClassHolder(storedEntry, reading.classKey);
            if (replacingClassification && !classHolder.replacedClassification) {
                classHolder.replacedClassification = classHolder.classification;
            }
            if (replacingClassification) {
                classHolder.classification = replacingClassification;
            } else if (newLabel) {
                classHolder.classification.classLabel = newLabel;
            }
        } else {
            const classEdit = getClassEdit(storedEntry, reading.classKey);
            if (replacingClassification) {
                classEdit.classification = replacingClassification;
            } else if (newLabel && classEdit.classification) {
                classEdit.classification.classLabel = newLabel;
            } else if (newLabel) {
                classEdit.label = newLabel;
            }
            if (replacingClassification && storedEntry.decision.status) {
                storedEntry.decision.status = "replaced";
            }
        }
        // a superclass decided before no longer belongs to the class
        if (replacingClassification && replacingClassification.classKind != "newClass" && proposalItem.decision?.readingId == reading.id) {
            storedEntry.decision.retained.superClassId = null;
        }
        if (definition) {
            const userReadings = isUserAddition ? storedEntry.readings : storedEntry.decision?.addedReadings || [];
            const userReading = userReadings.find((candidateReading) => candidateReading.id == reading.id);
            if (userReading) {
                userReading.definition = definition;
            } else {
                const decision = getItemDecision(storedEntry);
                decision.definitionByReadingId = { ...decision.definitionByReadingId, [reading.id]: definition };
            }
        }
        const changedTexts = [];
        if (newLabel) {
            changedTexts.push("renamed " + newLabel);
        }
        if (existingClassIri) {
            changedTexts.push("is now " + replacingClassification.classLabel);
        }
        if (definition) {
            changedTexts.push("definition changed");
        }
        summary = "class of " + proposalItem.label + ": " + changedTexts.join(", ");
    } else if (changeName == "undo_decision" && storedEntry.splitFromId) {
        // a class born of a split goes back into the proposal of the class it came from
        const userEntries = semantizer.userAdditions[step];
        userEntries.splice(userEntries.indexOf(storedEntry), 1);
        summary = "split of " + (proposalItem.splitFrom || "a removed class") + " undone: " + proposalItem.label + " removed";
    } else if (changeName == "undo_decision") {
        if (!proposalItem.decision && !proposalItem.isClassReplaced) {
            return { error: proposalItem.label + " is not decided" };
        }
        const classHolders = isUserAddition ? [storedEntry].concat(storedEntry.readings) : [];
        classHolders.forEach(function (classHolder) {
            if (!classHolder.replacedClassification) {
                return;
            }
            classHolder.classification = classHolder.replacedClassification;
            delete classHolder.replacedClassification;
        });
        Object.values(storedEntry.decision?.classEdits || {}).forEach((classEdit) => delete classEdit.classification);
        clearChoice(storedEntry, isUserAddition);
        summary = "decision on " + proposalItem.label + " undone, back to the classes proposed";
    } else if (changeName == "remove_reading") {
        if (proposalItem.readings.length == 1) {
            return { error: proposalItem.label + " has a single reading, remove the entry itself" };
        }
        const userReadings = isUserAddition ? storedEntry.readings : getItemDecision(storedEntry).addedReadings || [];
        removeItem(userReadings, reading.id, function () {
            storedEntry.decision.removedReadingIds = (storedEntry.decision.removedReadingIds || []).concat([reading.id]);
        });
        if (proposalItem.decision?.readingId == reading.id) {
            clearChoice(storedEntry, isUserAddition);
        }
        summary = "reading " + reading.label + " removed from " + proposalItem.label;
    } else if (changeName == "remove_entry") {
        removeItem(semantizer.userAdditions[step] || [], storedEntry.id, function () {
            clearChoice(storedEntry, false);
            getItemDecision(storedEntry).status = "deleted";
        });
        summary = proposalItem.label + " removed from the proposals";
    } else if (changeName == "split_entry") {
        const split = classification?.split;
        if (!split) {
            return { error: "no second class is proposed for " + proposalItem.label };
        }
        if (proposalItem.decision) {
            return { error: proposalItem.label + " is decided, undo the decision before splitting it" };
        }
        if (findByLabel(getStepItems(stepView), split.newLabel)) {
            return { error: split.newLabel + " is already an entry" };
        }
        // the second class reads the same rows, decided under the superclass proposed for it
        const splitReading = { id: "r1", ...getDefaultReading({ label: split.newLabel, definition: split.definition }) };
        const splitParentOption = { ...split.parentOption, id: getUserId([]) };
        addUserEntry(semantizer, step, {
            label: split.newLabel,
            definition: split.definition,
            reason: split.reason,
            evidence: proposalItem.evidence,
            splitFromId: proposalItem.id,
            readings: [splitReading],
            classification: { classKind: "newClass", classLabel: split.newLabel, parentOptions: [splitParentOption] },
            decision: { retained: { readingId: splitReading.id, superClassId: splitParentOption.parentId } },
        });
        summary = proposalItem.label + " split: " + split.newLabel + " added over the same rows, subClassOf " + split.parentOption.parentLabel;
    } else {
        return { error: "unknown change " + changeName };
    }
    return { summary, entryLabel: proposalItem.label };
}

// the links changes of the chat on the proposals of step 4, and the names of their inputs; an error names the link to act on
const linkChangeNames = ["apply_link_decision", "undo_link_decision", "add_link_property_option", "remove_link_property_option", "remove_link", "add_link"];
// the changes reading the tables of the database
const databaseChangeNames = ["add_entry", "set_entry_tables", "add_link"];
// a double quote inside a quoted Postgres name is written twice
const doubleQuoteRegex = /"/g;
// the distinct key values a link added by the user is checked on, enough to tell a key from a coincidence within the
// timeout of an evidence query
const keyCheckSampleSize = 1000;

// { tables } as the database names them, or { error }: a name is taken as written first, then whatever its case when one
// table alone has it, as EQUI2 and equi2 are two tables
function readTableNames(tableNames, columnsByTable) {
    const databaseTables = Object.keys(columnsByTable);
    const tables = [];
    for (const tableName of Array.isArray(tableNames) ? tableNames : []) {
        const writtenTable = readText(tableName);
        const lowerCaseTable = writtenTable.toLowerCase();
        const sameCaseTables = databaseTables.filter((databaseTable) => databaseTable.toLowerCase() == lowerCaseTable);
        const databaseTable = databaseTables.includes(writtenTable) ? writtenTable : sameCaseTables.length == 1 ? sameCaseTables[0] : null;
        if (!databaseTable) {
            return { error: "no table " + JSON.stringify(writtenTable) + " in the database" + (sameCaseTables.length > 1 ? ", write one of " + sameCaseTables.join(", ") : "") };
        }
        if (!tables.includes(databaseTable)) {
            tables.push(databaseTable);
        }
    }
    return { tables };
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

// { summary, entryLabel } of a class or an association the user adds, with its tables and its superclass options, or { error }
function addEntry(preparedSource, semantizer, step, stepView, source, changeInput, columnsByTable) {
    const label = readText(changeInput.newLabel);
    if (!label) {
        return { error: "a new class needs a label" };
    }
    const lowerCaseLabel = label.toLowerCase();
    const isClassLabelTaken = getStepItems(stepView).some((proposalItem) => getDecidedClassLabel(proposalItem, stepView).toLowerCase() == lowerCaseLabel);
    if (findByLabel(getStepItems(stepView), label) || isClassLabelTaken) {
        return { error: label + " is already in the step" };
    }
    const tableNames = readTableNames(changeInput.tables, columnsByTable);
    if (tableNames.error) {
        return { error: tableNames.error };
    }
    const parentOptions = [];
    for (const optionInput of changeInput.superClassOptions || []) {
        const optionParent = getParentOption(preparedSource, stepView, source, optionInput);
        if (optionParent.error) {
            return { error: optionParent.error };
        }
        parentOptions.push(optionParent.parentOption);
    }
    assignIds(parentOptions, userIdPrefix);
    const definition = readText(changeInput.definition);
    const addedEntry = {
        label: label,
        definition: definition,
        reason: readText(changeInput.rationale),
        readings: [{ id: "r1", ...getDefaultReading({ label: label, definition: definition }) }],
        classification: { classKind: "newClass", classLabel: label, parentOptions: parentOptions },
        decision: { retained: null },
    };
    // without tables, those step 3 names for it
    if (tableNames.tables.length > 0) {
        addedEntry.tables = tableNames.tables;
    }
    addUserEntry(semantizer, step, addedEntry);
    const tablesText = tableNames.tables.length > 0 ? ", on " + tableNames.tables.join(", ") : "";
    const summary = label + " added" + tablesText;
    return { summary, entryLabel: label };
}

// { summary, entryLabel } of the tables of an entry the user changes, or { error }; a class of steps 1 and 2 takes part
// in the links through them
function changeEntryTables(semantizer, step, stepView, changeInput, columnsByTable) {
    const proposalItem = findByLabel(getStepItems(stepView), changeInput.entry);
    if (!proposalItem) {
        return { error: "no entry " + JSON.stringify(changeInput.entry) + " in the step" };
    }
    const tableNames = readTableNames(changeInput.tables, columnsByTable);
    if (tableNames.error) {
        return { error: tableNames.error };
    }
    const storedEntry = findStoredItem(semantizer.aiProposals[step].items, semantizer.userAdditions[step], proposalItem);
    // the first table is the main one, whose key names a row of the class
    if (proposalItem.isUserAddition) {
        storedEntry.tables = tableNames.tables;
    } else {
        getItemDecision(storedEntry).tables = tableNames.tables;
    }
    const summary = "tables of " + proposalItem.label + ": " + (tableNames.tables.join(", ") || "none");
    return { summary, entryLabel: proposalItem.label };
}

// the class label of each class of steps 1 to 3, by lower case label, as the links name them
function getLinkClassLabels(decidedSemantizer) {
    const classLabelByLowerCase = {};
    const classLabels = Object.values(getClassLabels(decidedSemantizer).classLabelById);
    classLabels.forEach((classLabel) => (classLabelByLowerCase[classLabel.toLowerCase()] = classLabel));
    return classLabelByLowerCase;
}

// { matchedText } of the distinct values of a foreign key found in the referenced table, on a sample, or { error } when
// none is; a query the database stops leaves the key unchecked rather than refused
async function checkForeignKeyInData(databaseSchema, foreignKey) {
    const quoteName = (name) => '"' + name.replace(doubleQuoteRegex, '""') + '"';
    // one text value per key, a composite key joined by a separator no value is compared with
    const getKeyValueSql = (columns) => columns.map((column) => quoteName(column) + "::text").join(" || '|' || ");
    const sql =
        "SELECT COUNT(*) AS sampled_values, COUNT(referenced.key_value) AS found_values FROM (SELECT DISTINCT " +
        getKeyValueSql(foreignKey.columns) +
        " AS key_value FROM " +
        quoteName(foreignKey.table) +
        " WHERE " +
        quoteName(foreignKey.columns[0]) +
        " IS NOT NULL ORDER BY key_value LIMIT " +
        keyCheckSampleSize +
        ") AS keyed LEFT JOIN (SELECT DISTINCT " +
        getKeyValueSql(foreignKey.referencedColumns) +
        " AS key_value FROM " +
        quoteName(foreignKey.referencedTable) +
        ") AS referenced ON keyed.key_value = referenced.key_value";
    const clientDriver = databaseModel.getClientDriver(databaseSchema.database.driver);
    const evidence = await runEvidenceQuery(databaseSchema.connection, clientDriver, sql);
    if (evidence.error) {
        return { matchedText: "not checked in the data: " + evidence.error };
    }
    const [sampledValues, foundValues] = evidence.rows[0];
    if (Number(foundValues) == 0) {
        return { error: "no value of " + foreignKey.table + "." + foreignKey.columns.join(", ") + " is found in " + foreignKey.referencedTable + ", the key joins nothing" };
    }
    const matchedText = foundValues + " of " + sampledValues + " distinct values found in " + foreignKey.referencedTable;
    return { matchedText };
}

// { summary, entryLabel } of a link the user adds between two classes of steps 1 to 3, or { error }: on a foreign key whose
// values are found in the referenced table, or on a row of a table holding both classes; its property is added after
async function addLink(semantizer, decidedSemantizer, changeInput, databaseSchema) {
    const classLabelByLowerCase = getLinkClassLabels(decidedSemantizer);
    const fromClass = classLabelByLowerCase[readText(changeInput.fromClass).toLowerCase()];
    const toClass = classLabelByLowerCase[readText(changeInput.toClass).toLowerCase()];
    if (!fromClass || !toClass) {
        return { error: "name two classes of steps 1 to 3: " + Object.values(classLabelByLowerCase).join(", ") };
    }
    const columnsByTable = databaseSchema.columnsByTable;
    const link = {
        fromClass: fromClass,
        toClass: toClass,
        viaOrchestration: null,
        foreignKey: null,
        rowColumns: null,
        sameRowTable: null,
        propertyOptions: [],
        cardinality: "",
        inverseCardinality: "",
        reason: readText(changeInput.rationale),
    };
    let evidenceText = null;
    if (readText(changeInput.sameRowTable)) {
        const rowTable = readTableNames([changeInput.sameRowTable], columnsByTable);
        if (rowTable.error) {
            return { error: rowTable.error };
        }
        link.sameRowTable = rowTable.tables[0];
        evidenceText = "both in one row of " + link.sameRowTable;
    } else {
        const keyTables = readTableNames([changeInput.table, changeInput.referencedTable], columnsByTable);
        if (keyTables.error) {
            return { error: keyTables.error };
        }
        const [table, referencedTable] = keyTables.tables.length == 2 ? keyTables.tables : [keyTables.tables[0], keyTables.tables[0]];
        const keyColumns = readColumnNames(table, changeInput.columns, columnsByTable);
        const referencedColumns = readColumnNames(referencedTable, changeInput.referencedColumns, columnsByTable);
        const columnsError = keyColumns.error || referencedColumns.error;
        if (columnsError) {
            return { error: columnsError };
        }
        if (keyColumns.columns.length != referencedColumns.columns.length) {
            return { error: "the key names as many columns as the referenced columns" };
        }
        link.foreignKey = { table: table, columns: keyColumns.columns, referencedTable: referencedTable, referencedColumns: referencedColumns.columns, foundInData: true };
        const checked = await checkForeignKeyInData(databaseSchema, link.foreignKey);
        if (checked.error) {
            return { error: checked.error };
        }
        evidenceText = table + "." + keyColumns.columns.join(", ") + " matches " + referencedTable + "." + referencedColumns.columns.join(", ") + ", " + checked.matchedText;
    }
    const storedLink = toStoredLink(link, getClassIds(decidedSemantizer));
    const proposedLinks = semantizer.aiProposals.links.items.filter(isKept);
    const userLinks = getUserAdditionList(semantizer, "links");
    const sameLink = proposedLinks.concat(userLinks).find((otherLink) => getLinkIdentityKey(otherLink) == getLinkIdentityKey(storedLink));
    if (sameLink) {
        return { error: "the relation " + sameLink.id + " already joins these classes on this key" };
    }
    storedLink.id = getNextId(userIdPrefix + "l", getIds(userLinks));
    storedLink.decision = { retained: null };
    userLinks.push(storedLink);
    const summary = "relation " + fromClass + " -> " + toClass + " added: " + evidenceText;
    return { summary, entryLabel: storedLink.id };
}

// the links of step 4 follow a change of the tables or of the classes: a link computed again keeps its id, its options
// and its decision, a link gone with its table or its class leaves, a link the user added stays and the same link of the
// AI is left out; { linksText } says what changed
function recomputeLinks(semantizer, schema) {
    const linksProposal = semantizer.aiProposals.links;
    const decidedSemantizer = getDecidedSemantizer(semantizer);
    const classIds = getClassIds(decidedSemantizer);
    const computedLinks = computeLinks(schema, decidedSemantizer, decidedSemantizer.orchestrations);
    const storedComputedLinks = computedLinks.map((computedLink) => toStoredLink(computedLink, classIds));
    const linkByIdentity = {};
    linksProposal.items.forEach((link) => (linkByIdentity[getLinkIdentityKey(link)] = link));
    const userIdentities = (semantizer.userAdditions.links || []).map(getLinkIdentityKey);
    const proposedComputedLinks = storedComputedLinks.filter((computedLink) => !userIdentities.includes(getLinkIdentityKey(computedLink)));
    const keptLinks = proposedComputedLinks.map(function (computedLink) {
        const keptLink = linkByIdentity[getLinkIdentityKey(computedLink)];
        if (!keptLink) {
            assignIds(computedLink.propertyOptions, "o");
            return computedLink;
        }
        // the schema may have changed since the proposal
        if (keptLink.foreignKey && computedLink.foreignKey) {
            keptLink.foreignKey.multiplicities = computedLink.foreignKey.multiplicities;
        }
        return keptLink;
    });
    const keptIds = getIds(keptLinks);
    const addedLinks = keptLinks.filter((link) => !link.id);
    const removedLinks = linksProposal.items.filter((link) => isKept(link) && !keptIds.includes(link.id));
    assignIds(keptLinks, "l", getIds(linksProposal.items));
    linksProposal.items = keptLinks;
    const linksText = "relations of step 4: " + addedLinks.length + " added, without property yet, " + removedLinks.length + " removed";
    return { linksText };
}

// the next steps keep up with a step proposed again: the relations the user added on a class gone leave, said in
// droppedLinksText, the relations of the AI are computed again. decidedBefore is the view before the new proposal
function carryStepProposedAgain(semantizer, step, schema, decidedBefore) {
    const classLabelById = getClassLabels(getDecidedSemantizer(semantizer)).classLabelById;
    const userLinks = semantizer.userAdditions.links || [];
    const orphanLinks = userLinks.filter((link) => !classLabelById[link.fromClassId] || !classLabelById[link.toClassId]);
    let droppedLinksText = "";
    if (orphanLinks.length > 0) {
        const labelBeforeById = decidedBefore ? getClassLabels(decidedBefore).classLabelById : {};
        const orphanLinkTexts = orphanLinks.map((link) => (labelBeforeById[link.fromClassId] || link.fromClassId) + " -> " + (labelBeforeById[link.toClassId] || link.toClassId));
        semantizer.userAdditions.links = userLinks.filter((link) => !orphanLinks.includes(link));
        droppedLinksText = "relations added by hand dropped, one of their classes is gone: " + orphanLinkTexts.join(", ");
    }
    const isClassStep = classSteps.includes(step);
    if (isClassStep && semantizer.aiProposals.links && semantizer.aiProposals.orchestrations) {
        recomputeLinks(semantizer, schema);
    }
    return droppedLinksText;
}

// one link of the links step by its id, null when none
function findProposedLink(linksView, linkId) {
    const proposedLinks = linksView.links || [];
    const link = proposedLinks.find((proposedLink) => proposedLink.id == linkId);
    return link || null;
}

// { propertySource } of a property of the upper ontologies of the source, the first ontology holding it; null when no one does
function getPropertySource(preparedSource, propertyIri) {
    const propertySource = preparedSource.checkedOntologies.find((ontology) => preparedSource.ontologyModels[ontology]?.properties?.[propertyIri]);
    return propertySource || null;
}

// { option } of one of the options of a link, by the IRI the input names or by the label; null when none
function findLinkOption(link, optionReference) {
    const lowerCaseOptionReference = String(optionReference || "").toLowerCase();
    return link.propertyOptions.find((option) => option.propertyIri == optionReference || String(option.propertyLabel).toLowerCase() == lowerCaseOptionReference) || null;
}

// { assumptions } the combination of superclasses the property may carry the link under, by the domain and range of the
// upper ontologies, empty when the link touches no undecided class, or { error }: an option the user or the chat adds
// follows the rule of the model
async function readAllowedAssumption(decidedSemantizer, link, propertyIri, isInverse, preparedSource, source, userContext) {
    const classStepViews = [decidedSemantizer.masterData, decidedSemantizer.coreReferenceData, decidedSemantizer.orchestrations].filter((classStepView) => classStepView);
    const classAnchors = describeClassAnchors(classStepViews);
    const { linkAlternatives, allowedByLink } = await readAllowedLinkProperties([link], classAnchors.upperClassesByClass, preparedSource, source, userContext);
    const allowedAlternative = linkAlternatives[0].find((alternative) => isLinkOptionAllowed(allowedByLink[0], propertyIri, isInverse, alternative.assumptions));
    if (!allowedAlternative) {
        const wayText = isInverse ? link.toClass + " to " + link.fromClass : link.fromClass + " to " + link.toClass;
        return { error: "the domain and range of " + propertyIri + " do not fit a relation from " + wayText + " under the superclasses of these classes" };
    }
    return { assumptions: allowedAlternative.assumptions };
}

// { summary, entryLabel } of one change on one link of step 4, or { error }; the link is found in the view, the change
// written on the stored link: in its decision for a link of the AI, in place for a link the user added.
// allowedAssumptions are the superclasses an added option holds under, read by readAllowedAssumption
function changeProposalLink(preparedSource, semantizer, decidedSemantizer, changeName, changeInput, allowedAssumptions) {
    const linkId = readText(changeInput.link);
    const link = linkId ? findProposedLink(decidedSemantizer.links, linkId) : null;
    if (!link) {
        return { error: "no relation " + JSON.stringify(linkId) + " in the links proposals, name its id" };
    }
    const isUserAddition = Boolean(link.isUserAddition);
    const storedLink = findStoredItem(semantizer.aiProposals.links.items, semantizer.userAdditions.links, link);
    let summary = null;
    if (changeName == "apply_link_decision") {
        const option = findLinkOption(link, changeInput.property);
        if (!option) {
            return { error: "no property " + JSON.stringify(changeInput.property) + " among the options of " + link.id };
        }
        setChoice(storedLink, isUserAddition, { propertyIri: option.propertyIri }, isUserMade(option));
        summary = "relation " + link.fromClass + " -> " + link.toClass + " decided: " + option.propertyLabel;
    } else if (changeName == "undo_link_decision") {
        if (!link.decision) {
            return { error: "the relation " + link.id + " is not decided" };
        }
        clearChoice(storedLink, isUserAddition);
        summary = "relation " + link.fromClass + " -> " + link.toClass + " not decided";
    } else if (changeName == "add_link_property_option") {
        const propertyIri = getTermIri(readText(changeInput.propertyIri), preparedSource.modelPrefixes);
        const propertySource = propertyIri && getPropertySource(preparedSource, propertyIri);
        if (!propertySource) {
            return { error: JSON.stringify(changeInput.propertyIri) + " is no property of the upper ontologies, search them with search_upper_ontologies" };
        }
        if (findLinkOption(link, propertyIri)) {
            return { error: preparedSource.ontologyModels[propertySource].properties[propertyIri].label + " is already an option of " + link.id };
        }
        const addedOption = {
            id: getUserId([link.propertyOptions]),
            propertyIri: propertyIri,
            propertyLabel: preparedSource.ontologyModels[propertySource].properties[propertyIri].label,
            propertySource: propertySource,
            definition: readText(changeInput.definition),
            probability: Math.min(100, Math.max(0, Number(changeInput.probability) || 0)),
            inverse: Boolean(changeInput.inverse),
        };
        if (allowedAssumptions.length > 0) {
            addedOption.assumes = allowedAssumptions;
        }
        const storedOption = toStoredLinkOption(addedOption, getClassIds(decidedSemantizer).classIdByLabel);
        if (isUserAddition) {
            storedLink.propertyOptions.push(storedOption);
        } else {
            const decision = getItemDecision(storedLink);
            decision.addedPropertyOptions = (decision.addedPropertyOptions || []).concat([storedOption]);
        }
        const assumptionTexts = allowedAssumptions.map((assumption) => assumption.class + " is a " + assumption.superClass);
        const assumptionText = assumptionTexts.length > 0 ? ", if " + assumptionTexts.join(" and ") : "";
        summary = "property " + addedOption.propertyLabel + " added to the relation " + link.id + assumptionText;
    } else if (changeName == "remove_link_property_option") {
        const removedOption = findLinkOption(link, changeInput.property);
        if (!removedOption) {
            return { error: "no property " + JSON.stringify(changeInput.property) + " among the options of " + link.id };
        }
        const userOptions = isUserAddition ? storedLink.propertyOptions : getItemDecision(storedLink).addedPropertyOptions || [];
        removeItem(userOptions, removedOption.id, function () {
            storedLink.decision.removedPropertyOptionIds = (storedLink.decision.removedPropertyOptionIds || []).concat([removedOption.id]);
        });
        if (link.decision?.propertyIri == removedOption.propertyIri) {
            clearChoice(storedLink, isUserAddition);
        }
        summary = "property removed from the relation " + link.id;
    } else if (changeName == "remove_link") {
        // the links computed again from the tables find one of the AI by its classes and its key, deleted
        removeItem(semantizer.userAdditions.links || [], storedLink.id, function () {
            clearChoice(storedLink, false);
            getItemDecision(storedLink).status = "deleted";
        });
        summary = "relation " + link.id + " removed";
    }
    return { summary, entryLabel: linkId };
}

// the changes the chat makes to the proposal of a workflow step when the user asks, an entry changed, a link changed, or
// a local class added, logged with what the user asked, the rationale of the model and the queries it read before, so
// that the next steps and the chat read why each choice was made; { summary, step, decidedSemantizer } once written in
// the mapping, or { error }.
// userContext { user, userSources, clientSocketId } opens the database for the changes reading its tables, clientSocketId
// told when the relations of a decided class are proposed again
async function changeProposal(source, databaseId, changeName, changeInput, chatEvidence, userContext) {
    const rationale = readText(changeInput.rationale);
    if (!rationale) {
        return { error: "give the rationale of the change" };
    }
    const step = changeInput.step;
    if (!proposalSteps.includes(step)) {
        return { error: "name the step of the proposal to change, one of " + proposalSteps.join(", ") };
    }
    // the links step holds links, the mapping step class mappings, the others entries
    let changedProposalKind = "entries";
    if (linkChangeNames.includes(changeName)) {
        changedProposalKind = "links";
    }
    if (mappingChangeNames.includes(changeName)) {
        changedProposalKind = "mapping";
    }
    const stepProposalKind = step == "links" || step == "mapping" ? step : "entries";
    if (changedProposalKind != stepProposalKind) {
        const changedTexts = { entries: "the entries of steps 1 to 3", links: "the relations of step 4", mapping: "the class mappings of step 6" };
        const wrongStepError = changeName + " changes " + changedTexts[changedProposalKind] + ", not the " + step;
        return { error: wrongStepError };
    }
    const preparedSource = await getPreparedSource(source);
    if (!preparedSource) {
        return { error: getNotPreparedError(source) };
    }
    const databaseSchema = databaseChangeNames.includes(changeName) ? await readDatabaseSchema(source, databaseId, userContext.user) : null;
    const appliedChange = await changeMappingSemantizer(source, databaseId, async function (semantizer) {
        const decidedSemantizer = getDecidedSemantizer(semantizer);
        const stepView = decidedSemantizer?.[step];
        if (!stepView) {
            return { error: "no " + step + " proposal for this database yet" };
        }
        const newLabel = readText(changeInput.newLabel);
        if (changeName == "update_class" && newLabel) {
            const renamedEntry = findByLabel(getStepItems(stepView), changeInput.entry);
            const ownClassLabel = renamedEntry ? getDecidedClassLabel(renamedEntry, stepView).toLowerCase() : null;
            const heldClassLabel = getLinkClassLabels(decidedSemantizer)[newLabel.toLowerCase()];
            if (heldClassLabel && heldClassLabel.toLowerCase() != ownClassLabel) {
                return { error: heldClassLabel + " is already the class of another entry, give another label" };
            }
        }
        let changed = null;
        if (changeName == "add_link") {
            changed = await addLink(semantizer, decidedSemantizer, changeInput, databaseSchema);
        } else if (changeName == "add_link_property_option") {
            const link = findProposedLink(stepView, readText(changeInput.link));
            const propertyIri = getTermIri(readText(changeInput.propertyIri), preparedSource.modelPrefixes);
            const allowed =
                link && propertyIri ? await readAllowedAssumption(decidedSemantizer, link, propertyIri, Boolean(changeInput.inverse), preparedSource, source, userContext) : { assumptions: [] };
            changed = allowed.error ? allowed : changeProposalLink(preparedSource, semantizer, decidedSemantizer, changeName, changeInput, allowed.assumptions);
        } else if (changedProposalKind == "links") {
            changed = changeProposalLink(preparedSource, semantizer, decidedSemantizer, changeName, changeInput, []);
        } else if (changedProposalKind == "mapping") {
            changed = await changeProposalMapping(semantizer, stepView, changeName, changeInput, preparedSource, userContext);
        } else if (changeName == "add_local_class") {
            // a local class belongs to the ontology, to no entry of the step
            changed = addLocalClass(preparedSource, semantizer, step, stepView, source, changeInput);
        } else if (changeName == "add_entry") {
            changed = addEntry(preparedSource, semantizer, step, stepView, source, changeInput, databaseSchema.columnsByTable);
        } else if (changeName == "set_entry_tables") {
            changed = changeEntryTables(semantizer, step, stepView, changeInput, databaseSchema.columnsByTable);
        } else {
            changed = changeProposalEntry(preparedSource, semantizer, step, stepView, source, changeName, changeInput);
        }
        if (changed.error) {
            return { error: changed.error };
        }
        let decidedClassLabel = null;
        let linkIdsToProposeAgain = [];
        if (changeName == "apply_decision" && !changeInput.isLeftToLinks) {
            const changedDecidedSemantizer = getDecidedSemantizer(semantizer);
            const changedStepView = changedDecidedSemantizer[step];
            const decidedEntry = findByLabel(getStepItems(changedStepView), changed.entryLabel);
            decidedClassLabel = decidedEntry ? getDecidedClassLabel(decidedEntry, changedStepView) : null;
            linkIdsToProposeAgain = decidedClassLabel ? getIds(getLinksToProposeAgain(changedDecidedSemantizer, decidedClassLabel)) : [];
            if (linkIdsToProposeAgain.length > 0) {
                changed.summary += "; the AI proposes again the " + linkIdsToProposeAgain.length + " relations of " + decidedClassLabel + " proposed under other superclasses";
            }
        }
        const isTablesChange = changeName == "set_entry_tables" || changeName == "add_entry";
        if (isTablesChange && semantizer.aiProposals.links && semantizer.aiProposals.orchestrations) {
            changed.summary += "; " + recomputeLinks(semantizer, databaseSchema.schema).linksText;
        }
        semantizer.changeLog.push({
            step: step,
            change: changeName,
            entry: changed.entryLabel,
            summary: changed.summary,
            userRequest: chatEvidence.userRequest,
            rationale: rationale,
            queries: chatEvidence.queries,
            at: new Date().toISOString(),
        });
        return { summary: changed.summary, decidedSemantizer: getDecidedSemantizer(semantizer), decidedClassLabel, linkIdsToProposeAgain };
    });
    if (appliedChange.error) {
        return { error: appliedChange.error };
    }
    // not awaited: the decision answers at once, the page is told on its socket
    if (appliedChange.linkIdsToProposeAgain.length > 0) {
        proposeLinksAgain(source, databaseId, appliedChange.decidedClassLabel, appliedChange.linkIdsToProposeAgain, userContext);
    }
    return { summary: appliedChange.summary, step, decidedSemantizer: appliedChange.decidedSemantizer };
}

export {
    runSqlTool,
    generateMasterDataProposals,
    generateCoreReferenceDataProposals,
    saveStepProposedAgain,
    getProposalPhaseStep,
    runEvidenceQuery,
    changeProposal,
    linkChangeNames,
    describeDecidedMasterData,
    describeDatabaseForProposals,
    layOutReadings,
    readProposedItems,
    classifyClasses,
    findByLabel,
    findParentOption,
    getPropertySource,
    getStepItems,
    getItemDecision,
    findStoredItem,
};
