import { join } from "path";
import { promptsDirectory } from "../semantizerModel.js";
import { readDecidedSemantizer } from "../database/databaseAnalysis.js";
import { describeDecidedClassStep, readClassStepProposal, classifyClassStepProposal } from "../classes/classStepProposal.js";
import { getPreparedSource } from "../sourcePreparation.js";
import { readDatabaseSchema } from "../../AI/databaseReading/databaseSchema.js";
import { describeDatabaseForProposals } from "../database/databaseSchema.js";
import { readFileSync } from "fs";

const coreReferenceDataPromptPath = join(promptsDirectory, "core_reference_data_proposal.md");

// { decidedSemantizer, droppedRelationsText } or { error }: step 2 of the workflow, run once every master data is decided; the
// core reference data around the decided master data, proposed from the schema, read and classified as the master data are,
// written in the mapping in place of those proposed before, with their decisions
async function generateCoreReferenceDataProposals(source, databaseId, userInfo, tellStep) {
    const decidedSemantizer = await readDecidedSemantizer(source, databaseId);
    const masterDataView = decidedSemantizer?.masterData;
    if (!masterDataView) {
        return { error: "the master data of this database are not proposed" };
    }
    const decidedMasterData = describeDecidedClassStep(masterDataView);
    const prepared = await getPreparedSource(source);
    if (prepared.error) {
        return { error: prepared.error };
    }
    const preparedSource = prepared.preparedSource;
    const databaseSchema = await readDatabaseSchema(source, databaseId, userInfo);
    const coreReferenceDataPrompt =
        readFileSync(coreReferenceDataPromptPath, "utf8") +
        "\n\n# Domain\n\n" +
        masterDataView.domain +
        "\n\n# Master data\n\n" +
        decidedMasterData.decidedLines.join("\n") +
        "\n\n# Why the user decided them\n\n" +
        (decidedMasterData.changeLogLines.length > 0 ? decidedMasterData.changeLogLines.join("\n") : "decided on the cards, no discussion") +
        "\n\n# Database\n\n" +
        describeDatabaseForProposals(databaseSchema.database, databaseSchema.schema, databaseSchema.columnsByTable, decidedSemantizer);
    const modelPhaseText = "the model proposes the core reference data around the master data, about a minute";
    const read = await readClassStepProposal(coreReferenceDataPrompt, modelPhaseText, "coreReferenceData", databaseSchema, tellStep);
    if (read.error) {
        return { error: read.error };
    }
    const proposedAgain = await classifyClassStepProposal(
        "coreReferenceData",
        read.stepProposal,
        masterDataView.domain,
        decidedMasterData.decidedClasses,
        source,
        databaseId,
        databaseSchema,
        preparedSource,
        tellStep,
    );
    return proposedAgain;
}

export { generateCoreReferenceDataProposals };
