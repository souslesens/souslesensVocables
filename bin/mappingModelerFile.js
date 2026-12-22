import { mkdir, readFile, rename, writeFile } from "fs/promises";
import { join, resolve as resolvePath } from "path";

// the file MappingModeler opens for a source, as mappingColumnsGraph.js names it
const mappingModelerDirectory = resolvePath("data", "graphs");

function getMappingModelerPath(source) {
    return join(mappingModelerDirectory, "mappings_" + source + "_ALL.json");
}

// the mapping MappingModeler opens for the source, or null before the first one
async function readMappingModelerFile(source) {
    try {
        return JSON.parse(await readFile(getMappingModelerPath(source), "utf8"));
    } catch (readError) {
        if (readError.code == "ENOENT") {
            return null;
        }
        throw readError;
    }
}

// the version is written as the mapping MappingModeler opens, its name kept in options.config, which MappingModeler saves as it reads it
async function writeMappingModelerFile(source, mappingName, mapping) {
    const writtenMapping = structuredClone(mapping);
    writtenMapping.options.config.mappingVersion = mappingName;
    await mkdir(mappingModelerDirectory, { recursive: true });
    await writeFile(getMappingModelerPath(source), JSON.stringify(writtenMapping, null, 2));
}

// one change at a time: each rewrites the whole file, read right before
let mappingModelerUpdates = Promise.resolve();

// changeMapping(mapping) changes the mapping MappingModeler opens, read right before the write, and returns false to leave the
// file as it is; the file is written whole at once, so a save of the page is never mixed with an older copy
function updateMappingModelerFile(source, changeMapping) {
    // a failed change was told to its caller, the next one still runs
    const previousUpdates = mappingModelerUpdates.catch(function () {});
    mappingModelerUpdates = previousUpdates.then(async function () {
        const mapping = await readMappingModelerFile(source);
        const isChanged = changeMapping(mapping);
        if (!isChanged) {
            return;
        }
        const mappingPath = getMappingModelerPath(source);
        const writtenPath = mappingPath + ".update";
        await writeFile(writtenPath, JSON.stringify(mapping, null, 2));
        await rename(writtenPath, mappingPath);
    });
    return mappingModelerUpdates;
}

export { getMappingModelerPath, readMappingModelerFile, writeMappingModelerFile, updateMappingModelerFile };
