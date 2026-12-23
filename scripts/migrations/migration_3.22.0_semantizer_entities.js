import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import yargs from "yargs/yargs";
import { hideBin } from "yargs/helpers";

/*
 * Semantizer named "entry" what its document calls an entity, the class or orchestration class the AI identifies in
 * steps 1 to 3. Renamed in the semantizer of the mappings (data/graphs/mappings_<source>_ALL.json,
 * options.config.databaseSources[databaseId].semantizer) and in the change inputs the chat saved in its conversations
 * (data/semanticVirtualDB/conversations):
 *   changeLog entry                                             -> entity
 *   changeLog change names add_entry, remove_entry, split_entry, set_entry_tables -> add_entity, remove_entity, ...
 *   change_proposal inputs of a conversation: change, entry -> entity
 * and its superclass options, which it also called parent options:
 *   parentOptions, parentOption (of a split), parentId, parentLabel, parentSource
 *                                                               -> superClassOptions, superClassOption, superClassId, ...
 * and two booleans of its relations, of the AI and of the user:
 *   foreignKey.foundInData                                      -> isFoundInData
 *   inverse of a property option, proposed or added by the user -> isInverse
 */
const entityChangeNameByLegacy = {
    add_entry: "add_entity",
    remove_entry: "remove_entity",
    split_entry: "split_entity",
    set_entry_tables: "set_entity_tables",
};
const superClassKeyByLegacy = {
    parentOptions: "superClassOptions",
    parentOption: "superClassOption",
    parentId: "superClassId",
    parentLabel: "superClassLabel",
    parentSource: "superClassSource",
};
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
    const keyValues = Object.entries(object);
    keyValues.forEach(([key]) => delete object[key]);
    keyValues.forEach(([key, value]) => (object[key === legacyKey ? newKey : key] = value));
    counts[legacyKey] = (counts[legacyKey] || 0) + 1;
};

const renameChangeName = (holder, counts) => {
    const newChangeName = entityChangeNameByLegacy[holder.change];
    if (newChangeName) {
        counts[holder.change] = (counts[holder.change] || 0) + 1;
        holder.change = newChangeName;
    }
};

// no other key of a stored semantizer takes these names: they are renamed wherever they are
const renameSuperClassKeys = (value, counts) => {
    if (Array.isArray(value)) {
        value.forEach((element) => renameSuperClassKeys(element, counts));
        return;
    }
    if (!value || typeof value !== "object") {
        return;
    }
    Object.entries(superClassKeyByLegacy).forEach(([legacyKey, newKey]) => renameKey(value, legacyKey, newKey, counts));
    Object.values(value).forEach((child) => renameSuperClassKeys(child, counts));
};

const renameRelationBooleans = (relation, counts) => {
    renameKey(relation.foreignKey, "foundInData", "isFoundInData", counts);
    const propertyOptions = (relation.propertyOptions || []).concat(relation.decision?.addedPropertyOptions || []);
    propertyOptions.forEach((propertyOption) => renameKey(propertyOption, "inverse", "isInverse", counts));
};

// the stored semantizer of one database, changed in place
const migrateSemantizer = (semantizer, counts) => {
    (semantizer.changeLog || []).forEach((logLine) => {
        renameChangeName(logLine, counts);
        renameKey(logLine, "entry", "entity", counts);
    });
    renameSuperClassKeys(semantizer, counts);
    // migration_3.22.0_semantizer_relations.js, which renames links to relations, runs after this one
    const proposedRelations = semantizer.aiProposals?.relations?.items || semantizer.aiProposals?.links?.items || [];
    const userRelations = semantizer.userAdditions?.relations || semantizer.userAdditions?.links || [];
    const relations = proposedRelations.concat(userRelations);
    relations.forEach((relation) => renameRelationBooleans(relation, counts));
};

// the input of one change_proposal call, its change name included, changed in place
const migrateChangeInput = (changeInput, counts) => {
    renameChangeName(changeInput, counts);
    renameKey(changeInput, "entry", "entity", counts);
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
            if (block.type === "tool_use" && block.name === changeProposalToolName && block.input) {
                migrateChangeInput(block.input, counts);
            }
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
    const readFiles = [];
    for (const { filePath, json } of readJsonFiles(path.join(dataDirectory, "graphs"), mappingFileRegex)) {
        const counts = { conflicts: [] };
        Object.values(json?.options?.config?.databaseSources || {}).forEach((databaseSource) => {
            if (databaseSource?.semantizer) {
                migrateSemantizer(databaseSource.semantizer, counts);
            }
        });
        readFiles.push({ filePath, json, counts, indent: mappingFileIndent });
    }
    const conversationsDirectory = path.join(dataDirectory, "semanticVirtualDB", "conversations");
    const sourceDirectories = fs.existsSync(conversationsDirectory) ? fs.readdirSync(conversationsDirectory) : [];
    for (const sourceDirectoryName of sourceDirectories) {
        for (const { filePath, json } of readJsonFiles(path.join(conversationsDirectory, sourceDirectoryName), conversationFileRegex)) {
            const counts = { conflicts: [] };
            migrateConversation(json, counts);
            readFiles.push({ filePath, json, counts, indent: undefined });
        }
    }
    const migratedFiles = readFiles.filter(({ counts }) => Object.keys(counts).length > 1);
    readFiles.forEach(({ filePath, counts }) => {
        if (counts.conflicts.length > 0) {
            console.warn(`${filePath}: both the old and the new key in one object, left as is: ${counts.conflicts.join(", ")}`);
        }
    });
    if (migratedFiles.length === 0) {
        console.info("No Semantizer entry left, the mappings and conversations are already up to date");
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

// run from the command line only: the old vs new proofs import the renames to migrate their old snapshots
const isRunFromCommandLine = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isRunFromCommandLine) {
    const argv = yargs(hideBin(process.argv))
        .alias("c", "config")
        .describe("c", "Path to the config directory, unused: the mappings and conversations are under data/ as the server reads them")
        .alias("d", "data")
        .describe("d", "Path to the data directory")
        .default("d", "data")
        .alias("b", "backup")
        .describe("b", "Directory receiving a copy of each file before it is written, default data/semantizer_entities_<time>_backup")
        .alias("w", "write")
        .describe("w", "Write the migration in the mapping and conversation files")
        .boolean("w")
        .help().argv;

    const dataDirectory = path.resolve(argv.data);
    const backupDirectory = path.resolve(argv.backup || path.join(dataDirectory, `semantizer_entities_${Date.now()}_backup`));
    console.info(argv.write ? "🚧 Rename the entries of Semantizer to entities…" : "🔧 Dry run mode…");
    migrate(dataDirectory, backupDirectory, argv.write);
}

export { migrateSemantizer, migrateChangeInput };
