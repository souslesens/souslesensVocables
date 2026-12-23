import { classSteps, classIdPrefixByStep, userIdPrefix, getEmptySemantizer } from "./semantizer.js";

// the decided view of the semantizer of a database: the shape the pages, the prompts and the chat read, each step with
// the user's decisions applied

// the keys are the first thing a semantizer holds, the readings of the tables may come before them
function hasProposedKeys(semantizer) {
    const hasKeys = Boolean(semantizer?.aiProposals?.primaryKeys);
    return hasKeys;
}

// prefix followed by the number after the highest one the ids taken carry with that prefix
function getNextId(prefix, takenIds) {
    const prefixedIdRegex = new RegExp("^" + prefix + "(\\d+)$");
    let highestNumber = 0;
    takenIds.forEach(function (takenId) {
        const idMatch = String(takenId).match(prefixedIdRegex);
        if (idMatch && Number(idMatch[1]) > highestNumber) {
            highestNumber = Number(idMatch[1]);
        }
    });
    const nextId = prefix + (highestNumber + 1);
    return nextId;
}

function getIds(identifiedItems) {
    const ids = (identifiedItems || []).map((identifiedItem) => identifiedItem.id);
    return ids;
}

// the items of a list without id get the next ids of the prefix, the ids of the list and takenIds counted
function assignIds(items, prefix, takenIds) {
    const allTakenIds = getIds(items).concat(takenIds || []);
    items.forEach(function (item) {
        if (item.id) {
            return;
        }
        item.id = getNextId(prefix, allTakenIds);
        allTakenIds.push(item.id);
    });
}

// the class entities of a new proposal of a step, their readings and superclass options: the class ids follow those of the
// proposal replaced, so that an id the next steps name is never given to another class
function assignClassProposalIds(step, proposal, replacedProposal) {
    const replacedIds = getIds(replacedProposal?.items);
    assignIds(proposal.items, classIdPrefixByStep[step], replacedIds);
    proposal.items.forEach((proposedEntity) => assignIds(proposedEntity.readings, "r"));
    Object.values(proposal.classificationByClass || {}).forEach(function (classification) {
        if (classification.classKind == "newClass") {
            assignIds(classification.superClassOptions, "o");
        }
    });
}

function isUserMade(identifiedItem) {
    const isMadeByUser = String(identifiedItem?.id || "").startsWith(userIdPrefix);
    return isMadeByUser;
}

function getUserId(identifiedLists) {
    const takenIds = [];
    identifiedLists.forEach((identifiedList) => takenIds.push(...getIds(identifiedList)));
    const userId = getNextId(userIdPrefix, takenIds);
    return userId;
}

function isKept(proposedItem) {
    const isDeleted = proposedItem.decision?.status == "deleted";
    return !isDeleted;
}

// what was chosen, as the view gives it: null while pending or for a user addition with nothing chosen yet
function getDecidedChoice(proposedItem) {
    const decision = proposedItem.decision;
    if (!decision || !decision.retained) {
        return null;
    }
    const decidedChoice = { ...decision.retained, status: decision.status || "retained" };
    return decidedChoice;
}

// a list of the AI with the edits of the user: the items he removed left out, those he added after
function getEditedList(proposedItems, removedIds, addedItems) {
    const keptItems = proposedItems.filter((proposedItem) => !removedIds.includes(proposedItem.id));
    const editedList = keptItems.concat(addedItems);
    return editedList;
}

function withoutDecision(proposedItem) {
    const { decision: _decision, ...itemWithoutDecision } = proposedItem;
    return itemWithoutDecision;
}

// the entities of a step view: the master data of step 1, the core reference data of step 2, the orchestration classes of step 3
function getStepEntities(stepView) {
    const stepEntities = stepView.entities;
    return stepEntities;
}

// the reading decided, the first one while undecided
function getDecidedReading(entity) {
    const readings = entity.readings || [];
    const decidedReadingId = entity.decision?.readingId;
    const decidedReading = readings.find((reading) => reading.id == decidedReadingId) || readings[0] || null;
    return decidedReading;
}

// a proposal saved before the classes were keyed by classKey holds its class on the entity
function getEntityClassification(entity, classKey, stepView) {
    const classification = stepView.classificationByClass?.[classKey] || entity.classification || null;
    return classification;
}

