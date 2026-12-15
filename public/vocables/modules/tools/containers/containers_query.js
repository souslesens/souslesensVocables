import Sparql_common from "../../sparqlProxies/sparql_common.js";
import Sparql_proxy from "../../sparqlProxies/sparql_proxy.js";
import common from "../../shared/common.js";
import JstreeWidget from "../../uiWidgets/jstreeWidget.js";

var Containers_query = (function () {
    var self = {};
    self.descendantsLimit = 300;

    /**
     * Default membership of the containers tab: rdf:Bag resources grouping their content through rdfs:member.
     * @memberof Containers_query
     */
    self.containerMembership = {
        label: "Container",
        predicateUri: "http://www.w3.org/2000/01/rdf-schema#member",
        typeUri: "http://www.w3.org/1999/02/22-rdf-syntax-ns#Bag",
        uriPathSegment: "bag/",
    };
    self.membership = self.containerMembership;

    self.getTopContainer = function (source, options, callback) {
        if (!options) {
            options = {};
        }
        var filterStr = "";

        if (options.filter) {
            filterStr += " " + options.filter;
        }

        var fromStr = Sparql_common.getFromStr(source, false, false);
        var memberPredicate = "<" + self.membership.predicateUri + ">";
        var query =
            "PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>\n" +
            "PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>\n" +
            "SELECT distinct ?member ?memberLabel " +
            fromStr +
            " where {" +
            // a container created at the top has no member yet, only its type
            " { ?member " +
            memberPredicate +
            " ?x.} UNION { ?member rdf:type <" +
            self.membership.typeUri +
            ">.}\n" +
            "   OPTIONAL { ?member rdfs:label ?memberLabel}\n" +
            "    filter (not exists{?parent " +
            memberPredicate +
            " ?member.}) \n" +
            filterStr +
            "    }";

        var url = Config.sources[source].sparql_server.url + "?format=json&query=";

        Sparql_proxy.querySPARQL_GET_proxy(url, query, "", { source: source }, function (err, result) {
            if (err) {
                return MainController.errorAlert(err);
            }
            callback(err, result);
        });
    };

    self.getContainerDescendants = function (source, containerId, options, callback) {
        var fromStr = Sparql_common.getFromStr(source, false, false);
        var filter = options.filter || "";
        if (containerId) {
            // needs options.useFilterKeyWord because VALUES dont work
            filter = Sparql_common.setFilter("root", containerId, null, { useFilterKeyWord: 1 }) || "";
        }

        if (!options.leaves) {
            filter += ""; // " FILTER (?memberType in(rdf:Bag,rdf:List))";
        }

        var pathOperator = "+";

        if (options.depth) {
            pathOperator = "{1," + options.depth + "}";
        }

        var memberPredicate = "<" + self.membership.predicateUri + ">";
        var query =
            "PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> \n" +
            "PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#> \n" +
            "SELECT distinct ?parent  ?member ?parentLabel  ?memberLabel ?subMember" +
            '(GROUP_CONCAT( distinct ?memberType;separator=",") as ?memberTypes) ' +
            fromStr +
            " WHERE {" +
            "  ?root  " +
            memberPredicate +
            pathOperator +
            " ?member.\n" +
            "  ?parent " +
            memberPredicate +
            " ?member .\n" +
            "  OPTIONAL{?member rdf:type ?memberType.}" +
            "  OPTIONAL{?member " +
            memberPredicate +
            " ?subMember} " +
            "   OPTIONAL{?member rdfs:label ?memberLabel} \n" +
            "   OPTIONAL{?parent rdfs:label ?parentLabel} \n" +
            filter +
            "} limit 10000 ";

        var url = Config.sources[source].sparql_server.url + "?format=json&query=";

        Sparql_proxy.querySPARQL_GET_proxy(url, query, "", { source: source }, function (err, result) {
            if (err) {
                return callback(err);
            }
            if (false && result.results.bindings.length >= self.descendantsLimit) {
                alert("cannot show all nodes  :only: " + self.descendantsLimit + "");
            }
            return callback(null, result);
        });
    };

    /** search ascendants for  ids or label
     *
     *
     * @param source
     * @param containerIds
     * @param options
     * @param callback
     */
    self.getContainersAscendants = function (source, containerIds, options, callback) {
        var fromStr = Sparql_common.getFromStr(source, false, false);
        var url = Config.sources[source].sparql_server.url + "?format=json&query=";
        var memberPredicate = "<" + self.membership.predicateUri + ">";

        function execQuery(filter, callback) {
            var pathOperator = "*";
            if (options.depth) {
                pathOperator = "{1," + options.depth + "}";
            }

            var filterAncestorsTypeStr = "";
            if (options.filterAncestorsType) {
                filterAncestorsTypeStr = "  ?ancestor ^" + memberPredicate + " <" + options.filterAncestorsType + ">.\n";
            }

            var query =
                "PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> \n" +
                "PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#> \n" +
                "SELECT distinct  * " +
                fromStr +
                " where {" +
                " ?ancestorParent " +
                memberPredicate +
                " ?ancestor.\n" +
                "  optional { ?ancestorParent rdfs:label ?ancestorParentLabel.}\n" +
                "   optional { ?ancestor rdfs:label ?ancestorLabel.}\n" +
                filterAncestorsTypeStr +
                " ?ancestor " +
                memberPredicate +
                "* ?child. \n" +
                "{select * where{\n" +
                "   ?childParent " +
                memberPredicate +
                " ?child. \n" +
                "   optional { ?childParent rdfs:label ?childParentLabel.}" +
                "   ?child rdfs:label ?childLabel." +
                "\n" +
                filter +
                "    } \n" +
                "  }\n" +
                "}limit 10000 ";

            Sparql_proxy.querySPARQL_GET_proxy(url, query, "", { source: source }, function (err, result) {
                if (err) {
                    return callback(err);
                }
                return callback(null, result);
            });
        }

        if (containerIds) {
            var allResults = [];
            var slices = common.array.slice(containerIds, 20);
            // needs options.useFilterKeyWord because VALUES dont work
            filter = Sparql_common.setFilter("child", containerIds, null, { useFilterKeyWord: 1 });

            async.eachSeries(
                slices,
                function (slice, callbackEach) {
                    filter = Sparql_common.setFilter("child", slice, null, { useFilterKeyWord: 1 });
                    execQuery(filter, function (err, result) {
                        if (err) {
                            return callbackEach(err);
                        }
                        allResults = allResults.concat(result.results.bindings);
                        callbackEach();
                    });
                },
                function (err) {
                    return callback(err, allResults);
                },
            );
        } else {
            // search label
            var filter = options.filter || "";
            execQuery(filter, function (err, result) {
                if (err) {
                    return callback(err);
                }
                return callback(null, result.results.bindings);
            });
        }
    };

    self.writeMovedNodeNewParent = function (movedNodeInfos) {
        // a null uri is the root container, which has no triple
        if (!movedNodeInfos.nodeId || (!movedNodeInfos.oldParent && !movedNodeInfos.newParent)) {
            return;
        }
        var memberPredicate = "<" + self.membership.predicateUri + ">";
        var deleteClause = "";
        if (movedNodeInfos.oldParent) {
            deleteClause = " delete {<" + movedNodeInfos.oldParent + "> " + memberPredicate + " <" + movedNodeInfos.nodeId + ">}";
        }
        var insertClause = "";
        if (movedNodeInfos.newParent) {
            insertClause = " insert {<" + movedNodeInfos.newParent + "> " + memberPredicate + " <" + movedNodeInfos.nodeId + ">}";
        }

        var graphUri = Config.sources[Lineage_sources.activeSource].graphUri;
        var query = "PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>" + "with <" + graphUri + ">" + deleteClause + insertClause + " where {}";

        var url = Config.sources[Lineage_sources.activeSource].sparql_server.url + "?format=json&query=";

        Sparql_proxy.querySPARQL_GET_proxy(url, query, "", { source: Lineage_sources.activeSource }, function (err, result) {
            if (err) {
                return MainController.errorAlert(err.responseText || err);
            }
        });
    };

    return self;
})();

export default Containers_query;

window.Containers_query = Containers_query;
