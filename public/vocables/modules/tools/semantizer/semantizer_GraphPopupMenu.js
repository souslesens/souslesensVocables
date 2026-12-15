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
        self.popupMenuEntry = nodeOrEdge ? Semantizer.entryByNodeId[nodeOrEdge.id] || null : null;
        // on an arrow drawing several links, the one open on the card, else the first
        var edgeLinks = nodeOrEdge ? Semantizer_Relations.linksByEdgeId[nodeOrEdge.id] || [] : [];
        var cardLink = Semantizer.currentLinkCard ? Semantizer.currentLinkCard.link : null;
        self.popupMenuLink = edgeLinks.indexOf(cardLink) > -1 ? cardLink : edgeLinks[0] || null;
        self.popupMenuArrowId = nodeOrEdge ? nodeOrEdge.id : null;
        var guessKey = Semantizer.workflowSteps[Semantizer.currentStepIndex].guessKey;
        var html = "";
        if (self.popupMenuEntry) {
            html += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showClassChoiceDialog()">Choose the class</span>';
            html += '    <span class="popupMenuItem" onclick="Semantizer_Classes.renameEntry()">Rename</span>';
            html += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showDefinitionDialog()">Definition</span>';
            html += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showEntryTablesDialog()">Tables</span>';
            html += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showAddReadingDialog()">Add a reading</span>';
            if (Semantizer_Classes.getReadings(self.popupMenuEntry).length > 1) {
                html += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showRemoveReadingDialog()">Remove a reading</span>';
            }
            html += '    <span class="popupMenuItem" onclick="Semantizer_Classes.removeEntry()">Remove</span>';
        } else if (self.popupMenuLink) {
            html += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showLinkPropertyDetails()">Property details</span>';
            html += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showPropertyChoiceDialog()">Choose the property</span>';
            html += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.removeLink()">Remove</span>';
        } else if (guessKey == "linksGuess") {
            html += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showAddLinkDialog(false)">Add a relation on a key</span>';
            html += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showAddLinkDialog(true)">Add a relation on a row</span>';
        } else if (guessKey != "mappingGuess") {
            html += '    <span class="popupMenuItem" onclick="Semantizer_GraphPopupMenu.showAddEntryDialog()">Add ' + (guessKey == "eventsGuess" ? "an orchestration class" : "a class") + "</span>";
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
        var linkArrow = Semantizer_Relations.linkArrows.find((shownArrow) => shownArrow.id == self.popupMenuArrowId);
        Semantizer.entryCard = null;
        Semantizer.currentLinkCard = { link: self.popupMenuLink, edgeLinks: Semantizer_Relations.linksByEdgeId[linkArrow.id], assumption: linkArrow.assumption };
        Semantizer_RelationCard.renderLinkCard();
    };

    self.removeLink = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var link = self.popupMenuLink;
        if (!confirm("Remove the relation " + link.fromClass + " -> " + link.toClass + " from the guess?")) {
            return;
        }
        Semantizer.changeGuessByHand("remove_link", { link: link.id });
    };

    // a form in the small dialog, its values given to onValidate by field name. A field is { name, label, kind, value,
    // options }: kind "text", "textarea", "select" (options, or getOptions(values) read again when another select
    // changes), or "tables", an ordered list of tables, the main one first
    self.showFormDialog = function (title, fields, onValidate) {
        var form = $("<div style='display: flex; flex-direction: column; gap: 8px; min-width: 420px'>");
        var tablesByField = {};
        var inputsByName = {};
        var readValues = function () {
            var values = {};
            fields.forEach(function (field) {
                values[field.name] = field.kind == "tables" ? tablesByField[field.name].slice() : inputsByName[field.name].val();
            });
            return values;
        };
        var fillSelect = function (field, values) {
            var select = inputsByName[field.name];
            var selectedValue = select.val() || field.value;
            var options = field.getOptions ? field.getOptions(values) : field.options;
            select.empty();
            options.forEach((option) => select.append($("<option>").val(option).text(option)));
            select.val(options.indexOf(selectedValue) > -1 ? selectedValue : options[0]);
        };
        fields.forEach(function (field) {
            var row = $("<label style='display: flex; flex-direction: column'>").append($("<span>").text(field.label));
            if (field.kind == "tables") {
                tablesByField[field.name] = (field.value || []).slice();
                var tablesList = $("<div>");
                var drawTables = function () {
                    tablesList.empty();
                    tablesByField[field.name].forEach(function (table, tableIndex) {
                        var removeButton = $("<button type='button' class='slsv-invisible-button'>").text(" x");
                        removeButton.on("click", function () {
                            tablesByField[field.name].splice(tableIndex, 1);
                            drawTables();
                        });
                        tablesList.append($("<div>").append($("<span>").text((tableIndex == 0 ? "main: " : "") + table), removeButton));
                    });
                };
                var tableSelect = $("<select>");
                field.options.forEach((option) => tableSelect.append($("<option>").val(option).text(option)));
                var addButton = $("<button type='button' class='slsv-button-1'>").text("Add the table");
                addButton.on("click", function () {
                    if (tablesByField[field.name].indexOf(tableSelect.val()) < 0) {
                        tablesByField[field.name].push(tableSelect.val());
                    }
                    drawTables();
                });
                drawTables();
                row.append(tablesList, $("<div style='display: flex; gap: 4px'>").append(tableSelect, addButton));
            } else if (field.kind == "select") {
                inputsByName[field.name] = $("<select>");
                row.append(inputsByName[field.name]);
            } else {
                inputsByName[field.name] = field.kind == "textarea" ? $("<textarea rows='4'>") : $("<input type='text'>");
                inputsByName[field.name].val(field.value || "");
                row.append(inputsByName[field.name]);
            }
            form.append(row);
        });
        var selectFields = fields.filter((field) => field.kind == "select");
        selectFields.forEach((field) => fillSelect(field, readValues()));
        // a select depending on another one follows its change
        selectFields.forEach(function (field) {
            inputsByName[field.name].on("change", function () {
                selectFields.forEach(function (otherField) {
                    if (otherField != field && otherField.getOptions) {
                        fillSelect(otherField, readValues());
                    }
                });
            });
        });
        var validateButton = $("<button type='button' class='slsv-button-1'>").text("OK");
        validateButton.on("click", function () {
            onValidate(readValues());
        });
        form.append(validateButton);
        $("#smallDialogDiv").empty().append(form);
        UI.openDialog("smallDialogDiv", { title: title });
        UI.clampAndCenterDialog("smallDialogDiv");
    };

    // a class of steps 1 and 2 or an orchestration class of step 3 the AI missed, with its tables; its superclass is chosen after,
    // as for any entry
    self.showAddEntryDialog = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        Semantizer_DataInput.loadDatabaseColumns(function (error, columnsByTable) {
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
                Semantizer.changeGuessByHand("add_entry", values, self.closeChoiceDialog);
            });
        });
    };

    // the tables of an entry: changed on step 3, the links of step 4 are computed again from them
    self.showEntryTablesDialog = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var guessEntry = self.popupMenuEntry;
        Semantizer_DataInput.loadDatabaseColumns(function (error, columnsByTable) {
            if (error) {
                return MainController.errorAlert(error);
            }
            var currentTables = Semantizer_Classes.getEntryDataNames(guessEntry).filter((dataName) => Object.hasOwn(columnsByTable, dataName));
            var fields = [
                { name: "tables", label: "Tables holding the rows of " + guessEntry.label + ", the main one first", kind: "tables", value: currentTables, options: Object.keys(columnsByTable).sort() },
            ];
            self.showFormDialog("Tables of " + guessEntry.label, fields, function (values) {
                Semantizer.changeGuessByHand("set_entry_tables", { entry: guessEntry.label, tables: values.tables }, self.closeChoiceDialog);
            });
        });
    };

    self.showDefinitionDialog = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var guessEntry = self.popupMenuEntry;
        var reading = Semantizer_Classes.getReadings(guessEntry)[Semantizer_Classes.getEntryReadingIndex(guessEntry)];
        var fields = [{ name: "definition", label: "Definition of the class of " + guessEntry.label, kind: "textarea", value: reading.definition || guessEntry.definition }];
        self.showFormDialog("Definition of " + guessEntry.label, fields, function (values) {
            Semantizer.changeGuessByHand("update_class", { entry: guessEntry.label, reading: reading.label, definition: values.definition }, self.closeChoiceDialog);
        });
    };

    // another reading of what one row of the entry denotes; its superclass is chosen after, as for any class
    self.showAddReadingDialog = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var guessEntry = self.popupMenuEntry;
        var fields = [
            { name: "newLabel", label: "Label of the reading", kind: "text" },
            { name: "rowIs", label: "What one row is under this reading", kind: "textarea" },
            { name: "inData", label: "What in the data points to it", kind: "textarea" },
            { name: "definition", label: "Definition of its class", kind: "textarea" },
        ];
        self.showFormDialog("Add a reading to " + guessEntry.label, fields, function (values) {
            values.entry = guessEntry.label;
            Semantizer.changeGuessByHand("add_reading", values, self.closeChoiceDialog);
        });
    };

    self.showRemoveReadingDialog = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var guessEntry = self.popupMenuEntry;
        var readingLabels = Semantizer_Classes.getReadings(guessEntry).map((reading) => reading.label);
        var fields = [{ name: "reading", label: "Reading to remove", kind: "select", options: readingLabels }];
        self.showFormDialog("Remove a reading of " + guessEntry.label, fields, function (values) {
            Semantizer.changeGuessByHand("remove_reading", { entry: guessEntry.label, reading: values.reading }, self.closeChoiceDialog);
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
            var onSelect = function (event, selected) {
                var nodeData = selected.node.data || {};
                if (!nodeData.termIri) {
                    return;
                }
                values.superClassIri = nodeData.termIri;
                Semantizer.changeGuessByHand("add_local_class", values, self.closeChoiceDialog);
            };
            self.showChoiceDialog("Superclass of " + values.newLabel, [], "classes", "Classes", { selectTreeNodeFn: onSelect });
        });
    };

    // a link the AI missed between two classes of the graph, on a foreign key checked in the data or on a row holding both;
    // its property is chosen after, as for any link
    self.showAddLinkDialog = function (isOnRow) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        Semantizer_DataInput.loadDatabaseColumns(function (error, columnsByTable) {
            if (error) {
                return MainController.errorAlert(error);
            }
            var classLabels = Object.keys(Semantizer_Relations.linkNodeIdByLabel).sort();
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
                Semantizer.changeGuessByHand("add_link", linkInput, self.closeChoiceDialog);
            });
        });
    };

    // the upper ontologies the guesses are classified in: the imports of the source small enough to be read whole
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
        var getRootText = function (label) {
            var rootSpan = $("<span>").css({ "font-weight": "bold", color: classColor }).text(label);
            return rootSpan[0].outerHTML;
        };
        var jstreeData = [{ id: "aiProposal", parent: "#", text: getRootText("AI proposal"), data: {} }];
        jstreeData = jstreeData.concat(proposalNodes);
        jstreeData.push({ id: "terms", parent: "#", text: getRootText(rootLabel), data: {} });
        var upperOntologies = self.getUpperOntologies();
        // the page of the workflow loads no ontology model of its own
        OntologyModels.registerSourcesModel(upperOntologies, null, function (error) {
            if (error) {
                return MainController.errorAlert(error);
            }
            self.openChoiceTree(title, jstreeData, upperOntologies, termsKey, treeOptions);
        });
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
        var searchTree = function () {
            $("#" + treeDivId)
                .jstree(true)
                .search(searchInput.val());
        };
        searchInput.on("keyup", searchTree);
        searchButton.on("click", searchTree);
    };

    self.closeChoiceDialog = function () {
        $("#smallDialogDiv").dialog("close");
    };

    // the class of an entry, chosen in the AI proposal or among the classes of the upper ontologies: a class of the upper
    // ontologies is a superclass of the new class, or the class itself from the context menu
    self.showClassChoiceDialog = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var guessEntry = self.popupMenuEntry;
        var readingIndex = Semantizer_Classes.getEntryReadingIndex(guessEntry);
        var reading = Semantizer_Classes.getReadings(guessEntry)[readingIndex];
        var classification = Semantizer_Classes.getClassification(guessEntry, readingIndex);
        var classColor = Semantizer_Classes.getLegendItem("Class").color;
        var proposalNodes = [];
        if (classification.classKind == "existingClass") {
            var existingClassText = "is " + Semantizer_Classes.getClassLabel(classification.classSource, classification.classLabel);
            proposalNodes.push({ id: "aiProposal|existingClass", parent: "aiProposal", text: AIColumnClassSuggestion.getTreeNodeText(existingClassText, classColor), data: { isExistingClass: true } });
        }
        var parentOptions = classification.classKind == "newClass" ? classification.parentOptions : [];
        parentOptions.forEach(function (parentOption, parentIndex) {
            var parentText = "subclass of " + Semantizer_Classes.getClassLabel(parentOption.parentSource, parentOption.parentLabel) + AIColumnClassSuggestion.getProbabilityText(parentOption);
            proposalNodes.push({
                id: "aiProposal|" + parentIndex,
                parent: "aiProposal",
                text: AIColumnClassSuggestion.getTreeNodeText(parentText, classColor, parentOption.definition),
                data: { superClassId: parentOption.parentId },
            });
        });
        var decide = function (superClassId) {
            var decideInput = { entry: guessEntry.label, reading: reading.label, superClass: superClassId };
            Semantizer.changeGuessByHand("apply_decision", decideInput, self.closeChoiceDialog);
        };
        var takeAsTheClass = function (classIri) {
            Semantizer.changeGuessByHand("update_class", { entry: guessEntry.label, reading: reading.label, existingClassIri: classIri }, function () {
                decide(null);
            });
        };
        var onSelect = function (event, selected) {
            var nodeData = selected.node.data || {};
            if (nodeData.isExistingClass) {
                decide(null);
            } else if (nodeData.superClassId) {
                decide(nodeData.superClassId);
            } else if (nodeData.termIri && classification.classKind != "newClass") {
                // an imported or unclassified class takes no superclass: the class picked becomes the class itself
                takeAsTheClass(nodeData.termIri);
            } else if (nodeData.termIri) {
                var isOption = parentOptions.some((parentOption) => parentOption.parentId == nodeData.termIri);
                if (isOption) {
                    return decide(nodeData.termIri);
                }
                var optionInput = { entry: guessEntry.label, reading: reading.label, superClassIri: nodeData.termIri, probability: 0, impact: "chosen by the user" };
                Semantizer.changeGuessByHand("add_superclass_option", optionInput, function () {
                    decide(nodeData.termIri);
                });
            }
        };
        var contextMenu = function (treeNode) {
            var items = {};
            if (treeNode.data && treeNode.data.superClassId) {
                items.removeOption = {
                    label: "Remove this option",
                    action: function () {
                        Semantizer.changeGuessByHand("remove_superclass_option", { entry: guessEntry.label, reading: reading.label, superClass: treeNode.data.superClassId }, self.closeChoiceDialog);
                    },
                };
            }
            if (treeNode.data && treeNode.data.termIri) {
                items.isTheClass = {
                    label: "Is the class itself",
                    action: function () {
                        takeAsTheClass(treeNode.data.termIri);
                    },
                };
            }
            return items;
        };
        self.showChoiceDialog("Class of " + guessEntry.label, proposalNodes, "classes", "Classes", { selectTreeNodeFn: onSelect, contextMenu: contextMenu });
    };

    // the property of a link, chosen in the AI proposal or among the object properties of the upper ontologies, in the
    // direction of the link or, from the context menu, the other way
    self.showPropertyChoiceDialog = function () {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        var link = self.popupMenuLink;
        var propertyColor = AIMappingModeler.propertyColor;
        var proposalNodes = Semantizer_Relations.getVisibleLinkOptions(link).map(function (option, optionIndex) {
            var optionText =
                Semantizer_Relations.getAssumptionText(option) +
                Semantizer_Classes.getClassLabel(option.propertySource, option.propertyLabel) +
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
        var decide = function (propertyIri) {
            Semantizer.changeGuessByHand("apply_link_decision", { link: link.id, property: propertyIri }, self.closeChoiceDialog);
        };
        var chooseProperty = function (propertyIri, isInverse) {
            var existingOption = link.propertyOptions.find((option) => option.propertyIri == propertyIri);
            if (existingOption && existingOption.inverse == isInverse) {
                return decide(propertyIri);
            }
            var optionInput = { link: link.id, propertyIri: propertyIri, probability: 0, inverse: isInverse };
            var addOption = function () {
                Semantizer.changeGuessByHand("add_link_property_option", optionInput, function () {
                    decide(propertyIri);
                });
            };
            // an option takes one direction: the other one replaces it
            if (existingOption) {
                return Semantizer.changeGuessByHand("remove_link_property_option", { link: link.id, property: propertyIri }, addOption);
            }
            addOption();
        };
        var onSelect = function (event, selected) {
            var nodeData = selected.node.data || {};
            if (nodeData.propertyIri) {
                decide(nodeData.propertyIri);
            } else if (nodeData.termIri) {
                chooseProperty(nodeData.termIri, false);
            }
        };
        var contextMenu = function (treeNode) {
            var items = {};
            if (treeNode.data && treeNode.data.termIri) {
                items.inverse = {
                    label: "Choose, the other way",
                    action: function () {
                        chooseProperty(treeNode.data.termIri, true);
                    },
                };
            }
            return items;
        };
        self.showChoiceDialog("Property of " + link.fromClass + " -> " + link.toClass, proposalNodes, "properties", "Properties", { selectTreeNodeFn: onSelect, contextMenu: contextMenu });
    };

    return self;
})();

export default Semantizer_GraphPopupMenu;
window.Semantizer_GraphPopupMenu = Semantizer_GraphPopupMenu;
