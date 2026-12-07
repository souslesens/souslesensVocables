import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { ontologyModelId, ontologyReasoningEffort, modelMaxOutputTokens, jsonBlockRegex, createMessage, getCutAnswerError, getAnswerText, toJsonBlock } from "./ontologyAnswer.js";
import { answerRules, loadCheckRule, checkAnswerRules } from "./ruleChecks.js";
import { applyOperations } from "../revision/answerOperations.js";

// a generated ontology is taken through tours of three stages. Code checks the building rules it can verify (ruleChecks.js) and a corrector
// fixes what they hold; three reviewers judge the other rules and the corrector answers their findings; a verifier then says whether the
// corrections damaged the coherence of the whole and sorts what is left open. The draft ends on the last version found coherent

const promptsDirectory = join(dirname(fileURLToPath(import.meta.url)), "../prompts");
// each has its prompt ontology_critic_<name>.md, holding its two families of criteria
const reviewerNames = ["classes", "relations", "properties"];
const maxTours = 3;
const maxScore = 10;
// left to the ontologist: the corrector is not asked to change it
const questionSeverity = "question";
const notFeasibleCategory = "notFeasible";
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

function getMeanScore(scores) {
    let scoreSum = 0;
    scores.forEach(function (familyScore) {
        scoreSum += familyScore.score;
    });
    return Math.round((scoreSum / scores.length) * 10) / 10;
}

function countViolationsByRule(violations) {
    const violationCountByRule = {};
    violations.forEach(function (violation) {
        violationCountByRule[violation.rule] = (violationCountByRule[violation.rule] ?? 0) + 1;
    });
    return violationCountByRule;
}

// the share of the rules checked by code that a version respects, out of maxScore
function getCodeScore(violations) {
    const brokenRules = new Set(violations.map((violation) => violation.rule));
    const checkedRuleCount = answerRules.length + 1;
    return Math.round(((checkedRuleCount - brokenRules.size) / checkedRuleCount) * maxScore * 10) / 10;
}

// each finding with the decision of the corrector and the category the verifier sorted it in, null when it got none
function getAnsweredFindings(findings, decisions, sortedItems) {
    return findings.map(function (finding) {
        const findingDecision = decisions.find((decision) => decision.findingId == finding.id);
        const sortedItem = sortedItems.find((verifierItem) => verifierItem.id == finding.id);
        return {
            ...finding,
            correctorDecision: findingDecision?.decision ?? null,
            correctorReason: findingDecision?.reason ?? null,
            category: sortedItem?.category ?? null,
            dependsOn: sortedItem?.dependsOn ?? null,
        };
    });
}

// the three reviewers at once, all awaited: none is left running, its tokens uncounted, when another fails.
// previousTour: the review of the tour before with its answered findings, null for a first review
async function reviewOntology(reviewerSystems, reviewContent, previousTour, usage, abortSignal, askModel) {
    const reviewerOutcomes = await Promise.allSettled(
        reviewerNames.map(async function (reviewerName) {
            let reviewerContent = reviewContent;
            if (previousTour) {
                const previousReview = {
                    scores: previousTour.review.scoresByReviewer[reviewerName],
                    findings: previousTour.answeredFindings.filter((finding) => finding.reviewer == reviewerName),
                };
                reviewerContent += "\n\n# Your previous review, with the answers of the corrector and of the verifier\n\n" + toJsonBlock(previousReview);
            }
            const reviewerAnswer = await askModel(reviewerSystems[reviewerName], reviewerContent, usage, abortSignal);
            const scores = toObjectList(reviewerAnswer.scores);
            const scaleScores = scores.filter((familyScore) => typeof familyScore.family == "string" && Number.isInteger(familyScore.score) && familyScore.score >= 0 && familyScore.score <= maxScore);
            if (scores.length == 0 || scaleScores.length < scores.length) {
                throw new Error("the reviewer of the " + reviewerName + " gave no score from 0 to " + maxScore + " for each family");
            }
            // the id the corrector answers a finding by
            const findings = toObjectList(reviewerAnswer.findings).map((finding, findingIndex) => ({ ...finding, id: reviewerName + "-" + (findingIndex + 1), reviewer: reviewerName }));
            return { scores: scores, findings: findings };
        }),
    );
    const failedOutcome = reviewerOutcomes.find((reviewerOutcome) => reviewerOutcome.status == "rejected");
    if (failedOutcome) {
        throw failedOutcome.reason;
    }
    const review = { scoresByReviewer: {}, scores: [], findings: [], score: null };
    reviewerNames.forEach(function (reviewerName, reviewerIndex) {
        const reviewerReview = reviewerOutcomes[reviewerIndex].value;
        review.scoresByReviewer[reviewerName] = reviewerReview.scores;
        review.scores.push(...reviewerReview.scores);
        review.findings.push(...reviewerReview.findings);
    });
    review.score = getMeanScore(review.scores);
    return review;
}

