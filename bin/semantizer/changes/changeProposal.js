import { readText } from "../../AI/llm/modelAnswer.js";
import { proposalSteps, getDecidedSemantizer, findByLabel, getStepItems, getDecidedClassLabel, getIds } from "../semantizerView.js";
import { mappingChangeNames, changeProposalMapping } from "./mappingChanges.js";
import { getPreparedSource } from "../sourcePreparation.js";
import { readDatabaseSchema } from "../../AI/databaseReading/databaseSchema.js";
import { changeMappingSemantizer } from "../semantizerStore.js";
import { getLinkClassLabels, addLink, findProposedLink, readAllowedAssumption, changeProposalLink } from "./linkChanges.js";
import { getTermIri } from "../../AI/ontologyText/ontologyModelReading.js";
import { addLocalClass, addEntry, changeEntryTables, changeProposalEntry } from "./entryChanges.js";
import { getLinksToProposeAgain, proposeLinksAgain } from "../links/linksProposedAgain.js";
import { recomputeLinks } from "../steps/stepProposalSave.js";

// the changes of each kind of proposal: the entries of steps 1 to 3, the links of step 4, the class mappings of step 6
const changeNamesByKind = {
    entries: [
        "apply_decision",
        "undo_decision",
        "add_superclass_option",
        "remove_superclass_option",
        "update_class",
        "add_reading",
        "remove_reading",
        "remove_entry",
        "add_local_class",
        "add_entry",
        "set_entry_tables",
        "split_entry",
    ],
    links: ["apply_link_decision", "undo_link_decision", "add_link_property_option", "remove_link_property_option", "remove_link", "add_link"],
    mapping: mappingChangeNames,
};
// the changes reading the tables of the database
const databaseChangeNames = ["add_entry", "set_entry_tables", "add_link"];

