import { join } from "path";
import { promptsDirectory, askKeyModel, semantizerModelId } from "../semantizerModel.js";
import { readText } from "../../AI/llm/modelAnswer.js";
import { getStepItems, getDecidedClassLabel, findByLabel, getDecidedSemantizer, getClassStepViews } from "../semantizerView.js";
import { getDatabaseAnalysis } from "../database/databaseAnalysis.js";
import { describeDecidedMasterData, getProposalPhaseStep, readProposedItems } from "../classes/classStepProposal.js";
import { getPreparedSource, getNotPreparedError } from "../../AI/aiMappingModeler/sourcePreparation.js";
import { readDatabaseSchema, describeDatabaseForProposals } from "../database/databaseSchema.js";
import { readFileSync } from "fs";
import { databaseModel } from "../../../model/databases.js";
import { layOutReadings } from "../classes/classReadings.js";
import { classifyClasses } from "../classes/classClassification.js";
import { saveStepProposedAgain } from "./stepProposalSave.js";

const orchestrationsPromptPath = join(promptsDirectory, "orchestrations_proposal.md");

// the tables holding each class of steps 1 and 2, one object per class label, { label: [tables] }: those the entries
// were proposed with, then those the model names for the entries of a proposal saved without them
function readClassTables(answeredClassTables, columnsByTable, masterDataView, coreReferenceDataView) {
    const classTables = {};
    const stepEntries = [];
    [masterDataView, coreReferenceDataView].forEach((stepView) => getStepItems(stepView).forEach((entry) => stepEntries.push({ entry: entry, stepView: stepView })));
    stepEntries.forEach(function (stepEntry) {
        const classLabel = getDecidedClassLabel(stepEntry.entry, stepEntry.stepView);
        const existingTables = classTables[classLabel] || [];
        const entryTables = stepEntry.entry.tables || [];
        classTables[classLabel] = existingTables.concat(entryTables.filter((table) => !existingTables.includes(table)));
    });
    (Array.isArray(answeredClassTables) ? answeredClassTables : []).forEach(function (answeredClassTable) {
        const found = stepEntries.find((stepEntry) => findByLabel([stepEntry.entry], readText(answeredClassTable?.class)));
        if (!found) {
            return;
        }
        const classLabel = getDecidedClassLabel(found.entry, found.stepView);
        const answeredTables = Array.isArray(answeredClassTable.tables) ? answeredClassTable.tables : [];
        const trimmedTables = answeredTables.map((tableName) => String(tableName).trim());
        const tables = trimmedTables.filter((tableName) => Object.hasOwn(columnsByTable, tableName));
        const existingTables = classTables[classLabel] || [];
        classTables[classLabel] = existingTables.concat(tables.filter((table) => !existingTables.includes(table)));
    });
    // a class without tables takes part in no link
    Object.keys(classTables).forEach(function (classLabel) {
        if (classTables[classLabel].length == 0) {
            delete classTables[classLabel];
        }
    });
    return classTables;
}

// the tables and columns carrying each class of step 3: an explicit one keeps the existing tables, one listed for a class
// of steps 1 and 2 included; a table two associations claim goes to neither and is named in contestedTables; an implicit
// one keeps the columns of a table of a class. A class carried by nothing stays, marked hasNoData, with no link
function attachOrchestrationSupports(orchestrationClasses, answeredOrchestrations, columnsByTable, classTables) {
    const tablesHeldByClasses = new Set();
    Object.values(classTables).forEach(function (classTablesOfSource) {
        classTablesOfSource.forEach((table) => tablesHeldByClasses.add(table));
    });
    const writtenTablesByOrchestration = {};
    const claimCountByTable = {};
    orchestrationClasses.forEach(function (orchestrationClass) {
        const answeredOrchestration = answeredOrchestrations.find((candidateOrchestration) => readText(candidateOrchestration?.label).toLowerCase() == orchestrationClass.label.toLowerCase());
        const writtenTables = (Array.isArray(answeredOrchestration?.tables) ? answeredOrchestration.tables : []).map((tableName) => String(tableName || "").trim());
        const existingTables = writtenTables.filter((tableName) => Object.hasOwn(columnsByTable, tableName));
        writtenTablesByOrchestration[orchestrationClass.label] = existingTables;
        existingTables.forEach((tableName) => (claimCountByTable[tableName] = (claimCountByTable[tableName] || 0) + 1));
        const writtenColumns = Array.isArray(answeredOrchestration?.columns) ? answeredOrchestration.columns : [];
        const columns = [];
        writtenColumns.forEach(function (tableColumn) {
            const trimmedTableColumn = String(tableColumn || "").trim();
            const [tableName, columnName] = trimmedTableColumn.split(".");
            const isClassColumn = tablesHeldByClasses.has(tableName) && (columnsByTable[tableName] || []).some((column) => column.column_name == columnName);
            if (isClassColumn) {
                columns.push(tableName + "." + columnName);
            }
        });
        orchestrationClass.columns = columns;
        const answeredJoins = Array.isArray(answeredOrchestration?.joins) ? answeredOrchestration.joins : [];
        const joins = answeredJoins.map(readText);
        orchestrationClass.joins = joins.filter(Boolean);
    });
    orchestrationClasses.forEach(function (orchestrationClass) {
        const existingTables = writtenTablesByOrchestration[orchestrationClass.label];
        const tables = existingTables.filter((tableName) => claimCountByTable[tableName] == 1);
        const contestedTables = existingTables.filter((tableName) => claimCountByTable[tableName] > 1);
        if (tables.length > 0) {
            orchestrationClass.tables = tables;
            delete orchestrationClass.columns;
        } else {
            delete orchestrationClass.tables;
        }
        if (!orchestrationClass.tables && orchestrationClass.columns.length == 0) {
            delete orchestrationClass.columns;
            orchestrationClass.hasNoData = true;
        }
        if (contestedTables.length > 0) {
            orchestrationClass.contestedTables = contestedTables;
        }
    });
}

