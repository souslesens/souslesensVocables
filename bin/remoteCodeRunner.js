import { register } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { AsyncLocalStorage } from "node:async_hooks";
import async from "async";
import httpProxy from "./httpProxy.js";
import UserRequestFiltering from "./userRequestFiltering.js";
import { describeExecutionError } from "./errorText.js";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Register custom loader to remap vocables paths
register("./remoteCodeRunnerLoader.js", import.meta.url);

// Per-call context stored here; replaces the old module-level globals.
// AsyncLocalStorage propagates through the async call chain of a single
// invocation without leaking into concurrent calls.
const callContextStorage = new AsyncLocalStorage();

// as in app_config.js
const apiUrl = "/api/v1";

// Global handler for unhandled rejections during module execution.
// callContextStorage lets us find the right callback even under concurrency.
process.on("unhandledRejection", (reason, _promise) => {
    console.error("[RemoteCodeRunner] Unhandled rejection caught:", reason);
    const context = callContextStorage.getStore();
    if (context && context.resolve) {
        const runError = reason instanceof Error ? reason : new Error(String(reason));
        context.resolve(runError, null);
        failOntologyModelLoads(runError);
    }
});

// A load that threw never ends: the next calls on its source would wait for it forever.
function failOntologyModelLoads(loadError) {
    if (globalThis.OntologyModels) {
        globalThis.OntologyModels.failLoadingSources(loadError);
    }
}

/**
 * Format an error for jQuery ajax error callback
 * @param {Error|string} err
 * @returns {object}
 */
function formatAjaxError(err) {
    return { responseText: err.toString ? err.toString() : String(err) };
}

// A catalog function decides its own LIMIT and never says which: some read `options.limit`, some
// carry `limit 10000` in the query text, some page in blocks and stop on `Config.queryLimit`. So the
// caller cannot know what bounded the answer it just received, and 10000 rows out of 100741 came
// back looking like the whole set. Every one of those caps is visible at the only point they all
// pass through, which is the query actually sent to the triple store, so it is measured here.
//
// Only the last query matters for the verdict. One query, one answer: a full last block is a cut.
// A paging loop: a full last block means the loop stopped on a ceiling rather than on the end of the
// data, and a partial one means it reached the end. The same test reads both.
const trailingLimitRegex = /\bLIMIT\s+(\d+)\s*(?:OFFSET\s+\d+\s*)?$/i;

/**
 * Record what one query to the triple store asked for and what it returned. Inert outside a call
 * that opened a record, so `runUserDataFunction` and any other caller are untouched.
 * @param {object|undefined} sparqlExecution - Record opened by `runVocablesFn`
 * @param {string} endpointUrl - Triple store the query went to
 * @param {string} query - Query as sent, after user filtering
 * @param {object} result - Parsed SPARQL response
 */
function recordSparqlExecution(sparqlExecution, endpointUrl, query, result) {
    if (!sparqlExecution) {
        return;
    }
    const bindings = result?.results?.bindings;
    if (!Array.isArray(bindings)) {
        return;
    }
    const limitMatch = query.trim().match(trailingLimitRegex);
    // The SPARQL layer carries its response format in the URL it posts to. Stripped here so this
    // endpoint is the same string /sparql/select probes, which is what makes the two share one cache
    // entry and answer with the same ceiling.
    const queryStringIndex = endpointUrl.indexOf("?");

    sparqlExecution.endpointUrl = queryStringIndex === -1 ? endpointUrl : endpointUrl.slice(0, queryStringIndex);
    sparqlExecution.queryCount += 1;
    sparqlExecution.lastLimit = limitMatch ? Number(limitMatch[1]) : null;
    sparqlExecution.lastRows = bindings.length;
    sparqlExecution.totalRows += bindings.length;
}

/**
 * Add authentication to params if using default SPARQL server
 * @param {string} sparqlUrl
 * @param {object} params
 */
function addSparqlAuth(sparqlUrl, params) {
    if (!globalThis.Config || !globalThis.Config.sparql_server) {
        return;
    }
    if (sparqlUrl.indexOf(globalThis.Config.sparql_server.url) === 0) {
        if (globalThis.Config.sparql_server.user) {
            params.auth = {
                user: globalThis.Config.sparql_server.user,
                pass: globalThis.Config.sparql_server.password,
                sendImmediately: false,
            };
        }
    }
}

/**
 * Handle SPARQL POST request through httpProxy
 * @param {object} data
 * @param {function} success
 * @param {function} error
 */
