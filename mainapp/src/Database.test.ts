import { describe, expect, it } from "vitest";

import type { Database } from "./Database";
import { describeUploadResult, isDuplicateDatabase, planDatabaseUpload, prepareDatabaseImport, uniqueDatabaseName } from "./Database";

const ulidRegex = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/;

const databaseFixture = (overrides: Partial<Database> = {}): Database => ({
    id: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
    name: "Production",
    driver: "postgres",
    host: "db1.internal",
    port: 5432,
    database: "prod",
    user: "admin",
    password: "secret",
    ...overrides,
});

describe("isDuplicateDatabase", () => {
    it("matches two databases when all values but the id are identical", () => {
        const left = databaseFixture();
        const right = databaseFixture({ id: "01ARZ3NDEKTSV4RRFFQ69G5FAW" });
        expect(isDuplicateDatabase(left, right)).toBe(true);
    });

    it("treats two missing names as identical", () => {
        const left = databaseFixture({ name: undefined });
        const right = databaseFixture({ id: "01ARZ3NDEKTSV4RRFFQ69G5FAW", name: undefined });
        expect(isDuplicateDatabase(left, right)).toBe(true);
    });

    it("does not match when a single value differs", () => {
        const left = databaseFixture();
        const differences = [{ name: "Staging" }, { driver: "sqlserver" as const }, { host: "db2.internal" }, { port: 5433 }, { database: "staging" }, { user: "operator" }, { password: "other" }];
        for (const difference of differences) {
            expect(isDuplicateDatabase(left, databaseFixture(difference))).toBe(false);
        }
    });
});

describe("uniqueDatabaseName", () => {
    it("returns the name when no used name matches", () => {
        expect(uniqueDatabaseName("Production", ["Staging", "Sandbox"])).toBe("Production");
    });

    it("suffixes with _1 on a single conflict", () => {
        expect(uniqueDatabaseName("Production", ["Production"])).toBe("Production_1");
    });

    it("skips suffixes already used", () => {
        expect(uniqueDatabaseName("Production", ["Production", "Production_1"])).toBe("Production_2");
    });

    it("compares with cleanUpText normalization", () => {
        expect(uniqueDatabaseName("Café", ["café"])).toBe("Café_1");
        expect(uniqueDatabaseName("CAFE", ["Café"])).toBe("CAFE_1");
    });
});

