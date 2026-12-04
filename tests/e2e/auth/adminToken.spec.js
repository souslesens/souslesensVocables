// Ensure a bearer token gates the admin-only route `GET /api/v1/admin/databases`.
// Needs a server running the current code with auth "local" on SLS_PROOF_URL, and writes two
// throwaway accounts in the database of config/mainConfig.json, deleted at the end.
// When auth is "disabled", the synthetic admin would make the 403 assertion moot, so we skip.
//   PORT=3010 node ./bin/www
//   npx playwright test tests/e2e/auth/adminToken.spec.js

import { test, expect, request as playwrightRequest } from "@playwright/test";
import { randomBytes } from "crypto";
import { userModel } from "../../../model/users.js";
import { readMainConfig } from "../../../model/config.js";

const baseUrl = process.env.SLS_PROOF_URL || "http://localhost:3010";

const testAccounts = {
    admin: { login: "sls_e2e_admin", group: "admin", password: randomBytes(12).toString("hex") },
    nonAdmin: { login: "sls_e2e_nonadmin", group: "IDCPDatareader", password: randomBytes(12).toString("hex") },
};

const removeTestAccounts = async () => {
    for (const account of Object.values(testAccounts)) {
        await userModel.deleteUserAccount(account.login);
    }
};

test.afterAll(async () => {
    await removeTestAccounts();
});

test("a bearer token of an admin opens /admin/databases, a non-admin is denied, no header is 401", async () => {
    test.skip(readMainConfig().auth === "disabled", "auth disabled: synthetic admin would break the 403 assertion");

    await removeTestAccounts();
    for (const account of Object.values(testAccounts)) {
        await userModel.addUserAccount({ login: account.login, password: account.password, groups: [account.group], source: "database" });
    }
    const adminToken = await userModel.generateUserToken(testAccounts.admin.login);
    const nonAdminToken = await userModel.generateUserToken(testAccounts.nonAdmin.login);

    const expectedStatuses = [
        { label: "admin token", token: adminToken, expected: 200 },
        { label: "non-admin token", token: nonAdminToken, expected: 403 },
        { label: "no header", token: null, expected: 401 },
    ];

    for (const { label, token, expected } of expectedStatuses) {
        const client = await playwrightRequest.newContext({
            baseURL: baseUrl,
            extraHTTPHeaders: token ? { Authorization: `Bearer ${token}` } : {},
        });
        const response = await client.get("/api/v1/admin/databases");
        await client.dispose();
        expect(response.status(), `${label} on /api/v1/admin/databases`).toBe(expected);
    }
});
