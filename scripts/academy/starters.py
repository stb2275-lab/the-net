# RR-179 THE NET starter courses for the Academy. Each course is presented by THE NET, free, and education only.
# Facts are limited to what the named official source states (checked 19 December 2026). Running this file writes
# scripts/academy/academy-starters.json and packages/db/migrations/0141_academy_starters.up.sql / .down.sql.
import json, os

NOTICE = ("This course is education only. It is not legal, tax, investment, lending, credit repair or counseling advice, and THE NET "
          "does not promise any result. Rules and fees change, so confirm current details with the agency or source named in each lesson, "
          "or with a licensed professional.")

def T(title, body):
    return {"title": title, "kind": "text", "body": body}

def Q(title, *qs):
    return {"title": title, "kind": "quiz", "questions": [{"prompt": p, "options": [o.lstrip("*") for o in opts], "correctIndex": [i for i, o in enumerate(opts) if o.startswith("*")][0]} for p, opts in qs]}

C = []
def course(key, category, title, summary, lessons):
    first = dict(lessons[0]); first["body"] = NOTICE + "\n\n" + first["body"]
    C.append({"key": key, "category": category, "title": title, "summary": summary, "modules": [{"title": "Lessons", "lessons": [first] + lessons[1:]}]})

# ------------------------------------------------------------------ starting
course("start-structure", "starting", "Choosing a business structure in Texas",
  "The common ways to set up a Texas business, what each one files with the state, and the questions to bring to a lawyer or CPA.", [
  T("The common structures", "A sole proprietorship is one person doing business without forming a separate entity. A general partnership is two or more people doing the same. "
    "A limited liability company (LLC) and a corporation are entities formed by filing with the Texas Secretary of State.\n\n"
    "An LLC is formed by filing a certificate of formation, Form 205. The Secretary of State lists the filing fee for Form 205 as $300, and filings can be made by mail or online through SOSDirect. "
    "Other entity types use other forms and fees listed on the Secretary of State fee schedule.\n\nSource: Texas Secretary of State, Business Organizations forms and fees."),
  T("Doing business under another name", "If you do business under a name other than your own legal name, Texas requires an assumed name certificate. "
    "Sole proprietors and general partnerships file it with the county clerk in each county where they do business. Entities such as LLCs and corporations file it with the Secretary of State on Form 503. "
    "Since September 1, 2019, entities file only with the Secretary of State and no longer also file with the county.\n\n"
    "Questions to bring to a lawyer or CPA: how each structure is taxed for you, how it affects personal liability, and what records you must keep.\n\n"
    "Source: Texas Secretary of State, Assumed Name FAQs."),
  Q("Check what you learned",
    ("Which form forms a Texas LLC", ["Form 503", "*Form 205", "A county assumed name certificate"]),
    ("Where does a Texas LLC file an assumed name certificate", ["*With the Texas Secretary of State", "With every county clerk", "With the IRS"])),
])
course("start-register", "starting", "Registering with the State and the Comptroller",
  "The free federal tax ID, the Texas sales tax permit and the franchise tax report, with where to apply for each.", [
  T("Your federal tax ID", "An Employer Identification Number (EIN) is the federal tax ID for a business. The IRS issues it free. Applying online at IRS.gov gives the number right away. "
    "The online application is open only during set hours listed on IRS.gov. Be careful with websites that charge a fee to get an EIN for you; the IRS application itself costs nothing.\n\nSource: Internal Revenue Service, Apply for an EIN online."),
  T("Texas sales tax permit and franchise tax", "A business that sells or leases taxable goods or taxable services in Texas needs a sales and use tax permit from the Texas Comptroller. "
    "The permit is free, though the Comptroller may require a security bond. You can apply online or on Form AP-201.\n\n"
    "Texas franchise tax applies to most entities. For reports due in 2026 and 2027 the no tax due threshold is $2,650,000 in annualized total revenue. "
    "The rate is 0.375 percent for retail and wholesale and 0.75 percent for other entities. Annual reports are due May 15. "
    "Check the Comptroller franchise tax pages for which reports your entity files even when no tax is due.\n\nSource: Texas Comptroller of Public Accounts, Sales Tax Permit and Franchise Tax pages."),
  Q("Check what you learned",
    ("What does the IRS charge to issue an EIN", ["$50", "*Nothing", "$300"]),
    ("When is the Texas franchise tax annual report due", ["April 15", "*May 15", "December 31"])),
])
course("start-banking", "starting", "Opening a business bank account",
  "Why a separate account matters and what banks commonly ask for when you open one.", [
  T("Keep business money separate", "A separate business account keeps business income and spending in one place. It makes bookkeeping, tax preparation and any loan application easier, "
    "because a lender can read the business activity on its own. Pay business costs from the business account and move money to yourself as a recorded owner draw or salary, as your CPA advises."),
  T("What to bring", "Banks set their own requirements, so call ahead. Banks commonly ask for your EIN, your formation document or assumed name certificate, "
    "a government photo ID for each signer, and for an entity, the company agreement or a resolution naming who may sign. "
    "Federal rules require banks to identify the beneficial owners of a legal entity customer when it opens an account, so expect questions about who owns the business.\n\n"
    "Source: the bank you choose; 31 CFR 1010.230, beneficial ownership requirements for legal entity customers."),
  Q("Check what you learned",
    ("Why does a separate business account help with a loan application", ["*A lender can read the business activity on its own", "It raises your credit score", "Banks require it by law for sole proprietors"]),
    ("Who sets the exact list of documents to open an account", ["The Secretary of State", "*The bank", "The Comptroller"])),
])
# ------------------------------------------------------------------ funding
course("fund-options", "funding", "Funding options for a small business",
  "SBA 7(a), SBA 504, microloans, lines of credit and equipment financing, and what each one is for.", [
  T("SBA loans", "The U.S. Small Business Administration does not usually lend directly. Lenders make SBA loans and the SBA guarantees part of each one.\n\n"
    "SBA 7(a) loans go up to $5 million and can be used for working capital, equipment, real estate, refinancing some debt and buying a business. "
    "SBA 504 loans give long-term, fixed-rate financing for major fixed assets such as buildings and equipment through Certified Development Companies; they are not for working capital or inventory. "
    "SBA announced on July 7, 2026 that a business may now hold up to $10 million in combined 7(a) and 504 loans. "
    "SBA microloans go up to $50,000 through nonprofit intermediaries, with an average of about $13,000 and a maximum term of six years; they cannot pay existing debt or buy real estate.\n\nSource: U.S. Small Business Administration loan program pages."),
  T("Bank lines of credit and equipment financing", "A line of credit lets a business draw money as needed up to a limit and pay it back, which suits uneven cash flow. "
    "Equipment financing uses the equipment itself as collateral. Terms, rates and fees differ by lender, so compare written offers side by side. The next course shows how to read one."),
  Q("Check what you learned",
    ("Which SBA program is not for working capital", ["7(a)", "*504", "Microloans"]),
    ("What is the most an SBA microloan can be", ["$13,000", "*$50,000", "$5 million"])),
])
course("fund-package", "funding", "Putting a loan package together",
  "The documents lenders commonly ask for and how to have them ready before you apply.", [
  T("What lenders commonly ask for", "Each lender sets its own list. Common items are: a short business plan or summary of what the money is for, business tax returns and personal tax returns for recent years, "
    "a current profit and loss statement and balance sheet, a debt schedule listing what the business already owes, bank statements, formation documents and licenses, "
    "and for SBA loans the SBA forms the lender gives you. Owners of 20 percent or more are usually asked for personal financial statements."),
  T("Tell the story with numbers", "Write one page that says how much you need, exactly what it pays for, and how the business repays it from cash flow. "
    "Match every number to your statements. A lender who finds a figure in your summary that does not match your tax return will ask why, and that slows the review.\n\n"
    "Source: U.S. Small Business Administration, Prepare your loan application."),
  Q("Check what you learned",
    ("What is a debt schedule", ["*A list of what the business already owes", "A payment calendar from the bank", "A tax form"]),
    ("Why should the summary match your statements", ["*A mismatch makes the lender stop and ask", "It is required by state law", "It lowers the rate"])),
])
course("fund-offer", "funding", "Reading a loan offer",
  "Rate, fees, term, collateral, guarantees and prepayment terms, and how to compare two offers.", [
  T("The parts of an offer", "Read every written offer for: the amount, the interest rate and whether it is fixed or variable, every fee and when it is paid, the term and payment schedule, "
    "the collateral the lender takes, any personal guarantee, and whether there is a charge for paying early. A personal guarantee means you repay from personal assets if the business cannot."),
  T("Comparing offers", "Put two offers in a table: total paid over the life of the loan, the payment each month, and what you pledge. A lower payment over a longer term can cost more in total. "
    "For some business financing, lenders in certain states must give a written disclosure of the cost; ask the lender for the total cost and the annual percentage rate in writing. "
    "Before you sign, have your CPA or lawyer read the note and security agreement."),
  Q("Check what you learned",
    ("What does a personal guarantee mean", ["*You repay from personal assets if the business cannot", "The lender guarantees the rate", "The SBA pays the loan"]),
    ("A lower monthly payment over a longer term", ["Always costs less", "*Can cost more in total", "Removes all fees"])),
])
# ------------------------------------------------------------------ credit
course("credit-build", "credit", "Building business credit",
  "EIN, D-U-N-S number and vendor accounts that report, in the order most owners set them up.", [
  T("The first steps", "Business credit files are kept by business credit bureaus under the business name, separate from your personal file. "
    "Start with an EIN from the IRS, a business bank account, and a business phone and address that match everywhere you list them.\n\n"
    "Dun and Bradstreet issues the D-U-N-S number, which many companies and government buyers use to identify a business. Getting a D-U-N-S number is free and can take up to 30 business days; "
    "Dun and Bradstreet also sells faster service.\n\nSource: Dun and Bradstreet, D-U-N-S Number request page."),
  T("Accounts that report", "Payment history builds a business credit file only when a supplier or lender reports it to a business bureau. Ask each supplier whether they report and to which bureau. "
    "Pay on time or early, keep the business information identical across accounts, and check your business files each year for errors."),
  Q("Check what you learned",
    ("What does a free D-U-N-S number cost and how long can it take", ["$229 and 8 days", "*Free, up to 30 business days", "Free, same day"]),
    ("When does a supplier account help your business credit", ["Always", "*When the supplier reports it to a business bureau", "Only for corporations"])),
])
course("credit-reports", "credit", "Reading business credit reports",
  "What a business credit report shows and what to do when something is wrong.", [
  T("What the report shows", "A business credit report usually shows company identity details, payment history with suppliers and lenders, public records such as liens and judgments, and a score or rating the bureau calculates. "
    "Each bureau uses its own scale, so a score from one bureau cannot be compared with another bureau's number."),
  T("Fixing errors", "Business credit reports are not covered by the same federal dispute rules that cover consumer credit reports. Each business bureau has its own process for correcting information. "
    "Gather proof such as paid invoices or lien releases, contact the bureau through its correction process, and ask the supplier who reported the item to correct it at the source."),
  Q("Check what you learned",
    ("Can you compare a score from one business bureau with another bureau's score", ["Yes, they use the same scale", "*No, each uses its own scale", "Only for LLCs"]),
    ("Who else should you ask to fix a wrong item", ["*The supplier who reported it", "The Secretary of State", "Your bank"])),
])
# ------------------------------------------------------------------ personal credit
course("pc-report", "personal_credit", "Reading your credit report",
  "How to get your free reports and what each section means.", [
  T("Getting your reports free", "Equifax, Experian and TransUnion each keep a credit report on you. You can get free reports from all three every week at AnnualCreditReport.com, "
    "the site the Federal Trade Commission names, or by calling 1-877-322-8228. You do not need to pay anyone to see your report.\n\nSource: Federal Trade Commission, Free Credit Reports."),
  T("What is in a report", "A report lists your identifying information, your accounts and how you paid them, inquiries from companies that pulled your report, and accounts sent to collection. "
    "Most negative information can stay on a report for up to seven years, and bankruptcies for up to ten years. Read each account and mark anything you do not recognize or that is wrong.\n\n"
    "Source: Consumer Financial Protection Bureau, credit reports and scores."),
  Q("Check what you learned",
    ("Where can you get free credit reports every week", ["*AnnualCreditReport.com", "Any credit repair company", "Your bank only"]),
    ("How long can most negative information stay on a report", ["Two years", "*Up to seven years", "Forever"])),
])
course("pc-dispute", "personal_credit", "Disputing errors on your credit report",
  "Your rights under the Fair Credit Reporting Act and the steps to dispute an error yourself, free.", [
  T("Your rights", "The Fair Credit Reporting Act (15 U.S.C. 1681 and following) gives you the right to dispute information you believe is inaccurate or incomplete. "
    "Send your dispute in writing to the credit reporting company and also to the company that supplied the information, called the furnisher. Explain what is wrong, include copies of proof, and keep copies of everything. "
    "Generally they must investigate within 30 days.\n\nSource: Consumer Financial Protection Bureau and Federal Trade Commission, Disputing Errors on Your Credit Reports."),
  T("About credit repair companies", "You can dispute errors yourself for free. Under the federal Credit Repair Organizations Act (15 U.S.C. 1679 and following), a credit repair company cannot charge you before it has completed the services, "
    "cannot promise to remove accurate negative information, and must let you cancel within three business days. Texas also regulates these businesses under Chapter 393 of the Texas Finance Code.\n\n"
    "Source: Federal Trade Commission, Credit Repair: How to Help Yourself."),
  Q("Check what you learned",
    ("Who should receive your written dispute", ["Only the credit reporting company", "*The credit reporting company and the furnisher", "The FTC"]),
    ("Can a credit repair company charge you before it finishes the work", ["Yes", "*No", "Only in Texas"])),
])
course("pc-business-loans", "personal_credit", "How personal credit affects business loans",
  "Why lenders look at owners' personal credit and what you can do before you apply.", [
  T("Why it matters", "For a young or small business, the owners' personal credit is often part of the lender's decision, and owners are often asked to sign a personal guarantee. "
    "For SBA loans, owners of 20 percent or more generally must give a personal guarantee. A lender pulling your personal report for an application shows up as an inquiry."),
  T("Before you apply", "Pull your three reports and fix any errors first, since disputes can take about a month. Pay every account on time, and keep balances on credit cards low compared with their limits. "
    "Have short written explanations ready for any past problem, such as a medical bill or a period of lost income."),
  Q("Check what you learned",
    ("For SBA loans, which owners generally give a personal guarantee", ["Every employee", "*Owners of 20 percent or more", "Only the CEO"]),
    ("Why fix errors before applying", ["*Disputes can take about a month", "Lenders ignore errors", "It removes inquiries"])),
])
# ------------------------------------------------------------------ govcon
course("gov-sam", "govcon", "Registering in SAM.gov",
  "Getting a Unique Entity ID and an active registration to bid on federal work and apply for federal grants.", [
  T("What SAM.gov is", "SAM.gov is the federal government's System for Award Management. To bid on most federal contracts or apply for federal grants, a business registers there and receives a Unique Entity ID (UEI). "
    "Registering in SAM.gov is free. Be careful with outside companies that charge to register you.\n\nSource: SAM.gov, Entity Registration."),
  T("Keeping it active", "A SAM.gov registration must be renewed every 365 days. Put the renewal date on your calendar well ahead, because an expired registration can stop an award or a payment. "
    "Grants.gov also requires an active SAM.gov registration and UEI before you can apply for federal grants.\n\nSources: SAM.gov; Grants.gov, Applicant Registration."),
  Q("Check what you learned",
    ("How often must a SAM.gov registration be renewed", ["Every five years", "*Every 365 days", "Never"]),
    ("What does SAM.gov charge to register", ["*Nothing", "$300", "$50 a year"])),
])
course("gov-hub", "govcon", "Texas HUB certification",
  "Who qualifies as a Historically Underutilized Business in Texas and how certification works.", [
  T("Who qualifies", "Texas Government Code Chapter 2161 sets up the Historically Underutilized Business (HUB) program. A HUB has its principal place of business in Texas and is at least 51 percent owned by one or more economically disadvantaged persons "
    "who actively take part in its control, operation and management. The groups are Black Americans, Hispanic Americans, women, Asian Pacific Americans, Native Americans, and veterans with a service-connected disability of 20 percent or more.\n\n"
    "Source: Texas Comptroller of Public Accounts, HUB Certification; Texas Government Code 2161.001."),
  T("Applying", "HUB certification is free. You apply through the Comptroller's vendor registration. Review can take up to 90 days, and a certification is valid for up to four years. "
    "State agencies set HUB goals for their purchasing, so being certified can put your business in front of agency buyers."),
  Q("Check what you learned",
    ("What share must economically disadvantaged persons own", ["25 percent", "*At least 51 percent", "100 percent"]),
    ("How long is HUB certification valid", ["One year", "*Up to four years", "Ten years"])),
])
course("gov-solicitation", "govcon", "Reading a solicitation",
  "How to find the scope, dates, forms and evaluation rules in a bid before you decide to respond.", [
  T("Find the essentials first", "Before writing anything, find: the due date and time and how to submit, the scope of work or statement of work, any required forms and certifications, "
    "insurance and bonding requirements, the questions deadline and the named contact, and how responses are evaluated. Federal solicitations often use a standard layout where Section C describes the work, Section L gives instructions and Section M gives evaluation factors."),
  T("Go or no go", "Answer three questions: can we do all of this work, can we meet every requirement including insurance and bonding, and do we have time to write a complete response. "
    "Ask questions only through the named contact before the questions deadline. A response that misses one required form can be thrown out without being read."),
  Q("Check what you learned",
    ("In a federal solicitation, where are the evaluation factors usually found", ["Section C", "Section L", "*Section M"]),
    ("Who should you send questions to", ["*The contact named in the solicitation", "Any agency employee", "Your competitors"])),
])
# ------------------------------------------------------------------ grants
course("grant-find", "grants", "Finding grants you qualify for",
  "Where federal and private grants are listed and how to check eligibility before you spend time writing.", [
  T("Where to look", "Federal grant opportunities are listed on Grants.gov. State agencies, cities, community foundations and private foundations list their own. "
    "Most grants go to nonprofits, schools and government bodies; grants for for-profit small businesses are fewer, so read eligibility first."),
  T("Check eligibility first", "In each opportunity, read who is eligible, the deadline, the amount, whether a match is required, and what the money may be used for. "
    "If you are not clearly eligible, ask the program contact before you write. Federal applications need an active SAM.gov registration and UEI, which takes time to set up.\n\nSource: Grants.gov, Applicant Eligibility."),
  Q("Check what you learned",
    ("Where are federal grant opportunities listed", ["*Grants.gov", "SAM.gov only", "The Comptroller"]),
    ("What should you read before writing", ["*Who is eligible", "The reviewer's name", "Past winners' budgets"])),
])
course("grant-write", "grants", "Writing the narrative and budget",
  "How to answer the funder's questions in order and build a budget that matches the narrative.", [
  T("The narrative", "Use the funder's headings in the funder's order. For each, say what problem you address, who benefits, what you will do, when, and how you will measure results. "
    "Use real numbers you can back up. Reviewers score against the stated criteria, so make each criterion easy to find."),
  T("The budget", "Every cost in the budget should connect to an activity in the narrative, and every activity should have its cost. Show how you calculated each line, for example hours times rate. "
    "Follow the funder's rules on allowed costs, indirect costs and match. Have someone who did not write the narrative check that the numbers agree everywhere."),
  Q("Check what you learned",
    ("How should you organize the narrative", ["*Using the funder's headings in order", "By your own outline", "Shortest answers first"]),
    ("Every budget line should", ["*Connect to an activity in the narrative", "Be rounded to thousands", "Include a contingency"])),
])
# ------------------------------------------------------------------ sales and marketing
course("sales-referrals", "sales_marketing", "Getting referrals from your network",
  "How to tell members exactly who you want to meet and make referrals easy to give.", [
  T("Be specific", "People refer when they can picture the person you want. Say the type of customer, the situation they are in, and the words they might use. "
    "For example: a commercial property manager in Dallas County with roofs over fifteen years old. Specific asks get more referrals than asking for anyone who needs your service."),
  T("Make it easy and say thanks", "Give members a short line they can forward and a link to your page. When you get a referral, contact the person within a day and tell the member how it went. "
    "Send referrals back. On THE NET, use Referrals to record what you give and receive so both sides can follow up."),
  Q("Check what you learned",
    ("Which ask gets more referrals", ["Anyone who needs my service", "*A specific customer in a specific situation", "Anyone you know"]),
    ("When should you contact a referral", ["Next month", "*Within a day", "Only if they call first"])),
])
course("sales-followup", "sales_marketing", "Following up with leads",
  "A simple follow-up rhythm and what to say at each step.", [
  T("A simple rhythm", "Reply to a new lead the same day. If you do not hear back, follow up after two days, then after a week, then after two weeks. Each message should add something useful: an answer to their question, a short example, or a time to talk. "
    "Record each contact in your CRM so you know where every lead stands."),
  T("Knowing when to stop", "After four or five tries with no answer, send a short closing note saying you will not reach out again unless they want you to. Many people answer that note. "
    "Only send marketing texts and emails to people who agreed to receive them, and honor every request to stop."),
  Q("Check what you learned",
    ("When should you reply to a new lead", ["*The same day", "Within two weeks", "After they call twice"]),
    ("What should each follow-up add", ["*Something useful such as an answer or an example", "A bigger discount", "Nothing new"])),
])
# ------------------------------------------------------------------ social
course("social-story", "social", "Recording your 45-second story",
  "A short video that says who you serve, what you do and how to reach you.", [
  T("What to say", "Plan four parts. Who you are and your business name. Who you serve. One result you deliver, told as a short real example. How to reach you. "
    "Say it in plain words, as if to one person across a table. Practice until it fits in about 45 seconds."),
  T("Recording it", "Use a phone held sideways or upright as the platform needs, at eye level, facing a window for light, in a quiet room. Look at the lens, not the screen. "
    "Record several takes and keep the most natural one. Get written permission before showing customers, their homes or their logos."),
  Q("Check what you learned",
    ("What should the story end with", ["Your prices", "*How to reach you", "A list of services"]),
    ("Before showing a customer in your video you need", ["Nothing", "*Their written permission", "A paid license"])),
])
course("social-members", "social", "Posting for members' audiences",
  "How members put each other in front of their audiences, and how to do it well.", [
  T("Why it works", "On THE NET, members place each other on their own pages and channels. When a member shares your story with their followers, you reach people who already trust that member. "
    "Do the same for others; it is how the network grows for everyone."),
  T("Sharing well", "When you share a member, say in one sentence why you recommend them, tag them, and link to their page. Do not copy their content without permission. "
    "If you were paid or received something for the post, say so clearly in the post. Record each share on THE NET so it counts on the Share Scoreboard."),
  Q("Check what you learned",
    ("What should you add when sharing a member", ["*One sentence on why you recommend them", "Your own prices", "Nothing"]),
    ("If you were paid for a post you should", ["*Say so clearly in the post", "Keep it private", "Delete it later"])),
])
# ------------------------------------------------------------------ ai
course("ai-daily", "ai", "AI tools for daily business tasks",
  "Using AI assistants for drafts and summaries, and what not to put into them.", [
  T("Good uses", "AI assistants are useful for first drafts of emails and posts, summarizing long documents, turning notes into a checklist, and brainstorming options. "
    "Give clear instructions: who the reader is, the purpose, the length and the tone. Then edit the result in your own words."),
  T("Checking and protecting", "AI tools can state wrong facts confidently. Check every figure, date, law and name against the original source before you use it. "
    "Do not paste in customers' private information, passwords, or anything you are not allowed to share. Read the tool's terms to see how it uses what you enter."),
  Q("Check what you learned",
    ("What should you do with figures an AI gives you", ["Use them as is", "*Check them against the original source", "Round them"]),
    ("Which should you not paste into an AI tool", ["A blog idea", "*A customer's private information", "Your own draft"])),
])
# ------------------------------------------------------------------ accounting
course("acct-pl", "accounting", "Reading a profit and loss statement",
  "Revenue, cost of goods sold, gross profit, expenses and net income, line by line.", [
  T("The lines", "A profit and loss statement covers a period such as a month or a year. Revenue is what you earned from sales. Cost of goods sold is the direct cost of what you sold. "
    "Revenue minus cost of goods sold is gross profit. Operating expenses such as rent, payroll and marketing come next. What remains is net income, or a net loss."),
  T("Reading it for decisions", "Compare the same months across years and look at each line as a percent of revenue. Gross margin, gross profit divided by revenue, tells you whether your pricing covers your direct costs. "
    "Profit is not the same as cash in the bank; the next course covers cash flow."),
  Q("Check what you learned",
    ("Revenue minus cost of goods sold equals", ["Net income", "*Gross profit", "Cash flow"]),
    ("Is profit the same as cash in the bank", ["Yes", "*No", "Only for LLCs"])),
])
course("acct-cash", "accounting", "Cash flow basics",
  "Why a profitable business can run short of cash and how to see it coming.", [
  T("Profit versus cash", "Cash comes in when customers pay and goes out when you pay. If customers pay in 60 days but you pay suppliers and payroll now, you can run short even while profitable. "
    "Inventory, equipment purchases and loan payments also use cash without showing as expenses in the same way."),
  T("A simple forecast", "List the cash you expect in and out each week for the next 13 weeks. Start with the bank balance, add expected payments from customers, subtract payroll, rent, suppliers, taxes and loan payments. "
    "The lowest week shows how much cushion you need. Invoice promptly and follow up on late payments."),
  Q("Check what you learned",
    ("Can a profitable business run short of cash", ["*Yes, if customers pay later than costs are due", "No", "Only in December"]),
    ("A simple cash forecast covers about", ["One day", "*Thirteen weeks", "Ten years"])),
])
# ------------------------------------------------------------------ compliance
course("comp-records", "compliance", "Licenses, permits and records a Texas business keeps",
  "Where to look up the licenses for your work and which records to keep.", [
  T("Licenses and permits", "Licenses depend on your work and location. Texas state licenses are issued by many agencies, such as the Texas Department of Licensing and Regulation for many trades. "
    "Cities and counties issue their own permits, such as certificates of occupancy and health permits. Check with the state agency for your trade and with your city before you start work."),
  T("Records to keep", "Keep formation documents, assumed name certificates, licenses and permits with renewal dates, tax filings and the records behind them, payroll records, contracts, and insurance policies. "
    "Ask your CPA how long to keep each kind of record. Put every renewal date on one calendar."),
  Q("Check what you learned",
    ("Who issues local permits such as a certificate of occupancy", ["The IRS", "*Your city or county", "THE NET"]),
    ("What should every renewal date go on", ["*One calendar", "A sticky note", "Nowhere"])),
])
# ------------------------------------------------------------------ operations
course("ops-systems", "operations", "Writing down how your business runs",
  "Simple written steps for the jobs you repeat, so others can do them the same way.", [
  T("Start with repeated jobs", "List the jobs done every week, such as quoting, invoicing, scheduling and ordering. For each, write the steps in order as you do them, with who does it and what tools they use. "
    "Keep each one to a page."),
  T("Use and improve them", "Have someone else follow the steps while you watch, and fix what was unclear. Store them where the team can find them, review them when something goes wrong, and date each change."),
  Q("Check what you learned",
    ("Which jobs should you write down first", ["*The jobs you repeat every week", "Once-a-year tasks", "Only hiring"]),
    ("How do you test written steps", ["*Have someone else follow them while you watch", "Read them once", "Email them out"])),
])
# ------------------------------------------------------------------ personal finance
course("pf-budget", "personal_finance", "Household budget and emergency savings",
  "A plain monthly budget, an emergency fund, and keeping household and business money apart.", [
  T("A monthly budget", "Write down take-home income for the month. List fixed costs such as housing, utilities, insurance and loan payments, then variable costs such as food, gas and personal spending. "
    "Track what you actually spend for a month and compare. The goal is to know where money goes and decide on purpose."),
  T("Emergency savings", "An emergency fund is money set aside for surprises such as a car repair or a slow month in the business. Many people start with a small fixed amount from each paycheck into a separate savings account. "
    "Business owners with uneven income often keep a larger cushion. Keep household and business accounts separate so each is clear.\n\nSource: Consumer Financial Protection Bureau, emergency savings resources."),
  Q("Check what you learned",
    ("What is the goal of a budget", ["Spend nothing", "*Know where money goes and decide on purpose", "Pay more taxes"]),
    ("Why keep household and business money separate", ["*So each is clear", "Banks require it", "It earns interest"])),
])
course("pf-investing", "personal_finance", "Investing basics and checking a financial professional",
  "Stocks, bonds and funds in plain words, risk and fees, and how to check someone's background for free.", [
  T("The basics", "A stock is a share of ownership in a company. A bond is a loan to a company or government that pays interest. A mutual fund or exchange-traded fund holds many stocks or bonds in one investment. "
    "Investments can lose value, and higher possible returns usually come with higher risk. Fees reduce what you keep, so ask what every fee is.\n\nSource: U.S. Securities and Exchange Commission, Investor.gov."),
  T("Check before you trust", "Before you work with anyone who sells investments or gives investment advice, look them up for free. FINRA BrokerCheck shows brokers and their records. "
    "The SEC's Investment Adviser Public Disclosure site shows investment advisers. Investor.gov has a search that covers both. Be wary of anyone who promises high returns with little or no risk.\n\n"
    "Sources: Investor.gov, Check Out Your Investment Professional; FINRA, About BrokerCheck."),
  Q("Check what you learned",
    ("What is a bond", ["Ownership in a company", "*A loan that pays interest", "A savings account"]),
    ("Where can you check a broker's record for free", ["*FINRA BrokerCheck", "A social media page", "The seller's own website only"])),
])
# ------------------------------------------------------------------ education
course("edu-adults", "education", "Teaching adults what you know",
  "Planning a short workshop or course that adults finish and use.", [
  T("Plan from the result", "Start with what learners will be able to do at the end, in one sentence. Then list the few steps that get them there. Adults learn best when the lesson connects to a problem they have now, "
    "so open with a real example and give them something to try during the session."),
  T("Keep it practical", "Teach one idea at a time, show it, let them practice, then check. Use short videos or handouts they can keep. End each session with a question or short quiz so you know what landed. "
    "In the Academy, you can build this as modules with text, video links, documents, audio and quizzes."),
  Q("Check what you learned",
    ("Where should course planning start", ["*With what learners will be able to do at the end", "With the slides", "With the price"]),
    ("Why end with a question or quiz", ["*To know what learners understood", "To fill time", "It is required"])),
])
course("edu-youth", "education", "Working with children and youth",
  "Planning safe, effective sessions for young learners, with parents informed throughout.", [
  T("Safe from the start", "Common practice for any program that serves minors: get written permission from a parent or guardian, collect emergency contacts, and keep two adults present rather than one adult alone with a child. "
    "Meet in open, visible spaces. Schools, youth organizations and venues often require background checks and their own training; ask before you start. "
    "If you believe a child is being abused or neglected, Texas Family Code section 261.101 requires you to report it; the Texas Department of Family and Protective Services takes reports.\n\nSource: Texas Department of Family and Protective Services, Report Abuse; Texas Family Code 261.101."),
  T("Teaching young learners", "Keep activities short and active, give clear simple directions one step at a time, and use routines so children know what comes next. Praise effort specifically. "
    "Tell parents what you covered and what to practice at home. Do not post photos or names of children without a parent's written permission."),
  Q("Check what you learned",
    ("What should you have before working with a child", ["*Written permission from a parent or guardian", "Nothing", "The child's social media"]),
    ("Who takes reports of suspected child abuse in Texas", ["The Secretary of State", "*The Texas Department of Family and Protective Services", "THE NET"])),
])
# ------------------------------------------------------------------ personal development
course("pd-goals", "personal_development", "Setting goals and keeping habits",
  "Turning a big goal into weekly actions you can track.", [
  T("From goal to actions", "Write one goal for the next 90 days in a sentence that says what will be true and by when. Break it into the actions that produce it, then pick the few you will do each week. "
    "A goal you can measure is easier to keep than a general wish."),
  T("Keeping the habit", "Attach a new habit to something you already do every day, start smaller than you think you need, and track it where you can see it. Review each week what worked and adjust. "
    "Many people find it easier to keep going with a partner who checks in, such as a peer group on THE NET."),
  Q("Check what you learned",
    ("A useful goal says", ["*What will be true and by when", "Something general", "Only the reward"]),
    ("A good way to start a habit", ["*Attach it to something you already do daily", "Start as big as possible", "Never track it"])),
])
course("pd-time", "personal_development", "Time and energy for business owners",
  "Planning a week around your most important work.", [
  T("Plan the week", "At the start of each week, list the three results that matter most. Block time on your calendar for them before meetings fill it. Group small tasks such as email and calls into set times."),
  T("Protect your energy", "Notice the hours when you think most clearly and put your hardest work there. Take short breaks, keep regular sleep, and say no to requests that do not fit your three results. "
    "Review the week on Friday: what got done, what did not, and why."),
  Q("Check what you learned",
    ("What goes on the calendar first", ["*Time for your three most important results", "Meetings", "Email"]),
    ("When should you do your hardest work", ["*When you think most clearly", "Late at night", "Between meetings"])),
])
# ------------------------------------------------------------------ coaching
course("coach-basics", "coaching", "Coaching and mentoring business owners",
  "What coaching and mentoring are, how a session runs, and where coaching stops and licensed counseling begins.", [
  T("Coaching, mentoring and counseling", "A mentor shares experience and advice from having done the work. A coach helps a person set goals and find their own answers by asking questions and holding them to their commitments. "
    "Licensed counseling treats mental health conditions and is a licensed profession. In Texas, the Texas Behavioral Health Executive Council licenses professional counselors, and anyone can verify a license on its website. "
    "A coach who is not licensed should not diagnose or treat, and should refer a client to a licensed professional when the conversation calls for it.\n\nSource: Texas Behavioral Health Executive Council, Verify a License."),
  T("Running a session", "Agree in writing on goals, schedule, fees if any, and confidentiality and its limits. In each session: review last time's commitments, pick one topic, ask open questions, and end with the client stating their next steps. "
    "Keep short notes and keep them private."),
  Q("Check what you learned",
    ("Who licenses professional counselors in Texas", ["*The Texas Behavioral Health Executive Council", "THE NET", "The Secretary of State"]),
    ("What should a coach do when a client needs mental health treatment", ["Treat it anyway", "*Refer them to a licensed professional", "End the call"])),
])
course("coach-peer", "coaching", "Running a peer advisory session",
  "A simple format for a small group of owners to help each other with one problem at a time.", [
  T("The format", "Four to eight owners meet on a set schedule. One person presents a problem in five minutes. The group asks questions only, to understand. Then each person shares what they would consider, from their own experience. "
    "The presenter closes by saying what they will do and reports back next time."),
  T("Ground rules", "Agree on confidentiality, start and end on time, no selling to each other in the session, and one person speaks at a time. Rotate who facilitates. "
    "On THE NET, a room or group can hold the schedule, notes and commitments."),
  Q("Check what you learned",
    ("What does the group do right after the problem is presented", ["Gives advice", "*Asks questions to understand", "Votes"]),
    ("How does the presenter close", ["*By saying what they will do", "By paying the group", "By leaving"])),
])
# ------------------------------------------------------------------ wellbeing
course("well-stress", "wellbeing", "Stress, rest and burnout for business owners",
  "Noticing the signs of strain and simple habits that help, with where to get help.", [
  T("Noticing the signs", "Running a business brings long hours and pressure. Common signs of strain are trouble sleeping, short temper, losing interest in work you used to like, and feeling tired all the time. "
    "This lesson is general education, not diagnosis or treatment. If signs last or get worse, talk with a doctor or a licensed mental health professional."),
  T("Habits that help and where to get help", "Regular sleep, movement during the day, time away from work, and talking with people you trust help many people. Set a time when work stops each day. "
    "If you or someone you know is in crisis or thinking about suicide, call or text 988 to reach the 988 Suicide and Crisis Lifeline, available 24 hours a day. In an emergency, call 911.\n\n"
    "Source: Substance Abuse and Mental Health Services Administration, 988 Suicide and Crisis Lifeline."),
  Q("Check what you learned",
    ("What number reaches the 988 Suicide and Crisis Lifeline", ["411", "*988", "311"]),
    ("If signs of strain last or get worse you should", ["*Talk with a doctor or licensed professional", "Ignore them", "Work more hours"])),
])
course("well-family", "wellbeing", "Family and business: setting boundaries",
  "Keeping work from crowding out family, and working with family members in the business.", [
  T("Boundaries at home", "Decide together with your household when work happens and when it does not, and where work stays in the home. Tell customers your hours. "
    "Put family time on the calendar like any other commitment."),
  T("Working with family", "When family members work in the business, put roles, pay and decision rights in writing, the same as for anyone else. Keep business conversations to business time. "
    "For questions about ownership, inheritance or taxes, talk with a lawyer or CPA. For family conflict that is hard to resolve, a licensed family therapist can help."),
  Q("Check what you learned",
    ("When family works in the business, roles and pay should be", ["Unspoken", "*In writing", "Decided yearly by vote"]),
    ("Who can help with family conflict that is hard to resolve", ["*A licensed family therapist", "A supplier", "No one"])),
])

