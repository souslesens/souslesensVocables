import { failure, success } from "srd";
import { ulid } from "ulid";
import { z } from "zod";
import { Msg } from "./Admin";
import { Dispatch } from "react";
import { cleanUpText } from "./Utils";

const endpoint = "/api/v1/admin/databases";

async function getDatabases(): Promise<Database[]> {
    const response = await fetch(endpoint);
    const json = (await response.json()) as { resources: DatabaseJson[] };
    return mapDatabases(json.resources);
}

function mapDatabases(resources: DatabaseJson[]) {
    const databases: [string, DatabaseJson][] = Object.entries(resources);
    const mapped_databases = databases
        .map(([key, val]) => {
            return decodeDatabase(key, val);
        })
        .sort((database1: Database, database2: Database) => {
            const name1 = database1.name?.toUpperCase();
            const name2 = database2.name?.toUpperCase();

            if (name1 === undefined || name2 === undefined) {
                return 0;
            }
            if (name1 < name2) {
                return -1;
            }
            if (name1 > name2) {
                return 1;
            }
            return 0;
        });

    return mapped_databases;
}

async function addDatabase(database: Database, updateModel: Dispatch<Msg>) {
    try {
        const body = { database: database };

        const response = await fetch(endpoint, {
            method: "post",
            body: JSON.stringify(body, null, "\t"),
            headers: { "Content-Type": "application/json" },
        });
        const { message, resources } = (await response.json()) as { message: string; resources: DatabaseJson[] };

        if (response.status === 200) {
            updateModel({
                type: "databases",
                payload: success(mapDatabases(resources)),
            });
        } else {
            updateModel({
                type: "databases",
                payload: failure(`${response.status}, ${message}`),
            });
        }
    } catch (error) {
        updateModel({
            type: "databases",
            payload: failure(error as string),
        });
    }
}

async function deleteDatabase(database: Database, updateModel: React.Dispatch<Msg>) {
    try {
        const response = await fetch(`${endpoint}/${database.id}`, { method: "delete" });
        const { message, resources } = (await response.json()) as { message: string; resources: DatabaseJson[] };

        if (response.status === 200) {
            updateModel({
                type: "databases",
                payload: success(mapDatabases(resources)),
            });
        } else {
            updateModel({
                type: "databases",
                payload: failure(`${response.status}, ${message}`),
            });
        }
    } catch (error) {
        updateModel({
            type: "databases",
            payload: failure(`Unknown error have occured: ${error as string}`),
        });
    }
}

async function editDatabase(database: Database, updateModel: React.Dispatch<Msg>) {
    try {
        const body = { database: database };

        const response = await fetch(`${endpoint}/${database.id}`, {
            method: "put",
            body: JSON.stringify(body, null, "\t"),
            headers: { "Content-Type": "application/json" },
        });
        const { message, resources } = (await response.json()) as { message: string; resources: DatabaseJson[] };

        if (response.status === 200) {
            updateModel({
                type: "databases",
                payload: success(mapDatabases(resources)),
            });
        } else {
            updateModel({
                type: "databases",
                payload: failure(`${response.status}, ${message}`),
            });
        }
    } catch (error) {
        updateModel({
            type: "databases",
            payload: failure(error as string),
        });
    }
}

type DatabaseJson = {
    id: string;
    name?: string;
    driver: "postgres" | "sqlserver";
    host: string;
    port: number;
    database: string;
    user: string;
    password: string;
};

const decodeDatabase = (_key: string, database: DatabaseJson): Database => {
    return {
        id: database.id ? database.id : ulid(),
        name: database.name ? database.name : database.id,
        driver: database.driver,
        host: database.host,
        port: database.port,
        database: database.database,
        user: database.user,
        password: database.password,
    };
};

const DatabaseSchema = z.object({
    id: z.string().min(1),
    name: z.string().optional(),
    driver: z.enum(["postgres", "sqlserver"]),
    host: z.string().min(1),
    port: z.number().int().positive({ message: "Invalid port" }).lte(65535, { message: "Out of range" }),
    database: z.string().min(1),
    user: z.string().min(1),
    password: z.string().optional(),
});

export type Database = z.infer<typeof DatabaseSchema>;

const databaseContentFields = ["name", "driver", "host", "port", "database", "user", "password"] as const;

// Exact comparison of all values but the id: two databases matching this are duplicates
const isDuplicateDatabase = (database1: Database, database2: Database): boolean => {
    return databaseContentFields.every((field) => database1[field] === database2[field]);
};

