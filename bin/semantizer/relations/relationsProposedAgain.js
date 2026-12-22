import { describeClassAnchors, proposeRelationProperties, getAllowedByAssumption, getRelationAlternatives, isRelationOptionAllowed } from "./relationProperties.js";
import { describeExecutionError } from "../../errorText.js";
import SocketManager from "../../socketManager.js";
import { databaseAnalysisChannel, readDecidedSemantizer } from "../database/databaseAnalysis.js";
import { getDecidedSemantizer, getClassIds, getIds, assignIds, getClassStepViewList } from "../semantizerView.js";
import { getPreparedSource } from "../sourcePreparation.js";
import { changeMappingSemantizer } from "../semantizerStore.js";
import { toStoredRelationOption, getOptionAssumptions } from "./relationComputation.js";

// the relations of the AI touching a decided class whose options were not proposed under its superclass, its own or one
// the user chose, with every superclass the other end may take. A relation added by hand keeps the options of its user
function getRelationsToProposeAgain(decidedSemantizer, classLabel) {
    if (!decidedSemantizer.relations || !decidedSemantizer.orchestrations) {
        return [];
    }
    const upperClassesByClass = describeClassAnchors(getClassStepViewList(decidedSemantizer)).upperClassesByClass;
    const upperClasses = upperClassesByClass[classLabel] || [];
    const isDecided = upperClasses.length == 1 && !upperClasses[0].superClass;
    if (!isDecided) {
        return [];
    }
    const relationsToProposeAgain = decidedSemantizer.relations.relations.filter(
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
    const isProposed = otherUpperClasses.every((otherUpperClass) => Boolean(fittingPropertiesByClassPair[classIri + " " + otherUpperClass.classIri]));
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
    const decidedSemantizer = await readDecidedSemantizer(source, databaseId);
    const relations = decidedSemantizer.relations.relations.filter((relation) => relationIds.includes(relation.id));
    const prepared = await getPreparedSource(source);
    if (prepared.error) {
        return { error: prepared.error };
    }
    const preparedSource = prepared.preparedSource;
    const classAnchors = describeClassAnchors(getClassStepViewList(decidedSemantizer));
    console.log("semantizer: relations of " + classLabel + " sent to the model again: " + relationIds.join(", "));
    // nothing waits on the progress lines of a change by hand
    const propertiesError = await proposeRelationProperties(relations, classAnchors, decidedSemantizer.masterData.domain, preparedSource, source, userContext, function () {});
    if (propertiesError) {
        return propertiesError;
    }
    // read again: the user went on deciding during the call to the model
    const proposedAgain = await changeMappingSemantizer(source, databaseId, function (semantizer) {
        const currentDecidedSemantizer = getDecidedSemantizer(semantizer);
        if (currentDecidedSemantizer.relations?.proposedAt != decidedSemantizer.relations.proposedAt) {
            return null;
        }
        const currentUpperClassesByClass = describeClassAnchors([
            currentDecidedSemantizer.masterData,
            currentDecidedSemantizer.coreReferenceData,
            currentDecidedSemantizer.orchestrations,
        ]).upperClassesByClass;
        // a relation whose end took another superclass meanwhile was proposed on superclasses gone
        const unchangedRelations = relations.filter((relation) =>
            [relation.fromClass, relation.toClass].every(
                (relationClass) => JSON.stringify(currentUpperClassesByClass[relationClass]) == JSON.stringify(classAnchors.upperClassesByClass[relationClass]),
            ),
        );
        if (unchangedRelations.length == 0) {
            return null;
        }
        const keptChoiceTexts = writeRelationOptionsProposedAgain(semantizer, unchangedRelations, getClassIds(currentDecidedSemantizer).classIdByLabel, currentUpperClassesByClass);
        const keptChoicesText = keptChoiceTexts.length > 0 ? "; " + keptChoiceTexts.join("; ") : "";
        const unchangedRelationIds = getIds(unchangedRelations);
        const summary = unchangedRelations.length + " relations of " + classLabel + " proposed again by the AI: " + unchangedRelationIds.join(", ") + keptChoicesText;
        semantizer.changeLog.push({
            step: "relations",
            change: "propose_relations_again",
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
    const allowedByAssumption = getAllowedByAssumption(getRelationAlternatives(relation, upperClassesByClass), relation.fittingPropertiesByClassPair);
    const isFitting = isRelationOptionAllowed(allowedByAssumption, chosenOption.propertyIri, Boolean(chosenOption.inverse), keptAssumptions);
    const { assumes: _chosenAssumptions, ...keptOption } = chosenOption;
    if (keptAssumptions.length > 0) {
        keptOption.assumes = keptAssumptions;
    }
    const storedKeptOption = toStoredRelationOption(keptOption, classIdByLabel);
    return { keptOption: storedKeptOption, isFitting };
}

export { getRelationsToProposeAgain, proposeRelationsAgain };
