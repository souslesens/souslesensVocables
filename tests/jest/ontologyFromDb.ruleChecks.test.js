import { answerRules, checkAnswerRules } from "../../bin/AI/ontologyFromDb/ontology/ruleChecks.js";

const upperClass = "http://example.org/upper/Thing";
const upperProperty = "http://example.org/upper/partOf";
const checkInputs = {
    columnNames: new Set(["pump.id", "pump.power", "pump.plant_id", "plant.id", "plant.empty"]),
    tableNames: ["pump", "plant", "audit_log"],
    distinctCountByColumn: { "pump.power": 12, "plant.empty": 0 },
    sharingPairKeys: new Set(["plant.id=pump.plant_id"]),
    importedClassLabelByIri: { [upperClass]: "thing" },
    importedPropertyLabelByIri: { [upperProperty]: "part of" },
    isImportedModelComplete: true,
};

function getRespectfulAnswer() {
    return {
        classes: [
            {
                label: "Pump",
                parent: upperClass,
                definition: "a thing that moves a fluid",
                sourceColumns: ["pump.id"],
                interpretationStatus: "grounded in the key of pump",
                restrictions: [{ property: upperProperty, kind: "someValuesFrom", target: "Plant" }],
                datatypeProperties: [{ label: "ratedPower", range: "decimal", columns: ["pump.power"] }],
            },
            { label: "Plant", parent: upperClass, definition: "a thing that holds pumps", sourceColumns: ["plant.id"], interpretationStatus: "grounded in the key of plant" },
        ],
        individuals: [{ label: "Main plant", type: "Plant" }],
        groups: [{ label: "Public schema", members: ["Pump", "Plant"] }],
        report: { assumptions: ["audit_log is a technical table"], inferredLinks: [{ left: "pump.plant_id", right: "plant.id", meaning: "the pump stands in the plant" }] },
    };
}

function getBrokenRules(ontologyAnswer, inputs) {
    const violations = checkAnswerRules(ontologyAnswer, inputs || checkInputs);
    const brokenRules = violations.map((violation) => violation.rule);
    return [...new Set(brokenRules)].sort();
}

describe("checkAnswerRules", () => {
    test("holds nothing against an answer that respects every rule", () => {
        expect(checkAnswerRules(getRespectfulAnswer(), checkInputs)).toEqual([]);
    });

    test("holds each rule against the answer that breaks it", () => {
        const breaches = {
            importedTermNotFound: (answer) => (answer.classes[0].parent = "http://example.org/upper/Missing"),
            severalParents: (answer) => (answer.classes[0].parent = [upperClass, "Plant"]),
            wrongKindOfTerm: (answer) => (answer.individuals[0].type = "Public schema"),
            existentialSelfRestriction: (answer) => (answer.classes[0].restrictions[0].target = "Pump"),
            severalRestrictionsBetweenPair: (answer) => (answer.classes[1].restrictions = [{ property: upperProperty, kind: "minQualifiedCardinality", cardinality: 0, target: "Pump" }]),
            classLabelFormat: (answer) => (answer.classes[1].label = "plant_site"),
            datatypePropertyNameFormat: (answer) => (answer.classes[0].datatypeProperties[0].label = "hasPower"),
            labelOfImportedTerm: (answer) => (answer.classes[1].label = "Thing"),
            missingDefinition: (answer) => delete answer.classes[1].definition,
            missingEvidence: (answer) => (answer.classes[1].sourceColumns = []),
            unknownColumn: (answer) => (answer.classes[1].identifyingColumns = ["plant.ghost"]),
            datatypePropertyWithoutColumn: (answer) => (answer.classes[0].datatypeProperties[0].columns = []),
            emptyColumnKept: (answer) => (answer.classes[0].datatypeProperties[0].columns = ["plant.empty"]),
            inferredLinkNotMeasured: (answer) => (answer.report.inferredLinks[0].left = "pump.id"),
            tableNeitherModeledNorReported: (answer) => (answer.report.assumptions = []),
        };
        const ruleNames = answerRules.map((answerRule) => answerRule.rule);
        expect(Object.keys(breaches).sort()).toEqual([...ruleNames].sort());
        for (const [ruleName, breach] of Object.entries(breaches)) {
            const brokenAnswer = getRespectfulAnswer();
            breach(brokenAnswer);
            expect(getBrokenRules(brokenAnswer)).toContain(ruleName);
        }
    });

    test("names the terms and the fact of a violation", () => {
        const brokenAnswer = getRespectfulAnswer();
        brokenAnswer.classes[1].restrictions = [{ property: upperProperty, kind: "minQualifiedCardinality", cardinality: 0, target: "Pump" }];
        const violations = checkAnswerRules(brokenAnswer, checkInputs);

        expect(violations).toHaveLength(1);
        expect(violations[0]).toMatchObject({ rule: "severalRestrictionsBetweenPair", terms: ["Plant", "Pump"] });
        expect(violations[0].text).toContain("2 restrictions link Plant and Pump");
    });

    test("refutes no imported IRI when the model of an upper ontology is incomplete", () => {
        const answer = getRespectfulAnswer();
        answer.classes[0].parent = "http://example.org/upper/Missing";

        expect(getBrokenRules(answer, { ...checkInputs, isImportedModelComplete: false })).toEqual([]);
    });

    test("does not hold a hasValue restriction to an individual against the answer", () => {
        const answer = getRespectfulAnswer();
        answer.classes[1].restrictions = [{ property: upperProperty, kind: "hasValue", target: "Main plant" }];

        expect(getBrokenRules(answer)).toEqual([]);
    });
});
