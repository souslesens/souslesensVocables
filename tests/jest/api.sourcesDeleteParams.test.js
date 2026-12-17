import { jest } from "@jest/globals";

/* express-openapi coerces query parameters before the handler runs: a `type: "boolean"`
 * parameter reaches the handler as a real boolean, so a `=== "true"` comparison never
 * matches and the flags silently stay off over HTTP. The declaration must stay `type:
 * "string"`, which the first test below pins down. The route modules are the only thing
 * loaded here: their model dependencies are stubbed to keep the test hermetic. */
const deleteUserSourceSpy = jest.fn(() => Promise.resolve(true));
jest.unstable_mockModule("../../model/sources.js", () => ({
    sourceModel: {
        deleteUserSource: deleteUserSourceSpy,
        getOwnedSources: jest.fn(() => Promise.resolve({})),
        getAllSources: jest.fn(() => Promise.resolve({})),
    },
}));
jest.unstable_mockModule("../../bin/user.js", () => ({ default: { getUser: jest.fn(async () => ({ user: "the-user" })) } }));

const { default: sourcesOperations } = await import("../../api/v1/paths/sources/{id}.js");
const { default: adminSourcesOperations } = await import("../../api/v1/paths/admin/sources/{id}.js");

describe("source deletion query flags", () => {
    const userRouteOperations = sourcesOperations();
    const adminRouteOperations = adminSourcesOperations();

    /* Both routes share the same model spy: without clearing it, the admin test below would
     * pass from the user test's call even if the admin route never forwarded anything. */
    beforeEach(() => {
        deleteUserSourceSpy.mockClear();
    });

    test("both DELETE routes declare deleteIndex and deleteGraph as string parameters", () => {
        for (const apiDoc of [userRouteOperations.DELETE.apiDoc, adminRouteOperations.DELETE.apiDoc]) {
            for (const flagName of ["deleteIndex", "deleteGraph"]) {
                const parameter = apiDoc.parameters.find((parameter) => parameter.name === flagName);
                expect(parameter).toMatchObject({ in: "query", type: "string", default: "false" });
            }
        }
    });

    test("DELETE /sources/{id} forwards ?deleteIndex=true and ?deleteGraph=true to deleteUserSource", async () => {
        const req = { params: { id: "MySource" }, query: { deleteIndex: "true", deleteGraph: "true" }, user: {} };
        const status = jest.fn(() => ({ json: jest.fn() }));
        await userRouteOperations.DELETE(req, { status }, jest.fn());
        expect(status).toHaveBeenCalledWith(200);
        expect(deleteUserSourceSpy).toHaveBeenCalledWith("the-user", "MySource", { deleteIndex: true, deleteGraph: true });
    });

    test("DELETE /admin/sources/{id} forwards ?deleteIndex=true and ?deleteGraph=true to deleteUserSource", async () => {
        const req = { params: { id: "MySource" }, query: { deleteIndex: "true", deleteGraph: "true" }, user: {} };
        const status = jest.fn(() => ({ json: jest.fn() }));
        await adminRouteOperations.DELETE(req, { status }, jest.fn());
        expect(status).toHaveBeenCalledWith(200);
        expect(deleteUserSourceSpy).toHaveBeenCalledWith("the-user", "MySource", { deleteIndex: true, deleteGraph: true });
    });
});
