import { resolve as resolvePath } from "path";

// what the AI tools write: per database its generated ontologies and mappings and its measures, per source its chat conversations
const aiDatabaseDirectory = resolvePath("data", "semanticVirtualDB");
const nonNameCharacterRegex = /[^A-Za-z0-9_-]/g;

export { aiDatabaseDirectory, nonNameCharacterRegex };
