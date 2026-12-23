import { runReadOnlyQuery } from "../../databases/dbConnector.js";
import { askJsonAnswer, readText } from "../../AI/llm/modelAnswer.js";
import { findByLabel, getStepItems, getDecidedReading, findParentOption, getNextId, getIds, getDecidedClassLabel, assignIds } from "../semantizerState.js";
import { getEvidenceText } from "../../AI/databaseReading/sqlEvidence.js";
import { getDefaultReading, hasClassPerReading, layOutReadings } from "./classReadings.js";
import { classifyClasses, readParentOptions } from "./classClassification.js";
import { semantizerModelId, semantizerReasoningEffort, userIdPrefix, classIdPrefixByStep, getUserAdditionList, findStoredItem, getItemDecision } from "../semantizer.js";
import { saveStepProposedAgain } from "../steps/stepProposalSave.js";
import { databaseModel } from "../../../model/databases.js";
import { readTableNames } from "../database/databaseStructure.js";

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
            const evidenceResult = await runReadOnlyQuery(connection, clientDriver, evidenceSql);
            proposalItem.evidence = { purpose: readText(answeredEntry.evidenceQuery.purpose), sql: evidenceSql, ...evidenceResult };
        }
        stepItems.push(proposalItem);
    }
    return stepItems;
}

// the text of what an entry may still be: each reading with its class and every superclass option, the next steps keep
// them all as alternatives
function describeUndecidedEntry(stepView, classStepEntry) {
    const readings = classStepEntry.readings || [getDefaultReading(classStepEntry)];
    const readingClassKeys = readings.map((reading) => reading.classKey);
    const classKeys = [...new Set(readingClassKeys)];
    const classTexts = classKeys.map(function (classKey) {
        const classification = stepView.classificationByClass?.[classKey] || classStepEntry.classification || { classKind: "unclassified" };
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
    const undecidedLine = "- " + classStepEntry.label + ": not decided yet, " + classTexts.join("; or ") + ". " + (classStepEntry.definition || readings[0].definition || "");
    return undecidedLine;
}

// { decidedLines, decidedClasses, changeLogLines } of the entries of a step: one line per entry, an undecided one with
// its alternatives, and the local classes a class may take as superclass
function describeDecidedClassStep(stepView) {
    const decidedLines = [];
    const decidedClasses = [];
    getStepItems(stepView).forEach(function (classStepEntry) {
        // left open by the user: the relations settle its superclass
        if (!classStepEntry.decision || classStepEntry.decision.isLeftToRelations) {
            decidedLines.push(describeUndecidedEntry(stepView, classStepEntry));
            return;
        }
        const readings = classStepEntry.readings || [getDefaultReading(classStepEntry)];
        const reading = getDecidedReading(classStepEntry) || readings[0];
        const classification = stepView.classificationByClass?.[reading.classKey] || classStepEntry.classification || { classKind: "unclassified" };
        // the meaning of the class: the reading picked on an older proposal, else the definition under the superclass chosen
        const isClassPerReading = hasClassPerReading(readings);
        let definition = isClassPerReading ? reading.definition : classStepEntry.definition || reading.definition;
        // a decided entry while unclassified has no class yet
        let classText = "not classified";
        if (classification.classKind == "existingClass") {
            classText = "the upper class " + classification.classLabel;
        } else if (classification.classKind == "newClass") {
            const chosenParent = findParentOption(classification.parentOptions, classStepEntry.decision.superClassId);
            classText = "class " + classification.classLabel + (chosenParent ? ", subClassOf " + chosenParent.parentLabel : "");
            if (chosenParent && !isClassPerReading) {
                definition = chosenParent.definition;
            }
            decidedClasses.push({ label: classification.classLabel, definition: definition });
        }
        const rowText = isClassPerReading && reading.rowIs ? " A row is " + reading.rowIs : "";
        decidedLines.push("- " + classStepEntry.label + ": " + classText + ". " + definition + rowText);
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
    const proposedClasses = await readProposedItems(answeredClasses, databaseSchema.connection, clientDriver, databaseSchema.columnsByTable, getProposalPhaseStep(tellStep, 2));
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
function addUserEntry(semantizer, step, userEntry) {
    const userEntries = getUserAdditionList(semantizer, step);
    userEntry.id = getNextId(userIdPrefix + classIdPrefixByStep[step], getIds(userEntries));
    userEntries.push(userEntry);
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
    const parents = readParentOptions(preparedSource, stepView, source, changeInput.superClassOptions);
    if (parents.error) {
        return { error: parents.error };
    }
    const parentOptions = parents.parentOptions;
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
// in the relations through them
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

export { readProposedItems, describeDecidedClassStep, getProposalPhaseStep, readClassStepProposal, classifyClassStepProposal, addUserEntry, addEntry, changeEntryTables };
