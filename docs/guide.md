# User guide

[Deutsch](anleitung.md)

For everybody who accounts for grants in an association or a small organisation in Germany. Words in bold are written exactly like this in the app. You can look at everything in the [demo](https://openverwendungsnachweis.saas-killer.com/app/anmelden); the association in it is invented. Do not enter anything real there. How to install the app on a server is in [operations.md](operations.md) (German).

The app is for those who receive the money and account for it. It does not check proofs on behalf of a funder.

## The most important things first

- Your grant notice comes first. The app works with the rules you enter and compare with the letter. Whether a cost is covered is decided by the funder.
- There are three answers: **Within the recorded limit**, **Outside the recorded limit** and **Unclear**. "Unclear" means something is missing, and the app says what.
- A receipt never counts for more than was paid, even when several grants share it.

In the **Overview**, **Up now** shows what is waiting and **Your grants** shows where every project stands.

## 1. Setting up

Have the grant notice and the approved budget at hand.

1. Whoever opens the app first creates the organisation and the first account.
2. **Grants → Add a grant**: name, funder, **Approved amount**, **Date of the letter** and period. Leave empty what you do not know yet.
3. Do several funders pay for the same budget? Then it is one project with several funders. At **Does the money have a budget of its own?** choose the second answer. Every funder gets its own proof later.
4. Under **Rules**, answer the question about **VAT**: **With VAT**, **Without VAT** or **Different for each receipt**. No receipt counts before that.
5. **Enter the budget**: copy the rows from your spreadsheet into **Paste from a spreadsheet**, choose **Read the rows**, look through them, then **Save the budget**.
6. Compare the rules with the notice (next section).
7. **Settings → Security**: set up a second factor, most easily with **Add passkey**. It is not required but strongly recommended. Keep the recovery codes away from your phone.
8. **Settings → Accounts**: **Create account** brings others in. The link in the invitation is valid for seven days.

## 2. Rules of the notice

Every grant has eight rules: **Period**, **Going over a budget line**, **Hand in the proof**, **Interim proof**, **Spend a payout**, **Inventory list**, **Keep the papers** and **Form of the proof**.

1. Under **Letters**, enter the notice with **Add a letter**, best with the file.
2. **Fill from a template** enters the usual values. There are templates for the federal government, Brandenburg, North Rhine-Westphalia, Bavaria and Hesse. For all other funders you enter the values yourself.
3. Open each rule with **Compare** or **Enter**. Look it up in the notice, enter the **Place in the letter** and tick **I looked it up in the letter: that is what it says.**

Without this tick the rule is saved but not used. That is also true for values from a template. If an amendment arrives, enter it as a new letter and adjust the rule. **See earlier values** shows what applied before.

Where the templates come from and what they do not know: [regeln.md](regeln.md) (German).

## 3. Receipts and income

**Receipts → Enter a receipt**. What matters is the **Day of payment**: the day it was debited or paid in cash, not the day of the invoice.

- Splitting: with **Add a part** you share one receipt between several lines or grants, **in euros** or **in percent**. Under **Why this split?** you write the reason; it appears in the list of receipts later.
- Proving the payment: upload the bank statement or tick **Available on paper**. If there is none, the treasurer gives the reason; it then appears in the list of receipts.
- Got money back? Choose **Credit note or refund** and the receipt it belongs to. It is deducted.
- Staff costs: enter the amount paid. Do not upload payslips.
- Money from the funder: **Enter income**, with the funder that paid. From this the app works out by when it has to be spent.

If you already have a list, import it: **Import**, choose the file, **Look at the file**. It takes a table (CSV, XLSX, ODS), a bank statement (CAMT.053) and a DATEV batch of bookings. Nothing is saved until you choose **Take over**. After that, **Take the import back** helps as long as nobody has changed these receipts, for 90 days at most. More: [einlesen.md](einlesen.md) (German).

## 4. Open points

Here you find every receipt that does not count yet, with the reason and the next step.

| It says, for example | What you do |
|---|---|
| **The day of payment is missing** | **Enter the day**. It is on the bank statement. |
| **Not assigned to any line yet** | **Assign** it and choose the line in the budget. |
| **The period has not been compared with the letter yet** | **Compare the period**, see section 2. |
| "Paid on …, the period of … runs from … to …" | **Decide**: if in doubt, ask the funder. Write down why it counts all the same, or leave the receipt out. |
| "Maybe a duplicate of …" | **Compare**: leave the duplicate out, or write down why there are two. |
| **The proof of payment is missing** | **Prove the payment**. The receipt counts already, but the proof has to wait for it. |
| **Entered by an agent, not checked by anyone yet** | **Check the draft**, then **Checked, take it over**. |

Your reason appears in the proof later. If the project has several funders, it holds only for the one you give it for. **Leave the receipt out** deletes nothing: **Bring it back** returns it.

## 5. Where do we stand?

Under **Budget** you see for every line what is **Approved**, **Counted** and **Open**, and the **Rest**. Open a line and its receipts are there. The rest is **A calculation, not a promise**: not every rest is yours to keep.

If a line is above the budget, the app shows whether that is within the limit you entered. If the funder agreed to a change, add a **New version of the budget**.

## 6. Deadlines

**Deadlines** lists the proof, the interim proof, payouts and the end of retention, each with the rule behind it. If a fact is missing it says **Unclear** instead of a day. If something is due within the next 60 days, the **Monday mail** tells you, if you want it (**Settings → Grants**).

Enter **Project finished on** as soon as you are done. With many funders the time runs from that day if it is before the end of the period.

## 7. The proof of use

1. **Proof → Start a proof**, choose the type, **Create draft**. Figures and the list of receipts come from your receipts.
2. Settle the open points. Read the **Notices** and tick them.
3. Write the **Narrative report** and an explanation for every line above the budget. The app does not do this for you.
4. **Freeze**. From now on figures, texts and files do not change. As long as you have not handed anything in, **Back to draft** takes you back.
5. Download the PDF or XLSX, sign it and hand it in yourself. The app sends nothing to the funder. If the funder wants its own form, copy the numbers from **Figures to copy over**.
6. **Enter as handed in**, with day and way. The time for keeping the papers starts then. **Correct the day of filing** changes a wrong day.
7. When the funder writes back, **Enter the outcome of the check**. If something has to be redone, choose **Start a correction**: a new version is made and the old one stays.

## 8. Somebody wants to see the papers

Under **Papers** you find the **Inventory list**. **Put the ZIP together** packs proofs, letters and receipts; the file stays ready for seven days.

For an auditor, create an account with the role Prüfung. At the grant, under **Who sees this**, choose **Give access** and a **Last day**.

The app shows the names of the roles in German.

| Role | Sees | May |
|---|---|---|
| Vorstand (board) | everything, the audit log too | everything, settings and accounts too |
| Kassenführung (treasurer) | all grants, persons, documents | edit, but no settings |
| Projektleitung (project lead) | only assigned grants, no single salaries | enter receipts there |
| Prüfung (audit) | only assigned grants, until the last day | change nothing |

## 9. Keeping, deleting, taking along

**Keeping the papers** names the day until which the papers stay and where it comes from. If a fact is missing, everything stays. **Delete the project for good** works only after that day.

Under **Settings → Full export** choose **Create full export**. You get all data and files as a ZIP. What is in it: [export-schema.md](export-schema.md#english).

## 10. With an AI assistant

You can connect Claude or another assistant: [agents.md](agents.md#english). At first **Sums and rules only** applies. Under **Settings → Grants** the board can choose **Nothing** or **Everything with names as well**. With the last one, names and receipts go to the provider of the assistant; settle that first. The most it can enter is drafts and tasks. It never sees files or salaries.

## 11. When the app says no

| Message | What it means | What helps |
|---|---|---|
| "More is allocated than the receipt holds." | The parts together are larger than the payment. | Make the split smaller. Parts in other grants count too. |
| "This is part of a frozen proof." | The receipt belongs to a finished proof. | **Back to draft**, or **Start a correction** once it is handed in. |
| "There are still open points." | The proof is not finished yet. | Work through the list below it. |
| "The file is too large." | An import takes 5 MB, 5,000 rows and 60 columns. | Split the file, for example by month. |
| "This spreadsheet cannot be opened." | It has a password or the old XLS format. | Save it without a password as XLSX or ODS. |
| "The file does not add up." | Opening balance and bookings do not give the closing balance. | Download the statement from the bank again. |
| "The file holds several accounts." | The app reads one account per file. | Download each account on its own. |
| "The preview no longer holds." | Somebody has changed something meanwhile. | Look through the rows again. |
| "This import can no longer be taken back." | The rows of the file are deleted after 90 days. | Change or delete the receipts one by one. |
| "The papers still have to stay." | A proof is missing, or the time for keeping is running. | Wait. |
| "This project is under a legal hold." | Somebody has put a hold on a person or file. | Lift the hold there once the reason is gone. |
| "This is locked in the demo." | Uploads, importing your own files and accounts are off there. | You need your own installation for this. |

Files for receipts and letters may have 20 MB at most. After five wrong passwords, sign-in is locked for one minute, then twice as long each time, one hour at most. It only says that e-mail or password are wrong.

## 12. The words of the app

| Word | Meaning | German | In API and MCP |
|---|---|---|---|
| Project | What the money is for. Has one budget | Vorhaben | `getProjects` |
| Grant | The money of one funder for a project | Förderung | `fundings` |
| Grant notice, letter | The letter with the amount and the conditions | Bescheid, Schreiben | `getFundingsIdLetters` |
| Budget line | One row of the approved budget | Position | `lineId` |
| Period | From when to when expenses count ("Bewilligungszeitraum" in the notice) | Zeitraum | `getFundingsIdConditions` |
| Counted, open | Is part of the total; something is still missing | gezählt, offen | `getPoints` |
| Shift | One line costs more, others less | Verschiebung | `shifts` |
| Payout | Money the funder has transferred | Auszahlung | `getFundingsIdPayouts` |
| Proof of use | Accounts and report at the end | Verwendungsnachweis | `getFundingsIdProofs` |
| Interim proof | The same for one calendar year | Zwischennachweis | `getProofsId` |
| Narrative report | Your text: what you did and achieved | Sachbericht | |

## 13. What the app does not do

- No EU programmes, lump sums, building projects, institutional funding, and no passing on of money to others.
- It does not calculate interest and does not fill in forms of the authorities.
- It files nothing in portals. You hand in the proof yourself.
- It does not search for grants and does not write applications.
- It is neither bookkeeping nor legal advice.
- The proof itself is in German, even if you use the app in English.

## Privacy

Receipts carry names, and staff costs carry salaries. Upload only what the proof needs. A template for your record of processing activities: [verarbeitungsverzeichnis.md](verarbeitungsverzeichnis.md) (German).

## Something missing or unclear?

Use **Feedback** in the app if your installation has the button, or open an [issue](https://github.com/krautdawg/openverwendungsnachweis/issues/new/choose). Do not attach real receipts, notices or salary data.