here = os.path.dirname(os.path.abspath(__file__))
root = os.path.abspath(os.path.join(here, '..', '..'))
data = json.dumps(C, ensure_ascii=False, indent=1)
open(os.path.join(here, 'academy-starters.json'), 'w').write(data + "\n")
assert '$J$' not in data and '?' not in data.replace('', '')
sql = f"""-- RR-179 THE NET starter courses for the Academy (Steven 19 December 2026). Presented by THE NET, free, published, education only.
-- Content is generated by scripts/academy/starters.py from official sources named in each lesson. Every association gets the courses once,
-- now and when a new association is created. A course loaded here is marked with starter_key so it is never loaded twice.
alter table courses add column starter_key text;
create unique index courses_starter_key on courses(association_id, starter_key) where starter_key is not null;

create or replace function app.academy_starter_content() returns jsonb language sql immutable as $f$ select $J${data}$J$::jsonb $f$;

create or replace function app.academy_load_starters(a uuid) returns int language plpgsql security definer set search_path = public as $f$
declare c jsonb; m jsonb; l jsonb; q jsonb; cid uuid; mid uuid; lid uuid; i int; j int; k int; n int := 0;
begin
  for c in select * from jsonb_array_elements(app.academy_starter_content()) loop
    if exists (select 1 from courses where association_id = a and starter_key = c->>'key') then continue; end if;
    insert into courses(association_id, title, summary, category, instructor_user_id, access, min_level, status, presented_by, starter_key, approved_at)
      values (a, c->>'title', c->>'summary', c->>'category', null, 'free', 1, 'published', 'network', c->>'key', now()) returning id into cid;
    i := 0;
    for m in select * from jsonb_array_elements(c->'modules') loop
      insert into course_modules(course_id, title, position) values (cid, m->>'title', i) returning id into mid; i := i + 1; j := 0;
      for l in select * from jsonb_array_elements(m->'lessons') loop
        insert into course_lessons(module_id, title, kind, body, position) values (mid, l->>'title', l->>'kind', l->>'body', j) returning id into lid; j := j + 1; k := 0;
        for q in select * from jsonb_array_elements(coalesce(l->'questions', '[]'::jsonb)) loop
          insert into quiz_questions(lesson_id, prompt, options, correct_index, position)
            values (lid, q->>'prompt', array(select jsonb_array_elements_text(q->'options')), (q->>'correctIndex')::int, k); k := k + 1;
        end loop;
      end loop;
    end loop;
    n := n + 1;
  end loop;
  return n;
end $f$;
revoke all on function app.academy_load_starters(uuid) from public;

create or replace function app.academy_starters_on_assoc() returns trigger language plpgsql security definer set search_path = public as $f$
begin perform app.academy_load_starters(new.id); return new; end $f$;
create trigger academy_starters after insert on associations for each row execute function app.academy_starters_on_assoc();

select app.academy_load_starters(id) from associations;
select app.grant_runtime();
revoke execute on function app.academy_load_starters(uuid) from thenet_app;
"""
open(os.path.join(root, 'packages/db/migrations/0141_academy_starters.up.sql'), 'w').write(sql)
open(os.path.join(root, 'packages/db/migrations/0141_academy_starters.down.sql'), 'w').write(
"""-- Removes only the loader. Starter courses stay as records; the office archives them if they are not wanted.
drop trigger if exists academy_starters on associations;
drop function if exists app.academy_starters_on_assoc();
drop function if exists app.academy_load_starters(uuid);
drop function if exists app.academy_starter_content();
drop index if exists courses_starter_key;
alter table courses drop column if exists starter_key;
""")
print(len(C), 'courses,', sum(len(m['lessons']) for c in C for m in c['modules']), 'lessons')
