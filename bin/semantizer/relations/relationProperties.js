import { getTermSource } from "../sourcePreparation.js";
import { join } from "path";
import { promptsDirectory, askSemantizerModel } from "../semantizerModel.js";
import { readText } from "../../AI/llm/modelAnswer.js";
import { getStepItems, getDecidedClassLabel, getDecidedReading, findParentOption } from "../semantizerView.js";
import { setRunnerSource } from "../../remoteCodeRunner.js";
import { getPairProperties, getTermIri } from "../../AI/ontologyText/ontologyModelReading.js";
import { describeRelationEvidence } from "./relationComputation.js";
import { readFileSync } from "fs";

const relationPropertiesPromptPath = join(promptsDirectory, "relation_properties.md");
// per combination of superclasses the ends of a relation may take
const maxPropertyOptions = 3;
// about 1.4 s each, measured on sully: 145 combinations in 203 s; beyond about 4 minutes, the user decides superclasses first
const maxRelationCombinations = 180;
const maxClassesToDecideShown = 5;

const maxParallelPairReadings = 10;

// the properties whose domain or range fit both classes of each { fromClass, toClass }, by "fromClass toClass", read as
// the plugin checks its restrictions: the source with every ontology it imports, directly or not
async function readFittingPropertiesByClassPair(source, classPairs, preparedSource, userContext) {
    if (!globalThis.Config.sources[source]) {
        setRunnerSource(source, userContext.userSources[source]);
    }
    // two columns or two relations between the same classes read the same pair
    const classPairsByKey = {};
    classPairs.forEach((classPair) => (classPairsByKey[classPair.fromClass + " " + classPair.toClass] = classPair));
    const classPairKeys = Object.keys(classPairsByKey);
    // a name of its own: the runner keeps a model by source name, and two requests may run at once
    const checkSource = source + "#semantizerRelationProperties" + Date.now() + Math.random();
    globalThis.Config.sources[checkSource] = { ...globalThis.Config.sources[source], imports: preparedSource.checkedOntologies };
    // a few readings at a time: a few hundred at once make the triple store drop its connections
    const settledReadings = [];
    for (let batchStart = 0; batchStart < classPairKeys.length; batchStart += maxParallelPairReadings) {
        const batchKeys = classPairKeys.slice(batchStart, batchStart + maxParallelPairReadings);
        const batchReadings = batchKeys.map(function (classPairKey) {
            const classPair = classPairsByKey[classPairKey];
            return getPairProperties(checkSource, classPair.fromClass, classPair.toClass, userContext);
        });
        // every reading ends before the check source goes, a failed one included
        const settledBatch = await Promise.allSettled(batchReadings);
        settledReadings.push(...settledBatch);
        if (settledBatch.some((settledReading) => settledReading.status == "rejected")) {
            break;
        }
    }
    delete globalThis.Config.sources[checkSource];
    const fittingPropertiesByClassPair = {};
    for (const [classPairIndex, settledReading] of settledReadings.entries()) {
        if (settledReading.status == "rejected") {
            throw settledReading.reason;
        }
        fittingPropertiesByClassPair[classPairKeys[classPairIndex]] = settledReading.value.fittingProperties;
    }
    return fittingPropertiesByClassPair;
}

// the object properties only of the upper ontology model text, keeping its prefixes
function getObjectPropertiesText(modelText) {
    const textBlocks = String(modelText || "").split("\n## ");
    const propertiesTextBlocks = [];
    textBlocks.forEach(function (textBlock, blockIndex) {
        if (blockIndex == 0) {
            return;
        }
        const propertiesStart = textBlock.indexOf("### Object properties");
        if (propertiesStart > -1) {
            propertiesTextBlocks.push("## " + textBlock.slice(propertiesStart));
        }
    });
    return propertiesTextBlocks.join("\n");
}

