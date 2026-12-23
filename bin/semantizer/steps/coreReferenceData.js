// step 2 of the workflow, run once every master data is decided: the core reference data around the decided master data,
// read and classified as the master data are
const coreReferenceDataStep = {
    step: "coreReferenceData",
    promptName: "core_reference_data_identification",
    previousSteps: ["masterData"],
    answeredListName: "coreReferenceData",
    modelPhaseText: "the model proposes the core reference data around the master data, about a minute",
};

export { coreReferenceDataStep };
