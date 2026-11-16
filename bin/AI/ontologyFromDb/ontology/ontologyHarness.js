import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { ontologyModelId, ontologyReasoningEffort, modelMaxOutputTokens, jsonBlockRegex, createMessage, getCutAnswerError, getAnswerText, toJsonBlock } from "./ontologyAnswer.js";
import { applyOperations } from "../revision/answerOperations.js";

// after the code checks, three critics score what no code can judge and the author corrects its ontology from their findings:
// the version the critics score best stays, with what is left for the ontologist to decide

const promptsDirectory = join(dirname(fileURLToPath(import.meta.url)), "../prompts");
// each has its prompt ontology_critic_<name>.md, holding its two families of criteria
const criticNames = ["classes", "relations", "properties"];
const maxCorrectionRounds = 3;
const maxFamilyScore = 10;
// left to the ontologist: the author is not asked to change it
const questionSeverity = "question";
// the brief, long and holding the output format of a generation, comes between the instructions of a call and its answer
const answerReminder = "\n\n# Answer\n\nAnswer now in the output format of your instructions, given before the brief: the format the building rules describe is not yours.";

function readPrompt(promptName) {
    return readFileSync(join(promptsDirectory, "ontology_" + promptName + ".md"), "utf8");
}

async function askModelJson(system, content, usage, abortSignal) {
    const completion = await createMessage(
        {
            system: system,
            messages: [{ role: "user", content: content + answerReminder }],
            maxTokens: modelMaxOutputTokens,
            model: ontologyModelId,
            reasoningEffort: ontologyReasoningEffort,
            abortSignal: abortSignal,
            // a streamed call is cut when it stays idle, not on the whole time a long answer takes
            onTextDelta: function () {},
        },
        usage,
    );
    const answerText = getAnswerText(completion);
    const cutAnswerError = getCutAnswerError(completion, answerText);
    if (cutAnswerError) {
        throw new Error(cutAnswerError);
    }
    const jsonMatch = answerText.match(jsonBlockRegex);
    if (!jsonMatch) {
        throw new Error("the answer holds no JSON block");
    }
    const answer = JSON.parse(jsonMatch[1]);
    if (answer === null || typeof answer != "object") {
        throw new Error("the JSON block of the answer holds no object");
    }
    return answer;
}

// a field a model wrote, read as the list of objects it should be
function toObjectList(answerField) {
    if (!Array.isArray(answerField)) {
        return [];
    }
    return answerField.filter((answerItem) => answerItem !== null && typeof answerItem == "object");
}

// null unless each score is an integer of the scale for a named family
function readScores(answer) {
    const scores = toObjectList(answer.scores);
    const scaleScores = scores.filter((familyScore) => typeof familyScore.family == "string" && Number.isInteger(familyScore.score) && familyScore.score >= 0 && familyScore.score <= maxFamilyScore);
    if (scores.length == 0 || scaleScores.length < scores.length) {
        return null;
    }
    return scores;
}

// null for an author that gave no score
function getMeanScore(scores) {
    if (scores.length == 0) {
        return null;
    }
    let scoreSum = 0;
    scores.forEach(function (familyScore) {
        scoreSum += familyScore.score;
    });
    return Math.round((scoreSum / scores.length) * 10) / 10;
}

// each finding with what the author answered to it, null before a correction answers it
function getAnsweredFindings(findings, decisions) {
    return findings.map(function (finding) {
        const findingDecision = decisions.find((decision) => decision.findingId == finding.id);
        return { ...finding, authorDecision: findingDecision?.decision ?? null, authorReason: findingDecision?.reason ?? null };
    });
}