// what each class is under, by class label: anchorTexts its decided superclass, or every superclass it may still take;
// upperClassesByClass, local classes included, the IRI of the nearest upper ontology class of each, with the superclass
// label an option assuming it names, null once decided.
// isIgnoringRelationChoices: a superclass the user chose in step 4 is a trial, the class counts as not decided
function describeClassAnchors(stepViews, isIgnoringRelationChoices) {
    const anchorTexts = {};
    const superClassesByClass = {};
    stepViews.forEach(function (stepView) {
        getStepItems(stepView).forEach(function (entry) {
            const classLabel = getDecidedClassLabel(entry, stepView);
            if (classLabel in anchorTexts) {
                return;
            }
            const reading = getDecidedReading(entry);
            if (!reading) {
                return;
            }
            const classification = stepView.classificationByClass?.[reading.classKey];
            if (!classification || classification.classKind == "unclassified") {
                return;
            }
            if (classification.classKind == "existingClass") {
                anchorTexts[classLabel] = classLabel + " is the upper class " + classification.classLabel;
                superClassesByClass[classLabel] = [{ classIri: classification.classId, superClass: null }];
                return;
            }
            const isTrialChoiceIgnored = isIgnoringRelationChoices && entry.decision && entry.decision.isChosenInRelations;
            const chosenParent = entry.decision && !isTrialChoiceIgnored ? findParentOption(classification.parentOptions, entry.decision.superClassId) : null;
            if (chosenParent) {
                anchorTexts[classLabel] = classLabel + " subClassOf " + chosenParent.parentLabel;
                superClassesByClass[classLabel] = [{ classIri: chosenParent.parentId, superClass: null }];
            } else if (classification.parentOptions.length > 0) {
                const optionTexts = classification.parentOptions.map((parentOption) => parentOption.parentLabel + " " + parentOption.probability + "%");
                anchorTexts[classLabel] = classLabel + " not decided, subClassOf one of: " + optionTexts.join(", ");
                superClassesByClass[classLabel] = classification.parentOptions.map((parentOption) => ({ classIri: parentOption.parentId, superClass: parentOption.parentLabel }));
            }
        });
    });
    // a class of the plan wins over a local class of the same label, whatever their steps
    stepViews.forEach(function (stepView) {
        (stepView.localClasses || []).forEach(function (localClass) {
            if (!(localClass.label in superClassesByClass)) {
                superClassesByClass[localClass.label] = [{ classIri: localClass.superClassId, superClass: null }];
            }
        });
    });
    const upperClassesByClass = {};
    Object.entries(superClassesByClass).forEach(function ([classLabel, superClasses]) {
        const upperClasses = superClasses.map((superClass) => ({ classIri: getUpperClassIri(superClass.classIri, superClassesByClass), superClass: superClass.superClass }));
        upperClassesByClass[classLabel] = upperClasses;
    });
    return { anchorTexts, upperClassesByClass };
}

// a superclass named by its label, a class of the plan or a local class, climbs to the nearest class of the upper
// ontologies, as the client getClassOrSuperClassIriInSource does; a cycle stops on the label it comes back to
function getUpperClassIri(superClassIri, superClassesByClass) {
    const walkedClasses = [];
    let currentClass = superClassIri;
    while (!walkedClasses.includes(currentClass)) {
        const superClasses = superClassesByClass[currentClass] || [];
        const isDecided = superClasses.length == 1 && !superClasses[0].superClass;
        if (!isDecided) {
            break;
        }
        walkedClasses.push(currentClass);
        currentClass = superClasses[0].classIri;
    }
    return currentClass;
}

// the combinations a relation is proposed under, as relation_properties.md asks: one per pair of superclasses its two ends may
// still take, each with the superclasses it assumes, those of the undecided ends; a relation from a class to itself takes
// the same superclass at both ends
function getRelationAlternatives(relation, upperClassesByClass) {
    const fromUpperClasses = upperClassesByClass[relation.fromClass] || [];
    const toUpperClasses = upperClassesByClass[relation.toClass] || [];
    const isRelationToItself = relation.fromClass == relation.toClass;
    const relationAlternatives = [];
    fromUpperClasses.forEach(function (fromUpperClass) {
        const toUpperClassesOfPair = isRelationToItself ? [fromUpperClass] : toUpperClasses;
        toUpperClassesOfPair.forEach(function (toUpperClass) {
            const assumptions = [];
            if (fromUpperClass.superClass) {
                assumptions.push({ class: relation.fromClass, superClass: fromUpperClass.superClass });
            }
            if (toUpperClass.superClass && !isRelationToItself) {
                assumptions.push({ class: relation.toClass, superClass: toUpperClass.superClass });
            }
            relationAlternatives.push({ assumptions: assumptions, fromIris: [fromUpperClass.classIri], toIris: [toUpperClass.classIri] });
        });
    });
    // an end with no upper class: nothing is allowed, the model reads it
    if (relationAlternatives.length == 0) {
        relationAlternatives.push({ assumptions: [], fromIris: [], toIris: [] });
    }
    return relationAlternatives;
}

