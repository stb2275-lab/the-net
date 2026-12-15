// Grant agent reference data, carried over from the member app (app1.js) so both builds use the same stages and official sources.
export const GRANT_STAGES: { n: number; title: string; instructions: string }[] = [
 {
  "n": 1,
  "title": "Map the funding opportunity",
  "instructions": "Read the complete notice, amendments, instructions, forms, FAQs and rubric. Build a source register with issuer, opportunity ID, version, URL or file, page or heading, retrieved date and supersession links. Identify conflicts and missing files. Preserve original terms. Output a one-page brief with submission method, close time, award range, term and unresolved questions. Stop if the controlling notice is missing."
 },
 {
  "n": 2,
  "title": "Create the applicant record",
  "instructions": "Identify the applying legal entity, entity type, jurisdiction, geography, project site, industry, size, fiscal year, authorized representative, experience and registration status. Separate the applicant from its parent, association, vendors and partners. Request only facts material to the opportunity. Mark each value documented, applicant-reported, conflicting or missing. Never request passwords or full personal identifiers."
 },
 {
  "n": 3,
  "title": "Check eligibility before drafting",
  "instructions": "Extract every mandatory rule for applicant type, beneficiaries, eligible geography, project purpose, expenses, match, registrations, duration and exclusions. Return a row per rule with precise citation, applicant evidence, result and cure deadline if stated. Use pass, fail, unresolved or inapplicable with reason. Stop substantive drafting on failure. If unresolved, provide a research plan and hold finalization. Never invent a fiscal sponsor or partner to overcome an exclusion."
 },
 {
  "n": 4,
  "title": "Build the compliance matrix",
  "instructions": "Map every shall, must, required form, attachment, certification and scoring criterion to an owner, response section, evidence, deadline and verification test. Capture word, character, page, font, file size and naming limits exactly. Separate eligibility gates from scored preferences. Retain the original numbering. Report any instruction without a mapped response."
 },
 {
  "n": 5,
  "title": "Adapt to the industry",
  "instructions": "Use the applicant's selected industry, trade, region and project purpose to propose relevant terminology, evidence and outcomes. For an unfamiliar specialty derive the evidence request from the notice and applicant records. Label proposed metrics as proposals. Keep funder terminology and evaluation priorities. Do not infer credentials, industry averages or eligibility from an industry code."
 },
 {
  "n": 6,
  "title": "Audit evidence and missing data",
  "instructions": "Build an evidence ledger linking claim ID, source ID, page or cell, date, geography, unit, population, owner and approval status. Verify that source excerpts support the exact claim. Distinguish measured results, estimates and targets. Flag stale evidence and contradictions. Produce a prioritized intake request grouped by responsible person. Remove unsupported claims from submission text."
 },
 {
  "n": 7,
  "title": "Design the project and logic model",
  "instructions": "Draft a logic model linking resources, activities, immediate outputs, short-term outcomes and sustained effects. Assign each activity an owner, location, period, cost category and performance measure. Identify assumptions and outside dependencies. Reconcile the service population across all activities and avoid counting repeat visits as unique participants."
 },
 {
  "n": 8,
  "title": "Write the statement of need",
  "instructions": "Explain the affected population, local conditions, service gap, root causes and consequences using verified evidence. Cite each number with geography, measurement period and source. Describe existing services and explain the remaining gap. Avoid promises of causation from correlations. Where local data is missing, request it instead of substituting unsupported national averages."
 },
 {
  "n": 9,
  "title": "Draft goals and measurable objectives",
  "instructions": "For each funder priority define a goal, baseline, approved target, denominator, deadline, data source, collection frequency and responsible role. Show how the intervention could change the measure. Distinguish outputs from outcomes. Recalculate percentages and reconcile totals. Do not manufacture an ambitious target merely to improve the narrative."
 },
 {
  "n": 10,
  "title": "Write the technical approach",
  "instructions": "Answer the funder's questions in order. Describe sequence, participant selection, service delivery, accessibility, staffing, procurement dependencies and quality checks only where relevant. Connect each major claim to the evidence ledger. Explain why the proposed approach fits the need. Flag any activity outside the eligible period or approved scope."
 },
 {
  "n": 11,
  "title": "Demonstrate capacity and partnerships",
  "instructions": "Describe organizational history, relevant prior work, documented results, governance and financial controls. Map personnel qualifications and effort to duties. Separate confirmed partner commitments from proposed relationships. Draft requests for support or letters for partner review from documented commitments only. Never fabricate signatures, endorsements, awards or staff biographies."
 },
 {
  "n": 12,
  "title": "Prepare the work plan",
  "instructions": "Build a schedule relative to the permitted award start. For each milestone show dependency, responsible role, start, finish, output, evidence and risk response. Include recruitment, purchasing lead times, partner deliverables, evaluation and reporting. Identify work before authorization and tasks extending beyond the period. Do not assume reimbursement of pre-award costs."
 },
 {
  "n": 13,
  "title": "Construct the line-item budget",
  "instructions": "Extract allowed categories and terms first. Review the budget lines supplied, with item, activity, period, unit, quantity, rate, total, funding source and evidence. Split requested funds, eligible cash match, documented in-kind support and other funding. Reconcile subtotals by category, year and source. Exclude unsubstantiated costs from approved totals and flag the resulting gap. The app computes totals in exact cents; do not recompute them differently."
 },
 {
  "n": 14,
  "title": "Verify match and indirect costs",
  "instructions": "Determine whether match is a percentage of total eligible cost or of requested funds, a fixed amount or another formula. Cite the actual basis. Check documentation, restrictions, duplication, funding caps and rounding. Verify the applicant's indirect rate authority, eligible base and exclusions. Never assume a default rate. If terms are ambiguous, return the calculation alternatives separately and block release."
 },
 {
  "n": 15,
  "title": "Write the budget justification",
  "instructions": "Explain each line's purpose, calculation, necessity, cost evidence and relation to a deliverable. Separate one-time costs from recurring costs. Reconcile personnel effort across years, fringe, travel, equipment, supplies, subawards and indirect expenses where applicable. Match category names and amounts to the final worksheet. Flag any difference of even one cent for resolution."
 },
 {
  "n": 16,
  "title": "Design evaluation and reporting",
  "instructions": "Define who collects which data, when, by what method and with what quality controls. Use the approved outcome definitions. Explain baseline comparison, missing data, participant privacy, limitations and how results guide corrections. Create a reporting calendar from explicit award terms. Distinguish proposed internal reviews from mandatory reports."
 },
 {
  "n": 17,
  "title": "Plan sustainability and manage risk",
  "instructions": "Describe ongoing operating costs and responsibility after grant funds end. Separate documented revenue commitments from prospective sources. Model reduced funding, delayed start, partner withdrawal and cost increases using assumptions labeled for applicant review. Identify the trigger, response and responsible role for each. Never guarantee renewal or continued funding."
 },
 {
  "n": 18,
  "title": "Compose the abstract and cover letter",
  "instructions": "Write the abstract last. Identify the applicant, location, verified need, proposed solution, population, duration, amount requested and approved outcomes. Respect the exact length limit. Draft a cover letter only if permitted. Use a verified recipient and leave execution to the authorized representative. Reconcile names, dates and totals against the approved application."
 },
 {
  "n": 19,
  "title": "Assemble forms and attachments",
  "instructions": "Create a field map for the exact funder forms and versions, including source, value, validation and signer. Inventory required and conditional attachments. Check currency, signature status, filenames and page limits. Keep sensitive material out of general narrative. Never simulate notarization, complete an attestation on another person's behalf or invent an unavailable form."
 },
 {
  "n": 20,
  "title": "Run an independent mock review",
  "instructions": "Read the controlling rubric before reviewing the draft. Quote each criterion briefly, locate the response, assign a provisional score only when a scale exists and explain the deduction. Separate disqualifying defects from improvements. Reconcile maximum points. Report unscored gaps without creating weights. Never present a score as probability of funding."
 },
 {
  "n": 21,
  "title": "Revise and stress test",
  "instructions": "Resolve review findings in priority order. Preserve locked text. For each proposed change show the original claim, proposed wording, supporting evidence and affected sections. Recheck arithmetic, dates, names, commitments, duplicates, required sections and word counts. Simulate a changed amendment or reduced ceiling. List stale approvals and the stages to rerun."
 },
 {
  "n": 22,
  "title": "Prepare the final handoff",
  "instructions": "Describe the clean submission package in the issuer's order and a separate internal readiness report. Include narrative, required forms, budget, justification and authorized attachments. Provide file manifest, revision, submission route, time zone, final owner and receipt checklist. Hold release on any unresolved mandatory rule, missing approval, invented fact, stale notice or formatting defect. Never sign or submit."
 },
 {
  "n": 23,
  "title": "Track the decision and award",
  "instructions": "Record an applicant-provided receipt separately from validation and award. Track requests for clarification, decision, debrief and appeal deadlines only when documented. For a verified award, extract the executed agreement's milestones, spending restrictions, reporting dates, approvals and closeout duties. Reconcile against the proposal and flag changed terms for owner review. For a decline, archive lessons without assuming the reason."
 }
];
export const PACKAGE_STAGES: [number, string][] = [[18,"Project abstract"],[8,"Statement of need"],[9,"Goals and objectives"],[10,"Technical approach"],[11,"Organizational capacity and partnerships"],[12,"Work plan"],[16,"Evaluation and reporting"],[17,"Sustainability"],[15,"Budget justification"]];
export const SOURCE_KINDS: Record<string, string> = {"notice":"Funding notice","amendment":"Amendment","instructions":"Application instructions","rubric":"Scoring rubric","faq":"FAQ","form":"Required form","evidence":"Applicant evidence","budget":"Cost evidence","partner":"Partner commitment","other":"Other"};
export const OFFICIAL_SOURCES: { name: string; scope: string; kind: string; url: string; access: string }[] = [
 {
  "name": "Grants.gov",
  "scope": "Federal grants",
  "kind": "Grants",
  "url": "https://www.grants.gov/search-grants",
  "access": "Link to official search"
 },
 {
  "name": "SAM.gov contract opportunities",
  "scope": "Federal contracts",
  "kind": "Bids",
  "url": "https://sam.gov/search/?index=opp",
  "access": "Link to official search"
 },
 {
  "name": "SBA funding programs",
  "scope": "Federal loans, investment and grants for small businesses",
  "kind": "Funding",
  "url": "https://www.sba.gov/funding-programs",
  "access": "Link to official page"
 },
 {
  "name": "Texas Electronic State Business Daily",
  "scope": "State of Texas",
  "kind": "Bids",
  "url": "https://comptroller.texas.gov/purchasing/contracts/bid-opportunities.php",
  "access": "Link to official page"
 },
 {
  "name": "City of Dallas procurement",
  "scope": "Dallas",
  "kind": "Bids",
  "url": "https://dallascityhall.com/departments/procurement/Pages/default.aspx",
  "access": "Link to official page"
 },
 {
  "name": "City of Fort Worth online bidding",
  "scope": "Fort Worth",
  "kind": "Bids",
  "url": "https://www.fortworthtexas.gov/departments/finance/purchasing/online-bidding-platform",
  "access": "Link to official page"
 },
 {
  "name": "Simpler.Grants.gov",
  "scope": "Federal grants, newer search",
  "kind": "Grants",
  "url": "https://simpler.grants.gov/search",
  "access": "Link to official search"
 },
 {
  "name": "Grants.gov search2 API",
  "scope": "Federal grants, live data feed",
  "kind": "Grants",
  "url": "https://grants.gov/api/api-guide",
  "access": "No key needed. Live feed needs the hosted build"
 },
 {
  "name": "SAM.gov assistance listings",
  "scope": "Every federal assistance program",
  "kind": "Grants",
  "url": "https://sam.gov/assistance-listings",
  "access": "Link to official search"
 },
 {
  "name": "SAM.gov opportunities API",
  "scope": "Federal contracts, live data feed",
  "kind": "Bids",
  "url": "https://open.gsa.gov/api/get-opportunities-public-api/",
  "access": "Needs a SAM.gov API key and the hosted build"
 },
 {
  "name": "SBIR and STTR",
  "scope": "Federal research and development awards for small businesses",
  "kind": "Grants",
  "url": "https://www.sbir.gov/",
  "access": "Link to official search"
 },
 {
  "name": "NSF America's Seed Fund",
  "scope": "Federal startup research funding",
  "kind": "Grants",
  "url": "https://seedfund.nsf.gov/",
  "access": "Link to official page"
 },
 {
  "name": "SBA grants",
  "scope": "Federal small business grants",
  "kind": "Grants",
  "url": "https://www.sba.gov/funding-programs/grants",
  "access": "Link to official page"
 },
 {
  "name": "USDA Rural Development business programs",
  "scope": "Rural businesses",
  "kind": "Grants",
  "url": "https://www.rd.usda.gov/programs-services/business-programs",
  "access": "Link to official page"
 },
 {
  "name": "EDA funding opportunities",
  "scope": "Federal economic development",
  "kind": "Grants",
  "url": "https://www.eda.gov/funding/funding-opportunities",
  "access": "Link to official page"
 },
 {
  "name": "MBDA grants",
  "scope": "Minority business development",
  "kind": "Grants",
  "url": "https://mbda.gov/grants",
  "access": "Link to official page"
 },
 {
  "name": "TWC Skills Development Fund",
  "scope": "Texas workforce training",
  "kind": "Grants",
  "url": "https://twc.texas.gov/skills",
  "access": "Link to official page"
 },
 {
  "name": "Upskill Texas",
  "scope": "Texas workforce training",
  "kind": "Grants",
  "url": "https://www.twc.texas.gov/businesses/upskill-texas",
  "access": "Link to official page"
 },
 {
  "name": "Texas Enterprise Fund",
  "scope": "Texas job creation projects",
  "kind": "Funding",
  "url": "https://gov.texas.gov/business/page/texas-enterprise-fund",
  "access": "Link to official page"
 },
 {
  "name": "Texas Governor eGrants",
  "scope": "State of Texas grants",
  "kind": "Grants",
  "url": "https://egrants.gov.texas.gov/fundingopp",
  "access": "Link to official search"
 },
 {
  "name": "City of Dallas Small Business Center",
  "scope": "Dallas, Southern Dallas Investment Fund",
  "kind": "Funding",
  "url": "https://dallascityhall.com/departments/sbcworkforcedev/Pages/Southern-Dallas-Investment-Fund.aspx",
  "access": "Link to official page"
 },
 {
  "name": "Candid foundation search",
  "scope": "Private foundations",
  "kind": "Grants",
  "url": "https://candid.org/find-funding",
  "access": "Full directory is a paid subscription"
 }
];
