import JstreeWidget from "../../uiWidgets/jstreeWidget.js";
import AIMappingModeler from "../aiMappingModeler/aiMappingModeler.js";
import AIColumnClassSuggestion from "../aiMappingModeler/aiColumnClassSuggestion.js";

/**
 * The right click menu of the Semantizer graph and the dialogs of the changes made by hand.
 * @module Semantizer_GraphPopupMenu
 */
var Semantizer_GraphPopupMenu = (function () {
    var self = {};

    // the right click on an entry of the graph, or on a link of step 4: the changes the user makes by hand
    self.showGraphPopupMenu = function (nodeOrEdge, point, event) {
        self.popupMenuEntry = Semantizer_Classes.getNodeProposalItem(nodeOrEdge);
        // on an arrow drawing several links, the one open on the card, else the first
        var edgeLinks = nodeOrEdge ? Semantizer_Relations.relationsByEdgeId[nodeOrEdge.id] || [] : [];
        var cardLink = Semantizer_RelationCard.currentRelationCard ? Semantizer_RelationCard.currentRelationCard.relation : null;
        self.popupMenuLink = edgeLinks.indexOf(cardLink) > -1 ? cardLink : edgeLinks[0] || null;
        self.popupMenuArrowId = nodeOrEdge ? nodeOrEdge.id : null;
        var aiProposalsKey = Semantizer.workflowSteps[Semantizer.currentStepIndex].aiProposalsKey;
        var html = "";
        if (self.popupMenuEntry) {
            html += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showClassChoiceDialog()">Choose the class</span>';
            html += '    <span class="popupMenuItem" onclick="Semantizer_Classes.renameClass()">Rename</span>';
            html += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showDefinitionDialog()">Definition</span>';
            html += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showEntryTablesDialog()">Tables</span>';
            html += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showAddReadingDialog()">Add a reading</span>';
            if (Semantizer_Classes.getReadings(self.popupMenuEntry).length > 1) {
                html += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showRemoveReadingDialog()">Remove a reading</span>';
            }
            html += '    <span class="popupMenuItem" onclick="Semantizer_Classes.removeProposalItem()">Remove</span>';
        } else if (self.popupMenuLink) {
            html += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showLinkPropertyDetails()">Property details</span>';
            html += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showPropertyChoiceDialog()">Choose the property</span>';
            html += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.removeLink()">Remove</span>';
        } else if (aiProposalsKey == "links") {
            html += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showAddLinkDialog(false)">Add a relation on a key</span>';
            html += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showAddLinkDialog(true)">Add a relation on a row</span>';
        } else if (aiProposalsKey != "mapping") {
            html += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showAddEntryDialog()">Add ' + (aiProposalsKey == "events" ? "an orchestration class" : "a class") + "</span>";
            html += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showAddLocalClassDialog()">Add a local class above classes</span>';
        } else {
            return;
        }
        $("#popupMenuWidgetDiv").html(html);
        point.x = event.x;
        point.y = event.y;
        PopupMenuWidget.showPopup(point, "popupMenuWidgetDiv");
    };

    self.showLinkPropertyDetails = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var linkArrow = Semantizer_Relations.relationEdges.find((shownArrow) => shownArrow.id == self.popupMenuArrowId);
        Semantizer_Classes.currentClassCard = null;
        Semantizer_RelationCard.currentRelationCard = {
            relation: self.popupMenuLink,
            edgeRelations: Semantizer_Relations.relationsByEdgeId[linkArrow.id],
            superClassAssumption: linkArrow.superClassAssumption,
        };
        Semantizer_RelationCard.renderRelationCard();
    };

    self.removeLink = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var link = self.popupMenuLink;
        if (!confirm("Remove the relation " + link.fromClass + " -> " + link.toClass + " from the proposals?")) {
            return;
        }
        Semantizer.changeProposalByHand("remove_link", { link: link.id });
    };

    // a form in the small dialog, its values given to onValidate by field name. A field is { name, label, kind, value,
    // options }: kind "text", "textarea", "select" (options, or getOptions(values) read again when another select
    // changes), or "tables", an ordered list of tables, the main one first
    self.showFormDialog = function (title, fields, onValidate) {
        var form = $("<div style='display: flex; flex-direction: column; gap: 8px; min-width: 420px'>");
        var formState = { fields: fields, tablesByField: {}, inputsByName: {} };
        fields.forEach(function (field) {
            var row = $("<label style='display: flex; flex-direction: column'>").append($("<span>").text(field.label));
            if (field.kind == "tables") {
                formState.tablesByField[field.name] = (field.value || []).slice();
                var tablesList = $("<div>");
                var tableSelect = $("<select>");
                field.options.forEach((option) => tableSelect.append($("<option>").val(option).text(option)));
                var addButton = $("<button type='button' class='slsv-button-1'>").text("Add the table");
                addButton.on("click", function () {
                    if (formState.tablesByField[field.name].indexOf(tableSelect.val()) < 0) {
                        formState.tablesByField[field.name].push(tableSelect.val());
                    }
                    self.drawFormTables(tablesList, formState.tablesByField[field.name]);
                });
                self.drawFormTables(tablesList, formState.tablesByField[field.name]);
                row.append(tablesList, $("<div style='display: flex; gap: 4px'>").append(tableSelect, addButton));
            } else if (field.kind == "select") {
                formState.inputsByName[field.name] = $("<select>");
                row.append(formState.inputsByName[field.name]);
            } else {
                formState.inputsByName[field.name] = field.kind == "textarea" ? $("<textarea rows='4'>") : $("<input type='text'>");
                formState.inputsByName[field.name].val(field.value || "");
                row.append(formState.inputsByName[field.name]);
            }
            form.append(row);
        });
        var selectFields = fields.filter((field) => field.kind == "select");
        selectFields.forEach((field) => self.fillFormSelect(formState, field, self.readFormValues(formState)));
        // a select depending on another one follows its change
        selectFields.forEach(function (field) {
            formState.inputsByName[field.name].on("change", function () {
                selectFields.forEach(function (otherField) {
                    if (otherField != field && otherField.getOptions) {
                        self.fillFormSelect(formState, otherField, self.readFormValues(formState));
                    }
                });
            });
        });
        var validateButton = $("<button type='button' class='slsv-button-1'>").text("OK");
        validateButton.on("click", function () {
            onValidate(self.readFormValues(formState));
        });
        form.append(validateButton);
        $("#smallDialogDiv").empty().append(form);
        UI.openDialog("smallDialogDiv", { title: title });
        UI.clampAndCenterDialog("smallDialogDiv");
    };

    // formState: { fields, tablesByField, inputsByName } of showFormDialog
    self.readFormValues = function (formState) {
        var values = {};
        formState.fields.forEach(function (field) {
            values[field.name] = field.kind == "tables" ? formState.tablesByField[field.name].slice() : formState.inputsByName[field.name].val();
        });
        return values;
    };

    self.fillFormSelect = function (formState, field, values) {
        var select = formState.inputsByName[field.name];
        var selectedValue = select.val() || field.value;
        var options = field.getOptions ? field.getOptions(values) : field.options;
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
    // as for any entry
    self.showAddEntryDialog = function () {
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
            self.showFormDialog("Add " + Semantizer.workflowSteps[Semantizer.currentStepIndex].entryLegend.toLowerCase(), fields, function (values) {
                Semantizer.changeProposalByHand("add_entry", values, self.closeChoiceDialog);
            });
        });
    };

    // the tables of an entry: changed on step 3, the links of step 4 are computed again from them
    self.showEntryTablesDialog = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var proposalItem = self.popupMenuEntry;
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
            self.showFormDialog("Tables of " + proposalItem.label, fields, function (values) {
                Semantizer.changeProposalByHand("set_entry_tables", { entry: proposalItem.label, tables: values.tables }, self.closeChoiceDialog);
            });
        });
    };

    self.showDefinitionDialog = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var proposalItem = self.popupMenuEntry;
        var reading = Semantizer_Classes.getReadings(proposalItem)[Semantizer_Classes.getReadingIndexToChange(proposalItem)];
        var fields = [{ name: "definition", label: "Definition of the class of " + proposalItem.label, kind: "textarea", value: reading.definition || proposalItem.definition }];
        self.showFormDialog("Definition of " + proposalItem.label, fields, function (values) {
            Semantizer.changeProposalByHand("update_class", { entry: proposalItem.label, reading: reading.label, definition: values.definition }, self.closeChoiceDialog);
        });
    };

    // another reading of what one row of the entry denotes; its superclass is chosen after, as for any class
    self.showAddReadingDialog = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var proposalItem = self.popupMenuEntry;
        var fields = [
            { name: "newLabel", label: "Label of the reading", kind: "text" },
            { name: "rowIs", label: "What one row is under this reading", kind: "textarea" },
            { name: "inData", label: "What in the data points to it", kind: "textarea" },
            { name: "definition", label: "Definition of its class", kind: "textarea" },
        ];
        self.showFormDialog("Add a reading to " + proposalItem.label, fields, function (values) {
            values.entry = proposalItem.label;
            Semantizer.changeProposalByHand("add_reading", values, self.closeChoiceDialog);
        });
    };

    self.showRemoveReadingDialog = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var proposalItem = self.popupMenuEntry;
        var readingLabels = Semantizer_Classes.getReadings(proposalItem).map((reading) => reading.label);
        var fields = [{ name: "reading", label: "Reading to remove", kind: "select", options: readingLabels }];
        self.showFormDialog("Remove a reading of " + proposalItem.label, fields, function (values) {
            Semantizer.changeProposalByHand("remove_reading", { entry: proposalItem.label, reading: values.reading }, self.closeChoiceDialog);
        });
    };

    // a local class of the ontology between an upper class and entries, as a client above reseller and individual customer:
    // its label, then its superclass in the tree of the upper ontologies
    self.showAddLocalClassDialog = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var fields = [
            { name: "newLabel", label: "Label", kind: "text" },
            { name: "definition", label: "Definition", kind: "textarea" },
        ];
        self.showFormDialog("Add a local class", fields, function (values) {
            var treeOptions = {
                selectTreeNodeFn: function (event, selected) {
                    self.selectLocalClassSuperClass(values, selected);
                },
            };
            self.showChoiceDialog("Superclass of " + values.newLabel, [], "classes", "Classes", treeOptions);
        });
    };

    // values: the label and definition of the local class, from the form of showAddLocalClassDialog
    self.selectLocalClassSuperClass = function (values, selected) {
        var nodeData = selected.node.data || {};
        if (!nodeData.termIri) {
            return;
        }
        values.superClassIri = nodeData.termIri;
        Semantizer.changeProposalByHand("add_local_class", values, self.closeChoiceDialog);
    };

    // a link the AI missed between two classes of the graph, on a foreign key checked in the data or on a row holding both;
    // its property is chosen after, as for any link
    self.showAddLinkDialog = function (isOnRow) {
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
            if (isOnRow) {
                fields.push({ name: "sameRowTable", label: "Table whose rows hold both", kind: "select", options: tableNames });
            } else {
                fields.push(
                    { name: "table", label: "Table of the key", kind: "select", options: tableNames },
                    { name: "column", label: "Its column", kind: "select", getOptions: (values) => columnsByTable[values.table] || [] },
                    { name: "referencedTable", label: "Table it points at", kind: "select", options: tableNames },
                    { name: "referencedColumn", label: "Column it points at", kind: "select", getOptions: (values) => columnsByTable[values.referencedTable] || [] },
                );
            }
            self.showFormDialog("Add a relation", fields, function (values) {
                var linkInput = { fromClass: values.fromClass, toClass: values.toClass };
                if (isOnRow) {
                    linkInput.sameRowTable = values.sameRowTable;
                } else {
                    linkInput.table = values.table;
                    linkInput.columns = [values.column];
                    linkInput.referencedTable = values.referencedTable;
                    linkInput.referencedColumns = [values.referencedColumn];
                }
                Semantizer.changeProposalByHand("add_link", linkInput, self.closeChoiceDialog);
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

    // the tree of the Classes or Properties choice of the AI Mapping Modeler, in a dialog: the AI proposal with its
    // probabilities first, then the terms of each upper ontology, filtered by the search field
    self.showChoiceDialog = function (title, proposalNodes, termsKey, rootLabel, treeOptions) {
        var classColor = Semantizer_Classes.getLegendItem("Class").color;
        var jstreeData = [{ id: "aiProposal", parent: "#", text: self.getChoiceRootText("AI proposal", classColor), data: {} }];
        jstreeData = jstreeData.concat(proposalNodes);
        jstreeData.push({ id: "terms", parent: "#", text: self.getChoiceRootText(rootLabel, classColor), data: {} });
        var upperOntologies = self.getUpperOntologies();
        // the page of the workflow loads no ontology model of its own
        OntologyModels.registerSourcesModel(upperOntologies, null, function (error) {
            if (error) {
                return MainController.errorAlert(error);
            }
            self.openChoiceTree(title, jstreeData, upperOntologies, termsKey, treeOptions);
        });
    };

    self.getChoiceRootText = function (label, classColor) {
        var rootSpan = $("<span>").css({ "font-weight": "bold", color: classColor }).text(label);
        return rootSpan[0].outerHTML;
    };

    self.openChoiceTree = function (title, jstreeData, upperOntologies, termsKey, treeOptions) {
        var classColor = Semantizer_Classes.getLegendItem("Class").color;
        upperOntologies.forEach(function (upperOntology) {
            jstreeData.push({ id: upperOntology, parent: "terms", text: AIColumnClassSuggestion.getTreeNodeText(upperOntology, classColor), data: {} });
            var ontologyModel = Config.ontologiesVocabularyModels[upperOntology];
            var termsByIri = ontologyModel && ontologyModel[termsKey] ? ontologyModel[termsKey] : {};
            var terms = Object.values(termsByIri);
            terms.sort((term, otherTerm) => String(term.label).localeCompare(String(otherTerm.label)));
            terms.forEach(function (term) {
                jstreeData.push({
                    // one IRI may be listed by several upper ontologies
                    id: upperOntology + "|" + term.id,
                    parent: upperOntology,
                    text: AIColumnClassSuggestion.getTreeNodeText(term.label || term.id, classColor),
                    data: { termIri: term.id },
                });
            });
        });
        var treeDivId = "semantizer_choiceJstreeDiv";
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
        JstreeWidget.loadJsTree(treeDivId, jstreeData, treeOptions, function () {
            UI.openDialog("smallDialogDiv", { title: title });
            UI.clampAndCenterDialog("smallDialogDiv");
        });
        searchInput.on("keyup", function () {
            self.searchChoiceTree(treeDivId, searchInput);
        });
        searchButton.on("click", function () {
            self.searchChoiceTree(treeDivId, searchInput);
        });
    };

    self.searchChoiceTree = function (treeDivId, searchInput) {
        $("#" + treeDivId)
            .jstree(true)
            .search(searchInput.val());
    };

    self.closeChoiceDialog = function () {
        $("#smallDialogDiv").dialog("close");
    };

    // the class of an entry, chosen in the AI proposal or among the classes of the upper ontologies: a class of the upper
    // ontologies is a superclass of the new class, or the class itself from the context menu
    self.showClassChoiceDialog = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var proposalItem = self.popupMenuEntry;
        var readingIndex = Semantizer_Classes.getReadingIndexToChange(proposalItem);
        var reading = Semantizer_Classes.getReadings(proposalItem)[readingIndex];
        var classification = Semantizer_Classes.getReadingClassification(proposalItem, readingIndex);
        var classColor = Semantizer_Classes.getLegendItem("Class").color;
        var proposalNodes = [];
        if (classification.classKind == "existingClass") {
            var existingClassText = "is " + Semantizer_Classes.getSourcePrefixedLabel(classification.classSource, classification.classLabel);
            proposalNodes.push({ id: "aiProposal|existingClass", parent: "aiProposal", text: AIColumnClassSuggestion.getTreeNodeText(existingClassText, classColor), data: { isExistingClass: true } });
        }
        var parentOptions = classification.classKind == "newClass" ? classification.parentOptions : [];
        parentOptions.forEach(function (parentOption, parentIndex) {
            var parentText = "subclass of " + Semantizer_Classes.getSourcePrefixedLabel(parentOption.parentSource, parentOption.parentLabel) + AIColumnClassSuggestion.getProbabilityText(parentOption);
            proposalNodes.push({
                id: "aiProposal|" + parentIndex,
                parent: "aiProposal",
                text: AIColumnClassSuggestion.getTreeNodeText(parentText, classColor, parentOption.definition),
                data: { superClassId: parentOption.parentId },
            });
        });
        var classChoice = { proposalItem: proposalItem, reading: reading, classification: classification, parentOptions: parentOptions };
        var treeOptions = {
            selectTreeNodeFn: function (event, selected) {
                self.selectClassChoice(classChoice, selected);
            },
            contextMenu: function (treeNode) {
                return self.getClassChoiceContextMenu(classChoice, treeNode);
            },
        };
        self.showChoiceDialog("Class of " + proposalItem.label, proposalNodes, "classes", "Classes", treeOptions);
    };

    // classChoice: { proposalItem, reading, classification, parentOptions } of showClassChoiceDialog
    self.applyClassChoice = function (classChoice, superClassId) {
        var decideInput = { entry: classChoice.proposalItem.label, reading: classChoice.reading.label, superClass: superClassId };
        Semantizer.changeProposalByHand("apply_decision", decideInput, self.closeChoiceDialog);
    };

    self.takeAsTheClass = function (classChoice, classIri) {
        Semantizer.changeProposalByHand("update_class", { entry: classChoice.proposalItem.label, reading: classChoice.reading.label, existingClassIri: classIri }, function () {
            self.applyClassChoice(classChoice, null);
        });
    };

    self.selectClassChoice = function (classChoice, selected) {
        var nodeData = selected.node.data || {};
        if (nodeData.isExistingClass) {
            self.applyClassChoice(classChoice, null);
        } else if (nodeData.superClassId) {
            self.applyClassChoice(classChoice, nodeData.superClassId);
        } else if (nodeData.termIri && classChoice.classification.classKind != "newClass") {
            // an imported or unclassified class takes no superclass: the class picked becomes the class itself
            self.takeAsTheClass(classChoice, nodeData.termIri);
        } else if (nodeData.termIri) {
            var isOption = classChoice.parentOptions.some((parentOption) => parentOption.parentId == nodeData.termIri);
            if (isOption) {
                return self.applyClassChoice(classChoice, nodeData.termIri);
            }
            var optionInput = { entry: classChoice.proposalItem.label, reading: classChoice.reading.label, superClassIri: nodeData.termIri, probability: 0, impact: "chosen by the user" };
            Semantizer.changeProposalByHand("add_superclass_option", optionInput, function () {
                self.applyClassChoice(classChoice, nodeData.termIri);
            });
        }
    };

    self.getClassChoiceContextMenu = function (classChoice, treeNode) {
        var items = {};
        if (treeNode.data && treeNode.data.superClassId) {
            items.removeOption = {
                label: "Remove this option",
                action: function () {
                    Semantizer.changeProposalByHand(
                        "remove_superclass_option",
                        { entry: classChoice.proposalItem.label, reading: classChoice.reading.label, superClass: treeNode.data.superClassId },
                        self.closeChoiceDialog,
                    );
                },
            };
        }
        if (treeNode.data && treeNode.data.termIri) {
            items.isTheClass = {
                label: "Is the class itself",
                action: function () {
                    self.takeAsTheClass(classChoice, treeNode.data.termIri);
                },
            };
        }
        return items;
    };

    // the property of a link, chosen in the AI proposal or among the object properties of the upper ontologies, in the
    // direction of the link or, from the context menu, the other way
    self.showPropertyChoiceDialog = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var link = self.popupMenuLink;
        var propertyColor = AIMappingModeler.propertyColor;
        var proposalNodes = Semantizer_Relations.getPossiblePropertyOptions(link).map(function (option, optionIndex) {
            var optionText =
                Semantizer_Relations.getSuperClassAssumptionText(option) +
                Semantizer_Classes.getSourcePrefixedLabel(option.propertySource, option.propertyLabel) +
                (option.inverse ? " (inverse)" : "") +
                AIColumnClassSuggestion.getProbabilityText(option);
            var proposalNode = {
                id: "aiProposal|" + optionIndex,
                parent: "aiProposal",
                text: AIColumnClassSuggestion.getTreeNodeText(optionText, propertyColor, option.reason),
                data: { propertyIri: option.propertyIri },
            };
            return proposalNode;
        });
        var treeOptions = {
            selectTreeNodeFn: function (event, selected) {
                self.selectPropertyChoice(link, selected);
            },
            contextMenu: function (treeNode) {
                return self.getPropertyChoiceContextMenu(link, treeNode);
            },
        };
        self.showChoiceDialog("Property of " + link.fromClass + " -> " + link.toClass, proposalNodes, "properties", "Properties", treeOptions);
    };

    self.applyPropertyChoice = function (link, propertyIri) {
        Semantizer.changeProposalByHand("apply_link_decision", { link: link.id, property: propertyIri }, self.closeChoiceDialog);
    };

    self.chooseLinkProperty = function (link, propertyIri, isInverse) {
        var existingOption = link.propertyOptions.find((option) => option.propertyIri == propertyIri);
        if (existingOption && existingOption.inverse == isInverse) {
            return self.applyPropertyChoice(link, propertyIri);
        }
        var optionInput = { link: link.id, propertyIri: propertyIri, probability: 0, inverse: isInverse };
        // an option takes one direction: the other one replaces it
        if (existingOption) {
            return Semantizer.changeProposalByHand("remove_link_property_option", { link: link.id, property: propertyIri }, function () {
                self.addLinkPropertyOption(link, optionInput);
            });
        }
        self.addLinkPropertyOption(link, optionInput);
    };

    self.addLinkPropertyOption = function (link, optionInput) {
        Semantizer.changeProposalByHand("add_link_property_option", optionInput, function () {
            self.applyPropertyChoice(link, optionInput.propertyIri);
        });
    };

    self.selectPropertyChoice = function (link, selected) {
        var nodeData = selected.node.data || {};
        if (nodeData.propertyIri) {
            self.applyPropertyChoice(link, nodeData.propertyIri);
        } else if (nodeData.termIri) {
            self.chooseLinkProperty(link, nodeData.termIri, false);
        }
    };

    self.getPropertyChoiceContextMenu = function (link, treeNode) {
        var items = {};
        if (treeNode.data && treeNode.data.termIri) {
            items.inverse = {
                label: "Choose, the other way",
                action: function () {
                    self.chooseLinkProperty(link, treeNode.data.termIri, true);
                },
            };
        }
        return items;
    };

    return self;
})();

export default Semantizer_GraphPopupMenu;
window.Semantizer_GraphPopupMenu = Semantizer_GraphPopupMenu;