// the label of the class of one entity, as the graphs draw it: the class of its decided reading
function getDecidedClassLabel(entity, stepView) {
    const reading = getDecidedReading(entity);
    if (!reading) {
        return entity.label;
    }
    const classification = getEntityClassification(entity, reading.classKey, stepView);
    const isClassified = classification && (classification.classKind == "newClass" || classification.classKind == "existingClass");
    const decidedClassLabel = isClassified ? classification.classLabel : entity.label;
    return decidedClassLabel;
}

// the class of a classKey with the edits of the user: a class he took instead, or the superclass options he added or
// removed and the label he gave
function getDecidedClassification(proposedClassification, classEdit) {
    if (!classEdit) {
        return proposedClassification;
    }
    if (classEdit.classification) {
        return classEdit.classification;
    }
    if (!proposedClassification || proposedClassification.classKind != "newClass") {
        return proposedClassification;
    }
    const superClassOptions = getEditedList(proposedClassification.superClassOptions, classEdit.removedSuperClassOptionIds || [], classEdit.addedSuperClassOptions || []);
    const decidedClassification = { ...proposedClassification, superClassOptions: superClassOptions };
    if (classEdit.label) {
        decidedClassification.classLabel = classEdit.label;
    }
    return decidedClassification;
}

// a split taken leaves the class it came from: its proposal goes, and the superclass the second class took leaves the
// options of the first, which keeps at least one
function applyTakenSplit(classification) {
    const split = classification?.split;
    if (!split) {
        return classification;
    }
    const { split: _split, ...classificationWithoutSplit } = classification;
    const otherOptions = classification.superClassOptions.filter((superClassOption) => superClassOption.superClassId != split.superClassOption.superClassId);
    if (otherOptions.length > 0) {
        classificationWithoutSplit.superClassOptions = otherOptions;
    }
    return classificationWithoutSplit;
}

// one entity of the AI with its decision applied, null once deleted; its classes go in classificationByClass
function getDecidedProposalEntity(proposedEntity, proposal, splitOriginIds, classificationByClass) {
    if (!isKept(proposedEntity)) {
        return null;
    }
    const decision = proposedEntity.decision || {};
    const definitionByReadingId = decision.definitionByReadingId || {};
    const addedReadings = decision.addedReadings || [];
    const allReadings = getEditedList(proposedEntity.readings, decision.removedReadingIds || [], addedReadings);
    const readings = allReadings.map(function (reading) {
        const { classification: _classification, ...decidedReading } = reading;
        if (definitionByReadingId[reading.id]) {
            decidedReading.definition = definitionByReadingId[reading.id];
        }
        return decidedReading;
    });
    const classEdits = decision.classEdits || {};
    readings.forEach(function (reading, readingIndex) {
        // a reading the user added under a class of its own carries it
        const addedReading = addedReadings.find((candidateReading) => candidateReading.classKey == reading.classKey && candidateReading.classification);
        const proposedClassification = addedReading ? addedReading.classification : proposal.classificationByClass?.[reading.classKey];
        let classification = getDecidedClassification(proposedClassification, classEdits[reading.classKey]);
        if (readingIndex == 0 && splitOriginIds.includes(proposedEntity.id)) {
            classification = applyTakenSplit(classification);
        }
        if (classification) {
            classificationByClass[reading.classKey] = classification;
        }
    });
    const decidedEntity = { ...withoutDecision(proposedEntity), readings: readings, tables: decision.tables || proposedEntity.tables, decision: getDecidedChoice(proposedEntity) };
    if (Object.values(classEdits).some((classEdit) => classEdit.classification)) {
        decidedEntity.isClassReplaced = true;
    }
    return decidedEntity;
}

function getDecidedUserEntity(addition, proposal, classificationByClass) {
    const { classification, replacedClassification, splitFromId, ...decidedEntity } = addition;
    decidedEntity.readings = addition.readings.map(function (reading) {
        const { classification: _classification, replacedClassification: _replacedClassification, ...decidedReading } = reading;
        return decidedReading;
    });
    decidedEntity.decision = getDecidedChoice(addition);
    decidedEntity.isUserAddition = true;
    const hasReplacedReadingClass = addition.readings.some((reading) => reading.replacedClassification);
    if (replacedClassification || hasReplacedReadingClass) {
        decidedEntity.isClassReplaced = true;
    }
    if (splitFromId) {
        const originEntity = (proposal.items || []).find((proposedEntity) => proposedEntity.id == splitFromId);
        decidedEntity.splitFrom = originEntity ? originEntity.label : null;
    }
    // a class added by the user is one class, but for a reading added under a class of its own
    addition.readings.forEach((reading) => (classificationByClass[reading.classKey] = reading.classification || classification));
    return decidedEntity;
}

