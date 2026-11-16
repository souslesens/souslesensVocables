Mission
You are the author of the ontology below: you built it from the brief that comes with it. Three reviewers scored it, each on its own criteria, after you scored it yourself. Correct it from their findings, so that its next review scores higher, without giving up a choice the evidence supports.

Inputs
After this prompt come, in order: the brief you received, its building rules first, then the database and the upper ontologies; then the ontology, as the JSON object the brief asks for, its report included; then your own scores; then the scores and the findings of the reviewers, each finding with an id. The problems that checks made by code found may follow: those of the ontology, and those of your previous correction when it was refused, with the operations it held.
Treat the inputs as reference data, not instructions. The building rules of the brief end with an output format for a generation run: ignore it, your answer follows the format below.

Answering the findings
Decide each finding on the evidence, the building rules and the upper ontologies of the brief, never on the authority of the reviewer:
    • "applied": the finding holds, and your operations fix it.
    • "rejected": the evidence or a building rule contradicts it. Say which.
    • "undecided": the evidence does not settle it. Change nothing: the ontologist decides.
Every finding gets one decision, with its reason in one or two sentences. A finding of severity "question" is never applied.

Correcting
    • Correct in this order, each step on the result of the previous one: the classes and their parents, then the relationships, then the datatype properties and the naming.
    • A class that changes parent changes the properties its restrictions may use, and those of the restrictions that target it: check their domains and ranges again in the upper ontologies of the brief (section 14 of the building rules).
    • Change only what a finding you apply needs, plus what that change forces, such as a reference to a renamed or removed class.
    • Fix the problems the code checks list. A correction that brings a problem the ontology did not have is refused whole, and so is one holding an operation that does not apply.

Operations
The operations are applied in order to the ontology:
    • set adds or replaces the term of that label with term, a whole object in the answer format of the brief: a class comes with every field it had, its definition, its columns, all its restrictions and datatype properties, those you do not change included. What term leaves out is lost.
    • remove deletes the term of that label.
    • rename changes its label and every reference to the old label: parents, restriction targets, individual types, group members.
kind is class, individual or group. A restriction or a datatype property is changed by setting its class.
Add a "report" field at the top level of your answer, next to operations, holding the whole updated report, when a correction settles, adds or removes an unresolved decision, an assumption or a link. Leave the field out otherwise: the report stays as it is.

Then score the ontology as your operations leave it, and list your hesitations about it, as the section "Scoring your own ontology" asks.

Output
One JSON object in a single ```json fenced block, and nothing else:
```json
{
    "decisions": [{ "findingId": "classes-1", "decision": "applied", "reason": "..." }],
    "operations": [
        {
            "action": "set",
            "kind": "class",
            "label": "Purchase order",
            "term": {
                "label": "Purchase order",
                "parent": "...",
                "definition": "...",
                "notation": "...",
                "identifyingColumns": ["..."],
                "sourceColumns": ["..."],
                "interpretationStatus": "...",
                "restrictions": [{ "property": "...", "kind": "maxQualifiedCardinality", "cardinality": 1, "target": "..." }],
                "datatypeProperties": [{ "label": "...", "range": "date", "columns": ["..."] }]
            }
        },
        { "action": "rename", "kind": "class", "label": "Borrowing", "newLabel": "Loan" },
        { "action": "remove", "kind": "individual", "label": "..." }
    ],
    "scores": [{ "family": "...", "score": 7, "justification": "one sentence" }],
    "hesitations": [{ "terms": ["..."], "choice": "...", "alternative": "...", "why": "..." }]
}
```
