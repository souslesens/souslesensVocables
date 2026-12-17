import fs from "fs";
import knex from "knex";
import path from "path";
import yargs from "yargs/yargs";
import { hideBin } from "yargs/helpers";

/*
 * OntoCreator used to create the personal sources of a user in the PRIVATE/<login> group, it now creates them
 * in userSources/<login>.
 *
 * The profiles grant rights on "schemaType/group/source" keys (treeStr in SourceModel._getAllowedSources),
 * so their keys follow the renamed groups.
 */
const userSourcesGroupName = "userSources";
const oldGroupPrefix = "PRIVATE/";
const newGroupPrefix = `${userSourcesGroupName}/`;

/**
 * @returns {{newGroupBySourceName: Record<string, string>, newTreeStrsByOldTreeStr: Record<string, string[]>}}
 * the renames of the sources whose group starts with PRIVATE/, and the new tree paths of the profile ACL keys
 */
const computeNewGroupsAndTreeStrs = (sources) => {
    const newGroupBySourceName = {};
    const newTreeStrsByOldTreeStr = {};

    for (const [sourceName, source] of Object.entries(sources)) {
        const group = source.group || "";
        if (!group.startsWith(oldGroupPrefix)) {
            continue;
        }
        const newGroup = newGroupPrefix + group.slice(oldGroupPrefix.length);
        newGroupBySourceName[sourceName] = newGroup;

        const subGroups = group.split("/");
        const oldTree = [source.schemaType, ...subGroups, sourceName];
        const newTree = [source.schemaType, ...newGroup.split("/"), sourceName];
        // a profile may grant a right on any level of the tree
        for (let prefixLength = 1; prefixLength <= oldTree.length; prefixLength++) {
            const oldTreeStr = oldTree.slice(0, prefixLength).join("/");
            const newTreeStr = newTree.slice(0, prefixLength).join("/");
            const newTreeStrs = newTreeStrsByOldTreeStr[oldTreeStr] || [];
            if (!newTreeStrs.includes(newTreeStr)) {
                newTreeStrsByOldTreeStr[oldTreeStr] = [...newTreeStrs, newTreeStr];
            }
        }
    }
    return { newGroupBySourceName, newTreeStrsByOldTreeStr };
};

const renameProfilesAccessControl = async (configDirectory, newTreeStrsByOldTreeStr, writeMode) => {
    const mainConfigPath = path.resolve(configDirectory, "mainConfig.json");
    const mainConfig = JSON.parse(fs.readFileSync(mainConfigPath, { encoding: "utf-8" }));
    const connection = await knex({ client: "pg", connection: mainConfig.database });
    try {
        await connection.transaction(async (transaction) => {
            const profiles = await transaction.select("label", "access_control").from("profiles");
            const conflictLines = [];
            for (const profile of profiles) {
                // a json column, pg parses it
                const sourcesAccessControl = profile.access_control || {};
                const accessControlsByNewTreeStr = {};
                const renamedKeyLines = [];
                for (const [treeStr, accessControl] of Object.entries(sourcesAccessControl)) {
                    const newTreeStrs = newTreeStrsByOldTreeStr[treeStr] || [treeStr];
                    for (const newTreeStr of newTreeStrs) {
                        const accessControls = accessControlsByNewTreeStr[newTreeStr] || [];
                        accessControlsByNewTreeStr[newTreeStr] = [...accessControls, accessControl];
                    }
                    const isKeptAsIs = newTreeStrs.length === 1 && newTreeStrs[0] === treeStr;
                    if (!isKeptAsIs) {
                        renamedKeyLines.push(`  - ${treeStr} -> ${newTreeStrs.join(", ")}`);
                    }
                }
                if (renamedKeyLines.length === 0) {
                    continue;
                }
                console.info(`Profile ${profile.label}:`);
                for (const renamedKeyLine of renamedKeyLines) {
                    console.info(renamedKeyLine);
                }
                const newSourcesAccessControl = {};
                for (const [newTreeStr, accessControls] of Object.entries(accessControlsByNewTreeStr)) {
                    const distinctAccessControls = [...new Set(accessControls)];
                    if (distinctAccessControls.length > 1) {
                        conflictLines.push(`Profile ${profile.label}: ${newTreeStr} would be both ${distinctAccessControls.join(" and ")}`);
                    }
                    newSourcesAccessControl[newTreeStr] = distinctAccessControls[0];
                }
                if (writeMode) {
                    await transaction("profiles")
                        .where("label", profile.label)
                        .update({ access_control: JSON.stringify(newSourcesAccessControl) });
                }
            }
            // the transaction rolls back, nothing is written
            if (conflictLines.length > 0) {
                throw new Error(`Two rights land on one key, set them by hand first:\n${conflictLines.join("\n")}`);
            }
        });
    } finally {
        await connection.destroy();
    }
};

const migrateSources = async (configDirectory, writeMode) => {
    const sourcesFilePath = path.resolve(configDirectory, "sources.json");
    const sources = JSON.parse(fs.readFileSync(sourcesFilePath, { encoding: "utf-8" }));
    const { newGroupBySourceName, newTreeStrsByOldTreeStr } = computeNewGroupsAndTreeStrs(sources);
    const newGroupEntries = Object.entries(newGroupBySourceName);

    if (newGroupEntries.length === 0) {
        console.info(`No group starting with "${oldGroupPrefix}", the file is already up to date`);
        return;
    }
    // the tree gives a group and a source the same id: a source named "userSources" would collide with the new subgroup
    if (Object.keys(sources).includes(userSourcesGroupName)) {
        throw new Error(`A source named "${userSourcesGroupName}" already exists, rename it first: the new "${userSourcesGroupName}" subgroup would break the source tree`);
    }
    console.info("Sources whose group is renamed:");
    for (const [sourceName, newGroup] of newGroupEntries) {
        console.info(`  - ${sourceName}: ${newGroup}`);
        sources[sourceName].group = newGroup;
    }

    // profiles first: rerun after a failed sources.json write finds the same renames, while the reverse would orphan the keys
    await renameProfilesAccessControl(configDirectory, newTreeStrsByOldTreeStr, writeMode);

    if (!writeMode) {
        console.info("Dry run, nothing written. Re-run with -w to apply.");
        return;
    }
    const backupFilePath = path.resolve(configDirectory, `sources_${Date.now()}_backup.json`);
    fs.cpSync(sourcesFilePath, backupFilePath);
    fs.writeFileSync(sourcesFilePath, JSON.stringify(sources, null, 2));
    console.info(`Backup written to ${backupFilePath}`);
    console.info(`${sourcesFilePath} updated`);
};

const argv = yargs(hideBin(process.argv))
    .alias("c", "config")
    .describe("c", "Path to the config directory")
    .alias("w", "write")
    .describe("w", "Write the migration in the file and the database")
    .boolean("w")
    .demandOption(["config"])
    .help().argv;

console.info(argv.write ? "🚧 Rename the PRIVATE source groups to userSources…" : "🔧 Dry run mode…");
migrateSources(argv.config, argv.write)
    .then(() => process.exit(0))
    .catch((error) => {
        console.error(error);
        process.exit(1);
    });
