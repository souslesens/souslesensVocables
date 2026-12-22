import fs from "fs";
import path from "path";
import yargs from "yargs/yargs";
import { hideBin } from "yargs/helpers";

/*
 * The samples, profiles and overlaps measured on a database were cached in databaseChecks.json, in the folder of the
 * database under data/semanticVirtualDB. The file is now databaseMeasures.json, the only name the server reads.
 */
const legacyFileName = "databaseChecks.json";
const measuresFileName = "databaseMeasures.json";

const renameMeasuresFiles = (semanticVirtualDBDirectory, writeMode) => {
    if (!fs.existsSync(semanticVirtualDBDirectory)) {
        console.info(`No ${semanticVirtualDBDirectory}, nothing to migrate`);
        return;
    }
    const renamedPaths = [];
    for (const databaseFolder of fs.readdirSync(semanticVirtualDBDirectory)) {
        const legacyPath = path.join(semanticVirtualDBDirectory, databaseFolder, legacyFileName);
        if (!fs.existsSync(legacyPath)) {
            continue;
        }
        const measuresPath = path.join(semanticVirtualDBDirectory, databaseFolder, measuresFileName);
        // measured again by the new server before the migration: the newer file wins, the old one is left for a look
        if (fs.existsSync(measuresPath)) {
            console.warn(`${measuresPath} already exists, ${legacyPath} left as is`);
            continue;
        }
        renamedPaths.push({ legacyPath, measuresPath });
    }
    if (renamedPaths.length === 0) {
        console.info(`No ${legacyFileName} to rename, the database measures are already up to date`);
        return;
    }
    renamedPaths.forEach(({ legacyPath, measuresPath }) => console.info(`${legacyPath} -> ${measuresPath}`));
    if (!writeMode) {
        console.info("Dry run, nothing renamed. Re-run with -w to apply.");
        return;
    }
    renamedPaths.forEach(({ legacyPath, measuresPath }) => fs.renameSync(legacyPath, measuresPath));
    console.info(`${renamedPaths.length} files renamed`);
};

const argv = yargs(hideBin(process.argv))
    .alias("c", "config")
    .describe("c", "Path to the config directory, unused: the measures are under data/ as the server reads them")
    .alias("d", "data")
    .describe("d", "Path to the data directory")
    .default("d", "data")
    .alias("w", "write")
    .describe("w", "Rename the files")
    .boolean("w")
    .help().argv;

console.info(argv.write ? "🚧 Rename databaseChecks.json to databaseMeasures.json…" : "🔧 Dry run mode…");
renameMeasuresFiles(path.resolve(argv.data, "semanticVirtualDB"), argv.write);
