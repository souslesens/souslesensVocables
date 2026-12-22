import { getTermIri } from "../../AI/ontologyText/ontologyModelReading.js";

const iriBracketsRegex = /^\s*<|>\s*$/g;
// a label reaches the jstree of the classes, which reads it as html
const markupCharacterRegex = /[<>&]/;
// the prompt asks for at most as many readings of a column
const maxCandidates = 3;
const fullProbability = 100;
const noClassKinds = ["value", "technicalKey"];

function readClassIri(writtenClass, prefixes) {
    const classReference = String(writtenClass || "").replace(iriBracketsRegex, "");
    const classIri = getTermIri(classReference, prefixes);
    return classIri;
}

function getClassLabel(classIri, preparedSource, knownClasses) {
    const knownClass = knownClasses.find((candidateClass) => candidateClass.id == classIri);
    const classLabel = knownClass ? knownClass.label : preparedSource.classLabelByIri[classIri];
    return classLabel;
}

function isFilledText(value) {
    const isFilled = typeof value == "string" && value.trim().length > 0;
    return isFilled;
}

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
    const keptItems = sortedItems.slice(0, maxCandidates);
    if (keptItems.length > 0) {
        normalizeProbabilities(keptItems);
    }
    return keptItems;
}

// { suggestion } or { error }: a class the model names must exist and a new class must be whole, whatever it wrote
// the class the same answer declares, a new local class of the source, matched by its label whatever case is written
function findDeclaredClass(writtenClass, declaredClasses) {
    if (!Array.isArray(declaredClasses)) {
        return null;
    }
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

// the class an answer names, read as a declared local class first, then as an imported one by its label
function findWrittenClass(writtenClass, preparedSource, declaredClasses) {
    return findDeclaredClass(writtenClass, declaredClasses) ?? findImportedClassByLabel(writtenClass, preparedSource);
}

function readClassAnswer(answer, preparedSource, knownClasses, declaredClasses) {
    if (noClassKinds.includes(answer.columnKind)) {
        const noClassSuggestion = { columnKind: answer.columnKind };
        // shown on hover, as the definition of a class
        if (isFilledText(answer.reason)) {
            noClassSuggestion.definition = answer.reason.trim();
        }
        return { suggestion: noClassSuggestion };
    }
    if (answer.columnKind == "existingClass") {
        const classId = readClassIri(answer.class, preparedSource.classPrefixes);
        let classLabel = getClassLabel(classId, preparedSource, knownClasses);
        if (classLabel === undefined) {
            const writtenClass = findWrittenClass(answer.class, preparedSource, declaredClasses);
            if (writtenClass) {
                return { suggestion: { columnKind: "existingClass", classId: writtenClass.id, label: writtenClass.label } };
            }
            return { error: "the model named a class that does not exist: " + JSON.stringify(answer.class) };
        }
        return { suggestion: { columnKind: "existingClass", classId: classId, label: classLabel } };
    }
    if (answer.columnKind != "newClass") {
        return { error: "the model gave an unknown answer: " + JSON.stringify(answer.columnKind) };
    }
    if (!isFilledText(answer.label) || markupCharacterRegex.test(answer.label)) {
        return { error: "the model gave a new class without a usable label" };
    }
    // the IRI of a class is built from its label: the same label is the same class
    const newLabel = answer.label.trim();
    const sameLabelClass = knownClasses.find((knownClass) => knownClass.label.toLowerCase() == newLabel.toLowerCase());
    if (sameLabelClass) {
        return { suggestion: { columnKind: "existingClass", classId: sameLabelClass.id, label: sameLabelClass.label } };
    }
    // a local class with the label of an imported class only renames it
    const sameLabelImported = findImportedClassByLabel(newLabel, preparedSource);
    if (sameLabelImported) {
        return { suggestion: { columnKind: "existingClass", classId: sameLabelImported.id, label: sameLabelImported.label } };
    }
    // one superclass, or the ones the model hesitates between, each with the definition that names it
    const parentAnswers = Array.isArray(answer.parents) ? answer.parents : [{ class: answer.parent, definition: answer.definition }];
    const parentOptions = [];
    const parentRefusals = [];
    parentAnswers.forEach(function (parentAnswer) {
        let parentId = readClassIri(parentAnswer.class, preparedSource.classPrefixes);
        let parentLabel = getClassLabel(parentId, preparedSource, knownClasses);
        if (parentLabel === undefined) {
            // the model may name a superclass by its label alone, or one the same answer declares
            const writtenParent = findWrittenClass(parentAnswer.class, preparedSource, declaredClasses);
            if (writtenParent) {
                parentId = writtenParent.id;
                parentLabel = writtenParent.label;
            }
        }
        if (parentLabel === undefined) {
            parentRefusals.push("the model named a superclass that does not exist: " + JSON.stringify(parentAnswer.class));
            return;
        }
        if (!isFilledText(parentAnswer.definition)) {
            parentRefusals.push("the model gave a new class without a usable definition");
            return;
        }
        if (parentOptions.some((parentOption) => parentOption.parentId == parentId)) {
            return;
        }
        // the impact of a superclass on the ontology, asked by the master data classification only
        const impact = isFilledText(parentAnswer.impact) ? parentAnswer.impact.trim() : "";
        const parentOption = { parentId: parentId, parentLabel: parentLabel, definition: parentAnswer.definition.trim(), probability: readProbability(parentAnswer.probability), impact: impact };
        // the readings of what a row denotes this superclass rests on, asked by the master data classification only
        if (Array.isArray(parentAnswer.readings)) {
            const readingLabels = parentAnswer.readings.filter(isFilledText);
            parentOption.readings = readingLabels.map((readingLabel) => readingLabel.trim());
        }
        parentOptions.push(parentOption);
    });
    if (parentOptions.length == 0) {
        return { error: parentRefusals[0] || "the model gave a new class without a superclass" };
    }
    const keptParentOptions = keepMostProbable(parentOptions);
    const mostProbableParent = keptParentOptions[0];
    const newClassSuggestion = {
        columnKind: "newClass",
        label: newLabel,
        parentId: mostProbableParent.parentId,
        parentLabel: mostProbableParent.parentLabel,
        definition: mostProbableParent.definition,
        parentOptions: keptParentOptions,
    };
    return { suggestion: newClassSuggestion };
}

export { readClassAnswer };
