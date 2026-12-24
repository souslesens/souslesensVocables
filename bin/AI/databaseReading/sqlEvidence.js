import { readOnlyQueryRowLimit } from "../../databases/dbConnector.js";

const runSqlTool = {
    name: "run_sql",
    description: "Run one read-only SELECT on the database the user opened. At most " + readOnlyQueryRowLimit + " rows come back, the user sees them as a table under the answer.",
    input_schema: {
        type: "object",
        properties: {
            purpose: { type: "string", description: "What the rows show, in one short sentence, written above the table." },
            sql: { type: "string", description: "One SELECT or WITH statement, table names without schema prefix." },
        },
        required: ["purpose", "sql"],
    },
};

function getEvidenceText(evidence) {
    const headerLine = evidence.columns.join(" | ");
    const rowLines = evidence.rows.map((row) => row.join(" | "));
    const evidenceText = "Purpose: " + evidence.purpose + "\nQuery: " + evidence.sql + "\nResult:\n" + headerLine + "\n" + rowLines.join("\n");
    return evidenceText;
}

export { runSqlTool, getEvidenceText };
