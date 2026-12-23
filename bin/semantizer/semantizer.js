import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { readMappingModelerFile, updateMappingModelerFile } from "../mappingModelerFile.js";
import { hasProposedKeys, getSemantizerState } from "./semantizerState.js";
import { getDatabaseAnalysis, analysesByDatabaseId } from "./database/databaseAnalysis.js";

// the semantizer of a database and its steps: their lists, the model and the prompts they ask, and the semantizer stored
// in the mapping (see docs/docs/developpement/codedoc/semantizer.md)

// the steps by their key in aiProposals, userAdditions and the decided view, in their order
const proposalSteps = ["masterData", "coreReferenceData", "orchestrations", "relations", "mapping"];
// the steps whose items are classes, in their order
const classSteps = ["masterData", "coreReferenceData", "orchestrations"];
const classIdPrefixByStep = { masterData: "m", coreReferenceData: "i", orchestrations: "e" };
// what the user made, in a list of the AI or of his own
const userIdPrefix = "u";

// OpenRouter id, fixed here: the page does not choose the model; as good as Claude Opus 5.5 on the pazflor keys, for a
// third of its price
const semantizerModelId = "openai/gpt-6.1-sol";
const semantizerReasoningEffort = "medium";

// the prompts of the steps, read by their file name; a block several prompts share is a file of shared/, written in them as
// {prompt:database_description}
const promptsDirectory = join(dirname(fileURLToPath(import.meta.url)), "prompts");
const sharedPromptsDirectory = join(promptsDirectory, "shared");
const sharedPromptPlaceholderRegex = /\{prompt:([a-z_]+)\}/g;

// per database, the last change of its semantizer: the next one reads the semantizer once this one is written
const semantizerChangesByDatabaseId = {};

function getEmptySemantizer() {
    const emptySemantizer = { computed: {}, aiProposals: {}, userAdditions: {}, changeLog: [] };
    return emptySemantizer;
}

// the text of prompts/<promptName>.md, the shared blocks it names written in their place
function readSemantizerPrompt(promptName) {
    const promptText = readFileSync(join(promptsDirectory, promptName + ".md"), "utf8");
    const resolvedPrompt = promptText.replace(sharedPromptPlaceholderRegex, function (placeholder, sharedPromptName) {
        const sharedPromptText = readFileSync(join(sharedPromptsDirectory, sharedPromptName + ".md"), "utf8");
        return sharedPromptText.trimEnd();
    });
    return resolvedPrompt;
}

// what the AI proposed and the user decided on the database, written in options.config.databaseSources[databaseId].semantizer;
// null when the mapping was never saved or holds none
async function readSavedSemantizer(source, databaseId) {
    const mapping = await readMappingModelerFile(source);
    const databaseSource = mapping?.options?.config?.databaseSources?.[databaseId];
    const savedSemantizer = databaseSource?.semantizer || null;
    return savedSemantizer;
}

// written whole on the mapping read right before; a mapping never saved, or one whose config does not list the database
// yet, gets nothing; undefined clears the semantizer
function writeMappingSemantizer(source, databaseId, semantizer) {
    const mappingUpdate = updateMappingModelerFile(source, function (mapping) {
        const databaseSource = mapping?.options?.config?.databaseSources?.[databaseId];
        if (!databaseSource) {
            return false;
        }
        databaseSource.semantizer = semantizer ? structuredClone(semantizer) : undefined;
        return true;
    });
    return mappingUpdate;
}

// every change of the semantizer of a database goes through here, one at a time, so that a change never saves over one
// written after its reading. changeSemantizer(semantizer) changes the semantizer in place and returns its result; null or
// { error } leaves the file as it is
function changeMappingSemantizer(source, databaseId, changeSemantizer) {
    // a failed change was told to its caller, the next one still runs
    const previousChange = (semantizerChangesByDatabaseId[databaseId] || Promise.resolve()).catch(function () {});
    const change = previousChange.then(async function () {
        const savedSemantizer = await readSavedSemantizer(source, databaseId);
        // keys found before the mapping listed the database are only in the analysis
        const analysisSemantizer = analysesByDatabaseId[databaseId]?.semantizer || null;
        const semantizer = hasProposedKeys(savedSemantizer) ? savedSemantizer : analysisSemantizer;
        const changeResult = await changeSemantizer(semantizer);
        if (changeResult && !changeResult.error) {
            await writeMappingSemantizer(source, databaseId, semantizer);
        }
        return changeResult;
    });
    semantizerChangesByDatabaseId[databaseId] = change;
    return change;
}

// the semantizer of the database with its decisions applied, null before its keys; read through the analysis, which
// holds the keys found before the mapping listed the database
async function readSemantizerState(source, databaseId) {
    const databaseAnalysis = await getDatabaseAnalysis(source, databaseId);
    const semantizerState = getSemantizerState(databaseAnalysis.semantizer);
    return semantizerState;
}

export {
    proposalSteps,
    classSteps,
    classIdPrefixByStep,
    userIdPrefix,
    semantizerModelId,
    semantizerReasoningEffort,
    getEmptySemantizer,
    readSemantizerPrompt,
    readSavedSemantizer,
    readSemantizerState,
    writeMappingSemantizer,
    changeMappingSemantizer,
};
