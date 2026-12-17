import { ulid } from "ulid";
import { z } from "zod";

const endpoint = "/api/v1/admin/sources";
const userEndpoint = "/api/v1/sources";
const indicesEndpoint = "/api/v1/elasticsearch/indices";
const graphsEndpoint = "/api/v1/sparql/graphs";
export const sourceNameCompatibleWithElasticsearchIndexRegex = /^[A-Za-z0-9][A-Za-z0-9_-]{1,254}$/;

export function getElasticSearchIndexNameFromSourceName(sourceName: string): string {
    return sourceName.toLowerCase();
}

type Response = { message: string; resources: ServerSource[] };

async function getSourcesForUser(): Promise<ServerSource[]> {
    const response = await fetch(userEndpoint);
    const json = (await response.json()) as Response;
    return mapSources(json.resources);
}

async function getSources(): Promise<ServerSource[]> {
    const response = await fetch(endpoint);
    const json = (await response.json()) as Response;
    return mapSources(json.resources);
}

const getGraphSize = (source: ServerSource, graphs: GraphInfo[] | null) => {
    const graphInfo = graphs?.find((g) => g.name == source.graphUri);
    return graphInfo === undefined ? 0 : Number.parseInt(graphInfo.count);
};

async function getIndices(): Promise<string[]> {
    const response = await fetch(indicesEndpoint);
    const json = (await response.json()) as string[];
    return json;
}

export interface GraphInfo {
    count: string;
    name: string;
}
async function getGraphs(): Promise<GraphInfo[]> {
    const response = await fetch(graphsEndpoint);
    const json = (await response.json()) as GraphInfo[];
    return json;
}

async function getMe(): Promise<string> {
    const response = await fetch("/api/v1/auth/whoami");
    const json = (await response.json()) as { user: { login: string } };
    return json.user.login;
}

export async function putSources(body: ServerSource[]): Promise<ServerSource[]> {
    const sourcesToObject = body.reduce((obj, item) => ({ ...obj, [item.name]: item }), {});
    const response = await fetch("/sources", { method: "put", body: JSON.stringify(sourcesToObject, null, "\t"), headers: { "Content-Type": "application/json" } });
    const json = (await response.json()) as Response;
    return mapSources(json.resources);
}

function mapSources(resources: ServerSource[]) {
    const sources = Object.entries(resources);
    const mapped_sources = sources
        .map(([key, val]) => decodeSource(key, val))
        .sort((source1: ServerSource, source2: ServerSource) => {
            const name1 = source1.name.toUpperCase();
            const name2 = source2.name.toUpperCase();
            if (name1 < name2) {
                return -1;
            }
            if (name1 > name2) {
                return 1;
            }
            return 0;
        });
    return mapped_sources;
}

export async function saveSource(source: ServerSource, edition: boolean) {
    try {
        let response = null;
        if (edition) {
            response = await fetch(endpoint + "/" + encodeURIComponent(source.name), {
                method: "put",
                body: JSON.stringify(source, null, "\t"),
                headers: { "Content-Type": "application/json" },
            });
        } else {
            // Sparql_SKOS reads topClassFilter with a SKOS default of its own
            const isOwlSourceWithoutTopClassFilter = source.controller === "Sparql_OWL" && source.topClassFilter.trim() === "";
            const sourceToCreate = isOwlSourceWithoutTopClassFilter ? { ...source, topClassFilter: window.Sparql_OWL.defaultTopClassFilter } : source;
            response = await fetch(endpoint, {
                method: "post",
                body: JSON.stringify({ [source.name]: sourceToCreate }, null, "\t"),
                headers: { "Content-Type": "application/json" },
            });
        }
        const { message, resources } = (await response.json()) as Response;
        if (response.status === 200) {
            if (edition) {
                const sources: ServerSource[] = await getSources();
                return { status: 200, message: mapSources(sources) };
            }
            return { status: 200, message: mapSources(resources) };
        }
        return { status: response.status, message: message };
    } catch (e) {
        return { status: 500, message: e };
    }
}

export type DeleteSourceOptions = { deleteGraph?: boolean; deleteIndex?: boolean };

