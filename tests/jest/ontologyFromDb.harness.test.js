import { runHarness } from "../../bin/AI/ontologyFromDb/ontology/ontologyHarness.js";

const upperClass = "http://example.org/upper/Thing";
const pumpClass = { label: "Pump", parent: upperClass, definition: "a thing that moves a fluid", sourceColumns: ["pump.id"], interpretationStatus: "grounded in the key of pump" };
const generatedAnswer = { classes: [pumpClass], report: { assumptions: ["a"] } };
const checkInputs = {
    columnNames: new Set(["pump.id"]),
    tableNames: ["pump"],
    distinctCountByColumn: {},
    sharingPairKeys: new Set(),
    importedClassLabelByIri: { [upperClass]: "thing" },
    importedPropertyLabelByIri: {},
    isImportedModelComplete: true,
};
const reviewFamilies = ["class type and place", "table breakdown"];
const reviewerCallsPerReview = 3;
const pumpFinding = { family: "class type and place", severity: "major", terms: ["Pump"], issue: "too general", evidence: "pump.kind", suggestion: "a deeper parent" };
const pumpDoubt = { terms: ["Pump"], choice: "c", alternative: "a", why: "w" };
const coherentVerification = { coherence: { isDamaged: false, issues: [] }, openItems: [] };
const damagedVerification = { coherence: { isDamaged: true, issues: [{ terms: ["Pump"], issue: "its definition no longer fits its parent", suggestion: "rewrite it" }] }, openItems: [] };

// a correction that answers the finding against Pump by giving it another parent
function getParentCorrection(parent) {
    return {
        decisions: [{ findingId: "classes-1", decision: "applied", reason: "the finding holds" }],
        operations: [{ action: "set", kind: "class", label: "Pump", term: { ...pumpClass, parent: parent } }],
        doubts: [{ ...pumpDoubt, choice: parent }],
    };
}

// a model answering by its role. reviewFindings: what the reviewer of the classes holds at each review, the two others holding nothing.
// corrections, verifications: the answers of the corrector and of the verifier, in the order they are asked.
// versionLoads: what loading a version answers, by the parent it gives to Pump. failingRole: the role whose calls fail
function getHarnessRun({ answer = generatedAnswer, reviewFindings = [], corrections = [], verifications = [], versionLoads = {}, failingRole = null }) {
    const calls = { reviewCount: 0, correctionContents: [], verificationContents: [], loadedParents: [] };
    let reviewerCallCount = 0;
    const askModel = async function (system, content) {
        let role = "verifier";
        if (system.includes("You review an ontology")) {
            role = "reviewer";
        } else if (system.includes("You correct an ontology")) {
            role = "corrector";
        }
        if (role == failingRole) {
            throw new Error("the answer holds no JSON block");
        }
        if (role == "reviewer") {
            const reviewIndex = Math.floor(reviewerCallCount / reviewerCallsPerReview);
            reviewerCallCount++;
            calls.reviewCount = reviewIndex + 1;
            let findings = [];
            if (system.includes("Criteria: the classes")) {
                findings = reviewFindings[reviewIndex] || [];
            }
            return { scores: reviewFamilies.map((family) => ({ family: family, score: 7 })), findings: findings };
        }
        if (role == "corrector") {
            calls.correctionContents.push(content);
            return corrections[calls.correctionContents.length - 1];
        }
        calls.verificationContents.push(content);
        return verifications[calls.verificationContents.length - 1];
    };
    const loadVersion = async function (versionAnswer) {
        const pumpParent = versionAnswer.classes[0].parent;
        calls.loadedParents.push(pumpParent);
        return versionLoads[pumpParent] || { graphError: null, codeProblems: [] };
    };
    const harnessPromise = runHarness({
        brief: "brief",
        ontologyAnswer: answer,
        codeProblems: [],
        checkInputs: checkInputs,
        loadVersion: loadVersion,
        abortSignal: new AbortController().signal,
        onProgress: function () {},
        askModel: askModel,
    });
    return { calls: calls, harnessPromise: harnessPromise };
}

