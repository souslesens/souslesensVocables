import JstreeWidget from "../../uiWidgets/jstreeWidget.js";
import AIMappingModeler from "../aiMappingModeler/aiMappingModeler.js";
import AIColumnClassSuggestion from "../aiMappingModeler/aiColumnClassSuggestion.js";
import CommonBotFunctions from "../../bots/_commonBotFunctions.js";

/**
 * The right click menu of the Semantizer graph and the dialogs of the changes made by hand.
 * @module Semantizer_GraphPopupMenu
 */
var Semantizer_GraphPopupMenu = (function () {
    var self = {};

    // the right click on a class of the graph, or on a relation of step 4: the changes the user makes by hand
    self.showGraphPopupMenu = function (nodeOrEdge, point, event) {
        var proposalItem = Semantizer_Classes.getNodeProposalItem(nodeOrEdge);
        // on an edge drawing several relations, the one open on the card, else the first
        var edgeRelations = nodeOrEdge && nodeOrEdge.data && nodeOrEdge.data.relations ? nodeOrEdge.data.relations : [];
        var cardRelation = Semantizer_RelationCard.currentRelationCard ? Semantizer_RelationCard.currentRelationCard.relation : null;
        var menuRelation = edgeRelations.indexOf(cardRelation) > -1 ? cardRelation : edgeRelations[0] || null;
        var stepName = Semantizer.workflowSteps[Semantizer.currentStepIndex].aiProposalsKey;
        var popupMenuHtml = "";
        if (proposalItem) {
            var proposalIdArgument = self.getOnclickArgument(proposalItem.id);
            popupMenuHtml += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showClassChoiceDialog(' + proposalIdArgument + ')">Choose the class</span>';
            popupMenuHtml += '    <span class="popupMenuItem" onclick="Semantizer_Classes.renameClass(' + proposalIdArgument + ')">Rename</span>';
            popupMenuHtml += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showClassDefinitionDialog(' + proposalIdArgument + ')">Definition</span>';
            popupMenuHtml += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showClassTablesDialog(' + proposalIdArgument + ')">Tables</span>';
            popupMenuHtml += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showAddReadingDialog(' + proposalIdArgument + ')">Add a reading</span>';
            if (Semantizer_Classes.getReadings(proposalItem).length > 1) {
                popupMenuHtml += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showRemoveReadingDialog(' + proposalIdArgument + ')">Remove a reading</span>';
            }
            popupMenuHtml += '    <span class="popupMenuItem" onclick="Semantizer_Classes.removeProposalItem(' + proposalIdArgument + ')">Remove</span>';
        } else if (menuRelation) {
            var edgeIdArgument = self.getOnclickArgument(nodeOrEdge.id);
            var relationIdArgument = self.getOnclickArgument(menuRelation.id);
            popupMenuHtml +=
                '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showRelationPropertyDetails(' + edgeIdArgument + ", " + relationIdArgument + ')">Property details</span>';
            popupMenuHtml += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showPropertyChoiceDialog(' + relationIdArgument + ')">Choose the property</span>';
            popupMenuHtml += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.removeRelation(' + relationIdArgument + ')">Remove</span>';
        } else if (stepName == "links") {
            popupMenuHtml += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showAddRelationDialog(false)">Add a relation on a key</span>';
            popupMenuHtml += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showAddRelationDialog(true)">Add a relation on a row</span>';
        } else if (stepName != "mapping") {
            popupMenuHtml +=
                '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showAddClassDialog()">Add ' + (stepName == "events" ? "an orchestration class" : "a class") + "</span>";
            popupMenuHtml += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showAddLocalClassDialog()">Add a local class above classes</span>';
        } else {
            return;
        }
        $("#popupMenuWidgetDiv").html(popupMenuHtml);
        point.x = event.x;
        point.y = event.y;
        PopupMenuWidget.showPopup(point, "popupMenuWidgetDiv");
    };

    // a value as a JavaScript literal inside the double quoted onclick attribute of a menu item
    self.getOnclickArgument = function (value) {
        var onclickArgument = CommonBotFunctions.escapeHtml(JSON.stringify(value));
        return onclickArgument;
    };

    self.getRelation = function (relationId) {
        var relation = Semantizer.decidedSemantizer.links.links.find((candidateRelation) => candidateRelation.id == relationId);
        return relation;
    };

    self.showRelationPropertyDetails = function (edgeId, relationId) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var relationEdge = Semantizer_Relations.relationEdges.find((shownEdge) => shownEdge.id == edgeId);
        Semantizer_Classes.currentClassCard = null;
        Semantizer_RelationCard.currentRelationCard = {
            relation: relationEdge.relations.find((edgeRelation) => edgeRelation.id == relationId),
            edgeRelations: relationEdge.relations,
            superClassAssumption: relationEdge.superClassAssumption,
        };
        Semantizer_RelationCard.renderRelationCard();
    };

    self.removeRelation = function (relationId) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var relation = self.getRelation(relationId);
        if (!confirm("Remove the relation " + relation.fromClass + " -> " + relation.toClass + " from the proposals?")) {
            return;
        }
        Semantizer.changeProposalByHand("remove_link", { link: relation.id });
    };

    // a form in the small dialog, its values given to onValidate by field name. A field is { name, label, kind, value,
    // options }: kind "text", "textarea", "select" (options, or getOptions(formValues) read again when another select
    // changes), or "tables", an ordered list of tables, the main one first
    self.showFormDialog = function (title, fields, onValidate) {
        var formDiv = $("<div style='display: flex; flex-direction: column; gap: 8px; min-width: 420px'>");
        var formInputs = { fields: fields, tablesByFieldName: {}, inputsByFieldName: {} };
        fields.forEach(function (field) {
            var fieldLabel = $("<label style='display: flex; flex-direction: column'>").append($("<span>").text(field.label));
            if (field.kind == "tables") {
                formInputs.tablesByFieldName[field.name] = (field.value || []).slice();
                var tablesList = $("<div>");
                var tableSelect = $("<select>");
                field.options.forEach((option) => tableSelect.append($("<option>").val(option).text(option)));
                var addTableButton = $("<button type='button' class='slsv-button-1'>").text("Add the table");
                addTableButton.on("click", function () {
                    if (formInputs.tablesByFieldName[field.name].indexOf(tableSelect.val()) < 0) {
                        formInputs.tablesByFieldName[field.name].push(tableSelect.val());
                    }
                    self.drawFormTables(tablesList, formInputs.tablesByFieldName[field.name]);
                });
                self.drawFormTables(tablesList, formInputs.tablesByFieldName[field.name]);
                fieldLabel.append(tablesList, $("<div style='display: flex; gap: 4px'>").append(tableSelect, addTableButton));
            } else if (field.kind == "select") {
                formInputs.inputsByFieldName[field.name] = $("<select>");
                fieldLabel.append(formInputs.inputsByFieldName[field.name]);
            } else {
                formInputs.inputsByFieldName[field.name] = field.kind == "textarea" ? $("<textarea rows='4'>") : $("<input type='text'>");
                formInputs.inputsByFieldName[field.name].val(field.value || "");
                fieldLabel.append(formInputs.inputsByFieldName[field.name]);
            }
            formDiv.append(fieldLabel);
        });
        var selectFields = fields.filter((field) => field.kind == "select");
        selectFields.forEach((field) => self.fillFormSelect(formInputs, field, self.readFormValues(formInputs)));
        // a select depending on another one follows its change
        selectFields.forEach(function (field) {
            formInputs.inputsByFieldName[field.name].on("change", function () {
                selectFields.forEach(function (otherField) {
                    if (otherField != field && otherField.getOptions) {
                        self.fillFormSelect(formInputs, otherField, self.readFormValues(formInputs));
                    }
                });
            });
        });
        var validateButton = $("<button type='button' class='slsv-button-1'>").text("OK");
        validateButton.on("click", function () {
            onValidate(self.readFormValues(formInputs));
        });
        formDiv.append(validateButton);
        $("#smallDialogDiv").empty().append(formDiv);
        UI.openDialog("smallDialogDiv", { title: title });
        UI.clampAndCenterDialog("smallDialogDiv");
    };

    // formInputs: { fields, tablesByFieldName, inputsByFieldName } of showFormDialog
    self.readFormValues = function (formInputs) {
        var formValues = {};
        formInputs.fields.forEach(function (field) {
            formValues[field.name] = field.kind == "tables" ? formInputs.tablesByFieldName[field.name].slice() : formInputs.inputsByFieldName[field.name].val();
        });
        return formValues;
    };

    self.fillFormSelect = function (formInputs, field, formValues) {
        var select = formInputs.inputsByFieldName[field.name];
        var selectedValue = select.val() || field.value;
        var options = field.getOptions ? field.getOptions(formValues) : field.options;
        select.empty();
        options.forEach((option) => select.append($("<option>").val(option).text(option)));
        select.val(options.indexOf(selectedValue) > -1 ? selectedValue : options[0]);
    };

    // tables: the list of a "tables" field, changed in place by its remove buttons
    self.drawFormTables = function (tablesList, tables) {
        tablesList.empty();
        tables.forEach(function (table, tableIndex) {
            var removeButton = $("<button type='button' class='slsv-invisible-button'>").text(" x");
            removeButton.on("click", function () {
                tables.splice(tableIndex, 1);
                self.drawFormTables(tablesList, tables);
            });
            tablesList.append($("<div>").append($("<span>").text((tableIndex == 0 ? "main: " : "") + table), removeButton));
        });
    };

    // a class of steps 1 and 2 or an orchestration class of step 3 the AI missed, with its tables; its superclass is chosen after,
    // as for any class
    self.showAddClassDialog = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        Semantizer_DataInput.loadCurrentDatabaseColumns(function (error, columnsByTable) {
            if (error) {
                return MainController.errorAlert(error);
            }
            var tableNames = Object.keys(columnsByTable).sort();
            var fields = [
                { name: "newLabel", label: "Label", kind: "text" },
                { name: "definition", label: "Definition", kind: "textarea" },
                { name: "tables", label: "Tables holding its rows, the main one first", kind: "tables", options: tableNames },
            ];
            self.showFormDialog("Add " + Semantizer.workflowSteps[Semantizer.currentStepIndex].entryLegend.toLowerCase(), fields, function (formValues) {
                Semantizer.changeProposalByHand("add_entry", formValues, self.closeSmallDialog);
            });
        });
    };

    // the tables of a class: changed on step 3, the relations of step 4 are computed again from them
    self.showClassTablesDialog = function (proposalId) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var proposalItem = Semantizer_Classes.getProposalItem(proposalId);
        Semantizer_DataInput.loadCurrentDatabaseColumns(function (error, columnsByTable) {
            if (error) {
                return MainController.errorAlert(error);
            }
            var currentTables = Semantizer_Classes.getProposalDataNames(proposalItem).filter((dataName) => Object.hasOwn(columnsByTable, dataName));
            var fields = [
                {
                    name: "tables",
                    label: "Tables holding the rows of " + proposalItem.label + ", the main one first",
                    kind: "tables",
                    value: currentTables,
                    options: Object.keys(columnsByTable).sort(),
                },
            ];
            self.showFormDialog("Tables of " + proposalItem.label, fields, function (formValues) {
                Semantizer.changeProposalByHand("set_entry_tables", { entry: proposalItem.label, tables: formValues.tables }, self.closeSmallDialog);
            });
        });
    };

    self.showClassDefinitionDialog = function (proposalId) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var proposalItem = Semantizer_Classes.getProposalItem(proposalId);
        var reading = Semantizer_Classes.getReadings(proposalItem)[Semantizer_Classes.getReadingIndexToChange(proposalItem)];
        var fields = [{ name: "definition", label: "Definition of the class of " + proposalItem.label, kind: "textarea", value: reading.definition || proposalItem.definition }];
        self.showFormDialog("Definition of " + proposalItem.label, fields, function (formValues) {
            Semantizer.changeProposalByHand("update_class", { entry: proposalItem.label, reading: reading.label, definition: formValues.definition }, self.closeSmallDialog);
        });
    };

    // another reading of what one row of the proposal denotes; its superclass is chosen after, as for any class
    self.showAddReadingDialog = function (proposalId) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var proposalItem = Semantizer_Classes.getProposalItem(proposalId);
        var fields = [
            { name: "newLabel", label: "Label of the reading", kind: "text" },
            { name: "rowIs", label: "What one row is under this reading", kind: "textarea" },
            { name: "inData", label: "What in the data points to it", kind: "textarea" },
            { name: "definition", label: "Definition of its class", kind: "textarea" },
        ];
        self.showFormDialog("Add a reading to " + proposalItem.label, fields, function (formValues) {
            formValues.entry = proposalItem.label;
            Semantizer.changeProposalByHand("add_reading", formValues, self.closeSmallDialog);
        });
    };

    self.showRemoveReadingDialog = function (proposalId) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var proposalItem = Semantizer_Classes.getProposalItem(proposalId);
        var readingLabels = Semantizer_Classes.getReadings(proposalItem).map((reading) => reading.label);
        var fields = [{ name: "reading", label: "Reading to remove", kind: "select", options: readingLabels }];
        self.showFormDialog("Remove a reading of " + proposalItem.label, fields, function (formValues) {
            Semantizer.changeProposalByHand("remove_reading", { entry: proposalItem.label, reading: formValues.reading }, self.closeSmallDialog);
        });
    };

    // a local class of the ontology between an upper class and proposals, as a client above reseller and individual customer:
    // its label, then its superclass in the tree of the upper ontologies
    self.showAddLocalClassDialog = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var fields = [
            { name: "newLabel", label: "Label", kind: "text" },
            { name: "definition", label: "Definition", kind: "textarea" },
        ];
        self.showFormDialog("Add a local class", fields, function (formValues) {
            var treeOptions = {
                selectTreeNodeFn: function (event, jstreeSelection) {
                    self.addLocalClassUnderSelectedSuperClass(formValues, jstreeSelection);
                },
            };
            self.showTermChoiceDialog("Superclass of " + formValues.newLabel, [], "classes", "Classes", treeOptions);
        });
    };

    // localClassFormValues: the label and definition of the local class, from the form of showAddLocalClassDialog
    self.addLocalClassUnderSelectedSuperClass = function (localClassFormValues, jstreeSelection) {
        var treeNodeData = jstreeSelection.node.data || {};
        if (!treeNodeData.termIri) {
            return;
        }
        localClassFormValues.superClassIri = treeNodeData.termIri;
        Semantizer.changeProposalByHand("add_local_class", localClassFormValues, self.closeSmallDialog);
    };

    // a relation the AI missed between two classes of the graph, on a foreign key checked in the data or on a row holding
    // both; its property is chosen after, as for any relation
    self.showAddRelationDialog = function (isOnSameRow) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        Semantizer_DataInput.loadCurrentDatabaseColumns(function (error, columnsByTable) {
            if (error) {
                return MainController.errorAlert(error);
            }
            var classLabels = Object.keys(Semantizer_Relations.classNodeIdByClassLabel).sort();
            var tableNames = Object.keys(columnsByTable).sort();
            var fields = [
                { name: "fromClass", label: "From the class", kind: "select", options: classLabels },
                { name: "toClass", label: "To the class", kind: "select", options: classLabels },
            ];
            if (isOnSameRow) {
                fields.push({ name: "sameRowTable", label: "Table whose rows hold both", kind: "select", options: tableNames });
            } else {
                fields.push(
                    { name: "table", label: "Table of the key", kind: "select", options: tableNames },
                    { name: "column", label: "Its column", kind: "select", getOptions: (formValues) => columnsByTable[formValues.table] || [] },
                    { name: "referencedTable", label: "Table it points at", kind: "select", options: tableNames },
                    { name: "referencedColumn", label: "Column it points at", kind: "select", getOptions: (formValues) => columnsByTable[formValues.referencedTable] || [] },
                );
            }
            self.showFormDialog("Add a relation", fields, function (formValues) {
                var relationInput = { fromClass: formValues.fromClass, toClass: formValues.toClass };
                if (isOnSameRow) {
                    relationInput.sameRowTable = formValues.sameRowTable;
                } else {
                    relationInput.table = formValues.table;
                    relationInput.columns = [formValues.column];
                    relationInput.referencedTable = formValues.referencedTable;
                    relationInput.referencedColumns = [formValues.referencedColumn];
                }
                Semantizer.changeProposalByHand("add_link", relationInput, self.closeSmallDialog);
            });
        });
    };

    // the upper ontologies the proposals are classified in: the imports of the source small enough to be read whole
    self.getUpperOntologies = function () {
        var upperOntologies = [];
        AIColumnClassSuggestion.getImportsSortedByAbstraction(Semantizer.currentSource).forEach(function (importSource) {
            var ontologyModel = Config.ontologiesVocabularyModels[importSource];
            if (!Config.sources[importSource] || (ontologyModel && ontologyModel.classesCount > AIColumnClassSuggestion.maxClassesPerOntology)) {
                return;
            }
            upperOntologies.push(importSource);
        });
        return upperOntologies;
    };

    // a tree in a dialog: the AI proposal with its probabilities first, then the terms of each upper ontology, filtered
    // by the search field
    self.showTermChoiceDialog = function (title, aiProposalTreeNodes, termKind, rootLabel, treeOptions) {
        var classColor = Semantizer_Classes.getLegendItem("Class").color;
        var jstreeNodes = [{ id: "aiProposal", parent: "#", text: self.getTermChoiceRootHtml("AI proposal", classColor), data: {} }];
        jstreeNodes = jstreeNodes.concat(aiProposalTreeNodes);
        jstreeNodes.push({ id: "terms", parent: "#", text: self.getTermChoiceRootHtml(rootLabel, classColor), data: {} });
        var upperOntologies = self.getUpperOntologies();
        // the page of the workflow loads no ontology model of its own
        OntologyModels.registerSourcesModel(upperOntologies, null, function (error) {
            if (error) {
                return MainController.errorAlert(error);
            }
            self.openTermChoiceTree(title, jstreeNodes, upperOntologies, termKind, treeOptions);
        });
    };

    self.getTermChoiceRootHtml = function (label, classColor) {
        var rootSpan = $("<span>").css({ "font-weight": "bold", color: classColor }).text(label);
        return rootSpan[0].outerHTML;
    };

    self.openTermChoiceTree = function (title, jstreeNodes, upperOntologies, termKind, treeOptions) {
        var classColor = Semantizer_Classes.getLegendItem("Class").color;
        upperOntologies.forEach(function (upperOntology) {
            jstreeNodes.push({ id: upperOntology, parent: "terms", text: AIColumnClassSuggestion.getTreeNodeText(upperOntology, classColor), data: {} });
            var ontologyModel = Config.ontologiesVocabularyModels[upperOntology];
            var termsByIri = ontologyModel && ontologyModel[termKind] ? ontologyModel[termKind] : {};
            var terms = Object.values(termsByIri);
            terms.sort((term, otherTerm) => String(term.label).localeCompare(String(otherTerm.label)));
            terms.forEach(function (term) {
                jstreeNodes.push({
                    // one IRI may be listed by several upper ontologies
                    id: upperOntology + "|" + term.id,
                    parent: upperOntology,
                    text: AIColumnClassSuggestion.getTreeNodeText(term.label || term.id, classColor),
                    data: { termIri: term.id },
                });
            });
        });
        var treeDivId = "semantizer_termChoiceTreeDiv";
        // the search bar of the Mapping Modeler class tree
        var searchInput = $("<input style='width: 280px; height: 33.5px; border-bottom-left-radius: 14px; border-top-left-radius: 14px'>");
        var searchButton = $("<button class='search-icon slsv-invisible-button' style='margin-top: 4px; height: 20px; width: 20px'></button>");
        var searchBar = $("<div class='input-group mb-3'>").append(
            $("<div class='input-group-prepend'>").append(searchInput),
            $("<div class='SearchButtonIconRight border-without-raduis-theme1' style='height: 33.5px; padding-left: 7px; padding-right: 5px'>").append(searchButton),
        );
        $("#smallDialogDiv").empty().append(searchBar, $("<div style='max-height: 60vh; overflow: auto'>").attr("id", treeDivId));
        // as in the Mapping Modeler class tree: every source open, the search keeps only the matching classes
        treeOptions.openAll = true;
        treeOptions.searchPlugin = { show_only_matches: true };
        // opened once the tree is drawn, or it is centered on its empty size
        JstreeWidget.loadJsTree(treeDivId, jstreeNodes, treeOptions, function () {
            UI.openDialog("smallDialogDiv", { title: title });
            UI.clampAndCenterDialog("smallDialogDiv");
        });
        searchInput.on("keyup", function () {
            self.searchTermChoiceTree(treeDivId, searchInput);
        });
        searchButton.on("click", function () {
            self.searchTermChoiceTree(treeDivId, searchInput);
        });
    };

    self.searchTermChoiceTree = function (treeDivId, searchInput) {
        $("#" + treeDivId)
            .jstree(true)
            .search(searchInput.val());
    };

    self.closeSmallDialog = function () {
        $("#smallDialogDiv").dialog("close");
    };

    // the class of a proposal item, chosen in the AI proposal or among the classes of the upper ontologies: a class of the upper
    // ontologies is a superclass of the new class, or the class itself from the context menu
    self.showClassChoiceDialog = function (proposalId) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var proposalItem = Semantizer_Classes.getProposalItem(proposalId);
        var readingIndex = Semantizer_Classes.getReadingIndexToChange(proposalItem);
        var reading = Semantizer_Classes.getReadings(proposalItem)[readingIndex];
        var classification = Semantizer_Classes.getReadingClassification(proposalItem, readingIndex);
        var classColor = Semantizer_Classes.getLegendItem("Class").color;
        var aiProposalTreeNodes = [];
        if (classification.classKind == "existingClass") {
            var existingClassText = "is " + Semantizer_Classes.getSourcePrefixedLabel(classification.classSource, classification.classLabel);
            aiProposalTreeNodes.push({
                id: "aiProposal|existingClass",
                parent: "aiProposal",
                text: AIColumnClassSuggestion.getTreeNodeText(existingClassText, classColor),
                data: { isExistingClass: true },
            });
        }
        var parentOptions = classification.classKind == "newClass" ? classification.parentOptions : [];
        parentOptions.forEach(function (parentOption, parentOptionIndex) {
            var parentOptionText =
                "subclass of " + Semantizer_Classes.getSourcePrefixedLabel(parentOption.parentSource, parentOption.parentLabel) + AIColumnClassSuggestion.getProbabilityText(parentOption);
            aiProposalTreeNodes.push({
                id: "aiProposal|" + parentOptionIndex,
                parent: "aiProposal",
                text: AIColumnClassSuggestion.getTreeNodeText(parentOptionText, classColor, parentOption.definition),
                data: { superClassId: parentOption.parentId },
            });
        });
        var classChoice = { proposalItem: proposalItem, reading: reading, classification: classification, parentOptions: parentOptions };
        var treeOptions = {
            selectTreeNodeFn: function (event, jstreeSelection) {
                self.applyClassTreeSelection(classChoice, jstreeSelection);
            },
            contextMenu: function (treeNode) {
                return self.getClassTreeContextMenu(classChoice, treeNode);
            },
        };
        self.showTermChoiceDialog("Class of " + proposalItem.label, aiProposalTreeNodes, "classes", "Classes", treeOptions);
    };

    // classChoice: { proposalItem, reading, classification, parentOptions } of showClassChoiceDialog
    self.applyClassChoice = function (classChoice, superClassId) {
        var classDecisionInput = { entry: classChoice.proposalItem.label, reading: classChoice.reading.label, superClass: superClassId };
        Semantizer.changeProposalByHand("apply_decision", classDecisionInput, self.closeSmallDialog);
    };

    self.chooseExistingClass = function (classChoice, classIri) {
        Semantizer.changeProposalByHand("update_class", { entry: classChoice.proposalItem.label, reading: classChoice.reading.label, existingClassIri: classIri }, function () {
            self.applyClassChoice(classChoice, null);
        });
    };

    self.applyClassTreeSelection = function (classChoice, jstreeSelection) {
        var treeNodeData = jstreeSelection.node.data || {};
        if (treeNodeData.isExistingClass) {
            self.applyClassChoice(classChoice, null);
        } else if (treeNodeData.superClassId) {
            self.applyClassChoice(classChoice, treeNodeData.superClassId);
        } else if (treeNodeData.termIri && classChoice.classification.classKind != "newClass") {
            // an imported or unclassified class takes no superclass: the class picked becomes the class itself
            self.chooseExistingClass(classChoice, treeNodeData.termIri);
        } else if (treeNodeData.termIri) {
            var isProposedSuperClass = classChoice.parentOptions.some((parentOption) => parentOption.parentId == treeNodeData.termIri);
            if (isProposedSuperClass) {
                return self.applyClassChoice(classChoice, treeNodeData.termIri);
            }
            var superClassOptionInput = {
                entry: classChoice.proposalItem.label,
                reading: classChoice.reading.label,
                superClassIri: treeNodeData.termIri,
                probability: 0,
                impact: "chosen by the user",
            };
            Semantizer.changeProposalByHand("add_superclass_option", superClassOptionInput, function () {
                self.applyClassChoice(classChoice, treeNodeData.termIri);
            });
        }
    };

    self.getClassTreeContextMenu = function (classChoice, treeNode) {
        var contextMenuItems = {};
        if (treeNode.data && treeNode.data.superClassId) {
            contextMenuItems.removeOption = {
                label: "Remove this option",
                action: function () {
                    Semantizer.changeProposalByHand(
                        "remove_superclass_option",
                        { entry: classChoice.proposalItem.label, reading: classChoice.reading.label, superClass: treeNode.data.superClassId },
                        self.closeSmallDialog,
                    );
                },
            };
        }
        if (treeNode.data && treeNode.data.termIri) {
            contextMenuItems.isTheClass = {
                label: "Is the class itself",
                action: function () {
                    self.chooseExistingClass(classChoice, treeNode.data.termIri);
                },
            };
        }
        return contextMenuItems;
    };

    // the property of a relation, chosen in the AI proposal or among the object properties of the upper ontologies, in
    // its direction or, from the context menu, the other way
    self.showPropertyChoiceDialog = function (relationId) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var relation = self.getRelation(relationId);
        var propertyColor = AIMappingModeler.propertyColor;
        var aiProposalTreeNodes = Semantizer_Relations.getPossiblePropertyOptions(relation).map(function (propertyOption, propertyOptionIndex) {
            var optionText =
                Semantizer_Relations.getSuperClassAssumptionText(propertyOption) +
                Semantizer_Classes.getSourcePrefixedLabel(propertyOption.propertySource, propertyOption.propertyLabel) +
                (propertyOption.inverse ? " (inverse)" : "") +
                AIColumnClassSuggestion.getProbabilityText(propertyOption);
            var proposalNode = {
                id: "aiProposal|" + propertyOptionIndex,
                parent: "aiProposal",
                text: AIColumnClassSuggestion.getTreeNodeText(optionText, propertyColor, propertyOption.reason),
                data: { propertyIri: propertyOption.propertyIri },
            };
            return proposalNode;
        });
        var treeOptions = {
            selectTreeNodeFn: function (event, jstreeSelection) {
                self.applyPropertyTreeSelection(relation, jstreeSelection);
            },
            contextMenu: function (treeNode) {
                return self.getPropertyTreeContextMenu(relation, treeNode);
            },
        };
        self.showTermChoiceDialog("Property of " + relation.fromClass + " -> " + relation.toClass, aiProposalTreeNodes, "properties", "Properties", treeOptions);
    };

    self.applyRelationPropertyChoice = function (relation, propertyIri) {
        Semantizer.changeProposalByHand("apply_link_decision", { link: relation.id, property: propertyIri }, self.closeSmallDialog);
    };

    self.chooseRelationProperty = function (relation, propertyIri, isInverse) {
        var existingPropertyOption = relation.propertyOptions.find((option) => option.propertyIri == propertyIri);
        if (existingPropertyOption && existingPropertyOption.inverse == isInverse) {
            return self.applyRelationPropertyChoice(relation, propertyIri);
        }
        var propertyOptionInput = { link: relation.id, propertyIri: propertyIri, probability: 0, inverse: isInverse };
        // an option takes one direction: the other one replaces it
        if (existingPropertyOption) {
            return Semantizer.changeProposalByHand("remove_link_property_option", { link: relation.id, property: propertyIri }, function () {
                self.addRelationPropertyOption(relation, propertyOptionInput);
            });
        }
        self.addRelationPropertyOption(relation, propertyOptionInput);
    };

    self.addRelationPropertyOption = function (relation, propertyOptionInput) {
        Semantizer.changeProposalByHand("add_link_property_option", propertyOptionInput, function () {
            self.applyRelationPropertyChoice(relation, propertyOptionInput.propertyIri);
        });
    };

    self.applyPropertyTreeSelection = function (relation, jstreeSelection) {
        var treeNodeData = jstreeSelection.node.data || {};
        if (treeNodeData.propertyIri) {
            self.applyRelationPropertyChoice(relation, treeNodeData.propertyIri);
        } else if (treeNodeData.termIri) {
            self.chooseRelationProperty(relation, treeNodeData.termIri, false);
        }
    };

    self.getPropertyTreeContextMenu = function (relation, treeNode) {
        var contextMenuItems = {};
        if (treeNode.data && treeNode.data.termIri) {
            contextMenuItems.inverse = {
                label: "Choose, the other way",
                action: function () {
                    self.chooseRelationProperty(relation, treeNode.data.termIri, true);
                },
            };
        }
        return contextMenuItems;
    };

    return self;
})();

export default Semantizer_GraphPopupMenu;
window.Semantizer_GraphPopupMenu = Semantizer_GraphPopupMenu;
