import { getTermSource, getPreparedSource } from "../../AI/sourcePreparation.js";
import {
    readSemantizerPrompt,
    semantizerModelId,
    semantizerReasoningEffort,
    readPercentage,
    changeMappingSemantizer,
    readSemantizerState,
    findStoredItem,
    setChoice,
    clearChoice,
    getItemDecision,
    removeItem,
} from "../semantizer.js";
import { askJsonAnswer, readText } from "../../AI/llm/modelAnswer.js";
import {
    getStepEntities,
    getDecidedClassLabel,
    getDecidedReading,
    findSuperClassOption,
    getSemantizerState,
    getClassIds,
    getIds,
    assignIds,
    getClassStepViewList,
    isUserMade,
    getUserId,
} from "../semantizerState.js";
import { setRunnerSource } from "../../remoteCodeRunner.js";
// imported after RemoteCodeRunner, which defines the window global this client module assigns itself to
import Semantizer_SuperClasses from "../../../public/vocables/modules/tools/semantizer/semantizer_SuperClasses.js";
import { getPairProperties, getTermIri } from "../../AI/ontologyText/ontologyModelReading.js";
import { describeRelationEvidence, toStoredRelationOption, getOptionAssumptions } from "./relationJoins.js";
import { describeExecutionError } from "../../errorText.js";
import SocketManager from "../../socketManager.js";
import { databaseAnalysisChannel } from "../database/databaseAnalysis.js";

// per combination of superclasses the ends of a relation may take
const maxPropertyOptions = 3;
// about 1.4 s each, measured on sully: 145 combinations in 203 s; beyond about 4 minutes, the user decides superclasses first
const maxRelationCombinations = 180;
const maxClassesToDecideShown = 5;

const maxParallelPairQueries = 10;

// a pair of classes read for its properties, one way: the key of fittingPropertiesByClassPair, stored with the relations
function getClassPairKey(fromClass, toClass) {
    const classPairKey = fromClass + " " + toClass;
    return classPairKey;
}

