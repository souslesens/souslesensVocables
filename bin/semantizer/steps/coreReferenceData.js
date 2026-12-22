import { join } from "path";
import { promptsDirectory, askKeyModel, semantizerModelId } from "../semantizerModel.js";
import { getDecidedSemantizer } from "../semantizerView.js";
import { getDatabaseAnalysis } from "../database/databaseAnalysis.js";
import { describeDecidedMasterData, getProposalPhaseStep, readProposedItems } from "../classes/classStepProposal.js";
import { getPreparedSource, getNotPreparedError } from "../../AI/aiMappingModeler/sourcePreparation.js";
import { readDatabaseSchema, describeDatabaseForProposals } from "../database/databaseSchema.js";
import { readFileSync } from "fs";
import { databaseModel } from "../../../model/databases.js";
import { layOutReadings } from "../classes/classReadings.js";
import { classifyClasses } from "../classes/classClassification.js";
import { saveStepProposedAgain } from "./stepProposalSave.js";

const coreReferenceDataPromptPath = join(promptsDirectory, "core_reference_data_proposal.md");

// { decidedSemantizer, droppedLinksText } or { error }: step 2 of the workflow, run once every master data is decided; the
// core reference data around the decided master data, proposed from the schema, read and classified as the master data are,
// written in the mapping in place of those proposed before, with their decisions
async function generateCoreReferenceDataProposals(source, databaseId, userInfo, tellStep) {
    const decidedSemantizer = getDecidedSemantizer((await getDatabaseAnalysis(source, databaseId)).semantizer);
    const masterDataView = decidedSemantizer?.masterData;
    if (!masterDataView) {
        return { error: "the master data of this database are not proposed" };
    }
    const decidedMasterData = describeDecidedMasterData(masterDataView);
    const preparedSource = await getPreparedSource(source);
    if (!preparedSource) {
        return { error: getNotPreparedError(source) };
    }
    const { database, connection, schema, columnsByTable } = await readDatabaseSchema(source, databaseId, userInfo);
    const coreReferenceDataPrompt =
        readFileSync(coreReferenceDataPromptPath, "utf8") +
        "\n\n# Domain\n\n" +
        masterDataView.domain +
        "\n\n# Master data\n\n" +
        decidedMasterData.decidedLines.join("\n") +
        "\n\n# Why the user decided them\n\n" +
        (decidedMasterData.changeLogLines.length > 0 ? decidedMasterData.changeLogLines.join("\n") : "decided on the cards, no discussion") +
        "\n\n# Database\n\n" +
        describeDatabaseForProposals(database, schema, columnsByTable, decidedSemantizer);
    getProposalPhaseStep(tellStep, 1)("the model proposes the core reference data around the master data, about a minute");
    const coreReferenceDataAnswer = await askKeyModel(coreReferenceDataPrompt);
    if (coreReferenceDataAnswer.error) {
        return { error: coreReferenceDataAnswer.error };
    }
    const answeredClasses = Array.isArray(coreReferenceDataAnswer.answer?.coreReferenceData) ? coreReferenceDataAnswer.answer.coreReferenceData : [];
    const coreReferenceData = await readProposedItems(answeredClasses, connection, databaseModel.getClientDriver(database.driver), columnsByTable, getProposalPhaseStep(tellStep, 2));
    const coreReferenceDataProposal = { items: coreReferenceData, classificationByClass: {}, model: semantizerModelId, proposedAt: new Date().toISOString() };
    if (coreReferenceData.length > 0) {
        await layOutReadings(coreReferenceData, masterDataView.domain, connection, databaseModel.getClientDriver(database.driver), getProposalPhaseStep(tellStep, 3));
        const classified = await classifyClasses(source, masterDataView.domain, coreReferenceData, decidedMasterData.decidedClasses, preparedSource, getProposalPhaseStep(tellStep, 4));
        if (classified.error) {
            return { error: classified.error };
        }
        coreReferenceDataProposal.classificationByClass = classified.classificationByLabel;
    }
    const proposedAgain = await saveStepProposedAgain(source, databaseId, "coreReferenceData", coreReferenceDataProposal, schema);
    return proposedAgain;
}

export { generateCoreReferenceDataProposals };
