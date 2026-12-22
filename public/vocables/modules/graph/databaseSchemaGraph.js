import VisjsGraphClass from "./VisjsGraphClass.js";
import LegendOverlayWidget from "../uiWidgets/legendOverlayWidget.js";

/**
 * Schema of a database: its tables, the keys it declares and the keys the AI found, drawn by the tool reading the database.
 * @module DatabaseSchemaGraph
 */
var DatabaseSchemaGraph = (function () {
    var self = {};

    self.visjsGraph = null;
    // { id, tables, columnTypes, proposals, schemaFile }; proposals: { primaryKeys, foreignKeys, foreignKeyMultiplicities } as
    // the schema declares them, and aiKeys: { primaryKeys, foreignKeys }, the keys the AI found
    self.currentDataSource = null;
    // what the tool drawing the schema adds to it, see drawDatabaseSchema
    self.currentToolOptions = null;
    self.tableColor = { background: "#eef3f8", border: "#8aa4c0" };
    self.mappedTableColor = { background: "#e3f4e3", border: "#2e8b2e" };
    self.tableNameColor = "#1f3b5c";
    self.columnNameColor = "#222";
    self.columnTypeColor = "#8a8a8a";
    self.columnKeyColor = "#b8860b";
    self.mappedColumnColor = "#1b7a1b";
    self.currentTableNode = null;
    self.foreignKeyColor = "#555";
    self.aiForeignKeyColor = "#8e44ad";
    self.aiForeignKeyLabelBackground = "#f3e8fa";
    // a monospace font aligns the key, name and type of the columns in three columns
    self.fontFace = "monospace";
    self.columnFontSize = 13;
    self.tableNameFontSize = 15;
    // the text of a table is readable at this scale without zooming
    self.readableScale = 0.85;
    // free space kept between two tables, in canvas pixels
    self.tableGap = 40;
    self.maxSeparationPasses = 200;
    // the html labels of vis.js collapse a run of plain spaces
    self.paddingSpace = "\u00a0";
    self.detailsCellCss = { padding: "2px 8px" };

    // the keys the AI found in the data for this column, those the user deleted left out: { primaryKey, foreignKey }, each
    // null when it found none
    self.getColumnProposedKeys = function (dataSource, table, column) {
        var proposals = dataSource ? dataSource.proposals : null;
        var aiKeys = proposals ? proposals.aiKeys : null;
        if (!aiKeys) {
            return { primaryKey: null, foreignKey: null };
        }
        var primaryKey = aiKeys.primaryKeys.find(function (aiPrimaryKey) {
            return aiPrimaryKey.table == table && aiPrimaryKey.columns.indexOf(column) > -1;
        });
        var foreignKey = aiKeys.foreignKeys.find(function (aiForeignKey) {
            return aiForeignKey.table == table && aiForeignKey.column == column;
        });
        var columnProposedKeys = { primaryKey: primaryKey || null, foreignKey: foreignKey || null };
        return columnProposedKeys;
    };

    // "PK", "FK", "AI PK", "AI FK" and their combinations, or "" for a column outside every key, a csv column, or keys not read
    self.getColumnKeyText = function (dataSource, table, column) {
        var proposals = dataSource ? dataSource.proposals : null;
        if (!proposals) {
            return "";
        }
        var isColumnKey = function (keyColumn) {
            return keyColumn.table_name == table && keyColumn.column_name == column;
        };
        var columnProposedKeys = self.getColumnProposedKeys(dataSource, table, column);
        var keyKinds = [];
        if (proposals.primaryKeys.some(isColumnKey)) {
            keyKinds.push("PK");
        } else if (columnProposedKeys.primaryKey) {
            keyKinds.push("AI PK");
        }
        if (proposals.foreignKeys.some(isColumnKey)) {
            keyKinds.push("FK");
        } else if (columnProposedKeys.foreignKey) {
            keyKinds.push("AI FK");
        }
        var columnKeyText = keyKinds.join(" ");
        return columnKeyText;
    };

    // why the AI holds the column a key, shown on hover; "" when it found no key on it
    self.getColumnAiKeyReason = function (dataSource, table, column) {
        var columnProposedKeys = self.getColumnProposedKeys(dataSource, table, column);
        var reasonTexts = [];
        if (columnProposedKeys.primaryKey) {
            reasonTexts.push("AI PK: " + columnProposedKeys.primaryKey.reason);
        }
        if (columnProposedKeys.foreignKey) {
            reasonTexts.push("AI FK -> " + columnProposedKeys.foreignKey.referencedTable + "." + columnProposedKeys.foreignKey.referencedColumn + ": " + columnProposedKeys.foreignKey.reason);
        }
        var columnAiKeyReason = reasonTexts.join("\n");
        return columnAiKeyReason;
    };

    // a declared foreign key wins over the one the AI found on the same column, as in the column tree
    self.getUndeclaredAiForeignKeys = function (dataSource) {
        var proposals = dataSource ? dataSource.proposals : null;
        if (!proposals || !proposals.aiKeys) {
            return [];
        }
        var undeclaredAiForeignKeys = proposals.aiKeys.foreignKeys.filter(function (aiForeignKey) {
            var isDeclared = proposals.foreignKeys.some(function (foreignKey) {
                return foreignKey.table_name == aiForeignKey.table && foreignKey.column_name == aiForeignKey.column;
            });
            return !isDeclared;
        });
        return undeclaredAiForeignKeys;
    };

    // the columns of a table of the current database, its primary key first: [{ name, type, keyText }]
    self.getOrderedColumnRows = function (table) {
        var dataSource = self.currentDataSource;
        var columnTypes = dataSource.columnTypes[table];
        var columnRows = dataSource.tables[table].map(function (column) {
            return { name: column, type: columnTypes[column], keyText: self.getColumnKeyText(dataSource, table, column) };
        });
        var primaryKeyRows = columnRows.filter(function (columnRow) {
            return columnRow.keyText.indexOf("PK") > -1;
        });
        var otherRows = columnRows.filter(function (columnRow) {
            return columnRow.keyText.indexOf("PK") < 0;
        });
        var orderedRows = primaryKeyRows.concat(otherRows);
        return orderedRows;
    };

    // toolOptions, each optional: focusTable, the table centered instead of the most connected one; isFocusTableOnly, only it and
    // the tables its keys join; getMappedColumnsByTable(), the columns the tool maps, per table; onTableClick(tableNode);
    // showSampleData(tableTreeNode), given a node shaped as a table of the data sources tree
    self.drawDatabaseSchema = function (schemaGraphDiv, dataSource, toolOptions) {
        self.currentDataSource = dataSource;
        self.currentToolOptions = toolOptions;
        var focusTable = toolOptions.focusTable;
        var isFocusTableOnly = toolOptions.isFocusTableOnly;
        var proposals = dataSource.proposals || { foreignKeys: [], aiKeys: null };
        var mappedColumnsByTable = toolOptions.getMappedColumnsByTable ? toolOptions.getMappedColumnsByTable() : {};

        // a composite foreign key is one edge carrying all its column pairs
        var foreignKeyEdges = {};
        proposals.foreignKeys.forEach(function (foreignKey) {
            var edgeId = foreignKey.table_name + "|" + foreignKey.constraint_name;
            var columnPair = foreignKey.column_name + " -> " + foreignKey.referenced_column;
            if (foreignKeyEdges[edgeId]) {
                foreignKeyEdges[edgeId].label += "\n" + columnPair;
                return;
            }
            foreignKeyEdges[edgeId] = {
                id: edgeId,
                from: foreignKey.table_name,
                to: foreignKey.referenced_table,
                label: columnPair,
                arrows: "to",
                color: self.foreignKeyColor,
            };
        });
        var edges = Object.values(foreignKeyEdges);
        // the multiplicities read in the schema, drawn at each end of the edge once the graph is drawn
        var foreignKeyMultiplicities = proposals.foreignKeyMultiplicities || {};
        edges.forEach(function (edge) {
            var multiplicities = foreignKeyMultiplicities[edge.id];
            if (multiplicities) {
                edge.data = { multiplicities: multiplicities };
                edge.title = self.getMultiplicityText(edge.from, edge.to, multiplicities.table, multiplicities.referencedTable);
            }
        });

        self.getUndeclaredAiForeignKeys(dataSource).forEach(function (aiForeignKey) {
            edges.push({
                id: "AI|" + aiForeignKey.table + "|" + aiForeignKey.column,
                from: aiForeignKey.table,
                to: aiForeignKey.referencedTable,
                label: "AI proposal: " + aiForeignKey.column + " -> " + aiForeignKey.referencedColumn,
                title: "Proposed by the AI: " + aiForeignKey.reason,
                arrows: "to",
                dashes: true,
                width: 2,
                color: self.aiForeignKeyColor,
                font: { color: self.aiForeignKeyColor, background: self.aiForeignKeyLabelBackground, size: 12 },
            });
        });

        if (isFocusTableOnly) {
            edges = edges.filter((edge) => edge.from == focusTable || edge.to == focusTable);
        }

        var relationCountByTable = {};
        edges.forEach(function (edge) {
            relationCountByTable[edge.from] = (relationCountByTable[edge.from] || 0) + 1;
            relationCountByTable[edge.to] = (relationCountByTable[edge.to] || 0) + 1;
        });
        var centralTable = null;
        for (var relatedTable in relationCountByTable) {
            if (!centralTable || relationCountByTable[relatedTable] > relationCountByTable[centralTable]) {
                centralTable = relatedTable;
            }
        }
        var maxRelationCount = centralTable ? relationCountByTable[centralTable] : 1;

        var nodes = [];
        for (var table in dataSource.tables) {
            if (isFocusTableOnly && table != focusTable && !relationCountByTable[table]) {
                continue;
            }
            var mappedColumns = mappedColumnsByTable[table] || [];
            // the other columns are in the table details of the context menu, the boxes stay small
            var primaryKeyRows = self.getOrderedColumnRows(table).filter(function (columnRow) {
                return columnRow.keyText.indexOf("PK") > -1;
            });
            var keyTextLengths = primaryKeyRows.map(function (columnRow) {
                return columnRow.keyText.length;
            });
            var nameLengths = primaryKeyRows.map(function (columnRow) {
                return columnRow.name.length;
            });
            var keyWidth = Math.max.apply(null, keyTextLengths);
            var nameWidth = Math.max.apply(null, nameLengths);
            // fonts of the label: mono for the table name, boldital for a key, bold for a mapped column, ital for a type
            var columnLines = primaryKeyRows.map(function (columnRow) {
                var keyCell = "<b><i>" + columnRow.keyText.padEnd(keyWidth, self.paddingSpace) + "</i></b>" + self.paddingSpace;
                var paddedName = columnRow.name.padEnd(nameWidth, self.paddingSpace);
                var nameCell = mappedColumns.indexOf(columnRow.name) > -1 ? "<b>" + paddedName + "</b>" : paddedName;
                return keyCell + nameCell + self.paddingSpace + self.paddingSpace + "<i>" + columnRow.type + "</i>";
            });
            var tableLabelLines = ["<code>" + table + "</code>"].concat(columnLines);
            var tableLabel = tableLabelLines.join("\n");

            // the most connected tables stand out: thicker border, bigger name, more room around them
            var relationCount = relationCountByTable[table] || 0;
            var centrality = relationCount / maxRelationCount;
            var tableColor = mappedColumns.length > 0 ? self.mappedTableColor : self.tableColor;
            nodes.push({
                id: table,
                label: tableLabel,
                shape: "box",
                margin: 10,
                borderWidth: 1 + Math.round(4 * centrality),
                shadow: centrality > 0.5,
                mass: 1 + relationCount,
                // vis.js colors a dragged or selected node otherwise, which reads as a change of mapping state
                color: { background: tableColor.background, border: tableColor.border, highlight: tableColor, hover: tableColor },
                font: {
                    multi: "html",
                    align: "left",
                    face: self.fontFace,
                    size: self.columnFontSize,
                    color: self.columnNameColor,
                    mono: {
                        face: self.fontFace,
                        color: self.tableNameColor,
                        size: self.tableNameFontSize + Math.round(6 * centrality),
                        mod: "bold",
                    },
                    boldital: { face: self.fontFace, color: self.columnKeyColor },
                    bold: { face: self.fontFace, color: self.mappedColumnColor },
                    ital: { face: self.fontFace, color: self.columnTypeColor, mod: "" },
                },
                data: { id: table, label: table, type: "table" },
            });
        }

        // the schema of the previous database would stay under the new canvas
        if (self.visjsGraph) {
            self.visjsGraph.network.destroy();
        }
        var graphOptions = {
            visjsOptions: {
                // set for boxes holding only the primary key; the strong central gravity keeps the unconnected groups of tables near
                physics: { barnesHut: { gravitationalConstant: -10000, centralGravity: 1, springLength: 150, avoidOverlap: 1 }, stabilization: { iterations: 400 } },
                edges: { smooth: false, font: { size: 11, align: "middle" } },
            },
            onclickFn: self.onSchemaGraphClick,
            onRightClickFn: self.showSchemaGraphPopupMenu,
        };
        var schemaGraph = new VisjsGraphClass(schemaGraphDiv, { nodes: nodes, edges: edges }, graphOptions);
        self.visjsGraph = schemaGraph;
        schemaGraph.draw(function () {
            // another database, or the AI keys, redrew the schema meanwhile and destroyed this network
            if (self.visjsGraph != schemaGraph) {
                return;
            }
            // physics only places the tables, a dragged table then stays where it is dropped
            schemaGraph.network.setOptions({ physics: false });
            self.separateOverlappingTables(schemaGraph);
            schemaGraph.network.on("afterDrawing", function (canvasContext) {
                self.drawMultiplicities(schemaGraph.network, canvasContext);
            });
            schemaGraph.network.redraw();
            // after the canvas of vis.js, which would cover a legend added before it
            LegendOverlayWidget.destroy(schemaGraphDiv);
            var legendNodes = [{ type: "table", label: "Table", color: self.tableColor.background, swatch: "box" }];
            if (toolOptions.getMappedColumnsByTable) {
                legendNodes.push({ type: "mappedTable", label: "Mapped table, its mapped columns in green", color: self.mappedTableColor.background, swatch: "box" });
            }
            LegendOverlayWidget.render(schemaGraphDiv, {
                title: "🔍 Legend",
                items: {
                    nodes: legendNodes,
                    edges: [
                        { cat: "foreignKey", label: "Foreign key declared in the database", color: self.foreignKeyColor, swatch: "line" },
                        { cat: "aiForeignKey", label: "Foreign key proposed by the AI", color: self.aiForeignKeyColor, swatch: "dashed" },
                    ],
                },
            });
            var focusedTable = focusTable || centralTable;
            if (focusedTable) {
                schemaGraph.network.focus(focusedTable, { scale: self.readableScale });
            }
        });
    };

    self.multiplicityFont = "bold 13px sans-serif";
    // canvas pixels between the border of a table and its multiplicity, along the edge and aside of it
    self.multiplicityDistanceAlongEdge = 16;
    self.multiplicityDistanceAsideEdge = 10;

    // each multiplicity beside the table it counts, where the edge leaves its box, as on a UML association: vis.js has a
    // single label per edge, in its middle
    self.drawMultiplicities = function (network, canvasContext) {
        canvasContext.font = self.multiplicityFont;
        canvasContext.textAlign = "center";
        canvasContext.textBaseline = "middle";
        canvasContext.lineWidth = 4;
        canvasContext.strokeStyle = "#fff";
        canvasContext.fillStyle = self.foreignKeyColor;
        network.body.data.edges.forEach(function (edge) {
            if (!edge.data || !edge.data.multiplicities) {
                return;
            }
            var tablePositions = network.getPositions([edge.from, edge.to]);
            var fromPosition = tablePositions[edge.from];
            var toPosition = tablePositions[edge.to];
            if (!fromPosition || !toPosition || edge.from == edge.to) {
                return;
            }
            var edgeLength = Math.hypot(toPosition.x - fromPosition.x, toPosition.y - fromPosition.y);
            var edgeDirection = { x: (toPosition.x - fromPosition.x) / edgeLength, y: (toPosition.y - fromPosition.y) / edgeLength };
            var tableEnds = [
                { table: edge.from, center: fromPosition, direction: edgeDirection, multiplicity: edge.data.multiplicities.table },
                { table: edge.to, center: toPosition, direction: { x: -edgeDirection.x, y: -edgeDirection.y }, multiplicity: edge.data.multiplicities.referencedTable },
            ];
            tableEnds.forEach(function (tableEnd) {
                var tableBox = network.getBoundingBox(tableEnd.table);
                var halfWidth = (tableBox.right - tableBox.left) / 2;
                var halfHeight = (tableBox.bottom - tableBox.top) / 2;
                // distance from the center to the border of the box, along the edge
                var distanceToWidthBorder = tableEnd.direction.x == 0 ? Infinity : halfWidth / Math.abs(tableEnd.direction.x);
                var distanceToHeightBorder = tableEnd.direction.y == 0 ? Infinity : halfHeight / Math.abs(tableEnd.direction.y);
                var distanceAlongEdge = Math.min(distanceToWidthBorder, distanceToHeightBorder) + self.multiplicityDistanceAlongEdge;
                var textX = tableEnd.center.x + tableEnd.direction.x * distanceAlongEdge - tableEnd.direction.y * self.multiplicityDistanceAsideEdge;
                var textY = tableEnd.center.y + tableEnd.direction.y * distanceAlongEdge + tableEnd.direction.x * self.multiplicityDistanceAsideEdge;
                canvasContext.strokeText(tableEnd.multiplicity, textX, textY);
                canvasContext.fillText(tableEnd.multiplicity, textX, textY);
            });
        });
    };

    // the UML multiplicities of a foreign key read as two sentences, each counted from a row of one table
    self.getMultiplicityText = function (table, referencedTable, tableMultiplicity, referencedTableMultiplicity) {
        var multiplicityText = "Per row of " + table + ": " + referencedTableMultiplicity + " " + referencedTable + "\nPer row of " + referencedTable + ": " + tableMultiplicity + " " + table;
        return multiplicityText;
    };

    // barnesHut sees a box as a circle: tall tables still overlap once the physics is stopped
    self.separateOverlappingTables = function (schemaGraph) {
        var network = schemaGraph.network;
        var tableIds = schemaGraph.data.nodes.getIds();
        var positions = network.getPositions(tableIds);
        var halfSizes = {};
        tableIds.forEach(function (tableId) {
            var boundingBox = network.getBoundingBox(tableId);
            halfSizes[tableId] = {
                width: (boundingBox.right - boundingBox.left + self.tableGap) / 2,
                height: (boundingBox.bottom - boundingBox.top + self.tableGap) / 2,
            };
        });

        for (var passIndex = 0; passIndex < self.maxSeparationPasses; passIndex++) {
            // every shift of a pass is measured on the positions it started from, then applied
            var shifts = {};
            tableIds.forEach(function (tableId) {
                shifts[tableId] = { x: 0, y: 0 };
            });
            var hasOverlap = false;
            for (var firstTableIndex = 0; firstTableIndex < tableIds.length; firstTableIndex++) {
                for (var secondTableIndex = firstTableIndex + 1; secondTableIndex < tableIds.length; secondTableIndex++) {
                    var firstTable = tableIds[firstTableIndex];
                    var secondTable = tableIds[secondTableIndex];
                    var distanceX = positions[secondTable].x - positions[firstTable].x;
                    var distanceY = positions[secondTable].y - positions[firstTable].y;
                    var overlapX = halfSizes[firstTable].width + halfSizes[secondTable].width - Math.abs(distanceX);
                    var overlapY = halfSizes[firstTable].height + halfSizes[secondTable].height - Math.abs(distanceY);
                    if (overlapX <= 0 || overlapY <= 0) {
                        continue;
                    }
                    hasOverlap = true;
                    // the two tables part along the axis where they overlap least, each by half of it
                    if (overlapX < overlapY) {
                        var shiftX = ((distanceX < 0 ? -1 : 1) * overlapX) / 2;
                        shifts[firstTable].x -= shiftX;
                        shifts[secondTable].x += shiftX;
                    } else {
                        var shiftY = ((distanceY < 0 ? -1 : 1) * overlapY) / 2;
                        shifts[firstTable].y -= shiftY;
                        shifts[secondTable].y += shiftY;
                    }
                }
            }
            if (!hasOverlap) {
                break;
            }
            tableIds.forEach(function (tableId) {
                positions[tableId].x += shifts[tableId].x;
                positions[tableId].y += shifts[tableId].y;
            });
        }

        var movedTables = tableIds.map(function (tableId) {
            return { id: tableId, x: positions[tableId].x, y: positions[tableId].y };
        });
        schemaGraph.data.nodes.update(movedTables);
    };

    self.onSchemaGraphClick = function (node) {
        PopupMenuWidget.hidePopup("popupMenuWidgetDiv");
        // an edge or the blank canvas
        if (!node || !node.data || !self.currentToolOptions.onTableClick) {
            return;
        }
        self.currentToolOptions.onTableClick(node);
    };

    self.showSchemaGraphPopupMenu = function (node, point, event) {
        // an edge or the blank canvas
        if (!node || !node.data) {
            return;
        }
        self.currentTableNode = node;
        var html = '    <span class="popupMenuItem" onclick="DatabaseSchemaGraph.showTableDetails()">table details</span>';
        // a SQL schema file holds no row
        if (self.currentToolOptions.showSampleData && !self.currentDataSource.schemaFile) {
            html += '    <span class="popupMenuItem" onclick="DatabaseSchemaGraph.showSampleData()">show sample data</span>';
        }
        $("#popupMenuWidgetDiv").html(html);
        point.x = event.x;
        point.y = event.y;
        PopupMenuWidget.showPopup(point, "popupMenuWidgetDiv");
    };

    // every column of the table with its key, its type and whether it is mapped; the AI reason of a key on hover
    self.showTableDetails = function () {
        var table = self.currentTableNode.id;
        var mappedColumnsByTable = self.currentToolOptions.getMappedColumnsByTable ? self.currentToolOptions.getMappedColumnsByTable() : {};
        var mappedColumns = mappedColumnsByTable[table] || [];
        var columnsTable = $("<table style='border-collapse: collapse; font-family: " + self.fontFace + "'>");
        var headerRow = $("<tr>");
        ["Key", "Column", "Type", "Mapped"].forEach(function (headerText) {
            headerRow.append($("<th>").css(self.detailsCellCss).css("text-align", "left").text(headerText));
        });
        columnsTable.append(headerRow);
        self.getOrderedColumnRows(table).forEach(function (columnRow) {
            var isMapped = mappedColumns.indexOf(columnRow.name) > -1;
            var columnTableRow = $("<tr>").attr("title", self.getColumnAiKeyReason(self.currentDataSource, table, columnRow.name));
            columnTableRow.append($("<td>").css(self.detailsCellCss).css("color", self.columnKeyColor).text(columnRow.keyText));
            columnTableRow.append(
                $("<td>")
                    .css(self.detailsCellCss)
                    .css("color", isMapped ? self.mappedColumnColor : self.columnNameColor)
                    .text(columnRow.name),
            );
            columnTableRow.append($("<td>").css(self.detailsCellCss).css("color", self.columnTypeColor).text(columnRow.type));
            columnTableRow.append(
                $("<td>")
                    .css(self.detailsCellCss)
                    .text(isMapped ? "yes" : ""),
            );
            columnsTable.append(columnTableRow);
        });
        var dialogDiv = $("#smallDialogDiv");
        dialogDiv.empty();
        dialogDiv.append(columnsTable);
        UI.openDialog("smallDialogDiv", { title: "Table " + table });
    };

    // shaped as a table node of the data sources tree, which names its data source in its parent or in its data
    self.showSampleData = function () {
        var dataSourceId = self.currentDataSource.id;
        var tableTreeNode = { id: self.currentTableNode.id, parent: dataSourceId, data: { type: "table", id: self.currentTableNode.id, datasource: dataSourceId } };
        self.currentToolOptions.showSampleData(tableTreeNode);
    };

    return self;
})();

export default DatabaseSchemaGraph;
window.DatabaseSchemaGraph = DatabaseSchemaGraph;