function getAssumptionKey(assumptions) {
    const assumptionTexts = assumptions.map((assumption) => assumption.class + "|" + assumption.superClass);
    const assumptionKey = assumptionTexts.join(" & ");
    return assumptionKey;
}

// per relation, the properties whose domain and range fit its two classes by assumption key, each way: what a property
// option of the relation may be, proposed by the model, the chat or the user
async function readAllowedRelationProperties(relations, upperClassesByClass, preparedSource, source, userContext) {
    const relationAlternatives = relations.map((relation) => getRelationAlternatives(relation, upperClassesByClass));
    const classPairs = [];
    const classPairKeysByRelation = relationAlternatives.map(function (alternatives) {
        const relationClassPairKeys = [];
        alternatives.forEach(function (alternative) {
            alternative.fromIris.forEach(function (fromIri) {
                alternative.toIris.forEach(function (toIri) {
                    classPairs.push({ fromClass: fromIri, toClass: toIri }, { fromClass: toIri, toClass: fromIri });
                    relationClassPairKeys.push(fromIri + " " + toIri, toIri + " " + fromIri);
                });
            });
        });
        return relationClassPairKeys;
    });
    const fittingPropertiesByClassPair = await readFittingPropertiesByClassPair(source, classPairs, preparedSource, userContext);
    const allowedByRelation = relationAlternatives.map((alternatives) => getAllowedByAssumption(alternatives, fittingPropertiesByClassPair));
    // the properties fitting each pair of superclasses, by "fromIri toIri", each way: a relation proposed again once a
    // superclass is decided checks its options against the pair
    const fittingByRelation = classPairKeysByRelation.map(function (relationClassPairKeys) {
        const relationFittingProperties = {};
        relationClassPairKeys.forEach((classPairKey) => (relationFittingProperties[classPairKey] = fittingPropertiesByClassPair[classPairKey]));
        return relationFittingProperties;
    });
    return { relationAlternatives, allowedByRelation, fittingByRelation };
}

// the properties fitting each alternative of a relation by its assumption key, each way
function getAllowedByAssumption(alternatives, fittingPropertiesByClassPair) {
    const allowedByAssumption = {};
    alternatives.forEach(function (alternative) {
        allowedByAssumption[getAssumptionKey(alternative.assumptions)] = getAlternativeProperties(alternative, fittingPropertiesByClassPair);
    });
    return allowedByAssumption;
}

// whether a property may carry a relation, its way and under the combination of superclasses the option assumes, from
// allowedByRelation of the relation
function isRelationOptionAllowed(allowedByAssumption, propertyIri, isInverse, assumptions) {
    const allowedProperties = allowedByAssumption[getAssumptionKey(assumptions)];
    const allowedWayProperties = allowedProperties ? (isInverse ? allowedProperties.inverseProperties : allowedProperties.forwardProperties) : null;
    const isAllowed = Boolean(allowedWayProperties) && allowedWayProperties.has(propertyIri);
    return isAllowed;
}

// the properties whose domain and range fit an alternative of a relation, each way: forward from its FROM class to its TO
// class, inverse the other way
function getAlternativeProperties(alternative, fittingPropertiesByClassPair) {
    const forwardProperties = new Set();
    const inverseProperties = new Set();
    alternative.fromIris.forEach(function (fromIri) {
        alternative.toIris.forEach(function (toIri) {
            (fittingPropertiesByClassPair[fromIri + " " + toIri] || []).forEach((propertyIri) => forwardProperties.add(propertyIri));
            (fittingPropertiesByClassPair[toIri + " " + fromIri] || []).forEach((propertyIri) => inverseProperties.add(propertyIri));
        });
    });
    return { forwardProperties, inverseProperties };
}

