import { describeClassAnchors, proposeLinkProperties, getAllowedByAssumption, getLinkAlternatives, isLinkOptionAllowed } from "./linkProperties.js";
import { describeExecutionError } from "../../errorText.js";
import SocketManager from "../../socketManager.js";
import { databaseAnalysisChannel, getDatabaseAnalysis } from "../database/databaseAnalysis.js";
import { getDecidedSemantizer, getClassIds, getIds, assignIds } from "../semantizerView.js";
import { getPreparedSource, getNotPreparedError } from "../../AI/aiMappingModeler/sourcePreparation.js";
import { changeMappingSemantizer } from "../semantizerStore.js";
import { toStoredLinkOption, getOptionAssumptions } from "./linkComputation.js";

// the relations of the AI touching a decided class whose options were not proposed under its superclass, its own or one
// the user chose, with every superclass the other end may take. A relation added by hand keeps the options of its user
function getLinksToProposeAgain(decidedSemantizer, classLabel) {
    if (!decidedSemantizer.links || !decidedSemantizer.orchestrations) {
        return [];
    }
    const upperClassesByClass = describeClassAnchors([decidedSemantizer.masterData, decidedSemantizer.coreReferenceData, decidedSemantizer.orchestrations]).upperClassesByClass;
    const upperClasses = upperClassesByClass[classLabel] || [];
    const isDecided = upperClasses.length == 1 && !upperClasses[0].superClass;
    if (!isDecided) {
        return [];
    }
    const linksToProposeAgain = decidedSemantizer.links.links.filter(
        (link) => !link.isUserAddition && (link.fromClass == classLabel || link.toClass == classLabel) && !isProposedUnder(link, classLabel, upperClasses[0].classIri, upperClassesByClass),
    );
    return linksToProposeAgain;
}

// fittingPropertiesByClassPair keeps both ways of each pair the proposal read, "fromIri toIri" and "toIri fromIri"
function isProposedUnder(link, classLabel, classIri, upperClassesByClass) {
    const otherClass = link.fromClass == classLabel ? link.toClass : link.fromClass;
    const otherUpperClasses = upperClassesByClass[otherClass] || [];
    const fittingPropertiesByClassPair = link.fittingPropertiesByClassPair || {};
    const isProposed = otherUpperClasses.every((otherUpperClass) => Boolean(fittingPropertiesByClassPair[classIri + " " + otherUpperClass.classIri]));
    return isProposed;
}

// run once the decision of the class is saved, its page told on the socket when done: the model proposes again the
// relations of linkIds, their options replaced, the choice and the options of the user kept. Never rejects
async function proposeLinksAgain(source, databaseId, classLabel, linkIds, userContext) {
    let proposedAgain = null;
    try {
        proposedAgain = await proposeAndWriteLinksAgain(source, databaseId, classLabel, linkIds, userContext);
    } catch (error) {
        console.error("semantizer: relations of " + classLabel + " not proposed again:", error);
        proposedAgain = { error: describeExecutionError(error) };
    }
    if (!proposedAgain) {
        return;
    }
    const linksProposedAgainText = proposedAgain.error ? "the relations of " + classLabel + " were not proposed again: " + proposedAgain.error : proposedAgain.summary;
    SocketManager.message(userContext.clientSocketId, databaseAnalysisChannel, { databaseId: databaseId, linksProposedAgainText: linksProposedAgainText });
}