function handleSparqlPost(data, success, error) {
    const body = typeof data.body === "string" ? JSON.parse(data.body) : data.body || {};
    const sparqlUrl = data.url;
    const headers = body.headers || {};
    const params = body.params || {};

    addSparqlAuth(sparqlUrl, params);

    const context = callContextStorage.getStore();
    const userContext = context && context.userContext;

    const executeQuery = function (filteredQuery) {
        params.query = filteredQuery;
        httpProxy.post(sparqlUrl, headers, params, function (err, result) {
            if (err) {
                if (error) error(formatAjaxError(err));
            } else {
                recordSparqlExecution(context && context.sparqlExecution, sparqlUrl, filteredQuery, result);
                if (success) success(result, "success", {});
            }
        });
    };

    if (userContext && userContext.user && userContext.userSources) {
        UserRequestFiltering.filterSparqlRequest(params.query, userContext.userSources, userContext.user, function (parsingError, filteredQuery) {
            if (parsingError) {
                if (error) error({ responseText: "SPARQL filtering error: " + parsingError });
                return;
            }
            executeQuery(filteredQuery);
        });
    } else {
        executeQuery(params.query);
    }
}

/**
 * Handle GET request through httpProxy
 * @param {object} data
 * @param {function} success
 * @param {function} error
 */
function handleGetRequest(data, success, error) {
    const getUrl = data.url;
    const getOptions = typeof data.options === "string" ? JSON.parse(data.options) : data.options || {};

    httpProxy.get(getUrl, getOptions, function (err, result) {
        if (err) {
            if (error) error(formatAjaxError(err));
        } else {
            if (success) success(result, "success", {});
        }
    });
}

// Mock browser globals for frontend modules running in Node.js
if (typeof globalThis.window === "undefined") {
    globalThis.window = globalThis;
    globalThis.self = globalThis;
    globalThis.document = {
        getElementById: () => null,
        createElement: () => ({}),
        querySelector: () => null,
        querySelectorAll: () => [],
    };

    // jQuery mock with ajax support that routes to backend code directly (only for sparqlProxy calls)
    const jQueryMock = function (_selector) {
        return { remove: () => {}, html: () => {}, css: () => {}, on: () => {}, off: () => {}, prop: () => {}, attr: () => {}, width: () => {} };
    };

    // $.ajax implementation that calls backend code directly (only for sparqlProxy calls)
    jQueryMock.ajax = function (options) {
        const { url, data, success, error } = options;

        if (url && url.includes("/sparqlProxy")) {
            try {
                if (data.POST) {
                    handleSparqlPost(data, success, error);
                } else {
                    handleGetRequest(data, success, error);
                }
            } catch (e) {
                console.error("[$.ajax] Error:", e);
                if (error) error({ responseText: e.message });
            }
        } else if (url && url.startsWith(apiUrl + "/ontologyModels") && options.type === "GET") {
            // no cache here: Config already keeps the models as long as the server runs
            if (error) error({ status: 404, responseText: "No ontology model cached in server context" });
        } else if (url === apiUrl + "/ontologyModels" && options.type === "POST") {
            if (success) success("done", "success", {});
        } else {
            console.warn("[$.ajax] Unhandled URL:", url);
            if (error) error({ responseText: "Unhandled ajax URL in server context: " + url });
        }
    };

    globalThis.$ = jQueryMock;
    globalThis.UI = { message: (msg) => console.log("[UI]", msg) };
    globalThis.alert = (msg) => console.log("[alert]", msg);
    globalThis.vis = {
        DataSet: class {
            constructor(items) {
                this.itemsById = new Map();
                this.add(items || []);
            }
            add(items) {
                items.forEach((item) => this.itemsById.set(item.id, item));
            }
            get() {
                return Array.from(this.itemsById.values());
            }
            getIds() {
                return Array.from(this.itemsById.keys());
            }
        },
    };
    globalThis.MainController = { errorAlert: (err) => console.error("[MainController]", err) };
    globalThis.Sparql_common = { getLabelFromURI: (uri) => uri };
}

