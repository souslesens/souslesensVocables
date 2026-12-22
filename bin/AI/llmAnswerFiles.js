import { resolve as resolvePath } from "path";

// a source has one ontology: <source>_ontology.json in the folder of its database, its graph the draft the generation, the chatbot and the whiteboard write
const llmAnswersDirectory = resolvePath("data", "semanticVirtualDB");
const nonNameCharacterRegex = /[^A-Za-z0-9_-]/g;

export { llmAnswersDirectory, nonNameCharacterRegex };