// { summary } once written and logged in the changeLog, { error }, or null when every relation changed during the call to
// the model: the change made then proposes them again if needed
async function proposeAndWriteLinksAgain(source, databaseId, classLabel, linkIds, userContext) {
    const decidedSemantizer = getDecidedSemantizer((await getDatabaseAnalysis(source, databaseId)).semantizer);
    const links = decidedSemantizer.links.links.filter((link) => linkIds.includes(link.id));
    const preparedSource = await getPreparedSource(source);
    if (!preparedSource) {
        return { error: getNotPreparedError(source) };
    }
    const classAnchors = describeClassAnchors([decidedSemantizer.masterData, decidedSemantizer.coreReferenceData, decidedSemantizer.orchestrations]);
    console.log("semantizer: relations of " + classLabel + " sent to the model again: " + linkIds.join(", "));
    // nothing waits on the progress lines of a change by hand
    const propertiesError = await proposeLinkProperties(links, classAnchors, decidedSemantizer.masterData.domain, preparedSource, source, userContext, function () {});
    if (propertiesError) {
        return propertiesError;
    }
    // read again: the user went on deciding during the call to the model
    const proposedAgain = await changeMappingSemantizer(source, databaseId, function (semantizer) {
        const currentDecidedSemantizer = getDecidedSemantizer(semantizer);
        if (currentDecidedSemantizer.links?.proposedAt != decidedSemantizer.links.proposedAt) {
            return null;
        }
        const currentUpperClassesByClass = describeClassAnchors([
            currentDecidedSemantizer.masterData,
            currentDecidedSemantizer.coreReferenceData,
            currentDecidedSemantizer.orchestrations,
        ]).upperClassesByClass;
        // a relation whose end took another superclass meanwhile was proposed on superclasses gone
        const unchangedLinks = links.filter((link) =>
            [link.fromClass, link.toClass].every((linkClass) => JSON.stringify(currentUpperClassesByClass[linkClass]) == JSON.stringify(classAnchors.upperClassesByClass[linkClass])),
        );
        if (unchangedLinks.length == 0) {
            return null;
        }
        const keptChoiceTexts = writeLinkOptionsProposedAgain(semantizer, unchangedLinks, getClassIds(currentDecidedSemantizer).classIdByLabel, currentUpperClassesByClass);
        const keptChoicesText = keptChoiceTexts.length > 0 ? "; " + keptChoiceTexts.join("; ") : "";
        const unchangedLinkIds = getIds(unchangedLinks);
        const summary = unchangedLinks.length + " relations of " + classLabel + " proposed again by the AI: " + unchangedLinkIds.join(", ") + keptChoicesText;
        semantizer.changeLog.push({
            step: "links",
            change: "propose_links_again",
            entry: classLabel,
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
function writeLinkOptionsProposedAgain(semantizer, links, classIdByLabel, upperClassesByClass) {
    const keptChoiceTexts = [];
    links.forEach(function (link) {
        const storedLink = semantizer.aiProposals.links.items.find((candidateLink) => candidateLink.id == link.id);
        // removed during the call to the model
        if (!storedLink || storedLink.decision?.status == "deleted") {
            return;
        }
        const storedOptions = link.propertyOptions.map((option) => toStoredLinkOption(option, classIdByLabel));
        assignIds(storedOptions, "o", getIds(storedLink.propertyOptions));
        const chosenPropertyIri = storedLink.decision?.retained?.propertyIri;
        const remainingOptions = storedOptions.concat(storedLink.decision?.addedPropertyOptions || []);
        const isChoiceRemaining = !chosenPropertyIri || remainingOptions.some((option) => option.propertyIri == chosenPropertyIri);
        if (chosenPropertyIri) {
            delete storedLink.decision.retained.isToReview;
        }
        // removing an option clears the choice made on it: the chosen option is among the stored ones
        if (!isChoiceRemaining) {
            const chosenOption = storedLink.propertyOptions.find((option) => option.propertyIri == chosenPropertyIri);
            const keptChoice = readKeptChosenOption(chosenOption, link, upperClassesByClass, classIdByLabel);
            storedOptions.push(keptChoice.keptOption);
            if (!keptChoice.isFitting) {
                storedLink.decision.retained.isToReview = true;
            }
            keptChoiceTexts.push(link.id + " keeps its chosen property " + chosenOption.propertyLabel + ", the AI no longer proposes it");
        }
        storedLink.propertyOptions = storedOptions;
        storedLink.fittingPropertiesByClassPair = link.fittingPropertiesByClassPair;
        storedLink.hasNoAllowedProperty = link.hasNoAllowedProperty;
        storedLink.cardinality = link.cardinality;
        storedLink.inverseCardinality = link.inverseCardinality;
    });
    return keptChoiceTexts;
}

// the chosen option no longer proposed, its assumptions on the ends decided since dropped; isFitting when its property fits
// the superclasses of its ends the model was just given
function readKeptChosenOption(chosenOption, link, upperClassesByClass, classIdByLabel) {
    const undecidedClasses = [link.fromClass, link.toClass].filter((linkClass) => (upperClassesByClass[linkClass] || []).some((upperClass) => upperClass.superClass));
    const keptAssumptions = [];
    getOptionAssumptions(chosenOption).forEach(function (assumption) {
        const assumedClass = undecidedClasses.find((undecidedClass) => classIdByLabel[undecidedClass] == assumption.classId);
        if (assumedClass) {
            keptAssumptions.push({ class: assumedClass, superClass: assumption.superClass });
        }
    });
    const allowedByAssumption = getAllowedByAssumption(getLinkAlternatives(link, upperClassesByClass), link.fittingPropertiesByClassPair);
    const isFitting = isLinkOptionAllowed(allowedByAssumption, chosenOption.propertyIri, Boolean(chosenOption.inverse), keptAssumptions);
    const { assumes: _chosenAssumptions, ...keptOption } = chosenOption;
    if (keptAssumptions.length > 0) {
        keptOption.assumes = keptAssumptions;
    }
    const storedKeptOption = toStoredLinkOption(keptOption, classIdByLabel);
    return { keptOption: storedKeptOption, isFitting };
}

export { getLinksToProposeAgain, proposeLinksAgain };
