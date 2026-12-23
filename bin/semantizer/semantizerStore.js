import { readMappingModelerFile, updateMappingModelerFile } from "../mappingModelerFile.js";
import { hasProposedKeys, getDecidedSemantizer } from "./semantizerView.js";
import { getDatabaseAnalysis } from "./database/databaseAnalysis.js";

// per database, its analysis, run once per server start: { isRunning, semantizer, error, clientSocketIds, lastStepText }
const analysesByDatabaseId = {};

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

// per database, the last change of its semantizer: the next one reads the semantizer once this one is written
const semantizerChangesByDatabaseId = {};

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
async function readDecidedSemantizer(source, databaseId) {
    const databaseAnalysis = await getDatabaseAnalysis(source, databaseId);
    const decidedSemantizer = getDecidedSemantizer(databaseAnalysis.semantizer);
    return decidedSemantizer;
}

export { readSavedSemantizer, readDecidedSemantizer, writeMappingSemantizer, changeMappingSemantizer, analysesByDatabaseId };