// the properties whose domain or range fit both classes of each { fromClass, toClass }, by "fromClass toClass", read as
// the plugin checks its restrictions: the source with every ontology it imports, directly or not
async function readFittingPropertiesByClassPair(source, classPairs, preparedSource, userContext) {
    if (!globalThis.Config.sources[source]) {
        setRunnerSource(source, userContext.userSources[source]);
    }
    // two columns or two relations between the same classes read the same pair
    const classPairsByKey = {};
    classPairs.forEach((classPair) => (classPairsByKey[getClassPairKey(classPair.fromClass, classPair.toClass)] = classPair));
    const classPairKeys = Object.keys(classPairsByKey);
    // a name of its own: the runner keeps a model by source name, and two requests may run at once
    const checkSource = source + "#semantizerRelationProperties" + Date.now() + Math.random();
    globalThis.Config.sources[checkSource] = { ...globalThis.Config.sources[source], imports: preparedSource.checkedOntologies };
    // a few pair queries at a time: a few hundred at once make the triple store drop its connections
    const settledPairProperties = [];
    for (let batchStart = 0; batchStart < classPairKeys.length; batchStart += maxParallelPairQueries) {
        const batchKeys = classPairKeys.slice(batchStart, batchStart + maxParallelPairQueries);
        const batchPairProperties = batchKeys.map(function (classPairKey) {
            const classPair = classPairsByKey[classPairKey];
            return getPairProperties(checkSource, classPair.fromClass, classPair.toClass, userContext);
        });
        // every pair query ends before the check source goes, a failed one included
        const settledBatch = await Promise.allSettled(batchPairProperties);
        settledPairProperties.push(...settledBatch);
        if (settledBatch.some((settledPairQuery) => settledPairQuery.status == "rejected")) {
            break;
        }
    }
    delete globalThis.Config.sources[checkSource];
    const fittingPropertiesByClassPair = {};
    for (const [classPairIndex, settledPair] of settledPairProperties.entries()) {
        if (settledPair.status == "rejected") {
            throw settledPair.reason;
        }
        fittingPropertiesByClassPair[classPairKeys[classPairIndex]] = settledPair.value.fittingProperties;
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
    const objectPropertiesText = propertiesTextBlocks.join("\n");
    return objectPropertiesText;
}

// { propertySource, property } of the first checked upper ontology holding the property, null when none holds it
function findUpperOntologyProperty(preparedSource, propertyIri) {
    const propertySource = propertyIri ? getTermSource(preparedSource, "properties", propertyIri) : null;
    if (!propertySource) {
        return null;
    }
    const upperOntologyProperty = { propertySource: propertySource, property: preparedSource.ontologyModels[propertySource].properties[propertyIri] };
    return upperOntologyProperty;
}

// a property as the relation prompt lists it: its label, then its IRI
function getPropertyText(preparedSource, propertyIri) {
    const upperOntologyProperty = findUpperOntologyProperty(preparedSource, propertyIri);
    const propertyText = (upperOntologyProperty?.property.label || propertyIri) + " <" + propertyIri + ">";
    return propertyText;
}

// what each class is under, by class label: anchorTexts its decided superclass, or every superclass it may still take;
// upperClassesByClass, local classes included, the IRI of the nearest upper ontology class of each, with the superclass
// label an option assuming it names, null once decided.
// isIgnoringRelationChoices: a superclass the user chose in step 4 is a trial, the class counts as not decided
function describeClassAnchors(stepViews, isIgnoringRelationChoices) {
    const anchorTexts = {};
    const superClassesByClass = {};
    stepViews.forEach(function (stepView) {
        getStepEntities(stepView).forEach(function (entity) {
            const classLabel = getDecidedClassLabel(entity, stepView);
            if (classLabel in anchorTexts) {
                return;
            }
            const reading = getDecidedReading(entity);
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
            const isTrialChoiceIgnored = isIgnoringRelationChoices && entity.decision && entity.decision.isChosenInRelations;
            const chosenSuperClassOption = entity.decision && !isTrialChoiceIgnored ? findSuperClassOption(classification.superClassOptions, entity.decision.superClassId) : null;
            if (chosenSuperClassOption) {
                anchorTexts[classLabel] = classLabel + " subClassOf " + chosenSuperClassOption.superClassLabel;
                superClassesByClass[classLabel] = [{ classIri: chosenSuperClassOption.superClassId, superClass: null }];
            } else if (classification.superClassOptions.length > 0) {
                const optionTexts = classification.superClassOptions.map((superClassOption) => superClassOption.superClassLabel + " " + superClassOption.probability + "%");
                anchorTexts[classLabel] = classLabel + " not decided, subClassOf one of: " + optionTexts.join(", ");
                superClassesByClass[classLabel] = classification.superClassOptions.map((superClassOption) => ({ classIri: superClassOption.superClassId, superClass: superClassOption.superClassLabel }));
            }
        });
    });
    // a class of steps 1 to 3 wins over a local class of the same label, whatever their steps
    stepViews.forEach(function (stepView) {
        (stepView.localClasses || []).forEach(function (localClass) {
            if (!(localClass.label in superClassesByClass)) {
                superClassesByClass[localClass.label] = [{ classIri: localClass.superClassId, superClass: null }];
            }
        });
    });
    const decidedSuperClassByClass = {};
    Object.entries(superClassesByClass).forEach(function ([classLabel, superClasses]) {
        if (superClasses.length == 1 && !superClasses[0].superClass) {
            decidedSuperClassByClass[classLabel] = superClasses[0].classIri;
        }
    });
    // a superclass named by its label, a class of steps 1 to 3 or a local class, climbs to the nearest class of the upper ontologies
    const upperClassesByClass = {};
    Object.entries(superClassesByClass).forEach(function ([classLabel, superClasses]) {
        const upperClasses = superClasses.map((superClass) => ({
            classIri: Semantizer_SuperClasses.climbSuperClasses(decidedSuperClassByClass, superClass.classIri),
            superClass: superClass.superClass,
        }));
        upperClassesByClass[classLabel] = upperClasses;
    });
    return { anchorTexts, upperClassesByClass };
}

// the combinations a relation is proposed under, as relation_properties.md asks: one per pair of superclasses its two ends may
// still take, each with the superclasses it assumes, those of the undecided ends; a relation from a class to itself takes
// the same superclass at both ends
function getSuperClassCombinations(relation, upperClassesByClass) {
    const fromUpperClasses = upperClassesByClass[relation.fromClass] || [];
    const toUpperClasses = upperClassesByClass[relation.toClass] || [];
    const isRelationToItself = relation.fromClass == relation.toClass;
    const relationCombinations = [];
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
            relationCombinations.push({ assumptions: assumptions, fromIris: [fromUpperClass.classIri], toIris: [toUpperClass.classIri] });
        });
    });
    // an end with no upper class: nothing is allowed, the model reads it
    if (relationCombinations.length == 0) {
        relationCombinations.push({ assumptions: [], fromIris: [], toIris: [] });
    }
    return relationCombinations;
}

