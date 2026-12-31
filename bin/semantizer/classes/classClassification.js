import { getTermSource } from "../../AI/sourcePreparation.js";
import {
    readSemantizerPrompt,
    semantizerModelId,
    semantizerReasoningEffort,
    userIdPrefix,
    getUserAdditionList,
    findStoredItem,
    getItemDecision,
    setChoice,
    clearChoice,
    removeItem,
} from "../semantizer.js";
import { askJsonAnswer, readText } from "../../AI/llm/modelAnswer.js";
import { getTermIri } from "../../AI/ontologyText/ontologyModelReading.js";
import { findByLabel, getStepEntities, getNextId, getIds, isUserMade, findSuperClassOption, getUserId, assignIds } from "../semantizerState.js";
import { findEntityReading, hasClassPerReading, getDefaultReading } from "./classReadings.js";
import { addUserEntity } from "./classStepProposal.js";

const answerHeadingRegex = /^Answer\r?$/m;
const iriBracketsRegex = /^\s*<|>\s*$/g;
// a label reaches the jstree of the classes, which reads it as html
const markupCharacterRegex = /[<>&]/;
const masterDataClassKinds = ["existingClass", "newClass"];
// the prompt asks for at most as many superclasses of a new class
const maxSuperClassOptions = 3;
const fullProbability = 100;

// a number written as text counts, anything else is no probability
function readProbability(givenValue) {
    const givenProbability = Number(givenValue);
    const probability = givenProbability > 0 ? givenProbability : 0;
    return probability;
}

// probabilities whose total is exactly 100: the first, the most probable, takes what the rounding of the others leaves
function normalizeProbabilities(superClassOptions) {
    let probabilityTotal = 0;
    superClassOptions.forEach(function (superClassOption) {
        probabilityTotal += superClassOption.probability;
    });
    let othersTotal = 0;
    superClassOptions.forEach(function (superClassOption, optionIndex) {
        // no probability given: the options share it evenly
        const shareOfTotal = probabilityTotal > 0 ? superClassOption.probability / probabilityTotal : 1 / superClassOptions.length;
        superClassOption.probability = Math.round(shareOfTotal * fullProbability);
        if (optionIndex > 0) {
            othersTotal += superClassOption.probability;
        }
    });
    superClassOptions[0].probability = fullProbability - othersTotal;
}

// the most probable options, at most 3, their probabilities brought back to a total of 100; an option without probability
// next to options with one is left out before the choice
function keepMostProbable(superClassOptions) {
    const hasProbabilities = superClassOptions.some((superClassOption) => superClassOption.probability > 0);
    const probableOptions = hasProbabilities ? superClassOptions.filter((superClassOption) => superClassOption.probability > 0) : superClassOptions;
    // the order of the answer is kept between equal probabilities
    const sortedOptions = probableOptions.sort((superClassOption1, superClassOption2) => superClassOption2.probability - superClassOption1.probability);
    const keptOptions = sortedOptions.slice(0, maxSuperClassOptions);
    normalizeProbabilities(keptOptions);
    return keptOptions;
}

// the imported class written by its label alone, whatever case, when no prefix or IRI was written; null for a label
// none of the upper ontologies holds
function findImportedClassByLabel(writtenClass, preparedSource) {
    const writtenLabel = readText(writtenClass).toLowerCase();
    if (!writtenLabel) {
        return null;
    }
    const sortedImportedIris = Object.keys(preparedSource.classLabelByIri).sort();
    const matchedIri = sortedImportedIris.find((classIri) => preparedSource.classLabelByIri[classIri].toLowerCase() == writtenLabel);
    if (!matchedIri) {
        return null;
    }
    return { id: matchedIri, label: preparedSource.classLabelByIri[matchedIri] };
}

