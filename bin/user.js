import { config } from "../model/config.js";
import { userModel } from "../model/users.js";
import { profileModel, defaultQuotaLimits } from "../model/profiles.js";
import { sourceModel } from "../model/sources.js";

const user = {
    getUser: async (reqUser) => {
        let result = {};
        const logged = reqUser ? true : false;
        const auth =
            config.auth == "keycloak"
                ? {
                      realm: config.keycloak.realm,
                      clientID: config.keycloak.clientID,
                      authServerURL: config.keycloak.authServerURL,
                  }
                : {};

        if (config.auth === "disabled") {
            const [_name, adminUser] = await userModel.findUserAccount("admin");
            if (adminUser === undefined) {
                throw Error("Admin user not found in database. Ensure ensureAdminUserExists() was called at startup.");
            }
            const adminLimits = await user.resolveUserLimits(adminUser);
            const adminToken = adminUser.token || (await userModel.generateUserToken(adminUser.login));
            result = {
                logged: true,
                user: {
                    id: adminUser.id,
                    login: adminUser.login,
                    groups: adminUser.groups,
                    token: adminToken,
                },
                authSource: "disabled",
                ...adminLimits,
                auth: {},
            };
        } else if (logged) {
            const [_name, findUser] = await userModel.findUserAccount(reqUser.login);
            if (findUser === undefined) {
                throw Error("could not find logged user " + reqUser);
            }
            const userLimits = await user.resolveUserLimits(findUser);
            // accounts created before tokens existed, or emptied by an update before updateUserAccount kept them
            const userToken = findUser.token || (await userModel.generateUserToken(findUser.login));
            result = {
                logged: true,
                user: { id: findUser.id, login: findUser.login, groups: findUser.groups, token: userToken },
                authSource: config.auth,
                ...userLimits,
                auth: auth,
            };
        } else {
            result = {
                logged: false,
                user: {},
                authSource: config.auth,
                auth: auth,
            };
        }

        return result;
    },
    /**
     * The limits live on the profiles only. An administrator is exempt from every one
     * of them, whatever their profiles set. For anyone else, a limit left undefined by
     * every profile of the user falls back to the hard-coded default below: unrestricted
     * for the two source limits, forbidden (0) for the three triple/user-data limits.
     *
     * `??` and never `||`: 0 is a cap that forbids, not a missing value.
     *
     * @param {UserAccount} userAccount - the user account read from the database
     * @returns {Promise<{ allowSourceCreation: boolean, maxNumberCreatedSource: number|undefined, maxWritableTriplesPerUser: number|undefined, maxUploadTriplesPerUser: number|undefined, maxUserDataRecordsPerUser: number|undefined }>}
     */
    resolveUserLimits: async (userAccount) => {
        const profileLimits = await profileModel.getLimitsForUser(userAccount);
        const isAdmin = userAccount.login === "admin" || (userAccount.groups || []).includes("admin");

        return {
            allowSourceCreation: isAdmin ? true : (profileLimits.allowSourceCreation ?? defaultQuotaLimits.allowSourceCreation),
            maxNumberCreatedSource: isAdmin ? undefined : (profileLimits.maxNumberCreatedSource ?? defaultQuotaLimits.maxNumberCreatedSource),
            maxWritableTriplesPerUser: isAdmin ? undefined : (profileLimits.maxWritableTriplesPerUser ?? defaultQuotaLimits.maxWritableTriplesPerUser),
            maxUploadTriplesPerUser: isAdmin ? undefined : (profileLimits.maxUploadTriplesPerUser ?? defaultQuotaLimits.maxUploadTriplesPerUser),
            maxUserDataRecordsPerUser: isAdmin ? undefined : (profileLimits.maxUserDataRecordsPerUser ?? defaultQuotaLimits.maxUserDataRecordsPerUser),
        };
    },
    getProfiles: async (reqUser) => {
        const currentUser = await user.getUser(reqUser);
        return currentUser.user.groups !== undefined ? currentUser.user.groups : [];
    },
};

// the source config of the user, or the HTTP error to answer
async function findUserSource(req, sourceName) {
    const userInfo = await user.getUser(req.user);
    const userSources = await sourceModel.getUserSources(userInfo.user);
    if (!userSources[sourceName]) {
        return { status: 404, error: sourceName + " not found" };
    }
    return { userInfo: userInfo, userSources: userSources, sourceConfig: userSources[sourceName] };
}

export default user;
export { findUserSource };
