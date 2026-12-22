import { mkdir, readdir, readFile, rm, writeFile } from "fs/promises";
import { join } from "path";
import { llmAnswersDirectory, nonNameCharacterRegex } from "../../llmAnswerFiles.js";

// the mapping versions of a source sit in the mappings folder of their database, next to its ontology runs
const mappingsFolderName = "mappings";
const mappingNameInfix = "_mapping_";
function getMappingName(source, mappingTimestamp) {
    return (source + mappingNameInfix + mappingTimestamp).replace(nonNameCharacterRegex, "_");
}

// the mapping versions of a source, newest first, with the content of their file
async function listSourceMappings(source) {
    const mappingNamePrefix = (source + mappingNameInfix).replace(nonNameCharacterRegex, "_");
    let databaseFolders = [];
    try {
        databaseFolders = await readdir(llmAnswersDirectory, { withFileTypes: true });
    } catch (readError) {
        if (readError.code == "ENOENT") {
            return [];
        }
        throw readError;
    }
    const mappingVersions = [];
    for (const databaseFolder of databaseFolders) {
        if (!databaseFolder.isDirectory()) {
            continue;
        }
        const mappingsDirectory = join(llmAnswersDirectory, databaseFolder.name, mappingsFolderName);
        let mappingFileNames = [];
        try {
            mappingFileNames = await readdir(mappingsDirectory);
        } catch (_readError) {
            continue;
        }
        for (const mappingFileName of mappingFileNames) {
            if (!mappingFileName.startsWith(mappingNamePrefix) || !mappingFileName.endsWith(".json")) {
                continue;
            }
            const mappingPath = join(mappingsDirectory, mappingFileName);
            const savedMapping = JSON.parse(await readFile(mappingPath, "utf8"));
            mappingVersions.push({ mappingName: mappingFileName.slice(0, -".json".length), databaseFolder: databaseFolder.name, mappingPath: mappingPath, savedMapping: savedMapping });
        }
    }
    mappingVersions.sort((mapping1, mapping2) => mapping2.savedMapping.createdAt.localeCompare(mapping1.savedMapping.createdAt));
    return mappingVersions;
}

async function saveMappingVersion(databaseFolder, mappingName, savedMapping) {
    const mappingsDirectory = join(llmAnswersDirectory, databaseFolder, mappingsFolderName);
    await mkdir(mappingsDirectory, { recursive: true });
    await writeFile(join(mappingsDirectory, mappingName + ".json"), JSON.stringify(savedMapping, null, 2));
}

async function deleteMappingVersion(mappingPath) {
    await rm(mappingPath, { force: true });
}

// what a mapping states, its layout and the editor display flags left out: an edit in MappingModeler changes it, a moved node does not
function getMappingStatement(mapping) {
    // MappingModeler rewrites lastUpdate at every save, mappingVersion is ours
    const { lastUpdate: _lastUpdate, mappingVersion: _mappingVersion, ...statedConfig } = mapping.options?.config || {};
    // what the AI proposed on a data source and the user decided is written by the server, never by an edit
    const statedDatabaseSources = {};
    for (const [databaseId, databaseSource] of Object.entries(statedConfig.databaseSources || {})) {
        const { semantizer: _databaseSemantizer, ...statedDatabaseSource } = databaseSource;
        statedDatabaseSources[databaseId] = statedDatabaseSource;
    }
    const statedCsvSources = {};
    for (const [csvFileName, csvSource] of Object.entries(statedConfig.csvSources || {})) {
        const { semantizer: _csvSemantizer, ...statedCsvSource } = csvSource;
        statedCsvSources[csvFileName] = statedCsvSource;
    }
    const nodeStatements = (mapping.nodes || []).map((node) => JSON.stringify([node.id, node.data]));
    const edgeStatements = (mapping.edges || []).map((edge) => JSON.stringify([edge.from, edge.to, edge.data || null]));
    nodeStatements.sort();
    edgeStatements.sort();
    const mappingStatement = JSON.stringify([nodeStatements, edgeStatements, { ...statedConfig, databaseSources: statedDatabaseSources, csvSources: statedCsvSources }]);
    return mappingStatement;
}

export { getMappingName, listSourceMappings, saveMappingVersion, deleteMappingVersion, getMappingStatement };
