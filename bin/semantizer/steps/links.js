import { getDecidedSemantizer, getClassStepViews, getClassIds, assignIds } from "../semantizerView.js";
import { getDatabaseAnalysis } from "../database/databaseAnalysis.js";
import { getPreparedSource, getNotPreparedError } from "../../AI/aiMappingModeler/sourcePreparation.js";
import { readDatabaseSchema } from "../database/databaseSchema.js";
import { computeLinks, toStoredLink } from "../links/linkComputation.js";
import { proposeLinkProperties, describeClassAnchors } from "../links/linkProperties.js";
import { semantizerModelId } from "../semantizerModel.js";
import { saveStepProposedAgain } from "./stepProposalSave.js";

// { decidedSemantizer, droppedLinksText } or { error }, step 4 of the workflow: the links between the classes of steps 1
// to 3 along the keys of the database, each with the properties of the upper ontologies, per alternative of a class
// still undecided
async function generateLinkProposals(source, databaseId, userInfo, userSources, tellStep) {
    const decidedSemantizer = getDecidedSemantizer((await getDatabaseAnalysis(source, databaseId)).semantizer);
    const classStepViews = getClassStepViews(decidedSemantizer);
    if (classStepViews.error) {
        return classStepViews;
    }
    const orchestrationsView = decidedSemantizer.orchestrations;
    if (!orchestrationsView) {
        return { error: "the associations of this database are not proposed" };
    }
    const preparedSource = await getPreparedSource(source);
    if (!preparedSource) {
        return { error: getNotPreparedError(source) };
    }
    const { schema } = await readDatabaseSchema(source, databaseId, userInfo);
    const classStepViewList = [classStepViews.masterData, classStepViews.coreReferenceData, orchestrationsView];
    const links = computeLinks(schema, decidedSemantizer, orchestrationsView);
    const userContext = { user: userInfo, userSources: userSources };
    const propertiesError = await proposeLinkProperties(links, describeClassAnchors(classStepViewList, true), classStepViews.masterData.domain, preparedSource, source, userContext, tellStep);
    if (propertiesError) {
        return propertiesError;
    }
    const classIds = getClassIds(decidedSemantizer);
    const storedLinks = links.map((link) => toStoredLink(link, classIds));
    storedLinks.forEach((storedLink) => assignIds(storedLink.propertyOptions, "o"));
    const linksProposal = { items: storedLinks, model: semantizerModelId, proposedAt: new Date().toISOString() };
    const proposedAgain = await saveStepProposedAgain(source, databaseId, "links", linksProposal, schema);
    return proposedAgain;
}

export { generateLinkProposals };