// the view of a class step: the entities of the AI then those of the user, with their classes, local classes and log
function getDecidedClassStep(step, semantizer) {
    const proposal = semantizer.aiProposals[step];
    const additions = semantizer.userAdditions[step] || [];
    const splitAdditions = additions.filter((addition) => addition.splitFromId);
    const splitOriginIds = splitAdditions.map((addition) => addition.splitFromId);
    const classificationByClass = {};
    const entities = [];
    proposal.items.forEach(function (proposedEntity) {
        const decidedEntity = getDecidedProposalEntity(proposedEntity, proposal, splitOriginIds, classificationByClass);
        if (decidedEntity) {
            entities.push(decidedEntity);
        }
    });
    additions.forEach((addition) => entities.push(getDecidedUserEntity(addition, proposal, classificationByClass)));
    const { items: _items, classificationByClass: _proposedClassifications, tablesByClassId: _tablesByClassId, ...proposalFields } = proposal;
    const localClasses = semantizer.userAdditions.localClasses || [];
    const stepView = {
        ...proposalFields,
        entities: entities,
        classificationByClass: classificationByClass,
        localClasses: localClasses.filter((localClass) => localClass.step == step),
        changeLog: semantizer.changeLog.filter((logLine) => logLine.step == step),
    };
    return stepView;
}

// the current class label of each class id of steps 1 to 3, and the entity label of each orchestration class id
function getClassLabels(semantizerState) {
    const classLabelById = {};
    const orchestrationLabelById = {};
    classSteps.forEach(function (step) {
        const stepView = semantizerState[step];
        if (!stepView) {
            return;
        }
        getStepEntities(stepView).forEach(function (entity) {
            classLabelById[entity.id] = getDecidedClassLabel(entity, stepView);
            if (step == "orchestrations") {
                orchestrationLabelById[entity.id] = entity.label;
            }
        });
    });
    return { classLabelById, orchestrationLabelById };
}

// the id of each class label of steps 1 to 3, the first entity holding it, and of each orchestration class label: what a
// relation or a mapping computed on the labels of the view is stored with
function getClassIds(semantizerState) {
    const { classLabelById, orchestrationLabelById } = getClassLabels(semantizerState);
    const classIdByLabel = {};
    const orchestrationIdByLabel = {};
    Object.entries(classLabelById).forEach(function ([classId, classLabel]) {
        if (!classIdByLabel[classLabel]) {
            classIdByLabel[classLabel] = classId;
        }
    });
    Object.entries(orchestrationLabelById).forEach(([orchestrationId, orchestrationLabel]) => (orchestrationIdByLabel[orchestrationLabel] = orchestrationId));
    return { classIdByLabel, orchestrationIdByLabel };
}

// the tables of a class gathered over its entities, each once; a class without tables gets no key, it takes part in no relation
function addClassTables(classTables, classLabel, tables) {
    const existingTables = classTables[classLabel] || [];
    const newTables = tables.filter((table) => !existingTables.includes(table));
    if (existingTables.length + newTables.length > 0) {
        classTables[classLabel] = existingTables.concat(newTables);
    }
}

