import { mkdir, readFile, rename, writeFile } from "fs/promises";
import { join } from "path";
import { llmAnswersDirectory } from "../llmAnswerFiles.js";

// the samples, profiles and overlaps measured on a database, read again by the next runs on it
const databaseMeasuresFileName = "databaseMeasures.json";

// { inspectionsByTable: { table: { columnNames, sampleTexts, profile } }, overlapsByPairKey: { "a.x=b.y": sharedDistinctValues } },
// empty before the first run
async function readDatabaseMeasures(databaseFolder) {
    try {
        return JSON.parse(await readFile(join(llmAnswersDirectory, databaseFolder, databaseMeasuresFileName), "utf8"));
    } catch (readError) {
        // a file cut by a stopped server is counted again rather than blocking every run
        if (readError.code == "ENOENT" || readError instanceof SyntaxError) {
            return { inspectionsByTable: {}, overlapsByPairKey: {} };
        }
        throw readError;
    }
}

async function saveDatabaseMeasures(databaseFolder, databaseMeasures) {
    const databaseAnswersDirectory = join(llmAnswersDirectory, databaseFolder);
    await mkdir(databaseAnswersDirectory, { recursive: true });
    // written aside then renamed: a run reading the file never finds it half written
    const temporaryPath = join(databaseAnswersDirectory, databaseMeasuresFileName + ".tmp");
    await writeFile(temporaryPath, JSON.stringify(databaseMeasures));
    await rename(temporaryPath, join(databaseAnswersDirectory, databaseMeasuresFileName));
}

export { readDatabaseMeasures, saveDatabaseMeasures };