// { id, label } of the class an answer names: an imported class by its IRI or prefixed name, else a class the answer
// declares, a new local class of the source, else an imported class by its label alone; null for a class that does not exist
function findNamedClass(writtenClass, preparedSource, declaredClasses) {
    const classReference = String(writtenClass || "").replace(iriBracketsRegex, "");
    const classIri = getTermIri(classReference, preparedSource.classPrefixes);
    const classLabel = preparedSource.classLabelByIri[classIri];
    if (classLabel !== undefined) {
        const importedClass = { id: classIri, label: classLabel };
        return importedClass;
    }
    const writtenLabel = readText(writtenClass);
    const declaredClass = writtenLabel ? findByLabel(declaredClasses, writtenLabel) : null;
    const namedClass = declaredClass ?? findImportedClassByLabel(writtenClass, preparedSource);
    return namedClass;
}

// classSource is the first checked upper ontology holding the class, the source itself for a local class
function getExistingClassification(existingClass, preparedSource, source) {
    const existingClassification = {
        classKind: "existingClass",
        classId: existingClass.id,
        classLabel: existingClass.label,
        classSource: getTermSource(preparedSource, "classes", existingClass.id) || source,
    };
    return existingClassification;
}

// { classification } or { error }: { classKind: "existingClass", classId, classLabel, classSource } or { classKind: "newClass",
// classLabel, superClassOptions: [{ superClassId, superClassLabel, definition, probability, impact, readings, superClassSource }], split };
// a class the answer itself declares is read as a class of the source
function readClassClassification(answeredEntity, preparedSource, declaredClasses, source) {
    if (!masterDataClassKinds.includes(answeredEntity.classKind)) {
        return { error: "unknown classKind " + JSON.stringify(answeredEntity.classKind) };
    }
    if (answeredEntity.classKind == "existingClass") {
        const existingClass = findNamedClass(answeredEntity.class, preparedSource, declaredClasses);
        if (!existingClass) {
            return { error: "the model named a class that does not exist: " + JSON.stringify(answeredEntity.class) };
        }
        const existingClassification = getExistingClassification(existingClass, preparedSource, source);
        return { classification: existingClassification };
    }
    const newLabel = readText(answeredEntity.newLabel);
    if (!newLabel || markupCharacterRegex.test(newLabel)) {
        return { error: "the model gave a new class without a usable label" };
    }
    // a local class with the label of an imported class only renames it
    const sameLabelImported = findImportedClassByLabel(newLabel, preparedSource);
    if (sameLabelImported) {
        const renamedClassification = getExistingClassification(sameLabelImported, preparedSource, source);
        return { classification: renamedClassification };
    }
    // one superclass, or the ones the model hesitates between, each with the definition that names it
    const parentAnswers = Array.isArray(answeredEntity.parents) ? answeredEntity.parents : [];
    const superClassOptions = [];
    const superClassRefusals = [];
    parentAnswers.forEach(function (parentAnswer) {
        const answeredSuperClass = findNamedClass(parentAnswer.class, preparedSource, declaredClasses);
        if (!answeredSuperClass) {
            superClassRefusals.push("the model named a superclass that does not exist: " + JSON.stringify(parentAnswer.class));
            return;
        }
        const definition = readText(parentAnswer.definition);
        if (!definition) {
            superClassRefusals.push("the model gave a new class without a usable definition");
            return;
        }
        if (superClassOptions.some((superClassOption) => superClassOption.superClassId == answeredSuperClass.id)) {
            return;
        }
        // impact: of the superclass on the ontology; readings: of what a row denotes, the superclass rests on them
        const superClassOption = {
            superClassId: answeredSuperClass.id,
            superClassLabel: answeredSuperClass.label,
            definition: definition,
            probability: readProbability(parentAnswer.probability),
            impact: readText(parentAnswer.impact),
        };
        if (Array.isArray(parentAnswer.readings)) {
            const readingLabels = parentAnswer.readings.map(readText);
            superClassOption.readings = readingLabels.filter((readingLabel) => readingLabel);
        }
        superClassOption.superClassSource = getTermSource(preparedSource, "classes", answeredSuperClass.id) || source;
        superClassOptions.push(superClassOption);
    });
    if (superClassOptions.length == 0) {
        return { error: superClassRefusals[0] || "the model gave a new class without a superclass" };
    }
    const newClassification = { classKind: "newClass", classLabel: newLabel, superClassOptions: keepMostProbable(superClassOptions) };
    const split = readSplit(answeredEntity.split, preparedSource, source, declaredClasses);
    if (split) {
        newClassification.split = split;
    }
    return { classification: newClassification };
}

