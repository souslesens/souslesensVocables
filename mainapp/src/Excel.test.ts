import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";

import { firstDuplicateTable, normalizeTableName, rowCountFromRef, sheetSummariesFromWorkbook, tableNameError, targetTableHelperText } from "./Excel";

describe("normalizeTableName", () => {
    it("lowercases and replaces separators with underscores", () => {
        expect(normalizeTableName("Clients 2024")).toBe("clients_2024");
    });

    it("replaces a slash with an underscore", () => {
        expect(normalizeTableName("First/Name")).toBe("first_name");
    });

    it("suffixes reserved words with _1", () => {
        expect(normalizeTableName("select")).toBe("select_1");
        expect(normalizeTableName("user")).toBe("user_1");
    });

    it("trims and collapses space runs", () => {
        expect(normalizeTableName("  Many  spaces  ")).toBe("many_spaces");
    });

    it("treats accented characters as separators", () => {
        expect(normalizeTableName("Café/Name")).toBe("caf_name");
    });

    it("treats full-width characters as separators", () => {
        expect(normalizeTableName("First\u3000Name")).toBe("first_name");
    });
});

describe("rowCountFromRef", () => {
    it("parses the row span of a range", () => {
        expect(rowCountFromRef("A1:C4")).toBe(4);
        expect(rowCountFromRef("A5")).toBe(1);
        expect(rowCountFromRef("A3:C7")).toBe(5);
    });

    it("returns 0 for missing or unparsable refs", () => {
        expect(rowCountFromRef()).toBe(0);
        expect(rowCountFromRef("")).toBe(0);
        expect(rowCountFromRef(":")).toBe(0);
        expect(rowCountFromRef("not-a-ref")).toBe(0);
    });
});

describe("sheetSummariesFromWorkbook", () => {
    it("returns counts in sheet order and zero for empty sheets", () => {
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[1], [2], [3]]), "Data");
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[]]), "Empty");
        expect(sheetSummariesFromWorkbook(wb)).toEqual([
            { name: "Data", rowCount: 3 },
            { name: "Empty", rowCount: 0 },
        ]);
    });

    it("returns zero for a sheet without a ref", () => {
        const wb = { SheetNames: ["A"], Sheets: { A: {} } };
        expect(sheetSummariesFromWorkbook(wb)).toEqual([{ name: "A", rowCount: 0 }]);
    });
});

describe("tableNameError", () => {
    it("accepts valid names", () => {
        expect(tableNameError("assets")).toBeNull();
        expect(tableNameError("asset_2024")).toBeNull();
    });

    it("rejects uppercase and leading digits", () => {
        expect(tableNameError("Asset")).not.toBeNull();
        expect(tableNameError("1asset")).not.toBeNull();
    });

    it("rejects spaces and reserved words", () => {
        expect(tableNameError("with space")).not.toBeNull();
        expect(tableNameError("select")).not.toBeNull();
    });

    it("rejects trailing and consecutive underscores", () => {
        expect(tableNameError("assets_")).not.toBeNull();
        expect(tableNameError("asset__2024")).not.toBeNull();
    });
});

describe("targetTableHelperText", () => {
    it("returns the invalid-name message for a selected sheet", () => {
        expect(targetTableHelperText(true, "2025")).toBe(tableNameError("2025"));
        expect(targetTableHelperText(true, "2025")).not.toBeUndefined();
    });

    it("returns undefined for a valid name", () => {
        expect(targetTableHelperText(true, "ventes_2024")).toBeUndefined();
    });

    it("returns undefined for an unselected sheet", () => {
        expect(targetTableHelperText(false, "2025")).toBeUndefined();
    });
});

describe("firstDuplicateTable", () => {
    it("returns the first target shared by two sheets", () => {
        const summaries = [
            { name: "a", rowCount: 2 },
            { name: "b", rowCount: 2 },
            { name: "c", rowCount: 2 },
        ];
        const targets = { a: "same", b: "same", c: "other" };
        expect(firstDuplicateTable(summaries, targets)).toBe("same");
    });

    it("returns null when all targets are unique", () => {
        const summaries = [
            { name: "a", rowCount: 2 },
            { name: "b", rowCount: 2 },
        ];
        expect(firstDuplicateTable(summaries, { a: "one", b: "two" })).toBeNull();
    });

    it("falls back to the normalized sheet name", () => {
        const summaries = [
            { name: "Select", rowCount: 2 },
            { name: "select", rowCount: 2 },
        ];
        expect(firstDuplicateTable(summaries, {})).toBe("select_1");
    });
});
