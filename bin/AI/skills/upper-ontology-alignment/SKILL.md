---
name: upper-ontology-alignment
description: How to propose, for a class of a domain ontology, the closest class of the upper ontologies its source imports. For any question on aligning a class to BFO, IOF core or another imported upper ontology.
---

# Upper ontology alignment

These rules propose, for a class of a domain ontology, the class of an upper ontology it should be a subclass of. The upper ontologies are the ones the source imports, nothing else.

## How to use them

- Read every class of the imports of the source, with its definition and axioms, in one call to `sls_upper_ontology_classes`. Choose from that list, never by searching labels. Its IRIs are prefixed names: expand them with the prefixes the text declares before passing them to another tool.
- For each class, give the proposed class with its URI and its source.
- When the class already has a superclass in an import, give that one and say it is declared, not proposed.
- When no class of the imports fits, say so: never force a proposal.

## Rules

• Propose only classes of the ontologies the source imports, directly or through another import. Never a class of an ontology it does not import, even a better one.
• Propose the most specific class that fits: a class of a mid level ontology, as IOF core, before a top level class of BFO.
• The class must satisfy the definition of the proposed class: every instance of the class must be an instance of the proposed one.
• A thing that exists as a whole at any time it exists, as an equipment or a person, is a continuant. A thing that happens and has temporal parts, as a maintenance or a delivery, is an occurrent, a process.
• A physical thing is a material entity or an object. A piece of information, as a document, an identifier or a list of codes, is an information content entity, a generically dependent continuant.
• A quality, a role, a function or a disposition depends on the thing that bears it: a specifically dependent continuant.
• A class of reference data, as a list of statuses or of categories, holds values: an information content entity. The state or the kind those values name, borne by the thing, is a quality.
• Master data are usually objects, agents or organisations; reference data information content entities; association classes roles or relational qualities, since a relation that holds is not a process.