// ", if <class> is a <superClass> and ...", empty when the option holds whatever is decided
function describeAssumptions(assumptions) {
    const assumptionTexts = assumptions.map((assumption) => assumption.class + " is a " + assumption.superClass);
    const assumptionsText = assumptionTexts.length > 0 ? ", if " + assumptionTexts.join(" and ") : "";
    return assumptionsText;
}

function getAssumptionKey(assumptions) {
    const assumptionTexts = assumptions.map((assumption) => assumption.class + "|" + assumption.superClass);
    const assumptionKey = assumptionTexts.join(" & ");
    return assumptionKey;
}

// per relation, the properties whose domain and range fit its two classes by assumption key, each way: what a property
// option of the relation may be, proposed by the model, the chat or the user
async function readAllowedRelationProperties(relations, upperClassesByClass, preparedSource, source, userContext) {
    const combinationsByRelation = relations.map((relation) => getSuperClassCombinations(relation, upperClassesByClass));
    const classPairs = [];
    const classPairKeysByRelation = combinationsByRelation.map(function (combinations) {
        const relationClassPairKeys = [];
        combinations.forEach(function (combination) {
            combination.fromIris.forEach(function (fromIri) {
                combination.toIris.forEach(function (toIri) {
                    classPairs.push({ fromClass: fromIri, toClass: toIri }, { fromClass: toIri, toClass: fromIri });
                    relationClassPairKeys.push(getClassPairKey(fromIri, toIri), getClassPairKey(toIri, fromIri));
                });
            });
        });
        return relationClassPairKeys;
    });
    const fittingPropertiesByClassPair = await readFittingPropertiesByClassPair(source, classPairs, preparedSource, userContext);
    const allowedByRelation = combinationsByRelation.map((combinations) => getAllowedByAssumption(combinations, fittingPropertiesByClassPair));
    // the properties fitting each pair of superclasses, by "fromIri toIri", each way: a relation proposed again once a
    // superclass is decided checks its options against the pair
    const fittingByRelation = classPairKeysByRelation.map(function (relationClassPairKeys) {
        const relationFittingProperties = {};
        relationClassPairKeys.forEach((classPairKey) => (relationFittingProperties[classPairKey] = fittingPropertiesByClassPair[classPairKey]));
        return relationFittingProperties;
    });
    return { combinationsByRelation, allowedByRelation, fittingByRelation };
}

