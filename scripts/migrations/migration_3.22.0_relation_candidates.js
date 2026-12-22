import fs from "fs";
import path from "path";
import yargs from "yargs/yargs";
import { hideBin } from "yargs/helpers";

/*
 * The pairs of columns a small model proposes before the measures were called "link candidates". They are now "relation
 * candidates" in the runs the ontology generation saved in the folder of each database under data/semanticVirtualDB
 * (<source>_<timestamp>.json, <source>_failedGeneration_<timestamp>.json). Renamed:
 *   linkCandidates, linkCandidatesAnswer, linkCandidatesModel, linkCandidatesError, linkCandidatesUsage -> relationCandidates*
 *   stepSeconds.linkCandidates                                                                         -> stepSeconds.relationCandidates
 */
const relationCandidatesKeyByLegacy = {
    linkCandidates: "relationCandidates",
    linkCandidatesAnswer: "relationCandidatesAnswer",
    linkCandidatesModel: "relationCandidatesModel",
    linkCandidatesError: "relationCandidatesError",
    linkCandidatesUsage: "relationCandidatesUsage",
};
const legacyStep = "linkCandidates";
const relationCandidatesStep = "relationCandidates";
const runFileRegex = /\.json$/;
// the measures of a database are no run
const notRunFileNames = ["databaseMeasures.json", "databaseChecks.json"];
// the chat conversations and the copies earlier migrations left are no database folder
const conversationsFolderName = "conversations";
const backupFolderRegex = /_backup$/;
// as the ontology generation writes its runs
const runFileIndent = 2;

// renames a key of the object in place, the key order kept; an object holding both keys is left as is and counted
const renameKey = (object, legacyKey, newKey, counts) => {
    if (!object || typeof object !== "object" || !(legacyKey in object)) {
        return;
    }
    if (newKey in object) {
        counts.conflicts.push(legacyKey);
        return;
    }
    const entries = Object.entries(object);
    entries.forEach(([key]) => delete object[key]);
    entries.forEach(([key, value]) => (object[key === legacyKey ? newKey : key] = value));
    counts[legacyKey] = (counts[legacyKey] || 0) + 1;
};

const migrateRun = (run, counts) => {
    const renamedKeys = Object.entries(relationCandidatesKeyByLegacy);
    renamedKeys.forEach(([legacyKey, newKey]) => renameKey(run, legacyKey, newKey, counts));
    renameKey(run.stepSeconds, legacyStep, relationCandidatesStep, counts);
};

const readRunFiles = (semanticVirtualDBDirectory) => {
    if (!fs.existsSync(semanticVirtualDBDirectory)) {
        return [];
    }
    const runFiles = [];
    for (const databaseFolder of fs.readdirSync(semanticVirtualDBDirectory)) {
        const databaseDirectory = path.join(semanticVirtualDBDirectory, databaseFolder);
        const isNotDatabaseFolder = databaseFolder === conversationsFolderName || backupFolderRegex.test(databaseFolder);
        if (isNotDatabaseFolder || !fs.statSync(databaseDirectory).isDirectory()) {
            continue;
        }
        for (const fileName of fs.readdirSync(databaseDirectory)) {
            const filePath = path.join(databaseDirectory, fileName);
            if (!runFileRegex.test(fileName) || notRunFileNames.includes(fileName) || !fs.statSync(filePath).isFile()) {
                continue;
            }
            try {
                runFiles.push({ filePath, json: JSON.parse(fs.readFileSync(filePath, { encoding: "utf-8" })) });
            } catch (parseError) {
                console.warn(`${filePath} unreadable, left as is: ${parseError.message}`);
            }
        }
    }
    return runFiles;
};

const migrate = (dataDirectory, backupDirectory, writeMode) => {
    const readFiles = readRunFiles(path.join(dataDirectory, "semanticVirtualDB"));
    readFiles.forEach((runFile) => {
        runFile.counts = { conflicts: [] };
        migrateRun(runFile.json, runFile.counts);
    });
    readFiles.forEach(({ filePath, counts }) => {
        if (counts.conflicts.length > 0) {
            console.warn(`${filePath}: both the old and the new key in one object, left as is: ${counts.conflicts.join(", ")}`);
        }
    });
    const migratedFiles = readFiles.filter(({ counts }) => Object.keys(counts).length > 1);
    if (migratedFiles.length === 0) {
        console.info("No link candidates left, the saved runs are already up to date");
        return;
    }
    migratedFiles.forEach(({ filePath, counts }) => {
        const { conflicts: _conflicts, ...renamedCounts } = counts;
        console.info(`${filePath}: ${JSON.stringify(renamedCounts)}`);
    });
    if (!writeMode) {
        console.info("Dry run, nothing written. Re-run with -w to apply.");
        return;
    }
    for (const { filePath, json } of migratedFiles) {
        const backupPath = path.join(backupDirectory, path.relative(dataDirectory, filePath));
        fs.mkdirSync(path.dirname(backupPath), { recursive: true });
        fs.copyFileSync(filePath, backupPath);
        fs.writeFileSync(filePath, JSON.stringify(json, null, runFileIndent));
    }
    console.info(`${migratedFiles.length} files updated, backup written to ${backupDirectory}`);
};

const argv = yargs(hideBin(process.argv))
    .alias("c", "config")
    .describe("c", "Path to the config directory, unused: the runs are under data/ as the server reads them")
    .alias("d", "data")
    .describe("d", "Path to the data directory")
    .default("d", "data")
    .alias("b", "backup")
    .describe("b", "Directory receiving a copy of each file before it is written, default data/relation_candidates_<time>_backup")
    .alias("w", "write")
    .describe("w", "Write the migration in the run files")
    .boolean("w")
    .help().argv;

const dataDirectory = path.resolve(argv.data);
const backupDirectory = path.resolve(argv.backup || path.join(dataDirectory, `relation_candidates_${Date.now()}_backup`));
console.info(argv.write ? "🚧 Rename the link candidates of the saved runs to relation candidates…" : "🔧 Dry run mode…");
migrate(dataDirectory, backupDirectory, argv.write);