describe("prepareDatabaseImport", () => {
    it("imports a batch without conflicts and assigns fresh ids", () => {
        const entries = [
            { id: "01ARZ3NDEKTSV4RRFFQ69G5FAV", name: "Production", driver: "postgres", host: "db1.internal", port: 5432, database: "prod", user: "admin", password: "secret" },
            { id: "01ARZ3NDEKTSV4RRFFQ69G5FAW", name: "Staging", driver: "sqlserver", host: "db2.internal", port: 1433, database: "staging", user: "operator", password: "other" },
        ];

        const preparation = prepareDatabaseImport(entries, []);

        expect(preparation.invalidCount).toBe(0);
        expect(preparation.duplicateCount).toBe(0);
        expect(preparation.renamedCount).toBe(0);
        expect(preparation.databases.map((database) => database.name)).toEqual(["Production", "Staging"]);
        for (const database of preparation.databases) {
            expect(database.id).toMatch(ulidRegex);
        }
        expect(preparation.databases[0].id).not.toBe(entries[0].id);
        expect(preparation.databases[1].id).not.toBe(entries[1].id);
    });

    it("drops a database duplicating an existing one", () => {
        const existing = databaseFixture();
        const entries = [{ ...existing, id: "01ARZ3NDEKTSV4RRFFQ69G5FAW" }];

        const preparation = prepareDatabaseImport(entries, [existing]);

        expect(preparation.databases).toEqual([]);
        expect(preparation.duplicateCount).toBe(1);
        expect(preparation.invalidCount).toBe(0);
        expect(preparation.renamedCount).toBe(0);
    });

    it("drops duplicates within the uploaded batch", () => {
        const entries = [databaseFixture(), databaseFixture()];

        const preparation = prepareDatabaseImport(entries, []);

        expect(preparation.databases).toHaveLength(1);
        expect(preparation.duplicateCount).toBe(1);
    });

    it("suffixes a name conflicting with an existing database", () => {
        const existing = databaseFixture();
        const entries = [databaseFixture({ id: "01ARZ3NDEKTSV4RRFFQ69G5FAW", host: "db2.internal" })];

        const preparation = prepareDatabaseImport(entries, [existing]);

        expect(preparation.databases.map((database) => database.name)).toEqual(["Production_1"]);
        expect(preparation.renamedCount).toBe(1);
        expect(preparation.duplicateCount).toBe(0);
    });

    it("suffixes several conflicting names within the batch", () => {
        const entries = [databaseFixture({ host: "db1.internal" }), databaseFixture({ id: "01ARZ3NDEKTSV4RRFFQ69G5FAW", host: "db2.internal" })];

        const preparation = prepareDatabaseImport(entries, []);

        expect(preparation.databases.map((database) => database.name)).toEqual(["Production", "Production_1"]);
        expect(preparation.renamedCount).toBe(1);
    });

    it("drops an internal duplicate even when the earlier entry was renamed", () => {
        const existing = databaseFixture();
        const entries = [databaseFixture({ id: "01ARZ3NDEKTSV4RRFFQ69G5FAW", host: "db2.internal" }), databaseFixture({ id: "01ARZ3NDEKTSV4RRFFQ69G5FB0", host: "db2.internal" })];

        const preparation = prepareDatabaseImport(entries, [existing]);

        expect(preparation.databases).toHaveLength(1);
        expect(preparation.databases[0].name).toBe("Production_1");
        expect(preparation.duplicateCount).toBe(1);
        expect(preparation.renamedCount).toBe(1);
        expect(preparation.invalidCount).toBe(0);
    });

    it("keeps entries without a name unsuffixed instead of fabricating a _1 rename", () => {
        const entries = [databaseFixture({ id: "01ARZ3NDEKTSV4RRFFQ69G5FAW", name: undefined }), databaseFixture({ id: "01ARZ3NDEKTSV4RRFFQ69G5FB0", name: undefined, host: "db2.internal" })];

        const preparation = prepareDatabaseImport(entries, []);

        expect(preparation.databases.map((database) => database.name)).toEqual([undefined, undefined]);
        expect(preparation.renamedCount).toBe(0);
        expect(preparation.duplicateCount).toBe(0);
    });

    it("counts invalid entries and keeps the valid ones", () => {
        const entries = [
            { id: "01ARZ3NDEKTSV4RRFFQ69G5FAV", name: "Broken", driver: "postgres", host: "db1.internal", port: 99999, database: "prod", user: "admin" },
            null,
            "not an object",
            databaseFixture({ id: "01ARZ3NDEKTSV4RRFFQ69G5FAW" }),
        ];

        const preparation = prepareDatabaseImport(entries, []);

        expect(preparation.invalidCount).toBe(3);
        expect(preparation.databases).toHaveLength(1);
        expect(preparation.databases[0].name).toBe("Production");
    });

    it("counts a mixed batch", () => {
        const existing = databaseFixture();
        const entries = [
            { ...existing, id: "01ARZ3NDEKTSV4RRFFQ69G5FAW" },
            { ...databaseFixture({ id: "01ARZ3NDEKTSV4RRFFQ69G5FB0", host: "db2.internal" }) },
            { ...databaseFixture({ id: "01ARZ3NDEKTSV4RRFFQ69G5FB1", port: 99999 }) },
        ];

        const preparation = prepareDatabaseImport(entries, [existing]);

        expect(preparation.databases.map((database) => database.name)).toEqual(["Production_1"]);
        expect(preparation.invalidCount).toBe(1);
        expect(preparation.duplicateCount).toBe(1);
        expect(preparation.renamedCount).toBe(1);
    });
});