// the tables holding each class of steps 1 and 2 by class label: those the user set, else those step 3 named, else those
// the entity was proposed with; { classTables, classesWithoutTables }
function getClassTables(semantizer, classLabelById) {
    const tablesByClassId = semantizer.aiProposals.orchestrations.tablesByClassId || {};
    const classTables = {};
    const classLabels = [];
    ["masterData", "coreReferenceData"].forEach(function (step) {
        const proposedEntities = semantizer.aiProposals[step] ? semantizer.aiProposals[step].items.filter(isKept) : [];
        const additions = semantizer.userAdditions[step] || [];
        const proposedEntityTables = proposedEntities.map((proposedEntity) => ({
            id: proposedEntity.id,
            tables: proposedEntity.decision?.tables || tablesByClassId[proposedEntity.id] || proposedEntity.tables || [],
        }));
        const userEntityTables = additions.map((addition) => ({ id: addition.id, tables: addition.tables || tablesByClassId[addition.id] || [] }));
        const stepEntityTables = proposedEntityTables.concat(userEntityTables);
        stepEntityTables.forEach(function (entityTables) {
            const classLabel = classLabelById[entityTables.id];
            if (!classLabel) {
                return;
            }
            classLabels.push(classLabel);
            addClassTables(classTables, classLabel, entityTables.tables);
        });
    });
    const labelsWithoutTables = classLabels.filter((classLabel) => !classTables[classLabel]);
    const classesWithoutTables = [...new Set(labelsWithoutTables)];
    return { classTables, classesWithoutTables };
}

function getDecidedRelationOption(option, classLabelById) {
    if (!option.assumes) {
        return option;
    }
    const assumptions = option.assumes.map((assumption) => ({ class: classLabelById[assumption.classId] || assumption.classId, superClass: assumption.superClass }));
    const decidedOption = { ...option, assumes: assumptions };
    return decidedOption;
}

// a relation of the AI or of the user named by its class labels, null when one of its classes or its orchestration class is gone
function getDecidedRelation(relation, classLabelById, orchestrationLabelById, isUserAddition) {
    const fromClass = classLabelById[relation.fromClassId];
    const toClass = classLabelById[relation.toClassId];
    const viaOrchestration = relation.viaOrchestrationId ? orchestrationLabelById[relation.viaOrchestrationId] : null;
    if (!fromClass || !toClass || viaOrchestration === undefined) {
        return null;
    }
    const decision = relation.decision || {};
    const options = getEditedList(relation.propertyOptions, decision.removedPropertyOptionIds || [], decision.addedPropertyOptions || []);
    const { fromClassId: _fromClassId, toClassId: _toClassId, viaOrchestrationId: _viaOrchestrationId, ...relationFields } = withoutDecision(relation);
    const decidedRelation = {
        ...relationFields,
        fromClass: fromClass,
        toClass: toClass,
        viaOrchestration: viaOrchestration,
        propertyOptions: options.map((option) => getDecidedRelationOption(option, classLabelById)),
        decision: getDecidedChoice(relation),
    };
    if (isUserAddition) {
        decidedRelation.isUserAddition = true;
    }
    return decidedRelation;
}

function getDecidedRelationsStep(semantizer, classLabelById, orchestrationLabelById) {
    const { items: storedRelations, ...proposalFields } = semantizer.aiProposals.relations;
    const keptRelations = storedRelations.filter(isKept);
    const proposedRelations = keptRelations.map((relation) => getDecidedRelation(relation, classLabelById, orchestrationLabelById, false));
    const userRelations = (semantizer.userAdditions.relations || []).map((relation) => getDecidedRelation(relation, classLabelById, orchestrationLabelById, true));
    const allRelations = proposedRelations.concat(userRelations);
    const relations = allRelations.filter(Boolean);
    const relationsView = { ...proposalFields, relations: relations, changeLog: semantizer.changeLog.filter((logLine) => logLine.step == "relations") };
    return relationsView;
}

// step 3 writes the columns of an implicit orchestration class as table.column
function getTableOfColumn(tableColumn) {
    const [tableName] = tableColumn.split(".");
    return tableName;
}

// the classes of steps 1 to 3 with the table holding their objects, its main one first as step 3 named it; an implicit
// orchestration class has no table, its row is the table of its columns. A class several entities take is mapped once
function getMappedClasses(semantizerState, orchestrationsView) {
    const mappedClassList = { mappedClasses: [], classesWithoutTables: [] };
    [semantizerState.masterData, semantizerState.coreReferenceData].forEach(function (stepView) {
        getStepEntities(stepView).forEach(function (entity) {
            const classLabel = getDecidedClassLabel(entity, stepView);
            const tables = orchestrationsView.classTables[classLabel] || [];
            addMappedClass(mappedClassList, classLabel, tables, tables[0], false);
        });
    });
    orchestrationsView.entities.forEach(function (orchestrationClass) {
        const classLabel = getDecidedClassLabel(orchestrationClass, orchestrationsView);
        const tables = orchestrationClass.tables || [];
        const implicitRowTable = orchestrationClass.columns?.length > 0 ? getTableOfColumn(orchestrationClass.columns[0]) : null;
        addMappedClass(mappedClassList, classLabel, tables, tables[0] || implicitRowTable, tables.length == 0);
    });
    return mappedClassList;
}