/* Only the flags explicitly enabled are sent: the backend treats omitted flags as false. */
export function buildDeleteSourceQuery(options: DeleteSourceOptions): string {
    const query = new URLSearchParams();
    if (options.deleteIndex) {
        query.set("deleteIndex", "true");
    }
    if (options.deleteGraph) {
        query.set("deleteGraph", "true");
    }
    const queryString = query.toString();
    return queryString === "" ? "" : `?${queryString}`;
}

async function deleteSourceAt(url: string) {
    const response = await fetch(url, { method: "delete" });
    const { message, resources } = (await response.json()) as Response;

    if (response.status === 200) {
        return { status: 200, message: mapSources(resources) };
    }
    return { status: response.status, message: message };
}

export async function deleteSource(source: ServerSource, options: DeleteSourceOptions = {}) {
    try {
        return await deleteSourceAt(`${endpoint}/${encodeURIComponent(source.name)}${buildDeleteSourceQuery(options)}`);
    } catch (e) {
        return { status: 500, message: e };
    }
}

export async function deleteUserSource(sourceName: string, options: DeleteSourceOptions = {}) {
    try {
        return await deleteSourceAt(`${userEndpoint}/${encodeURIComponent(sourceName)}${buildDeleteSourceQuery(options)}`);
    } catch (e) {
        return { status: 500, message: e };
    }
}

const decodeSource = (key: string, source: ServerSource) => {
    let dSource = ServerSourceSchema.parse({});
    try {
        dSource = ServerSourceSchema.parse({ ...source, name: source.name ?? key });
    } catch (e: unknown) {
        dSource = { ...source, name: source.name ?? key } as ServerSource;
        console.error(`invalid source ${dSource.name}: ${e as Error}`);
    }
    return dSource;
};

export type ServerSource = z.infer<typeof ServerSourceSchema>;
export type InputSource = z.infer<typeof InputSourceSchema>;

export const SparqlServerSchema = z
    .object({
        url: z.string().default("_default"),
        method: z.string().default("POST"),
        headers: z.record(z.string(), z.string()).default({}),
    })
    .default({ url: "", method: "", headers: {} });

const SourcePredicatesSchema = z
    .object({
        broaderPredicate: z.string().default(""),
        lang: z.string().default(""),
    })
    .default({ broaderPredicate: "", lang: "" });

const LocalDictionarySchema = z.object({
    table: z.string().default(""),
    idColumn: z.string().default(""),
    labelColumn: z.string().default(""),
});
export type LocalDictionary = z.infer<typeof LocalDictionarySchema>;

const defaultDataSource: DataSource = {
    type: "",
    connection: "_default",
    dbName: "",
    table_schema: "",
    local_dictionary: { table: "", idColumn: "", labelColumn: "" },
};

const dataSourceSchema = z
    .object({
        type: z.string().default(""),
        connection: z.string().default("_default"),
        dbName: z.string().default(""),
        table_schema: z.string().default(""),
        local_dictionary: LocalDictionarySchema.nullable(),
    })
    .default(defaultDataSource);

export const ServerSourceSchema = z.object({
    id: z.string().default(ulid()),
    name: z.string().default(""),
    prefix: z
        .string()
        .default("")
        .refine((val) => val.match(/^([a-z0-9][a-z0-9-]*){0,10}$/i), { message: "Can only contain alphanum and - chars" }),
    baseUri: z.string().url().optional().or(z.literal("")),
    _type: z.string().optional(),
    graphUri: z.string().url().optional().or(z.literal("")),
    sparql_server: SparqlServerSchema,
    controller: z.string().default("Sparql_OWL"),
    /* Left empty on a Sparql_OWL source, saveSource writes Sparql_OWL.defaultTopClassFilter at creation. */
    topClassFilter: z.string().default(""),
    schemaType: z.string().default("OWL"),
    dataSource: dataSourceSchema.nullable(),
    schema: z.unknown().nullable(),
    editable: z.boolean().default(false),
    color: z.string().default(""),
    isDraft: z.boolean().default(false),
    allowIndividuals: z.boolean().default(false),
    predicates: SourcePredicatesSchema,
    group: z.string().default(""),
    owner: z.string().default(""),
    published: z.boolean().default(false),
    imports: z.array(z.string()).default([]),
    taxonomyPredicates: z.array(z.string()).default(["rdfs:subClassOf"]),
    accessControl: z.string().default(""),
    // written by the Version bot of Lineage, kept so editing the source does not unlink it
    gitRepository: z.object({ url: z.string() }).optional(),
});

