import fs from "fs";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { jest } from "@jest/globals";

import { createTracker, MockClient } from "knex-mock-client";
import knex from "knex";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const mockKnexConnection = knex({ client: MockClient, dialect: "pg" });

jest.unstable_mockModule("../../model/utils.js", () => ({
    cleanupConnection: jest.fn(),
    getKnexConnection: jest.fn(() => mockKnexConnection),
    convertType: jest.fn((value) => value),
    chunk: jest.fn((list, size) => [list]),
    redoIfFailure: jest.fn(),
    redoIfFailureCallback: jest.fn(),
    sleep: jest.fn(),
    RDF_FORMATS_MIMETYPES: {},
}));

/* The external resources a source deletion may drop are stubbed: what matters here is which
 * calls deleteUserSource makes, in which order, and what happens to sources.json when one
 * of them fails. */
const deleteIndicesMock = jest.fn();
const deleteGraphMock = jest.fn();
const resetGraphMock = jest.fn();
jest.unstable_mockModule("../../model/index.js", () => ({ indexModel: { deleteIndices: deleteIndicesMock } }));
jest.unstable_mockModule("../../model/rdfData.js", () => ({ rdfDataModel: { deleteGraph: deleteGraphMock } }));
jest.unstable_mockModule("../../model/tripleQuota.js", () => ({ tripleQuotaModel: { resetGraph: resetGraphMock } }));

const { cleanupConnection, getKnexConnection } = await import("../../model/utils.js");
const { ProfileModel } = await import("../../model/profiles.js");
const { SourceModel } = await import("../../model/sources.js");
const { ToolModel } = await import("../../model/tools.js");

const TOOL_MODEL = new ToolModel(path.join(__dirname, "../data/plugins"));
const PROFILE_MODEL = new ProfileModel(TOOL_MODEL, path.join(__dirname, "../data/config/profiles.json"));

