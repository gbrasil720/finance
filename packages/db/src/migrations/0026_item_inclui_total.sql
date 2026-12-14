-- Notes imported before this keep every item in the bases: the XML is not
-- stored to read indTot again. ponytail: indTot=0 is rare; add a reclassify
-- action with the item CFOP screen if accountants need it.
ALTER TABLE "documento_item" ADD COLUMN "inclui_total" boolean DEFAULT true NOT NULL;