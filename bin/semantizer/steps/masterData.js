import { join } from "path";
import { promptsDirectory, askKeyModel, semantizerModelId } from "../semantizerModel.js";
import { readText } from "../../AI/llm/modelAnswer.js";
import { getPreparedSource, getNotPreparedError } from "../../AI/aiMappingModeler/sourcePreparation.js";
import { readPromptWithSkillRules } from "../../AI/skills/skills.js";
import { describeDatabaseForProposals } from "../database/databaseSchema.js";
import { readProposedItems } from "../classes/classStepProposal.js";
import { databaseModel } from "../../../model/databases.js";
import { layOutReadings } from "../classes/classReadings.js";
import { classifyClasses } from "../classes/classClassification.js";
import { assignClassProposalIds } from "../semantizerView.js";

const masterDataPromptPath = join(promptsDirectory, "master_data_proposal.md");

// { domain, items: [{ id, label, definition, reason, evidence, readings }], classificationByClass, model, proposedAt }, as
// aiProposals.masterData stores it: the master data proposed from the schema and the AI keys of decidedSemantizer, the data
// read by their evidence queries, the readings of what a row denotes laid out from those data, then the class of each
// reading classified under the upper ontologies, keyed by classKey. null when the ontologies are not prepared or a model
// failed, asked again at the next server start
async function generateMasterDataProposals(source, database, connection, schema, columnsByTable, decidedSemantizer, tellStep) {
    // checked first: the proposal alone would be thrown away
    const preparedSource = await getPreparedSource(source);
    if (!preparedSource) {
        console.warn("[aiMappingModeler/masterData] " + database.database + ": master data not proposed: " + getNotPreparedError(source));
        return null;
    }
    const proposalPrompt = readPromptWithSkillRules(masterDataPromptPath);
    if (proposalPrompt.error) {
        console.warn("[aiMappingModeler/masterData] " + database.database + ": master data not proposed: " + proposalPrompt.error);
        return null;
    }
    const tellProposalStep = (stepText) => tellStep("AI keys 5/6: " + stepText);
    const masterDataPrompt = proposalPrompt.prompt + "\n\n# Database\n\n" + describeDatabaseForProposals(database, schema, columnsByTable, decidedSemantizer);
    tellProposalStep("the model proposes the master data of the domain, about a minute");
    const masterDataAnswer = await askKeyModel(masterDataPrompt);
    if (masterDataAnswer.error) {
        console.warn("[aiMappingModeler/masterData] " + database.database + ": master data not proposed by the AI: " + masterDataAnswer.error);
        return null;
    }
    const answer = masterDataAnswer.answer || {};
    const answeredMasterData = Array.isArray(answer.masterData) ? answer.masterData : [];
    const masterData = await readProposedItems(answeredMasterData, connection, databaseModel.getClientDriver(database.driver), columnsByTable, tellProposalStep);
    const masterDataProposal = { domain: readText(answer.domain), items: masterData, classificationByClass: {}, model: semantizerModelId, proposedAt: new Date().toISOString() };
    if (masterData.length == 0) {
        return masterDataProposal;
    }
    await layOutReadings(masterData, masterDataProposal.domain, connection, databaseModel.getClientDriver(database.driver), tellProposalStep);
    const classified = await classifyClasses(source, masterDataProposal.domain, masterData, [], preparedSource, tellProposalStep);
    if (classified.error) {
        console.warn("[aiMappingModeler/masterData] " + database.database + ": master data not classified by the AI: " + classified.error);
        return null;
    }
    masterDataProposal.classificationByClass = classified.classificationByLabel;
    assignClassProposalIds("masterData", masterDataProposal, null);
    return masterDataProposal;
}

export { generateMasterDataProposals };
