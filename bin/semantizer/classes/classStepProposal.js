import { runReadOnlyQuery } from "../../databases/dbConnector.js";
import { askJsonAnswer, readText } from "../../AI/llm/modelAnswer.js";
import { findByLabel, getStepEntities, getDecidedReading, getEntityClassification, findSuperClassOption, getNextId, getIds, getDecidedClassLabel, assignIds } from "../semantizerState.js";
import { getEvidenceText } from "../../AI/databaseReading/sqlEvidence.js";
import { getDefaultReading, hasClassPerReading, layOutReadings } from "./classReadings.js";
import { classifyClasses, readSuperClassOptions } from "./classClassification.js";
import { semantizerModelId, semantizerReasoningEffort, userIdPrefix, classIdPrefixByStep, getUserAdditionList, findStoredItem, getItemDecision } from "../semantizer.js";
import { saveStepProposedAgain } from "../steps/stepProposals.js";
import { databaseModel } from "../../../model/databases.js";
import { readTableNames, readAnsweredTables } from "../database/databaseStructure.js";

// the entities the model answered, one per label, with the data of their evidence query read
async function readProposedEntities(answeredEntities, connection, clientDriver, columnsByTable, tellStep) {
    const entities = [];
    for (const answeredEntity of answeredEntities) {
        if (!answeredEntity || !readText(answeredEntity.label) || findByLabel(entities, answeredEntity.label)) {
            continue;
        }
        const tables = readAnsweredTables(answeredEntity.tables, columnsByTable);
        const entity = { label: readText(answeredEntity.label), definition: readText(answeredEntity.definition), reason: readText(answeredEntity.reason), tables: tables };
        // a core reference data names the master data it is about
        if (answeredEntity.aboutMasterData) {
            entity.aboutMasterData = readText(answeredEntity.aboutMasterData);
        }
        const evidenceSql = readText(answeredEntity.evidenceQuery?.sql);
        if (evidenceSql) {
            tellStep("reading the data showing what a row of " + entity.label + " denotes");
            const evidenceResult = await runReadOnlyQuery(connection, clientDriver, evidenceSql);
            entity.evidence = { purpose: readText(answeredEntity.evidenceQuery.purpose), sql: evidenceSql, ...evidenceResult };
        }
        entities.push(entity);
    }
    return entities;
}

// the text of what an entity may still be: each reading with its class and every superclass option, the next steps keep
// them all as alternatives
function describeUndecidedEntity(stepView, entity) {
    const readings = entity.readings || [getDefaultReading(entity)];
    const readingClassKeys = readings.map((reading) => reading.classKey);
    const classKeys = [...new Set(readingClassKeys)];
    const classTexts = classKeys.map(function (classKey) {
        const classification = getEntityClassification(entity, classKey, stepView) || { classKind: "unclassified" };
        let classText = "not classified";
        if (classification.classKind == "existingClass") {
            classText = "the upper class " + classification.classLabel;
        } else if (classification.classKind == "newClass") {
            const optionTexts = classification.superClassOptions.map((superClassOption) => superClassOption.superClassLabel + " " + superClassOption.probability + "%");
            classText = "class " + classification.classLabel + (optionTexts.length > 0 ? ", subClassOf one of " + optionTexts.join(", ") : "");
        }
        // the rows each class reads: all of them when the readings share the class
        const classReadings = readings.filter((reading) => reading.classKey == classKey && reading.rowIs);
        const rowTexts = classReadings.map((reading) => reading.rowIs);
        const rowsText = rowTexts.length > 0 ? " (a row is " + rowTexts.join(" Or ") + ")" : "";
        return classText + rowsText;
    });
    const undecidedLine = "- " + entity.label + ": not decided yet, " + classTexts.join("; or ") + ". " + (entity.definition || readings[0].definition || "");
    return undecidedLine;
}

