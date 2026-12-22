import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { findSourceOntology, getNewRunTimestamp, getValidatedSource } from "../../../../bin/ontologyFromDb/ontology/ontologyRuns.js";
import { ontologyModelId, ontologyReasoningEffort } from "../../../../bin/ontologyFromDb/ontology/ontologyAnswer.js";
import { modelMaxOutputTokens, jsonBlockRegex, createMessage, getCutAnswerError, getAnswerText } from "../../../../bin/AI/llm/modelAnswer.js";
import { getMappingInputs, checkMappingAnswer } from "../../../../bin/ontologyFromDb/mappings/mappingInputs.js";
import { getMappingName, listSourceMappings, saveMappingVersion, deleteMappingVersion, getMappingStatement } from "../../../../bin/ontologyFromDb/mappings/mappingRuns.js";
import { readMappingModelerFile, writeMappingModelerFile } from "../../../../bin/mappingModelerFile.js";

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const mappingPromptPath = join(currentDirectory, "../../../../bin/ontologyFromDb/prompts/mapping_building_from_ontology.md");
// the page is told what the model writes at most once a second
const writingProgressIntervalMs = 1000;

// a file written before any version counts as edited
async function activateMappingVersion(source, mappingName, mapping, databaseFolder, mappingVersions) {
    const mappingModelerFile = await readMappingModelerFile(source);
    let keptMappingName = null;
    if (mappingModelerFile) {
        const activeMappingName = mappingModelerFile.options?.config?.mappingVersion;
        const activeMappingVersion = mappingVersions.find((mappingVersion) => mappingVersion.mappingName == activeMappingName);
        const isEditedInMappingModeler = !activeMappingVersion || getMappingStatement(mappingModelerFile) != getMappingStatement(activeMappingVersion.savedMapping.mapping);
        if (isEditedInMappingModeler) {
            keptMappingName = getMappingName(source, getNewRunTimestamp());
            await saveMappingVersion(databaseFolder, keptMappingName, {
                source: source,
                kind: "mappingModeler",
                basedOn: activeMappingName ?? null,
                tboxSource: activeMappingVersion?.savedMapping.tboxSource ?? null,
                createdAt: new Date().toISOString(),
                mapping: mappingModelerFile,
            });
        }
    }
    await writeMappingModelerFile(source, mappingName, mapping);
    return keptMappingName;
}

