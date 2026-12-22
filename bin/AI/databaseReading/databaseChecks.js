import { mkdir, readFile, rename, writeFile } from "fs/promises";
import { join } from "path";
import { llmAnswersDirectory } from "../llmAnswerFiles.js";

// the samples, profiles and overlaps measured on a database, read again by the next runs on it
const databaseChecksFileName = "databaseChecks.json";

// { inspectionsByTable: { table: { columnNames, sampleTexts, profile } }, overlapsByPairKey: { "a.x=b.y": sharedDistinctValues } },
// empty before the first run
async function readDatabaseChecks(databaseFolder) {
    try {
        return JSON.parse(await readFile(join(llmAnswersDirectory, databaseFolder, databaseChecksFileName), "utf8"));
    } catch (readError) {
        // a file cut by a stopped server is counted again rather than blocking every run
        if (readError.code == "ENOENT" || readError instanceof SyntaxError) {
            return { inspectionsByTable: {}, overlapsByPairKey: {} };
        }
        throw readError;
    }
}

async function saveDatabaseChecks(databaseFolder, databaseChecks) {
    const databaseAnswersDirectory = join(llmAnswersDirectory, databaseFolder);
    await mkdir(databaseAnswersDirectory, { recursive: true });
    // written aside then renamed: a run reading the file never finds it half written
    const temporaryPath = join(databaseAnswersDirectory, databaseChecksFileName + ".tmp");
    await writeFile(temporaryPath, JSON.stringify(databaseChecks));
    await rename(temporaryPath, join(databaseAnswersDirectory, databaseChecksFileName));
}

export { readDatabaseChecks, saveDatabaseChecks };
