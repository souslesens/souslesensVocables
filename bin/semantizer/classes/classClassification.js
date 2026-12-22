import { join } from "path";
import { promptsDirectory, askKeyModel } from "../semantizerModel.js";
import { readText } from "../../AI/llm/modelAnswer.js";
import { readClassAnswer } from "../../AI/aiMappingModeler/columnClassSuggestion.js";
import { findByLabel } from "../semantizerView.js";
import { readFileSync } from "fs";

const masterDataClassificationPromptPath = join(promptsDirectory, "master_data_classification.md");

const columnClassPromptPath = join(promptsDirectory, "../../AI/aiMappingModeler/prompts/column_class_suggestion.md");

// the rules of a new local class are written once, in section 3 of the column prompt, taken here without their number
const newClassSectionRegex = /^3\. (Otherwise declare a new local class[\s\S]*?)^4\. Answer/m;

const answerHeadingRegex = /^Answer\r?$/m;

const masterDataClassKinds = ["existingClass", "newClass"];

// the upper ontology defining a class, the first checked ontology holding it; null for a class none of them holds
function getClassSource(classIri, preparedSource) {
    const classSource = preparedSource.checkedOntologies.find((ontology) => preparedSource.ontologyModels[ontology]?.classes?.[classIri]);
    return classSource || null;
}

// { classification } or { error }, read as the column suggestions read a class: { classKind: "existingClass", classId,
// classLabel, classSource } or { classKind: "newClass", classLabel, parentOptions: [{ parentId, parentLabel, parentSource,
// definition, probability, impact }] }; a class the answer itself declares is read as a class of the source
function readClassClassification(answeredEntry, preparedSource, declaredClasses, source) {
    if (!masterDataClassKinds.includes(answeredEntry.classKind)) {
        return { error: "unknown classKind " + JSON.stringify(answeredEntry.classKind) };
    }
    const classAnswer = readClassAnswer(
        { columnKind: answeredEntry.classKind, class: answeredEntry.class, label: answeredEntry.newLabel, parents: answeredEntry.parents },
        preparedSource,
        [],
        declaredClasses,
    );
    if (classAnswer.error) {
        return { error: classAnswer.error };
    }
    const suggestion = classAnswer.suggestion;
    // a new class labelled as an imported one is read as that imported class
    if (suggestion.columnKind == "existingClass") {
        const existingClassification = {
            classKind: "existingClass",
            classId: suggestion.classId,
            classLabel: suggestion.label,
            classSource: getClassSource(suggestion.classId, preparedSource) || source,
        };
        return { classification: existingClassification };
    }
    const parentOptions = suggestion.parentOptions.map((parentOption) => ({ ...parentOption, parentSource: getClassSource(parentOption.parentId, preparedSource) || source }));
    const newClassification = { classKind: "newClass", classLabel: suggestion.label, parentOptions: parentOptions };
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
    const certainProbability = 100;
    const splitParentAnswer = { class: answeredSplit.class, definition: answeredSplit.definition, probability: certainProbability, impact: answeredSplit.impact };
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
    const newClassRulesMatch = readFileSync(columnClassPromptPath, "utf8").match(newClassSectionRegex);
    if (!newClassRulesMatch) {
        return { error: "the rules of a new local class are missing from column_class_suggestion.md" };
    }
    const classificationPromptText = readFileSync(masterDataClassificationPromptPath, "utf8").replace("{newClassRules}", newClassRulesMatch[1]);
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
    const classificationAnswer = await askKeyModel(classificationPrompt);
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
        const correctionAnswer = await askKeyModel(correctionPrompt);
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

export { classifyClasses, getClassSource };
