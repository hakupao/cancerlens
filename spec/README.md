# spec

Mapping specifications as JSON: CDASH -> SDTM and SDTM -> ADaM. Data only, no code.

- `sdtm.json`: CDASH -> SDTM mapping rules; shape in `sdtm.schema.json`; `sdtmig-meta.json`: the SDTMIG v3.4 order, label, type and Core of the variables used
- `adam.json`: SDTM -> ADaM derivation rules; shape in `adam.schema.json`; `adam-meta.json`: order, label, type and Core of the ADaM variables, with the public secondary sources checked
- `golden/`: committed hashes and record counts of the temporary seed (CDASH, SDTM, ADaM)