// the options of the relations: each relation keeps the options the model named among the properties allowed for it, under the
// combination of superclasses the option names by its number, in the order the model wrote them, at most
// maxPropertyOptions per combination; the cardinality is read from the answer too
function readPropertyOptions(relations, answeredRelations, preparedSource, relationAlternatives, allowedByRelation) {
    const answeredByRelationIndex = {};
    let droppedOptionCount = 0;
    (Array.isArray(answeredRelations) ? answeredRelations : []).forEach(function (answeredRelation) {
        if (answeredRelation && answeredRelation.relation > 0) {
            answeredByRelationIndex[answeredRelation.relation] = answeredRelation;
        }
    });
    relations.forEach(function (relation, relationIndex) {
        const answeredRelation = answeredByRelationIndex[relationIndex + 1] || {};
        const options = [];
        const optionCountByAssumption = {};
        (Array.isArray(answeredRelation.options) ? answeredRelation.options : []).forEach(function (option) {
            const propertyIri = getTermIri(readText(option.property), preparedSource.modelPrefixes);
            const propertySource = propertyIri ? getTermSource(preparedSource, "properties", propertyIri) : null;
            const property = propertySource ? preparedSource.ontologyModels[propertySource].properties[propertyIri] : null;
            if (!propertySource || !property) {
                return;
            }
            const alternative = relationAlternatives[relationIndex][Number(option.combination) - 1];
            if (!alternative) {
                return;
            }
            const assumptionKey = getAssumptionKey(alternative.assumptions);
            if (!isRelationOptionAllowed(allowedByRelation[relationIndex], propertyIri, Boolean(option.inverse), alternative.assumptions)) {
                droppedOptionCount++;
                return;
            }
            optionCountByAssumption[assumptionKey] = (optionCountByAssumption[assumptionKey] || 0) + 1;
            if (optionCountByAssumption[assumptionKey] > maxPropertyOptions) {
                return;
            }
            const propertyOption = {
                propertyIri: propertyIri,
                propertyLabel: property.label || propertyIri,
                propertySource: propertySource,
                reason: readText(option.reason),
                probability: Math.min(100, Math.max(0, Number(option.probability) || 0)),
                inverse: Boolean(option.inverse),
            };
            if (alternative.assumptions.length > 0) {
                propertyOption.assumes = alternative.assumptions;
            }
            options.push(propertyOption);
        });
        relation.propertyOptions = options;
        // the schema gives the multiplicities of a declared foreign key
        if (relation.foreignKey && relation.foreignKey.multiplicities) {
            return;
        }
        const answeredCardinality = readText(answeredRelation.cardinality).toLowerCase();
        const answeredInverseCardinality = readText(answeredRelation.inverseCardinality).toLowerCase();
        // a relation proposed again keeps its cardinality when the answer gives none
        relation.cardinality = cardinalityWords.includes(answeredCardinality) ? answeredCardinality : relation.cardinality;
        relation.inverseCardinality = cardinalityWords.includes(answeredInverseCardinality) ? answeredInverseCardinality : relation.inverseCardinality;
    });
    return droppedOptionCount;
}

// the words relation_properties.md asks for a cardinality
const cardinalityWords = ["one", "several"];

// the classes whose superclass to decide first when the relations make too many combinations, by the number of combinations
// their relations make, most first
function getClassesMakingCombinations(relations, relationAlternatives) {
    const combinationCountByClass = {};
    relations.forEach(function (relation, relationIndex) {
        const alternatives = relationAlternatives[relationIndex];
        const assumedClasses = new Set();
        alternatives.forEach((alternative) => alternative.assumptions.forEach((assumption) => assumedClasses.add(assumption.class)));
        assumedClasses.forEach((assumedClass) => (combinationCountByClass[assumedClass] = (combinationCountByClass[assumedClass] || 0) + alternatives.length));
    });
    const classesMakingCombinations = Object.keys(combinationCountByClass);
    classesMakingCombinations.sort((classA, classB) => combinationCountByClass[classB] - combinationCountByClass[classA] || classA.localeCompare(classB));
    return classesMakingCombinations;
}