describe("runHarness", () => {
    test("asks no correction nor verification for an ontology nothing is held against", async () => {
        const { calls, harnessPromise } = getHarnessRun({});
        const harness = await harnessPromise;

        expect(harness.error).toBeNull();
        expect(calls.reviewCount).toBe(1);
        expect(calls.correctionContents).toHaveLength(0);
        expect(calls.verificationContents).toHaveLength(0);
        expect(harness.review).toMatchObject({ codeScore: 10, reviewScore: 7, violations: [], doubts: [] });
    });

    test("has the violations found by code corrected first, and notes the rules respected", async () => {
        const answerWithoutDefinition = { classes: [{ ...pumpClass, definition: "" }], report: {} };
        const definitionCorrection = {
            decisions: [{ findingId: "code-1", decision: "applied", reason: "a fact" }],
            operations: [{ action: "set", kind: "class", label: "Pump", term: { ...pumpClass, parent: "defined" } }],
            doubts: [pumpDoubt],
        };
        const { calls, harnessPromise } = getHarnessRun({ answer: answerWithoutDefinition, corrections: [definitionCorrection], verifications: [coherentVerification] });
        const harness = await harnessPromise;

        expect(calls.correctionContents[0]).toContain("# Violations found by the code checks");
        expect(calls.correctionContents[0]).toContain("Pump has no definition");
        expect(harness.corrections[0]).toMatchObject({ tour: 1, stage: "code", isApplied: true });
        expect(harness.tours[0].codeScore).toBe(10);
        expect(harness.tours).toHaveLength(1);
        expect(harness.review.doubts).toEqual([pumpDoubt]);
        expect(calls.loadedParents).toEqual(["defined"]);
    });

    test("has the findings of the reviewers corrected, then stops when the verifier finds the whole coherent", async () => {
        const { calls, harnessPromise } = getHarnessRun({ reviewFindings: [[pumpFinding]], corrections: [getParentCorrection("first")], verifications: [coherentVerification] });
        const harness = await harnessPromise;

        expect(calls.correctionContents[0]).toContain("# Findings of the reviewers");
        expect(calls.verificationContents[0]).toContain("# Corrections applied since the last version found coherent");
        expect(harness.corrections[0]).toMatchObject({ stage: "review", isApplied: true });
        expect(harness.tours).toHaveLength(1);
        expect(harness.review.doubts).toEqual([{ ...pumpDoubt, choice: "first" }]);
        expect(calls.loadedParents).toEqual(["first"]);
    });

    test("gives the coherence issues of the verifier to the next tour, and keeps the version it then finds coherent", async () => {
        const repair = { decisions: [{ findingId: "coherence-1", decision: "applied", reason: "restored" }], operations: getParentCorrection("repaired").operations, doubts: [] };
        const { calls, harnessPromise } = getHarnessRun({
            reviewFindings: [[pumpFinding]],
            corrections: [getParentCorrection("first"), repair],
            verifications: [damagedVerification, coherentVerification],
        });
        const harness = await harnessPromise;

        expect(calls.correctionContents[1]).toContain("# Coherence issues the last verification found");
        expect(calls.correctionContents[1]).toContain('"id": "coherence-1"');
        // the damaging correction of the first tour is weighed again with the repair
        expect(calls.verificationContents[1]).toContain('"parent": "first"');
        expect(calls.verificationContents[1]).toContain('"parent": "repaired"');
        expect(harness.tours).toHaveLength(2);
        expect(calls.loadedParents).toEqual(["first", "repaired"]);
        expect(harness.review.doubts).toEqual([{ ...pumpDoubt, choice: "first" }]);
    });

    test("weighs only the corrections made since the last version found coherent", async () => {
        // the finding stays open and settleable after the first tour: a second tour runs
        const firstFindingOpen = { decisions: [{ findingId: "classes-1", decision: "undecided", reason: "not sure" }], operations: getParentCorrection("first").operations, doubts: [] };
        const { calls, harnessPromise } = getHarnessRun({
            reviewFindings: [[pumpFinding], [pumpFinding]],
            corrections: [firstFindingOpen, getParentCorrection("second")],
            verifications: [coherentVerification, coherentVerification],
        });
        const harness = await harnessPromise;

        expect(harness.tours).toHaveLength(2);
        expect(calls.reviewCount).toBe(2);
        expect(calls.verificationContents[1]).toContain('"parent": "second"');
        expect(calls.verificationContents[1]).not.toContain('"parent": "first"');
        expect(harness.review.doubts).toEqual([{ ...pumpDoubt, choice: "second" }]);
    });

    test("does not refuse a rename that changes the text of a violation it leaves", async () => {
        const misnamedAnswer = { classes: [{ ...pumpClass, label: "pump_unit", definition: "" }], report: {} };
        const renameOnly = {
            decisions: [
                { findingId: "code-1", decision: "applied", reason: "a capital letter and no underscore" },
                { findingId: "code-2", decision: "undecided", reason: "the database does not say what a pump is" },
            ],
            operations: [{ action: "rename", kind: "class", label: "pump_unit", newLabel: "Pump unit" }],
            doubts: [],
        };
        const { harnessPromise } = getHarnessRun({ answer: misnamedAnswer, corrections: [renameOnly], verifications: [coherentVerification] });
        const harness = await harnessPromise;

        expect(harness.corrections[0]).toMatchObject({ stage: "code", isApplied: true, refusalReasons: [] });
        expect(harness.review.violations.map((violation) => violation.text)).toEqual(["Pump unit has no definition"]);
    });

    test("stops when the restrictions of a corrected version could not be checked", async () => {
        const { calls, harnessPromise } = getHarnessRun({
            reviewFindings: [[pumpFinding]],
            corrections: [getParentCorrection("first")],
            versionLoads: { first: { graphError: null, restrictionCheckError: "code runner failed", codeProblems: ["restrictions not checked: code runner failed"] } },
        });
        const harness = await harnessPromise;

        expect(harness.error).toBe("corrected version not loaded nor checked in the draft: code runner failed");
        expect(calls.loadedParents).toEqual(["first", upperClass]);
    });

    test("loads back the last coherent version when the corrections keep damaging the whole", async () => {
        const { calls, harnessPromise } = getHarnessRun({
            reviewFindings: [[pumpFinding], [pumpFinding], [pumpFinding]],
            corrections: [getParentCorrection("first"), getParentCorrection("second"), getParentCorrection("third")],
            verifications: [damagedVerification, damagedVerification, damagedVerification],
        });
        const harness = await harnessPromise;

        expect(harness.tours).toHaveLength(3);
        expect(calls.loadedParents).toEqual(["first", "second", "third", upperClass]);
        expect(harness.review.doubts).toEqual([]);
    });

    test("refuses a correction that brings a violation and gives the next one its reasons and its operations", async () => {
        const brokenCorrection = { ...getParentCorrection("broken"), operations: [{ action: "set", kind: "class", label: "Pump", term: { ...pumpClass, parent: "broken", sourceColumns: [] } }] };
        const { calls, harnessPromise } = getHarnessRun({
            reviewFindings: [[pumpFinding]],
            corrections: [brokenCorrection, getParentCorrection("fixed")],
            verifications: [coherentVerification],
        });
        const harness = await harnessPromise;

        expect(harness.corrections[0]).toMatchObject({
            isApplied: false,
            refusalReasons: ["Pump has no sourceColumns", "the table pump is the source of no class nor datatype property, and the report does not name it"],
        });
        expect(harness.tours[0].verification).toBeNull();
        expect(calls.correctionContents[1]).toContain("# The previous correction was refused whole\n\nPump has no sourceColumns");
        expect(calls.correctionContents[1]).toContain('"parent": "broken"');
        // the version did not change: the second tour corrects from the review of the first
        expect(calls.reviewCount).toBe(1);
        expect(harness.corrections[1]).toMatchObject({ tour: 2, isApplied: true });
        expect(calls.loadedParents).toEqual(["broken", "fixed"]);
    });

    test("loads the generated version back when every correction is refused", async () => {
        const brokenCorrection = { ...getParentCorrection("broken"), operations: [{ action: "remove", kind: "class", label: "Valve" }] };
        const { calls, harnessPromise } = getHarnessRun({ reviewFindings: [[pumpFinding]], corrections: [brokenCorrection, brokenCorrection, brokenCorrection] });
        const harness = await harnessPromise;

        expect(harness.tours).toHaveLength(3);
        expect(harness.corrections[2].refusalReasons).toEqual(["operation 0: no class labelled Valve"]);
        expect(calls.reviewCount).toBe(1);
        expect(calls.loadedParents).toEqual([]);
        expect(harness.review.doubts).toEqual([]);
    });

    test("keeps the doubts of a corrector that changes nothing, and stops without verifying", async () => {
        const undecided = { decisions: [{ findingId: "classes-1", decision: "undecided", reason: "the samples do not tell" }], operations: [], doubts: [pumpDoubt] };
        const { calls, harnessPromise } = getHarnessRun({ reviewFindings: [[pumpFinding]], corrections: [undecided] });
        const harness = await harnessPromise;

        expect(harness.tours).toHaveLength(1);
        expect(calls.verificationContents).toHaveLength(0);
        expect(harness.review.doubts).toEqual([pumpDoubt]);
        expect(calls.loadedParents).toEqual([]);
    });

    test("stops when the verifier sorts what is left as not feasible", async () => {
        const firstFindingOpen = { decisions: [{ findingId: "classes-1", decision: "undecided", reason: "not sure" }], operations: getParentCorrection("first").operations, doubts: [pumpDoubt] };
        const notFeasibleVerification = { coherence: { isDamaged: false, issues: [] }, openItems: [{ id: "classes-1", category: "notFeasible", reason: "no column tells the kind of pump" }] };
        const { calls, harnessPromise } = getHarnessRun({ reviewFindings: [[pumpFinding]], corrections: [firstFindingOpen], verifications: [notFeasibleVerification] });
        const harness = await harnessPromise;

        expect(calls.verificationContents[0]).toContain('"correctorDecision": "undecided"');
        expect(harness.tours).toHaveLength(1);
        expect(harness.tours[0].verification.openItems[0].category).toBe("notFeasible");
        expect(harness.review.doubts).toEqual([pumpDoubt]);
    });

    test("stops on a draft that could not be loaded and loads the generated version back", async () => {
        const { calls, harnessPromise } = getHarnessRun({
            reviewFindings: [[pumpFinding]],
            corrections: [getParentCorrection("first")],
            versionLoads: { first: { graphError: "triple store down", codeProblems: [] } },
        });
        const harness = await harnessPromise;

        expect(harness.error).toBe("corrected version not loaded nor checked in the draft: triple store down");
        expect(calls.loadedParents).toEqual(["first", upperClass]);
    });

    test("keeps the generated ontology and its code note when the reviewers fail", async () => {
        const { calls, harnessPromise } = getHarnessRun({ failingRole: "reviewer" });
        const harness = await harnessPromise;

        expect(harness.error).toBe("the answer holds no JSON block");
        expect(harness.review).toMatchObject({ codeScore: 10, reviewScore: null, doubts: [] });
        expect(calls.loadedParents).toEqual([]);
    });

    test("loads back the last coherent version when the verifier fails", async () => {
        const { calls, harnessPromise } = getHarnessRun({ reviewFindings: [[pumpFinding]], corrections: [getParentCorrection("first")], failingRole: "verifier" });
        const harness = await harnessPromise;

        expect(harness.error).toBe("the answer holds no JSON block");
        expect(calls.loadedParents).toEqual(["first", upperClass]);
        expect(harness.review.doubts).toEqual([]);
    });
});
