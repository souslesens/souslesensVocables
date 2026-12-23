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
import { findByLabel, getStepEntities, getNextId, getIds, isUserMade, findParentOption, getUserId, assignIds } from "../semantizerState.js";
import { findEntityReading, hasClassPerReading, getDefaultReading } from "./classReadings.js";
import { addUserEntity } from "./classStepProposal.js";

const answerHeadingRegex = /^Answer\r?$/m;
const iriBracketsRegex = /^\s*<|>\s*$/g;
// a label reaches the jstree of the classes, which reads it as html
const markupCharacterRegex = /[<>&]/;
const masterDataClassKinds = ["existingClass", "newClass"];
// the prompt asks for at most as many superclasses of a new class
const maxParentOptions = 3;
const fullProbability = 100;

// a number written as text counts, anything else is no probability
function readProbability(givenValue) {
    const givenProbability = Number(givenValue);
    const probability = givenProbability > 0 ? givenProbability : 0;
    return probability;
}

// probabilities whose total is exactly 100: the first, the most probable, takes what the rounding of the others leaves
function normalizeProbabilities(parentOptions) {
    let probabilityTotal = 0;
    parentOptions.forEach(function (parentOption) {
        probabilityTotal += parentOption.probability;
    });
    let othersTotal = 0;
    parentOptions.forEach(function (parentOption, optionIndex) {
        // no probability given: the options share it evenly
        const shareOfTotal = probabilityTotal > 0 ? parentOption.probability / probabilityTotal : 1 / parentOptions.length;
        parentOption.probability = Math.round(shareOfTotal * fullProbability);
        if (optionIndex > 0) {
            othersTotal += parentOption.probability;
        }
    });
    parentOptions[0].probability = fullProbability - othersTotal;
}

// the most probable options, at most 3, their probabilities brought back to a total of 100; an option without probability
// next to options with one is left out before the choice
function keepMostProbable(parentOptions) {
    const hasProbabilities = parentOptions.some((parentOption) => parentOption.probability > 0);
    const probableOptions = hasProbabilities ? parentOptions.filter((parentOption) => parentOption.probability > 0) : parentOptions;
    // the order of the answer is kept between equal probabilities
    const sortedOptions = probableOptions.sort((parentOption1, parentOption2) => parentOption2.probability - parentOption1.probability);
    const keptOptions = sortedOptions.slice(0, maxParentOptions);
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
// classLabel, parentOptions: [{ parentId, parentLabel, definition, probability, impact, readings, parentSource }], split };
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
    const parentOptions = [];
    const parentRefusals = [];
    parentAnswers.forEach(function (parentAnswer) {
        const parentClass = findNamedClass(parentAnswer.class, preparedSource, declaredClasses);
        if (!parentClass) {
            parentRefusals.push("the model named a superclass that does not exist: " + JSON.stringify(parentAnswer.class));
            return;
        }
        const definition = readText(parentAnswer.definition);
        if (!definition) {
            parentRefusals.push("the model gave a new class without a usable definition");
            return;
        }
        if (parentOptions.some((parentOption) => parentOption.parentId == parentClass.id)) {
            return;
        }
        // impact: of the superclass on the ontology; readings: of what a row denotes, the superclass rests on them
        const parentOption = {
            parentId: parentClass.id,
            parentLabel: parentClass.label,
            definition: definition,
            probability: readProbability(parentAnswer.probability),
            impact: readText(parentAnswer.impact),
        };
        if (Array.isArray(parentAnswer.readings)) {
            const readingLabels = parentAnswer.readings.map(readText);
            parentOption.readings = readingLabels.filter((readingLabel) => readingLabel);
        }
        parentOption.parentSource = getTermSource(preparedSource, "classes", parentClass.id) || source;
        parentOptions.push(parentOption);
    });
    if (parentOptions.length == 0) {
        return { error: parentRefusals[0] || "the model gave a new class without a superclass" };
    }
    const newClassification = { classKind: "newClass", classLabel: newLabel, parentOptions: keepMostProbable(parentOptions) };
    const split = readSplit(answeredEntity.split, preparedSource, source, declaredClasses);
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
    const splitParentAnswer = { class: answeredSplit.class, definition: answeredSplit.definition, probability: fullProbability, impact: answeredSplit.impact };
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
        }
    }
    const classificationByLabel = { ...firstClassifications.classificationByLabel, ...correctedClassifications.classificationByLabel };
    const lastRefusals = Object.entries(correctedClassifications.refusalByLabel);
    lastRefusals.forEach(([label, refusal]) => (classificationByLabel[label] = { classKind: "unclassified", reason: refusal }));
    return { classificationByLabel };
}

