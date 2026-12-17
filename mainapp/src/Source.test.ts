import { afterEach, describe, expect, it, vi } from "vitest";

import { buildDeleteSourceQuery, deleteSource, deleteUserSource, ServerSourceSchema } from "./Source";

describe("buildDeleteSourceQuery", () => {
    it("returns an empty query when no flag is given", () => {
        expect(buildDeleteSourceQuery({})).toBe("");
    });

    it("ignores explicitly disabled flags", () => {
        expect(buildDeleteSourceQuery({ deleteGraph: false, deleteIndex: false })).toBe("");
    });

    it("includes only enabled flags", () => {
        expect(buildDeleteSourceQuery({ deleteIndex: true })).toBe("?deleteIndex=true");
        expect(buildDeleteSourceQuery({ deleteGraph: true })).toBe("?deleteGraph=true");
        expect(buildDeleteSourceQuery({ deleteGraph: true, deleteIndex: true })).toBe("?deleteIndex=true&deleteGraph=true");
    });
});

describe("deleteUserSource", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("deletes the source on the user endpoint with the enabled flags in the query string", async () => {
        const fetchMock = vi.fn().mockResolvedValue({ json: () => Promise.resolve({ message: "deleted", resources: {} }), status: 200 });
        vi.stubGlobal("fetch", fetchMock);

        const result = await deleteUserSource("My Source", { deleteGraph: true });

        expect(fetchMock).toHaveBeenCalledWith("/api/v1/sources/My%20Source?deleteGraph=true", { method: "delete" });
        expect(result.status).toBe(200);
    });

    it("omits the query string when no flag is enabled", async () => {
        const fetchMock = vi.fn().mockResolvedValue({ json: () => Promise.resolve({ message: "deleted", resources: {} }), status: 200 });
        vi.stubGlobal("fetch", fetchMock);

        await deleteUserSource("MySource");

        expect(fetchMock).toHaveBeenCalledWith("/api/v1/sources/MySource", { method: "delete" });
    });
});

describe("deleteSource", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("deletes the source on the admin endpoint with the enabled flags in the query string", async () => {
        const fetchMock = vi.fn().mockResolvedValue({ json: () => Promise.resolve({ message: "deleted", resources: {} }), status: 200 });
        vi.stubGlobal("fetch", fetchMock);

        const result = await deleteSource(ServerSourceSchema.parse({ name: "MySource" }), { deleteIndex: true });

        expect(fetchMock).toHaveBeenCalledWith("/api/v1/admin/sources/MySource?deleteIndex=true", { method: "delete" });
        expect(result.status).toBe(200);
    });
});