describe("SourceModel", () => {
    let dbProfiles;
    let sourceModel;
    let sourcesFromFiles;
    let tracker;

    beforeAll(async () => {
        sourceModel = new SourceModel(PROFILE_MODEL, path.join(__dirname, "../data", "config", "sources.json"));
        sourcesFromFiles = await fs.promises.readFile(path.join(__dirname, "../data", "config", "sources.json")).then((data) => JSON.parse(data.toString()));

        tracker = createTracker(mockKnexConnection);

        dbProfiles = JSON.parse(fs.readFileSync(path.join(__dirname, "../data", "config", "profiles.json")));
    });

    afterEach(() => {
        tracker.reset();
    });

    test("Can create instance", async () => {
        new SourceModel(PROFILE_MODEL, path.join(__dirname, "data", "config", "sources.json"));
    });

    test("Can get all sources with readwrite access if user is admin", async () => {
        const admin = {
            login: "admin",
        };
        const sources = await sourceModel.getUserSources(admin);
        const expectedResult = Object.fromEntries(
            Object.entries(sourcesFromFiles).map(([id, source]) => {
                source.accessControl = "readwrite";
                return [id, source];
            }),
        );
        expect(sources).toStrictEqual(expectedResult);
    });

    test("User in all_forbidden profile can't get any sources", async () => {
        tracker.on.select("profiles_list").response(dbProfiles);

        const jdoe = {
            login: "jdoe",
            groups: ["all_forbidden"],
        };
        const sources = await sourceModel.getUserSources(jdoe);
        expect(sources).toStrictEqual({});
    });

    test("User in read_folder_1 profile can get 2 sources", async () => {
        tracker.on.select("profiles_list").response(dbProfiles);

        const jdoe = {
            login: "jdoe",
            groups: ["read_folder_1"],
        };
        const sources = await sourceModel.getUserSources(jdoe);
        const expectedResult = Object.fromEntries(
            Object.entries(sourcesFromFiles).filter(([id, source]) => {
                if (["SOURCE_1", "SOURCE_2"].includes(id)) {
                    source.accessControl = "read";
                    return [id, source];
                }
            }),
        );
        expect(sources).toStrictEqual(expectedResult);
    });

    test("get one user sources", async () => {
        tracker.on.select("profiles_list").response(dbProfiles);
        const user = { login: "admin", groups: [] };
        const source = await sourceModel.getOneUserSource(user, "SOURCE_2");
        expect(source.name).toStrictEqual("SOURCE_2");
    });

    test("get unknow user sources", async () => {
        tracker.on.select("profiles_list").response(dbProfiles);
        const user = { login: "doe", groups: [] };
        const source = await sourceModel.getOneUserSource(user, "SOURCE_2");
        expect(source === undefined).toBe(true);
    });

    test("A source marked not editable stays read even when the profile grants readwrite", async () => {
        tracker.on.select("profiles_list").response(dbProfiles);

        const jdoe = {
            login: "jdoe",
            groups: ["readwrite_folder_1"],
        };
        const sources = await sourceModel.getUserSources(jdoe);
        expect(sources["SOURCE_1"].accessControl).toStrictEqual("readwrite");
        expect(sources["SOURCE_2"].accessControl).toStrictEqual("read");
    });

    test("canWrite follows the access control of the source", async () => {
        tracker.on.select("profiles_list").response(dbProfiles);

        const jdoe = {
            login: "jdoe",
            groups: ["readwrite_folder_1"],
        };
        expect(await sourceModel.canWrite(jdoe, { name: "SOURCE_1" })).toBe(true);
        expect(await sourceModel.canWrite(jdoe, { name: "SOURCE_2" })).toBe(false);
        expect(await sourceModel.canWrite(jdoe, { name: "SOURCE_3" })).toBe(false);
        expect(await sourceModel.canWrite(jdoe, { graphUri: "http://data.exemple.org/source_1" })).toBe(true);
        expect(await sourceModel.canWrite(jdoe, { graphUri: "http://data.exemple.org/source_2" })).toBe(false);
        expect(await sourceModel.canWrite(jdoe, { graphUri: "http://data.exemple.org/unknown" })).toBe(false);
    });

    test("canWrite lets an administrator write anywhere, read-only sources included", async () => {
        const admin = { login: "someone", groups: ["admin"] };
        expect(await sourceModel.canWrite(admin, { name: "SOURCE_2" })).toBe(true);
        expect(await sourceModel.canWrite(admin, { graphUri: "http://data.exemple.org/source_2" })).toBe(true);
        expect(await sourceModel.canWrite(admin, { graphUri: "http://data.exemple.org/unknown" })).toBe(true);
    });

    describe("owner rights: update, deletion", () => {
        const sourceOwner = { login: "jdoe", groups: ["owners"] };
        let ownerSourcesPath;
        let ownerSourceModel;

        beforeEach(async () => {
            const privateSource = { ...sourcesFromFiles["SOURCE_3"], name: "SOURCE_4", id: "SOURCE_4", group: "PRIVATE/jdoe", owner: "jdoe", published: false };
            const ownerSources = { ...sourcesFromFiles, SOURCE_4: privateSource };
            const temporaryDirectory = await fs.promises.mkdtemp(path.join(os.tmpdir(), "sources-"));
            ownerSourcesPath = path.join(temporaryDirectory, "sources.json");
            await fs.promises.writeFile(ownerSourcesPath, JSON.stringify(ownerSources));
            ownerSourceModel = new SourceModel(PROFILE_MODEL, ownerSourcesPath);
        });

        test("a non owner can neither update nor delete a source", async () => {
            const hijackedSource = { ...sourcesFromFiles["SOURCE_3"], owner: "jdoe" };
            await expect(ownerSourceModel.updateUserSource(sourceOwner, hijackedSource)).rejects.toMatchObject({ status: 403 });
            await expect(ownerSourceModel.deleteUserSource(sourceOwner, "SOURCE_3")).rejects.toMatchObject({ status: 403 });
            const writtenSources = JSON.parse(await fs.promises.readFile(ownerSourcesPath, "utf8"));
            expect(writtenSources["SOURCE_3"]).toStrictEqual(sourcesFromFiles["SOURCE_3"]);
        });

        test("an owner update keeps the stored access fields and applies the others", async () => {
            const storedSource = { ...sourcesFromFiles["SOURCE_3"], name: "SOURCE_4", id: "SOURCE_4", group: "PRIVATE/jdoe", owner: "jdoe", published: false };
            const updatedSource = {
                ...storedSource,
                owner: "someone",
                published: true,
                group: "FOLDER_2/SUBFOLDER_1",
                editable: !storedSource.editable,
                graphUri: "http://other.org/",
                imports: ["SOURCE_1"],
            };
            expect(await ownerSourceModel.updateUserSource(sourceOwner, updatedSource)).toBe(true);
            const writtenSources = JSON.parse(await fs.promises.readFile(ownerSourcesPath, "utf8"));
            expect(writtenSources["SOURCE_4"]).toStrictEqual({ ...storedSource, graphUri: "http://other.org/", imports: ["SOURCE_1"] });
        });

        test("an owner cannot move its source onto a graph another source declares", async () => {
            const storedSource = { ...sourcesFromFiles["SOURCE_3"], name: "SOURCE_4", id: "SOURCE_4", group: "PRIVATE/jdoe", owner: "jdoe", published: false };
            const updatedSource = { ...storedSource, graphUri: sourcesFromFiles["SOURCE_1"].graphUri };
            await expect(ownerSourceModel.updateUserSource(sourceOwner, updatedSource)).rejects.toMatchObject({ status: 409 });
        });

        test("a non admin cannot create a source on a graph another source declares, an admin can", async () => {
            const newSource = { ...sourcesFromFiles["SOURCE_1"], name: "SOURCE_5", id: "SOURCE_5", owner: "jdoe" };
            await expect(ownerSourceModel.addUserSource(sourceOwner, newSource)).rejects.toMatchObject({ status: 409 });
            await ownerSourceModel.addUserSource(sourceOwner, { ...newSource, graphUri: "http://free.org/" });
            await ownerSourceModel.addUserSource({ login: "admin" }, { ...newSource, name: "SOURCE_6", id: "SOURCE_6" });
            const writtenSources = JSON.parse(await fs.promises.readFile(ownerSourcesPath, "utf8"));
            expect(writtenSources["SOURCE_5"].graphUri).toStrictEqual("http://free.org/");
            expect(writtenSources["SOURCE_6"].graphUri).toStrictEqual(sourcesFromFiles["SOURCE_1"].graphUri);
        });

        test("a non admin creates a personal unpublished source in its userSources group, an admin keeps its descriptor", async () => {
            const newSource = { ...sourcesFromFiles["SOURCE_1"], name: "SOURCE_5", id: "SOURCE_5", graphUri: "http://free.org/", owner: "someone", published: true };
            await ownerSourceModel.addUserSource(sourceOwner, newSource);
            await ownerSourceModel.addUserSource({ login: "admin" }, { ...newSource, name: "SOURCE_6", id: "SOURCE_6", graphUri: "http://free-too.org/" });
            const writtenSources = JSON.parse(await fs.promises.readFile(ownerSourcesPath, "utf8"));
            expect(writtenSources["SOURCE_5"]).toMatchObject({ owner: "jdoe", published: false, group: "userSources/jdoe" });
            expect(writtenSources["SOURCE_6"]).toMatchObject({ owner: "someone", published: true, group: sourcesFromFiles["SOURCE_1"].group });
        });

        test("an update cannot overwrite another source through the id field", async () => {
            const redirectedSource = { ...sourcesFromFiles["SOURCE_3"], name: "SOURCE_4", id: "SOURCE_3" };
            await expect(ownerSourceModel.updateUserSource(sourceOwner, redirectedSource)).rejects.toMatchObject({ status: 403 });
        });

        test("an owner can delete its source, an admin any source", async () => {
            expect(await ownerSourceModel.deleteUserSource(sourceOwner, "SOURCE_4")).toBe(true);
            expect(await ownerSourceModel.deleteUserSource({ login: "admin" }, "SOURCE_3")).toBe(true);
            const writtenSources = JSON.parse(await fs.promises.readFile(ownerSourcesPath, "utf8"));
            expect(Object.keys(writtenSources)).toStrictEqual(["SOURCE_1", "SOURCE_2"]);
        });
    });

    describe("deleteUserSource with external resources", () => {
        const sourceOwner = { login: "jdoe", groups: ["owners"] };
        const mixedCaseSource = { name: "MixedCase_Source", id: "01MIXED", graphUri: "http://data.exemple.org/mixed_case", owner: "jdoe" };
        const otherSource = { name: "Other_Key", id: "01OTHER", graphUri: "http://data.exemple.org/other_key", owner: "jdoe" };
        let externalSourcesPath;
        let externalSourceModel;

        beforeEach(async () => {
            deleteIndicesMock.mockReset();
            deleteIndicesMock.mockResolvedValue(undefined);
            deleteGraphMock.mockReset();
            deleteGraphMock.mockResolvedValue(undefined);
            resetGraphMock.mockReset();
            resetGraphMock.mockResolvedValue(undefined);
            const temporaryDirectory = await fs.promises.mkdtemp(path.join(os.tmpdir(), "sources-"));
            externalSourcesPath = path.join(temporaryDirectory, "sources.json");
            await fs.promises.writeFile(externalSourcesPath, JSON.stringify({ MixedCase_Source: mixedCaseSource, Other_Key: otherSource }));
            externalSourceModel = new SourceModel(PROFILE_MODEL, externalSourcesPath);
        });

        const readStoredSources = async () => JSON.parse(await fs.promises.readFile(externalSourcesPath, "utf8"));

        test("without options, no external resource is touched", async () => {
            expect(await externalSourceModel.deleteUserSource(sourceOwner, "MixedCase_Source")).toBe(true);
            expect(deleteIndicesMock).not.toHaveBeenCalled();
            expect(deleteGraphMock).not.toHaveBeenCalled();
            expect(Object.keys(await readStoredSources())).toStrictEqual(["Other_Key"]);
        });

        test("deleteIndex drops the index named after the lowercased source key", async () => {
            expect(await externalSourceModel.deleteUserSource(sourceOwner, "MixedCase_Source", { deleteIndex: true })).toBe(true);
            expect(deleteIndicesMock).toHaveBeenCalledWith(["mixedcase_source"]);
            expect(deleteGraphMock).not.toHaveBeenCalled();
            expect(Object.keys(await readStoredSources())).toStrictEqual(["Other_Key"]);
        });

        test("deleteIndex resolves the source through its id field", async () => {
            expect(await externalSourceModel.deleteUserSource(sourceOwner, "01OTHER", { deleteIndex: true })).toBe(true);
            expect(deleteIndicesMock).toHaveBeenCalledWith(["other_key"]);
            expect(Object.keys(await readStoredSources())).toStrictEqual(["MixedCase_Source"]);
        });

        test("deleteGraph drops the graph and resets the quota shares recorded against it", async () => {
            expect(await externalSourceModel.deleteUserSource(sourceOwner, "MixedCase_Source", { deleteGraph: true })).toBe(true);
            expect(deleteGraphMock).toHaveBeenCalledWith("http://data.exemple.org/mixed_case");
            expect(resetGraphMock).toHaveBeenCalledWith("http://data.exemple.org/mixed_case");
            expect(deleteIndicesMock).not.toHaveBeenCalled();
            expect(Object.keys(await readStoredSources())).toStrictEqual(["Other_Key"]);
        });

        test("both options drop the graph then the index, then the descriptor", async () => {
            expect(await externalSourceModel.deleteUserSource(sourceOwner, "MixedCase_Source", { deleteIndex: true, deleteGraph: true })).toBe(true);
            expect(deleteIndicesMock).toHaveBeenCalledWith(["mixedcase_source"]);
            expect(deleteGraphMock).toHaveBeenCalledWith("http://data.exemple.org/mixed_case");
            expect(resetGraphMock).toHaveBeenCalledWith("http://data.exemple.org/mixed_case");
            expect(deleteGraphMock.mock.invocationCallOrder[0]).toBeLessThan(deleteIndicesMock.mock.invocationCallOrder[0]);
            expect(Object.keys(await readStoredSources())).toStrictEqual(["Other_Key"]);
        });

        test("an Elasticsearch 404 is tolerated and the descriptor is removed", async () => {
            deleteIndicesMock.mockRejectedValue(Object.assign(new Error("index_not_found_exception"), { meta: { statusCode: 404 } }));
            expect(await externalSourceModel.deleteUserSource(sourceOwner, "MixedCase_Source", { deleteIndex: true })).toBe(true);
            expect(Object.keys(await readStoredSources())).toStrictEqual(["Other_Key"]);
        });

        test("an Elasticsearch failure other than 404 leaves the descriptor in place", async () => {
            deleteIndicesMock.mockRejectedValue(Object.assign(new Error("elasticsearch unavailable"), { meta: { statusCode: 503 } }));
            await expect(externalSourceModel.deleteUserSource(sourceOwner, "MixedCase_Source", { deleteIndex: true })).rejects.toThrow("elasticsearch unavailable");
            expect((await readStoredSources())["MixedCase_Source"]).toStrictEqual(mixedCaseSource);
        });

        test("a graph deletion failure leaves the descriptor in place", async () => {
            deleteGraphMock.mockRejectedValue(new Error("triplestore down"));
            await expect(externalSourceModel.deleteUserSource(sourceOwner, "MixedCase_Source", { deleteGraph: true })).rejects.toThrow("triplestore down");
            expect(resetGraphMock).not.toHaveBeenCalled();
            expect((await readStoredSources())["MixedCase_Source"]).toStrictEqual(mixedCaseSource);
        });

        test("a caller without rights or an unknown source drops nothing", async () => {
            const stranger = { login: "someone", groups: [] };
            await expect(externalSourceModel.deleteUserSource(stranger, "MixedCase_Source", { deleteIndex: true, deleteGraph: true })).rejects.toMatchObject({ status: 403 });
            expect(await externalSourceModel.deleteUserSource(sourceOwner, "Does_Not_Exist", { deleteIndex: true, deleteGraph: true })).toBe(false);
            expect(deleteIndicesMock).not.toHaveBeenCalled();
            expect(deleteGraphMock).not.toHaveBeenCalled();
            expect(Object.keys(await readStoredSources())).toStrictEqual(["MixedCase_Source", "Other_Key"]);
        });
    });

    test("get owned user sources", async () => {
        tracker.on.select("profiles_list").response(dbProfiles);
        const user = { login: "admin", groups: [] };
        const sources = await sourceModel.getOwnedSources(user);
        expect(Object.entries(sources).length).toStrictEqual(3);
        Object.entries(sources).map(([_, src]) => {
            expect(src.owner).toStrictEqual(user.login);
        });
    });

    test("one OntoCreator upload source is left out of the source quota, not two", async () => {
        const regularSource = { graphUri: "http://example.org/regular/" };
        const firstUploadSource = { graphUri: "http://temporary.graphUri.firstabc12345/" };
        const secondUploadSource = { graphUri: "http://temporary.graphUri.secondabc12345/" };

        expect(sourceModel.countSourcesAgainstQuota({ regular: regularSource })).toBe(1);
        expect(sourceModel.countSourcesAgainstQuota({ regular: regularSource, first: firstUploadSource })).toBe(1);
        expect(sourceModel.countSourcesAgainstQuota({ regular: regularSource, first: firstUploadSource, second: secondUploadSource })).toBe(2);
    });
});
