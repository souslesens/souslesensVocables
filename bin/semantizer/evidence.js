// an evidence query is one statement reading the data, whatever the model writes
const readingStatementStartRegex = /^\s*(select|with)\b/i;

const statementSeparatorRegex = /;/;

// models often end a statement with one
const trailingSemicolonRegex = /;\s*$/;

const evidenceRowLimit = 20;

const runSqlTool = {
    name: "run_sql",
    description: "Run one read-only SELECT on the database the user opened. At most 20 rows come back, the user sees them as a table under the answer.",
    input_schema: {
        type: "object",
        properties: {
            purpose: { type: "string", description: "What the rows show, in one short sentence, written above the table." },
            sql: { type: "string", description: "One SELECT or WITH statement, table names without schema prefix." },
        },
        required: ["purpose", "sql"],
    },
};

const evidenceQueryTimeoutMs = 10000;

const evidenceValueMaxLength = 60;

// the knex client of the databases the evidence queries run on, as databaseModel.getClientDriver names it
const evidenceClientDriver = "pg";

// { columns, rows } of at most evidenceRowLimit rows, values as text, or { error }: the query of the model runs in a read-only
// transaction, on the public schema the tables are read in, and is stopped after evidenceQueryTimeoutMs
async function runEvidenceQuery(connection, clientDriver, writtenSql) {
    if (!connection) {
        return { error: "the source is a SQL schema file, it holds no rows to query" };
    }
    if (clientDriver != evidenceClientDriver) {
        return { error: "evidence queries run on Postgres databases only" };
    }
    const sql = writtenSql.replace(trailingSemicolonRegex, "");
    if (!readingStatementStartRegex.test(sql) || statementSeparatorRegex.test(sql)) {
        return { error: "the query is not one SELECT" };
    }
    let queryResult;
    try {
        queryResult = await connection.transaction(async function (transaction) {
            await transaction.raw("set transaction read only");
            await transaction.raw("set local statement_timeout = " + evidenceQueryTimeoutMs);
            await transaction.raw("set local search_path to public");
            // on lines of their own: a comment ending the query of the model cannot swallow the limit
            // rows as arrays: two columns of the same name, as a.name and b.name, keep both values
            const limitedResult = await transaction.raw("select * from (\n" + sql + "\n) as evidence limit " + evidenceRowLimit).options({ rowMode: "array" });
            return limitedResult;
        });
    } catch (queryError) {
        return { error: queryError.message };
    }
    const columns = queryResult.fields.map((field) => field.name);
    const rows = queryResult.rows.map((resultRow) => resultRow.map((value) => String(value ?? "").slice(0, evidenceValueMaxLength)));
    return { columns, rows };
}

function getEvidenceText(evidence) {
    const headerLine = evidence.columns.join(" | ");
    const rowLines = evidence.rows.map((row) => row.join(" | "));
    const evidenceText = "Purpose: " + evidence.purpose + "\nQuery: " + evidence.sql + "\nResult:\n" + headerLine + "\n" + rowLines.join("\n");
    return evidenceText;
}

export { runSqlTool, runEvidenceQuery, getEvidenceText };
