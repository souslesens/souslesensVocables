import JstreeWidget from "../../uiWidgets/jstreeWidget.js";
import AIMappingModeler from "../aiMappingModeler/aiMappingModeler.js";
import AIColumnClassSuggestion from "../aiMappingModeler/aiColumnClassSuggestion.js";
import AIDataSourceManager from "../aiMappingModeler/aiDataSourcesManager.js";
import AIDatabaseSchemaGraph from "../aiMappingModeler/aiDatabaseSchemaGraph.js";
import SemantizerChat from "./semantizerChat.js";

/**
 * Reads the mapping file of the source and its databases, and adds a database or a SQL schema file to it.
 * @module Semantizer_DataInput
 */
var Semantizer_DataInput = (function () {
    var self = {};

    // read and set by the React dialog a database is added with, as DataSourceManager.uploadFormData
    self.uploadFormData = { displayForm: "", currentSource: "", selectedDatabase: "", selectedFiles: [] };
    self.createApp = null;
    // sets createApp, see mainapp/src/semantizer-upload-app.tsx
    import("/assets/semantizer_upload_app.js");
    // the columns by table of the database open, filled by loadCurrentDatabaseColumns
    self.currentDatabaseColumnsByTable = null;
    // { fileName: { ... } }, the CSV files of the mapping of the source
    self.csvSources = {};

    self.getMappingFileName = function () {
        var mappingFileName = "mappings_" + Semantizer.currentSource + "_ALL.json";
        return mappingFileName;
    };

    self.readMappingFile = function (callback) {
        $.ajax({
            type: "GET",
            url: Config.apiUrl + "/data/file",
            data: { dir: "graphs/", fileName: self.getMappingFileName() },
            dataType: "json",
            success: function (mappingText) {
                var mapping = null;
                try {
                    mapping = JSON.parse(mappingText);
                } catch (parseError) {
                    return callback(parseError.message);
                }
                callback(null, mapping);
            },
            error: function (error) {
                // a source never mapped has no file yet
                if (error.status == 404) {
                    return callback(null, null);
                }
                callback("Mapping not read: " + AIColumnClassSuggestion.getErrorText(error));
            },
        });
    };

    // the mapping file of MappingModeler holds its data sources in options.config
    self.loadMappingDataSources = function (callback) {
        self.readMappingFile(function (error, mapping) {
            if (error) {
                return callback(error);
            }
            var mappingConfig = mapping && mapping.options && mapping.options.config;
            self.setMappingDataSources(mappingConfig);
            callback();
        });
    };

    // mappingConfig: options.config of the mapping file, null for a source never mapped
    self.setMappingDataSources = function (mappingConfig) {
        Semantizer.databaseSources = (mappingConfig && mappingConfig.databaseSources) || {};
        self.csvSources = (mappingConfig && mappingConfig.csvSources) || {};
    };

    // the dialog MappingModeler adds a database ("database") or uploads a CSV file ("file") with
    self.showAddDataSourceDialog = function (displayForm, title) {
        var unmountUploadApp = null;
        self.uploadFormData.displayForm = displayForm;
        self.uploadFormData.currentSource = Semantizer.currentSource;
        $("#smallDialogDiv").html("<div id='mount-semantizer-upload-app-here'></div>");
        $("#smallDialogDiv").dialog({
            open: function () {
                unmountUploadApp = self.createApp();
            },
            beforeClose: function () {
                unmountUploadApp();
                // the dialog serves the other tools: React leaves it, its handlers go
                $("#smallDialogDiv").dialog({ open: function () {}, beforeClose: function () {} });
            },
        });
        UI.openDialog("smallDialogDiv", { title: title });
        UI.clampAndCenterDialog("smallDialogDiv");
    };

    // called by the React app once a database is picked: adds it to the mapping
    self.createDataBaseSourceMappings = function () {
        Semantizer_GraphPopupMenu.closeSmallDialog();
        var database = self.uploadFormData.selectedDatabase;
        self.addDataSourceToMappingAndOpen("databaseSources", database.id, { name: database.name });
    };

    // called by the React app once a CSV file is uploaded in data/CSV/<source>/: adds it to the mapping
    self.createCsvSourceMappings = function () {
        Semantizer_GraphPopupMenu.closeSmallDialog();
        self.addDataSourceToMappingAndOpen("csvSources", self.uploadFormData.selectedFiles[0], {});
    };

    // a plain SQL dump of a Postgres schema, read and saved by the server, then added to the mapping as a database whose rows
    // the steps never read
    self.showAddSqlSchemaFileDialog = function () {
        var schemaFileInput = $("<input type='file' accept='.sql'>");
        var submitButton = $("<button class='slsv-button-1' style='margin-top: 12px'>").text("Submit");
        var errorMessageDiv = $("<div style='color: #c0392b; margin-top: 8px'>");
        submitButton.on("click", function () {
            var schemaFile = schemaFileInput[0].files[0];
            if (!schemaFile) {
                return errorMessageDiv.text("Choose a .sql file first.");
            }
            var schemaFileReader = new FileReader();
            schemaFileReader.onload = function () {
                $.ajax({
                    type: "POST",
                    url: Config.apiUrl + "/ai/semantizer/schemaFile",
                    data: JSON.stringify({ source: Semantizer.currentSource, fileName: schemaFile.name, text: schemaFileReader.result }),
                    contentType: "application/json",
                    dataType: "json",
                    success: function (savedSchemaFile) {
                        Semantizer_GraphPopupMenu.closeSmallDialog();
                        self.addDataSourceToMappingAndOpen("databaseSources", savedSchemaFile.id, { name: savedSchemaFile.name, schemaFile: savedSchemaFile.schemaFile });
                    },
                    error: function (error) {
                        errorMessageDiv.text("SQL schema file not read: " + AIColumnClassSuggestion.getErrorText(error));
                    },
                });
            };
            schemaFileReader.readAsText(schemaFile);
        });
        $("#smallDialogDiv").empty().append($("<div>").append(schemaFileInput), submitButton, errorMessageDiv);
        UI.openDialog("smallDialogDiv", { title: "Add SQL schema file" });
        UI.clampAndCenterDialog("smallDialogDiv");
    };

    // the data source is written in the mapping MappingModeler opens, where the server writes the keys the AI finds in a
    // database; one already there keeps its keys and proposals
    self.addDataSourceToMappingAndOpen = function (mappingConfigBranch, dataSourceId, dataSourceEntry) {
        self.readMappingFile(function (error, mapping) {
            if (error) {
                return Semantizer.showHelpMessage(error);
            }
            var currentSourceConfig = Config.sources[Semantizer.currentSource];
            // the mapping MappingModeler starts a source with
            var mappingToSave = mapping || {
                nodes: [],
                edges: [],
                context: {},
                positions: {},
                options: {
                    config: {
                        sparqlServerUrl: currentSourceConfig.sparql_server.url,
                        graphUri: currentSourceConfig.baseUri || currentSourceConfig.graphUri,
                        prefixes: {},
                        lookups: {},
                        databaseSources: {},
                        csvSources: {},
                        isConfigInMappingGraph: true,
                    },
                },
            };
            var mappingConfig = mappingToSave.options.config;
            if (!mappingConfig[mappingConfigBranch]) {
                mappingConfig[mappingConfigBranch] = {};
            }
            if (!mappingConfig[mappingConfigBranch][dataSourceId]) {
                mappingConfig[mappingConfigBranch][dataSourceId] = dataSourceEntry;
            }
            $.ajax({
                type: "POST",
                url: Config.apiUrl + "/data/file",
                data: { dir: "graphs/", fileName: self.getMappingFileName(), data: JSON.stringify(mappingToSave, null, 2) },
                dataType: "json",
                success: function () {
                    self.setMappingDataSources(mappingConfig);
                    self.loadDataSourcesJstree();
                    if (mappingConfigBranch == "databaseSources") {
                        self.openDatabase(dataSourceId);
                    }
                },
                error: function (saveError) {
                    Semantizer.showHelpMessage("Data source not added to the mapping: " + AIColumnClassSuggestion.getErrorText(saveError));
                },
            });
        });
    };

    // the data sources of the mapping, in the tree of MappingModeler with a third branch for the SQL schema files: a click
    // opens a database or a schema file, the menu of each branch adds one
    self.loadDataSourcesJstree = function () {
        var jstreeNodes = [
            { id: "databaseSources", text: "databaseSources", parent: "#", type: "databaseSources", data: { type: "sourceType" } },
            { id: "csvSources", text: "csvSources", parent: "#", type: "CSVS", data: { type: "sourceType" } },
            { id: "sqlSchemaFiles", text: "sqlSchemaFiles", parent: "#", type: "databaseSources", data: { type: "sourceType" } },
        ];
        Object.keys(Semantizer.databaseSources).forEach(function (databaseId) {
            var parentBranchId = Semantizer.databaseSources[databaseId].schemaFile ? "sqlSchemaFiles" : "databaseSources";
            jstreeNodes.push({ id: databaseId, text: Semantizer.getDatabaseName(databaseId), parent: parentBranchId, data: { type: "databaseSource" } });
        });
        Object.keys(self.csvSources).forEach(function (csvFileName) {
            jstreeNodes.push({ id: csvFileName, text: csvFileName, parent: "csvSources", type: "CSV", data: { type: "csvSource" } });
        });
        // the tables of the database open only, as MappingModeler lists those of the database selected
        var currentDatabaseTables = self.currentDatabaseColumnsByTable ? Object.keys(self.currentDatabaseColumnsByTable) : [];
        currentDatabaseTables.forEach(function (tableName) {
            var tableNodeId = Semantizer.currentDatabaseId + "|" + tableName;
            jstreeNodes.push({
                id: tableNodeId,
                text: tableName,
                parent: Semantizer.currentDatabaseId,
                type: "Table",
                data: { type: "table", id: tableName, datasource: Semantizer.currentDatabaseId },
            });
        });
        var jstreeOptions = {
            openAll: true,
            selectTreeNodeFn: function (event, jstreeSelection) {
                if (jstreeSelection.node.data.type == "csvSource") {
                    return Semantizer.showHelpMessage("The AI steps read a database or a SQL schema file, not a CSV file yet.");
                }
                if (jstreeSelection.node.data.type == "databaseSource" && jstreeSelection.node.id != Semantizer.currentDatabaseId) {
                    self.openDatabase(jstreeSelection.node.id);
                }
            },
            contextMenu: function (treeNode) {
                var contextMenuItems = {};
                // a SQL schema file holds no rows
                var isTableWithRows = treeNode.data.type == "table" && !Semantizer.databaseSources[treeNode.data.datasource].schemaFile;
                if (treeNode.id == "databaseSources") {
                    contextMenuItems.addDatabaseSource = { label: "addDatabaseSources", action: () => self.showAddDataSourceDialog("database", "Add DataBase") };
                } else if (treeNode.id == "csvSources") {
                    contextMenuItems.addCsvSource = { label: "add Csv Sources", action: () => self.showAddDataSourceDialog("file", "Add CSV file") };
                } else if (treeNode.id == "sqlSchemaFiles") {
                    contextMenuItems.addSchemaFile = { label: "add SQL schema file", action: self.showAddSqlSchemaFileDialog };
                } else if (treeNode.data.type == "databaseSource") {
                    contextMenuItems.viewSchema = { label: "view schema", action: () => self.showDatabaseSchema(treeNode.id) };
                } else if (treeNode.data.type == "csvSource" || isTableWithRows) {
                    contextMenuItems.viewSampleData = { label: "view sample data", action: () => self.showSampleData(treeNode) };
                }
                if (treeNode.data.type == "table") {
                    contextMenuItems.viewTableSchema = { label: "view schema", action: () => self.showDatabaseSchema(treeNode.data.datasource, treeNode.data.id, false) };
                }
                return contextMenuItems;
            },
        };
        JstreeWidget.loadJsTree("semantizer_dataSourcesJstreeDiv", jstreeNodes, jstreeOptions, function () {
            // the tree is built again once a database opens, which clears its selection
            $("#semantizer_dataSourcesJstreeDiv").jstree(true).select_node(Semantizer.currentDatabaseId, true);
        });
    };

    // AIMappingModeler empties that config when it opens
    self.setAiDataSourceManagerConfig = function (currentDataSource) {
        AIDataSourceManager.currentSlsvSource = Semantizer.currentSource;
        AIDataSourceManager.currentConfig = { csvSources: self.csvSources, currentDataSource: currentDataSource };
    };

    // the schema graph of the AI Mapping Modeler in a dialog: the tables, their declared keys and the keys the AI found;
    // focusTableName centers it, isFocusTableOnly keeps that table and the tables its keys join, over the dialog opened
    self.showDatabaseSchema = function (databaseId, focusTableName, isFocusTableOnly) {
        var schemaDatabase = { id: databaseId, schemaFile: Semantizer.databaseSources[databaseId].schemaFile, tables: null, columnTypes: null, proposals: null };
        async.series(
            [
                function (callbackSeries) {
                    self.readDatabaseSchema(databaseId, function (error, databaseSchema) {
                        if (error) {
                            return callbackSeries(error);
                        }
                        schemaDatabase.tables = databaseSchema.tables;
                        schemaDatabase.columnTypes = databaseSchema.columnTypes;
                        callbackSeries();
                    });
                },
                function (callbackSeries) {
                    Semantizer.requestProposals(databaseId, function (error, proposals) {
                        if (error) {
                            return callbackSeries(AIColumnClassSuggestion.getErrorText(error));
                        }
                        schemaDatabase.proposals = proposals;
                        callbackSeries();
                    });
                },
            ],
            function (error) {
                if (error) {
                    return MainController.errorAlert("Schema not read: " + error);
                }
                if (focusTableName && !schemaDatabase.tables[focusTableName]) {
                    return UI.message("No table " + focusTableName + " in the database");
                }
                self.setAiDataSourceManagerConfig(schemaDatabase);
                var schemaDialogDivId = isFocusTableOnly ? "smallDialogDiv" : "mainDialogDiv";
                var schemaGraphDivId = isFocusTableOnly ? "semantizer_tableSchemaGraphDiv" : "semantizer_schemaGraphDiv";
                var schemaGraphSizeStyle = isFocusTableOnly ? "width: 60vw; height: 60vh" : "width: 90vw; height: 80vh";
                $("#" + schemaDialogDivId).html("<div id='" + schemaGraphDivId + "' style='" + schemaGraphSizeStyle + "'></div>");
                var schemaTitle = isFocusTableOnly ? "Table " + focusTableName + " and its keys" : "Schema of " + Semantizer.getDatabaseName(databaseId);
                UI.openDialog(schemaDialogDivId, { title: schemaTitle });
                AIDatabaseSchemaGraph.drawDatabaseSchema(schemaGraphDivId, focusTableName, isFocusTableOnly);
            },
        );
    };

    // tableOrCsvTreeNode: a table of a database or a CSV file of the tree
    self.showSampleData = function (tableOrCsvTreeNode) {
        // the schema dialog may still be open, reading its sample rows from the database it set
        var schemaDialogDatabase = AIDataSourceManager.currentConfig && AIDataSourceManager.currentConfig.currentDataSource;
        self.setAiDataSourceManagerConfig(schemaDialogDatabase);
        AIMappingModeler.showSampleData(tableOrCsvTreeNode);
    };

    self.openDatabase = function (databaseId) {
        Semantizer.currentDatabaseId = databaseId;
        // forces an async read, a cached one would rebuild the tree inside the jstree click
        self.currentDatabaseColumnsByTable = null;
        Semantizer.decidedSemantizer = null;
        Semantizer.currentStepProposals = null;
        Semantizer.currentStepIndex = 0;
        Semantizer.drawWorkflowTabs();
        $("#semantizer_databaseName").text(Semantizer.getDatabaseName(databaseId));
        Semantizer.endAiWait("");
        Semantizer.closeCard();
        Semantizer.showHelpMessage("The AI reads the database: its keys, then its master data and their classes in the upper ontologies.");
        Semantizer.clearStepGraph();
        SemantizerChat.hide();
        Semantizer.prepareSource(databaseId);
        Semantizer.readProposals(databaseId);
        self.loadCurrentDatabaseColumns(function (error) {
            if (error) {
                return UI.message("Tables of the database not read: " + error);
            }
            self.loadDataSourcesJstree();
        });
    };

    // databaseSchema: { tables: { table: [columns] }, columnTypes: { table: { column: type } } }
    self.readDatabaseSchema = function (databaseId, callback) {
        var columnTypesUrl = null;
        if (Semantizer.databaseSources[databaseId].schemaFile) {
            var schemaFileParams = new URLSearchParams({ source: Semantizer.currentSource, databaseId: databaseId });
            columnTypesUrl = Config.apiUrl + "/ai/semantizer/schemaFile?" + schemaFileParams.toString();
        } else {
            var modelParams = new URLSearchParams({ name: databaseId, type: "sql", withTypes: true });
            columnTypesUrl = Config.apiUrl + "/databases/model?" + modelParams.toString();
        }
        $.ajax({
            type: "GET",
            url: columnTypesUrl,
            dataType: "json",
            success: function (columnTypesByTable) {
                var databaseSchema = { tables: {}, columnTypes: columnTypesByTable };
                for (var table in columnTypesByTable) {
                    databaseSchema.tables[table] = Object.keys(columnTypesByTable[table]);
                }
                callback(null, databaseSchema);
            },
            error: function (error) {
                callback(AIColumnClassSuggestion.getErrorText(error));
            },
        });
    };

    // read once per database
    self.loadCurrentDatabaseColumns = function (callback) {
        if (self.currentDatabaseColumnsByTable) {
            return callback(null, self.currentDatabaseColumnsByTable);
        }
        var databaseId = Semantizer.currentDatabaseId;
        self.readDatabaseSchema(databaseId, function (error, databaseSchema) {
            if (error) {
                return callback(error);
            }
            // another database was opened meanwhile
            if (Semantizer.currentDatabaseId != databaseId) {
                return;
            }
            self.currentDatabaseColumnsByTable = databaseSchema.tables;
            callback(null, databaseSchema.tables);
        });
    };

    return self;
})();

export default Semantizer_DataInput;
window.Semantizer_DataInput = Semantizer_DataInput;
