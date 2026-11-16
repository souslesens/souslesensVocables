import { runHarness } from "../../bin/AI/ontologyFromDb/ontology/ontologyHarness.js";

const upperClass = "http://example.org/upper/Thing";
const generatedAnswer = { classes: [{ label: "Pump", parent: upperClass }], report: { assumptions: ["a"] } };
const reviewFamilies = ["class type and place", "table breakdown"];
const criticCallsPerReview = 3;

function getScores(score) {
    return reviewFamilies.map((family) => ({ family: family, score: score }));
}

function getSetPumpCorrection(parent) {
    return {
        decisions: [{ findingId: "classes-1", decision: "applied", reason: "the finding holds" }],
        operations: [{ action: "set", kind: "class", label: "Pump", term: { label: "Pump", parent: parent } }],
        scores: getScores(9),
        hesitations: [],
    };
}

// a model answering by its role: each review scores reviewScores in turn, the reviewer of the classes holding one finding against Pump.
// versionLoads: what loading a version answers, by the parent it gives to Pump. failingRole: the role whose calls fail
function getHarnessRun({ reviewScores, corrections = [], versionLoads = {}, findingSeverity = "major", failingRole = null }) {
    const calls = { reviewCount: 0, correctionContents: [], loadedParents: [] };
    let criticCallCount = 0;
    const askModel = async function (system, content) {
        let role = "self";
        if (system.includes("You review an ontology")) {
            role = "critic";
        } else if (system.includes("Three reviewers scored it")) {
            role = "correction";
        }
        if (role == failingRole) {
            throw new Error("the answer holds no JSON block");
        }
        if (role == "critic") {
            const reviewIndex = Math.floor(criticCallCount / criticCallsPerReview);
            criticCallCount++;
            calls.reviewCount = reviewIndex + 1;
            const findings = [];
            if (system.includes("Criteria: the classes")) {
                findings.push({ family: "class type and place", severity: findingSeverity, terms: ["Pump"], issue: "too general", evidence: "pump.kind", suggestion: "a deeper parent" });
            }
            return { scores: getScores(reviewScores[reviewIndex]), findings: findings };
        }
        if (role == "correction") {
            calls.correctionContents.push(content);
            return corrections[calls.correctionContents.length - 1];
        }
        return { scores: getScores(9), hesitations: [{ terms: ["Pump"], choice: "c", alternative: "a", why: "w" }] };
    };
    const loadVersion = async function (versionAnswer) {
        const pumpParent = versionAnswer.classes[0].parent;
        calls.loadedParents.push(pumpParent);
        return versionLoads[pumpParent] || { graphError: null, codeProblems: [] };
    };
    const harnessPromise = runHarness({
        brief: "brief",
        ontologyAnswer: generatedAnswer,
        codeProblems: [],
        loadVersion: loadVersion,
        abortSignal: new AbortController().signal,
        onProgress: function () {},
        askModel: askModel,
    });
    return { calls: calls, harnessPromise: harnessPromise };
}

