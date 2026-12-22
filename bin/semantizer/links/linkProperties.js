import { join } from "path";
import { promptsDirectory, askKeyModel } from "../semantizerModel.js";
import { readText } from "../../AI/llm/modelAnswer.js";
import { getStepItems, getDecidedClassLabel, getDecidedReading, findParentOption } from "../semantizerView.js";
import { setRunnerSource } from "../../remoteCodeRunner.js";
import { getPairProperties, getTermIri } from "../../AI/ontologyText/ontologyModelReading.js";
import { describeLinkEvidence } from "./linkComputation.js";
import { readFileSync } from "fs";

const linkPropertiesPromptPath = join(promptsDirectory, "link_properties.md");
// per combination of superclasses the ends of a link may take
const maxPropertyOptions = 3;
// about 1.4 s each, measured on sully: 145 combinations in 203 s; beyond about 4 minutes, the user decides superclasses first
const maxLinkCombinations = 180;
const maxClassesToDecideShown = 5;

const maxParallelPairReadings = 10;

// the properties whose domain or range fit both classes of each { fromClass, toClass }, by "fromClass toClass", read as
// the plugin checks its restrictions: the source with every ontology it imports, directly or not
async function readFittingPropertiesByClassPair(source, classPairs, preparedSource, userContext) {
    if (!globalThis.Config.sources[source]) {
        setRunnerSource(source, userContext.userSources[source]);
    }
    // two columns or two links between the same classes read the same pair
    const classPairsByKey = {};
    classPairs.forEach((classPair) => (classPairsByKey[classPair.fromClass + " " + classPair.toClass] = classPair));
    const classPairKeys = Object.keys(classPairsByKey);
    // a name of its own: the runner keeps a model by source name, and two requests may run at once
    const checkSource = source + "#restrictionSuggestion" + Date.now() + Math.random();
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
// isIgnoringLinkChoices: a superclass the user chose in step 4 is a trial, the class counts as not decided
function describeClassAnchors(stepViews, isIgnoringLinkChoices) {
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
            const isTrialChoiceIgnored = isIgnoringLinkChoices && entry.decision && entry.decision.isChosenInLinks;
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

// the combinations a link is proposed under, as link_properties.md asks: one per pair of superclasses its two ends may
// still take, each with the superclasses it assumes, those of the undecided ends; a link from a class to itself takes
// the same superclass at both ends
function getLinkAlternatives(link, upperClassesByClass) {
    const fromUpperClasses = upperClassesByClass[link.fromClass] || [];
    const toUpperClasses = upperClassesByClass[link.toClass] || [];
    const isLinkToItself = link.fromClass == link.toClass;
    const linkAlternatives = [];
    fromUpperClasses.forEach(function (fromUpperClass) {
        const toUpperClassesOfPair = isLinkToItself ? [fromUpperClass] : toUpperClasses;
        toUpperClassesOfPair.forEach(function (toUpperClass) {
            const assumptions = [];
            if (fromUpperClass.superClass) {
                assumptions.push({ class: link.fromClass, superClass: fromUpperClass.superClass });
            }
            if (toUpperClass.superClass && !isLinkToItself) {
                assumptions.push({ class: link.toClass, superClass: toUpperClass.superClass });
            }
            linkAlternatives.push({ assumptions: assumptions, fromIris: [fromUpperClass.classIri], toIris: [toUpperClass.classIri] });
        });
    });
    // an end with no upper class: nothing is allowed, the model reads it
    if (linkAlternatives.length == 0) {
        linkAlternatives.push({ assumptions: [], fromIris: [], toIris: [] });
    }
    return linkAlternatives;
}

function getAssumptionKey(assumptions) {
    const assumptionTexts = assumptions.map((assumption) => assumption.class + "|" + assumption.superClass);
    const assumptionKey = assumptionTexts.join(" & ");
    return assumptionKey;
}

// per link, the properties whose domain and range fit its two classes by assumption key, each way: what a property
// option of the link may be, proposed by the model, the chat or the user
async function readAllowedLinkProperties(links, upperClassesByClass, preparedSource, source, userContext) {
    const linkAlternatives = links.map((link) => getLinkAlternatives(link, upperClassesByClass));
    const classPairs = [];
    const classPairKeysByLink = linkAlternatives.map(function (alternatives) {
        const linkClassPairKeys = [];
        alternatives.forEach(function (alternative) {
            alternative.fromIris.forEach(function (fromIri) {
                alternative.toIris.forEach(function (toIri) {
                    classPairs.push({ fromClass: fromIri, toClass: toIri }, { fromClass: toIri, toClass: fromIri });
                    linkClassPairKeys.push(fromIri + " " + toIri, toIri + " " + fromIri);
                });
            });
        });
        return linkClassPairKeys;
    });
    const fittingPropertiesByClassPair = await readFittingPropertiesByClassPair(source, classPairs, preparedSource, userContext);
    const allowedByLink = linkAlternatives.map((alternatives) => getAllowedByAssumption(alternatives, fittingPropertiesByClassPair));
    // the properties fitting each pair of superclasses, by "fromIri toIri", each way: a link proposed again once a
    // superclass is decided checks its options against the pair
    const fittingByLink = classPairKeysByLink.map(function (linkClassPairKeys) {
        const linkFittingProperties = {};
        linkClassPairKeys.forEach((classPairKey) => (linkFittingProperties[classPairKey] = fittingPropertiesByClassPair[classPairKey]));
        return linkFittingProperties;
    });
    return { linkAlternatives, allowedByLink, fittingByLink };
}

// the properties fitting each alternative of a link by its assumption key, each way
function getAllowedByAssumption(alternatives, fittingPropertiesByClassPair) {
    const allowedByAssumption = {};
    alternatives.forEach(function (alternative) {
        allowedByAssumption[getAssumptionKey(alternative.assumptions)] = getAlternativeProperties(alternative, fittingPropertiesByClassPair);
    });
    return allowedByAssumption;
}

// whether a property may carry a link, its way and under the combination of superclasses the option assumes, from
// allowedByLink of the link
function isLinkOptionAllowed(allowedByAssumption, propertyIri, isInverse, assumptions) {
    const allowedProperties = allowedByAssumption[getAssumptionKey(assumptions)];
    const allowedWayProperties = allowedProperties ? (isInverse ? allowedProperties.inverseProperties : allowedProperties.forwardProperties) : null;
    const isAllowed = Boolean(allowedWayProperties) && allowedWayProperties.has(propertyIri);
    return isAllowed;
}

// the properties whose domain and range fit an alternative of a link, each way: forward from its FROM class to its TO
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

// the options of the links: each link keeps the options the model named among the properties allowed for it, under the
// combination of superclasses the option names by its number, in the order the model wrote them, at most
// maxPropertyOptions per combination; the cardinality is read from the answer too
function readPropertyOptions(links, answeredLinks, preparedSource, linkAlternatives, allowedByLink) {
    const answeredByLinkIndex = {};
    let droppedOptionCount = 0;
    (Array.isArray(answeredLinks) ? answeredLinks : []).forEach(function (answeredLink) {
        if (answeredLink && answeredLink.link > 0) {
            answeredByLinkIndex[answeredLink.link] = answeredLink;
        }
    });
    links.forEach(function (link, linkIndex) {
        const answeredLink = answeredByLinkIndex[linkIndex + 1] || {};
        const options = [];
        const optionCountByAssumption = {};
        (Array.isArray(answeredLink.options) ? answeredLink.options : []).forEach(function (option) {
            const propertyIri = getTermIri(readText(option.property), preparedSource.modelPrefixes);
            const propertySource = propertyIri ? getPropertySource(preparedSource, propertyIri) : null;
            const property = propertySource ? preparedSource.ontologyModels[propertySource].properties[propertyIri] : null;
            if (!propertySource || !property) {
                return;
            }
            const alternative = linkAlternatives[linkIndex][Number(option.combination) - 1];
            if (!alternative) {
                return;
            }
            const assumptionKey = getAssumptionKey(alternative.assumptions);
            if (!isLinkOptionAllowed(allowedByLink[linkIndex], propertyIri, Boolean(option.inverse), alternative.assumptions)) {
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
        link.propertyOptions = options;
        // the schema gives the multiplicities of a declared foreign key
        if (link.foreignKey && link.foreignKey.multiplicities) {
            return;
        }
        const answeredCardinality = readText(answeredLink.cardinality).toLowerCase();
        const answeredInverseCardinality = readText(answeredLink.inverseCardinality).toLowerCase();
        // a link proposed again keeps its cardinality when the answer gives none
        link.cardinality = cardinalityWords.includes(answeredCardinality) ? answeredCardinality : link.cardinality;
        link.inverseCardinality = cardinalityWords.includes(answeredInverseCardinality) ? answeredInverseCardinality : link.inverseCardinality;
    });
    return droppedOptionCount;
}

// the words link_properties.md asks for a cardinality
const cardinalityWords = ["one", "several"];

// the classes whose superclass to decide first when the links make too many combinations, by the number of combinations
// their links make, most first
function getClassesMakingCombinations(links, linkAlternatives) {
    const combinationCountByClass = {};
    links.forEach(function (link, linkIndex) {
        const alternatives = linkAlternatives[linkIndex];
        const assumedClasses = new Set();
        alternatives.forEach((alternative) => alternative.assumptions.forEach((assumption) => assumedClasses.add(assumption.class)));
        assumedClasses.forEach((assumedClass) => (combinationCountByClass[assumedClass] = (combinationCountByClass[assumedClass] || 0) + alternatives.length));
    });
    const classesMakingCombinations = Object.keys(combinationCountByClass);
    classesMakingCombinations.sort((classA, classB) => combinationCountByClass[classB] - combinationCountByClass[classA] || classA.localeCompare(classB));
    return classesMakingCombinations;
}

// the property options of every link, by the object properties of the upper ontologies, for each combination of the
// superclasses its ends may still take
async function proposeLinkProperties(links, classAnchors, domain, preparedSource, source, userContext, tellStep) {
    if (links.length == 0) {
        return null;
    }
    // counted before the upper ontologies are read, so that a refused proposal reads nothing
    const countedAlternatives = links.map((link) => getLinkAlternatives(link, classAnchors.upperClassesByClass));
    const combinationCount = countedAlternatives.reduce((count, alternatives) => count + alternatives.length, 0);
    if (combinationCount > maxLinkCombinations) {
        const classesToDecide = getClassesMakingCombinations(links, countedAlternatives);
        const classesToDecideShown = classesToDecide.slice(0, maxClassesToDecideShown);
        const tooManyCombinationsError =
            "the links make " +
            combinationCount +
            " combinations of superclasses, more than " +
            maxLinkCombinations +
            " the model answers in a few minutes: decide the superclass of some classes first, those making the most combinations are " +
            classesToDecideShown.join(", ");
        return { error: tooManyCombinationsError };
    }
    // a property is proposed only when its domain and range fit both classes: the model chooses among them
    tellStep("the properties whose domain and range fit each link are read in the upper ontologies");
    const { linkAlternatives, allowedByLink, fittingByLink } = await readAllowedLinkProperties(links, classAnchors.upperClassesByClass, preparedSource, source, userContext);
    links.forEach((link, linkIndex) => (link.fittingPropertiesByClassPair = fittingByLink[linkIndex]));
    const getPropertyText = function (propertyIri) {
        const propertySource = getPropertySource(preparedSource, propertyIri);
        const property = propertySource ? preparedSource.ontologyModels[propertySource].properties[propertyIri] : null;
        const propertyText = (property?.label || propertyIri) + " <" + propertyIri + ">";
        return propertyText;
    };
    const linkLines = links.map(function (link, linkIndex) {
        const linkLine =
            "Link " +
            (linkIndex + 1) +
            ": " +
            link.fromClass +
            " -> " +
            link.toClass +
            (link.viaOrchestration ? ", participation in " + link.viaOrchestration : "") +
            ", " +
            describeLinkEvidence(link);
        const anchorLines = [classAnchors.anchorTexts[link.fromClass], classAnchors.anchorTexts[link.toClass]].filter(Boolean);
        linkAlternatives[linkIndex].forEach(function (alternative, alternativeIndex) {
            const allowedProperties = allowedByLink[linkIndex][getAssumptionKey(alternative.assumptions)];
            const forwardTexts = Array.from(allowedProperties.forwardProperties).map(getPropertyText);
            const inverseTexts = Array.from(allowedProperties.inverseProperties).map(getPropertyText);
            const assumptionTexts = alternative.assumptions.map((assumption) => assumption.class + " is a " + assumption.superClass);
            const combinationText = "combination " + (alternativeIndex + 1) + (assumptionTexts.length > 0 ? ", if " + assumptionTexts.join(" and ") : "") + ", ";
            anchorLines.push(combinationText + "allowed: " + (forwardTexts.join(", ") || "none") + "; allowed with inverse true: " + (inverseTexts.join(", ") || "none"));
        });
        const indentedAnchorLines = anchorLines.map((anchorLine) => "\n  " + anchorLine);
        const anchoredLinkLine = linkLine + indentedAnchorLines.join("");
        return anchoredLinkLine;
    });
    links.forEach(function (link, linkIndex) {
        const allowedAlternatives = Object.values(allowedByLink[linkIndex]);
        const hasBothUpperClasses = Boolean(classAnchors.upperClassesByClass[link.fromClass]) && Boolean(classAnchors.upperClassesByClass[link.toClass]);
        link.hasNoAllowedProperty =
            hasBothUpperClasses && allowedAlternatives.every((allowedProperties) => allowedProperties.forwardProperties.size == 0 && allowedProperties.inverseProperties.size == 0);
    });
    const propertiesText = getObjectPropertiesText(preparedSource.modelText);
    const linkPropertiesPrompt =
        readFileSync(linkPropertiesPromptPath, "utf8") +
        "\n\n# Upper ontologies, most abstract first\n\n" +
        propertiesText +
        "\n\n# Domain\n\n" +
        domain +
        "\n\n# Links\n\n" +
        linkLines.join("\n\n") +
        "\n";
    tellStep("the model proposes the properties of the upper ontologies for the links, about a minute");
    const answer = await askKeyModel(linkPropertiesPrompt);
    if (answer.error) {
        return { error: answer.error };
    }
    const droppedOptionCount = readPropertyOptions(links, answer.answer?.links, preparedSource, linkAlternatives, allowedByLink);
    tellStep(droppedOptionCount + " options outside the properties allowed by domain and range dropped");
    return null;
}

// { propertySource } of a property of the upper ontologies of the source, the first ontology holding it; null when no one does
function getPropertySource(preparedSource, propertyIri) {
    const propertySource = preparedSource.checkedOntologies.find((ontology) => preparedSource.ontologyModels[ontology]?.properties?.[propertyIri]);
    return propertySource || null;
}

export { describeClassAnchors, readAllowedLinkProperties, isLinkOptionAllowed, getPropertySource, proposeLinkProperties, getAllowedByAssumption, getLinkAlternatives };