const InputSourceSchemaBase = {
    id: z.string().default(ulid()),
    _type: z.string().optional(),
    graphUri: z.string().optional(),
    sparql_server: SparqlServerSchema,
    controller: z.string().optional(),
    topClassFilter: z.string().optional(),
    schemaType: z.string().optional(),
    dataSource: dataSourceSchema.nullable(),
    schema: z.unknown().nullable(),
    editable: z.boolean().optional(),
    color: z.string().default(""),
    isDraft: z.boolean().default(false),
    allowIndividuals: z.boolean().default(false),
    predicates: SourcePredicatesSchema,
    group: z
        .string()
        .nonempty({ message: "Required" })
        .min(3, { message: "3 chars min" })
        .refine((val) => val.match(/^[^/]/), { message: "Cannot start with /" }),
    owner: z.string().default(""),
    published: z.boolean().default(false),
    imports: z.array(z.string()).default([]),
    taxonomyPredicates: z.array(z.string()).default(["rdfs:subClassOf"]),
};

export const InputSourceSchema = z.object(InputSourceSchemaBase);

export const InputSourceSchemaCreate = z.object({
    ...InputSourceSchemaBase,
    name: z
        .string()
        .nonempty({ message: "Required" })
        .refine((val) => getElasticSearchIndexNameFromSourceName(val) !== "admin", { message: "Name can't be admin" })
        .refine((val) => sourceNameCompatibleWithElasticsearchIndexRegex.test(val), {
            message: "Name must contain 2 to 255 alphanum, - or _ chars, and start with an alphanum char",
        }),
});

export const sourceHelp = {
    name: "The source name must contain 2 to 255 alphanum, - or _ chars, start with an alphanum char, and be unique once lowercased",
    prefix: "Prefix used for the Base URI. Must contain lowercase alphanum chars and -",
    baseUri: "Base URI",
    graphUri: "Graph URI is mandatory when using the default SPARQL server",
    sparql_server: {
        url: "_default if using the default SPARQL server, else, the URL of the SPARQL server",
        method: "The HTTP method (GET or POST) used to request the SPARQL server. The default SPARQL server needs POST",
        headers: { key: "Name of HTTP header added to the SPARQL request", value: "Value of the HTTP header added to the SPARQL request" },
    },
    controller: "OWL uses subClassOf for taxonomy queries, SKOS uses narower and broader",
    topClassFilter: "SPARQL query used to get the top concepts",
    schemaType: "DEPRECATED, will be removed in future version",
    dataSource: "",
    schema: "",
    editable: "The source can be modified according to the user profile (read & write)",
    color: "",
    isDraft: "Mark the source as draft",
    allowIndividuals: "Allows user to create named individuals",
    predicates: "",
    group: "Group and subgroups (AAA/BBB) used to order the sources, none of them named like a source",
    imports: "List of imported sources",
    taxonomyPredicates: "List of properties used to draw the taxonomies of classes and named individuals in lineage actions",
    published: "The source will be visible by all user (with right permission to see it)",
    owner: "User that own the source. The user will have all right on the source.",
};

export const defaultSource = (id: string): ServerSource => {
    return ServerSourceSchema.parse({
        _type: "source",
        id: id,
        sparql_server: SparqlServerSchema.parse({ headers: {} }),
    });
};

export interface DataSource {
    type: string;
    connection: string;
    dbName: string;
    table_schema: string;
    local_dictionary: LocalDictionary | null;
}

interface CommonSource {
    id: string;
    graphUri: string;
    sparql_server: { url: string; method: string; headers: { key: string; value: string }[] };
    color: string;
    controller: string;
    topClassFilter: string;
}

interface SkosSpecificSource {
    editable: boolean;
    isDraft: boolean;
    predicates: { broaderPredicate: string; lang: string };
}

//Data modeling source.json could be better

export type Knowledge_GraphSource = CommonSource & DataSource;

export type SkosSource = CommonSource & SkosSpecificSource;

export type _Source = Knowledge_GraphSource | SkosSource;

export { getSources, getSourcesForUser, getIndices, getGraphs, getMe, defaultDataSource, getGraphSize };