export default function () {
    let operations = {
        GET,
        POST,
        PUT,
        DELETE,
    };

    async function GET(req, res, _next) {
        try {
            const found = await findSourceOntology(req, req.query.source);
            if (found.error) {
                return res.status(found.status).json({ error: found.error });
            }
            const mappingVersions = await listSourceMappings(req.query.source);
            // one version, its document drawing it; the answer and the conversation stay on the server
            if (req.query.mappingName) {
                const mappingVersion = mappingVersions.find((sourceMapping) => sourceMapping.mappingName == req.query.mappingName);
                if (!mappingVersion) {
                    return res.status(404).json({ error: "no mapping version " + req.query.mappingName + " for " + req.query.source });
                }
                const { answer: _answer, revision, ...mappingDetails } = mappingVersion.savedMapping;
                if (revision) {
                    const { conversation: _conversation, ...revisionDetails } = revision;
                    mappingDetails.revision = revisionDetails;
                }
                return res.status(200).json({ mappingName: mappingVersion.mappingName, ...mappingDetails });
            }
            const mappingModelerFile = await readMappingModelerFile(req.query.source);
            const activeMappingName = mappingModelerFile?.options?.config?.mappingVersion ?? null;
            const activeMappingVersion = mappingVersions.find((mappingVersion) => mappingVersion.mappingName == activeMappingName);
            const versionDescriptions = mappingVersions.map(function (mappingVersion) {
                const savedMapping = mappingVersion.savedMapping;
                const notAllowedRelationChecks = (savedMapping.relationChecks || []).filter((relationCheck) => relationCheck.status == "notAllowed");
                return {
                    mappingName: mappingVersion.mappingName,
                    kind: savedMapping.kind,
                    createdAt: savedMapping.createdAt,
                    tboxSource: savedMapping.tboxSource ?? null,
                    model: savedMapping.model ?? null,
                    totalSeconds: savedMapping.totalSeconds ?? null,
                    basedOn: savedMapping.basedOn ?? null,
                    summary: savedMapping.revision?.summary ?? null,
                    problemCount: (savedMapping.problems || []).length,
                    warningCount: (savedMapping.rangeWarnings || []).length,
                    notAllowedRelationCount: notAllowedRelationChecks.length,
                    hasMapping: Boolean(savedMapping.mapping),
                    isActive: mappingVersion.mappingName == activeMappingName,
                };
            });
            const validatedRun = getValidatedSource(req.query.source, found.run) ? found.run : null;
            res.status(200).json({
                mappings: versionDescriptions,
                validatedSchemaFileName: validatedRun?.savedRun?.schemaFile?.fileName ?? null,
                activeMappingName: activeMappingName,
                hasMappingModelerFile: Boolean(mappingModelerFile),
                isEditedInMappingModeler:
                    Boolean(mappingModelerFile) && (!activeMappingVersion || getMappingStatement(mappingModelerFile) != getMappingStatement(activeMappingVersion.savedMapping.mapping)),
            });
        } catch (error) {
            console.error(error);
            res.status(500).json({ error: error.message });
        }
    }

    async function POST(req, res, _next) {
        const requestStart = Date.now();
        const isProgressStreamed = !req.body.promptOnly;
        function sendProgress(progressEvent) {
            // the page that started the generation may be closed: the generation goes on and is saved all the same
            if (!isProgressStreamed || res.destroyed || res.writableEnded) {
                return;
            }
            if (!res.headersSent) {
                res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
                res.flushHeaders();
            }
            progressEvent.elapsedSeconds = Math.round((Date.now() - requestStart) / 1000);
            res.write(JSON.stringify(progressEvent) + "\n");
        }
        const stepSeconds = {};
        function endStep(stepName, stepStart, stepDetails) {
            stepSeconds[stepName] = Math.round((Date.now() - stepStart) / 1000);
            sendProgress({ type: "stepEnd", step: stepName, seconds: stepSeconds[stepName], ...stepDetails });
        }
        try {
            const source = req.body.source;
            const inputs = await getMappingInputs(req, source, req.body.databaseId);
            if (inputs.error) {
                return res.status(inputs.status).json({ error: inputs.error });
            }
            const prompt =
                readFileSync(mappingPromptPath, "utf8") +
                "\n\n# Inputs\n\nSource: " +
                source +
                "\nValidated ontology: " +
                inputs.tboxSource +
                ", namespace of its terms " +
                inputs.termNamespace +
                "\nInstance namespace: " +
                inputs.instanceNamespace +
                "\n\n## Validated ontology\n" +
                inputs.validatedModel.text +
                "\n\n## Database\n\n" +
                inputs.databaseText +
                "\n## Overlaps measured between candidate columns\n\nshared distinct values between left and right, with the distinct values of each\n\n" +
                JSON.stringify(inputs.validatedRun.savedRun.measuredOverlaps || []) +
                "\n";
            if (req.body.promptOnly) {
                return res.status(200).json({ prompt: prompt, promptCharacters: prompt.length });
            }

            const usage = { input_tokens: 0, output_tokens: 0 };
            let completion = null;
            let failure = null;
            const mappingStart = Date.now();
            // what the model wrote before a failure is paid all the same: it is saved as the answer of the version
            let writtenText = "";
            if (!req.body.answer) {
                sendProgress({ type: "stepStart", step: "mapping", model: ontologyModelId, reasoningEffort: ontologyReasoningEffort, promptCharacters: prompt.length });
                let lastWritingProgress = 0;
                try {
                    completion = await createMessage(
                        {
                            messages: [{ role: "user", content: prompt }],
                            maxTokens: modelMaxOutputTokens,
                            model: ontologyModelId,
                            reasoningEffort: ontologyReasoningEffort,
                            onTextDelta: function (textDelta) {
                                writtenText += textDelta;
                                if (Date.now() - lastWritingProgress >= writingProgressIntervalMs) {
                                    lastWritingProgress = Date.now();
                                    sendProgress({ type: "writing", writtenCharacters: writtenText.length });
                                }
                            },
                        },
                        usage,
                    );
                } catch (llmError) {
                    failure = llmError.message;
                }
            }
            endStep("mapping", mappingStart, { usage: usage, failure: failure });

            const answerText = req.body.answer || getAnswerText(completion) || writtenText;
            const answerMatch = answerText.match(jsonBlockRegex);
            let answerError = getCutAnswerError(completion, answerText);
            let mappingAnswer = null;
            if (!answerError && !answerMatch && !failure) {
                answerError = "the answer holds no JSON block";
            }
            if (answerMatch) {
                try {
                    mappingAnswer = JSON.parse(answerMatch[1]);
                } catch (parseError) {
                    answerError = "the JSON of the answer could not be read: " + parseError.message;
                }
            }

            let mappingDocument = null;
            let rangeWarnings = [];
            let relationChecks = null;
            let relationCheckError = null;
            if (mappingAnswer) {
                const checksStart = Date.now();
                sendProgress({ type: "stepStart", step: "mappingChecks" });
                ({ mappingDocument, rangeWarnings, relationChecks, relationCheckError } = await checkMappingAnswer(mappingAnswer, inputs, source));
                const notAllowedRelations = (relationChecks || []).filter((relationCheck) => relationCheck.status == "notAllowed");
                endStep("mappingChecks", checksStart, {
                    problemCount: mappingDocument.problems.length,
                    warningCount: rangeWarnings.length,
                    notAllowedCount: notAllowedRelations.length,
                    checkedRelationCount: relationChecks ? relationChecks.length : 0,
                    error: relationCheckError,
                });
            }

            // every generation is kept, a failed one included: a paid answer is never lost
            const mappingName = getMappingName(source, getNewRunTimestamp());
            const savedMapping = {
                source: source,
                kind: "generation",
                tboxSource: inputs.tboxSource,
                ontologyRunName: inputs.validatedRun.runName,
                database: inputs.database.database,
                databaseId: inputs.database.id,
                model: completion?.model ?? null,
                reasoningEffort: completion ? ontologyReasoningEffort : null,
                stopReason: completion?.stop_reason ?? null,
                failure: failure,
                usage: usage,
                createdAt: new Date().toISOString(),
                totalSeconds: Math.round((Date.now() - requestStart) / 1000),
                stepSeconds: stepSeconds,
                answerError: answerError,
                problems: mappingDocument?.problems ?? null,
                rangeWarnings: rangeWarnings,
                relationChecks: relationChecks,
                relationCheckError: relationCheckError,
                report: mappingAnswer?.report ?? null,
                candidates: mappingAnswer?.candidates ?? null,
                mapping: mappingDocument?.mapping ?? null,
                answer: answerText,
            };
            // MappingModeler opens a version once the ontologist validates it (PUT)
            await saveMappingVersion(inputs.validatedRun.database, mappingName, savedMapping);
            sendProgress({
                type: "result",
                mappingName: mappingName,
                failure: failure,
                answerError: answerError,
                problems: savedMapping.problems,
                rangeWarnings: rangeWarnings,
                relationChecks: relationChecks,
                relationCheckError: relationCheckError,
                usage: usage,
                totalSeconds: Math.round((Date.now() - requestStart) / 1000),
            });
            res.end();
        } catch (error) {
            console.error("ontologyFromDb/mappings route error:", error);
            if (!res.headersSent) {
                return res.status(error.status || 500).json({ error: error.message });
            }
            sendProgress({ type: "error", error: error.message });
            res.end();
        }
    }

    async function PUT(req, res, _next) {
        try {
            const found = await findSourceOntology(req, req.body.source);
            if (found.error) {
                return res.status(found.status).json({ error: found.error });
            }
            const mappingVersions = await listSourceMappings(req.body.source);
            const mappingVersion = mappingVersions.find((sourceMapping) => sourceMapping.mappingName == req.body.mappingName);
            if (!mappingVersion) {
                return res.status(404).json({ error: "no mapping version " + req.body.mappingName + " for " + req.body.source });
            }
            if (!mappingVersion.savedMapping.mapping) {
                return res.status(409).json({ error: mappingVersion.mappingName + " has no mapping: its generation failed" });
            }
            // a problem names a table, a column or a term the inputs do not hold: MappingModeler would build a broken graph
            const problems = mappingVersion.savedMapping.problems || [];
            if (problems.length > 0) {
                return res.status(409).json({ error: mappingVersion.mappingName + " has " + problems.length + " problems: revise it before validating it" });
            }
            // its classes and properties were checked against that ontology only
            const validatedTboxSource = getValidatedSource(req.body.source, found.run);
            if (mappingVersion.savedMapping.tboxSource != validatedTboxSource) {
                const mappedTboxSource = mappingVersion.savedMapping.tboxSource ?? "an unknown ontology version";
                const staleMappingError = mappingVersion.mappingName + " maps " + mappedTboxSource + ", not the validated " + validatedTboxSource + ": generate or revise a mapping of it";
                return res.status(409).json({ error: staleMappingError });
            }
            const keptMappingName = await activateMappingVersion(req.body.source, mappingVersion.mappingName, mappingVersion.savedMapping.mapping, mappingVersion.databaseFolder, mappingVersions);
            res.status(200).json({ activeMappingName: mappingVersion.mappingName, keptMappingName: keptMappingName });
        } catch (error) {
            console.error(error);
            res.status(500).json({ error: error.message });
        }
    }

    async function DELETE(req, res, _next) {
        try {
            const found = await findSourceOntology(req, req.query.source);
            if (found.error) {
                return res.status(found.status).json({ error: found.error });
            }
            const mappingVersions = await listSourceMappings(req.query.source);
            const mappingVersion = mappingVersions.find((sourceMapping) => sourceMapping.mappingName == req.query.mappingName);
            if (!mappingVersion) {
                return res.status(404).json({ error: "no mapping version " + req.query.mappingName + " for " + req.query.source });
            }
            const mappingModelerFile = await readMappingModelerFile(req.query.source);
            if (mappingModelerFile?.options?.config?.mappingVersion == mappingVersion.mappingName) {
                return res.status(409).json({ error: mappingVersion.mappingName + " is the mapping MappingModeler opens: activate another one first" });
            }
            await deleteMappingVersion(mappingVersion.mappingPath);
            res.status(200).json({ deleted: mappingVersion.mappingName });
        } catch (error) {
            console.error(error);
            res.status(500).json({ error: error.message });
        }
    }

    const sourceParameter = { name: "source", in: "query", type: "string", required: true, description: "Source whose mappings are read." };

    GET.apiDoc = {
        security: [{ restrictAdmin: [] }],
        summary: "List the mapping versions of a source",
        description:
            "Lists the mapping versions saved under `data/semanticVirtualDB/<database>/mappings/`, newest first: generations, revisions, and MappingModeler files kept before " +
            "another version replaced them. The active version is the validated one, written to `data/graphs/mappings_<source>_ALL.json`, which MappingModeler opens.",
        operationId: "getOntologyFromDbMappings",
        parameters: [
            sourceParameter,
            { name: "mappingName", in: "query", type: "string", required: false, description: "A version to read, its MappingModeler document included, instead of the list." },
        ],
        responses: {
            200: {
                description:
                    "With mappingName: the saved version without its answer (mapping, problems, rangeWarnings, relationChecks, report, candidates...). Otherwise " +
                    "{ mappings: [{ mappingName, kind, createdAt, tboxSource, model, totalSeconds, basedOn, summary, problemCount, warningCount, notAllowedRelationCount, hasMapping, isActive }], " +
                    "activeMappingName, hasMappingModelerFile, isEditedInMappingModeler }",
            },
            404: { description: "The source is unknown to the user." },
        },
        tags: ["OntologyFromDb"],
    };

    POST.apiDoc = {
        security: [{ restrictQuota: [], restrictAdmin: [] }],
        summary: "Generate a mapping of a source from its validated version",
        description:
            "Builds the `bin/ontologyFromDb/prompts/mapping_building_from_ontology.md` prompt with the validated version the source imports, read from its graph (classes, axioms, properties and provenance annotations), the schema, samples and profiles " +
            "of the database it was built on and the measured overlaps, then calls the ontology model once. The answer is a compact JSON (resources, relations, candidates, report), terms as prefixed names, " +
            "that the route turns into the MappingModeler document. Tables, columns, classes and properties it names are checked against the schema and the validated version, " +
            "the ranges of its literals against the SQL types, and its relations with OntologyModels.getAllowedPropertiesBetweenNodes. The version is saved, MappingModeler " +
            "opens it once PUT validates it. NDJSON events: stepStart and stepEnd (mapping, mappingChecks), writing, result, error.",
        operationId: "postOntologyFromDbMappings",
        parameters: [
            {
                name: "body",
                in: "body",
                required: true,
                schema: {
                    type: "object",
                    required: ["source"],
                    properties: {
                        source: { type: "string", description: "Source whose validated version is mapped." },
                        databaseId: { type: "string", description: "Database to map a version built from a schema file. By default, the one of its last mapping." },
                        promptOnly: { type: "boolean", description: "Return the assembled prompt without calling the LLM." },
                        answer: { type: "string", description: "Answer of an earlier call to convert, check and save again, without calling the LLM." },
                    },
                },
            },
        ],
        responses: {
            200: { description: "promptOnly: { prompt, promptCharacters }. A generation: NDJSON events ending with a result event or an error event." },
            404: { description: "The source is unknown to the user." },
            409: { description: "The source imports no validated version, or its database is no longer configured." },
        },
        tags: ["OntologyFromDb"],
    };

    PUT.apiDoc = {
        security: [{ restrictAdmin: [] }],
        summary: "Validate a mapping version: MappingModeler opens it",
        description:
            "Writes the version to `data/graphs/mappings_<source>_ALL.json`, refused when its checks found problems or when it maps another ontology version than the validated one. A file edited in MappingModeler since the active version, " +
            "or written before any version, is saved first as a version of kind mappingModeler.",
        operationId: "putOntologyFromDbMappings",
        parameters: [
            {
                name: "body",
                in: "body",
                required: true,
                schema: { type: "object", required: ["source", "mappingName"], properties: { source: { type: "string" }, mappingName: { type: "string" } } },
            },
        ],
        responses: {
            200: { description: "{ activeMappingName, keptMappingName }: keptMappingName names the version the replaced file was saved as, or is null." },
            404: { description: "The source or the mapping version is unknown." },
            409: { description: "The version has no mapping, its checks found problems, or it maps another ontology version than the validated one." },
        },
        tags: ["OntologyFromDb"],
    };

    DELETE.apiDoc = {
        security: [{ restrictAdmin: [] }],
        summary: "Delete a mapping version",
        description: "Deletes the file of a mapping version. The active version is refused.",
        operationId: "deleteOntologyFromDbMappings",
        parameters: [sourceParameter, { name: "mappingName", in: "query", type: "string", required: true, description: "Mapping version name, as GET lists it." }],
        responses: {
            200: { description: "{ deleted }" },
            404: { description: "The source or the mapping version is unknown." },
            409: { description: "The version is the one MappingModeler opens." },
        },
        tags: ["OntologyFromDb"],
    };

    return operations;
}
