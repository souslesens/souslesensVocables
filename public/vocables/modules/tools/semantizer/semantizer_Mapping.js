import VisjsGraphClass from "../../graph/VisjsGraphClass.js";
import AIMappingColumnsGraph from "../aiMappingModeler/aiMappingColumnsGraph.js";
import SemantizerChat from "./semantizerChat.js";
import LegendOverlayWidget from "../../uiWidgets/legendOverlayWidget.js";

/**
 * Step 6 of Semantizer: the graph of the mapping of each class.
 * @module Semantizer_Mapping
 */
var Semantizer_Mapping = (function () {
    var self = {};

    // how the card names each kind of mapping of prompts/mapping_proposal.md, and the kinds older proposals still hold
    self.mappingKindLabels = {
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
    self.mappingValueColumnColor = "#dddddd";

    self.showMappingHelpPanel = function (helpPanel) {
        var mappingProposals = Semantizer.currentStepProposals;
        helpPanel.prepend(
            $("<div class='masterData-note'>").append(
                $("<div>").text("- Click a class: check its mapping, then apply"),
                $("<div>").text("- Hover a column: what the data shows"),
                $("<div>").text("- Hover its ?: why the AI chose it"),
            ),
        );
        helpPanel.append($("<div>").append($("<b>").text("Domain: "), $("<span>").text(Semantizer.decidedSemantizer.masterData.domain)));
        if (mappingProposals.classesWithoutTables.length > 0) {
            helpPanel.append($("<div class='masterData-note'>").text("No table of the database was found for " + mappingProposals.classesWithoutTables.join(", ") + ": they have no mapping."));
        }
        $("#semantizer_helpPanel").empty().append(helpPanel);
        Semantizer_Classes.drawStepGraph();
        SemantizerChat.show();
    };

    // the list of the classes while none is open, the mapping of the class open otherwise
    self.drawMappingGraph = function () {
        if (Semantizer_MappingCard.currentMappingCard) {
            return self.drawMappingClassGraph();
        }
        if (Semantizer.stepGraph && Semantizer.stepGraph.network) {
            Semantizer.stepGraph.network.destroy();
        }
        Semantizer.stepGraph = null;
        // the class with the most columns to choose first
        var sortedMappings = Semantizer.currentStepProposals.classMappings.slice();
        sortedMappings.sort(
            (firstMapping, secondMapping) => secondMapping.columnMappings.length - firstMapping.columnMappings.length || firstMapping.classLabel.localeCompare(secondMapping.classLabel),
        );
        var headerCells = ["Class", "Columns to choose", "Table", "Mapping"].map((headerText) => $("<th>").text(headerText));
        var listTable = $("<table class='masterData-mappingList'>").append($("<tr>").append(headerCells));
        sortedMappings.forEach(function (classMapping) {
            var classRow = $("<tr>").append(
                $("<td>").append($("<span class='masterData-class'>").text(Semantizer_Classes.getSourcePrefixedLabel(Semantizer.currentSource, classMapping.classLabel))),
                $("<td>").text(classMapping.isImplicit ? "one per row" : classMapping.columnMappings.length),
                $("<td>").text(classMapping.table),
                $("<td>").text(classMapping.decision ? "applied" : "not applied"),
            );
            classRow.on("click", function () {
                Semantizer_MappingCard.showMappingCard({ data: { type: "Class", label: classMapping.classLabel } });
            });
            listTable.append(classRow);
        });
        $("#" + Semantizer.graphDivId).append($("<div id='semantizer_mappingList'>").append(listTable));
    };

    // the label of an option, its property or else its kind
    self.getMappingOptionName = function (option) {
        var propertyText = { existingProperty: Semantizer_Classes.getSourcePrefixedLabel(option.propertySource, option.propertyLabel), newProperty: option.newPropertyName }[option.kind];
        var optionName = propertyText || self.mappingKindLabels[option.kind];
        return optionName;
    };

    // the columns the card and the graph show, by table then by group: the columns of the class's own table, then the
    // columns another class maps onto it, read only there; the columns left out listed apart, the ones of kind other only
    // counted, the links of step 4 being among them
    self.getMappingTableViews = function (cardState) {
        var classMapping = cardState.classMapping;
        var tableViewIndex = { tableViews: [], tableViewByTable: {} };
        var ownTableView = self.getOrAddMappingTableView(tableViewIndex, classMapping.table);
        ownTableView.keyColumns = cardState.instance.identifierColumns;
        var otherKindCount = 0;
        var leftOutColumnsKeys = [];
        var mappedColumnsKeys = classMapping.columnMappings.map((columnMapping) => columnMapping.columns.join(", "));
        var userColumnsKeys = Object.keys(cardState.userOptionByColumns);
        var userOnlyColumnsKeys = userColumnsKeys.filter((columnsKey) => mappedColumnsKeys.indexOf(columnsKey) < 0);
        var cardColumnsKeys = mappedColumnsKeys.concat(userOnlyColumnsKeys);
        cardColumnsKeys.forEach(function (columnsKey) {
            var columnMapping = classMapping.columnMappings.find((candidateMapping) => candidateMapping.columns.join(", ") == columnsKey);
            var option = Semantizer_MappingCard.getPickedMappingOption(cardState, columnsKey, columnMapping);
            if (option.kind == "unmapped") {
                leftOutColumnsKeys.push(columnsKey);
                return;
            }
            if (option.kind == "other") {
                otherKindCount += 1;
                return;
            }
            self.addMappingTableColumn(ownTableView, { columnsKey: columnsKey, columnMapping: columnMapping, option: option, ownerClassLabel: null }, classMapping.classLabel);
        });
        classMapping.unmappedColumns.forEach(function (unmappedColumn) {
            if (!cardState.userOptionByColumns[unmappedColumn.column]) {
                leftOutColumnsKeys.push(unmappedColumn.column);
            }
        });
        self.addForeignMappingColumns(classMapping.classLabel, tableViewIndex);
        var shownTableViews = tableViewIndex.tableViews.filter((tableView) => tableView.groups.length > 0 || tableView == ownTableView);
        shownTableViews.forEach((tableView) => tableView.groups.sort((firstGroup, secondGroup) => self.getMappingGroupRank(firstGroup) - self.getMappingGroupRank(secondGroup)));
        var mappingView = { tableViews: shownTableViews, otherKindCount: otherKindCount, leftOutColumnsKeys: leftOutColumnsKeys };
        return mappingView;
    };

    // tableViewIndex: { tableViews, tableViewByTable } of getMappingTableViews, a table view added at its first column
    self.getOrAddMappingTableView = function (tableViewIndex, table) {
        if (!tableViewIndex.tableViewByTable[table]) {
            tableViewIndex.tableViewByTable[table] = { table: table, keyColumns: [], groupByKey: {}, groups: [] };
            tableViewIndex.tableViews.push(tableViewIndex.tableViewByTable[table]);
        }
        return tableViewIndex.tableViewByTable[table];
    };

    self.addMappingTableColumn = function (tableView, mappingColumn, classLabel) {
        // the columns of a class grouped by the kind of value they give
        var mappingGroupTitles = { text: "Text", dates: "Dates", numbers: "Numbers", booleans: "Yes / no", urls: "URLs", implicit: "Implicit classes" };
        var groupKey = self.getMappingGroupKey(mappingColumn.option, classLabel);
        if (!tableView.groupByKey[groupKey]) {
            var isOnOtherClass = groupKey.indexOf("on|") == 0;
            var groupTitle = isOnOtherClass ? "On " + Semantizer_Classes.getSourcePrefixedLabel(Semantizer.currentSource, mappingColumn.option.onClass) : mappingGroupTitles[groupKey];
            tableView.groupByKey[groupKey] = { groupKey: groupKey, title: groupTitle, mappingColumns: [] };
            tableView.groups.push(tableView.groupByKey[groupKey]);
        }
        var group = tableView.groupByKey[groupKey];
        // several classes of one table may map the same column the same way
        var optionName = self.getMappingOptionName(mappingColumn.option);
        var isShownAlready = group.mappingColumns.some((shownColumn) => shownColumn.columnsKey == mappingColumn.columnsKey && self.getMappingOptionName(shownColumn.option) == optionName);
        if (!isShownAlready) {
            group.mappingColumns.push(mappingColumn);
        }
    };

    // the groups of a table in this order, the columns of another class and the implicit classes last
    self.getMappingGroupRank = function (group) {
        var mappingGroupOrder = ["text", "dates", "numbers", "booleans", "urls"];
        var groupRank = mappingGroupOrder.indexOf(group.groupKey);
        if (groupRank > -1) {
            return groupRank;
        }
        var lastRank = group.groupKey == "implicit" ? mappingGroupOrder.length + 1 : mappingGroupOrder.length;
        return lastRank;
    };

    // the columns other classes map onto this one, under their table, as their card picks them; a column of kind other
    // pointing to this class is how the rows of its table reach it, every such column kept, sorted
    self.addForeignMappingColumns = function (classLabel, tableViewIndex) {
        Semantizer.currentStepProposals.classMappings.forEach(function (otherMapping) {
            if (otherMapping.classLabel == classLabel) {
                return;
            }
            otherMapping.columnMappings.forEach(function (columnMapping) {
                var option = columnMapping.decision ? columnMapping.options.find((candidateOption) => candidateOption.id == columnMapping.decision.optionId) : columnMapping.options[0];
                if (!option || option.onClass != classLabel || option.kind == "unmapped") {
                    return;
                }
                var otherTableView = self.getOrAddMappingTableView(tableViewIndex, otherMapping.table);
                if (option.kind != "other") {
                    self.addMappingTableColumn(
                        otherTableView,
                        { columnsKey: columnMapping.columns.join(", "), columnMapping: columnMapping, option: option, ownerClassLabel: otherMapping.classLabel },
                        classLabel,
                    );
                    return;
                }
                columnMapping.columns.forEach(function (column) {
                    if (otherTableView.keyColumns.indexOf(column) < 0) {
                        otherTableView.keyColumns.push(column);
                        otherTableView.keyColumns.sort();
                    }
                });
            });
        });
    };

    // the group of a column by the value it gives: its range for a property, implicit classes for a column becoming a thing
    self.getMappingGroupKey = function (option, classLabel) {
        var mappingGroupKeysByRange = {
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
        var groupKey = mappingGroupKeysByRange[option.range] || "text";
        return groupKey;
    };

    // the class open in levels, as the card groups it: the class, the Id of each table typed by it, every value column on
    // one line joined to its Id by its property, the groups of each table below; implicit classes are one node
    self.drawMappingClassGraph = function (cardMappingView) {
        // the class graph in levels: the class, the Id of each table, every value column on one line, the groups below
        // the column line in three staggered rows, so a long label never meets its neighbour of the same row
        var mappingGraphLayout = {
            classY: -330,
            keyY: -180,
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
        var mappingGroupEdgeColor = "#b9b9b9";
        var cardState = Semantizer_MappingCard.currentMappingCard;
        var classMapping = cardState.classMapping;
        var mappingView = cardMappingView || self.getMappingTableViews(cardState);
        var layout = mappingGraphLayout;
        var propertyColor = LegendOverlayWidget.defaultColors.edge.DatatypeProperty;
        var columnLegendItem = Semantizer_Classes.getLegendItem("Column");
        var rowIndexLegendItem = Semantizer_Classes.getLegendItem("RowIndex");
        var classEdgeColor = AIMappingColumnsGraph.getClassEdge("", "", "", "").color;
        var identifierColumnsKey = cardState.instance.identifierColumns.join(", ");
        var nodes = [];
        var edges = [];
        var keyNodes = [];
        var legendKeys = new Set(["rdfType", Semantizer_Classes.getClassStep(classMapping.classLabel)]);
        var classNodeId = "class|" + classMapping.classLabel;
        var nextX = 0;
        var columnIndex = 0;
        // the right edge of the last node of each row, a long label pushing the next node of its row further
        var rowRightXs = [];
        mappingView.tableViews.forEach(function (tableView) {
            var tableStartX = nextX;
            var tableEndX = nextX;
            var keyNodeId = "key|" + tableView.table;
            tableView.groups.forEach(function (group) {
                var groupNodeId = "group|" + tableView.table + "|" + group.groupKey;
                if (group.groupKey == "implicit") {
                    nodes.push({
                        id: groupNodeId,
                        label: group.title + ", " + group.mappingColumns.length,
                        shape: "ellipse",
                        color: self.mappingValueColumnColor,
                        shadow: true,
                        x: nextX + layout.groupGap,
                        y: layout.groupY,
                    });
                    tableEndX = nextX + layout.groupGap;
                    edges.push({ from: keyNodeId, to: groupNodeId, dashes: [2, 4], color: classEdgeColor });
                    legendKeys.add("valueGroup");
                    legendKeys.add("implicitClasses");
                    nextX += layout.columnSpacing + 2 * layout.groupGap;
                    return;
                }
                var groupColumnXs = [];
                group.mappingColumns.forEach(function (mappingColumn) {
                    var propertyName = self.getMappingOptionName(mappingColumn.option);
                    var propertyEdge = { from: keyNodeId, dashes: true, color: propertyColor, font: { color: propertyColor }, arrows: { to: { enabled: true, type: "arrow" } } };
                    // the Id column giving a property of its own instance
                    if (!mappingColumn.ownerClassLabel && mappingColumn.columnsKey == identifierColumnsKey) {
                        propertyEdge.to = keyNodeId;
                        propertyEdge.label = propertyName;
                        edges.push(propertyEdge);
                        legendKeys.add("datatypeProperty");
                        return;
                    }
                    // two classes may map one column of a table with two properties: one node each
                    var columnNodeId = "column|" + tableView.table + "|" + mappingColumn.columnsKey + "|" + columnIndex;
                    var columnTitle = mappingColumn.ownerClassLabel ? "chosen on the " + mappingColumn.ownerClassLabel + " card" : "";
                    var columnRow = columnIndex % layout.columnRowCount;
                    var columnHalfWidth = (Math.max(mappingColumn.columnsKey.length, propertyName.length) * layout.labelCharWidth) / 2;
                    var rowRightX = rowRightXs[columnRow] === undefined ? nextX : rowRightXs[columnRow] + columnHalfWidth + layout.columnMargin;
                    var columnX = Math.max(nextX, rowRightX);
                    rowRightXs[columnRow] = columnX + columnHalfWidth;
                    nodes.push({
                        id: columnNodeId,
                        label: mappingColumn.columnsKey + "\n<i>" + propertyName + "</i>",
                        title: columnTitle,
                        shape: "box",
                        color: self.mappingValueColumnColor,
                        font: { multi: "html", ital: { color: propertyColor } },
                        x: columnX,
                        y: layout.columnY + columnRow * layout.columnRowOffset,
                    });
                    propertyEdge.to = columnNodeId;
                    edges.push(propertyEdge);
                    edges.push({ from: columnNodeId, to: groupNodeId, color: mappingGroupEdgeColor });
                    groupColumnXs.push(columnX);
                    tableEndX = columnX;
                    columnIndex += 1;
                    nextX = columnX + layout.columnSpacing;
                });
                if (groupColumnXs.length == 0) {
                    return;
                }
                nodes.push({
                    id: groupNodeId,
                    label: group.title,
                    shape: "ellipse",
                    color: self.mappingValueColumnColor,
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
            var hasKeyColumns = tableView.keyColumns.length > 0;
            var isOwnTable = tableView.table == classMapping.table;
            var keyText = hasKeyColumns ? tableView.keyColumns.join(", ") : isOwnTable ? "row" : "no column found";
            var keyLegendItem = hasKeyColumns || !isOwnTable ? columnLegendItem : rowIndexLegendItem;
            var keyNode = {
                id: keyNodeId,
                label: "<i>table " + tableView.table + "</i>\n<b>" + keyText + "</b>",
                title: isOwnTable ? Semantizer_MappingCard.getUriExample(cardState.instance, null) : "",
                shape: keyLegendItem.shape,
                color: keyLegendItem.color,
                font: { multi: "html" },
                x: (tableStartX + tableEndX) / 2,
                y: layout.keyY,
            };
            nodes.push(keyNode);
            keyNodes.push(keyNode);
            legendKeys.add(hasKeyColumns || !isOwnTable ? "mappingColumn" : "rowIndex");
            edges.push(AIMappingColumnsGraph.getClassEdge(keyNodeId, classNodeId, "", "rdf:type"));
            nextX += layout.tableGap;
        });
        var classX = (keyNodes[0].x + keyNodes[keyNodes.length - 1].x) / 2;
        nodes.push({
            id: classNodeId,
            label: Semantizer_Classes.getSourcePrefixedLabel(Semantizer.currentSource, classMapping.classLabel),
            shape: Semantizer_Classes.getLegendItem("Class").shape,
            color: Semantizer_Classes.getClassColor(classMapping.classLabel),
            x: classX,
            y: layout.classY,
        });
        if (Semantizer.stepGraph && Semantizer.stepGraph.network) {
            Semantizer.stepGraph.network.destroy();
        }
        $("#semantizer_mappingList").remove();
        var graphOptions = { visjsOptions: { physics: { enabled: false }, interaction: { hover: true } } };
        var stepGraph = new VisjsGraphClass(Semantizer.graphDivId, { nodes: nodes, edges: edges }, graphOptions);
        Semantizer.stepGraph = stepGraph;
        stepGraph.draw(function () {
            if (Semantizer.stepGraph != stepGraph) {
                return;
            }
            var backButton = $("<button type='button' id='semantizer_mappingBack' class='masterData-applyButton'>").text("Back to the classes");
            backButton.on("click", function () {
                Semantizer_MappingCard.currentMappingCard = null;
                Semantizer.closeCard();
                Semantizer_Classes.drawStepGraph();
            });
            $("#semantizer_mappingBack").remove();
            $("#" + Semantizer.graphDivId).append(backButton);
            Semantizer_Classes.renderStepLegend(legendKeys);
        });
    };

    return self;
})();

export default Semantizer_Mapping;
window.Semantizer_Mapping = Semantizer_Mapping;