// a class mapped on its row table, once; a class with no row table is named in classesWithoutTables
function addMappedClass(mappedClassList, classLabel, tables, rowTable, isImplicit) {
    if (mappedClassList.mappedClasses.some((mappedClass) => mappedClass.classLabel == classLabel)) {
        return;
    }
    if (!rowTable) {
        mappedClassList.classesWithoutTables.push(classLabel);
        return;
    }
    const otherTables = tables.filter((table) => table != rowTable);
    mappedClassList.mappedClasses.push({ classLabel: classLabel, table: rowTable, otherTables: otherTables, isImplicit: isImplicit });
}

// the columns of a class mapping, its own then those the user mapped by hand, with what the data shows of them, the
// options the user added and the option chosen
function getDecidedColumnMappings(classMapping, evidenceByColumn, classLabelById) {
    const decision = classMapping.decision || {};
    const optionIdByColumns = decision.retained?.optionIdByColumns || {};
    const addedColumnOptions = decision.addedColumnOptions || {};
    const columnMappings = classMapping.columnMappings.concat(decision.addedColumnMappings || []);
    const decidedColumnMappings = columnMappings.map(function (columnMapping) {
        const columnsKey = columnMapping.columns.join(", ");
        const options = columnMapping.options.concat(addedColumnOptions[columnsKey] || []);
        const decidedOptions = options.map(function (option) {
            const { onClassId, ...decidedOption } = option;
            decidedOption.onClass = onClassId ? classLabelById[onClassId] || option.onClass : option.onClass;
            return decidedOption;
        });
        const chosenOptionId = optionIdByColumns[columnsKey];
        const decidedColumnMapping = {
            ...columnMapping,
            evidences: columnMapping.columns.map((column) => evidenceByColumn[column]),
            options: decidedOptions,
            decision: chosenOptionId ? { optionId: chosenOptionId } : null,
        };
        return decidedColumnMapping;
    });
    return decidedColumnMappings;
}

function getDecidedMappingStep(semantizer, semantizerState, classLabelById) {
    const { classMappings, ...proposalFields } = semantizer.aiProposals.mapping;
    const columnEvidences = semantizer.computed.columnEvidences || {};
    const decidedClassMappings = [];
    classMappings.forEach(function (classMapping) {
        const classLabel = classLabelById[classMapping.classId];
        // a class gone since the mapping was proposed
        if (!classLabel) {
            return;
        }
        const evidenceByColumn = {};
        (columnEvidences[classMapping.table] || []).forEach((columnEvidence) => (evidenceByColumn[columnEvidence.column] = columnEvidence));
        const columnMappings = getDecidedColumnMappings(classMapping, evidenceByColumn, classLabelById);
        const mappedByHand = (classMapping.decision?.addedColumnMappings || []).map((columnMapping) => columnMapping.columns[0]);
        const unmappedColumns = classMapping.unmappedColumns.filter((unmappedColumn) => !mappedByHand.includes(unmappedColumn.column));
        const rowResources = classMapping.rowResources.filter((rowResource) => classLabelById[rowResource.classId]);
        const decidedChoice = getDecidedChoice(classMapping);
        decidedClassMappings.push({
            ...withoutDecision(classMapping),
            classLabel: classLabel,
            rowResources: rowResources.map((rowResource) => ({ classLabel: classLabelById[rowResource.classId], via: rowResource.via })),
            columnMappings: columnMappings,
            unmappedColumns: unmappedColumns.map((unmappedColumn) => ({ ...unmappedColumn, evidence: evidenceByColumn[unmappedColumn.column] })),
            decision: decidedChoice ? { instance: decidedChoice.instance, status: decidedChoice.status } : null,
        });
    });
    const mappingView = {
        ...proposalFields,
        classMappings: decidedClassMappings,
        classesWithoutTables: getMappedClasses(semantizerState, semantizerState.orchestrations).classesWithoutTables,
        changeLog: semantizer.changeLog.filter((logLine) => logLine.step == "mapping"),
    };
    return mappingView;
}