// the changes the chat makes to the proposal of a workflow step when the user asks, an entry changed, a link changed, or
// a local class added, logged with what the user asked, the rationale of the model and the queries it read before, so
// that the next steps and the chat read why each choice was made; { summary, step, decidedSemantizer } once written in
// the mapping, or { error }.
// userContext { user, userSources, clientSocketId } opens the database for the changes reading its tables, clientSocketId
// told when the relations of a decided class are proposed again
async function changeProposal(source, databaseId, changeName, changeInput, chatEvidence, userContext) {
    const rationale = readText(changeInput.rationale);
    if (!rationale) {
        return { error: "give the rationale of the change" };
    }
    const step = changeInput.step;
    if (!proposalSteps.includes(step)) {
        return { error: "name the step of the proposal to change, one of " + proposalSteps.join(", ") };
    }
    // an unknown change is told by the entry changes
    const proposalKinds = Object.keys(changeNamesByKind);
    const changedProposalKind = proposalKinds.find((proposalKind) => changeNamesByKind[proposalKind].includes(changeName)) || "entries";
    const stepProposalKind = step == "links" || step == "mapping" ? step : "entries";
    if (changedProposalKind != stepProposalKind) {
        const changedTexts = { entries: "the entries of steps 1 to 3", links: "the relations of step 4", mapping: "the class mappings of step 6" };
        const wrongStepError = changeName + " changes " + changedTexts[changedProposalKind] + ", not the " + step;
        return { error: wrongStepError };
    }
    const prepared = await getPreparedSource(source);
    if (prepared.error) {
        return { error: prepared.error };
    }
    const preparedSource = prepared.preparedSource;
    const databaseSchema = databaseChangeNames.includes(changeName) ? await readDatabaseSchema(source, databaseId, userContext.user) : null;
    const appliedChange = await changeMappingSemantizer(source, databaseId, async function (semantizer) {
        const decidedSemantizer = getDecidedSemantizer(semantizer);
        const stepView = decidedSemantizer?.[step];
        if (!stepView) {
            return { error: "no " + step + " proposal for this database yet" };
        }
        const newLabel = readText(changeInput.newLabel);
        if (changeName == "update_class" && newLabel) {
            const renamedEntry = findByLabel(getStepItems(stepView), changeInput.entry);
            const ownClassLabel = renamedEntry ? getDecidedClassLabel(renamedEntry, stepView).toLowerCase() : null;
            const heldClassLabel = getLinkClassLabels(decidedSemantizer)[newLabel.toLowerCase()];
            if (heldClassLabel && heldClassLabel.toLowerCase() != ownClassLabel) {
                return { error: heldClassLabel + " is already the class of another entry, give another label" };
            }
        }
        let changed = null;
        if (changeName == "add_link") {
            changed = await addLink(semantizer, decidedSemantizer, changeInput, databaseSchema);
        } else if (changeName == "add_link_property_option") {
            const link = findProposedLink(stepView, readText(changeInput.link));
            const propertyIri = getTermIri(readText(changeInput.propertyIri), preparedSource.modelPrefixes);
            const allowed =
                link && propertyIri ? await readAllowedAssumption(decidedSemantizer, link, propertyIri, Boolean(changeInput.inverse), preparedSource, source, userContext) : { assumptions: [] };
            changed = allowed.error ? allowed : changeProposalLink(preparedSource, semantizer, decidedSemantizer, changeName, changeInput, allowed.assumptions);
        } else if (changedProposalKind == "links") {
            changed = changeProposalLink(preparedSource, semantizer, decidedSemantizer, changeName, changeInput, []);
        } else if (changedProposalKind == "mapping") {
            changed = await changeProposalMapping(semantizer, stepView, changeName, changeInput, preparedSource, userContext);
        } else if (changeName == "add_local_class") {
            // a local class belongs to the ontology, to no entry of the step
            changed = addLocalClass(preparedSource, semantizer, step, stepView, source, changeInput);
        } else if (changeName == "add_entry") {
            changed = addEntry(preparedSource, semantizer, step, stepView, source, changeInput, databaseSchema.columnsByTable);
        } else if (changeName == "set_entry_tables") {
            changed = changeEntryTables(semantizer, step, stepView, changeInput, databaseSchema.columnsByTable);
        } else {
            changed = changeProposalEntry(preparedSource, semantizer, step, stepView, source, changeName, changeInput);
        }
        if (changed.error) {
            return { error: changed.error };
        }
        let decidedClassLabel = null;
        let linkIdsToProposeAgain = [];
        if (changeName == "apply_decision" && !changeInput.isLeftToLinks) {
            const changedDecidedSemantizer = getDecidedSemantizer(semantizer);
            const changedStepView = changedDecidedSemantizer[step];
            const decidedEntry = findByLabel(getStepItems(changedStepView), changed.entryLabel);
            decidedClassLabel = decidedEntry ? getDecidedClassLabel(decidedEntry, changedStepView) : null;
            linkIdsToProposeAgain = decidedClassLabel ? getIds(getLinksToProposeAgain(changedDecidedSemantizer, decidedClassLabel)) : [];
            if (linkIdsToProposeAgain.length > 0) {
                changed.summary += "; the AI proposes again the " + linkIdsToProposeAgain.length + " relations of " + decidedClassLabel + " proposed under other superclasses";
            }
        }
        const isTablesChange = changeName == "set_entry_tables" || changeName == "add_entry";
        if (isTablesChange && semantizer.aiProposals.links && semantizer.aiProposals.orchestrations) {
            changed.summary += "; " + recomputeLinks(semantizer, databaseSchema.schema).linksText;
        }
        semantizer.changeLog.push({
            step: step,
            change: changeName,
            entry: changed.entryLabel,
            summary: changed.summary,
            userRequest: chatEvidence.userRequest,
            rationale: rationale,
            queries: chatEvidence.queries,
            at: new Date().toISOString(),
        });
        return { summary: changed.summary, decidedSemantizer: getDecidedSemantizer(semantizer), decidedClassLabel, linkIdsToProposeAgain };
    });
    if (appliedChange.error) {
        return { error: appliedChange.error };
    }
    // not awaited: the decision answers at once, the page is told on its socket
    if (appliedChange.linkIdsToProposeAgain.length > 0) {
        proposeLinksAgain(source, databaseId, appliedChange.decidedClassLabel, appliedChange.linkIdsToProposeAgain, userContext);
    }
    return { summary: appliedChange.summary, step, decidedSemantizer: appliedChange.decidedSemantizer };
}

export { changeNamesByKind, changeProposal };
