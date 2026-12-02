import * as XLSX from "xlsx";

/**
 * Reserved SQL/Postgres words that the server suffix with `_1` after
 * normalization (see `csv_to_db_py.core.normalize_column`).
 */
const PG_RESERVED = new Set(["insert", "delete", "update", "select", "drop", "and", "or", "from", "create", "join", "limit", "table", "order", "user", "not", "where", "group"]);

export type SheetSummary = { name: string; rowCount: number };

/**
 * Parse the SheetJS `!ref` range (`A1:C4`) into a count of rows.
 */
export const rowCountFromRef = (ref?: string): number => {
    if (!ref) {
        return 0;
    }
    const lastCell = ref.split(":").pop();
    if (!lastCell) {
        return 0;
    }
    const rowMatch = /(\d+)$/.exec(lastCell);
    if (!rowMatch) {
        return 0;
    }
    const row = Number(rowMatch[1]);
    return Number.isFinite(row) ? row : 0;
};

export const sheetSummariesFromWorkbook = (wb: XLSX.WorkBook): SheetSummary[] =>
    wb.SheetNames.map((name) => ({
        name,
        rowCount: rowCountFromRef(wb.Sheets[name]?.["!ref"]),
    }));

export const getSheetSummaries = async (file: File): Promise<SheetSummary[]> => {
    const buffer = await file.arrayBuffer();
    return sheetSummariesFromWorkbook(XLSX.read(buffer, { type: "array" }));
};

/**
 * Mirror of the server `normalize_column`: lowercase+trim, non-word runs to `_`,
 * collapse/strip `_`, suffix `_1` for reserved words.
 */
export const normalizeTableName = (name: string): string => {
    const normalized = name
        .toLowerCase()
        .trim()
        .replace(/[^0-9a-zA-Z_]+/g, "_")
        .replace(/_+/g, "_")
        .replace(/^_+|_+$/g, "");
    if (PG_RESERVED.has(normalized)) {
        return `${normalized}_1`;
    }
    return normalized;
};

const TABLE_NAME_RE = /^[a-z_][a-z0-9_]*$/;

/**
 * Validate an overridden table name (server does not normalize overrides).
 */
export const tableNameError = (name: string): string | null => {
    if (!TABLE_NAME_RE.test(name)) {
        return "Table name must match ^[a-z_][a-z0-9_]*$ (lowercase letters, digits, underscores).";
    }
    if (/_$/.test(name)) {
        return "Table name must not end with an underscore.";
    }
    if (/__/.test(name)) {
        return "Table name must not contain consecutive underscores.";
    }
    if (PG_RESERVED.has(name)) {
        return `"${name}" is a reserved word; choose another name.`;
    }
    return null;
};

/**
 * First target table name shared by two selected sheets, else null.
 */
export const firstDuplicateTable = (summaries: SheetSummary[], targets: Record<string, string>): string | null => {
    const seen = new Set<string>();
    for (const { name } of summaries) {
        const target = targets[name] ?? normalizeTableName(name);
        if (seen.has(target)) {
            return target;
        }
        seen.add(target);
    }
    return null;
};
