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
import { findByLabel, getStepItems, getNextId, getIds, isUserMade, findParentOption, getUserId, assignIds } from "../semantizerState.js";
import { findProposalReading, hasClassPerReading, getDefaultReading } from "./classReadings.js";
import { addUserEntry } from "./classStepProposal.js";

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
function normalizeProbabilities(weighedItems) {
    let probabilityTotal = 0;
    weighedItems.forEach(function (weighedItem) {
        probabilityTotal += weighedItem.probability;
    });
    let othersTotal = 0;
    weighedItems.forEach(function (weighedItem, itemIndex) {
        // no probability given: the options share it evenly
        const shareOfTotal = probabilityTotal > 0 ? weighedItem.probability / probabilityTotal : 1 / weighedItems.length;
        weighedItem.probability = Math.round(shareOfTotal * fullProbability);
        if (itemIndex > 0) {
            othersTotal += weighedItem.probability;
        }
    });
    weighedItems[0].probability = fullProbability - othersTotal;
}

// the most probable options, at most 3, their probabilities brought back to a total of 100; an option without probability
// next to options with one is left out before the choice
function keepMostProbable(weighedItems) {
    const hasProbabilities = weighedItems.some((weighedItem) => weighedItem.probability > 0);
    const probableItems = hasProbabilities ? weighedItems.filter((weighedItem) => weighedItem.probability > 0) : weighedItems;
    // the order of the answer is kept between equal probabilities
    const sortedItems = probableItems.sort((weighedItem1, weighedItem2) => weighedItem2.probability - weighedItem1.probability);
    const keptItems = sortedItems.slice(0, maxParentOptions);
    normalizeProbabilities(keptItems);
    return keptItems;
}

// the class the same answer declares, a new local class of the source, matched by its label whatever case is written
function findDeclaredClass(writtenClass, declaredClasses) {
    const writtenLabel = String(writtenClass || "")
        .trim()
        .toLowerCase();
    if (!writtenLabel) {
        return null;
    }
    const declaredClass = declaredClasses.find((candidateClass) => candidateClass.label.toLowerCase() == writtenLabel);
    return declaredClass || null;
}

// the imported class written by its label alone, whatever case, when no prefix or IRI was written; null for a label
// none of the upper ontologies holds
function findImportedClassByLabel(writtenClass, preparedSource) {
    const writtenLabel = String(writtenClass || "")
        .trim()
        .toLowerCase();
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
// declares, else an imported class by its label alone; null for a class that does not exist
function findNamedClass(writtenClass, preparedSource, declaredClasses) {
    const classReference = String(writtenClass || "").replace(iriBracketsRegex, "");
    const classIri = getTermIri(classReference, preparedSource.classPrefixes);
    const classLabel = preparedSource.classLabelByIri[classIri];
    if (classLabel !== undefined) {
        const importedClass = { id: classIri, label: classLabel };
        return importedClass;
    }
    const namedClass = findDeclaredClass(writtenClass, declaredClasses) ?? findImportedClassByLabel(writtenClass, preparedSource);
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
function readClassClassification(answeredEntry, preparedSource, declaredClasses, source) {
    if (!masterDataClassKinds.includes(answeredEntry.classKind)) {
        return { error: "unknown classKind " + JSON.stringify(answeredEntry.classKind) };
    }
    if (answeredEntry.classKind == "existingClass") {
        const existingClass = findNamedClass(answeredEntry.class, preparedSource, declaredClasses);
        if (!existingClass) {
            return { error: "the model named a class that does not exist: " + JSON.stringify(answeredEntry.class) };
        }
        const existingClassification = getExistingClassification(existingClass, preparedSource, source);
        return { classification: existingClassification };
    }
    const newLabel = readText(answeredEntry.newLabel);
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
    const parentAnswers = Array.isArray(answeredEntry.parents) ? answeredEntry.parents : [];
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
    const classificationPromptText = readSemantizerPrompt("class_classification");
    // the answer section is moved after the ontologies and the classes, which would stand between it and the question
    const answerSectionStart = classificationPromptText.search(answerHeadingRegex);
    if (answerSectionStart == -1) {
        return { error: "the Answer section is missing from class_classification.md" };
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
    const classificationAnswer = await askJsonAnswer(classificationPrompt, semantizerModelId, semantizerReasoningEffort);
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
        const correctionAnswer = await askJsonAnswer(correctionPrompt, semantizerModelId, semantizerReasoningEffort);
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

// the changes acting on the whole entry, naming none of its readings
const wholeEntryChangeNames = ["add_reading", "undo_decision", "remove_entry", "split_entry"];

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

export { classifyClasses, readParentOptions, addLocalClass, changeProposalEntry };