describe("planDatabaseUpload", () => {
    it("plans a prefilled creation form for a single valid entry", () => {
        const entries = [databaseFixture()];

        const plan = planDatabaseUpload(entries, []);

        expect(plan.mode).toBe("prefill");
        if (plan.mode === "prefill") {
            expect(plan.database.name).toBe("Production");
            expect(plan.database.id).toMatch(ulidRegex);
            expect(plan.database.id).not.toBe(entries[0].id);
        }
    });

    it("suffixes the prefilled name when it conflicts with an existing database", () => {
        const existing = databaseFixture();
        const entries = [databaseFixture({ id: "01ARZ3NDEKTSV4RRFFQ69G5FAW", host: "db2.internal" })];

        const plan = planDatabaseUpload(entries, [existing]);

        expect(plan.mode).toBe("prefill");
        if (plan.mode === "prefill") {
            expect(plan.database.name).toBe("Production_1");
        }
    });

    it("plans a prefilled creation form when the single entry duplicates an existing database", () => {
        const existing = databaseFixture();

        const plan = planDatabaseUpload([databaseFixture()], [existing]);

        // The form surfaces the clash instead of a silent "0 imported, 1 duplicate" summary
        expect(plan.mode).toBe("prefill");
        if (plan.mode === "prefill") {
            expect(plan.database.name).toBe("Production_1");
            expect(plan.database.id).toMatch(ulidRegex);
            expect(plan.database.id).not.toBe(existing.id);
        }
    });

    it("normalizes a missing name to an empty string in the prefilled database", () => {
        const plan = planDatabaseUpload([databaseFixture({ name: undefined })], []);

        expect(plan.mode).toBe("prefill");
        if (plan.mode === "prefill") {
            expect(plan.database.name).toBe("");
        }
    });

    it("does not collide a nameless entry with a nameless existing database", () => {
        const existing = databaseFixture({ name: undefined });

        const plan = planDatabaseUpload([databaseFixture({ name: undefined })], [existing]);

        expect(plan.mode).toBe("prefill");
        if (plan.mode === "prefill") {
            expect(plan.database.name).toBe("");
        }
    });

    it("plans a batch import when the single entry is invalid", () => {
        const plan = planDatabaseUpload([{ ...databaseFixture(), port: 99999 }], []);

        expect(plan.mode).toBe("import");
        if (plan.mode === "import") {
            expect(plan.preparation.databases).toHaveLength(0);
            expect(plan.preparation.invalidCount).toBe(1);
        }
    });

    it("plans a batch import for several entries", () => {
        const entries = [databaseFixture(), databaseFixture({ id: "01ARZ3NDEKTSV4RRFFQ69G5FB0", host: "db2.internal" })];

        const plan = planDatabaseUpload(entries, []);

        expect(plan.mode).toBe("import");
        if (plan.mode === "import") {
            expect(plan.preparation.databases).toHaveLength(2);
        }
    });
});

describe("describeUploadResult", () => {
    it("summarizes imports, ignored duplicates and renames", () => {
        const preparation = { databases: [databaseFixture(), databaseFixture()], invalidCount: 0, duplicateCount: 1, renamedCount: 1 };

        expect(describeUploadResult(preparation)).toBe("2 database(s) imported, 1 duplicate(s) ignored, 1 renamed");
    });

    it("mentions skipped invalid entries when there are some", () => {
        const preparation = { databases: [], invalidCount: 2, duplicateCount: 0, renamedCount: 0 };

        expect(describeUploadResult(preparation)).toBe("0 database(s) imported, 0 duplicate(s) ignored, 0 renamed, 2 invalid entries(s) skipped");
    });
});
