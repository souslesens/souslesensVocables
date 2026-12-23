import { getTermSource } from "../../AI/sourcePreparation.js";
import { getStepItems, findByLabel, getNextId, getIds, isUserMade, findParentOption, getUserId, assignIds, getDecidedClassLabel } from "../semantizerState.js";
import { hasClassPerReading, getDefaultReading } from "../classes/classReadings.js";
import { readText } from "../../AI/llm/modelAnswer.js";
import { userIdPrefix, classIdPrefixByStep } from "../semantizer.js";

// the changes acting on the whole entry, naming none of its readings
const wholeEntryChangeNames = ["add_reading", "undo_decision", "remove_entry", "split_entry"];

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
    const parentSource = localClass ? source : getTermSource(preparedSource, "classes", superClass);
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

function readParentOptions(preparedSource, stepView, source, optionInputs) {
    const parentOptions = [];
    for (const optionInput of optionInputs || []) {
        const optionParent = getParentOption(preparedSource, stepView, source, optionInput);
        if (optionParent.error) {
            return { error: optionParent.error };
        }
        parentOptions.push(optionParent.parentOption);
    }
    return { parentOptions };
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

// the item of the AI or the user addition a view entry or relation comes from, as stored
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

// what the user chose for an entry or a relation: on an item of the AI with its status, replaced when what is chosen is his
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
    // a class of the user, or a new class replacing one of the AI, holds only options of the user
    const userClassification = classEdit ? classEdit.classification : getUserClassHolder(storedEntry, classKey).classification;
    const userOptions = userClassification ? userClassification.parentOptions : classEdit.addedSuperClassOptions || [];
    removeItem(userOptions, removedOption.id, function () {
        classEdit.removedSuperClassOptionIds = (classEdit.removedSuperClassOptionIds || []).concat([removedOption.id]);
    });
}

// { summary, entryLabel } of a change of one entry of a step, or { error }: a decision taken or undone, a superclass
// option or a reading added or removed, a class renamed, redefined or replaced by an upper class, the entry removed. The
// entry is found in the step view, the change written on the stored item: in its decision for an item of the AI, in place
// for a user addition
function changeProposalEntry(preparedSource, semantizer, step, stepView, source, changeName, changeInput) {
    const isWholeEntryChange = wholeEntryChangeNames.includes(changeName);
    const found = findProposalReading(stepView, changeInput.entry, isWholeEntryChange ? null : changeInput.reading);
    if (!found.proposalItem) {
        return { error: found.error };
    }
    // the error of an entry with several readings, when the change names none
    if (found.error && !isWholeEntryChange) {
        return { error: found.error };
    }
    const { proposalItem, reading, classification } = found;
    const isUserAddition = Boolean(proposalItem.isUserAddition);
    const storedEntry = findStoredItem(semantizer.aiProposals[step].items, semantizer.userAdditions[step], proposalItem);
    const parentOptions = classification && classification.classKind == "newClass" ? classification.parentOptions : [];
    let summary = null;
    if (changeName == "apply_decision" && changeInput.isLeftToRelations) {
        setChoice(storedEntry, isUserAddition, { readingId: reading.id, superClassId: null, isLeftToRelations: true }, isUserMade(reading));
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
        if (changeInput.isChosenInRelations) {
            retained.isChosenInRelations = true;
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
        const newParents = readParentOptions(preparedSource, stepView, source, changeInput.superClassOptions);
        if (newParents.error) {
            return { error: newParents.error };
        }
        const newParentOptions = newParents.parentOptions;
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
            const classSource = getTermSource(preparedSource, "classes", existingClassIri);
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

export { findStoredItem, getItemDecision, readTableNames, readColumnNames, getUserAdditionList, setChoice, clearChoice, removeItem, addLocalClass, addEntry, changeEntryTables, changeProposalEntry };