// Load Config lazily
// Simplification of index.html load of configuration and sources/profiles
let configLoaded = false;
async function loadConfig() {
    if (configLoaded) return;

    // Load mainConfig
    const { mainConfigModel } = await import("../model/mainConfig.js");
    globalThis.Config = await mainConfigModel.getConfig();
    globalThis.Config.apiUrl = apiUrl;

    // Load sources
    const { sourceModel } = await import("../model/sources.js");
    const allSources = await sourceModel.getAllSources();
    // Apply _default sparql_server like frontend does
    for (const source in allSources) {
        if (allSources[source].sparql_server && allSources[source].sparql_server.url === "_default") {
            allSources[source].sparql_server.url = globalThis.Config.sparql_server.url;
        }
    }
    globalThis.Config.sources = allSources;

    // Load profiles
    const { profileModel } = await import("../model/profiles.js");
    globalThis.Config.profiles = await profileModel.getAllProfiles();

    // Mirror frontend app_config.js: basicVocabularies is the static set of RDF/OWL/SKOS vocabs;
    // ontologiesVocabularyModels starts as a copy and is expanded with all source graphUris.
    // sparql_common.js reads Config.basicVocabularies directly, so both must be set.
    const basicVocabularies = {
        rdf: { graphUri: "https://www.w3.org/1999/02/22-rdf-syntax-ns" },
        rdfs: { graphUri: "https://www.w3.org/2000/01/rdf-schema" },
        owl: { graphUri: "https://www.w3.org/2002/07/owl" },
        "iof-av": { graphUri: "https://spec.industrialontologies.org/ontology/core/meta/AnnotationVocabulary/" },
        skos: { graphUri: "http://www.w3.org/2004/02/skos/core/" },
        dcterms: { graphUri: "http://purl.org/dc/terms/" },
        dc: { graphUri: "http://purl.org/dc/elements/1.1/" },
    };
    globalThis.Config.basicVocabularies = basicVocabularies;
    globalThis.Config.ontologiesVocabularyModels = JSON.parse(JSON.stringify(basicVocabularies));

    // SPARQL builders default their `LIMIT` to `Config.queryLimit` (set by app_config.js in the
    // browser). Without it, queries end with the literal `limit undefined` → Virtuoso syntax error.
    globalThis.Config.queryLimit = globalThis.Config.queryLimit || 10000;

    // Add sources with graphUri to ontologiesVocabularyModels
    for (const sourceName in allSources) {
        if (allSources[sourceName].graphUri) {
            globalThis.Config.ontologiesVocabularyModels[sourceName] = {
                graphUri: allSources[sourceName].graphUri,
            };
        }
    }

    // read by Lineage_whiteboard.drawModel, for the display only
    globalThis.Config.Lineage = { showSourceNodesInGraph: false, logicalOperatorsMap: {} };
    globalThis.Config.topLevelOntologies = {};

    // Set default source
    globalThis.Config._defaultSource = {
        graphUri: null,
        sparql_server: { url: "_default" },
        imports: [],
        controller: "Sparql_OWL",
        topClassFilter: "",
        schemaType: "OWL",
    };
    globalThis.Config.sources["_defaultSource"] = globalThis.Config._defaultSource;

    // Resolve each source's `controller` (a module-name string from sources.json, e.g.
    // "Sparql_OWL") into the actual controller module object. In the browser, mainController.js
    // does this at init; here we replicate it so Sparql_generic delegation works headless —
    // it calls `Config.sources[src].controller.getNodeChildren(...)`, which throws if the
    // controller is still a string.
    const controllerModules = {};
    for (const controllerModuleName of ["Sparql_OWL", "Sparql_SKOS"]) {
        const importedController = await import(VOCABLES_MODULE_PATHS[controllerModuleName]);
        controllerModules[controllerModuleName] = importedController.default || globalThis[controllerModuleName];
    }
    for (const sourceName in globalThis.Config.sources) {
        const controllerName = globalThis.Config.sources[sourceName].controller;
        if (typeof controllerName === "string" && controllerModules[controllerName]) {
            globalThis.Config.sources[sourceName].controllerName = controllerName;
            globalThis.Config.sources[sourceName].controller = controllerModules[controllerName];
        }
    }

    // Lineage_whiteboard reads it as a global, without importing it
    await import(pathToFileURL(path.join(projectRoot, "public/vocables/modules/graph/visjsUtil.js")).href);
    // no screen here: the whiteboard keeps its data, without a vis.js network
    const whiteboardGraph = globalThis.Lineage_whiteboard.lineageVisjsGraph;
    whiteboardGraph.network = { getSelectedNodes: () => [], selectNodes: () => {}, getPositions: () => ({}), focus: () => {} };
    globalThis.Lineage_whiteboard.drawNewGraph = function (visjsData) {
        whiteboardGraph.data = { nodes: new globalThis.vis.DataSet(visjsData.nodes), edges: new globalThis.vis.DataSet(visjsData.edges) };
    };

    configLoaded = true;
}