// Returns name untouched when free, otherwise the first free "name_1", "name_2", ... suffix,
// compared with the same cleanUpText normalization as the database form validation
const uniqueDatabaseName = (name: string, usedNames: string[]): string => {
    const takenNames = usedNames.map((usedName) => cleanUpText(usedName));
    if (!takenNames.includes(cleanUpText(name))) {
        return name;
    }
    let index = 1;
    let candidate = `${name}_${index}`;
    while (takenNames.includes(cleanUpText(candidate))) {
        index += 1;
        candidate = `${name}_${index}`;
    }
    return candidate;
};

// An empty name is kept untouched: suffixing it would fabricate a ghost "_1" rename, and it must
// not reserve a slot in usedNames for the next entry
const resolveUniqueName = (name: string, usedNames: string[]): string => (name === "" ? name : uniqueDatabaseName(name, usedNames));

// Validates an uploaded entry against the schema under a fresh ULID; null when the entry is invalid
const validateDatabaseEntry = (entry: unknown): Database | null => {
    const validation = DatabaseSchema.safeParse({ ...(entry as Record<string, unknown>), id: ulid() });
    return validation.success ? validation.data : null;
};

export type DatabaseImportPreparation = {
    databases: Database[];
    invalidCount: number;
    duplicateCount: number;
    renamedCount: number;
};

// Prepares a batch of uploaded databases: each entry gets a fresh ULID and schema validation,
// duplicates (against existing databases and within the batch) are dropped, conflicting names
// are suffixed, and invalid/duplicate/renamed entries are counted
const prepareDatabaseImport = (entries: unknown[], existingDatabases: Database[]): DatabaseImportPreparation => {
    const databases: Database[] = [];
    // Duplicate checks run against pre-suffix candidates: comparing with renamed entries would
    // miss exact duplicates of an entry renamed earlier in the batch
    const candidates: Database[] = [];
    const usedNames: string[] = existingDatabases.map((existing) => existing.name ?? "");
    let invalidCount = 0;
    let duplicateCount = 0;
    let renamedCount = 0;

    for (const entry of entries) {
        const candidate = validateDatabaseEntry(entry);
        if (candidate === null) {
            invalidCount += 1;
            continue;
        }
        const isDuplicate = existingDatabases.some((existing) => isDuplicateDatabase(existing, candidate)) || candidates.some((accepted) => isDuplicateDatabase(accepted, candidate));
        if (isDuplicate) {
            duplicateCount += 1;
            continue;
        }
        candidates.push(candidate);
        const name = candidate.name ?? "";
        const uniqueName = resolveUniqueName(name, usedNames);
        if (uniqueName !== name) {
            renamedCount += 1;
        }
        if (name !== "") {
            usedNames.push(uniqueName);
        }
        databases.push(uniqueName === name ? candidate : { ...candidate, name: uniqueName });
    }

    return { databases, invalidCount, duplicateCount, renamedCount };
};

export type DatabaseUploadPlan = { mode: "prefill"; database: Database } | { mode: "import"; preparation: DatabaseImportPreparation };

// A file holding a single valid entry opens the prefilled creation form; anything else is imported as a batch.
// The single-entry check runs before duplicate filtering: an entry duplicating an existing database must still
// open the prefilled form (with a suffixed name) instead of a silent "0 imported, 1 duplicate" summary
const planDatabaseUpload = (entries: unknown[], existingDatabases: Database[]): DatabaseUploadPlan => {
    if (entries.length === 1) {
        const candidate = validateDatabaseEntry(entries[0]);
        if (candidate !== null) {
            const usedNames = existingDatabases.map((existing) => existing.name ?? "");
            // The name is normalized to a string so the form field never toggles between controlled and uncontrolled
            const name = resolveUniqueName(candidate.name ?? "", usedNames);
            return { mode: "prefill", database: { ...candidate, name } };
        }
    }
    return { mode: "import", preparation: prepareDatabaseImport(entries, existingDatabases) };
};

// One-line summary of a batch import: what was imported, what was ignored and what was renamed
const describeUploadResult = (preparation: DatabaseImportPreparation): string => {
    const summary = [`${preparation.databases.length} database(s) imported`, `${preparation.duplicateCount} duplicate(s) ignored`, `${preparation.renamedCount} renamed`];
    if (preparation.invalidCount > 0) {
        summary.push(`${preparation.invalidCount} invalid entries(s) skipped`);
    }
    return summary.join(", ");
};

export const defaultDatabase = (uuid: string): Database => {
    return {
        id: uuid,
        name: "",
        driver: "postgres",
        host: "localhost",
        port: 5432,
        database: "",
        user: "",
        password: "",
    };
};
export { addDatabase, DatabaseSchema, deleteDatabase, describeUploadResult, editDatabase, getDatabases, isDuplicateDatabase, planDatabaseUpload, prepareDatabaseImport, uniqueDatabaseName };
