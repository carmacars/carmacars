// Pure helper files of the website that the claims counterparts read as they are (they import nothing but each other).
// The integrator adds these folders to metro.config.js watchFolders (insurance, finance, tolls, expenses) or moves the lines to src/shared.ts.
export { money } from '../../../../../../web/src/lib/format.ts';
export { QUICK_RANGES, activeRange, rangeFor, addDays, torontoToday } from '../../../../../../web/src/lib/nav/range.ts';
export { instantOfTorontoInput } from '../../../../../../web/src/lib/dates.ts';
export { FAX_SENDER, FREE_FAX_SITE, faxCover } from '../../../../../../web/src/features/insurance/fax-helper.ts';
export { PARSED_LABEL, diffVersions, lineAmount, totals as invoiceTotals, type BillTo, type Line, type Parsed, type Snapshot } from '../../../../../../web/src/features/insurance/model.ts';
export { readBankFile, totals as bankTotals, type BankFile } from '../../../../../../web/src/features/finance/bank-file.ts';
export { mergeReads, normalizeReceipt, type ReceiptRead } from '../../../../../../web/src/features/expenses/receipt-read.ts';
export { CSV_TARGETS, FIELD_LABELS, KINDS, autoMap, csvLines, headerRow, parseCsv, pickProfile, readText, type Box, type FieldKey, type Kind, type Profile, type ReadLine, type Rules } from '../../../../../../web/src/features/tolls/parse.ts';
export { normalizeTollVision } from '../../../../../../web/src/features/tolls/vision-schema.ts';
export { fillRead, missing, quoteAccepted, quoteFields, quotePayload, readAnswer, readQuote, startVals, withSupplier, type FormCtx, type Quote, type QuoteRead, type Val as QuoteVal, type Vals as QuoteVals } from '../../../../../../web/src/features/sourcing/quote.ts';
