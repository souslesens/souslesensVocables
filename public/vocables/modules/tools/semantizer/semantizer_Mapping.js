import VisjsGraphClass from "../../graph/VisjsGraphClass.js";
import AIMappingColumnsGraph from "../aiMappingModeler/aiMappingColumnsGraph.js";
import SemantizerChat from "./semantizerChat.js";
import LegendOverlayWidget from "../../uiWidgets/legendOverlayWidget.js";

/**
 * Step 6 of Semantizer: the list of the class mappings and the graph of the class open.
 * @module Semantizer_Mapping
 */
var Semantizer_Mapping = (function () {
    var self = {};

    // how the card names each kind of mapping of prompts/mapping_proposal.md, and the kinds older proposals still hold
    self.labelByMappingKind = {
        existingProperty: "existing property",
        newProperty: "new property",
        subclassPerValue: "subclass per value",
        individualPerValue: "individual per value",
        implicitClass: "implicit class",
        eventInstant: "event instant",
        identifierClass: "identifier class",
        splitValue: "split value",
        unmapped: "left unmapped",
        other: "other",
    };
    self.mappingValueNodeColor = "#dddddd";

    self.showMappingStep = function (helpPanel) {
        var mappingStepProposals = Semantizer.getCurrentStepProposals();
        helpPanel.prepend(
            $("<div class='semantizer-note'>").append(
                $("<div>").text("- Click a class: check its mapping, then apply"),
                $("<div>").text("- Hover a column: what the data shows"),
                $("<div>").text("- Hover its ?: why the AI chose it"),
            ),
        );
        helpPanel.append($("<div>").append($("<b>").text("Domain: "), $("<span>").text(Semantizer.decidedSemantizer.masterData.domain)));
        if (mappingStepProposals.classesWithoutTables.length > 0) {
            helpPanel.append($("<div class='semantizer-note'>").text("No table of the database was found for " + mappingStepProposals.classesWithoutTables.join(", ") + ": they have no mapping."));
        }
        $("#semantizer_helpPanel").empty().append(helpPanel);
        Semantizer_Classes.drawStepGraph();
        SemantizerChat.show();
    };

    // the list of the classes while none is open, the mapping of the class open otherwise
    self.drawClassMappingListOrGraph = function () {
        var mappingCard = Semantizer_MappingCard.currentMappingCard;
        // a class mapping gone with the last change: refreshMappingCard closes its card after this draw
        if (mappingCard && Semantizer_MappingCard.getClassMapping(mappingCard.classId)) {
            return self.drawMappingClassGraph();
        }
        Semantizer.destroyStepGraph();
        // the class with the most columns to choose first
        var sortedClassMappings = Semantizer.getCurrentStepProposals().classMappings.slice();
        sortedClassMappings.sort(
            (firstMapping, secondMapping) => secondMapping.columnMappings.length - firstMapping.columnMappings.length || firstMapping.classLabel.localeCompare(secondMapping.classLabel),
        );
        var headerCells = ["Class", "Columns to choose", "Table", "Mapping"].map((headerText) => $("<th>").text(headerText));
        var classMappingTable = $("<table class='semantizer-classMappingList'>").append($("<tr>").append(headerCells));
        sortedClassMappings.forEach(function (classMapping) {
            var classRow = $("<tr>").append(
                $("<td>").append($("<span class='semantizer-class'>").text(Semantizer_Classes.getSourcePrefixedLabel(Semantizer.currentSource, classMapping.classLabel))),
                $("<td>").text(classMapping.isImplicit ? "one per row" : classMapping.columnMappings.length),
                $("<td>").text(classMapping.table),
                $("<td>").text(classMapping.decision ? "applied" : "not applied"),
            );
            classRow.on("click", function () {
                Semantizer_MappingCard.showMappingCard(classMapping.classId);
            });
            classMappingTable.append(classRow);
        });
        $("#" + Semantizer.graphDivId).append($("<div id='semantizer_mappingList'>").append(classMappingTable));
    };

    self.getColumnOptionLabel = function (option) {
        var propertyLabel = { existingProperty: Semantizer_Classes.getSourcePrefixedLabel(option.propertySource, option.propertyLabel), newProperty: option.newPropertyName }[option.kind];
        var optionLabel = propertyLabel || self.labelByMappingKind[option.kind];
        return optionLabel;
    };

    // the columns the card and the graph show, by table then by group: the columns of the class's own table, then the
    // columns another class maps onto it, read only there; the columns left out listed apart, the ones of kind other only
    // counted, the relations of step 4 being among them
    self.getClassMappingColumns = function (mappingCard) {
        var classMapping = Semantizer_MappingCard.getClassMapping(mappingCard.classId);
        var mappingTables = [];
        var ownMappingTable = self.getOrAddMappingTable(mappingTables, classMapping.table);
        // a copy: addOtherClassesColumnsAndJoinColumns pushes the join columns of other classes into it, never into the card instance
        ownMappingTable.identifierColumns = mappingCard.instance.identifierColumns.slice();
        var otherKindColumnCount = 0;
        // { columnsText, columnMapping }, columnMapping null for a column the model left unmapped
        var leftOutColumns = [];
        var candidateColumns = classMapping.columnMappings.map((columnMapping) => ({ columnsText: columnMapping.columns.join(", "), columnMapping: columnMapping }));
        var mappedColumnsTexts = candidateColumns.map((candidateColumn) => candidateColumn.columnsText);
        var userOptionColumnsTexts = Object.keys(mappingCard.userOptionByColumns);
        var userMappedOnlyColumnsTexts = userOptionColumnsTexts.filter((columnsText) => mappedColumnsTexts.indexOf(columnsText) < 0);
        userMappedOnlyColumnsTexts.forEach((columnsText) => candidateColumns.push({ columnsText: columnsText, columnMapping: null }));
        candidateColumns.forEach(function (candidateColumn) {
            var pickedOption = Semantizer_MappingCard.getPickedColumnOption(mappingCard, candidateColumn.columnsText, candidateColumn.columnMapping);
            if (pickedOption.kind == "unmapped") {
                leftOutColumns.push(candidateColumn);
                return;
            }
            if (pickedOption.kind == "other") {
                otherKindColumnCount += 1;
                return;
            }
            var mappingColumn = { columnsText: candidateColumn.columnsText, columnMapping: candidateColumn.columnMapping, option: pickedOption, chosenOnClassMapping: null };
            self.addColumnToMappingGroup(ownMappingTable, mappingColumn, classMapping.classLabel);
        });
        classMapping.unmappedColumns.forEach(function (unmappedColumn) {
            if (!mappingCard.userOptionByColumns[unmappedColumn.column]) {
                leftOutColumns.push({ columnsText: unmappedColumn.column, columnMapping: null });
            }
        });
        self.addOtherClassesColumnsAndJoinColumns(classMapping.classLabel, mappingTables);
        var shownMappingTables = mappingTables.filter((mappingTable) => mappingTable.groups.length > 0 || mappingTable == ownMappingTable);
        // the groups of a table in this order, the columns of another class and the implicit classes last
        var orderedGroupIds = ["text", "dates", "numbers", "booleans", "urls"];
        shownMappingTables.forEach(function (mappingTable) {
            var rankByGroupId = {};
            mappingTable.groups.forEach(function (group) {
                var groupRank = orderedGroupIds.indexOf(group.groupId);
                var lastRank = group.groupId == "implicit" ? orderedGroupIds.length + 1 : orderedGroupIds.length;
                rankByGroupId[group.groupId] = groupRank > -1 ? groupRank : lastRank;
            });
            mappingTable.groups.sort((firstGroup, secondGroup) => rankByGroupId[firstGroup.groupId] - rankByGroupId[secondGroup.groupId]);
        });
        var classMappingColumns = { mappingTables: shownMappingTables, otherKindColumnCount: otherKindColumnCount, leftOutColumns: leftOutColumns };
        return classMappingColumns;
    };

    // a mapping table added to the tables of getClassMappingColumns at its first column
    self.getOrAddMappingTable = function (mappingTables, table) {
        var mappingTable = mappingTables.find((candidateMappingTable) => candidateMappingTable.table == table);
        if (!mappingTable) {
            mappingTable = { table: table, identifierColumns: [], groups: [] };
            mappingTables.push(mappingTable);
        }
        return mappingTable;
    };

    self.addColumnToMappingGroup = function (mappingTable, mappingColumn, classLabel) {
        var groupTitleById = { text: "Text", dates: "Dates", numbers: "Numbers", booleans: "Yes / no", urls: "URLs", implicit: "Implicit classes" };
        var groupId = self.getMappingGroupId(mappingColumn.option, classLabel);
        var group = mappingTable.groups.find((candidateGroup) => candidateGroup.groupId == groupId);
        if (!group) {
            var isOnOtherClass = groupId.indexOf("on|") == 0;
            var groupTitle = isOnOtherClass ? "On " + Semantizer_Classes.getSourcePrefixedLabel(Semantizer.currentSource, mappingColumn.option.onClass) : groupTitleById[groupId];
            group = { groupId: groupId, title: groupTitle, mappingColumns: [] };
            mappingTable.groups.push(group);
        }
        // several classes of one table may map the same column the same way
        var optionLabel = self.getColumnOptionLabel(mappingColumn.option);
        var isShownAlready = group.mappingColumns.some((shownColumn) => shownColumn.columnsText == mappingColumn.columnsText && self.getColumnOptionLabel(shownColumn.option) == optionLabel);
        if (!isShownAlready) {
            group.mappingColumns.push(mappingColumn);
        }
    };

    // the columns other classes map onto this one, under their table, as their card picks them; a column of kind other
    // pointing to this class is how the rows of its table reach it, every such column kept, sorted
    self.addOtherClassesColumnsAndJoinColumns = function (classLabel, mappingTables) {
        Semantizer.getCurrentStepProposals().classMappings.forEach(function (otherClassMapping) {
            if (otherClassMapping.classLabel == classLabel) {
                return;
            }
            otherClassMapping.columnMappings.forEach(function (columnMapping) {
                var option = Semantizer_MappingCard.getAppliedOrFirstColumnOption(columnMapping);
                if (!option || option.onClass != classLabel || option.kind == "unmapped") {
                    return;
                }
                var otherClassMappingTable = self.getOrAddMappingTable(mappingTables, otherClassMapping.table);
                if (option.kind != "other") {
                    self.addColumnToMappingGroup(
                        otherClassMappingTable,
                        { columnsText: columnMapping.columns.join(", "), columnMapping: columnMapping, option: option, chosenOnClassMapping: otherClassMapping },
                        classLabel,
                    );
                    return;
                }
                columnMapping.columns.forEach(function (column) {
                    if (otherClassMappingTable.identifierColumns.indexOf(column) < 0) {
                        otherClassMappingTable.identifierColumns.push(column);
                        otherClassMappingTable.identifierColumns.sort();
                    }
                });
            });
        });
    };

    // the group of a column by the value it gives: its range for a property, implicit classes for a column becoming a thing
    self.getMappingGroupId = function (option, classLabel) {
        var groupIdByRange = {
            "xsd:date": "dates",
            "xsd:dateTime": "dates",
            "xsd:integer": "numbers",
            "xsd:int": "numbers",
            "xsd:decimal": "numbers",
            "xsd:float": "numbers",
            "xsd:double": "numbers",
            "xsd:boolean": "booleans",
            "xsd:anyURI": "urls",
        };
        var isProperty = option.kind == "existingProperty" || option.kind == "newProperty";
        if (!isProperty) {
            return "implicit";
        }
        if (option.onClass && option.onClass != classLabel) {
            return "on|" + option.onClass;
        }
        var groupId = groupIdByRange[option.range] || "text";
        return groupId;
    };

    // the class open in levels, as the card groups it: the class, the Id of each table typed by it, every value column on
    // the column line, in staggered rows, joined to its Id by its property, the groups of each table below; implicit classes are one node
    self.drawMappingClassGraph = function (classMappingColumns) {
        // the column line in three staggered rows, so a long label never meets its neighbour of the same row
        var layout = {
            classY: -330,
            identifierY: -180,
            columnY: 0,
            columnRowCount: 3,
            columnRowOffset: 45,
            groupY: 220,
            columnSpacing: 75,
            groupGap: 70,
            tableGap: 120,
            labelCharWidth: 7,
            columnMargin: 20,
        };
        var groupEdgeColor = "#b9b9b9";
        var mappingCard = Semantizer_MappingCard.currentMappingCard;
        var classMapping = Semantizer_MappingCard.getClassMapping(mappingCard.classId);
        if (!classMappingColumns) {
            classMappingColumns = self.getClassMappingColumns(mappingCard);
        }
        var datatypePropertyColor = LegendOverlayWidget.defaultColors.edge.DatatypeProperty;
        var columnLegendItem = Semantizer_Classes.getMappingGraphLegendItem("Column");
        var rowIndexLegendItem = Semantizer_Classes.getMappingGraphLegendItem("RowIndex");
        var rdfTypeEdgeColor = AIMappingColumnsGraph.getClassEdge("", "", "", "").color;
        var identifierColumnsText = mappingCard.instance.identifierColumns.join(", ");
        var nodes = [];
        var edges = [];
        var tableNodeXs = [];
        var classColorKey = Semantizer_Classes.getItemStepName(classMapping.classId) || "upperClass";
        var legendKeys = new Set(["rdfType", classColorKey]);
        var classNodeId = "class|" + classMapping.classLabel;
        var nextX = 0;
        var columnNodeCount = 0;
        // the right edge of the last node of each row, a long label pushing the next node of its row further
        var rightXByColumnRow = [];
        classMappingColumns.mappingTables.forEach(function (mappingTable) {
            var tableStartX = nextX;
            var tableEndX = nextX;
            var tableNodeId = "table|" + mappingTable.table;
            mappingTable.groups.forEach(function (group) {
                var groupNodeId = "group|" + mappingTable.table + "|" + group.groupId;
                if (group.groupId == "implicit") {
                    nodes.push({
                        id: groupNodeId,
                        label: group.title + ", " + group.mappingColumns.length,
                        shape: "ellipse",
                        color: self.mappingValueNodeColor,
                        shadow: true,
                        x: nextX + layout.groupGap,
                        y: layout.groupY,
                    });
                    tableEndX = nextX + layout.groupGap;
                    edges.push({ from: tableNodeId, to: groupNodeId, dashes: [2, 4], color: rdfTypeEdgeColor });
                    legendKeys.add("valueGroup");
                    legendKeys.add("implicitClasses");
                    nextX += layout.columnSpacing + 2 * layout.groupGap;
                    return;
                }
                var groupColumnXs = [];
                group.mappingColumns.forEach(function (mappingColumn) {
                    var optionLabel = self.getColumnOptionLabel(mappingColumn.option);
                    var propertyEdge = { from: tableNodeId, dashes: true, color: datatypePropertyColor, font: { color: datatypePropertyColor }, arrows: { to: { enabled: true, type: "arrow" } } };
                    // the Id column giving a property of its own instance
                    if (!mappingColumn.chosenOnClassMapping && mappingColumn.columnsText == identifierColumnsText) {
                        propertyEdge.to = tableNodeId;
                        propertyEdge.label = optionLabel;
                        edges.push(propertyEdge);
                        legendKeys.add("datatypeProperty");
                        return;
                    }
                    // two classes may map one column of a table with two properties: one node each
                    var columnNodeId = "column|" + mappingTable.table + "|" + mappingColumn.columnsText + "|" + columnNodeCount;
                    var columnTitle = mappingColumn.chosenOnClassMapping ? "chosen on the " + mappingColumn.chosenOnClassMapping.classLabel + " card" : "";
                    var columnRowIndex = columnNodeCount % layout.columnRowCount;
                    var columnHalfWidth = (Math.max(mappingColumn.columnsText.length, optionLabel.length) * layout.labelCharWidth) / 2;
                    var rowRightX = rightXByColumnRow[columnRowIndex] === undefined ? nextX : rightXByColumnRow[columnRowIndex] + columnHalfWidth + layout.columnMargin;
                    var columnX = Math.max(nextX, rowRightX);
                    rightXByColumnRow[columnRowIndex] = columnX + columnHalfWidth;
                    nodes.push({
                        id: columnNodeId,
                        label: mappingColumn.columnsText + "\n<i>" + optionLabel + "</i>",
                        data: { tooltip: columnTitle },
                        shape: "box",
                        color: self.mappingValueNodeColor,
                        font: { multi: "html", ital: { color: datatypePropertyColor } },
                        x: columnX,
                        y: layout.columnY + columnRowIndex * layout.columnRowOffset,
                    });
                    propertyEdge.to = columnNodeId;
                    edges.push(propertyEdge);
                    edges.push({ from: columnNodeId, to: groupNodeId, color: groupEdgeColor });
                    groupColumnXs.push(columnX);
                    tableEndX = columnX;
                    columnNodeCount += 1;
                    nextX = columnX + layout.columnSpacing;
                });
                if (groupColumnXs.length == 0) {
                    return;
                }
                nodes.push({
                    id: groupNodeId,
                    label: group.title,
                    shape: "ellipse",
                    color: self.mappingValueNodeColor,
                    shadow: true,
                    x: (groupColumnXs[0] + groupColumnXs[groupColumnXs.length - 1]) / 2,
                    y: layout.groupY,
                });
                nextX += layout.groupGap;
                legendKeys.add("valueColumn");
                legendKeys.add("valueGroup");
                legendKeys.add("datatypeProperty");
            });
            // a table whose rows have no Id column gives one instance per row
            var hasIdentifierColumns = mappingTable.identifierColumns.length > 0;
            var isOwnTable = mappingTable.table == classMapping.table;
            var identifierText = hasIdentifierColumns ? mappingTable.identifierColumns.join(", ") : isOwnTable ? "row" : "no column found";
            var identifierLegendItem = hasIdentifierColumns || !isOwnTable ? columnLegendItem : rowIndexLegendItem;
            var tableNode = {
                id: tableNodeId,
                label: "<i>table " + mappingTable.table + "</i>\n<b>" + identifierText + "</b>",
                data: { tooltip: isOwnTable ? Semantizer_MappingCard.getUriExample(mappingCard.instance, null) : "" },
                shape: identifierLegendItem.shape,
                color: identifierLegendItem.color,
                font: { multi: "html" },
                x: (tableStartX + tableEndX) / 2,
                y: layout.identifierY,
            };
            nodes.push(tableNode);
            tableNodeXs.push(tableNode.x);
            legendKeys.add(hasIdentifierColumns || !isOwnTable ? "mappingColumn" : "rowIndex");
            edges.push(AIMappingColumnsGraph.getClassEdge(tableNodeId, classNodeId, "", "rdf:type"));
            nextX += layout.tableGap;
        });
        var classX = (tableNodeXs[0] + tableNodeXs[tableNodeXs.length - 1]) / 2;
        nodes.push({
            id: classNodeId,
            label: Semantizer_Classes.getSourcePrefixedLabel(Semantizer.currentSource, classMapping.classLabel),
            shape: Semantizer_Classes.getMappingGraphLegendItem("Class").shape,
            color: Semantizer_Classes.classColorByStep[classColorKey],
            x: classX,
            y: layout.classY,
        });
        Semantizer.destroyStepGraph();
        $("#semantizer_mappingList").remove();
        var graphOptions = { visjsOptions: { physics: { enabled: false }, interaction: { hover: true } } };
        var stepGraph = new VisjsGraphClass(Semantizer.graphDivId, { nodes: nodes, edges: edges }, graphOptions);
        Semantizer.stepGraph = stepGraph;
        stepGraph.draw(function () {
            if (Semantizer.stepGraph != stepGraph) {
                return;
            }
            var backButton = $("<button type='button' id='semantizer_mappingBackButton' class='semantizer-cardButton'>").text("Back to the classes");
            backButton.on("click", function () {
                Semantizer.closeCard();
                Semantizer_Classes.drawStepGraph();
            });
            $("#semantizer_mappingBackButton").remove();
            $("#" + Semantizer.graphDivId).append(backButton);
            Semantizer_Classes.renderStepLegend(legendKeys);
            Semantizer.addNodeTooltips(stepGraph);
        });
    };

    return self;
})();

export default Semantizer_Mapping;
window.Semantizer_Mapping = Semantizer_Mapping;
