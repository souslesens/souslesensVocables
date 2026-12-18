import { describe, expect, it } from "vitest";

import { sourceDeleteResourceDefaults } from "./DeleteDialog";

describe("sourceDeleteResourceDefaults", () => {
    it("checks both external resources by default", () => {
        expect(sourceDeleteResourceDefaults).toEqual({ deleteGraph: true, deleteIndex: true });
    });
});