// brief: the prompt the ontology was generated with. codeProblems: what its load in the draft met. checkInputs: what checkAnswerRules reads.
// loadVersion(answer) replaces the draft with a version and answers { conversionError } when it cannot be written as Turtle, { graphError, restrictionCheckError, codeProblems } otherwise.
// Answers the record the run file keeps; the draft is left on the last version the verifier found coherent
async function runHarness({ brief, ontologyAnswer, codeProblems, checkInputs, loadVersion, abortSignal, onProgress, askModel = askModelJson }) {
    const harness = { usage: { input_tokens: 0, output_tokens: 0 }, tours: [], corrections: [], review: null, error: null };
    function getReviewedText(reviewedAnswer) {
        return "# Brief\n\n" + brief + "\n\n# Ontology\n\n" + toJsonBlock(reviewedAnswer);
    }
    // what code holds against a version: the rules checked on its answer, then what its load in the draft met
    function getViolations(versionAnswer, versionCodeProblems) {
        const ruleViolations = checkAnswerRules(versionAnswer, checkInputs);
        const loadViolations = versionCodeProblems.map((codeProblem) => ({ rule: loadCheckRule.rule, terms: [], text: codeProblem }));
        const violations = [...ruleViolations, ...loadViolations];
        return violations.map((violation, violationIndex) => ({ id: "code-" + (violationIndex + 1), ...violation }));
    }

    // a version is named by its answer: the doubts it holds are those of the corrections it went through, a correction undone taking its doubts with it
    const doubtsByAnswer = new Map([[ontologyAnswer, []]]);
    // the violations of the generated version are read below, where a failure is caught
    let currentVersion = { answer: ontologyAnswer, violations: [] };
    let coherentVersion = currentVersion;
    // the corrections made since coherentVersion, which the verifier weighs together
    let coherentCorrectionCount = 0;
    let loadedAnswer = ontologyAnswer;
    let lastReviewScore = null;

    // asks the corrector to answer the items of the sections, applies its operations and loads the result in the draft.
    // currentVersion changes only when the correction is not refused; answers the record of the correction
    async function correctVersion(tour, stage, itemSections) {
        let correctionContent = getReviewedText(currentVersion.answer);
        itemSections.forEach(function (itemSection) {
            correctionContent += "\n\n# " + itemSection.title + "\n\n" + toJsonBlock(itemSection.items);
        });
        const stageCorrections = harness.corrections.filter((stageCorrection) => stageCorrection.stage == stage);
        const previousCorrection = stageCorrections[stageCorrections.length - 1];
        if (previousCorrection && previousCorrection.refusalReasons.length > 0) {
            correctionContent +=
                "\n\n# The previous correction was refused whole\n\n" + previousCorrection.refusalReasons.join("\n") + "\n\nIts operations:\n\n" + toJsonBlock(previousCorrection.operations);
        }
        const correctionAnswer = await askModel(readPrompt("correction"), correctionContent, harness.usage, abortSignal);
        const correction = {
            tour: tour,
            stage: stage,
            decisions: toObjectList(correctionAnswer.decisions),
            operations: toObjectList(correctionAnswer.operations),
            doubts: toObjectList(correctionAnswer.doubts),
            refusalReasons: [],
            isApplied: false,
        };
        harness.corrections.push(correction);
        // the corrector changes nothing: its doubts are about the version as it stays
        if (correction.operations.length == 0) {
            doubtsByAnswer.get(currentVersion.answer).push(...correction.doubts);
            return correction;
        }
        const { revisedAnswer, operationErrors } = applyOperations(currentVersion.answer, correction.operations);
        if (operationErrors.length > 0) {
            correction.refusalReasons = operationErrors;
            return correction;
        }
        if (correctionAnswer.report !== null && typeof correctionAnswer.report == "object" && Object.keys(correctionAnswer.report).length > 0) {
            revisedAnswer.report = correctionAnswer.report;
        }
        const loadedVersion = await loadVersion(revisedAnswer);
        if (loadedVersion.conversionError) {
            correction.refusalReasons = ["correction not turned into Turtle: " + loadedVersion.conversionError];
            return correction;
        }
        loadedAnswer = revisedAnswer;
        // the triple store or the code runner failed, not the correction: nothing the corrector could fix
        const loadFailure = loadedVersion.graphError ?? loadedVersion.restrictionCheckError;
        if (loadFailure) {
            throw new Error("corrected version not loaded nor checked in the draft: " + loadFailure);
        }
        const versionViolations = getViolations(revisedAnswer, loadedVersion.codeProblems);
        const knownCountByRule = countViolationsByRule(currentVersion.violations);
        const versionCountByRule = countViolationsByRule(versionViolations);
        // a rename changes the text of the violations of a term, not how many of them a rule holds
        const increasedRules = Object.keys(versionCountByRule).filter((ruleName) => versionCountByRule[ruleName] > (knownCountByRule[ruleName] ?? 0));
        if (increasedRules.length > 0) {
            const increasedViolations = versionViolations.filter((violation) => increasedRules.includes(violation.rule));
            correction.refusalReasons = increasedViolations.map((violation) => violation.text);
            return correction;
        }
        correction.isApplied = true;
        doubtsByAnswer.set(revisedAnswer, [...doubtsByAnswer.get(currentVersion.answer), ...correction.doubts]);
        currentVersion = { answer: revisedAnswer, violations: versionViolations };
        return correction;
    }

    try {
        currentVersion.violations = getViolations(ontologyAnswer, codeProblems);
        const scale = readPrompt("review_scale");
        const reviewerSystems = {};
        reviewerNames.forEach(function (reviewerName) {
            reviewerSystems[reviewerName] = [readPrompt("critic"), scale, readPrompt("critic_" + reviewerName)].join("\n");
        });
        const checkedRules = [...answerRules, loadCheckRule];
        const checkedRuleLines = checkedRules.map((checkedRule) => "- " + checkedRule.description + " (sections " + checkedRule.sections.join(", ") + ")");

        let previousTour = null;
        let review = null;
        let reviewedAnswer = null;
        let codeAnsweredAnswer = null;
        for (let tour = 1; tour <= maxTours; tour++) {
            const tourRecord = { tour: tour, codeScore: null, review: null, verification: null };
            harness.tours.push(tourRecord);
            const tourStartAnswer = currentVersion.answer;

            onProgress(tour, "code checks");
            // violations the corrector already answered on this very version, without being refused, are not asked again
            if (currentVersion.violations.length > 0 && codeAnsweredAnswer !== currentVersion.answer) {
                const codeCorrection = await correctVersion(tour, "code", [{ title: "Violations found by the code checks", items: currentVersion.violations }]);
                if (codeCorrection.refusalReasons.length == 0) {
                    codeAnsweredAnswer = currentVersion.answer;
                }
            }
            tourRecord.codeScore = getCodeScore(currentVersion.violations);

            // a version no correction changed since its review, the last one being refused, is not reviewed again
            if (reviewedAnswer !== currentVersion.answer) {
                onProgress(tour, "review");
                const violationTexts = currentVersion.violations.map((violation) => violation.text);
                let reviewContent =
                    getReviewedText(currentVersion.answer) +
                    "\n\n# Rules checked by code\n\nThe code checks give the ontology " +
                    tourRecord.codeScore +
                    " out of " +
                    maxScore +
                    ". They verify these rules, which you do not judge:\n" +
                    checkedRuleLines.join("\n");
                if (violationTexts.length > 0) {
                    reviewContent += "\n\nWhat they still hold against the ontology:\n" + violationTexts.join("\n");
                }
                review = await reviewOntology(reviewerSystems, reviewContent, previousTour, harness.usage, abortSignal, askModel);
                reviewedAnswer = currentVersion.answer;
            }
            tourRecord.review = { score: review.score, scores: review.scores, findings: review.findings };
            lastReviewScore = review.score;

            const correctableFindings = review.findings.filter((finding) => finding.severity != questionSeverity);
            const coherenceIssues = previousTour ? previousTour.coherenceIssues : [];
            // the decisions of a correction refused whole do not count, and a finding is fixed only by a correction that was applied
            let reviewDecisions = [];
            let fixedFindingIds = [];
            if (correctableFindings.length > 0 || coherenceIssues.length > 0) {
                onProgress(tour, "correction");
                const itemSections = [{ title: "Findings of the reviewers", items: review.findings }];
                if (coherenceIssues.length > 0) {
                    itemSections.push({ title: "Coherence issues the last verification found", items: coherenceIssues });
                }
                if (currentVersion.violations.length > 0) {
                    itemSections.push({ title: "Violations found by the code checks", items: currentVersion.violations });
                }
                const reviewCorrection = await correctVersion(tour, "review", itemSections);
                if (reviewCorrection.refusalReasons.length == 0) {
                    reviewDecisions = reviewCorrection.decisions;
                }
                if (reviewCorrection.isApplied) {
                    const appliedDecisions = reviewCorrection.decisions.filter((decision) => decision.decision == "applied");
                    fixedFindingIds = appliedDecisions.map((decision) => decision.findingId);
                }
            }

            const hasTourChanged = currentVersion.answer !== tourStartAnswer;
            const refusedCorrections = harness.corrections.filter((correction) => correction.tour == tour && correction.refusalReasons.length > 0);
            // the corrector is given another try, with the reasons of the refusal
            if (!hasTourChanged && refusedCorrections.length > 0) {
                continue;
            }
            // the version is the one the previous verification weighed, or the generated one: nothing is left to verify
            if (!hasTourChanged) {
                break;
            }
            const openFindings = review.findings.filter((finding) => !fixedFindingIds.includes(finding.id));
            // the ids of the violations are those of the version as it now stands
            const openItems = [...getAnsweredFindings(openFindings, reviewDecisions, []), ...currentVersion.violations];

            onProgress(tour, "verification");
            // weighed together: a later tour may repair what an earlier one damaged, or leave it
            const correctionsSinceCoherent = harness.corrections.slice(coherentCorrectionCount);
            const appliedCorrections = correctionsSinceCoherent.filter((correction) => correction.isApplied);
            const verificationContent =
                getReviewedText(currentVersion.answer) +
                "\n\n# Corrections applied since the last version found coherent\n\n" +
                toJsonBlock(appliedCorrections) +
                "\n\n# Items left open\n\n" +
                toJsonBlock(openItems);
            const verificationAnswer = await askModel(readPrompt("verification"), verificationContent, harness.usage, abortSignal);
            if (typeof verificationAnswer.coherence?.isDamaged != "boolean") {
                throw new Error("the verifier did not say whether the coherence of the ontology is damaged");
            }
            const verification = {
                isDamaged: verificationAnswer.coherence.isDamaged,
                issues: toObjectList(verificationAnswer.coherence.issues),
                openItems: toObjectList(verificationAnswer.openItems),
            };
            tourRecord.verification = verification;
            if (!verification.isDamaged) {
                coherentVersion = currentVersion;
                coherentCorrectionCount = harness.corrections.length;
            }
            // nothing is left that a correction could settle
            const notFeasibleItems = verification.openItems.filter((sortedItem) => sortedItem.category == notFeasibleCategory);
            const notFeasibleIds = notFeasibleItems.map((sortedItem) => sortedItem.id);
            const settleableItems = openItems.filter((openItem) => openItem.severity != questionSeverity && !notFeasibleIds.includes(openItem.id));
            if (!verification.isDamaged && settleableItems.length == 0) {
                break;
            }
            previousTour = {
                review: review,
                answeredFindings: getAnsweredFindings(review.findings, reviewDecisions, verification.openItems),
                // the id the corrector answers an issue by
                coherenceIssues: verification.issues.map((coherenceIssue, issueIndex) => ({ id: "coherence-" + (issueIndex + 1), ...coherenceIssue })),
            };
        }
    } catch (harnessError) {
        harness.error = harnessError.message;
    }

    // a correction refused, or one the verifier found damaging, is still in the draft
    if (loadedAnswer !== coherentVersion.answer) {
        await loadVersion(coherentVersion.answer);
    }
    harness.review = {
        codeScore: getCodeScore(coherentVersion.violations),
        reviewScore: lastReviewScore,
        violations: coherentVersion.violations,
        doubts: doubtsByAnswer.get(coherentVersion.answer),
    };
    return harness;
}

export { maxTours, runHarness };
