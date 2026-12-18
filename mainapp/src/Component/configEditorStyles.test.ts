import { describe, expect, it } from "vitest";

import { configEditorTableContainerSx } from "./configEditorStyles";

describe("configEditorTableContainerSx", () => {
    it("matches the Sources table scroll style", () => {
        expect(configEditorTableContainerSx).toEqual({ maxHeight: "calc(100vh - 350px)", overflow: "auto" });
    });
});