// { decidedSemantizer, droppedLinksText } or { error }, step 3 of the workflow: the tables of the classes of steps 1 and
// 2, then the orchestration classes of the business joining them (events, processes, relationships), explicit or
// implicit, read and classified as the classes of steps 1 and 2; an undecided class is given with its alternatives
async function generateOrchestrationProposals(source, databaseId, userInfo, tellStep) {
    const decidedSemantizer = getDecidedSemantizer((await getDatabaseAnalysis(source, databaseId)).semantizer);
    const classStepViews = getClassStepViews(decidedSemantizer);
    if (classStepViews.error) {
        return classStepViews;
    }
    const { masterData: masterDataView, coreReferenceData: coreReferenceDataView } = classStepViews;
    const describedMasterData = describeDecidedMasterData(masterDataView);
    const describedCoreReferenceData = describeDecidedMasterData(coreReferenceDataView);
    const preparedSource = await getPreparedSource(source);
    if (!preparedSource) {
        return { error: getNotPreparedError(source) };
    }
    const { database, connection, schema, columnsByTable } = await readDatabaseSchema(source, databaseId, userInfo);
    const domain = masterDataView.domain;
    const changeLogLines = describedMasterData.changeLogLines.concat(describedCoreReferenceData.changeLogLines);
    const orchestrationsPrompt =
        readFileSync(orchestrationsPromptPath, "utf8") +
        "\n\n# Domain\n\n" +
        domain +
        "\n\n# Master data\n\n" +
        describedMasterData.decidedLines.join("\n") +
        "\n\n# Core reference data\n\n" +
        describedCoreReferenceData.decidedLines.join("\n") +
        "\n\n# Why the user decided them\n\n" +
        (changeLogLines.length > 0 ? changeLogLines.join("\n") : "decided on the cards, no discussion") +
        "\n\n# Database\n\n" +
        describeDatabaseForProposals(database, schema, columnsByTable, decidedSemantizer);
    getProposalPhaseStep(tellStep, 1)("the model names the tables of the classes and the associations, about a minute");
    const orchestrationsAnswer = await askKeyModel(orchestrationsPrompt);
    if (orchestrationsAnswer.error) {
        return { error: orchestrationsAnswer.error };
    }
    const classTables = readClassTables(orchestrationsAnswer.answer?.classTables, columnsByTable, masterDataView, coreReferenceDataView);
    const answeredOrchestrations = Array.isArray(orchestrationsAnswer.answer?.orchestrationClasses) ? orchestrationsAnswer.answer.orchestrationClasses : [];
    const orchestrationClasses = await readProposedItems(answeredOrchestrations, connection, databaseModel.getClientDriver(database.driver), columnsByTable, getProposalPhaseStep(tellStep, 2));
    attachOrchestrationSupports(orchestrationClasses, answeredOrchestrations, columnsByTable, classTables);
    const tablesByClassId = {};
    [masterDataView, coreReferenceDataView].forEach(function (stepView) {
        getStepItems(stepView).forEach(function (entry) {
            const entryTables = classTables[getDecidedClassLabel(entry, stepView)];
            if (entryTables) {
                tablesByClassId[entry.id] = entryTables;
            }
        });
    });
    const orchestrationsProposal = { items: orchestrationClasses, classificationByClass: {}, tablesByClassId: tablesByClassId, model: semantizerModelId, proposedAt: new Date().toISOString() };
    if (orchestrationClasses.length > 0) {
        await layOutReadings(orchestrationClasses, domain, connection, databaseModel.getClientDriver(database.driver), getProposalPhaseStep(tellStep, 3));
        const decidedClasses = describedMasterData.decidedClasses.concat(describedCoreReferenceData.decidedClasses);
        const classified = await classifyClasses(source, domain, orchestrationClasses, decidedClasses, preparedSource, getProposalPhaseStep(tellStep, 4));
        if (classified.error) {
            return { error: classified.error };
        }
        orchestrationsProposal.classificationByClass = classified.classificationByLabel;
    }
    const proposedAgain = await saveStepProposedAgain(source, databaseId, "orchestrations", orchestrationsProposal, schema);
    return proposedAgain;
}

export { generateOrchestrationProposals };
