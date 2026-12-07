Criteria: the datatype properties and the naming
Family "datatype properties" (section 23 of the building rules)
    • Each datatype property on the concept it describes most closely: a first name on the employee, not on the order.
    • The range against the sample values, not the SQL type alone: codes with leading zeros, text holding dates or numbers.
    • A unit or a currency lost.
    • A nominal, rated or required value modeled as a measured quality.
    • Absent markers, as N/A or 9999-12-31, counted as values.
Family "naming and evidence" (sections 2, 3 and 17)
    • Labels keep the business vocabulary: no synonym, no table or column name, no word naming the database structure, singular nouns. Their capital letter and the camel case of the datatype properties are checked by code.
    • Each definition names the parent and says what sets the class apart from it.
    • interpretationStatus tells grounded from speculative honestly: a class or a link read from a name alone is not grounded.
    • identifyingColumns: every column refers to the same instance, none only shares a code list.
    • sourceColumns: the columns really support the class.
    • What the report should record and does not: assumptions, unchecked links, gaps.