// the properties fitting each combination of a relation by its assumption key, each way
function getAllowedByAssumption(combinations, fittingPropertiesByClassPair) {
    const allowedByAssumption = {};
    combinations.forEach(function (combination) {
        allowedByAssumption[getAssumptionKey(combination.assumptions)] = getCombinationProperties(combination, fittingPropertiesByClassPair);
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

// the properties whose domain and range fit a combination of a relation, each way: forward from its FROM class to its TO
// class, inverse the other way
function getCombinationProperties(combination, fittingPropertiesByClassPair) {
    const forwardProperties = new Set();
    const inverseProperties = new Set();
    combination.fromIris.forEach(function (fromIri) {
        combination.toIris.forEach(function (toIri) {
            (fittingPropertiesByClassPair[getClassPairKey(fromIri, toIri)] || []).forEach((propertyIri) => forwardProperties.add(propertyIri));
            (fittingPropertiesByClassPair[getClassPairKey(toIri, fromIri)] || []).forEach((propertyIri) => inverseProperties.add(propertyIri));
        });
    });
    return { forwardProperties, inverseProperties };
}

// the options of the relations: each relation keeps the options the model named among the properties allowed for it, under the
// combination of superclasses the option names by its number, in the order the model wrote them, at most
// maxPropertyOptions per combination; the cardinality is read from the answer too
function readPropertyOptions(relations, answeredRelations, preparedSource, combinationsByRelation, allowedByRelation) {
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
            const upperOntologyProperty = findUpperOntologyProperty(preparedSource, propertyIri);
            if (!upperOntologyProperty) {
                return;
            }
            const combination = combinationsByRelation[relationIndex][Number(option.combination) - 1];
            if (!combination) {
                return;
            }
            const assumptionKey = getAssumptionKey(combination.assumptions);
            if (!isRelationOptionAllowed(allowedByRelation[relationIndex], propertyIri, Boolean(option.inverse), combination.assumptions)) {
                droppedOptionCount++;
                return;
            }
            optionCountByAssumption[assumptionKey] = (optionCountByAssumption[assumptionKey] || 0) + 1;
            if (optionCountByAssumption[assumptionKey] > maxPropertyOptions) {
                return;
            }
            const propertyOption = {
                propertyIri: propertyIri,
                propertyLabel: upperOntologyProperty.property.label || propertyIri,
                propertySource: upperOntologyProperty.propertySource,
                reason: readText(option.reason),
                probability: readPercentage(option.probability),
                isInverse: Boolean(option.inverse),
            };
            if (combination.assumptions.length > 0) {
                propertyOption.assumes = combination.assumptions;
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
function getClassesMakingCombinations(relations, combinationsByRelation) {
    const combinationCountByClass = {};
    relations.forEach(function (relation, relationIndex) {
        const combinations = combinationsByRelation[relationIndex];
        const assumedClasses = new Set();
        combinations.forEach((combination) => combination.assumptions.forEach((assumption) => assumedClasses.add(assumption.class)));
        assumedClasses.forEach((assumedClass) => (combinationCountByClass[assumedClass] = (combinationCountByClass[assumedClass] || 0) + combinations.length));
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
    const countedCombinations = relations.map((relation) => getSuperClassCombinations(relation, classAnchors.upperClassesByClass));
    const combinationCount = countedCombinations.reduce((count, combinations) => count + combinations.length, 0);
    if (combinationCount > maxRelationCombinations) {
        const classesToDecide = getClassesMakingCombinations(relations, countedCombinations);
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
    const { combinationsByRelation, allowedByRelation, fittingByRelation } = await readAllowedRelationProperties(relations, classAnchors.upperClassesByClass, preparedSource, source, userContext);
    relations.forEach((relation, relationIndex) => (relation.fittingPropertiesByClassPair = fittingByRelation[relationIndex]));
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
        combinationsByRelation[relationIndex].forEach(function (combination, combinationIndex) {
            const allowedProperties = allowedByRelation[relationIndex][getAssumptionKey(combination.assumptions)];
            const forwardPropertyIris = Array.from(allowedProperties.forwardProperties);
            const inversePropertyIris = Array.from(allowedProperties.inverseProperties);
            const forwardTexts = forwardPropertyIris.map((propertyIri) => getPropertyText(preparedSource, propertyIri));
            const inverseTexts = inversePropertyIris.map((propertyIri) => getPropertyText(preparedSource, propertyIri));
            const combinationText = "combination " + (combinationIndex + 1) + describeAssumptions(combination.assumptions) + ", ";
            anchorLines.push(combinationText + "allowed: " + (forwardTexts.join(", ") || "none") + "; allowed with inverse true: " + (inverseTexts.join(", ") || "none"));
        });
        const indentedAnchorLines = anchorLines.map((anchorLine) => "\n  " + anchorLine);
        const anchoredRelationLine = relationLine + indentedAnchorLines.join("");
        return anchoredRelationLine;
    });
    relations.forEach(function (relation, relationIndex) {
        const allowedPropertiesOfCombinations = Object.values(allowedByRelation[relationIndex]);
        const hasBothUpperClasses = Boolean(classAnchors.upperClassesByClass[relation.fromClass]) && Boolean(classAnchors.upperClassesByClass[relation.toClass]);
        relation.hasNoAllowedProperty =
            hasBothUpperClasses && allowedPropertiesOfCombinations.every((allowedProperties) => allowedProperties.forwardProperties.size == 0 && allowedProperties.inverseProperties.size == 0);
    });
    const propertiesText = getObjectPropertiesText(preparedSource.modelText);
    const relationPropertiesPrompt =
        readSemantizerPrompt("relation_properties") +
        "\n\n# Upper ontologies, most abstract first\n\n" +
        propertiesText +
        "\n\n# Domain\n\n" +
        domain +
        "\n\n# Relations\n\n" +
        relationLines.join("\n\n") +
        "\n";
    tellStep("the model proposes the properties of the upper ontologies for the relations, about a minute");
    const answer = await askJsonAnswer(relationPropertiesPrompt, semantizerModelId, semantizerReasoningEffort);
    if (answer.error) {
        return { error: answer.error };
    }
    const droppedOptionCount = readPropertyOptions(relations, answer.answer?.relations, preparedSource, combinationsByRelation, allowedByRelation);
    tellStep(droppedOptionCount + " options outside the properties allowed by domain and range dropped");
    return null;
}

// the relations of the AI touching a decided class whose options were not proposed under its superclass, its own or one
// the user chose, with every superclass the other end may take. A relation added by hand keeps the options of its user
function getRelationsToProposeAgain(semantizerState, classLabel) {
    if (!semantizerState.relations || !semantizerState.orchestrations) {
        return [];
    }
    const upperClassesByClass = describeClassAnchors(getClassStepViewList(semantizerState)).upperClassesByClass;
    const upperClasses = upperClassesByClass[classLabel] || [];
    const isDecided = upperClasses.length == 1 && !upperClasses[0].superClass;
    if (!isDecided) {
        return [];
    }
    const relationsToProposeAgain = semantizerState.relations.relations.filter(
        (relation) =>
            !relation.isUserAddition && (relation.fromClass == classLabel || relation.toClass == classLabel) && !isProposedUnder(relation, classLabel, upperClasses[0].classIri, upperClassesByClass),
    );
    return relationsToProposeAgain;
}

// fittingPropertiesByClassPair keeps both ways of each pair the proposal read, "fromIri toIri" and "toIri fromIri"
function isProposedUnder(relation, classLabel, classIri, upperClassesByClass) {
    const otherClass = relation.fromClass == classLabel ? relation.toClass : relation.fromClass;
    const otherUpperClasses = upperClassesByClass[otherClass] || [];
    const fittingPropertiesByClassPair = relation.fittingPropertiesByClassPair || {};
    const isProposed = otherUpperClasses.every((otherUpperClass) => Boolean(fittingPropertiesByClassPair[getClassPairKey(classIri, otherUpperClass.classIri)]));
    return isProposed;
}

// run once the decision of the class is saved, its page told on the socket when done: the model proposes again the
// relations of relationIds, their options replaced, the choice and the options of the user kept. Never rejects
async function proposeRelationsAgain(source, databaseId, classLabel, relationIds, userContext) {
    let proposedAgain = null;
    try {
        proposedAgain = await proposeAndWriteRelationsAgain(source, databaseId, classLabel, relationIds, userContext);
    } catch (error) {
        console.error("semantizer: relations of " + classLabel + " not proposed again:", error);
        proposedAgain = { error: describeExecutionError(error) };
    }
    if (!proposedAgain) {
        return;
    }
    const relationsProposedAgainText = proposedAgain.error ? "the relations of " + classLabel + " were not proposed again: " + proposedAgain.error : proposedAgain.summary;
    SocketManager.message(userContext.clientSocketId, databaseAnalysisChannel, { databaseId: databaseId, relationsProposedAgainText: relationsProposedAgainText });
}

// { summary } once written and logged in the changeLog, { error }, or null when every relation changed during the call to
// the model: the change made then proposes them again if needed
async function proposeAndWriteRelationsAgain(source, databaseId, classLabel, relationIds, userContext) {
    const semantizerState = await readSemantizerState(source, databaseId);
    const relations = semantizerState.relations.relations.filter((relation) => relationIds.includes(relation.id));
    const prepared = await getPreparedSource(source);
    if (prepared.error) {
        return { error: prepared.error };
    }
    const preparedSource = prepared.preparedSource;
    const classAnchors = describeClassAnchors(getClassStepViewList(semantizerState));
    console.log("semantizer: relations of " + classLabel + " sent to the model again: " + relationIds.join(", "));
    // nothing waits on the progress lines of a change by hand
    const propertiesError = await proposeRelationProperties(relations, classAnchors, semantizerState.masterData.domain, preparedSource, source, userContext, function () {});
    if (propertiesError) {
        return propertiesError;
    }
    // read again: the user went on deciding during the call to the model
    const proposedAgain = await changeMappingSemantizer(source, databaseId, function (semantizer) {
        const currentSemantizerState = getSemantizerState(semantizer);
        if (currentSemantizerState.relations?.proposedAt != semantizerState.relations.proposedAt) {
            return null;
        }
        const currentUpperClassesByClass = describeClassAnchors(getClassStepViewList(currentSemantizerState)).upperClassesByClass;
        // a relation whose end took another superclass meanwhile was proposed on superclasses gone
        const unchangedRelations = relations.filter((relation) =>
            [relation.fromClass, relation.toClass].every(
                (relationClass) => JSON.stringify(currentUpperClassesByClass[relationClass]) == JSON.stringify(classAnchors.upperClassesByClass[relationClass]),
            ),
        );
        if (unchangedRelations.length == 0) {
            return null;
        }
        const keptChoiceTexts = writeRelationOptionsProposedAgain(semantizer, unchangedRelations, getClassIds(currentSemantizerState).classIdByLabel, currentUpperClassesByClass);
        const keptChoicesText = keptChoiceTexts.length > 0 ? "; " + keptChoiceTexts.join("; ") : "";
        const unchangedRelationIds = getIds(unchangedRelations);
        const summary = unchangedRelations.length + " relations of " + classLabel + " proposed again by the AI: " + unchangedRelationIds.join(", ") + keptChoicesText;
        semantizer.changeLog.push({
            step: "relations",
            change: "propose_relations_again",
            entity: classLabel,
            summary: summary,
            userRequest: null,
            rationale: "a superclass the AI did not propose was chosen for " + classLabel,
            queries: [],
            at: new Date().toISOString(),
        });
        return { summary };
    });
    return proposedAgain;
}

// the options proposed again in place of those of the stored relations; a relation chosen on a property no longer proposed
// keeps that option, named in the texts returned, its choice to review when the property does not fit its superclasses
function writeRelationOptionsProposedAgain(semantizer, relations, classIdByLabel, upperClassesByClass) {
    const keptChoiceTexts = [];
    relations.forEach(function (relation) {
        const storedRelation = semantizer.aiProposals.relations.items.find((candidateRelation) => candidateRelation.id == relation.id);
        // removed during the call to the model
        if (!storedRelation || storedRelation.decision?.status == "deleted") {
            return;
        }
        const storedOptions = relation.propertyOptions.map((option) => toStoredRelationOption(option, classIdByLabel));
        assignIds(storedOptions, "o", getIds(storedRelation.propertyOptions));
        const chosenPropertyIri = storedRelation.decision?.retained?.propertyIri;
        const remainingOptions = storedOptions.concat(storedRelation.decision?.addedPropertyOptions || []);
        const isChoiceRemaining = !chosenPropertyIri || remainingOptions.some((option) => option.propertyIri == chosenPropertyIri);
        if (chosenPropertyIri) {
            delete storedRelation.decision.retained.isToReview;
        }
        // removing an option clears the choice made on it: the chosen option is among the stored ones
        if (!isChoiceRemaining) {
            const chosenOption = storedRelation.propertyOptions.find((option) => option.propertyIri == chosenPropertyIri);
            const keptChoice = readKeptChosenOption(chosenOption, relation, upperClassesByClass, classIdByLabel);
            storedOptions.push(keptChoice.keptOption);
            if (!keptChoice.isFitting) {
                storedRelation.decision.retained.isToReview = true;
            }
            keptChoiceTexts.push(relation.id + " keeps its chosen property " + chosenOption.propertyLabel + ", the AI no longer proposes it");
        }
        storedRelation.propertyOptions = storedOptions;
        storedRelation.fittingPropertiesByClassPair = relation.fittingPropertiesByClassPair;
        storedRelation.hasNoAllowedProperty = relation.hasNoAllowedProperty;
        storedRelation.cardinality = relation.cardinality;
        storedRelation.inverseCardinality = relation.inverseCardinality;
    });
    return keptChoiceTexts;
}

// the chosen option no longer proposed, its assumptions on the ends decided since dropped; isFitting when its property fits
// the superclasses of its ends the model was just given
function readKeptChosenOption(chosenOption, relation, upperClassesByClass, classIdByLabel) {
    const undecidedClasses = [relation.fromClass, relation.toClass].filter((relationClass) => (upperClassesByClass[relationClass] || []).some((upperClass) => upperClass.superClass));
    const keptAssumptions = [];
    getOptionAssumptions(chosenOption).forEach(function (assumption) {
        const assumedClass = undecidedClasses.find((undecidedClass) => classIdByLabel[undecidedClass] == assumption.classId);
        if (assumedClass) {
            keptAssumptions.push({ class: assumedClass, superClass: assumption.superClass });
        }
    });
    const allowedByAssumption = getAllowedByAssumption(getSuperClassCombinations(relation, upperClassesByClass), relation.fittingPropertiesByClassPair);
    const isFitting = isRelationOptionAllowed(allowedByAssumption, chosenOption.propertyIri, Boolean(chosenOption.isInverse), keptAssumptions);
    const { assumes: _chosenAssumptions, ...keptOption } = chosenOption;
    if (keptAssumptions.length > 0) {
        keptOption.assumes = keptAssumptions;
    }
    const storedKeptOption = toStoredRelationOption(keptOption, classIdByLabel);
    return { keptOption: storedKeptOption, isFitting };
}

// one relation of the relations step by its id, null when none
function findProposedRelation(relationsView, relationId) {
    const proposedRelations = relationsView.relations || [];
    const relation = proposedRelations.find((proposedRelation) => proposedRelation.id == relationId);
    return relation || null;
}

// { option } of one of the options of a relation, by the IRI the input names or by the label; null when none
function findRelationOption(relation, optionReference) {
    const lowerCaseOptionReference = String(optionReference || "").toLowerCase();
    const relationOption = relation.propertyOptions.find((option) => option.propertyIri == optionReference || String(option.propertyLabel).toLowerCase() == lowerCaseOptionReference);
    return relationOption || null;
}

// { assumptions } the combination of superclasses the property may carry the relation under, by the domain and range of the
// upper ontologies, empty when the relation touches no undecided class, or { error }: an option the user or the chat adds
// follows the rule of the model
async function readAllowedAssumption(semantizerState, relation, propertyIri, isInverse, preparedSource, source, userContext) {
    const classStepViews = getClassStepViewList(semantizerState);
    const classAnchors = describeClassAnchors(classStepViews);
    const { combinationsByRelation, allowedByRelation } = await readAllowedRelationProperties([relation], classAnchors.upperClassesByClass, preparedSource, source, userContext);
    const allowedCombination = combinationsByRelation[0].find((combination) => isRelationOptionAllowed(allowedByRelation[0], propertyIri, isInverse, combination.assumptions));
    if (!allowedCombination) {
        const wayText = isInverse ? relation.toClass + " to " + relation.fromClass : relation.fromClass + " to " + relation.toClass;
        return { error: "the domain and range of " + propertyIri + " do not fit a relation from " + wayText + " under the superclasses of these classes" };
    }
    return { assumptions: allowedCombination.assumptions };
}

// { summary, entityLabel } of one change on one relation of step 4, or { error }; the relation is found in the view, the change
// written on the stored relation: in its decision for a relation of the AI, in place for a relation the user added.
// allowedAssumptions are the superclasses an added option holds under, read by readAllowedAssumption
function changeProposalRelation(preparedSource, semantizer, semantizerState, changeName, changeInput, allowedAssumptions) {
    const relationId = readText(changeInput.relation);
    const relation = relationId ? findProposedRelation(semantizerState.relations, relationId) : null;
    if (!relation) {
        return { error: "no relation " + JSON.stringify(relationId) + " in the relations proposals, name its id" };
    }
    const changeRelation = relationChangeByName[changeName];
    if (!changeRelation) {
        return { error: "unknown change " + changeName };
    }
    const relationChange = {
        preparedSource: preparedSource,
        semantizer: semantizer,
        semantizerState: semantizerState,
        changeInput: changeInput,
        allowedAssumptions: allowedAssumptions,
        relation: relation,
        isUserAddition: Boolean(relation.isUserAddition),
        storedRelation: findStoredItem(semantizer.aiProposals.relations.items, semantizer.userAdditions.relations, relation),
    };
    const changed = changeRelation(relationChange);
    if (changed.error) {
        return { error: changed.error };
    }
    return { summary: changed.summary, entityLabel: relationId };
}

// each change of a relation, { summary } or { error } of the relationChange that changeProposalRelation reads
const relationChangeByName = {
    apply_relation_decision: applyRelationDecision,
    undo_relation_decision: undoRelationDecision,
    add_relation_property_option: addRelationPropertyOption,
    remove_relation_property_option: removeRelationPropertyOption,
    remove_relation: removeRelation,
};

function applyRelationDecision(relationChange) {
    const { changeInput, relation, isUserAddition, storedRelation } = relationChange;
    const option = findRelationOption(relation, changeInput.property);
    if (!option) {
        return { error: "no property " + JSON.stringify(changeInput.property) + " among the options of " + relation.id };
    }
    setChoice(storedRelation, isUserAddition, { propertyIri: option.propertyIri }, isUserMade(option));
    const summary = "relation " + relation.fromClass + " -> " + relation.toClass + " decided: " + option.propertyLabel;
    return { summary };
}

function undoRelationDecision(relationChange) {
    const { relation, isUserAddition, storedRelation } = relationChange;
    if (!relation.decision) {
        return { error: "the relation " + relation.id + " is not decided" };
    }
    clearChoice(storedRelation, isUserAddition);
    const summary = "relation " + relation.fromClass + " -> " + relation.toClass + " not decided";
    return { summary };
}

function addRelationPropertyOption(relationChange) {
    const { preparedSource, semantizerState, changeInput, allowedAssumptions, relation, isUserAddition, storedRelation } = relationChange;
    const propertyIri = getTermIri(readText(changeInput.propertyIri), preparedSource.modelPrefixes);
    const upperOntologyProperty = findUpperOntologyProperty(preparedSource, propertyIri);
    if (!upperOntologyProperty) {
        return { error: JSON.stringify(changeInput.propertyIri) + " is no property of the upper ontologies, search them with search_upper_ontologies" };
    }
    const propertyLabel = upperOntologyProperty.property.label;
    if (findRelationOption(relation, propertyIri)) {
        return { error: propertyLabel + " is already an option of " + relation.id };
    }
    const addedOption = {
        id: getUserId([relation.propertyOptions]),
        propertyIri: propertyIri,
        propertyLabel: propertyLabel,
        propertySource: upperOntologyProperty.propertySource,
        definition: readText(changeInput.definition),
        probability: readPercentage(changeInput.probability),
        isInverse: Boolean(changeInput.inverse),
    };
    if (allowedAssumptions.length > 0) {
        addedOption.assumes = allowedAssumptions;
    }
    const storedOption = toStoredRelationOption(addedOption, getClassIds(semantizerState).classIdByLabel);
    if (isUserAddition) {
        storedRelation.propertyOptions.push(storedOption);
    } else {
        const decision = getItemDecision(storedRelation);
        decision.addedPropertyOptions = (decision.addedPropertyOptions || []).concat([storedOption]);
    }
    const summary = "property " + addedOption.propertyLabel + " added to the relation " + relation.id + describeAssumptions(allowedAssumptions);
    return { summary };
}

function removeRelationPropertyOption(relationChange) {
    const { changeInput, relation, isUserAddition, storedRelation } = relationChange;
    const removedOption = findRelationOption(relation, changeInput.property);
    if (!removedOption) {
        return { error: "no property " + JSON.stringify(changeInput.property) + " among the options of " + relation.id };
    }
    const userOptions = isUserAddition ? storedRelation.propertyOptions : getItemDecision(storedRelation).addedPropertyOptions || [];
    removeItem(userOptions, removedOption.id, function () {
        storedRelation.decision.removedPropertyOptionIds = (storedRelation.decision.removedPropertyOptionIds || []).concat([removedOption.id]);
    });
    if (relation.decision?.propertyIri == removedOption.propertyIri) {
        clearChoice(storedRelation, isUserAddition);
    }
    const summary = "property removed from the relation " + relation.id;
    return { summary };
}

function removeRelation(relationChange) {
    const { semantizer, relation, storedRelation } = relationChange;
    // the relations computed again from the tables find one of the AI by its classes and its key, deleted
    removeItem(semantizer.userAdditions.relations || [], storedRelation.id, function () {
        clearChoice(storedRelation, false);
        getItemDecision(storedRelation).status = "deleted";
    });
    const summary = "relation " + relation.id + " removed";
    return { summary };
}

export {
    getClassPairKey,
    describeClassAnchors,
    readAllowedRelationProperties,
    proposeRelationProperties,
    getRelationsToProposeAgain,
    proposeRelationsAgain,
    findProposedRelation,
    readAllowedAssumption,
    changeProposalRelation,
};