// the property options of every relation, by the object properties of the upper ontologies, for each combination of the
// superclasses its ends may still take
async function proposeRelationProperties(relations, classAnchors, domain, preparedSource, source, userContext, tellStep) {
    if (relations.length == 0) {
        return null;
    }
    // counted before the upper ontologies are read, so that a refused proposal reads nothing
    const countedAlternatives = relations.map((relation) => getRelationAlternatives(relation, classAnchors.upperClassesByClass));
    const combinationCount = countedAlternatives.reduce((count, alternatives) => count + alternatives.length, 0);
    if (combinationCount > maxRelationCombinations) {
        const classesToDecide = getClassesMakingCombinations(relations, countedAlternatives);
        const classesToDecideShown = classesToDecide.slice(0, maxClassesToDecideShown);
        const tooManyCombinationsError =
            "the relations make " +
            combinationCount +
            " combinations of superclasses, more than " +
            maxRelationCombinations +
            " the model answers in a few minutes: decide the superclass of some classes first, those making the most combinations are " +
            classesToDecideShown.join(", ");
        return { error: tooManyCombinationsError };
    }
    // a property is proposed only when its domain and range fit both classes: the model chooses among them
    tellStep("the properties whose domain and range fit each relation are read in the upper ontologies");
    const { relationAlternatives, allowedByRelation, fittingByRelation } = await readAllowedRelationProperties(relations, classAnchors.upperClassesByClass, preparedSource, source, userContext);
    relations.forEach((relation, relationIndex) => (relation.fittingPropertiesByClassPair = fittingByRelation[relationIndex]));
    const getPropertyText = function (propertyIri) {
        const propertySource = getTermSource(preparedSource, "properties", propertyIri);
        const property = propertySource ? preparedSource.ontologyModels[propertySource].properties[propertyIri] : null;
        const propertyText = (property?.label || propertyIri) + " <" + propertyIri + ">";
        return propertyText;
    };
    const relationLines = relations.map(function (relation, relationIndex) {
        const relationLine =
            "Relation " +
            (relationIndex + 1) +
            ": " +
            relation.fromClass +
            " -> " +
            relation.toClass +
            (relation.viaOrchestration ? ", participation in " + relation.viaOrchestration : "") +
            ", " +
            describeRelationEvidence(relation);
        const anchorLines = [classAnchors.anchorTexts[relation.fromClass], classAnchors.anchorTexts[relation.toClass]].filter(Boolean);
        relationAlternatives[relationIndex].forEach(function (alternative, alternativeIndex) {
            const allowedProperties = allowedByRelation[relationIndex][getAssumptionKey(alternative.assumptions)];
            const forwardTexts = Array.from(allowedProperties.forwardProperties).map(getPropertyText);
            const inverseTexts = Array.from(allowedProperties.inverseProperties).map(getPropertyText);
            const assumptionTexts = alternative.assumptions.map((assumption) => assumption.class + " is a " + assumption.superClass);
            const combinationText = "combination " + (alternativeIndex + 1) + (assumptionTexts.length > 0 ? ", if " + assumptionTexts.join(" and ") : "") + ", ";
            anchorLines.push(combinationText + "allowed: " + (forwardTexts.join(", ") || "none") + "; allowed with inverse true: " + (inverseTexts.join(", ") || "none"));
        });
        const indentedAnchorLines = anchorLines.map((anchorLine) => "\n  " + anchorLine);
        const anchoredRelationLine = relationLine + indentedAnchorLines.join("");
        return anchoredRelationLine;
    });
    relations.forEach(function (relation, relationIndex) {
        const allowedAlternatives = Object.values(allowedByRelation[relationIndex]);
        const hasBothUpperClasses = Boolean(classAnchors.upperClassesByClass[relation.fromClass]) && Boolean(classAnchors.upperClassesByClass[relation.toClass]);
        relation.hasNoAllowedProperty =
            hasBothUpperClasses && allowedAlternatives.every((allowedProperties) => allowedProperties.forwardProperties.size == 0 && allowedProperties.inverseProperties.size == 0);
    });
    const propertiesText = getObjectPropertiesText(preparedSource.modelText);
    const relationPropertiesPrompt =
        readFileSync(relationPropertiesPromptPath, "utf8") +
        "\n\n# Upper ontologies, most abstract first\n\n" +
        propertiesText +
        "\n\n# Domain\n\n" +
        domain +
        "\n\n# Relations\n\n" +
        relationLines.join("\n\n") +
        "\n";
    tellStep("the model proposes the properties of the upper ontologies for the relations, about a minute");
    const answer = await askSemantizerModel(relationPropertiesPrompt);
    if (answer.error) {
        return { error: answer.error };
    }
    const droppedOptionCount = readPropertyOptions(relations, answer.answer?.relations, preparedSource, relationAlternatives, allowedByRelation);
    tellStep(droppedOptionCount + " options outside the properties allowed by domain and range dropped");
    return null;
}

export { describeClassAnchors, readAllowedRelationProperties, isRelationOptionAllowed, proposeRelationProperties, getAllowedByAssumption, getRelationAlternatives };
