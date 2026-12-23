import { readText } from "../../AI/llm/modelAnswer.js";
import { getQualifiedColumnName } from "../../AI/databaseReading/databaseReading.js";
import { getStepEntities, getDecidedClassLabel, findByLabel, addClassTables } from "../semantizerState.js";
import { readAnsweredTables } from "../database/databaseStructure.js";

// the tables holding each class of steps 1 and 2, one object per class label, { label: [tables] }: those the entities
// were proposed with, then those the model names for the entities of a proposal saved without them
function readClassTables(answeredClassTables, columnsByTable, previousStepViews) {
    const classTables = {};
    const stepEntities = [];
    previousStepViews.forEach((stepView) => getStepEntities(stepView).forEach((entity) => stepEntities.push({ entity: entity, stepView: stepView })));
    stepEntities.forEach(function (stepEntity) {
        addClassTables(classTables, getDecidedClassLabel(stepEntity.entity, stepEntity.stepView), stepEntity.entity.tables || []);
    });
    (Array.isArray(answeredClassTables) ? answeredClassTables : []).forEach(function (answeredClassTable) {
        const answeredStepEntity = stepEntities.find((stepEntity) => findByLabel([stepEntity.entity], readText(answeredClassTable?.class)));
        if (!answeredStepEntity) {
            return;
        }
        const classLabel = getDecidedClassLabel(answeredStepEntity.entity, answeredStepEntity.stepView);
        addClassTables(classTables, classLabel, readAnsweredTables(answeredClassTable.tables, columnsByTable));
    });
    return classTables;
}

// the tables and columns carrying each class of step 3: an explicit one keeps the existing tables, one listed for a class
// of steps 1 and 2 included; a table two orchestration classes claim goes to neither and is named in contestedTables; an implicit
// one keeps the columns of a table of a class. A class carried by nothing stays, marked hasNoData, with no relation
function attachOrchestrationSupports(orchestrationClasses, answeredOrchestrations, columnsByTable, classTables) {
    const tablesHeldByClasses = new Set();
    Object.values(classTables).forEach(function (tablesOfClass) {
        tablesOfClass.forEach((table) => tablesHeldByClasses.add(table));
    });
    const existingTablesByOrchestration = {};
    const claimCountByTable = {};
    orchestrationClasses.forEach(function (orchestrationClass) {
        const answeredOrchestration = answeredOrchestrations.find((candidateOrchestration) => readText(candidateOrchestration?.label).toLowerCase() == orchestrationClass.label.toLowerCase());
        const existingTables = readAnsweredTables(answeredOrchestration?.tables, columnsByTable);
        existingTablesByOrchestration[orchestrationClass.label] = existingTables;
        existingTables.forEach((tableName) => (claimCountByTable[tableName] = (claimCountByTable[tableName] || 0) + 1));
        const writtenColumns = Array.isArray(answeredOrchestration?.columns) ? answeredOrchestration.columns : [];
        const columns = [];
        writtenColumns.forEach(function (tableColumn) {
            const trimmedTableColumn = String(tableColumn || "").trim();
            const [tableName, columnName] = trimmedTableColumn.split(".");
            const isClassColumn = tablesHeldByClasses.has(tableName) && (columnsByTable[tableName] || []).some((column) => column.column_name == columnName);
            if (isClassColumn) {
                columns.push(getQualifiedColumnName(tableName, columnName));
            }
        });
        orchestrationClass.columns = columns;
        const answeredJoins = Array.isArray(answeredOrchestration?.joins) ? answeredOrchestration.joins : [];
        const joins = answeredJoins.map(readText);
        orchestrationClass.joins = joins.filter(Boolean);
    });
    orchestrationClasses.forEach(function (orchestrationClass) {
        const existingTables = existingTablesByOrchestration[orchestrationClass.label];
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

// the tables of the classes of steps 1 and 2 and the supports of the orchestration classes, from the rest of the answer
function completeOrchestrationProposal(answer, stepProposal, previousStepViews, columnsByTable) {
    const classTables = readClassTables(answer?.classTables, columnsByTable, previousStepViews);
    const answeredOrchestrations = Array.isArray(answer?.orchestrationClasses) ? answer.orchestrationClasses : [];
    attachOrchestrationSupports(stepProposal.items, answeredOrchestrations, columnsByTable, classTables);
    const tablesByClassId = {};
    previousStepViews.forEach(function (stepView) {
        getStepEntities(stepView).forEach(function (entity) {
            const entityTables = classTables[getDecidedClassLabel(entity, stepView)];
            if (entityTables) {
                tablesByClassId[entity.id] = entityTables;
            }
        });
    });
    stepProposal.tablesByClassId = tablesByClassId;
}

// step 3 of the workflow: the tables of the classes of steps 1 and 2, then the orchestration classes of the business joining
// them (events, processes, relationships), explicit or implicit, read and classified as the classes of steps 1 and 2
const orchestrationsStep = {
    step: "orchestrations",
    promptName: "orchestrations_identification",
    previousSteps: ["masterData", "coreReferenceData"],
    answeredListName: "orchestrationClasses",
    modelPhaseText: "the model names the tables of the classes and the orchestration classes, about a minute",
    completeProposal: completeOrchestrationProposal,
};

export { orchestrationsStep };
