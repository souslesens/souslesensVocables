import fs from "fs";
import path from "path";
import yargs from "yargs/yargs";
import { hideBin } from "yargs/helpers";

/*
 * Semantizer called "links" the relations of its step 4. They are now "relations" in the semantizer of the mappings
 * (data/graphs/mappings_<source>_ALL.json, options.config.databaseSources[databaseId].semantizer) and in the change
 * inputs the chat saved in its conversations (data/semanticVirtualDB/conversations). Renamed:
 *   aiProposals.links, userAdditions.links                      -> .relations
 *   decision keys isLeftToLinks, isChosenInLinks                -> isLeftToRelations, isChosenInRelations
 *   changeLog step "links"                                      -> "relations"
 *   changeLog change names *_link_*, *_links_*                  -> *_relation_*, *_relations_*
 *   change_proposal inputs of a conversation: step, change, the same decision keys, link -> relation
 */
const legacyStep = "links";
const relationsStep = "relations";
const relationChangeNameByLegacy = {
    apply_link_decision: "apply_relation_decision",
    undo_link_decision: "undo_relation_decision",
    add_link_property_option: "add_relation_property_option",
    remove_link_property_option: "remove_relation_property_option",
    remove_link: "remove_relation",
    add_link: "add_relation",
    propose_links_again: "propose_relations_again",
};
const relationKeyByLegacy = { isLeftToLinks: "isLeftToRelations", isChosenInLinks: "isChosenInRelations" };
const changeProposalToolName = "change_proposal";
const semantizerConversationKind = "semantizer";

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

const renameDecisionKeys = (value, counts) => {
    if (Array.isArray(value)) {
        value.forEach((element) => renameDecisionKeys(element, counts));
        return;
    }
    if (!value || typeof value !== "object") {
        return;
    }
    Object.entries(relationKeyByLegacy).forEach(([legacyKey, newKey]) => renameKey(value, legacyKey, newKey, counts));
    Object.values(value).forEach((child) => renameDecisionKeys(child, counts));
};

const renameChangeName = (holder, key, counts) => {
    const newChangeName = relationChangeNameByLegacy[holder[key]];
    if (newChangeName) {
        counts[holder[key]] = (counts[holder[key]] || 0) + 1;
        holder[key] = newChangeName;
    }
};

const renameStep = (holder, counts) => {
    if (holder.step === legacyStep) {
        holder.step = relationsStep;
        counts["step links"] = (counts["step links"] || 0) + 1;
    }
};

const migrateSemantizer = (semantizer, counts) => {
    renameKey(semantizer.aiProposals, legacyStep, relationsStep, counts);
    renameKey(semantizer.userAdditions, legacyStep, relationsStep, counts);
    renameDecisionKeys(semantizer, counts);
    (semantizer.changeLog || []).forEach((logLine) => {
        renameStep(logLine, counts);
        renameChangeName(logLine, "change", counts);
    });
};

const migrateConversation = (conversation, counts) => {
    if (conversation.kind !== semantizerConversationKind) {
        return;
    }
    (conversation.messages || []).forEach((message) => {
        if (!Array.isArray(message.content)) {
            return;
        }
        message.content.forEach((block) => {
            if (block.type !== "tool_use" || block.name !== changeProposalToolName || !block.input) {
                return;
            }
            renameStep(block.input, counts);
            renameChangeName(block.input, "change", counts);
            renameKey(block.input, "link", "relation", counts);
            renameDecisionKeys(block.input, counts);
        });
    });
};

const readJsonFiles = (directory, fileNameRegex) => {
    if (!fs.existsSync(directory)) {
        return [];
    }
    const jsonFiles = [];
    for (const fileName of fs.readdirSync(directory)) {
        const filePath = path.join(directory, fileName);
        if (!fileNameRegex.test(fileName) || !fs.statSync(filePath).isFile()) {
            continue;
        }
        try {
            jsonFiles.push({ filePath, json: JSON.parse(fs.readFileSync(filePath, { encoding: "utf-8" })) });
        } catch (parseError) {
            console.warn(`${filePath} unreadable, left as is: ${parseError.message}`);
        }
    }
    return jsonFiles;
};

const mappingFileRegex = /^mappings_.*_ALL\.json$/;
const conversationFileRegex = /\.json$/;
// as bin/mappingModelerFile.js writes the mappings, the conversations being written on one line
const mappingFileIndent = 2;

const migrate = (dataDirectory, backupDirectory, writeMode) => {
    const changedFiles = [];
    for (const { filePath, json } of readJsonFiles(path.join(dataDirectory, "graphs"), mappingFileRegex)) {
        const counts = { conflicts: [] };
        Object.values(json?.options?.config?.databaseSources || {}).forEach((databaseSource) => {
            if (databaseSource?.semantizer) {
                migrateSemantizer(databaseSource.semantizer, counts);
            }
        });
        changedFiles.push({ filePath, json, counts, indent: mappingFileIndent });
    }
    const conversationsDirectory = path.join(dataDirectory, "semanticVirtualDB", "conversations");
    const sourceDirectories = fs.existsSync(conversationsDirectory) ? fs.readdirSync(conversationsDirectory) : [];
    for (const sourceDirectoryName of sourceDirectories) {
        for (const { filePath, json } of readJsonFiles(path.join(conversationsDirectory, sourceDirectoryName), conversationFileRegex)) {
            const counts = { conflicts: [] };
            migrateConversation(json, counts);
            changedFiles.push({ filePath, json, counts, indent: undefined });
        }
    }
    const migratedFiles = changedFiles.filter(({ counts }) => Object.keys(counts).length > 1);
    changedFiles.forEach(({ filePath, counts }) => {
        if (counts.conflicts.length > 0) {
            console.warn(`${filePath}: both the old and the new key in one object, left as is: ${counts.conflicts.join(", ")}`);
        }
    });
    if (migratedFiles.length === 0) {
        console.info("No Semantizer link left, the mappings and conversations are already up to date");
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
    for (const { filePath, json, indent } of migratedFiles) {
        const backupPath = path.join(backupDirectory, path.relative(dataDirectory, filePath));
        fs.mkdirSync(path.dirname(backupPath), { recursive: true });
        fs.copyFileSync(filePath, backupPath);
        fs.writeFileSync(filePath, JSON.stringify(json, null, indent));
    }
    console.info(`${migratedFiles.length} files updated, backup written to ${backupDirectory}`);
};

const argv = yargs(hideBin(process.argv))
    .alias("c", "config")
    .describe("c", "Path to the config directory, unused: the mappings and conversations are under data/ as the server reads them")
    .alias("d", "data")
    .describe("d", "Path to the data directory")
    .default("d", "data")
    .alias("b", "backup")
    .describe("b", "Directory receiving a copy of each file before it is written, default data/semantizer_relations_<time>_backup")
    .alias("w", "write")
    .describe("w", "Write the migration in the mapping and conversation files")
    .boolean("w")
    .help().argv;

const dataDirectory = path.resolve(argv.data);
const backupDirectory = path.resolve(argv.backup || path.join(dataDirectory, `semantizer_relations_${Date.now()}_backup`));
console.info(argv.write ? "🚧 Rename the links of Semantizer to relations…" : "🔧 Dry run mode…");
migrate(dataDirectory, backupDirectory, argv.write);
