import { existsSync, readdirSync, readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { parse } from "yaml";

// one folder per skill, holding a SKILL.md: a yaml header with its name and description, then its text (agentskills.io)
const skillsDirectory = dirname(fileURLToPath(import.meta.url));
const skillFileName = "SKILL.md";
const skillHeaderRegex = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/;
// the rules run to the end of the file: a section written after them would enter the prompts too
const skillRulesRegex = /\n## Rules\r?\n\s*([\s\S]*?)\s*$/;
// where the prompt of an AI step takes the rules of a skill, as {skillRules:master-data}
const skillRulesPlaceholderRegex = /\{skillRules:([a-z0-9-]+)\}/g;

// [{ name, description, uri, text }], uri as the MCP skills extension writes it
export function readSkills() {
    const directoryEntries = readdirSync(skillsDirectory, { withFileTypes: true });
    const skillDirectories = directoryEntries.filter((directoryEntry) => directoryEntry.isDirectory());
    const skills = skillDirectories.map(function (skillDirectory) {
        const text = readFileSync(join(skillsDirectory, skillDirectory.name, skillFileName), "utf8");
        const header = parse(text.match(skillHeaderRegex)[1]);
        return { name: header.name, description: header.description, uri: "skill://" + skillDirectory.name + "/" + skillFileName, text: text };
    });
    return skills;
}

// { prompt } with the rules of the skills it names written in their place, or { error }
export function readPromptWithSkillRules(promptPath) {
    const skillNamesWithoutRules = [];
    const prompt = readFileSync(promptPath, "utf8").replace(skillRulesPlaceholderRegex, function (placeholder, skillName) {
        const skillPath = join(skillsDirectory, skillName, skillFileName);
        const rulesMatch = existsSync(skillPath) ? readFileSync(skillPath, "utf8").match(skillRulesRegex) : null;
        if (!rulesMatch) {
            skillNamesWithoutRules.push(skillName);
            return placeholder;
        }
        return rulesMatch[1];
    });
    if (skillNamesWithoutRules.length > 0) {
        return { error: "no skill with a Rules section in bin/AI/skills for " + skillNamesWithoutRules.join(", ") };
    }
    return { prompt: prompt };
}