// the changes acting on the whole entity, naming none of its readings
const wholeEntityChangeNames = ["add_reading", "undo_decision", "remove_entity", "split_entity"];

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
function addSuperClassOption(storedEntity, isUserAddition, classKey, parentOption) {
    if (isUserAddition) {
        getUserClassHolder(storedEntity, classKey).classification.parentOptions.push(parentOption);
        return;
    }
    const classEdit = getClassEdit(storedEntity, classKey);
    if (classEdit.classification) {
        classEdit.classification.parentOptions.push(parentOption);
        return;
    }
    classEdit.addedSuperClassOptions = (classEdit.addedSuperClassOptions || []).concat([parentOption]);
}

function removeSuperClassOption(storedEntity, isUserAddition, classKey, removedOption) {
    const classEdit = isUserAddition ? null : getClassEdit(storedEntity, classKey);
    // a class of the user, or a new class replacing one of the AI, holds only options of the user
    const userClassification = classEdit ? classEdit.classification : getUserClassHolder(storedEntity, classKey).classification;
    const userOptions = userClassification ? userClassification.parentOptions : classEdit.addedSuperClassOptions || [];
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
    const { entity, reading, classification } = entityReading;
    const isUserAddition = Boolean(entity.isUserAddition);
    const storedEntity = findStoredItem(semantizer.aiProposals[step].items, semantizer.userAdditions[step], entity);
    const parentOptions = classification && classification.classKind == "newClass" ? classification.parentOptions : [];
    let summary = null;
    if (changeName == "apply_decision" && changeInput.isLeftToRelations) {
        setChoice(storedEntity, isUserAddition, { readingId: reading.id, superClassId: null, isLeftToRelations: true }, isUserMade(reading));
        summary = entity.label + " left open until the relations";
    } else if (changeName == "apply_decision") {
        const chosenParent = changeInput.superClass ? findParentOption(parentOptions, changeInput.superClass) : null;
        if (classification.classKind == "newClass" && !chosenParent) {
            const parentLabels = parentOptions.map((parentOption) => parentOption.parentLabel);
            return {
                error:
                    "name one superclass option of " +
                    entity.label +
                    ": " +
                    parentLabels.join(", ") +
                    "; another class of the upper ontologies, or a local class, is added first with add_superclass_option",
            };
        }
        const retained = { readingId: reading.id, superClassId: chosenParent ? chosenParent.parentId : null };
        if (changeInput.isChosenInRelations) {
            retained.isChosenInRelations = true;
        }
        const isUserChoice = isUserMade(reading) || isUserMade(chosenParent) || Boolean(entity.isClassReplaced);
        setChoice(storedEntity, isUserAddition, retained, isUserChoice);
        summary = entity.label + " decided" + (chosenParent ? ": subClassOf " + chosenParent.parentLabel : "");
    } else if (changeName == "add_superclass_option") {
        if (classification.classKind != "newClass") {
            return { error: "the class of " + entity.label + " is " + classification.classKind + ", it takes no superclass option" };
        }
        const optionParent = getParentOption(preparedSource, stepView, source, changeInput);
        if (optionParent.error) {
            return { error: optionParent.error };
        }
        if (findParentOption(parentOptions, optionParent.parentOption.parentId)) {
            return { error: optionParent.parentOption.parentLabel + " is already an option" };
        }
        const addedOption = { id: getUserId([parentOptions]), ...optionParent.parentOption };
        addSuperClassOption(storedEntity, isUserAddition, reading.classKey, addedOption);
        summary = addedOption.parentLabel + " added as a superclass option of " + entity.label;
    } else if (changeName == "remove_superclass_option") {
        const removedParent = findParentOption(parentOptions, changeInput.superClass);
        if (!removedParent) {
            return { error: "no superclass option " + JSON.stringify(changeInput.superClass) + " for " + entity.label };
        }
        removeSuperClassOption(storedEntity, isUserAddition, reading.classKey, removedParent);
        // a decision on the removed superclass is undone
        if (entity.decision?.superClassId == removedParent.parentId) {
            clearChoice(storedEntity, isUserAddition);
        }
        summary = removedParent.parentLabel + " removed from the superclass options of " + entity.label;
    } else if (changeName == "add_reading") {
        const readingLabel = readText(changeInput.newLabel);
        if (!readingLabel || findByLabel(entity.readings, readingLabel)) {
            return { error: "a new reading needs a label of its own" };
        }
        const newParents = readParentOptions(preparedSource, stepView, source, changeInput.superClassOptions);
        if (newParents.error) {
            return { error: newParents.error };
        }
        const newParentOptions = newParents.parentOptions;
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
            assignIds(newParentOptions, userIdPrefix);
            addedReading.classification = { classKind: "newClass", classLabel: entity.label, parentOptions: newParentOptions };
        }
        if (isUserAddition) {
            storedEntity.readings.push(addedReading);
        } else {
            const decision = getItemDecision(storedEntity);
            decision.addedReadings = (decision.addedReadings || []).concat([addedReading]);
        }
        if (!hasOwnClass) {
            // the reading brings its superclasses to the class it shares
            const addedParentOptions = newParentOptions.filter((newParentOption) => !findParentOption(parentOptions, newParentOption.parentId));
            assignIds(addedParentOptions, userIdPrefix, getIds(parentOptions));
            addedParentOptions.forEach((addedParentOption) => addSuperClassOption(storedEntity, isUserAddition, classKey, addedParentOption));
        }
        summary = "reading " + readingLabel + " added to " + entity.label;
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
        summary = "class of " + entity.label + ": " + changedTexts.join(", ");
    } else if (changeName == "undo_decision" && storedEntity.splitFromId) {
        // a class born of a split goes back into the proposal of the class it came from
        const userEntities = semantizer.userAdditions[step];
        userEntities.splice(userEntities.indexOf(storedEntity), 1);
        summary = "split of " + (entity.splitFrom || "a removed class") + " undone: " + entity.label + " removed";
    } else if (changeName == "undo_decision") {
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
        summary = "decision on " + entity.label + " undone, back to the classes proposed";
    } else if (changeName == "remove_reading") {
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
        summary = "reading " + reading.label + " removed from " + entity.label;
    } else if (changeName == "remove_entity") {
        removeItem(semantizer.userAdditions[step] || [], storedEntity.id, function () {
            clearChoice(storedEntity, false);
            getItemDecision(storedEntity).status = "deleted";
        });
        summary = entity.label + " removed from the proposals";
    } else if (changeName == "split_entity") {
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
        const splitParentOption = { ...split.parentOption, id: getUserId([]) };
        addUserEntity(semantizer, step, {
            label: split.newLabel,
            definition: split.definition,
            reason: split.reason,
            evidence: entity.evidence,
            splitFromId: entity.id,
            readings: [splitReading],
            classification: { classKind: "newClass", classLabel: split.newLabel, parentOptions: [splitParentOption] },
            decision: { retained: { readingId: splitReading.id, superClassId: splitParentOption.parentId } },
        });
        summary = entity.label + " split: " + split.newLabel + " added over the same rows, subClassOf " + split.parentOption.parentLabel;
    } else {
        return { error: "unknown change " + changeName };
    }
    return { summary, entityLabel: entity.label };
}

export { classifyClasses, readParentOptions, addLocalClass, changeProposalEntity };
