import { readSemantizerPrompt, semantizerModelId, semantizerReasoningEffort } from "../semantizer.js";
import { askJsonAnswer, readText } from "../../AI/llm/modelAnswer.js";
import { getPreparedSource } from "../../AI/sourcePreparation.js";
import { insertSkillRules } from "../../AI/skills/skills.js";
import { describeDatabaseForProposals } from "../database/databaseStructure.js";
import { readProposedEntities } from "../classes/classStepProposal.js";
import { databaseModel } from "../../../model/databases.js";
import { layOutReadings } from "../classes/classReadings.js";
import { classifyClasses } from "../classes/classClassification.js";
import { assignClassProposalIds } from "../semantizerState.js";

// { domain, items: [{ id, label, definition, reason, evidence, readings }], classificationByClass, model, proposedAt }, as
// aiProposals.masterData stores it: the master data proposed from the schema and the AI keys of semantizerState, the data
// read by their evidence queries, the readings of what a row denotes laid out from those data, then the class of each
// reading classified under the upper ontologies, keyed by classKey. null when the ontologies are not prepared or a model
// failed, asked again at the next server start
async function generateMasterDataProposals(source, database, connection, schema, columnsByTable, semantizerState, tellStep) {
    // checked first: the proposal alone would be thrown away
    const prepared = await getPreparedSource(source);
    if (prepared.error) {
        console.warn("[semantizer/masterData] " + database.database + ": master data not proposed: " + prepared.error);
        return null;
    }
    const preparedSource = prepared.preparedSource;
    const proposalPrompt = insertSkillRules(readSemantizerPrompt("master_data_identification"));
    if (proposalPrompt.error) {
        console.warn("[semantizer/masterData] " + database.database + ": master data not proposed: " + proposalPrompt.error);
        return null;
    }
    const tellProposalStep = (stepText) => tellStep("Database analysis 5/6: " + stepText);
    const masterDataPrompt = proposalPrompt.prompt + "\n\n# Database\n\n" + describeDatabaseForProposals(database, schema, columnsByTable, semantizerState);
    tellProposalStep("the model proposes the master data of the domain, about a minute");
    const masterDataAnswer = await askJsonAnswer(masterDataPrompt, semantizerModelId, semantizerReasoningEffort);
    if (masterDataAnswer.error) {
        console.warn("[semantizer/masterData] " + database.database + ": master data not proposed by the AI: " + masterDataAnswer.error);
        return null;
    }
    const answer = masterDataAnswer.answer || {};
    const answeredMasterData = Array.isArray(answer.masterData) ? answer.masterData : [];
    const clientDriver = databaseModel.getClientDriver(database.driver);
    const masterData = await readProposedEntities(answeredMasterData, connection, clientDriver, columnsByTable, tellProposalStep);
    const masterDataProposal = { domain: readText(answer.domain), items: masterData, classificationByClass: {}, model: semantizerModelId, proposedAt: new Date().toISOString() };
    if (masterData.length == 0) {
        return masterDataProposal;
    }
    await layOutReadings(masterData, masterDataProposal.domain, connection, clientDriver, tellProposalStep);
    const classified = await classifyClasses(source, masterDataProposal.domain, masterData, [], preparedSource, tellProposalStep);
    if (classified.error) {
        console.warn("[semantizer/masterData] " + database.database + ": master data not classified by the AI: " + classified.error);
        return null;
    }
    masterDataProposal.classificationByClass = classified.classificationByLabel;
    assignClassProposalIds("masterData", masterDataProposal, null);
    return masterDataProposal;
}

export { generateMasterDataProposals };