// the three critics at once, all awaited: none is left running, its tokens uncounted, when another fails.
// previousReview: the review they gave of the version before, answeredFindings its findings with the answers of the author; null for a first review
async function reviewOntology(criticSystems, reviewedText, previousReview, answeredFindings, usage, abortSignal, askModel) {
    const criticOutcomes = await Promise.allSettled(
        criticNames.map(async function (criticName) {
            let reviewContent = reviewedText;
            if (previousReview) {
                const previousCriticReview = {
                    scores: previousReview.scoresByCritic[criticName],
                    findings: answeredFindings.filter((finding) => finding.critic == criticName),
                };
                reviewContent += "\n\n# Your previous review, with the answers of the author\n\n" + toJsonBlock(previousCriticReview);
            }
            const criticAnswer = await askModel(criticSystems[criticName], reviewContent, usage, abortSignal);
            const scores = readScores(criticAnswer);
            if (!scores) {
                throw new Error("the reviewer of the " + criticName + " gave no score from 0 to " + maxFamilyScore + " for each family");
            }
            if (previousReview) {
                // two reviews compare only when their means are made of the same families
                const scoredFamilies = scores.map((familyScore) => familyScore.family);
                const previousFamilies = previousReview.scoresByCritic[criticName].map((familyScore) => familyScore.family);
                if (scoredFamilies.length != previousFamilies.length || !scoredFamilies.every((scoredFamily) => previousFamilies.includes(scoredFamily))) {
                    throw new Error("the reviewer of the " + criticName + " did not score the families of its previous review");
                }
            }
            // the id the author answers a finding by
            const findings = toObjectList(criticAnswer.findings).map((finding, findingIndex) => ({ ...finding, id: criticName + "-" + (findingIndex + 1), critic: criticName }));
            return { scores: scores, findings: findings };
        }),
    );
    const failedOutcome = criticOutcomes.find((criticOutcome) => criticOutcome.status == "rejected");
    if (failedOutcome) {
        throw failedOutcome.reason;
    }
    const review = { scoresByCritic: {}, scores: [], findings: [], score: null };
    criticNames.forEach(function (criticName, criticIndex) {
        const criticReview = criticOutcomes[criticIndex].value;
        review.scoresByCritic[criticName] = criticReview.scores;
        review.scores.push(...criticReview.scores);
        review.findings.push(...criticReview.findings);
    });
    review.score = getMeanScore(review.scores);
    return review;
}