// { newLabel, definition, reason, superClassOption } of the second class the answer proposes over the same rows, when two
// readings hold at once under disjoint superclasses; null when none is proposed or its superclass is not written
function readSplit(answeredSplit, preparedSource, source, declaredClasses) {
    const newLabel = readText(answeredSplit?.newLabel);
    if (!newLabel) {
        return null;
    }
    const splitParentAnswer = { class: answeredSplit.class, definition: answeredSplit.definition, probability: fullProbability, impact: answeredSplit.impact };
    const splitClassification = readClassClassification({ classKind: "newClass", newLabel: newLabel, parents: [splitParentAnswer] }, preparedSource, declaredClasses, source);
    if (splitClassification.error || splitClassification.classification.classKind != "newClass") {
        return null;
    }
    const splitSuperClassOption = splitClassification.classification.superClassOptions[0];
    const split = { newLabel: newLabel, definition: readText(answeredSplit.definition), reason: readText(answeredSplit.reason), superClassOption: splitSuperClassOption };
    return split;
}

// { classificationByLabel, refusalByLabel } of the labels still to classify, read in one answer of the model
function readClassClassifications(labelsToClassify, answer, preparedSource, source, declaredClasses) {
    const answeredEntities = Array.isArray(answer?.classes) ? answer.classes : [];
    const classificationByLabel = {};
    const refusalByLabel = {};
    labelsToClassify.forEach(function (label) {
        const answeredEntity = findByLabel(answeredEntities, label);
        if (!answeredEntity) {
            refusalByLabel[label] = "no classification given";
            return;
        }
        const readClassification = readClassClassification(answeredEntity, preparedSource, declaredClasses, source);
        if (readClassification.error) {
            refusalByLabel[label] = readClassification.error;
            return;
        }
        classificationByLabel[label] = readClassification.classification;
    });
    return { classificationByLabel, refusalByLabel };
}

// the new local classes one answer declares: another entity may take one as its superclass
function getDeclaredClasses(answer) {
    const answeredEntities = Array.isArray(answer?.classes) ? answer.classes : [];
    const declaredClasses = [];
    answeredEntities.forEach(function (answeredEntity) {
        const newLabel = readText(answeredEntity?.newLabel);
        if (answeredEntity?.classKind != "newClass" || !newLabel || findByLabel(declaredClasses, newLabel)) {
            return;
        }
        declaredClasses.push({ id: newLabel, label: newLabel });
    });
    return declaredClasses;
}

