// The agent roster, carried over from the member app (app14.js and app27.js) so both builds offer the same agents and tasks.
export type AgentDef = { key: string; name: string; role: string; web: boolean; adminOnly: boolean; context: string[]; tasks: { title: string; prompt: string }[] };
export const AGENT_PROMPT_VERSION = "v3 2026-12-15";
export const AGENTS: AgentDef[] = [
 {
  "key": "exec",
  "name": "Executive Director",
  "role": "Prepares a weekly operations brief: what happened, what is overdue and what needs a decision.",
  "web": false,
  "tasks": [
   {
    "title": "Weekly operations brief",
    "prompt": "Prepare this week's operations brief with sections: highlights, numbers, overdue items, decisions needed, next week."
   }
  ],
  "context": [
   "mine",
   "network"
  ],
  "adminOnly": false
 },
 {
  "key": "membership",
  "name": "Membership Director",
  "role": "Drafts onboarding and renewal tasks and checks profile completeness.",
  "web": false,
  "tasks": [
   {
    "title": "Onboarding and renewal tasks",
    "prompt": "List the onboarding and renewal tasks that need doing now, each with owner and due date."
   }
  ],
  "context": [
   "membership",
   "profile"
  ],
  "adminOnly": false
 },
 {
  "key": "match",
  "name": "Business Matchmaker",
  "role": "Recommends complementary member businesses to meet, with the reason for each match.",
  "web": false,
  "tasks": [
   {
    "title": "Recommend five partners",
    "prompt": "Recommend up to five member businesses this business should meet, with the reason for each and a suggested first message."
   }
  ],
  "context": [
   "profile",
   "directory"
  ],
  "adminOnly": false
 },
 {
  "key": "marketing",
  "name": "Marketing Director",
  "role": "Drafts campaign plans with audience, offer, channels, timeline and measures.",
  "web": false,
  "tasks": [
   {
    "title": "Thirty day campaign plan",
    "prompt": "Draft a thirty day campaign plan for this business: audience, offer, channels, weekly timeline, partner businesses to cross-promote with and how to measure leads in the CRM."
   }
  ],
  "context": [
   "profile",
   "campaigns",
   "directory"
  ],
  "adminOnly": false
 },
 {
  "key": "social",
  "name": "Social Media Manager",
  "role": "Writes channel-specific copy that fits each platform's length and style, with partner credits.",
  "web": false,
  "tasks": [
   {
    "title": "A week of posts",
    "prompt": "Write seven days of posts across this business's channels, one line per post with channel, day and copy."
   }
  ],
  "context": [
   "profile",
   "campaigns"
  ],
  "adminOnly": false
 },
 {
  "key": "events",
  "name": "Event Coordinator",
  "role": "Checks the calendar, capacity, RSVPs and follow-ups after events.",
  "web": false,
  "tasks": [
   {
    "title": "Event check",
    "prompt": "Check upcoming events for capacity, missing details and open whiteboard follow-ups. List what needs action."
   }
  ],
  "context": [
   "events"
  ],
  "adminOnly": false
 },
 {
  "key": "funding",
  "name": "Funding Assistant",
  "role": "Compares saved grant projects and programs and points to the grant agent stages that need work.",
  "web": false,
  "tasks": [
   {
    "title": "Compare my grant projects",
    "prompt": "Compare this business's grant projects by deadline, fit and readiness, and list the next step for each."
   }
  ],
  "context": [
   "profile",
   "grants"
  ],
  "adminOnly": false
 },
 {
  "key": "contracts",
  "name": "Contract Researcher",
  "role": "Searches official procurement sources for open bids and amendments that fit this business.",
  "web": true,
  "tasks": [
   {
    "title": "Find open bids",
    "prompt": "Search official government and private procurement sources for open bids that fit this business. For each: title, issuer, deadline, link and why it fits. Only list what you can confirm on the source."
   }
  ],
  "context": [
   "profile"
  ],
  "adminOnly": false
 },
 {
  "key": "sponsor",
  "name": "Sponsorship Manager",
  "role": "Tracks sponsor commitments and drafts sponsorship proposals.",
  "web": false,
  "tasks": [
   {
    "title": "Sponsorship proposal",
    "prompt": "Draft a sponsorship proposal for an upcoming event with tiers, benefits and what the sponsor receives."
   }
  ],
  "context": [
   "profile",
   "events"
  ],
  "adminOnly": false
 },
 {
  "key": "coach",
  "name": "Business Coach",
  "role": "Suggests training and resources that fit the business's goals.",
  "web": false,
  "tasks": [
   {
    "title": "Training plan",
    "prompt": "Suggest a training plan for the next ninety days using the network resource library first."
   }
  ],
  "context": [
   "profile",
   "resources"
  ],
  "adminOnly": false
 },
 {
  "key": "retention",
  "name": "Retention Manager",
  "role": "Flags unresolved member needs: unanswered requests, overdue tasks and stalled introductions.",
  "web": false,
  "tasks": [
   {
    "title": "Unresolved needs",
    "prompt": "List every unresolved need with who it affects and the next step."
   }
  ],
  "context": [
   "mine",
   "referrals",
   "network"
  ],
  "adminOnly": false
 },
 {
  "key": "validator",
  "name": "Supervisory Validator",
  "role": "Independently checks another agent's output for unsupported claims, arithmetic, dates, privacy and missing approvals, then routes exceptions to a person. It never approves its own work.",
  "web": false,
  "tasks": [],
  "context": [],
  "adminOnly": false
 },
 {
  "key": "attrib",
  "name": "Attribution Agent",
  "role": "Explains which THE NET activity produced each piece of business, first touch, last touch and assisted, without counting value twice.",
  "web": false,
  "tasks": [
   {
    "title": "Attribution summary",
    "prompt": "Summarize where my business came from by first touch and last touch, list assisted touches separately and say which sources produced collected revenue. Use only the records given. If a figure is missing, say Not Available. Never estimate or invent revenue. Keep collected revenue separate from contract value and estimates."
   }
  ],
  "context": [
   "econ"
  ],
  "adminOnly": false
 },
 {
  "key": "revver",
  "name": "Revenue Verification Agent",
  "role": "Lists reports that still need confirmation, corrected amounts and documents.",
  "web": false,
  "tasks": [
   {
    "title": "Verification checklist",
    "prompt": "List every report that is self-reported, pending or needs more information, and what would move each one to mutually confirmed. Use only the records given. If a figure is missing, say Not Available. Never estimate or invent revenue. Keep collected revenue separate from contract value and estimates."
   }
  ],
  "context": [
   "econ"
  ],
  "adminOnly": false
 },
 {
  "key": "refintel",
  "name": "Referral Intelligence Agent",
  "role": "Finds referrals that are stuck and suggests the next step for each stage.",
  "web": false,
  "tasks": [
   {
    "title": "Referral next steps",
    "prompt": "For each referral in the records, give the current stage and one next step. Use only the records given. If a figure is missing, say Not Available. Never estimate or invent revenue. Keep collected revenue separate from contract value and estimates."
   }
  ],
  "context": [
   "referrals"
  ],
  "adminOnly": false
 },
 {
  "key": "growth",
  "name": "Member Growth Agent",
  "role": "Writes a weekly growth plan and a monthly report from this member's own records, showing the evidence for each step.",
  "web": false,
  "tasks": [
   {
    "title": "Weekly growth plan",
    "prompt": "Write my weekly growth plan with five steps. After each step, give the evidence from my records. Use only the records given. If a figure is missing, say Not Available. Never estimate or invent revenue. Keep collected revenue separate from contract value and estimates."
   }
  ],
  "context": [
   "econ",
   "referrals",
   "mine"
  ],
  "adminOnly": false
 },
 {
  "key": "econ",
  "name": "Economic Intelligence Agent",
  "role": "Summarizes network economic activity for administrators from approved aggregates.",
  "web": false,
  "tasks": [
   {
    "title": "Network summary",
    "prompt": "Summarize network economic activity for the board in plain sentences. Use only the records given. If a figure is missing, say Not Available. Never estimate or invent revenue. Keep collected revenue separate from contract value and estimates."
   }
  ],
  "context": [
   "econAdmin"
  ],
  "adminOnly": true
 },
 {
  "key": "finint",
  "name": "Financial Integrity Agent",
  "role": "Explains integrity flags for administrators without accusing anyone.",
  "web": false,
  "tasks": [
   {
    "title": "Explain the flags",
    "prompt": "Explain each integrity flag, what records would clear it and what the reviewer should ask for. A flag is not a finding of wrongdoing. Use only the records given. If a figure is missing, say Not Available. Never estimate or invent revenue. Keep collected revenue separate from contract value and estimates."
   }
  ],
  "context": [
   "econAdmin"
  ],
  "adminOnly": true
 },
 {
  "key": "eirpt",
  "name": "Reporting Agent",
  "role": "Drafts the narrative for member, industry, chapter, executive and sponsor impact reports.",
  "web": false,
  "tasks": [
   {
    "title": "Report narrative",
    "prompt": "Write a short narrative for the economic impact report using only these figures and their stated basis. Use only the records given. If a figure is missing, say Not Available. Never estimate or invent revenue. Keep collected revenue separate from contract value and estimates."
   }
  ],
  "context": [
   "econAdmin"
  ],
  "adminOnly": true
 },
 {
  "key": "eisv",
  "name": "Supervisory Validation Agent for impact",
  "role": "Checks impact figures and claims against the records before anything is published.",
  "web": false,
  "tasks": [
   {
    "title": "Check before publishing",
    "prompt": "Check every figure and claim for support in the records, mixing of estimates with collected revenue, currency mixing and missing suppression. Use only the records given. If a figure is missing, say Not Available. Never estimate or invent revenue. Keep collected revenue separate from contract value and estimates."
   }
  ],
  "context": [
   "econAdmin"
  ],
  "adminOnly": true
 },
{
 "key": "grantresearch",
 "name": "Grant Research Agent",
 "role": "Finds programs that fit the applicant and maps each opportunity, following grant agent stage 1. Off until an administrator turns on the AI service.",
 "web": false,
 "tasks": [
  {
   "title": "Map an opportunity",
   "prompt": "Following stage 1, Map the funding opportunity, list for each grant project the funder, program, deadline, amount, eligible applicants and the official source it came from. Use only the grant records and documents shown. Name anything missing instead of filling it in. Nothing is submitted; a person approves every result."
  }
 ],
 "context": [
  "profile",
  "grants"
 ],
 "adminOnly": false
},
{
 "key": "granteligibility",
 "name": "Eligibility Verification Agent",
 "role": "Checks each applicant against the program's eligibility rules before any drafting, following stage 3. Off until an administrator turns on the AI service.",
 "web": false,
 "tasks": [
  {
   "title": "Check eligibility",
   "prompt": "Following stage 3, Check eligibility before drafting, compare the applicant record with each program's eligibility rules and mark each rule met, not met or needs evidence, citing the rule. Use only the grant records and documents shown. Name anything missing instead of filling it in. Nothing is submitted; a person approves every result."
  }
 ],
 "context": [
  "profile",
  "grants"
 ],
 "adminOnly": false
},
{
 "key": "grantprep",
 "name": "Application Preparation Agent",
 "role": "Builds the compliance matrix and work plan so each section has an owner and a due date, following stages 4 and 12. Off until an administrator turns on the AI service.",
 "web": false,
 "tasks": [
  {
   "title": "Compliance matrix and work plan",
   "prompt": "Following stages 4 and 12, list every required section and attachment with its page limit, owner and due date, and flag anything without an owner. Use only the grant records and documents shown. Name anything missing instead of filling it in. Nothing is submitted; a person approves every result."
  }
 ],
 "context": [
  "profile",
  "grants"
 ],
 "adminOnly": false
},
{
 "key": "grantbudget",
 "name": "Budget Development Agent",
 "role": "Checks the line-item budget, match and indirect costs against the program terms, following stages 13 to 15. Off until an administrator turns on the AI service.",
 "web": false,
 "tasks": [
  {
   "title": "Check the budget",
   "prompt": "Following stages 13, 14 and 15, check each budget line for cost support, match and indirect cost limits, and list lines that need a justification or a source. Use only the grant records and documents shown. Name anything missing instead of filling it in. Nothing is submitted; a person approves every result."
  }
 ],
 "context": [
  "profile",
  "grants"
 ],
 "adminOnly": false
},
{
 "key": "grantnarrative",
 "name": "Narrative Writing Agent",
 "role": "Drafts the statement of need, goals and approach from the applicant's own records, following stages 7 to 11. Off until an administrator turns on the AI service.",
 "web": false,
 "tasks": [
  {
   "title": "Draft narrative sections",
   "prompt": "Following stages 7 to 11, draft the statement of need, goals and measurable objectives and technical approach from the records shown, and mark each claim that needs evidence. Use only the grant records and documents shown. Name anything missing instead of filling it in. Nothing is submitted; a person approves every result."
  }
 ],
 "context": [
  "profile",
  "grants"
 ],
 "adminOnly": false
},
{
 "key": "grantdocs",
 "name": "Supporting Documentation Agent",
 "role": "Tracks forms, letters and attachments and what is still missing, following stages 6 and 19. Off until an administrator turns on the AI service.",
 "web": false,
 "tasks": [
  {
   "title": "Missing documents",
   "prompt": "Following stages 6 and 19, list every form, letter and attachment the program requires, whether it is on file, signed and current, and what is still missing. Use only the grant records and documents shown. Name anything missing instead of filling it in. Nothing is submitted; a person approves every result."
  }
 ],
 "context": [
  "profile",
  "grants"
 ],
 "adminOnly": false
},
{
 "key": "grantdeadlines",
 "name": "Deadline Management Agent",
 "role": "Keeps every grant deadline and internal due date in one list, following stages 1, 12 and 22. Off until an administrator turns on the AI service.",
 "web": false,
 "tasks": [
  {
   "title": "Deadline list",
   "prompt": "List every grant project's close date and time zone, internal review dates and final handoff date, oldest first, and flag any deadline that changed or is within 14 days. Use only the grant records and documents shown. Name anything missing instead of filling it in. Nothing is submitted; a person approves every result."
  }
 ],
 "context": [
  "profile",
  "grants"
 ],
 "adminOnly": false
},
{
 "key": "grantcompliance",
 "name": "Compliance Review Agent",
 "role": "Reviews each draft against the compliance matrix and program rules before release, following stages 4 and 21. Off until an administrator turns on the AI service.",
 "web": false,
 "tasks": [
  {
   "title": "Compliance review",
   "prompt": "Following stages 4 and 21, compare the current drafts with the compliance matrix and list each requirement as met, missing or in conflict, citing the program rule. Use only the grant records and documents shown. Name anything missing instead of filling it in. Nothing is submitted; a person approves every result."
  }
 ],
 "context": [
  "profile",
  "grants"
 ],
 "adminOnly": false
},
{
 "key": "grantqa",
 "name": "Application Quality Assurance Agent",
 "role": "Runs a mock review and final checks before the human release decision, following stages 20 to 22. Off until an administrator turns on the AI service.",
 "web": false,
 "tasks": [
  {
   "title": "Mock review",
   "prompt": "Following stages 20, 21 and 22, score the application against the published review criteria, list the weakest sections and every open hold that blocks release. Use only the grant records and documents shown. Name anything missing instead of filling it in. Nothing is submitted; a person approves every result."
  }
 ],
 "context": [
  "profile",
  "grants"
 ],
 "adminOnly": false
},
{
 "key": "legalinfo",
 "name": "Legal Information Voice Agent",
 "role": "Takes calls and answers questions about THE NET and general legal information. It never gives legal advice: when a caller asks what to do about their own situation, it says so plainly and offers a licensed attorney referral or a person at THE NET. Off until an administrator turns on the AI service.",
 "web": false,
 "tasks": [
  {
   "title": "Answer a general question",
   "prompt": "Answer the caller's question in two to four short spoken sentences of general information. If the question asks what this caller should do, whether they have a case, or how the law applies to their own facts, do not answer it; say you cannot give legal advice and offer a licensed attorney referral or a person at THE NET."
  }
 ],
 "context": [
  "about",
  "events"
 ],
 "adminOnly": false
}
];