// async from npm.
// The frontend SPARQL builders use the async v2 style for `whilst`/`until`/`doWhilst`/`doUntil`,
// where the test is a *synchronous* function returning a boolean. async v3 (what we run here)
// changed the test to async-style (it must call a callback), so a v2 sync test never resolves and
// the loop hangs forever. Wrap those four so a sync-returning test keeps working headless.
function withSyncTest(originalLoop, testIsFirstArg) {
    return function (...loopArgs) {
        const testIndex = testIsFirstArg ? 0 : 1;
        const originalTest = loopArgs[testIndex];
        loopArgs[testIndex] = function (...testArgs) {
            // async v3 always passes the test callback as the last argument; any preceding args
            // are the iteratee results (doWhilst/doUntil), which the v2 sync test expects directly.
            const testCallback = testArgs[testArgs.length - 1];
            const testInputs = testArgs.slice(0, -1);
            let keepGoing;
            try {
                keepGoing = originalTest(...testInputs);
            } catch (testError) {
                return testCallback(testError);
            }
            return testCallback(null, keepGoing);
        };
        return originalLoop.apply(async, loopArgs);
    };
}

const asyncCompat = Object.assign(Object.create(async), {
    whilst: withSyncTest(async.whilst, true),
    until: withSyncTest(async.until, true),
    doWhilst: withSyncTest(async.doWhilst, false),
    doUntil: withSyncTest(async.doUntil, false),
});
globalThis.async = asyncCompat;

// Mapping from public module name to its absolute file URL.
// Must be file:// URLs, not relative paths — bare specifiers like "public/..."
// are treated as npm package names by Node's default resolver.
const VOCABLES_MODULE_PATHS = {
    Sparql_OWL: pathToFileURL(path.join(projectRoot, "public/vocables/modules/sparqlProxies/sparql_OWL.js")).href,
    Sparql_SKOS: pathToFileURL(path.join(projectRoot, "public/vocables/modules/sparqlProxies/sparql_SKOS.js")).href,
    Sparql_generic: pathToFileURL(path.join(projectRoot, "public/vocables/modules/sparqlProxies/sparql_generic.js")).href,
    OntologyModels: pathToFileURL(path.join(projectRoot, "public/vocables/modules/shared/ontologyModels.js")).href,
    AxiomExtractor: pathToFileURL(path.join(projectRoot, "public/vocables/modules/tools/axioms/axiomExtractor.js")).href,
    Lineage_whiteboard: pathToFileURL(path.join(projectRoot, "public/vocables/modules/tools/lineage/lineage_whiteboard.js")).href,
};