// { decidedLines, decidedClasses, changeLogLines } of the entities of a step: one line per entity, an undecided one with
// its alternatives, and the local classes a class may take as superclass
function describeDecidedClassStep(stepView) {
    const decidedLines = [];
    const decidedClasses = [];
    getStepEntities(stepView).forEach(function (entity) {
        // left open by the user: the relations settle its superclass
        if (!entity.decision || entity.decision.isLeftToRelations) {
            decidedLines.push(describeUndecidedEntity(stepView, entity));
            return;
        }
        const readings = entity.readings || [getDefaultReading(entity)];
        const reading = getDecidedReading(entity) || readings[0];
        const classification = getEntityClassification(entity, reading.classKey, stepView) || { classKind: "unclassified" };
        // the meaning of the class: the reading picked on an older proposal, else the definition under the superclass chosen
        const isClassPerReading = hasClassPerReading(readings);
        let definition = isClassPerReading ? reading.definition : entity.definition || reading.definition;
        // a decided entity while unclassified has no class yet
        let classText = "not classified";
        if (classification.classKind == "existingClass") {
            classText = "the upper class " + classification.classLabel;
        } else if (classification.classKind == "newClass") {
            const chosenSuperClassOption = findSuperClassOption(classification.superClassOptions, entity.decision.superClassId);
            classText = "class " + classification.classLabel + (chosenSuperClassOption ? ", subClassOf " + chosenSuperClassOption.superClassLabel : "");
            if (chosenSuperClassOption && !isClassPerReading) {
                definition = chosenSuperClassOption.definition;
            }
            decidedClasses.push({ label: classification.classLabel, definition: definition });
        }
        const rowText = isClassPerReading && reading.rowIs ? " A row is " + reading.rowIs : "";
        decidedLines.push("- " + entity.label + ": " + classText + ". " + definition + rowText);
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

// { answer, stepProposal } or { error }: phases 1 and 2 of steps 2 and 3, the classes the model answers in answeredListName,
// with the data of their evidence query read
async function readClassStepProposal(prompt, modelPhaseText, answeredListName, databaseSchema, tellStep) {
    const clientDriver = databaseModel.getClientDriver(databaseSchema.database.driver);
    getProposalPhaseStep(tellStep, 1)(modelPhaseText);
    const stepAnswer = await askJsonAnswer(prompt, semantizerModelId, semantizerReasoningEffort);
    if (stepAnswer.error) {
        return { error: stepAnswer.error };
    }
    const answeredList = stepAnswer.answer?.[answeredListName];
    const answeredClasses = Array.isArray(answeredList) ? answeredList : [];
    const proposedClasses = await readProposedEntities(answeredClasses, databaseSchema.connection, clientDriver, databaseSchema.columnsByTable, getProposalPhaseStep(tellStep, 2));
    const stepProposal = { items: proposedClasses, classificationByClass: {}, model: semantizerModelId, proposedAt: new Date().toISOString() };
    return { answer: stepAnswer.answer, stepProposal: stepProposal };
}

// { semantizerState, droppedRelationsText } or { error }: phases 3 and 4 of steps 2 and 3, the readings of the proposed
// classes laid out and their classes classified, then the proposal written in the mapping in place of the one before
async function classifyClassStepProposal(step, stepProposal, domain, decidedClasses, source, databaseId, databaseSchema, preparedSource, tellStep) {
    const proposedClasses = stepProposal.items;
    if (proposedClasses.length > 0) {
        const clientDriver = databaseModel.getClientDriver(databaseSchema.database.driver);
        await layOutReadings(proposedClasses, domain, databaseSchema.connection, clientDriver, getProposalPhaseStep(tellStep, 3));
        const classified = await classifyClasses(source, domain, proposedClasses, decidedClasses, preparedSource, getProposalPhaseStep(tellStep, 4));
        if (classified.error) {
            return { error: classified.error };
        }
        stepProposal.classificationByClass = classified.classificationByLabel;
    }
    const proposedAgain = await saveStepProposedAgain(source, databaseId, step, stepProposal, databaseSchema.schema);
    return proposedAgain;
}

// a class the user adds to a step, after those of the AI, with the next id of his classes of the step
function addUserEntity(semantizer, step, userEntity) {
    const userEntities = getUserAdditionList(semantizer, step);
    userEntity.id = getNextId(userIdPrefix + classIdPrefixByStep[step], getIds(userEntities));
    userEntities.push(userEntity);
}

// { summary, entityLabel } of a class or an orchestration class the user adds, with its tables and its superclass options, or { error }
function addEntity(preparedSource, semantizer, step, stepView, source, changeInput, columnsByTable) {
    const label = readText(changeInput.newLabel);
    if (!label) {
        return { error: "a new class needs a label" };
    }
    const lowerCaseLabel = label.toLowerCase();
    const isClassLabelTaken = getStepEntities(stepView).some((entity) => getDecidedClassLabel(entity, stepView).toLowerCase() == lowerCaseLabel);
    if (findByLabel(getStepEntities(stepView), label) || isClassLabelTaken) {
        return { error: label + " is already in the step" };
    }
    const tableNames = readTableNames(changeInput.tables, columnsByTable);
    if (tableNames.error) {
        return { error: tableNames.error };
    }
    const superClassOptionsRead = readSuperClassOptions(preparedSource, stepView, source, changeInput.superClassOptions);
    if (superClassOptionsRead.error) {
        return { error: superClassOptionsRead.error };
    }
    const superClassOptions = superClassOptionsRead.superClassOptions;
    assignIds(superClassOptions, userIdPrefix);
    const definition = readText(changeInput.definition);
    const addedEntity = {
        label: label,
        definition: definition,
        reason: readText(changeInput.rationale),
        readings: [{ id: "r1", ...getDefaultReading({ label: label, definition: definition }) }],
        classification: { classKind: "newClass", classLabel: label, superClassOptions: superClassOptions },
        decision: { retained: null },
    };
    // without tables, those step 3 names for it
    if (tableNames.tables.length > 0) {
        addedEntity.tables = tableNames.tables;
    }
    addUserEntity(semantizer, step, addedEntity);
    const tablesText = tableNames.tables.length > 0 ? ", on " + tableNames.tables.join(", ") : "";
    const summary = label + " added" + tablesText;
    return { summary, entityLabel: label };
}

// { summary, entityLabel } of the tables of an entity the user changes, or { error }; a class of steps 1 and 2 takes part
// in the relations through them
function changeEntityTables(semantizer, step, stepView, changeInput, columnsByTable) {
    const entity = findByLabel(getStepEntities(stepView), changeInput.entity);
    if (!entity) {
        return { error: "no entity " + JSON.stringify(changeInput.entity) + " in the step" };
    }
    const tableNames = readTableNames(changeInput.tables, columnsByTable);
    if (tableNames.error) {
        return { error: tableNames.error };
    }
    const storedEntity = findStoredItem(semantizer.aiProposals[step].items, semantizer.userAdditions[step], entity);
    // the first table is the main one, whose key names a row of the class
    if (entity.isUserAddition) {
        storedEntity.tables = tableNames.tables;
    } else {
        getItemDecision(storedEntity).tables = tableNames.tables;
    }
    const summary = "tables of " + entity.label + ": " + (tableNames.tables.join(", ") || "none");
    return { summary, entityLabel: entity.label };
}

export { readProposedEntities, describeDecidedClassStep, getProposalPhaseStep, readClassStepProposal, classifyClassStepProposal, addUserEntity, addEntity, changeEntityTables };
