import fs from "fs";
import path from "path";
import yargs from "yargs/yargs";
import { hideBin } from "yargs/helpers";

/*
 * The Semantizer chat saved its conversations under the kind "masterData", the name of its first step. They are now
 * saved under "semantizer" and read by /ai/semantizer/conversations, which reads no other kind.
 */
const legacyKind = "masterData";
const semantizerKind = "semantizer";

const migrateConversations = (conversationsDirectory, writeMode) => {
    if (!fs.existsSync(conversationsDirectory)) {
        console.info(`No ${conversationsDirectory}, nothing to migrate`);
        return;
    }
    const migratedPaths = [];
    for (const sourceDirectoryName of fs.readdirSync(conversationsDirectory)) {
        const sourceDirectory = path.join(conversationsDirectory, sourceDirectoryName);
        if (!fs.statSync(sourceDirectory).isDirectory()) {
            continue;
        }
        for (const fileName of fs.readdirSync(sourceDirectory)) {
            if (!fileName.endsWith(".json")) {
                continue;
            }
            const conversationPath = path.join(sourceDirectory, fileName);
            let conversation = null;
            try {
                conversation = JSON.parse(fs.readFileSync(conversationPath, { encoding: "utf-8" }));
            } catch (parseError) {
                console.warn(`${conversationPath} unreadable, left as is: ${parseError.message}`);
                continue;
            }
            if (conversation.kind === legacyKind) {
                migratedPaths.push({ conversationPath, conversation });
            }
        }
    }
    if (migratedPaths.length === 0) {
        console.info(`No conversation of kind ${legacyKind}, the conversations are already up to date`);
        return;
    }
    console.info(`${migratedPaths.length} conversations of kind ${legacyKind} become ${semantizerKind}`);
    if (!writeMode) {
        console.info("Dry run, nothing written. Re-run with -w to apply.");
        return;
    }
    const backupDirectory = `${conversationsDirectory}_${Date.now()}_backup`;
    fs.cpSync(conversationsDirectory, backupDirectory, { recursive: true });
    console.info(`Backup written to ${backupDirectory}`);
    for (const { conversationPath, conversation } of migratedPaths) {
        conversation.kind = semantizerKind;
        fs.writeFileSync(conversationPath, JSON.stringify(conversation));
    }
    console.info(`${conversationsDirectory} updated`);
};

const argv = yargs(hideBin(process.argv))
    .alias("c", "config")
    .describe("c", "Path to the config directory, unused: the conversations are under data/ as the server reads them")
    .alias("d", "data")
    .describe("d", "Path to the data directory")
    .default("d", "data")
    .alias("w", "write")
    .describe("w", "Write the migration in the conversation files")
    .boolean("w")
    .help().argv;

console.info(argv.write ? "🚧 Rename the kind of the Semantizer conversations…" : "🔧 Dry run mode…");
migrateConversations(path.resolve(argv.data, "semanticVirtualDB", "conversations"), argv.write);
