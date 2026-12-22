import { mkdir, readFile, rename, writeFile } from "fs/promises";
import { join } from "path";
import { aiDatabaseDirectory } from "../aiDatabaseDirectory.js";

// the samples, profiles and overlaps measured on a database, read again by the next runs on it
const databaseMeasuresFileName = "databaseMeasures.json";

// { inspectionsByTable: { table: { columnNames, sampleTexts, profile } }, overlapsByPairKey: { "a.x=b.y": sharedDistinctValues } },
// empty before the first run
async function readDatabaseMeasures(databaseFolder) {
    try {
        return JSON.parse(await readFile(join(aiDatabaseDirectory, databaseFolder, databaseMeasuresFileName), "utf8"));
    } catch (readError) {
        // a file cut by a stopped server is counted again rather than blocking every run
        if (readError.code == "ENOENT" || readError instanceof SyntaxError) {
            return { inspectionsByTable: {}, overlapsByPairKey: {} };
        }
        throw readError;
    }
}

async function saveDatabaseMeasures(databaseFolder, databaseMeasures) {
    const databaseDirectory = join(aiDatabaseDirectory, databaseFolder);
    await mkdir(databaseDirectory, { recursive: true });
    // written aside then renamed: a run reading the file never finds it half written
    const temporaryPath = join(databaseDirectory, databaseMeasuresFileName + ".tmp");
    await writeFile(temporaryPath, JSON.stringify(databaseMeasures));
    await rename(temporaryPath, join(databaseDirectory, databaseMeasuresFileName));
}

export { readDatabaseMeasures, saveDatabaseMeasures };
