// loaded by the server too, bin/semantizer/relations/relationCombinations.js: no import, no DOM
var Semantizer_SuperClasses = (function () {
    var self = {};

    // the class reached from startClass, superclass after superclass, once superClassByClass gives none: a class of an
    // ontology, or a class still undecided; on a cycle, the class the climb comes back to
    self.climbSuperClasses = function (superClassByClass, startClass) {
        var climbedClasses = [];
        var currentClass = startClass;
        while (Object.hasOwn(superClassByClass, currentClass) && climbedClasses.indexOf(currentClass) < 0) {
            climbedClasses.push(currentClass);
            currentClass = superClassByClass[currentClass];
        }
        return currentClass;
    };

    return self;
})();

export default Semantizer_SuperClasses;
window.Semantizer_SuperClasses = Semantizer_SuperClasses;
