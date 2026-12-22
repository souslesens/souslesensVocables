import knex from "knex";

function getConnection(database, driver) {
    return knex({
        acquireConnectionTimeout: 5000, // 5s
        client: driver,
        connection: {
            host: database.host,
            port: database.port,
            user: database.user,
            password: database.password,
            database: database.database,
        },
    });
}

function getData(connection, query, successCallback, errorCallback) {
    connection
        .raw(query)
        .then((result) => successCallback(result))
        .catch((error) => errorCallback(error));
}

function getKGModel(connection, dbName, driver, successCallback, errorCallback, withTypes) {
    const where = driver == "postgres" ? { table_schema: "public" } : {};
    const selectedColumns = withTypes ? ["table_name", "column_name", "data_type"] : ["table_name", "column_name"];
    connection
        .distinct(selectedColumns)
        .from("information_schema.columns")
        .where(where)
        .orderBy("table_name")
        .then((result) => successCallback(result))
        .catch((error) => errorCallback(error));
}

async function getKGModelAsync(connection, dbName, driver) {
    return new Promise((resolve, reject) => {
        getKGModel(
            connection,
            dbName,
            driver,
            (data) => resolve(data),
            (error) => reject(error),
        );
    });
}

// columns, ordered primary keys and ordered foreign keys; postgres limited to public as in getKGModel
async function getSchemaDescription(connection, driver) {
    const isPostgres = driver == "postgres";
    const columns = await connection
        .select("table_name", "column_name", "data_type", "is_nullable")
        .from("information_schema.columns")
        .where(isPostgres ? { table_schema: "public" } : {})
        .orderBy(["table_name", "ordinal_position"]);
    const primaryKeys = await connection
        .select("keyColumn.table_name", "keyColumn.column_name")
        .from("information_schema.table_constraints as tableConstraint")
        .join("information_schema.key_column_usage as keyColumn", function () {
            this.on("keyColumn.constraint_schema", "tableConstraint.constraint_schema").andOn("keyColumn.constraint_name", "tableConstraint.constraint_name");
        })
        .where("tableConstraint.constraint_type", "PRIMARY KEY")
        .andWhere(isPostgres ? { "keyColumn.table_schema": "public" } : {})
        .orderBy(["keyColumn.table_name", "keyColumn.ordinal_position"]);
    // a composite key pairs each column with the referenced column of the same position
    const foreignKeys = await connection
        .select("keyColumn.constraint_name", "keyColumn.table_name", "keyColumn.column_name", "referencedColumn.table_name as referenced_table", "referencedColumn.column_name as referenced_column")
        .from("information_schema.referential_constraints as referentialConstraint")
        .join("information_schema.key_column_usage as keyColumn", function () {
            this.on("keyColumn.constraint_schema", "referentialConstraint.constraint_schema").andOn("keyColumn.constraint_name", "referentialConstraint.constraint_name");
        })
        .join("information_schema.key_column_usage as referencedColumn", function () {
            this.on("referencedColumn.constraint_schema", "referentialConstraint.unique_constraint_schema")
                .andOn("referencedColumn.constraint_name", "referentialConstraint.unique_constraint_name")
                .andOn("referencedColumn.ordinal_position", "keyColumn.position_in_unique_constraint");
        })
        .where(isPostgres ? { "keyColumn.table_schema": "public" } : {})
        .orderBy(["keyColumn.table_name", "keyColumn.constraint_name", "keyColumn.ordinal_position"]);
    // a comment without a column is the comment of its table
    let comments = [];
    if (isPostgres) {
        const commentRows = await connection.raw(
            "SELECT tableClass.relname AS table_name, tableColumn.attname AS column_name, objectComment.description AS comment " +
                "FROM pg_description objectComment " +
                "JOIN pg_class tableClass ON tableClass.oid = objectComment.objoid " +
                "JOIN pg_namespace tableSchema ON tableSchema.oid = tableClass.relnamespace " +
                "LEFT JOIN pg_attribute tableColumn ON tableColumn.attrelid = tableClass.oid AND tableColumn.attnum = objectComment.objsubid AND objectComment.objsubid > 0 " +
                "WHERE objectComment.classoid = 'pg_class'::regclass AND tableSchema.nspname = 'public' " +
                "ORDER BY tableClass.relname, objectComment.objsubid",
        );
        comments = commentRows.rows;
    }
    return { columns, primaryKeys, foreignKeys, comments };
}

// the tables of a postgres database are read in public whatever the search_path of its connection
function getTableSchema(clientDriver) {
    const tableSchema = clientDriver === "pg" ? "public" : undefined;
    return tableSchema;
}