// { classificationByLabel } of the class of each reading of the entities under the upper ontologies of the source, keyed by
// classKey, or { error }; decidedClasses [{ label, definition }] are local classes a class may take as superclass; a label
// the model could not classify after a second turn gets { classKind: "unclassified", reason }
async function classifyClasses(source, domain, entities, decidedClasses, preparedSource, tellStep) {
    const classificationPromptText = readSemantizerPrompt("class_classification");
    // the answer section is moved after the ontologies and the classes, which would stand between it and the question
    const answerSectionStart = classificationPromptText.search(answerHeadingRegex);
    if (answerSectionStart == -1) {
        return { error: "the Answer section is missing from class_classification.md" };
    }
    const classesToClassify = entities.map(function (entity) {
        const readingTexts = entity.readings.map(function (reading) {
            const rowText = reading.rowIs ? " a row is " + reading.rowIs : "";
            const dataText = reading.inData ? " In the data: " + reading.inData : "";
            const readingText = "\n  - reading " + reading.label + ":" + rowText + dataText;
            return readingText;
        });
        const readingsText = entity.readings.length > 1 ? readingTexts.join("") : "";
        return { label: entity.readings[0].classKey, definition: entity.definition + readingsText };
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
    const classificationAnswer = await askJsonAnswer(classificationPrompt, semantizerModelId, semantizerReasoningEffort);
    if (classificationAnswer.error) {
        return { error: classificationAnswer.error };
    }
    const allLabels = classesToClassify.map((classToClassify) => classToClassify.label);
    const decidedLocalClasses = decidedClasses.map((decidedClass) => ({ id: decidedClass.label, label: decidedClass.label }));
    const declaredClasses = decidedLocalClasses.concat(getDeclaredClasses(classificationAnswer.answer));
    const firstClassifications = readClassClassifications(allLabels, classificationAnswer.answer, preparedSource, source, declaredClasses);
    const refusedLabels = Object.keys(firstClassifications.refusalByLabel);
    let correctedClassifications = { classificationByLabel: {}, refusalByLabel: firstClassifications.refusalByLabel };
    if (refusedLabels.length > 0) {
        const refusalTexts = refusedLabels.map((label) => label + ": " + firstClassifications.refusalByLabel[label]);
        const correctionPrompt =
            classificationPrompt +
            "\n# Your first answer\n\n" +
            JSON.stringify(classificationAnswer.answer) +
            "\nThese entries were refused: " +
            refusalTexts.join("; ") +
            ". Answer the same JSON for these classes only, each class written exactly as the upper ontologies write it.\n";
        tellStep("asking the model again for " + refusedLabels.length + " classes not classified");
        const correctionAnswer = await askJsonAnswer(correctionPrompt, semantizerModelId, semantizerReasoningEffort);
        if (!correctionAnswer.error) {
            const correctionDeclaredClasses = declaredClasses.concat(getDeclaredClasses(correctionAnswer.answer));
            correctedClassifications = readClassClassifications(refusedLabels, correctionAnswer.answer, preparedSource, source, correctionDeclaredClasses);
        } else {
            refusedLabels.forEach((label) => (correctedClassifications.refusalByLabel[label] += ", and the second call to the model failed: " + correctionAnswer.error));
        }
    }
    const classificationByLabel = { ...firstClassifications.classificationByLabel, ...correctedClassifications.classificationByLabel };
    const lastRefusals = Object.entries(correctedClassifications.refusalByLabel);
    lastRefusals.forEach(([label, refusal]) => (classificationByLabel[label] = { classKind: "unclassified", reason: refusal }));
    return { classificationByLabel };
}

// the changes acting on the whole entity, naming none of its readings
const wholeEntityChangeNames = ["add_reading", "undo_decision", "remove_entity", "split_entity"];

// { superClassOption } of a class of the upper ontologies, or of a local class added by the chat, or { error }: a superclass
// the chat proposes must exist in one of them; a local class is identified by its label, as the classification identifies
// the classes it declares
function getSuperClassOption(preparedSource, stepView, source, optionInput) {
    const superClass = readText(optionInput.superClassIri);
    const localClass = findByLabel(stepView.localClasses || [], superClass);
    const superClassSource = localClass ? source : getTermSource(preparedSource, "classes", superClass);
    if (!superClassSource) {
        return { error: JSON.stringify(superClass) + " is neither a class of the upper ontologies nor a local class added with add_local_class, search the upper ontologies for its IRI" };
    }
    const superClassLabel = localClass ? localClass.label : preparedSource.ontologyModels[superClassSource].classes[superClass].label;
    const superClassOption = {
        superClassId: localClass ? localClass.label : superClass,
        superClassLabel: superClassLabel,
        superClassSource: superClassSource,
        definition: readText(optionInput.definition),
        probability: Number(optionInput.probability) || 0,
        impact: readText(optionInput.impact),
    };
    return { superClassOption };
}

function readSuperClassOptions(preparedSource, stepView, source, optionInputs) {
    const superClassOptions = [];
    for (const optionInput of optionInputs || []) {
        const superClassOptionRead = getSuperClassOption(preparedSource, stepView, source, optionInput);
        if (superClassOptionRead.error) {
            return { error: superClassOptionRead.error };
        }
        superClassOptions.push(superClassOptionRead.superClassOption);
    }
    return { superClassOptions };
}

// { summary } or { error }: a local class of the ontology the user needs between an upper class and the entities, as a
// client above the reseller and the individual customer; its own superclass is an upper class or another local class
function addLocalClass(preparedSource, semantizer, step, stepView, source, changeInput) {
    const label = readText(changeInput.newLabel);
    if (!label) {
        return { error: "a local class needs a label" };
    }
    if (findByLabel(stepView.localClasses, label)) {
        return { error: label + " is already a local class" };
    }
    const ownSuperClass = getSuperClassOption(preparedSource, stepView, source, changeInput);
    if (ownSuperClass.error) {
        return { error: ownSuperClass.error };
    }
    const localClasses = getUserAdditionList(semantizer, "localClasses");
    const { superClassId, superClassLabel, superClassSource } = ownSuperClass.superClassOption;
    localClasses.push({
        id: getNextId(userIdPrefix + "c", getIds(localClasses)),
        step: step,
        label: label,
        definition: readText(changeInput.definition),
        superClassId: superClassId,
        superClassLabel: superClassLabel,
        superClassSource: superClassSource,
    });
    const summary = "local class " + label + " added, subClassOf " + superClassLabel;
    return { summary, entityLabel: label };
}

// the edits of the user on one class of an entity of the AI, keyed by classKey as an entity may have a class per reading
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

// the reading added with a class of its own, else the entity: what holds that class in an entity of the user
function getUserClassHolder(storedEntity, classKey) {
    const readingWithOwnClass = storedEntity.readings.find((reading) => reading.classKey == classKey && reading.classification);
    return readingWithOwnClass || storedEntity;
}

// a superclass option the user adds to a class: on his own class, or in the edits of a class of the AI
function storeAddedSuperClassOption(storedEntity, isUserAddition, classKey, superClassOption) {
    if (isUserAddition) {
        getUserClassHolder(storedEntity, classKey).classification.superClassOptions.push(superClassOption);
        return;
    }
    const classEdit = getClassEdit(storedEntity, classKey);
    if (classEdit.classification) {
        classEdit.classification.superClassOptions.push(superClassOption);
        return;
    }
    classEdit.addedSuperClassOptions = (classEdit.addedSuperClassOptions || []).concat([superClassOption]);
}

function storeRemovedSuperClassOption(storedEntity, isUserAddition, classKey, removedOption) {
    const classEdit = isUserAddition ? null : getClassEdit(storedEntity, classKey);
    // a class of the user, or a new class replacing one of the AI, holds only options of the user
    const userClassification = classEdit ? classEdit.classification : getUserClassHolder(storedEntity, classKey).classification;
    const userOptions = userClassification ? userClassification.superClassOptions : classEdit.addedSuperClassOptions || [];
    removeItem(userOptions, removedOption.id, function () {
        classEdit.removedSuperClassOptionIds = (classEdit.removedSuperClassOptionIds || []).concat([removedOption.id]);
    });
}

// { summary, entityLabel } of a change of one entity of a step, or { error }: a decision taken or undone, a superclass
// option or a reading added or removed, a class renamed, redefined or replaced by an upper class, the entity removed. The
// entity is found in the step view, the change written on the stored item: in its decision for an item of the AI, in place
// for a user addition
function changeProposalEntity(preparedSource, semantizer, step, stepView, source, changeName, changeInput) {
    const isWholeEntityChange = wholeEntityChangeNames.includes(changeName);
    const entityReading = findEntityReading(stepView, changeInput.entity, isWholeEntityChange ? null : changeInput.reading);
    if (!entityReading.entity) {
        return { error: entityReading.error };
    }
    // the error of an entity with several readings, when the change names none
    if (entityReading.error && !isWholeEntityChange) {
        return { error: entityReading.error };
    }
    const changeEntity = entityChangeByName[changeName];
    if (!changeEntity) {
        return { error: "unknown change " + changeName };
    }
    const { entity, reading, classification } = entityReading;
    const entityChange = {
        preparedSource: preparedSource,
        semantizer: semantizer,
        step: step,
        stepView: stepView,
        source: source,
        changeInput: changeInput,
        entity: entity,
        reading: reading,
        classification: classification,
        isUserAddition: Boolean(entity.isUserAddition),
        storedEntity: findStoredItem(semantizer.aiProposals[step].items, semantizer.userAdditions[step], entity),
        superClassOptions: classification && classification.classKind == "newClass" ? classification.superClassOptions : [],
    };
    const changed = changeEntity(entityChange);
    if (changed.error) {
        return { error: changed.error };
    }
    return { summary: changed.summary, entityLabel: entity.label };
}

// each change of an entity, { summary } or { error } of the entityChange that changeProposalEntity reads
const entityChangeByName = {
    apply_decision: applyDecision,
    add_superclass_option: addEntitySuperClassOption,
    remove_superclass_option: removeEntitySuperClassOption,
    add_reading: addReading,
    update_class: updateClass,
    undo_decision: undoDecision,
    remove_reading: removeReading,
    remove_entity: removeEntity,
    split_entity: splitEntity,
};

function applyDecision(entityChange) {
    const { changeInput, entity, reading, classification, isUserAddition, storedEntity, superClassOptions } = entityChange;
    if (changeInput.isLeftToRelations) {
        setChoice(storedEntity, isUserAddition, { readingId: reading.id, superClassId: null, isLeftToRelations: true }, isUserMade(reading));
        return { summary: entity.label + " left open until the relations" };
    }
    const chosenSuperClassOption = changeInput.superClass ? findSuperClassOption(superClassOptions, changeInput.superClass) : null;
    if (classification.classKind == "newClass" && !chosenSuperClassOption) {
        const superClassLabels = superClassOptions.map((superClassOption) => superClassOption.superClassLabel);
        return {
            error:
                "name one superclass option of " +
                entity.label +
                ": " +
                superClassLabels.join(", ") +
                "; another class of the upper ontologies, or a local class, is added first with add_superclass_option",
        };
    }
    const retained = { readingId: reading.id, superClassId: chosenSuperClassOption ? chosenSuperClassOption.superClassId : null };
    if (changeInput.isChosenInRelations) {
        retained.isChosenInRelations = true;
    }
    const isUserChoice = isUserMade(reading) || isUserMade(chosenSuperClassOption) || Boolean(entity.isClassReplaced);
    setChoice(storedEntity, isUserAddition, retained, isUserChoice);
    const summary = entity.label + " decided" + (chosenSuperClassOption ? ": subClassOf " + chosenSuperClassOption.superClassLabel : "");
    return { summary };
}

function addEntitySuperClassOption(entityChange) {
    const { preparedSource, stepView, source, changeInput, entity, reading, classification, isUserAddition, storedEntity, superClassOptions } = entityChange;
    if (classification.classKind != "newClass") {
        return { error: "the class of " + entity.label + " is " + classification.classKind + ", it takes no superclass option" };
    }
    const superClassOptionRead = getSuperClassOption(preparedSource, stepView, source, changeInput);
    if (superClassOptionRead.error) {
        return { error: superClassOptionRead.error };
    }
    if (findSuperClassOption(superClassOptions, superClassOptionRead.superClassOption.superClassId)) {
        return { error: superClassOptionRead.superClassOption.superClassLabel + " is already an option" };
    }
    const addedOption = { id: getUserId([superClassOptions]), ...superClassOptionRead.superClassOption };
    storeAddedSuperClassOption(storedEntity, isUserAddition, reading.classKey, addedOption);
    const summary = addedOption.superClassLabel + " added as a superclass option of " + entity.label;
    return { summary };
}

function removeEntitySuperClassOption(entityChange) {
    const { changeInput, entity, reading, isUserAddition, storedEntity, superClassOptions } = entityChange;
    const removedSuperClassOption = findSuperClassOption(superClassOptions, changeInput.superClass);
    if (!removedSuperClassOption) {
        return { error: "no superclass option " + JSON.stringify(changeInput.superClass) + " for " + entity.label };
    }
    storeRemovedSuperClassOption(storedEntity, isUserAddition, reading.classKey, removedSuperClassOption);
    // a decision on the removed superclass is undone
    if (entity.decision?.superClassId == removedSuperClassOption.superClassId) {
        clearChoice(storedEntity, isUserAddition);
    }
    const summary = removedSuperClassOption.superClassLabel + " removed from the superclass options of " + entity.label;
    return { summary };
}

function addReading(entityChange) {
    const { preparedSource, stepView, source, changeInput, entity, classification, isUserAddition, storedEntity, superClassOptions } = entityChange;
    const readingLabel = readText(changeInput.newLabel);
    if (!readingLabel || findByLabel(entity.readings, readingLabel)) {
        return { error: "a new reading needs a label of its own" };
    }
    const superClassOptionsRead = readSuperClassOptions(preparedSource, stepView, source, changeInput.superClassOptions);
    if (superClassOptionsRead.error) {
        return { error: superClassOptionsRead.error };
    }
    const newSuperClassOptions = superClassOptionsRead.superClassOptions;
    const isClassPerReading = hasClassPerReading(entity.readings);
    const classKey = isClassPerReading ? entity.label + ", read as " + readingLabel.toLowerCase() : entity.readings[0].classKey;
    const addedReading = {
        id: getUserId([entity.readings]),
        label: readingLabel,
        rowIs: readText(changeInput.rowIs),
        inData: readText(changeInput.inData),
        askBusiness: readText(changeInput.askBusiness),
        definition: readText(changeInput.definition),
        classKey: classKey,
    };
    const hasOwnClass = isClassPerReading || classification.classKind != "newClass";
    if (hasOwnClass) {
        assignIds(newSuperClassOptions, userIdPrefix);
        addedReading.classification = { classKind: "newClass", classLabel: entity.label, superClassOptions: newSuperClassOptions };
    }
    if (isUserAddition) {
        storedEntity.readings.push(addedReading);
    } else {
        const decision = getItemDecision(storedEntity);
        decision.addedReadings = (decision.addedReadings || []).concat([addedReading]);
    }
    if (!hasOwnClass) {
        // the reading brings its superclasses to the class it shares
        const addedSuperClassOptions = newSuperClassOptions.filter((newSuperClassOption) => !findSuperClassOption(superClassOptions, newSuperClassOption.superClassId));
        assignIds(addedSuperClassOptions, userIdPrefix, getIds(superClassOptions));
        addedSuperClassOptions.forEach((addedSuperClassOption) => storeAddedSuperClassOption(storedEntity, isUserAddition, classKey, addedSuperClassOption));
    }
    const summary = "reading " + readingLabel + " added to " + entity.label;
    return { summary };
}

function updateClass(entityChange) {
    const { preparedSource, changeInput, entity, reading, classification, isUserAddition, storedEntity } = entityChange;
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
        replacingClassification = { classKind: "newClass", classLabel: newLabel, superClassOptions: [] };
    }
    if (isUserAddition) {
        const classHolder = getUserClassHolder(storedEntity, reading.classKey);
        if (replacingClassification && !classHolder.replacedClassification) {
            classHolder.replacedClassification = classHolder.classification;
        }
        if (replacingClassification) {
            classHolder.classification = replacingClassification;
        } else if (newLabel) {
            classHolder.classification.classLabel = newLabel;
        }
    } else {
        const classEdit = getClassEdit(storedEntity, reading.classKey);
        if (replacingClassification) {
            classEdit.classification = replacingClassification;
        } else if (newLabel && classEdit.classification) {
            classEdit.classification.classLabel = newLabel;
        } else if (newLabel) {
            classEdit.label = newLabel;
        }
        if (replacingClassification && storedEntity.decision.status) {
            storedEntity.decision.status = "replaced";
        }
    }
    // a superclass decided before no longer belongs to the class
    if (replacingClassification && replacingClassification.classKind != "newClass" && entity.decision?.readingId == reading.id) {
        storedEntity.decision.retained.superClassId = null;
    }
    if (definition) {
        const userReadings = isUserAddition ? storedEntity.readings : storedEntity.decision?.addedReadings || [];
        const userReading = userReadings.find((candidateReading) => candidateReading.id == reading.id);
        if (userReading) {
            userReading.definition = definition;
        } else {
            const decision = getItemDecision(storedEntity);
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
    const summary = "class of " + entity.label + ": " + changedTexts.join(", ");
    return { summary };
}

function undoDecision(entityChange) {
    const { semantizer, step, entity, isUserAddition, storedEntity } = entityChange;
    // a class born of a split goes back into the proposal of the class it came from
    if (storedEntity.splitFromId) {
        const userEntities = semantizer.userAdditions[step];
        userEntities.splice(userEntities.indexOf(storedEntity), 1);
        return { summary: "split of " + (entity.splitFrom || "a removed class") + " undone: " + entity.label + " removed" };
    }
    if (!entity.decision && !entity.isClassReplaced) {
        return { error: entity.label + " is not decided" };
    }
    const classHolders = isUserAddition ? [storedEntity].concat(storedEntity.readings) : [];
    classHolders.forEach(function (classHolder) {
        if (!classHolder.replacedClassification) {
            return;
        }
        classHolder.classification = classHolder.replacedClassification;
        delete classHolder.replacedClassification;
    });
    Object.values(storedEntity.decision?.classEdits || {}).forEach((classEdit) => delete classEdit.classification);
    clearChoice(storedEntity, isUserAddition);
    const summary = "decision on " + entity.label + " undone, back to the classes proposed";
    return { summary };
}

function removeReading(entityChange) {
    const { entity, reading, isUserAddition, storedEntity } = entityChange;
    if (entity.readings.length == 1) {
        return { error: entity.label + " has a single reading, remove the entity itself" };
    }
    const userReadings = isUserAddition ? storedEntity.readings : getItemDecision(storedEntity).addedReadings || [];
    removeItem(userReadings, reading.id, function () {
        storedEntity.decision.removedReadingIds = (storedEntity.decision.removedReadingIds || []).concat([reading.id]);
    });
    if (entity.decision?.readingId == reading.id) {
        clearChoice(storedEntity, isUserAddition);
    }
    const summary = "reading " + reading.label + " removed from " + entity.label;
    return { summary };
}

function removeEntity(entityChange) {
    const { semantizer, step, entity, storedEntity } = entityChange;
    removeItem(semantizer.userAdditions[step] || [], storedEntity.id, function () {
        clearChoice(storedEntity, false);
        getItemDecision(storedEntity).status = "deleted";
    });
    const summary = entity.label + " removed from the proposals";
    return { summary };
}

function splitEntity(entityChange) {
    const { semantizer, step, stepView, entity, classification } = entityChange;
    const split = classification?.split;
    if (!split) {
        return { error: "no second class is proposed for " + entity.label };
    }
    if (entity.decision) {
        return { error: entity.label + " is decided, undo the decision before splitting it" };
    }
    if (findByLabel(getStepEntities(stepView), split.newLabel)) {
        return { error: split.newLabel + " is already an entity" };
    }
    // the second class reads the same rows, decided under the superclass proposed for it
    const splitReading = { id: "r1", ...getDefaultReading({ label: split.newLabel, definition: split.definition }) };
    const splitSuperClassOption = { ...split.superClassOption, id: getUserId([]) };
    addUserEntity(semantizer, step, {
        label: split.newLabel,
        definition: split.definition,
        reason: split.reason,
        evidence: entity.evidence,
        splitFromId: entity.id,
        readings: [splitReading],
        classification: { classKind: "newClass", classLabel: split.newLabel, superClassOptions: [splitSuperClassOption] },
        decision: { retained: { readingId: splitReading.id, superClassId: splitSuperClassOption.superClassId } },
    });
    const summary = entity.label + " split: " + split.newLabel + " added over the same rows, subClassOf " + split.superClassOption.superClassLabel;
    return { summary };
}

export { classifyClasses, readSuperClassOptions, addLocalClass, changeProposalEntity };
