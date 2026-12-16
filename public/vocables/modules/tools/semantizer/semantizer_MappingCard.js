import AIColumnClassSuggestion from "../aiMappingModeler/aiColumnClassSuggestion.js";

/**
 * Step 6 of Semantizer: the card of the mapping of one class, its instance and what each column becomes.
 * @module Semantizer_MappingCard
 */
var Semantizer_MappingCard = (function () {
    var self = {};

    // the class mapping whose card is shown, by its class id, with its instance and column options picked, not applied yet:
    // { classId, instance, optionIdByColumns, userOptionByColumns, openedColumnsText }
    self.currentMappingCard = null;

    self.showMappingCard = function (node) {
        if (!node || !node.data || node.data.type != "Class") {
            return;
        }
        var classMapping = Semantizer.currentStepProposals.classMappings.find((candidateMapping) => candidateMapping.classLabel == node.data.label);
        self.currentMappingCard = self.buildMappingCard(classMapping);
        self.renderMappingCard();
    };

    // a class mapping of the step shown by its class id, null once its class is gone
    self.getClassMapping = function (classId) {
        var classMapping = Semantizer.currentStepProposals.classMappings.find((candidateMapping) => candidateMapping.classId == classId) || null;
        return classMapping;
    };

    // the card drawn again from its class id once the proposals changed, closed when its class is gone; what the card picked
    // starts again from the mapping saved
    self.refreshMappingCard = function () {
        var classMapping = self.getClassMapping(self.currentMappingCard.classId);
        if (!classMapping) {
            return Semantizer.closeCard();
        }
        self.currentMappingCard = self.buildMappingCard(classMapping);
        self.renderMappingCard();
    };

    // what the card shows picked: the applied mapping, else the proposal of the AI, its first option per column. An option
    // the user makes in Other waits in userOptionByColumns until Apply
    self.buildMappingCard = function (classMapping) {
        // a class the model failed on has no instance yet
        var emptyInstance = { identifierColumns: [], uriType: "fromLabel", prefixURI: "", suffixURI: "", labelColumn: null, reason: "" };
        var appliedInstance = classMapping.decision ? classMapping.decision.instance : classMapping.instance || emptyInstance;
        var optionIdByColumns = {};
        classMapping.columnMappings.forEach(function (columnMapping) {
            var firstOption = columnMapping.options[0];
            optionIdByColumns[columnMapping.columns.join(", ")] = columnMapping.decision ? columnMapping.decision.optionId : firstOption && firstOption.id;
        });
        var mappingCard = {
            classId: classMapping.classId,
            instance: JSON.parse(JSON.stringify(appliedInstance)),
            optionIdByColumns: optionIdByColumns,
            userOptionByColumns: {},
            openedColumnsText: null,
        };
        return mappingCard;
    };

    // the option a column takes on the card: the one the user made, else the AI option picked
    self.getPickedColumnOption = function (mappingCard, columnsText, columnMapping) {
        var userOption = mappingCard.userOptionByColumns[columnsText];
        if (userOption) {
            return userOption;
        }
        var pickedOption = columnMapping ? columnMapping.options.find((option) => option.id == mappingCard.optionIdByColumns[columnsText]) : null;
        return pickedOption;
    };

    // what the data shows of a column, as the server measured it
    self.getColumnEvidenceText = function (evidence) {
        var shownSampleValueCount = 3;
        if (!evidence) {
            return "";
        }
        if (evidence.isSchemaOnly) {
            return evidence.type + ", no rows read: the source is a SQL schema file";
        }
        var frequentTexts = evidence.frequentValues.map((frequentValue) => frequentValue.value + " (" + frequentValue.rowCount + ")");
        var shownSampleValues = evidence.sampleValues.slice(0, shownSampleValueCount);
        var evidenceText =
            evidence.type +
            ", " +
            evidence.filledCount +
            " of " +
            evidence.rowCount +
            " rows filled, " +
            evidence.distinctCount +
            " distinct" +
            (frequentTexts.length > 0 ? "; most frequent " + frequentTexts.join(", ") : "") +
            (shownSampleValues.length > 0 ? "; e.g. " + shownSampleValues.join(" | ") : "");
        return evidenceText;
    };

    // a select of the columns of the table, none included for an optional field
    self.getColumnSelect = function (tableColumns, selectedColumn, hasNoneOption) {
        var columnSelect = $("<select>");
        if (hasNoneOption) {
            columnSelect.append($("<option>").val("").text("none"));
        }
        tableColumns.forEach((tableColumn) => columnSelect.append($("<option>").val(tableColumn).text(tableColumn)));
        columnSelect.val(selectedColumn || "");
        return columnSelect;
    };

    // the URI one row gives, built as triplesMaker builds it: the graph, the prefix with a "-" when it ends with no
    // separator, the identifier value, the suffix
    self.getUriExample = function (instance, identifierEvidence) {
        if (instance.uriType == "blankNode") {
            return "_:b1";
        }
        var graphUri = Config.sources[Semantizer.currentSource].graphUri;
        var baseUri = graphUri.endsWith("/") ? graphUri : graphUri + "/";
        // triplesMaker's randomIdentifier branch returns an undefined blank node before building any URI
        if (instance.uriType == "randomIdentifier") {
            return "no URI: triplesMaker.js builds none for randomIdentifier today";
        }
        var uriExample = baseUri + self.getUriPrefixText(instance.prefixURI) + self.getUriSampleValue(instance, identifierEvidence) + (instance.suffixURI || "");
        return uriExample;
    };

    // a "-" when the prefix ends with no separator
    self.getUriPrefixText = function (prefixUri) {
        // the separators after which util.hasURISeparator adds no "-" to the prefix
        var uriSeparators = ["/", "-", "_", "#", ":"];
        var prefix = prefixUri || "";
        var hasNoSeparator = prefix && uriSeparators.indexOf(prefix.slice(-1)) < 0;
        var prefixText = hasNoSeparator ? prefix + "-" : prefix;
        return prefixText;
    };

    // the value one row gives the URI, its Id columns named when the data shows no sample
    self.getUriSampleValue = function (instance, identifierEvidence) {
        var hasSample = identifierEvidence && identifierEvidence.sampleValues.length > 0;
        var sampleValue = hasSample ? common.formatStringForTriple(String(identifierEvidence.sampleValues[0]), true) : "{" + instance.identifierColumns.join(", ") + "}";
        return sampleValue;
    };

    // the card of one class: how one row gives one instance, then one line per column, the columns left out folded; what the
    // data shows and the reasons of the AI on hover
    self.renderMappingCard = function () {
        var mappingCard = self.currentMappingCard;
        var classMapping = self.getClassMapping(mappingCard.classId);
        var cardDiv = $("#semantizer_card");
        cardDiv.empty();
        var headerPanel = $("<div class='semantizer-panel'>");
        headerPanel.append(
            $("<div class='semantizer-optionTitle'>").text(Semantizer_Classes.getSourcePrefixedLabel(Semantizer.currentSource, classMapping.classLabel)),
            $("<div>").text("Table " + classMapping.table + (classMapping.otherTables.length > 0 ? ", also " + classMapping.otherTables.join(", ") : "")),
        );
        if (classMapping.error) {
            headerPanel.append($("<div class='semantizer-note'>").text("The model gave no mapping for this class: " + classMapping.error));
        }
        var applyButton = $("<button type='button' class='semantizer-cardButton'>").text("Apply");
        applyButton.on("click", function () {
            var columnChoices = [];
            for (const [columnsText, optionId] of Object.entries(mappingCard.optionIdByColumns)) {
                if (optionId && !mappingCard.userOptionByColumns[columnsText]) {
                    columnChoices.push({ columns: columnsText, optionId: optionId });
                }
            }
            for (const [columnsText, userOption] of Object.entries(mappingCard.userOptionByColumns)) {
                columnChoices.push({ columns: columnsText, option: userOption });
            }
            Semantizer.changeProposalByHand("apply_class_mapping", { classLabel: classMapping.classLabel, instance: mappingCard.instance, columnChoices: columnChoices });
        });
        var undoButton = $("<button type='button' class='semantizer-cardButton'>").text("Undo the choice");
        undoButton.prop("disabled", !classMapping.decision);
        undoButton.on("click", function () {
            Semantizer.changeProposalByHand("undo_class_mapping", { classLabel: classMapping.classLabel });
        });
        var appliedStatusText = classMapping.decision ? "applied, " + classMapping.columnMappings.length + " columns chosen" : "nothing applied yet";
        var footerDiv = $("<div class='semantizer-footer'>");
        footerDiv.append(
            $("<div>").append($("<span class='semantizer-writtenLabel'>").text("Mapping"), $("<span>").text(appliedStatusText)),
            $("<div class='semantizer-footerButtons'>").append(undoButton, applyButton),
        );
        var mappingView = Semantizer_Mapping.getMappingView(mappingCard);
        cardDiv.append(headerPanel, self.getMappingInstanceDiv(mappingCard), self.getMappingColumnsDiv(mappingCard, mappingView), footerDiv);
        Semantizer_Mapping.drawMappingClassGraph(mappingView);
        Semantizer.openCard(classMapping.classLabel);
    };

    // the identifier, the URI and the label of the instance, each changeable before Apply; the URI reads as the row gives
    // it: the graph, the prefix typed, the value of the Id, the suffix
    self.getMappingInstanceDiv = function (mappingCard) {
        var mappingUriTypeLabels = { fromLabel: "from the Id", blankNode: "blank node", randomIdentifier: "random" };
        var classMapping = self.getClassMapping(mappingCard.classId);
        var instance = mappingCard.instance;
        var instanceDiv = $("<div class='semantizer-cardSection'>").append(
            $("<div class='semantizer-cardSectionTitle'>").append(
                $("<span>").text("Instance "),
                $("<span class='semantizer-help'>")
                    .text("?")
                    .attr("title", instance.reason || ""),
            ),
        );
        if (classMapping.isImplicit) {
            instanceDiv.append($("<div>").text(instance.reason));
            return instanceDiv;
        }
        var evidenceByColumn = {};
        classMapping.columnMappings.forEach(function (columnMapping) {
            columnMapping.evidences.forEach((evidence) => (evidenceByColumn[evidence.column] = evidence));
        });
        classMapping.unmappedColumns.forEach((unmappedColumn) => (evidenceByColumn[unmappedColumn.column] = unmappedColumn.evidence));
        var tableColumns = Object.keys(evidenceByColumn);
        var identifierColumnsText = instance.identifierColumns.join(", ");
        var identifierSelect = self.getColumnSelect(tableColumns, identifierColumnsText, true);
        // a composite identifier stays as the AI or the applied mapping gave it
        if (instance.identifierColumns.length > 1) {
            identifierSelect.append($("<option>").val(identifierColumnsText).text(identifierColumnsText));
            identifierSelect.val(identifierColumnsText);
        }
        var identifierEvidence = evidenceByColumn[instance.identifierColumns[0]];
        identifierSelect.attr("title", self.getColumnEvidenceText(identifierEvidence));
        identifierSelect.on("change", function () {
            var selectedIdentifier = identifierSelect.val();
            instance.identifierColumns = selectedIdentifier ? selectedIdentifier.split(", ") : [];
            self.renderMappingCard();
        });
        var graphUri = Config.sources[Semantizer.currentSource].graphUri;
        var graphUriSegments = graphUri.split("/");
        var nonEmptyGraphUriSegments = graphUriSegments.filter((uriSegment) => uriSegment);
        var graphUriBaseSpan = $("<span class='semantizer-uriBase'>")
            .text(".../" + nonEmptyGraphUriSegments[nonEmptyGraphUriSegments.length - 1] + "/")
            .attr("title", graphUri);
        var prefixInput = $("<input type='text' size='10' placeholder='prefix'>").val(instance.prefixURI);
        var prefixSeparator = $("<span class='semantizer-uriBase'>");
        var identifierSampleSpan = $("<span class='semantizer-uriValue'>")
            .css("background", Semantizer_Classes.getLegendItem("Column").color)
            .text(self.getUriSampleValue(instance, identifierEvidence))
            .attr("title", "value of " + identifierColumnsText);
        var suffixInput = $("<input type='text' size='6' placeholder='suffix'>").val(instance.suffixURI || "");
        var uriBuilder = $("<div class='semantizer-uriBuilder'>").append(graphUriBaseSpan, prefixInput, prefixSeparator, identifierSampleSpan, suffixInput);
        var uriExampleText = $("<div class='semantizer-uriExample'>");
        var uriTypeButtons = $("<div>");
        var uriControls = { uriBuilder: uriBuilder, uriExampleText: uriExampleText, prefixSeparator: prefixSeparator, uriTypeButtons: uriTypeButtons };
        Object.keys(mappingUriTypeLabels).forEach(function (uriType) {
            var uriTypeButton = $("<button type='button' class='semantizer-optionChip'>").text(mappingUriTypeLabels[uriType]).data("uriType", uriType);
            uriTypeButton.on("click", function () {
                instance.uriType = uriType;
                self.refreshInstanceUriControls(instance, identifierEvidence, uriControls);
            });
            uriTypeButtons.append(uriTypeButton);
        });
        prefixInput.on("input", function () {
            instance.prefixURI = prefixInput.val().trim();
            self.refreshInstanceUriControls(instance, identifierEvidence, uriControls);
        });
        suffixInput.on("input", function () {
            instance.suffixURI = suffixInput.val().trim();
            self.refreshInstanceUriControls(instance, identifierEvidence, uriControls);
        });
        self.refreshInstanceUriControls(instance, identifierEvidence, uriControls);
        var labelSelect = self.getColumnSelect(tableColumns, instance.labelColumn, true);
        labelSelect.attr("title", self.getColumnEvidenceText(evidenceByColumn[instance.labelColumn]));
        labelSelect.on("change", function () {
            instance.labelColumn = labelSelect.val() || null;
            self.renderMappingCard();
        });
        var instanceTable = $("<table class='semantizer-cardFields'>");
        [
            ["Id", identifierSelect],
            ["Label", labelSelect],
            ["URI", $("<div>").append(uriBuilder, uriExampleText, uriTypeButtons)],
        ].forEach(function ([fieldName, fieldControl]) {
            instanceTable.append($("<tr>").append($("<td class='semantizer-cardFieldName'>").text(fieldName), $("<td>").append(fieldControl)));
        });
        instanceDiv.append(instanceTable);
        return instanceDiv;
    };

    // uriControls: the elements of the URI drawn by getMappingInstanceDiv
    self.refreshInstanceUriControls = function (instance, identifierEvidence, uriControls) {
        var isFromLabel = instance.uriType == "fromLabel";
        uriControls.uriBuilder.toggle(isFromLabel);
        uriControls.uriExampleText.toggle(!isFromLabel).text(self.getUriExample(instance, identifierEvidence));
        var prefixText = self.getUriPrefixText(instance.prefixURI);
        uriControls.prefixSeparator.text(prefixText.slice((instance.prefixURI || "").length));
        uriControls.uriTypeButtons.children().each(function () {
            $(this).toggleClass("semantizer-optionChipOpened", $(this).data("uriType") == instance.uriType);
        });
    };

    // the columns by table then by group of values, each with the option it takes; the implicit classes in chips, decided
    // later; a column another class maps here shown read only, chosen on its card; the columns of kind other counted, the
    // columns left out folded
    self.getMappingColumnsDiv = function (mappingCard, mappingView) {
        var hasSeveralTables = mappingView.tableViews.length > 1;
        var columnsDiv = $("<div class='semantizer-cardSection'>");
        mappingView.tableViews.forEach(function (tableView) {
            if (hasSeveralTables) {
                var identifierColumnsText = tableView.identifierColumns.length > 0 ? ", by " + tableView.identifierColumns.join(", ") : "";
                columnsDiv.append($("<div class='semantizer-tableTitle'>").text("table " + tableView.table + identifierColumnsText));
            }
            tableView.groups.forEach(function (group) {
                var groupDiv = $("<div class='semantizer-group'>").append(
                    $("<div class='semantizer-groupTitle'>").append($("<span>").text(group.title), $("<span>").text(group.mappingColumns.length)),
                );
                if (group.groupId == "implicit") {
                    groupDiv.append(self.getImplicitColumnChips(mappingCard, group));
                    columnsDiv.append(groupDiv);
                    return;
                }
                var groupTable = $("<table class='semantizer-cardFields'>");
                group.mappingColumns.forEach(function (mappingColumn) {
                    var columnRows = mappingColumn.chosenOnClassLabel
                        ? self.getOtherClassColumnRow(mappingCard, mappingColumn)
                        : self.getMappingColumnRows(mappingCard, mappingColumn.columnsText, mappingColumn.columnMapping);
                    groupTable.append(columnRows);
                });
                columnsDiv.append(groupDiv.append(groupTable));
            });
        });
        if (mappingView.otherKindColumnCount > 0) {
            columnsDiv.append($("<div class='semantizer-note'>").text(mappingView.otherKindColumnCount + " columns of kind other, the relations of step 4 among them"));
        }
        if (mappingView.leftOutColumnsTexts.length > 0) {
            var classMapping = self.getClassMapping(mappingCard.classId);
            var leftOutTable = $("<table class='semantizer-cardFields'>");
            mappingView.leftOutColumnsTexts.forEach(function (columnsText) {
                var columnMapping = classMapping.columnMappings.find((candidateColumnMapping) => candidateColumnMapping.columns.join(", ") == columnsText);
                leftOutTable.append(self.getMappingColumnRows(mappingCard, columnsText, columnMapping));
            });
            var leftOutDetails = $("<details>").append($("<summary>").text(mappingView.leftOutColumnsTexts.length + " columns left out"), leftOutTable);
            leftOutDetails.prop("open", mappingView.leftOutColumnsTexts.indexOf(mappingCard.openedColumnsText) > -1);
            columnsDiv.append(leftOutDetails);
        }
        return columnsDiv;
    };

    // hover texts of a column, a column left out included
    self.getColumnTooltipTexts = function (classMapping, columnsText, columnMapping) {
        if (columnMapping) {
            var evidenceTexts = columnMapping.evidences.map((evidence) => evidence.column + ": " + self.getColumnEvidenceText(evidence));
            var sampleTexts = columnMapping.evidences.map((evidence) => self.getColumnSampleText(evidence));
            var mappedColumnTooltipTexts = { evidenceText: evidenceTexts.join("\n"), reason: columnMapping.reason, sampleText: sampleTexts.join(" + ") };
            return mappedColumnTooltipTexts;
        }
        var unmappedColumn = classMapping.unmappedColumns.find((candidateColumn) => candidateColumn.column == columnsText);
        var leftOutColumnTooltipTexts = {
            evidenceText: unmappedColumn ? self.getColumnEvidenceText(unmappedColumn.evidence) : "",
            reason: unmappedColumn ? unmappedColumn.reason : "",
            sampleText: unmappedColumn ? self.getColumnSampleText(unmappedColumn.evidence) : "",
        };
        return leftOutColumnTooltipTexts;
    };

    self.getColumnSampleText = function (evidence) {
        var sampleValueMaxLength = 30;
        var hasSample = evidence && evidence.sampleValues.length > 0;
        var sampleText = hasSample ? '"' + String(evidence.sampleValues[0]).slice(0, sampleValueMaxLength) + '"' : "";
        return sampleText;
    };

    // the implicit classes in chips; one of this class opens its choices below the chips, one of another class names it
    self.getImplicitColumnChips = function (mappingCard, group) {
        var chipsDiv = $("<div>");
        var openedOptionChooser = null;
        group.mappingColumns.forEach(function (mappingColumn) {
            var columnChip = $("<button type='button' class='semantizer-optionChip'>").text(mappingColumn.columnsText);
            if (mappingColumn.chosenOnClassLabel) {
                chipsDiv.append(columnChip.prop("disabled", true).attr("title", "chosen on the " + mappingColumn.chosenOnClassLabel + " card"));
                return;
            }
            var isOpened = mappingCard.openedColumnsText == mappingColumn.columnsText;
            columnChip.toggleClass("semantizer-optionChipOpened", isOpened).attr("title", self.getColumnOptionText(mappingColumn.option, self.getClassMapping(mappingCard.classId)));
            columnChip.on("click", function () {
                mappingCard.openedColumnsText = isOpened ? null : mappingColumn.columnsText;
                self.renderMappingCard();
            });
            chipsDiv.append(columnChip);
            if (isOpened) {
                openedOptionChooser = self.getColumnOptionChooser(mappingCard, mappingColumn.columnsText, mappingColumn.columnMapping);
            }
        });
        if (openedOptionChooser) {
            chipsDiv.append(openedOptionChooser);
        }
        return chipsDiv;
    };

    // a column another class maps onto this one: what it gives, and the card where it is chosen
    self.getOtherClassColumnRow = function (mappingCard, mappingColumn) {
        var columnTooltipTexts = self.getColumnTooltipTexts(self.getClassMapping(mappingCard.classId), mappingColumn.columnsText, mappingColumn.columnMapping);
        var columnNameSpan = $("<span class='semantizer-column'>")
            .css("background", Semantizer_Classes.getLegendItem("Column").color)
            .text(mappingColumn.columnsText)
            .attr("title", columnTooltipTexts.evidenceText);
        var ownerButton = $("<button type='button' class='semantizer-optionChip'>").text(
            "on the " + Semantizer_Classes.getSourcePrefixedLabel(Semantizer.currentSource, mappingColumn.chosenOnClassLabel) + " card",
        );
        ownerButton.on("click", function () {
            self.showMappingCard({ data: { type: "Class", label: mappingColumn.chosenOnClassLabel } });
        });
        var optionText = $("<span>").text(Semantizer_Mapping.getColumnOptionLabel(mappingColumn.option) + " ");
        var otherClassColumnRow = $("<tr>").append($("<td class='semantizer-cardFieldName'>").append(columnNameSpan), $("<td>").append(optionText, ownerButton));
        return otherClassColumnRow;
    };

    // the row of a column, and below it its choices when it is open
    self.getMappingColumnRows = function (mappingCard, columnsText, columnMapping) {
        var classMapping = self.getClassMapping(mappingCard.classId);
        var columnTooltipTexts = self.getColumnTooltipTexts(classMapping, columnsText, columnMapping);
        var reason = columnTooltipTexts.reason;
        var columnNameSpan = $("<span class='semantizer-column'>").css("background", Semantizer_Classes.getLegendItem("Column").color).text(columnsText).attr("title", columnTooltipTexts.evidenceText);
        var pickedOption = self.getPickedColumnOption(mappingCard, columnsText, columnMapping);
        var isUserOption = Boolean(mappingCard.userOptionByColumns[columnsText]);
        var optionChip = $("<button type='button' class='semantizer-optionChip'>")
            .toggleClass("semantizer-optionChipOpened", mappingCard.openedColumnsText == columnsText)
            .toggleClass("semantizer-optionChipUser", isUserOption)
            .text(pickedOption ? self.getColumnOptionText(pickedOption, classMapping) : "unmapped")
            .attr("title", reason || "");
        optionChip.on("click", function () {
            mappingCard.openedColumnsText = mappingCard.openedColumnsText == columnsText ? null : columnsText;
            self.renderMappingCard();
        });
        var optionCell = $("<td>").append(optionChip);
        if (columnTooltipTexts.sampleText) {
            optionCell.append($("<div class='semantizer-example'>").text("e.g. " + columnTooltipTexts.sampleText));
        }
        if (pickedOption && pickedOption.problem) {
            optionCell.append($("<div class='semantizer-note'>").text(pickedOption.problem));
        }
        var columnRows = [$("<tr>").append($("<td class='semantizer-cardFieldName'>").append(columnNameSpan), optionCell)];
        if (mappingCard.openedColumnsText == columnsText) {
            columnRows.push($("<tr>").append($("<td colspan='2'>").append(self.getColumnOptionChooser(mappingCard, columnsText, columnMapping))));
        }
        return columnRows;
    };

    // an option in one line: its property or kind, the other class it goes on, its range, its probability
    self.getColumnOptionText = function (option, classMapping) {
        var onClassText = option.onClass && option.onClass != classMapping.classLabel ? " on " + option.onClass : "";
        var rangeText = option.range ? " (" + option.range + ")" : "";
        var probabilityText = option.probability === null || option.probability === undefined ? ", by hand" : ", " + option.probability + "%";
        var optionText = Semantizer_Mapping.getColumnOptionLabel(option) + onClassText + rangeText + probabilityText + (option.problem ? " ⚠" : "");
        return optionText;
    };

    // the options of the AI for a column, then Other: a property of the ontologies, a new property or another kind, its
    // range, date format and class set below once made
    self.getColumnOptionChooser = function (mappingCard, columnsText, columnMapping) {
        var classMapping = self.getClassMapping(mappingCard.classId);
        var chooserDiv = $("<div class='semantizer-optionChooser'>");
        var aiOptions = columnMapping ? columnMapping.options : [];
        aiOptions.forEach(function (option) {
            var isSelected = !mappingCard.userOptionByColumns[columnsText] && mappingCard.optionIdByColumns[columnsText] == option.id;
            var optionButton = $("<button type='button' class='semantizer-option'>").toggleClass("semantizer-selected", isSelected);
            var probabilityParts = [];
            if (option.probability !== null && option.probability !== undefined) {
                var probabilityFill = $("<div class='semantizer-probabilityFill'>").css("width", option.probability + "%");
                probabilityParts.push(
                    $("<div class='semantizer-probability'>").append($("<div class='semantizer-probabilityBar'>").append(probabilityFill), $("<span>").text(option.probability + "%")),
                );
            }
            var onClassText = option.onClass != classMapping.classLabel ? ", on " + option.onClass : "";
            optionButton.append(
                $("<div class='semantizer-optionTitle'>").append(
                    $("<span class='semantizer-radio'>"),
                    $("<span>").text(Semantizer_Mapping.getColumnOptionLabel(option) + onClassText),
                    $("<span class='semantizer-badge'>").text(Semantizer_Mapping.mappingKindLabels[option.kind]),
                    probabilityParts,
                ),
                Semantizer_Relations.getFieldsTable([
                    ["Range", option.range ? option.range + (option.dateFormat ? ", read as " + option.dateFormat : "") : null],
                    ["Gives", option.detail],
                ]),
            );
            if (option.problem) {
                optionButton.append($("<div class='semantizer-note'>").text(option.problem));
            }
            optionButton.on("click", function () {
                delete mappingCard.userOptionByColumns[columnsText];
                mappingCard.optionIdByColumns[columnsText] = option.id;
                self.renderMappingCard();
            });
            chooserDiv.append(optionButton);
        });
        chooserDiv.append(self.getOtherColumnOptionDiv(mappingCard, columnsText));
        return chooserDiv;
    };

    // Other: what the user picks becomes the option of the column, its range, date format and class then set here; under
    // each choice an example of what rows give
    self.getOtherColumnOptionDiv = function (mappingCard, columnsText) {
        // what Other offers beside the properties, the kinds of mapping_proposal.md that need no property
        var otherKindLabels = { implicitClass: "implicit class", subclassPerValue: "one subclass per value" };
        var shownPropertyMaxCount = 8;
        var classMapping = self.getClassMapping(mappingCard.classId);
        var classText = Semantizer_Classes.getSourcePrefixedLabel(Semantizer.currentSource, classMapping.classLabel);
        var otherDiv = $("<div class='semantizer-panel'>").append($("<div class='semantizer-optionTitle'>").text("Something else: what should " + columnsText + " become?"));
        var propertySearchInput = $("<input type='text' placeholder='search a property of the ontologies'>").css("width", "100%");
        var propertyResultsDiv = $("<div>");
        propertySearchInput.on("input", function () {
            var searchedText = self.readPropertySearchText(propertySearchInput);
            propertyResultsDiv.empty();
            if (searchedText.length < 2) {
                return;
            }
            self.loadMappingProperties(function (error, propertyByIri) {
                // the answer of a search typed over since
                if (self.readPropertySearchText(propertySearchInput) != searchedText) {
                    return;
                }
                if (error) {
                    return propertyResultsDiv.text(error);
                }
                propertyResultsDiv.empty();
                var matchingIris = Object.keys(propertyByIri).filter((propertyIri) => (propertyByIri[propertyIri].label + " " + propertyIri).toLowerCase().indexOf(searchedText) > -1);
                var shownIris = matchingIris.slice(0, shownPropertyMaxCount);
                shownIris.forEach(function (propertyIri) {
                    var property = propertyByIri[propertyIri];
                    var propertyText = Semantizer_Classes.getSourcePrefixedLabel(property.source, property.label) + (property.range ? " (" + property.range + ")" : "");
                    var propertyButton = $("<button type='button' class='semantizer-optionChip'>").text(propertyText).attr("title", propertyIri);
                    propertyButton.on("click", function () {
                        self.setUserColumnOption(mappingCard, columnsText, {
                            kind: "existingProperty",
                            propertyIri: propertyIri,
                            propertyLabel: property.label,
                            propertySource: property.source,
                            range: property.range || "xsd:string",
                        });
                    });
                    propertyResultsDiv.append(propertyButton);
                });
            });
        });
        var newPropertyInput = $("<input type='text' placeholder='new property name' size='18'>");
        var newPropertyButton = $("<button type='button' class='semantizer-optionChip'>").text("Create");
        newPropertyButton.on("click", function () {
            var newPropertyName = newPropertyInput.val().trim();
            if (!newPropertyName) {
                return;
            }
            self.setUserColumnOption(mappingCard, columnsText, { kind: "newProperty", newPropertyName: newPropertyName, range: "xsd:string" });
        });
        var otherKinds = Object.keys(otherKindLabels);
        var kindButtons = otherKinds.map(function (kind) {
            var kindButton = $("<button type='button' class='semantizer-otherKind'>").append($("<span>").text(otherKindLabels[kind]), self.getMappingKindExample(kind));
            kindButton.on("click", function () {
                self.setUserColumnOption(mappingCard, columnsText, { kind: kind });
            });
            return kindButton;
        });
        var leaveOutButton = $("<button type='button' class='semantizer-optionChip'>").text("Nothing, leave it out");
        leaveOutButton.on("click", function () {
            self.setUserColumnOption(mappingCard, columnsText, { kind: "unmapped" });
        });
        otherDiv.append(
            $("<div class='semantizer-otherChoice'>").append(
                $("<b>").text("Keep it as a value of the " + classText),
                $("<div class='semantizer-hint'>").text("text, a number or a date, through a property"),
                self.getMappingKindExample("existingProperty"),
                propertySearchInput,
                propertyResultsDiv,
                $("<div>").append(newPropertyInput, " ", newPropertyButton),
            ),
            $("<div class='semantizer-otherChoice'>").append(
                $("<b>").text("Make each value a node of its own"),
                $("<div class='semantizer-hint'>").text("linked to the " + classText + ", work in progress"),
                kindButtons,
            ),
            $("<div class='semantizer-otherChoice'>").append(leaveOutButton, self.getMappingKindExample("unmapped")),
        );
        var userOption = mappingCard.userOptionByColumns[columnsText];
        if (userOption) {
            otherDiv.append(self.getUserOptionFields(mappingCard, userOption));
        }
        return otherDiv;
    };

    // what rows give for each choice of Other
    self.getMappingKindExample = function (kind) {
        var mappingKindExamples = {
            existingProperty: 'order 4000123 has description "Replace pump seal"',
            implicitClass: 'planner "SMITH" on 40 orders: one node SMITH, the 40 orders point to it',
            subclassPerValue: 'type "PM02" on 500 orders: a class PM02 under the class, the 500 orders are PM02',
            unmapped: "nothing written",
        };
        var kindExample = $("<div class='semantizer-example'>").text(mappingKindExamples[kind]);
        return kindExample;
    };

    self.setUserColumnOption = function (mappingCard, columnsText, userOption) {
        userOption.onClass = self.getClassMapping(mappingCard.classId).classLabel;
        mappingCard.userOptionByColumns[columnsText] = userOption;
        self.renderMappingCard();
    };

    self.readPropertySearchText = function (propertySearchInput) {
        var typedText = propertySearchInput.val().trim();
        var searchedText = typedText.toLowerCase();
        return searchedText;
    };

    // the class, range and date format of the option the user made, changeable before Apply
    self.getUserOptionFields = function (mappingCard, userOption) {
        var propertyRanges = ["xsd:string", "xsd:integer", "xsd:decimal", "xsd:boolean", "xsd:date", "xsd:dateTime"];
        // the date formats util.getDateFromSLSformat reads
        var slsDateFormats = ["FR", "ISO", "USA", "EUR", "ISO-time"];
        var classMapping = self.getClassMapping(mappingCard.classId);
        var rowClassLabels = [classMapping.classLabel].concat(classMapping.rowResources.map((rowResource) => rowResource.classLabel));
        var onClassSelect = $("<select>");
        rowClassLabels.forEach((rowClassLabel) => onClassSelect.append($("<option>").val(rowClassLabel).text(rowClassLabel)));
        onClassSelect.val(userOption.onClass).on("change", function () {
            userOption.onClass = onClassSelect.val();
            self.renderMappingCard();
        });
        var userOptionFields = [["On class", onClassSelect]];
        var isPropertyOption = userOption.kind == "existingProperty" || userOption.kind == "newProperty";
        if (isPropertyOption) {
            var rangeSelect = $("<select>");
            propertyRanges.forEach((range) => rangeSelect.append($("<option>").val(range).text(range)));
            // a range of the ontology outside the list stays as it is
            if (propertyRanges.indexOf(userOption.range) < 0) {
                rangeSelect.append($("<option>").val(userOption.range).text(userOption.range));
            }
            rangeSelect.val(userOption.range).on("change", function () {
                userOption.range = rangeSelect.val();
                self.renderMappingCard();
            });
            userOptionFields.push(["Range", rangeSelect]);
        }
        if (isPropertyOption && userOption.range && userOption.range.indexOf("xsd:date") == 0) {
            var dateFormatSelect = $("<select>").append($("<option>").val("").text("as stored"));
            slsDateFormats.forEach((dateFormat) => dateFormatSelect.append($("<option>").val(dateFormat).text(dateFormat)));
            dateFormatSelect.val(userOption.dateFormat || "").on("change", function () {
                userOption.dateFormat = dateFormatSelect.val() || null;
                self.renderMappingCard();
            });
            userOptionFields.push(["Date format", dateFormatSelect]);
        }
        var fieldsTable = $("<table class='semantizer-cardFields'>");
        userOptionFields.forEach(function ([fieldName, fieldControl]) {
            fieldsTable.append($("<tr>").append($("<td class='semantizer-cardFieldName'>").text(fieldName), $("<td>").append(fieldControl)));
        });
        return fieldsTable;
    };

    // the properties a column may take, read once per source
    self.loadMappingProperties = function (callback) {
        if (self.mappingProperties && self.mappingProperties.source == Semantizer.currentSource) {
            return callback(null, self.mappingProperties.propertyByIri);
        }
        var source = Semantizer.currentSource;
        $.ajax({
            type: "GET",
            url: Config.apiUrl + "/ai/semantizer/mappingProperties?" + new URLSearchParams({ source: source }).toString(),
            dataType: "json",
            success: function (result) {
                self.mappingProperties = { source: source, propertyByIri: result.propertyByIri };
                callback(null, result.propertyByIri);
            },
            error: function (error) {
                callback(AIColumnClassSuggestion.getErrorText(error));
            },
        });
    };

    return self;
})();

export default Semantizer_MappingCard;
window.Semantizer_MappingCard = Semantizer_MappingCard;