function getTableReference(tableName, clientDriver) {
    const tableSchema = getTableSchema(clientDriver);
    const tableReference = tableSchema ? tableSchema + "." + tableName : tableName;
    return tableReference;
}

async function getSampleData(connection, tableName, limit, clientDriver) {
    return connection(getTableReference(tableName, clientDriver)).select("*").limit(limit);
}

// a check on a big table must not hold the connection
const dataCheckTimeoutMs = 30000;

// sqlserver cannot cancel a running query: there the timeout only releases the connection
function withDataCheckTimeout(query, clientDriver) {
    return query.timeout(dataCheckTimeoutMs, { cancel: clientDriver !== "mssql" });
}

// a column read as text, its name given as the binding of ??
function getTextCastSql(clientDriver) {
    // VARCHAR would turn the unicode characters of an nvarchar column into "?" on sqlserver
    const textType = clientDriver === "mssql" ? "NVARCHAR(4000)" : "VARCHAR(4000)";
    const textCastSql = "CAST(?? AS " + textType + ")";
    return textCastSql;
}

// rows of a table, and for each column its non null and distinct values, in one scan
async function getColumnProfile(connection, clientDriver, tableName, columnNames) {
    const textCastSql = getTextCastSql(clientDriver);
    const selections = [connection.raw("COUNT(*) AS ??", ["rowCount"])];
    columnNames.forEach(function (columnName, columnIndex) {
        selections.push(connection.raw("COUNT(??) AS ??", [columnName, "filled" + columnIndex]));
        selections.push(connection.raw("COUNT(DISTINCT " + textCastSql + ") AS ??", [columnName, "distinct" + columnIndex]));
    });
    const [counts] = await withDataCheckTimeout(connection(getTableReference(tableName, clientDriver)).select(selections), clientDriver);
    const columnsByName = {};
    columnNames.forEach(function (columnName, columnIndex) {
        columnsByName[columnName] = { filledCount: Number(counts["filled" + columnIndex]), distinctCount: Number(counts["distinct" + columnIndex]) };
    });
    return { rowCount: Number(counts.rowCount), columnsByName: columnsByName };
}

// rows where the column holds a value: NULL, an empty text and a text of spaces are empty, compared as text whatever the
// type; a NULL compared to '' is never true
async function getFilledSampleData(connection, clientDriver, tableName, columnName, limit) {
    const filledRowsQuery = connection(getTableReference(tableName, clientDriver))
        .select("*")
        .whereRaw("LTRIM(RTRIM(" + getTextCastSql(clientDriver) + ")) <> ''", [columnName])
        .limit(limit);
    const filledRows = await withDataCheckTimeout(filledRowsQuery, clientDriver);
    return filledRows;
}

// compared as text, since a link without a declared key may join columns of different types
function getColumnTextValues(connection, clientDriver, tableName, columnName) {
    return connection(getTableReference(tableName, clientDriver))
        .select({ value: connection.raw(getTextCastSql(clientDriver), [columnName]) })
        .whereNotNull(columnName);
}

// INTERSECT reads each table once, views included, and compares distinct sets
async function getSharedDistinctValueCount(connection, clientDriver, leftTable, leftColumn, rightTable, rightColumn) {
    const sharedValues = getColumnTextValues(connection, clientDriver, leftTable, leftColumn).intersect(getColumnTextValues(connection, clientDriver, rightTable, rightColumn));
    const [sharedCount] = await withDataCheckTimeout(connection.from(sharedValues.as("sharedValues")).count({ count: "*" }), clientDriver);
    return Number(sharedCount.count);
}

// the values of the column held by the most rows, with some of those rows: [{ value, rowCount, rows }]
async function getRepeatedValueRows(connection, clientDriver, tableName, columnName, valueLimit, rowLimit) {
    const castColumnSql = getTextCastSql(clientDriver);
    const repeatedValuesQuery = connection(getTableReference(tableName, clientDriver))
        .select({ value: connection.raw(castColumnSql, [columnName]) })
        .count({ rowCount: "*" })
        .whereNotNull(columnName)
        .groupByRaw(castColumnSql, [columnName])
        .havingRaw("COUNT(*) > 1")
        .orderBy("rowCount", "desc")
        .limit(valueLimit);
    const repeatedValues = await withDataCheckTimeout(repeatedValuesQuery, clientDriver);
    const repeatedValueRows = [];
    for (const repeatedValue of repeatedValues) {
        const rowsQuery = connection(getTableReference(tableName, clientDriver))
            .select("*")
            .whereRaw(castColumnSql + " = ?", [columnName, repeatedValue.value])
            .limit(rowLimit);
        const rows = await withDataCheckTimeout(rowsQuery, clientDriver);
        repeatedValueRows.push({ value: repeatedValue.value, rowCount: Number(repeatedValue.rowCount), rows: rows });
    }
    return repeatedValueRows;
}