// brief: the prompt the ontology was generated with. codeProblems: what the code checks hold against ontologyAnswer.
// loadVersion(answer) replaces the draft with a version and answers { conversionError } when it cannot be written as Turtle, { graphError, codeProblems } otherwise.
// Answers the record the run file keeps; the draft is left on the best scored version
async function runHarness({ brief, ontologyAnswer, codeProblems, loadVersion, abortSignal, onProgress, askModel = askModelJson }) {
    const harness = { usage: { input_tokens: 0, output_tokens: 0 }, initialReview: null, rounds: [], review: null, error: null };
    function getReviewedText(reviewedAnswer) {
        return "# Brief\n\n" + brief + "\n\n# Ontology\n\n" + toJsonBlock(reviewedAnswer);
    }

    let bestVersion = null;
    let loadedAnswer = ontologyAnswer;
    try {
        const scale = readPrompt("review_scale");
        const criticSystems = {};
        criticNames.forEach(function (criticName) {
            criticSystems[criticName] = [readPrompt("critic"), scale, readPrompt("critic_" + criticName)].join("\n");
        });
        // the author scores itself on the criteria of the three critics
        const criticCriteria = criticNames.map((criticName) => readPrompt("critic_" + criticName));
        const authorScoring = [readPrompt("author_scoring"), scale, ...criticCriteria].join("\n");

        onProgress(0, "review");
        const generatedText = getReviewedText(ontologyAnswer);
        const [selfEvaluationOutcome, initialReviewOutcome] = await Promise.allSettled([
            askModel(readPrompt("self_evaluation") + "\n" + authorScoring, generatedText, harness.usage, abortSignal),
            reviewOntology(criticSystems, generatedText, null, null, harness.usage, abortSignal, askModel),
        ]);
        if (initialReviewOutcome.status == "rejected") {
            throw initialReviewOutcome.reason;
        }
        // the critics are the reference: an author that fails to score itself does not stop the review
        let selfEvaluation = {};
        if (selfEvaluationOutcome.status == "fulfilled") {
            selfEvaluation = selfEvaluationOutcome.value;
        } else {
            harness.error = "the author did not score its ontology: " + selfEvaluationOutcome.reason.message;
        }
        // decisions: the answers of the author to the findings of the review, once a correction was asked from it
        bestVersion = {
            answer: ontologyAnswer,
            codeProblems: codeProblems,
            review: initialReviewOutcome.value,
            selfScores: readScores(selfEvaluation) ?? [],
            hesitations: toObjectList(selfEvaluation.hesitations),
            decisions: [],
        };
        harness.initialReview = {
            score: bestVersion.review.score,
            selfScore: getMeanScore(bestVersion.selfScores),
            scores: bestVersion.review.scores,
            findings: bestVersion.review.findings,
        };

        for (let round = 1; round <= maxCorrectionRounds; round++) {
            const correctableFindings = bestVersion.review.findings.filter((finding) => finding.severity != questionSeverity);
            if (correctableFindings.length == 0) {
                break;
            }
            onProgress(round, "correction");
            let correctionContent =
                getReviewedText(bestVersion.answer) +
                "\n\n# Your own scores\n\n" +
                toJsonBlock(bestVersion.selfScores) +
                "\n\n# Scores and findings of the reviewers\n\n" +
                toJsonBlock({ scores: bestVersion.review.scores, findings: bestVersion.review.findings });
            if (bestVersion.codeProblems.length > 0) {
                correctionContent += "\n\n# Problems the code checks found on the ontology\n\n" + bestVersion.codeProblems.join("\n");
            }
            // a round that was not refused either ended the loop or left no reason
            const previousRound = harness.rounds[harness.rounds.length - 1];
            if (previousRound && previousRound.refusalReasons.length > 0) {
                correctionContent +=
                    "\n\n# Your previous correction was refused whole\n\n" + previousRound.refusalReasons.join("\n") + "\n\nIts operations:\n\n" + toJsonBlock(previousRound.operations);
            }
            const correction = await askModel(readPrompt("correction") + "\n" + authorScoring, correctionContent, harness.usage, abortSignal);
            const roundRecord = {
                round: round,
                decisions: toObjectList(correction.decisions),
                operations: toObjectList(correction.operations),
                refusalReasons: [],
                review: null,
                selfScore: null,
                isKept: false,
            };
            harness.rounds.push(roundRecord);
            bestVersion.decisions = roundRecord.decisions;
            // the author stands by its ontology: what is left is for the ontologist
            if (roundRecord.operations.length == 0) {
                break;
            }

            const { revisedAnswer, operationErrors } = applyOperations(bestVersion.answer, roundRecord.operations);
            if (correction.report !== null && typeof correction.report == "object" && Object.keys(correction.report).length > 0) {
                revisedAnswer.report = correction.report;
            }
            roundRecord.refusalReasons = operationErrors;
            let versionProblems = [];
            if (operationErrors.length == 0) {
                const loadedVersion = await loadVersion(revisedAnswer);
                if (loadedVersion.conversionError) {
                    roundRecord.refusalReasons = ["correction not turned into Turtle: " + loadedVersion.conversionError];
                } else {
                    loadedAnswer = revisedAnswer;
                    // the triple store failed, not the correction: nothing the author could fix
                    if (loadedVersion.graphError) {
                        throw new Error("corrected version not loaded in the draft: " + loadedVersion.graphError);
                    }
                    versionProblems = loadedVersion.codeProblems;
                    // as in the chatbot, a change is never kept with a problem it brings
                    roundRecord.refusalReasons = versionProblems.filter((versionProblem) => !bestVersion.codeProblems.includes(versionProblem));
                }
            }
            if (roundRecord.refusalReasons.length > 0) {
                continue;
            }

            onProgress(round, "review");
            const answeredFindings = getAnsweredFindings(bestVersion.review.findings, roundRecord.decisions);
            const versionReview = await reviewOntology(criticSystems, getReviewedText(revisedAnswer), bestVersion.review, answeredFindings, harness.usage, abortSignal, askModel);
            const versionSelfScores = readScores(correction) ?? [];
            roundRecord.review = { score: versionReview.score, scores: versionReview.scores, findings: versionReview.findings };
            roundRecord.selfScore = getMeanScore(versionSelfScores);
            if (versionReview.score <= bestVersion.review.score) {
                break;
            }
            roundRecord.isKept = true;
            bestVersion = {
                answer: revisedAnswer,
                codeProblems: versionProblems,
                review: versionReview,
                selfScores: versionSelfScores,
                hesitations: toObjectList(correction.hesitations),
                decisions: [],
            };
        }
    } catch (harnessError) {
        harness.error = harnessError.message;
    }

    if (!bestVersion) {
        return harness;
    }
    // a correction refused or scored lower is still in the draft
    if (loadedAnswer !== bestVersion.answer) {
        await loadVersion(bestVersion.answer);
    }
    const bestScores = bestVersion.review.scores.map(function (familyScore) {
        const selfFamilyScore = bestVersion.selfScores.find((selfScore) => selfScore.family == familyScore.family);
        return { ...familyScore, selfScore: selfFamilyScore?.score ?? null };
    });
    harness.review = {
        score: bestVersion.review.score,
        selfScore: getMeanScore(bestVersion.selfScores),
        scores: bestScores,
        // what the critics still hold against the version kept, with the answer of the author when it was asked to correct it
        openPoints: getAnsweredFindings(bestVersion.review.findings, bestVersion.decisions),
        hesitations: bestVersion.hesitations,
    };
    return harness;
}

export { maxCorrectionRounds, runHarness };
