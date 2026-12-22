import DatabaseSchemaGraph from "../../graph/databaseSchemaGraph.js";
import AIMappingColumnsGraph from "./aiMappingColumnsGraph.js";
import AIDataSourceManager from "./aiDataSourcesManager.js";
import AIMappingModeler from "./aiMappingModeler.js";

/**
 * Schema of the selected database, drawn in place of the mapping graph and never saved with it.
 * @module AIDatabaseSchemaGraph
 */
var AIDatabaseSchemaGraph = (function () {
    var self = {};

    self.graphDiv = "mappingModeler_schemaGraphDiv";

    self.showMappingGraph = function () {
        $("#" + self.graphDiv).css("display", "none");
        $("#" + AIMappingColumnsGraph.graphDiv).css("display", "block");
    };

    // the columns of the current database drawn in the mapping graph, per table
    self.getMappedColumnsByTable = function () {
        var dataSource = AIDataSourceManager.currentConfig.currentDataSource;
        var mappedColumnsByTable = {};
        AIMappingColumnsGraph.visjsGraph.data.nodes.forEach(function (graphNode) {
            var isDataSourceColumn = graphNode.data && graphNode.data.type == "Column" && graphNode.data.datasource == dataSource.id;
            if (!isDataSourceColumn) {
                return;
            }
            if (!mappedColumnsByTable[graphNode.data.dataTable]) {
                mappedColumnsByTable[graphNode.data.dataTable] = [];
            }
            mappedColumnsByTable[graphNode.data.dataTable].push(graphNode.data.label);
        });
        return mappedColumnsByTable;
    };

    self.drawDatabaseSchema = function () {
        $("#" + AIMappingColumnsGraph.graphDiv).css("display", "none");
        $("#" + self.graphDiv).css("display", "block");
        var toolOptions = {
            getMappedColumnsByTable: self.getMappedColumnsByTable,
            onTableClick: self.selectTableInTree,
            showSampleData: AIMappingModeler.showSampleData,
        };
        DatabaseSchemaGraph.drawDatabaseSchema(self.graphDiv, AIDataSourceManager.currentConfig.currentDataSource, toolOptions);
    };

    // the tree selection opens the mapping of the table and brings the mapping graph back
    self.selectTableInTree = function (tableNode) {
        var dataSourcesTree = $("#" + AIDataSourceManager.dataSourcejstreeDivId).jstree(true);
        dataSourcesTree.deselect_all(true);
        dataSourcesTree.select_node(tableNode.id);
    };

    return self;
})();

export default AIDatabaseSchemaGraph;
window.AIDatabaseSchemaGraph = AIDatabaseSchemaGraph;
