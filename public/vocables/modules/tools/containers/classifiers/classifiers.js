/**
 * @module Classifiers
 * @description Container tools applied to IOF classifiers: a classifier groups its content through iof:classifies instead of rdfs:member.
 */
var Classifiers = (function () {
    var self = {};

    /**
     * Membership read by Containers_query and Containers_tree when the containers tab shows classifiers.
     * @memberof Classifiers
     */
    self.membership = {
        label: "Classifier",
        predicateUri: "https://spec.industrialontologies.org/ontology/construct/classifies",
        typeUri: "https://spec.industrialontologies.org/ontology/construct/Classifier",
        uriPathSegment: "classifier/",
    };

    return self;
})();

export default Classifiers;

window.Classifiers = Classifiers;