describe("runHarness", () => {
    test("keeps the correction the reviewers score higher and stops when the next one scores lower", async () => {
        const { calls, harnessPromise } = getHarnessRun({ reviewScores: [5, 7, 6], corrections: [getSetPumpCorrection("first"), getSetPumpCorrection("second")] });
        const harness = await harnessPromise;

        expect(harness.error).toBeNull();
        expect(harness.initialReview.score).toBe(5);
        expect(harness.rounds.map((round) => round.isKept)).toEqual([true, false]);
        expect(harness.review.score).toBe(7);
        expect(harness.review.selfScore).toBe(9);
        // the second correction was loaded to be checked: the best scored version is loaded back
        expect(calls.loadedParents).toEqual(["first", "second", "first"]);
        // the model agreed with the finding of the kept version, its correction was not kept
        expect(harness.review.openPoints[0]).toMatchObject({ id: "classes-1", critic: "classes", authorDecision: "applied" });
    });

    test("does not keep a correction the reviewers score the same", async () => {
        const { calls, harnessPromise } = getHarnessRun({ reviewScores: [5, 5], corrections: [getSetPumpCorrection("first")] });
        const harness = await harnessPromise;

        expect(harness.rounds).toHaveLength(1);
        expect(harness.rounds[0].isKept).toBe(false);
        expect(calls.loadedParents).toEqual(["first", upperClass]);
    });

    test("refuses a correction that brings a code problem and gives the author its reasons and its operations", async () => {
        const { calls, harnessPromise } = getHarnessRun({
            reviewScores: [5, 8],
            corrections: [getSetPumpCorrection("broken"), getSetPumpCorrection("fixed")],
            versionLoads: { broken: { graphError: null, codeProblems: ["class without parent: Pump"] } },
        });
        const harness = await harnessPromise;

        expect(harness.rounds[0].refusalReasons).toEqual(["class without parent: Pump"]);
        expect(harness.rounds[0].review).toBeNull();
        expect(calls.correctionContents[1]).toContain("Your previous correction was refused whole\n\nclass without parent: Pump");
        expect(calls.correctionContents[1]).toContain('"parent": "broken"');
        expect(harness.rounds[1].isKept).toBe(true);
        expect(harness.review.score).toBe(8);
        expect(calls.loadedParents).toEqual(["broken", "fixed"]);
    });

    test("refuses a correction that cannot be written as Turtle", async () => {
        const { harnessPromise } = getHarnessRun({
            reviewScores: [5, 8],
            corrections: [getSetPumpCorrection("unwritable"), getSetPumpCorrection("fixed")],
            versionLoads: { unwritable: { conversionError: "no label" } },
        });
        const harness = await harnessPromise;

        expect(harness.rounds[0].refusalReasons).toEqual(["correction not turned into Turtle: no label"]);
        expect(harness.rounds[1].isKept).toBe(true);
    });

    test("refuses an operation that does not apply without loading anything", async () => {
        const unknownClassCorrection = { ...getSetPumpCorrection("first"), operations: [{ action: "remove", kind: "class", label: "Valve" }] };
        const { calls, harnessPromise } = getHarnessRun({ reviewScores: [5], corrections: [unknownClassCorrection, unknownClassCorrection, unknownClassCorrection] });
        const harness = await harnessPromise;

        expect(harness.rounds).toHaveLength(3);
        expect(harness.rounds[2].refusalReasons).toEqual(["operation 0: no class labelled Valve"]);
        expect(calls.loadedParents).toEqual([]);
        expect(harness.review.score).toBe(5);
    });

    test("stops on a draft that could not be loaded and loads the best version back", async () => {
        const { calls, harnessPromise } = getHarnessRun({
            reviewScores: [5],
            corrections: [getSetPumpCorrection("first")],
            versionLoads: { first: { graphError: "triple store down", codeProblems: ["restrictions not checked: triple store down"] } },
        });
        const harness = await harnessPromise;

        expect(harness.error).toBe("corrected version not loaded in the draft: triple store down");
        expect(calls.correctionContents).toHaveLength(1);
        expect(calls.loadedParents).toEqual(["first", upperClass]);
    });

    test("stops when the author changes nothing, its reasons going with the open points", async () => {
        const rejection = { decisions: [{ findingId: "classes-1", decision: "rejected", reason: "the definition does not hold" }], operations: [], scores: getScores(9), hesitations: [] };
        const { calls, harnessPromise } = getHarnessRun({ reviewScores: [5], corrections: [rejection] });
        const harness = await harnessPromise;

        expect(harness.rounds).toHaveLength(1);
        expect(calls.reviewCount).toBe(1);
        expect(harness.review.openPoints[0]).toMatchObject({ authorDecision: "rejected", authorReason: "the definition does not hold" });
        expect(harness.review.hesitations).toHaveLength(1);
    });

    test("asks no correction for findings left to the ontologist", async () => {
        const { calls, harnessPromise } = getHarnessRun({ reviewScores: [5], findingSeverity: "question" });
        const harness = await harnessPromise;

        expect(calls.correctionContents).toHaveLength(0);
        expect(harness.review.openPoints).toHaveLength(1);
    });

    test("goes on with the reviewers when the author fails to score itself", async () => {
        const { harnessPromise } = getHarnessRun({ reviewScores: [5, 7, 6], corrections: [getSetPumpCorrection("first"), getSetPumpCorrection("second")], failingRole: "self" });
        const harness = await harnessPromise;

        expect(harness.error).toBe("the author did not score its ontology: the answer holds no JSON block");
        expect(harness.initialReview.selfScore).toBeNull();
        expect(harness.review.score).toBe(7);
    });

    test("leaves no review when the reviewers fail", async () => {
        const { calls, harnessPromise } = getHarnessRun({ reviewScores: [5], failingRole: "critic" });
        const harness = await harnessPromise;

        expect(harness.error).toBe("the answer holds no JSON block");
        expect(harness.review).toBeNull();
        expect(calls.loadedParents).toEqual([]);
    });

    test("keeps the generated ontology and its review when the correction fails", async () => {
        const { calls, harnessPromise } = getHarnessRun({ reviewScores: [5], failingRole: "correction" });
        const harness = await harnessPromise;

        expect(harness.error).toBe("the answer holds no JSON block");
        expect(harness.review.score).toBe(5);
        expect(calls.loadedParents).toEqual([]);
    });
});
