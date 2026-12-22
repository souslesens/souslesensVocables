import { resolve as resolvePath } from "path";

// what the AI tools write for a source: generated ontologies and mappings, readings of a database, chat conversations
const llmAnswersDirectory = resolvePath("data", "semanticVirtualDB");
const nonNameCharacterRegex = /[^A-Za-z0-9_-]/g;

export { llmAnswersDirectory, nonNameCharacterRegex };
