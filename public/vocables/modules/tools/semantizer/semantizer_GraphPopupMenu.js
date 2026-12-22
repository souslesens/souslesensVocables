import JstreeWidget from "../../uiWidgets/jstreeWidget.js";
import common from "../../shared/common.js";
import CommonBotFunctions from "../../bots/_commonBotFunctions.js";
import Semantizer_Classes from "./semantizer_Classes.js";

/**
 * The right click menu of the Semantizer graph and the dialogs of the changes made by hand.
 * @module Semantizer_GraphPopupMenu
 */
var Semantizer_GraphPopupMenu = (function () {
    var self = {};

    self.termChoiceTreeColor = Semantizer_Classes.classColorByStep.upperClass;

    // the right click on a class or a relation edge, or on the blank canvas to add one: the changes the user makes by hand
    self.showGraphPopupMenu = function (nodeOrEdge, point, event) {
        var proposalItem = Semantizer_Classes.getNodeProposalItem(nodeOrEdge);
        // on an edge drawing several relations, the one open on the card, else the first
        var edgeRelations = nodeOrEdge && nodeOrEdge.data && nodeOrEdge.data.relations ? nodeOrEdge.data.relations : [];
        var cardRelationId = Semantizer_RelationCard.currentRelationCard ? Semantizer_RelationCard.currentRelationCard.relationId : null;
        var menuRelation = edgeRelations.find((edgeRelation) => edgeRelation.id == cardRelationId) || edgeRelations[0] || null;
        var stepName = Semantizer.workflowSteps[Semantizer.currentStepIndex].aiProposalsKey;
        var popupMenuHtml = "";
        if (proposalItem) {
            var proposalIdArgument = self.getOnclickArgument(proposalItem.id);
            popupMenuHtml += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showClassChoiceDialog(' + proposalIdArgument + ')">Choose the class</span>';
            popupMenuHtml += '    <span class="popupMenuItem" onclick="Semantizer_Classes.renameClass(' + proposalIdArgument + ')">Rename</span>';
            popupMenuHtml += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showClassDefinitionDialog(' + proposalIdArgument + ')">Definition</span>';
            popupMenuHtml += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showClassTablesDialog(' + proposalIdArgument + ')">Tables</span>';
            popupMenuHtml += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showAddReadingDialog(' + proposalIdArgument + ')">Add a reading</span>';
            if (proposalItem.readings.length > 1) {
                popupMenuHtml += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showRemoveReadingDialog(' + proposalIdArgument + ')">Remove a reading</span>';
            }
            popupMenuHtml += '    <span class="popupMenuItem" onclick="Semantizer_Classes.removeProposalItem(' + proposalIdArgument + ')">Remove</span>';
        } else if (menuRelation) {
            var edgeIdArgument = self.getOnclickArgument(nodeOrEdge.id);
            var relationIdArgument = self.getOnclickArgument(menuRelation.id);
            popupMenuHtml += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.openRelationCardFromMenu(' + edgeIdArgument + ", " + relationIdArgument + ')">Property details</span>';
            popupMenuHtml += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showPropertyChoiceDialog(' + relationIdArgument + ')">Choose the property</span>';
            popupMenuHtml += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.removeRelation(' + relationIdArgument + ')">Remove</span>';
        } else if (stepName == "links") {
            popupMenuHtml += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showAddRelationDialog(false)">Add a relation on a key</span>';
            popupMenuHtml += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showAddRelationDialog(true)">Add a relation on a row</span>';
        } else if (stepName != "mapping") {
            popupMenuHtml +=
                '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showAddClassDialog()">Add ' + (stepName == "orchestrations" ? "an orchestration class" : "a class") + "</span>";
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

    self.openRelationCardFromMenu = function (edgeId, relationId) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var relationVisEdge = Semantizer.stepGraph.data.edges.get(edgeId);
        if (!relationVisEdge || !Semantizer_Relations.getRelation(relationId)) {
            return;
        }
        Semantizer_RelationCard.openRelationCard(relationId, relationVisEdge.data, null);
    };

    self.removeRelation = function (relationId) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var relation = Semantizer_Relations.getRelation(relationId);
        if (!relation) {
            return;
        }
        if (!confirm("Remove the relation " + Semantizer_Relations.getRelationLabel(relation) + " from the proposals?")) {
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
                var tablesListDiv = $("<div>");
                var tableSelect = $("<select>");
                field.options.forEach((option) => tableSelect.append($("<option>").val(option).text(option)));
                var addTableButton = $("<button type='button' class='slsv-button-1'>").text("Add the table");
                addTableButton.on("click", function () {
                    if (formInputs.tablesByFieldName[field.name].indexOf(tableSelect.val()) < 0) {
                        formInputs.tablesByFieldName[field.name].push(tableSelect.val());
                    }
                    self.drawFormTables(tablesListDiv, formInputs.tablesByFieldName[field.name]);
                });
                self.drawFormTables(tablesListDiv, formInputs.tablesByFieldName[field.name]);
                fieldLabel.append(tablesListDiv, $("<div style='display: flex; gap: 4px'>").append(tableSelect, addTableButton));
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
    self.drawFormTables = function (tablesListDiv, tables) {
        tablesListDiv.empty();
        tables.forEach(function (table, tableIndex) {
            var removeButton = $("<button type='button' class='slsv-invisible-button'>").text(" x");
            removeButton.on("click", function () {
                tables.splice(tableIndex, 1);
                self.drawFormTables(tablesListDiv, tables);
            });
            tablesListDiv.append($("<div>").append($("<span>").text((tableIndex == 0 ? "main: " : "") + table), removeButton));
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

    // the tables of a class; once relations exist, the server computes them again from these tables
    self.showClassTablesDialog = function (proposalId) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var proposalItem = Semantizer_Classes.getProposalItem(proposalId);
        if (!proposalItem) {
            return;
        }
        Semantizer_DataInput.loadCurrentDatabaseColumns(function (error, columnsByTable) {
            if (error) {
                return MainController.errorAlert(error);
            }
            var currentTables = Semantizer_Classes.getProposalTablesOrColumns(proposalItem).filter((tableOrColumnName) => Object.hasOwn(columnsByTable, tableOrColumnName));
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
        if (!proposalItem) {
            return;
        }
        var reading = Semantizer_Classes.getReadingToChange(proposalItem);
        var fields = [{ name: "definition", label: "Definition of the class of " + proposalItem.label, kind: "textarea", value: reading.definition || proposalItem.definition }];
        self.showFormDialog("Definition of " + proposalItem.label, fields, function (formValues) {
            Semantizer.changeProposalByHand("update_class", { entry: proposalItem.label, reading: reading.label, definition: formValues.definition }, self.closeSmallDialog);
        });
    };

    // another reading of what one row of the proposal denotes; its superclass is chosen after, as for any class
    self.showAddReadingDialog = function (proposalId) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var proposalItem = Semantizer_Classes.getProposalItem(proposalId);
        if (!proposalItem) {
            return;
        }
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
        if (!proposalItem) {
            return;
        }
        var readingLabels = proposalItem.readings.map((reading) => reading.label);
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
        var classNodes = Semantizer.stepGraph.data.nodes.get({ filter: (node) => Boolean(node.data && node.data.classLabel) });
        var classLabels = classNodes.map((classNode) => classNode.data.classLabel);
        classLabels.sort();
        Semantizer_DataInput.loadCurrentDatabaseColumns(function (error, columnsByTable) {
            if (error) {
                return MainController.errorAlert(error);
            }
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

    // the limit the AI Mapping Modeler applies to the upper ontologies it sends to the server
    self.maxClassesPerOntology = 1000;
    self.fullProbability = 100;

    // a probability the model is sure of is not shown
    self.getProbabilityText = function (proposalOption) {
        var probabilityText = proposalOption.probability < self.fullProbability ? " " + proposalOption.probability + " %" : "";
        return probabilityText;
    };

    // a label of the model, never read as html, with its definition on hover
    self.getTreeNodeText = function (label, color, definition) {
        var nodeSpan = $("<span>")
            .css("color", color)
            .attr("title", definition || "")
            .text(label);
        var nodeText = nodeSpan[0].outerHTML;
        return nodeText;
    };

    // the upper ontologies the proposals are classified in: the imports of the source small enough to be read whole
    self.getUpperOntologies = function () {
        var upperOntologies = [];
        common.getImportsSortedByAbstraction(Semantizer.currentSource).forEach(function (importSource) {
            var ontologyModel = Config.ontologiesVocabularyModels[importSource];
            if (!Config.sources[importSource] || (ontologyModel && ontologyModel.classesCount > self.maxClassesPerOntology)) {
                return;
            }
            upperOntologies.push(importSource);
        });
        return upperOntologies;
    };

    // a tree in a dialog: the AI proposal with its probabilities first, then the terms of each upper ontology, filtered
    // by the search field; given a relation, only the properties whose domain and range fit it
    self.showTermChoiceDialog = function (title, aiProposalTreeNodes, termKind, termsRootLabel, treeOptions, relation) {
        var jstreeNodes = [{ id: "aiProposal", parent: "#", text: self.getTermChoiceRootHtml("AI proposal"), data: {} }];
        jstreeNodes = jstreeNodes.concat(aiProposalTreeNodes);
        jstreeNodes.push({ id: "terms", parent: "#", text: self.getTermChoiceRootHtml(termsRootLabel), data: {} });
        var upperOntologies = self.getUpperOntologies();
        // the page of the workflow loads no ontology model of its own
        OntologyModels.registerSourcesModel(upperOntologies, null, function (error) {
            if (error) {
                return MainController.errorAlert(error);
            }
            if (!relation) {
                return self.openTermChoiceTree(title, jstreeNodes, upperOntologies, termKind, treeOptions, null);
            }
            self.getFittingPropertyDirections(relation, function (error, fittingDirectionsByIri) {
                if (error) {
                    return MainController.errorAlert(error);
                }
                self.openTermChoiceTree(title, jstreeNodes, upperOntologies, termKind, treeOptions, fittingDirectionsByIri);
            });
        });
    };

    self.getTermChoiceRootHtml = function (label) {
        var rootSpan = $("<span>").css({ "font-weight": "bold", color: self.termChoiceTreeColor }).text(label);
        return rootSpan[0].outerHTML;
    };

    self.openTermChoiceTree = function (title, jstreeNodes, upperOntologies, termKind, treeOptions, fittingDirectionsByIri) {
        upperOntologies.forEach(function (upperOntology) {
            jstreeNodes.push({ id: upperOntology, parent: "terms", text: self.getTreeNodeText(upperOntology, self.termChoiceTreeColor), data: {} });
            var ontologyModel = Config.ontologiesVocabularyModels[upperOntology];
            var termsByIri = ontologyModel && ontologyModel[termKind] ? ontologyModel[termKind] : {};
            var constraintsByPropertyIri = ontologyModel && ontologyModel.constraints ? ontologyModel.constraints : {};
            var terms = Object.values(termsByIri);
            terms.sort((term, otherTerm) => String(term.label).localeCompare(String(otherTerm.label)));
            terms.forEach(function (term) {
                // a property with neither domain nor range in the model fits any relation, either way
                var hasConstraints = Boolean(constraintsByPropertyIri[term.id]);
                var fittingDirections = fittingDirectionsByIri ? fittingDirectionsByIri[term.id] : null;
                if (fittingDirectionsByIri && hasConstraints && !fittingDirections) {
                    return;
                }
                var isInverseOnly = Boolean(fittingDirections) && !fittingDirections.isForward;
                var fitsBothWays = !fittingDirections || (fittingDirections.isForward && fittingDirections.isInverse);
                var termText = (term.label || term.id) + (isInverseOnly ? " (inverse)" : "");
                jstreeNodes.push({
                    // one IRI may be listed by several upper ontologies
                    id: upperOntology + "|" + term.id,
                    parent: upperOntology,
                    text: self.getTreeNodeText(termText, self.termChoiceTreeColor),
                    data: { termIri: term.id, isInverseOnly: isInverseOnly, fitsBothWays: fitsBothWays },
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
        if (!proposalItem) {
            return;
        }
        var reading = Semantizer_Classes.getReadingToChange(proposalItem);
        var classification = Semantizer_Classes.getReadingClassification(proposalItem, reading.id);
        var aiProposalTreeNodes = [];
        if (classification.classKind == "existingClass") {
            var existingClassText = "is " + Semantizer_Classes.getSourcePrefixedLabel(classification.classSource, classification.classLabel);
            aiProposalTreeNodes.push({
                id: "aiProposal|existingClass",
                parent: "aiProposal",
                text: self.getTreeNodeText(existingClassText, self.termChoiceTreeColor),
                data: { isExistingClass: true },
            });
        }
        var parentOptions = classification.classKind == "newClass" ? classification.parentOptions : [];
        parentOptions.forEach(function (parentOption, parentOptionIndex) {
            var parentOptionText = "subclass of " + Semantizer_Classes.getSourcePrefixedLabel(parentOption.parentSource, parentOption.parentLabel) + self.getProbabilityText(parentOption);
            aiProposalTreeNodes.push({
                id: "aiProposal|" + parentOptionIndex,
                parent: "aiProposal",
                text: self.getTreeNodeText(parentOptionText, self.termChoiceTreeColor, parentOption.definition),
                data: { superClassId: parentOption.parentId },
            });
        });
        var classChoice = { proposalItem: proposalItem, reading: reading, classification: classification };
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

    // classChoice: { proposalItem, reading, classification } of showClassChoiceDialog
    self.applyClassChoice = function (classChoice, superClassId) {
        Semantizer.applyClassDecision(classChoice.proposalItem, { readingId: classChoice.reading.id, superClassId: superClassId }, null, self.closeSmallDialog);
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
            var isProposedSuperClass = classChoice.classification.parentOptions.some((parentOption) => parentOption.parentId == treeNodeData.termIri);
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
        var relation = Semantizer_Relations.getRelation(relationId);
        if (!relation) {
            return;
        }
        var propertyColor = Semantizer.relationEdgeStyle.focusedColor;
        var aiProposalTreeNodes = Semantizer_Relations.getPropertyOptionsAllowedByDecidedSuperClasses(relation).map(function (propertyOption, propertyOptionIndex) {
            var optionText =
                Semantizer_Relations.getSuperClassAssumptionText(propertyOption) +
                Semantizer_Classes.getSourcePrefixedLabel(propertyOption.propertySource, propertyOption.propertyLabel) +
                (propertyOption.inverse ? " (inverse)" : "") +
                self.getProbabilityText(propertyOption);
            var aiProposalTreeNode = {
                id: "aiProposal|" + propertyOptionIndex,
                parent: "aiProposal",
                text: self.getTreeNodeText(optionText, propertyColor, propertyOption.reason),
                data: { propertyIri: propertyOption.propertyIri },
            };
            return aiProposalTreeNode;
        });
        var treeOptions = {
            selectTreeNodeFn: function (event, jstreeSelection) {
                self.applyPropertyTreeSelection(relation, jstreeSelection);
            },
            contextMenu: function (treeNode) {
                return self.getPropertyTreeContextMenu(relation, treeNode);
            },
        };
        self.showTermChoiceDialog("Property of " + Semantizer_Relations.getRelationLabel(relation), aiProposalTreeNodes, "properties", "Properties", treeOptions, relation);
    };

    // { propertyIri: { isForward, isInverse } } of the object properties whose domain and range hold the decided classes
    // of the relation ends or their ancestors, from its first class to its second, or the other way; an undecided end
    // fits any domain or range
    self.getFittingPropertyDirections = function (relation, callback) {
        var fromClassIri = Semantizer_Relations.getDecidedClassIri(relation.fromClass);
        var toClassIri = Semantizer_Relations.getDecidedClassIri(relation.toClass);
        if (!fromClassIri && !toClassIri) {
            return callback(null, null);
        }
        var relationDirections = [
            { directionKey: "isForward", domainClassIri: fromClassIri, rangeClassIri: toClassIri },
            { directionKey: "isInverse", domainClassIri: toClassIri, rangeClassIri: fromClassIri },
        ];
        var fittingDirectionsByIri = {};
        async.eachSeries(
            relationDirections,
            function (relationDirection, callbackEach) {
                OntologyModels.getAllowedPropertiesBetweenNodes(
                    Semantizer.currentSource,
                    relationDirection.domainClassIri,
                    relationDirection.rangeClassIri,
                    { keepSuperClasses: true },
                    function (error, allowedProperties) {
                        if (error) {
                            return callbackEach(error);
                        }
                        // its buckets: both ends match, one matches and the other is not declared, none declared
                        Object.values(allowedProperties.constraints).forEach(function (constraintsByPropertyIri) {
                            Object.keys(constraintsByPropertyIri).forEach(function (propertyIri) {
                                if (!fittingDirectionsByIri[propertyIri]) {
                                    fittingDirectionsByIri[propertyIri] = {};
                                }
                                fittingDirectionsByIri[propertyIri][relationDirection.directionKey] = true;
                            });
                        });
                        callbackEach();
                    },
                );
            },
            function (error) {
                callback(error, fittingDirectionsByIri);
            },
        );
    };

    self.chooseRelationProperty = function (relation, propertyIri, isInverse) {
        var existingPropertyOption = relation.propertyOptions.find((propertyOption) => propertyOption.propertyIri == propertyIri);
        if (existingPropertyOption && existingPropertyOption.inverse == isInverse) {
            return Semantizer_Relations.applyRelationDecision(relation, propertyIri, self.closeSmallDialog);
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
            Semantizer_Relations.applyRelationDecision(relation, propertyOptionInput.propertyIri, self.closeSmallDialog);
        });
    };

    self.applyPropertyTreeSelection = function (relation, jstreeSelection) {
        var treeNodeData = jstreeSelection.node.data || {};
        if (treeNodeData.propertyIri) {
            Semantizer_Relations.applyRelationDecision(relation, treeNodeData.propertyIri, self.closeSmallDialog);
        } else if (treeNodeData.termIri) {
            self.chooseRelationProperty(relation, treeNodeData.termIri, Boolean(treeNodeData.isInverseOnly));
        }
    };

    self.getPropertyTreeContextMenu = function (relation, treeNode) {
        var contextMenuItems = {};
        if (treeNode.data && treeNode.data.termIri && treeNode.data.fitsBothWays) {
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
