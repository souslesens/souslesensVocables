import { changeMappingSemantizer } from "../semantizerStore.js";
import { getDecidedSemantizer, classIdPrefixByStep, assignClassProposalIds, assignIds, getIds, getClassLabels, classSteps, getClassIds, isKept } from "../semantizerView.js";
import { computeLinks, toStoredLink, getLinkIdentityKey } from "../links/linkComputation.js";

// { decidedSemantizer, droppedLinksText }: the proposal of a step written in place of the one before, read again right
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
        if (step == "links") {
            assignIds(stepProposal.items, "l", getIds(savedSemantizer.aiProposals.links?.items));
        }
        savedSemantizer.aiProposals[step] = stepProposal;
        const droppedLinksText = carryStepProposedAgain(savedSemantizer, step, schema, decidedBefore);
        return { decidedSemantizer: getDecidedSemantizer(savedSemantizer), droppedLinksText };
    });
    return savedStep;
}

// the next steps keep up with a step proposed again: the relations the user added on a class gone leave, said in
// droppedLinksText, the relations of the AI are computed again. decidedBefore is the view before the new proposal
function carryStepProposedAgain(semantizer, step, schema, decidedBefore) {
    const classLabelById = getClassLabels(getDecidedSemantizer(semantizer)).classLabelById;
    const userLinks = semantizer.userAdditions.links || [];
    const orphanLinks = userLinks.filter((link) => !classLabelById[link.fromClassId] || !classLabelById[link.toClassId]);
    let droppedLinksText = "";
    if (orphanLinks.length > 0) {
        const labelBeforeById = decidedBefore ? getClassLabels(decidedBefore).classLabelById : {};
        const orphanLinkTexts = orphanLinks.map((link) => (labelBeforeById[link.fromClassId] || link.fromClassId) + " -> " + (labelBeforeById[link.toClassId] || link.toClassId));
        semantizer.userAdditions.links = userLinks.filter((link) => !orphanLinks.includes(link));
        droppedLinksText = "relations added by hand dropped, one of their classes is gone: " + orphanLinkTexts.join(", ");
    }
    const isClassStep = classSteps.includes(step);
    if (isClassStep && semantizer.aiProposals.links && semantizer.aiProposals.orchestrations) {
        recomputeLinks(semantizer, schema);
    }
    return droppedLinksText;
}

// the links of step 4 follow a change of the tables or of the classes: a link computed again keeps its id, its options
// and its decision, a link gone with its table or its class leaves, a link the user added stays and the same link of the
// AI is left out; { linksText } says what changed
function recomputeLinks(semantizer, schema) {
    const linksProposal = semantizer.aiProposals.links;
    const decidedSemantizer = getDecidedSemantizer(semantizer);
    const classIds = getClassIds(decidedSemantizer);
    const computedLinks = computeLinks(schema, decidedSemantizer, decidedSemantizer.orchestrations);
    const storedComputedLinks = computedLinks.map((computedLink) => toStoredLink(computedLink, classIds));
    const linkByIdentity = {};
    linksProposal.items.forEach((link) => (linkByIdentity[getLinkIdentityKey(link)] = link));
    const userIdentities = (semantizer.userAdditions.links || []).map(getLinkIdentityKey);
    const proposedComputedLinks = storedComputedLinks.filter((computedLink) => !userIdentities.includes(getLinkIdentityKey(computedLink)));
    const keptLinks = proposedComputedLinks.map(function (computedLink) {
        const keptLink = linkByIdentity[getLinkIdentityKey(computedLink)];
        if (!keptLink) {
            assignIds(computedLink.propertyOptions, "o");
            return computedLink;
        }
        // the schema may have changed since the proposal
        if (keptLink.foreignKey && computedLink.foreignKey) {
            keptLink.foreignKey.multiplicities = computedLink.foreignKey.multiplicities;
        }
        return keptLink;
    });
    const keptIds = getIds(keptLinks);
    const addedLinks = keptLinks.filter((link) => !link.id);
    const removedLinks = linksProposal.items.filter((link) => isKept(link) && !keptIds.includes(link.id));
    assignIds(keptLinks, "l", getIds(linksProposal.items));
    linksProposal.items = keptLinks;
    const linksText = "relations of step 4: " + addedLinks.length + " added, without property yet, " + removedLinks.length + " removed";
    return { linksText };
}

export { saveStepProposedAgain, recomputeLinks };