// the distinct values of the left column absent from the right one, compared as text; EXCEPT reads each table once where
// NOT IN timed out on a big key table
async function getMissingTextValues(connection, clientDriver, leftTable, leftColumn, rightTable, rightColumn, valueLimit) {
    const missingValues = getColumnTextValues(connection, clientDriver, leftTable, leftColumn).except(getColumnTextValues(connection, clientDriver, rightTable, rightColumn));
    const missingValuesQuery = connection.from(missingValues.as("missingValues")).select("value").limit(valueLimit);
    const missingRows = await withDataCheckTimeout(missingValuesQuery, clientDriver);
    const missingTextValues = missingRows.map((missingRow) => missingRow.value);
    return missingTextValues;
}

// keeps the rows whose column, read as text, holds one of the values
function whereTextValueIn(query, clientDriver, columnName, values) {
    const valuePlaceholders = values.map(() => "?");
    query.whereRaw(getTextCastSql(clientDriver) + " IN (" + valuePlaceholders.join(", ") + ")", [columnName, ...values]);
}

// the distinct values of the column read as text, only those among amongValues when given
async function getDistinctTextValues(connection, clientDriver, tableName, columnName, valueLimit, amongValues) {
    const textCastSql = getTextCastSql(clientDriver);
    const distinctValuesQuery = connection(getTableReference(tableName, clientDriver))
        .distinct({ value: connection.raw(textCastSql, [columnName]) })
        .whereNotNull(columnName)
        .orderBy("value")
        .limit(valueLimit);
    if (amongValues) {
        if (amongValues.length == 0) {
            return [];
        }
        whereTextValueIn(distinctValuesQuery, clientDriver, columnName, amongValues);
    }
    const distinctRows = await withDataCheckTimeout(distinctValuesQuery, clientDriver);
    const distinctValues = distinctRows.map((distinctRow) => distinctRow.value);
    return distinctValues;
}

// the rows whose column, read as text, holds one of the values
async function getRowsHoldingTextValues(connection, clientDriver, tableName, columnName, values, rowLimit) {
    if (values.length == 0) {
        return [];
    }
    const rowsQuery = connection(getTableReference(tableName, clientDriver)).select("*").limit(rowLimit);
    whereTextValueIn(rowsQuery, clientDriver, columnName, values);
    const rows = await withDataCheckTimeout(rowsQuery, clientDriver);
    return rows;
}

// a read-only query is one statement reading the data, whatever its writer, often a model, wrote
const readingStatementStartRegex = /^\s*(select|with)\b/i;
const statementSeparatorRegex = /;/;
// models often end a statement with one
const trailingSemicolonRegex = /;\s*$/;
const readOnlyQueryRowLimit = 20;
const readOnlyQueryTimeoutMs = 10000;
const readOnlyQueryValueMaxLength = 60;
// the knex client of the databases these queries run on, as databaseModel.getClientDriver names it
const readOnlyQueryClientDriver = "pg";

// { columns, rows } of at most readOnlyQueryRowLimit rows, values as text, or { error }: Postgres only, the query runs in a read-only
// transaction, on the public schema the tables are read in, and is stopped after readOnlyQueryTimeoutMs
async function runReadOnlyQuery(connection, clientDriver, writtenSql) {
    if (!connection) {
        return { error: "the source is a SQL schema file, it holds no rows to query" };
    }
    if (clientDriver != readOnlyQueryClientDriver) {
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
            await transaction.raw("set local statement_timeout = " + readOnlyQueryTimeoutMs);
            await transaction.raw("set local search_path to public");
            // on lines of their own: a comment ending the query cannot swallow the limit
            // rows as arrays: two columns of the same name, as a.name and b.name, keep both values
            const limitedResult = await transaction.raw("select * from (\n" + sql + "\n) as evidence limit " + readOnlyQueryRowLimit).options({ rowMode: "array" });
            return limitedResult;
        });
    } catch (queryError) {
        return { error: queryError.message };
    }
    const columns = queryResult.fields.map((field) => field.name);
    const rows = queryResult.rows.map((resultRow) => resultRow.map((value) => String(value ?? "").slice(0, readOnlyQueryValueMaxLength)));
    return { columns, rows };
}

export {
    readOnlyQueryRowLimit,
    runReadOnlyQuery,
    getMissingTextValues,
    getDistinctTextValues,
    getRowsHoldingTextValues,
    getConnection,
    getData,
    getKGModel,
    getKGModelAsync,
    getSchemaDescription,
    getSampleData,
    getColumnProfile,
    getSharedDistinctValueCount,
    getTableSchema,
    getFilledSampleData,
    getRepeatedValueRows,
};
