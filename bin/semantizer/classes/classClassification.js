import { getTermSource } from "../sourcePreparation.js";
import { join } from "path";
import { promptsDirectory, askSemantizerModel } from "../semantizerModel.js";
import { readText } from "../../AI/llm/modelAnswer.js";
import { getTermIri } from "../../AI/ontologyText/ontologyModelReading.js";
import { findByLabel } from "../semantizerView.js";
import { readFileSync } from "fs";

const masterDataClassificationPromptPath = join(promptsDirectory, "master_data_classification.md");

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
    const classificationPromptText = readFileSync(masterDataClassificationPromptPath, "utf8");
    // the answer section is moved after the ontologies and the classes, which would stand between it and the question
    const answerSectionStart = classificationPromptText.search(answerHeadingRegex);
    if (answerSectionStart == -1) {
        return { error: "the Answer section is missing from master_data_classification.md" };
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
    const classificationAnswer = await askSemantizerModel(classificationPrompt);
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
        const correctionAnswer = await askSemantizerModel(correctionPrompt);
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

export { classifyClasses };
