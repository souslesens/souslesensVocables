import { changeMappingSemantizer } from "../semantizerStore.js";
import { getDecidedSemantizer, classIdPrefixByStep, assignClassProposalIds, assignIds, getIds, getClassLabels, classSteps, getClassIds, isKept } from "../semantizerView.js";
import { computeRelations, toStoredRelation, getRelationIdentityKey } from "../relations/relationComputation.js";

// { decidedSemantizer, droppedRelationsText }: the proposal of a step written in place of the one before, read again right
// before so that the decisions taken while the model worked are kept; the decisions of the proposal replaced go with it,
// the user additions stay. computedFacts, by their key in computed, are what the code read for the proposal
async function saveStepProposedAgain(source, databaseId, step, stepProposal, schema, computedFacts) {
    const savedStep = await changeMappingSemantizer(source, databaseId, function (savedSemantizer) {
        if (!savedSemantizer) {
            return { error: "the keys of this database were deleted while the model worked" };
        }
        Object.entries(computedFacts || {}).forEach(([factKey, fact]) => (savedSemantizer.computed[factKey] = fact));
        const decidedBefore = getDecidedSemantizer(savedSemantizer);
        if (step in classIdPrefixByStep) {
            assignClassProposalIds(step, stepProposal, savedSemantizer.aiProposals[step]);
        }
        if (step == "relations") {
            assignIds(stepProposal.items, "l", getIds(savedSemantizer.aiProposals.relations?.items));
        }
        savedSemantizer.aiProposals[step] = stepProposal;
        const droppedRelationsText = carryStepProposedAgain(savedSemantizer, step, schema, decidedBefore);
        return { decidedSemantizer: getDecidedSemantizer(savedSemantizer), droppedRelationsText };
    });
    return savedStep;
}

// the next steps keep up with a step proposed again: the relations the user added on a class gone leave, said in
// droppedRelationsText, the relations of the AI are computed again. decidedBefore is the view before the new proposal
function carryStepProposedAgain(semantizer, step, schema, decidedBefore) {
    const classLabelById = getClassLabels(getDecidedSemantizer(semantizer)).classLabelById;
    const userRelations = semantizer.userAdditions.relations || [];
    const orphanRelations = userRelations.filter((relation) => !classLabelById[relation.fromClassId] || !classLabelById[relation.toClassId]);
    let droppedRelationsText = "";
    if (orphanRelations.length > 0) {
        const labelBeforeById = decidedBefore ? getClassLabels(decidedBefore).classLabelById : {};
        const orphanRelationTexts = orphanRelations.map(
            (relation) => (labelBeforeById[relation.fromClassId] || relation.fromClassId) + " -> " + (labelBeforeById[relation.toClassId] || relation.toClassId),
        );
        semantizer.userAdditions.relations = userRelations.filter((relation) => !orphanRelations.includes(relation));
        droppedRelationsText = "relations added by hand dropped, one of their classes is gone: " + orphanRelationTexts.join(", ");
    }
    const isClassStep = classSteps.includes(step);
    if (isClassStep && semantizer.aiProposals.relations && semantizer.aiProposals.orchestrations) {
        recomputeRelations(semantizer, schema);
    }
    return droppedRelationsText;
}

// the relations of step 4 follow a change of the tables or of the classes: a relation computed again keeps its id, its options
// and its decision, a relation gone with its table or its class leaves, a relation the user added stays and the same relation of the
// AI is left out; { relationsText } says what changed
function recomputeRelations(semantizer, schema) {
    const relationsProposal = semantizer.aiProposals.relations;
    const decidedSemantizer = getDecidedSemantizer(semantizer);
    const classIds = getClassIds(decidedSemantizer);
    const computedRelations = computeRelations(schema, decidedSemantizer, decidedSemantizer.orchestrations);
    const storedComputedRelations = computedRelations.map((computedRelation) => toStoredRelation(computedRelation, classIds));
    const relationByIdentity = {};
    relationsProposal.items.forEach((relation) => (relationByIdentity[getRelationIdentityKey(relation)] = relation));
    const userIdentities = (semantizer.userAdditions.relations || []).map(getRelationIdentityKey);
    const proposedComputedRelations = storedComputedRelations.filter((computedRelation) => !userIdentities.includes(getRelationIdentityKey(computedRelation)));
    const keptRelations = proposedComputedRelations.map(function (computedRelation) {
        const keptRelation = relationByIdentity[getRelationIdentityKey(computedRelation)];
        if (!keptRelation) {
            assignIds(computedRelation.propertyOptions, "o");
            return computedRelation;
        }
        // the schema may have changed since the proposal
        if (keptRelation.foreignKey && computedRelation.foreignKey) {
            keptRelation.foreignKey.multiplicities = computedRelation.foreignKey.multiplicities;
        }
        return keptRelation;
    });
    const keptIds = getIds(keptRelations);
    const addedRelations = keptRelations.filter((relation) => !relation.id);
    const removedRelations = relationsProposal.items.filter((relation) => isKept(relation) && !keptIds.includes(relation.id));
    assignIds(keptRelations, "l", getIds(relationsProposal.items));
    relationsProposal.items = keptRelations;
    const relationsText = "relations of step 4: " + addedRelations.length + " added, without property yet, " + removedRelations.length + " removed";
    return { relationsText };
}

export { saveStepProposedAgain, recomputeRelations };