const RemoteCodeRunner = {
    /**
     * Execute a user data function with optional user context for request filtering.
     * @param {object} userData - The user data containing modulePath and params
     * @param {object} userContext - Optional user context with user and userSources for SPARQL filtering
     * @param {function} callback - Callback function (err, result)
     */
    runUserDataFunction: function (userData, userContext, callback) {
        // Handle optional userContext parameter (backward compatibility)
        if (typeof userContext === "function") {
            callback = userContext;
            userContext = null;
        }

        const modulePath = userData.data_content.modulePath;
        const resolvedPath = path.resolve(projectRoot, modulePath).replace(/\\/g, "/");

        const projectRootFwd = projectRoot.replace(/\\/g, "/");
        const trustedPluginsDirs = [projectRootFwd + "/plugins", path.dirname(projectRoot).replace(/\\/g, "/") + "/plugins"];

        const pathParts = resolvedPath.split("/");
        const pluginsIdx = pathParts.lastIndexOf("plugins");
        const actualPluginsDir = pluginsIdx !== -1 ? pathParts.slice(0, pluginsIdx + 1).join("/") : null;

        if (!actualPluginsDir || !trustedPluginsDirs.includes(actualPluginsDir) || pluginsIdx >= pathParts.length - 2) {
            return callback(new Error("Access denied: module path must be within the project's plugins/<PluginName>/ directory"));
        }

        const pluginName = pathParts[pluginsIdx + 1];

        const userGroups = (userContext && userContext.user && userContext.user.user && userContext.user.user.groups) || [];
        const userTools = (userContext && userContext.tools) || [];
        const hasAccess = userGroups.includes("admin") || userTools.some((t) => t.type === "plugin" && t.name.toLowerCase() === pluginName.toLowerCase());

        if (!hasAccess) {
            return callback(new Error(`Access denied: user does not have rights on plugin '${pluginName}'`));
        }

        const params = userData.data_content.params || {};

        let callbackCalled = false;
        const safeCallback = (err, result) => {
            if (callbackCalled) return;
            callbackCalled = true;
            callback(err, result);
        };

        callContextStorage.run({ userContext, resolve: safeCallback }, () => {
            // Load Config then the user module
            loadConfig()
                .then(() => import(userData.data_content.modulePath))
                .then((mod) => {
                    try {
                        const maybePromise = mod.run(params, function (err, result) {
                            safeCallback(err, result);
                        });
                        // If run() returns a Promise, catch any rejection
                        if (maybePromise && typeof maybePromise.then === "function") {
                            maybePromise.catch((e) => safeCallback(e));
                        }
                    } catch (e) {
                        safeCallback(e);
                    }
                })
                .catch((e) => safeCallback(e));
        });
    },

    /**
     * Execute a vocables SPARQL function by name, bypassing the plugins-only restriction.
     * The function is looked up on the module's default export (the IIFE self object).
     * User context is propagated via AsyncLocalStorage for concurrent-safe SPARQL filtering.
     * @param {object} request - { moduleName, functionName, args, activeSource }, activeSource: source of the empty whiteboard a Lineage function runs on
     * @param {object} userContext - { user, userSources } for SPARQL access filtering
     * @param {function} callback - Error-first callback (err, result, sparqlExecution)
     */
    runVocablesFn: function (request, userContext, callback) {
        const { moduleName, functionName, args = [], activeSource } = request;

        const modulePath = VOCABLES_MODULE_PATHS[moduleName];
        if (!modulePath) {
            return callback(new Error(`Unknown vocables module: ${moduleName}. Allowed: ${Object.keys(VOCABLES_MODULE_PATHS).join(", ")}`));
        }

        // What the function's own queries turn out to have asked the triple store for. Handed back as
        // a third argument so a caller that ignores it keeps the signature it already had.
        const sparqlExecution = { endpointUrl: null, queryCount: 0, lastLimit: null, lastRows: null, totalRows: 0 };

        let callbackCalled = false;
        const safeCallback = (err, result) => {
            if (callbackCalled) return;
            callbackCalled = true;
            callback(err, result, sparqlExecution);
        };

        callContextStorage.run({ userContext, resolve: safeCallback, sparqlExecution: sparqlExecution }, () => {
            loadConfig()
                .then(() => import(modulePath))
                .then((mod) => {
                    const moduleExport = mod.default || globalThis[moduleName];
                    if (!moduleExport) {
                        return safeCallback(new Error(`Module ${moduleName} did not export a default value`));
                    }

                    const targetFn = moduleExport[functionName];
                    if (typeof targetFn !== "function") {
                        return safeCallback(new Error(`${moduleName}.${functionName} is not a function`));
                    }

                    try {
                        if (activeSource) {
                            globalThis.Lineage_sources.activeSource = activeSource;
                            globalThis.Lineage_whiteboard.initWhiteBoard(true);
                        }
                        targetFn(...args, safeCallback);
                    } catch (e) {
                        safeCallback(e);
                        failOntologyModelLoads(e);
                    }
                })
                .catch((e) => safeCallback(e));
        });
    },
};

// a source added or changed in sources.json after the first call, as loadConfig would have read it: the runner reads the file once
function setRunnerSource(sourceName, sourceConfig) {
    if (!configLoaded) {
        return;
    }
    const runnerSource = structuredClone(sourceConfig);
    if (runnerSource.sparql_server && runnerSource.sparql_server.url === "_default") {
        runnerSource.sparql_server.url = globalThis.Config.sparql_server.url;
    }
    const sourceWithSameController = Object.values(globalThis.Config.sources).find((loadedSource) => loadedSource.controllerName === sourceConfig.controller);
    if (sourceWithSameController) {
        runnerSource.controllerName = sourceConfig.controller;
        runnerSource.controller = sourceWithSameController.controller;
    }
    globalThis.Config.sources[sourceName] = runnerSource;
    if (runnerSource.graphUri) {
        globalThis.Config.ontologiesVocabularyModels[sourceName] = { graphUri: runnerSource.graphUri };
    }
}

// runVocablesFn as a promise, for the server code written with await
function callVocablesFunction(moduleName, functionName, args, userContext) {
    return new Promise(function (resolve, reject) {
        RemoteCodeRunner.runVocablesFn({ moduleName, functionName, args }, userContext, function (error, result) {
            if (error) {
                const runError = new Error(moduleName + "." + functionName + ": " + describeExecutionError(error));
                return reject(runError);
            }
            resolve(result);
        });
    });
}

export { callVocablesFunction, setRunnerSource };
export default RemoteCodeRunner;