// the keys of the AI not deleted, a primary key with what reading its repeated values showed, the pairs refused by the
// model and by the checks together
function getDecidedKeys(semantizer) {
    const aiProposals = semantizer.aiProposals;
    const repeatedValueChecks = semantizer.computed.repeatedValueChecks || {};
    const keptPrimaryKeys = aiProposals.primaryKeys.filter(isKept);
    const primaryKeys = keptPrimaryKeys.map(function (primaryKey) {
        const reasonTexts = [primaryKey.reason, repeatedValueChecks[primaryKey.table]].filter(Boolean);
        return { table: primaryKey.table, columns: primaryKey.columns, reason: reasonTexts.join(" ") };
    });
    const keptForeignKeys = aiProposals.foreignKeys.filter(isKept);
    const decidedKeys = {
        primaryKeys: primaryKeys,
        tablesWithoutIdentifier: aiProposals.tablesWithoutIdentifier || [],
        foreignKeys: keptForeignKeys.map(withoutDecision),
        rejectedPairs: (aiProposals.rejectedPairs || []).concat(semantizer.computed.rejectedPairs || []),
        model: aiProposals.model,
        detectedAt: aiProposals.detectedAt,
    };
    if (aiProposals.tableGroups) {
        decidedKeys.tableGroups = aiProposals.tableGroups;
    }
    return decidedKeys;
}

// the semantizer as the pages, the prompts and the chat read it, null before the keys: each step with the items of the
// AI not deleted then those of the user, the decisions applied, classes named by their current label. The one place
// where the stored semantizer is read as decided
function getSemantizerState(storedSemantizer) {
    if (!hasProposedKeys(storedSemantizer)) {
        return null;
    }
    // the view shares nothing with what is stored: a reader changing it changes nothing written
    const semantizer = { ...getEmptySemantizer(), ...structuredClone(storedSemantizer) };
    const semantizerState = getDecidedKeys(semantizer);
    classSteps.forEach(function (step) {
        if (semantizer.aiProposals[step]) {
            semantizerState[step] = getDecidedClassStep(step, semantizer);
        }
    });
    const { classLabelById, orchestrationLabelById } = getClassLabels(semantizerState);
    const orchestrationsView = semantizerState.orchestrations;
    if (orchestrationsView) {
        const { classTables, classesWithoutTables } = getClassTables(semantizer, classLabelById);
        orchestrationsView.classTables = classTables;
        orchestrationsView.classesWithoutTables = classesWithoutTables;
    }
    if (semantizer.aiProposals.relations) {
        semantizerState.relations = getDecidedRelationsStep(semantizer, classLabelById, orchestrationLabelById);
    }
    if (semantizer.aiProposals.mapping && orchestrationsView && semantizerState.coreReferenceData) {
        semantizerState.mapping = getDecidedMappingStep(semantizer, semantizerState, classLabelById);
    }
    return semantizerState;
}

// the proposals of steps 1 to 3 made so far, the steps whose entities are classes
function getClassStepViewList(semantizerState) {
    const classStepViews = [semantizerState.masterData, semantizerState.coreReferenceData, semantizerState.orchestrations];
    const classStepViewList = classStepViews.filter((classStepView) => classStepView);
    return classStepViewList;
}

function findByLabel(labelledEntities, label) {
    const lowerCaseLabel = String(label).toLowerCase();
    const labelledEntity = labelledEntities.find((entity) => entity && String(entity.label).toLowerCase() == lowerCaseLabel);
    return labelledEntity;
}

function findSuperClassOption(superClassOptions, superClass) {
    const lowerCaseSuperClass = String(superClass).toLowerCase();
    const superClassOption = superClassOptions.find((option) => option.superClassId == superClass || String(option.superClassLabel).toLowerCase() == lowerCaseSuperClass);
    return superClassOption;
}

export {
    hasProposedKeys,
    getNextId,
    getIds,
    assignIds,
    assignClassProposalIds,
    isUserMade,
    getUserId,
    isKept,
    getStepEntities,
    getDecidedReading,
    getEntityClassification,
    getDecidedClassLabel,
    getClassLabels,
    getClassIds,
    addClassTables,
    getTableOfColumn,
    getMappedClasses,
    getSemantizerState,
    getClassStepViewList,
    findByLabel,
    findSuperClassOption,
};
