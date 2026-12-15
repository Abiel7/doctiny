import { sampleById } from "../documents/samples"
import { type Check, order, phrase, row, span, tables } from "./checks"

export const suiteIds = ["norway", "papers", "forms"] as const
export type SuiteId = (typeof suiteIds)[number]
export interface Challenge {
  title: string
  origin: string
  scan: boolean
  checks: Check[]
}
function page(title: string, origin: string, scan: boolean, ...checks: Check[]): Challenge {
  return { title, origin, scan, checks }
}

const norway = [
  page(
    "Oslo · Parking zones",
    "City council parking standards, 2022 · p. 3",
    false,
    phrase("Norwegian characters", "Åpen by"),
    tables(1),
    row("Large residential buildings", "Store boligbygg", "0,5", "0,7", "0,9"),
    row("Student housing", "Studentboliger", "0", "0,3", "0,4"),
    row("Office parking", "Kontor", "0,1", "0,2", "0,3"),
    phrase("Note in the right column", "flere enn 4 boenheter"),
    order("Category order", "Kontor", "Handel og service", "Industri og lager", "Undervisning"),
    phrase("Table caption", "Maksimumsnormer for bil"),
  ),
  page(
    "Bærum · Land use",
    "Municipal plan 2022–42, June 2023 version · p. 16",
    false,
    phrase("Norwegian compound", "bilpoolordning"),
    tables(1),
    row("Three zone limits", "Inntil 25 %", "Inntil 20 %", "Inntil 10 %"),
    row("Office maximums", "Bil", "0,25", "0,5", "0,7"),
    span("Office section", "KONTOR", 4),
    order("Sections in order", "KONTOR", "Forretning og service", "Undervisning", "Barnehage"),
    phrase("Legal reference", "Frikjøpsordningen"),
    phrase("Final provision", "sone 1, 2 og 3"),
  ),
  page(
    "Oslo · Welfare charges",
    "2026 budget decision, case 306 · p. 19",
    false,
    tables(2),
    phrase("Welfare agency", "Velferdsetaten"),
    phrase("Daily rate", "kr 1 250"),
    phrase("Monthly limit", "kr 10 232"),
    row("Bygdøy", "Bygdøy", "6 153"),
    row("Lassonløkken", "Lassonløkken", "7 828"),
    order("Numbered sections", "12.17", "12.18", "12.19"),
    row("Last institution", "Fredheim", "9 742"),
  ),
  page(
    "Bærum · Childcare",
    "2026 fee proposal · PDF p. 8",
    false,
    phrase("Payment heading", "Barnehage foreldrebetaling"),
    tables(3),
    row("Weekly hours and change", "17-24 timer", "1 000", "332", "-668", "-67%"),
    row("Full-time fee", "over 41", "2 000", "1 200", "-800", "-40%"),
    row("Income threshold", "Gratis kjernetid", "642 700", "669 050", "26 350"),
    phrase("Application heading", "Redusert foreldrebetaling etter søknad"),
    order(
      "Section order",
      "Søskenmoderasjon",
      "Gratis kjernetid",
      "Tilskuddssatser til private barnehager",
    ),
    row("Capital grant", "2022-2024", "36 500", "39 000", "2 500", "7%"),
  ),
  page(
    "Oslo · Public charges",
    "2026 budget decision, case 306 · p. 22 · 145 dpi",
    true,
    phrase("Water and sewer heading", "Gebyr for vann og avløp"),
    phrase("Start date", "01.01.2026"),
    phrase("Rate with decimal comma", "35,3 %"),
    phrase("Culture school", "Oslo kulturskole"),
    phrase("Renovation charge", "7 % i 2026"),
    phrase("Small print", "kr 623 eks. mva."),
    order("Fee sections", "12.35", "12.36", "12.37", "12.38", "12.39"),
    phrase("Bottom heading", "Parkeringsavgift"),
  ),
  page(
    "Bærum · Water meters",
    "2026 fee proposal · PDF p. 52 · 168 dpi",
    true,
    phrase("Metered services", "Vann- og avløpstjenester"),
    phrase("Municipal cost basis", "selvkostberegninger"),
    tables(1),
    row("Sewer charge", "Årsavgift", "28,21", "30,28", "2,07", "7,34%"),
    row("Area adjustment", "Fornebu", "48,76", "50,03", "1,27", "2,60%"),
    row("Water charge", "Årsavgift", "24,21", "26,62", "2,41", "9,95%"),
    row("Large meter", "150 mm", "1 763,76", "1 809,62", "45,86"),
    phrase("Concluding note", "kommunalt eierskap"),
  ),
]

const papers = [
  page(
    "OCRia-nano-1 · Results",
    "Markewich & Suo · Table 3 · p. 5",
    false,
    tables(1),
    row("CPU row", "Indra", "55.1", "70.9", "0.062", "29.6"),
    row("Model row", "OCRia-nano-1", "59.2", "74.8", "0.048", "27.8"),
    row("Cloud row", "Chandra 2", "78.9", "90.1", "70.6", "85.8"),
    phrase("Caption", "Accuracy and CPU throughput"),
    phrase("Left column percentage", "63% of the right-to-left"),
    order(
      "Column order",
      "Table and layout supervision",
      "Evaluation",
      "Benchmarks and protocol",
      "Main results",
    ),
    phrase("Right column comparison", "70.2 against 69.8"),
  ),
  page(
    "ParseBench · Scoring",
    "Zhang et al. · Table 4 and equations · p. 6 · 165 dpi",
    true,
    order("Four numbered steps", "Parse", "Locate context", "Match values", "Verify labels"),
    phrase("Small heading", "Content Faithfulness"),
    phrase("Mathematical labels", "(6)"),
    tables(1),
    row("Simple-text row", "text_simple", "170"),
    row("Handwriting row", "text_handwriting", "23"),
    order("Column order", "Score definition", "Data curation", "Data annotation"),
    phrase("Sample size", "500 PDF"),
  ),
]

const forms = [
  page(
    "Expense schedules",
    "Fictional insurance statement · three tables",
    false,
    phrase("Date", "31 December 2025"),
    tables(3),
    span("Spanning header", "Direct insurance", 2),
    span("Reinsurance header", "Reinsurance", 2),
    row("Acquisition credit", "Commissions", "42,680", "31,220", "7,440", "(4,980)", "0", "76,360"),
    row("Administrative expenses", "Legal expenses", "21,900", "(20)", "25,500"),
    row("Operating total", "Total operating", "41,855", "39,085", "83,935"),
    phrase("Reconciliation", "$252,995"),
  ),
  page(
    "Reservoir survey",
    "Fictional field bulletin · 2.15° tilt · 128 dpi",
    true,
    phrase("Report heading", "Reservoir monitoring report"),
    phrase("Sample count", "1,386 samples"),
    tables(2),
    row("Chloride values", "Chloride", "2.74", "11.63", "6.82", "6.95"),
    row("Missing reading", "Nitrate as N", "ND", "1.92", "0.57", "0.61"),
    row("Repeat measurement", "East spillway", "06:45", "R-0717-A", "1.37", "0.32"),
    phrase("Archive code", "LR-25-084"),
    phrase("Footnote", "before filtration"),
  ),
]

export const cases: Record<SuiteId, Challenge[]> = { norway, papers, forms }
export const suites = suiteIds.map(sampleById)
export function thumbnail(id: SuiteId, number: number) {
  return `./samples/${id}${number > 1 ? `-${number}` : ""}.webp`
}
