# Financial logic

All amounts are `decimal.js` values, stored as `numeric` and transported as strings. Base currency for reporting is ILS. Each transaction keeps its original currency and the historical `fx_rate` (ILS per unit). Every ledger line stores both `amount` (transaction currency) and `amount_base` (ILS); a transaction's lines sum to exactly 0 in base currency (checked in TS and by a deferred database trigger).

Sign convention: debit positive. Asset balance = Σ lines; liabilities carry negative balances (owed = −balance).

## Posting rules

| Kind | Debit | Credit | Effect |
|---|---|---|---|
| expense | `expense` (category) | paying account | Consumption; on a credit card it raises the liability, not checking |
| income | receiving account | `income` (category) | |
| refund | receiving account | `expense` (category) | Reduces category spending |
| transfer | destination | source | Never income/expense. Card settlement = checking → card. Cross-currency uses `counter_amount` |
| balance_adjustment | account | `balance_adjustment` (or `opening_equity` at onboarding) | Transparent reconciliation; not income/expense |
| investment_buy | brokerage **holdings** (cost incl. fee) | funding account cash | Net worth unchanged; counted as investment contribution |
| investment_sell | destination cash (net proceeds) | holdings (avg cost) + `realized_gain` | Realized P&L, not ordinary income |
| dividend | destination cash | `dividend_income` | |
| investment_fee | `investment_fee` | account | |
| investment_opening | holdings | `opening_equity` | Pre-existing positions never touch checking |
| stock_split | — | — | Quantity × ratio, cost unchanged |
| draft (any) | — | — | No lines until the user confirms |

Sales use the **average-cost** method. Editing or deleting an earlier lot re-posts later sales of that security so realized P&L stays correct; a change that would make a position negative is rejected.

## Derived numbers

- **Account balance:** Σ cash-bucket lines (native currency); foreign-currency lines are carried at historical base value.
- **Net worth:** liquid + invested + restricted − liabilities. Brokerage = cash + holdings at market value (quotes × current FX); without a quote a holding is valued at cost and flagged.
- **Income / expenses / savings rate:** only nominal `income` / `expense` lines → transfers, settlements, investments and adjustments can never appear as spending.
- **Investment contributions:** transfers into brokerage accounts and buys funded from non-brokerage accounts.
- **Budgets:** monthly; projection = spent ÷ days elapsed × days in month (after day 10, non-essential categories); “approaching” at ≥ 85% or projected > 110%.
- **Recurring:** ≥ 3 charges in ≥ 3 months, ~monthly gaps, amounts within 20%; subscription by category or known merchants; price change > 3%.
- **Unusual:** > 3× the 6-month median for the category, > ₪200, excluding recurring merchants.
- **Month-end projection (labelled):** checking + expected remaining income − (avg daily spend of last 90 days × days left).
- **Portfolio total return:** unrealized + realized + dividends, over cost of current + sold positions. Deposits only move the “invested” line.

## Goals

- Required monthly: `PMT = (target − current·(1+i)^n) · i / ((1+i)^n − 1)` with monthly rate `i = (1+r)^(1/12) − 1`; linear when r = 0.
- Feasibility: on track (planned ≥ required), tight (≥ 85%), at risk, achieved, not funded.
- Allocation: available capacity (avg monthly net, last 3 full months) assigned by priority then date; shortfall and double-earmarked savings are reported as conflicts.
- Inflation adjustment (optional): target × (1+π)^(months/12).
- Simulator: monthly steps; salary grows and expenses inflate yearly; investments compound monthly; conservative = return −3pp, inflation +1pp, expenses +5%; optimistic = return +2pp, salary growth +1pp. All returns are hypothetical.

## Onboarding plan

Recommended savings rate 10–30% from the user's enjoy-vs-save preference (+3pp for self-described savers); emergency fund = 3 months of essential expenses (6 if income is variable/self-employed); discretionary budgets scaled proportionally to fit income − recommended savings; allocations: emergency fund gap (≤ half of capacity over ~12 months, unless the user has an emergency-fund goal) → goals by priority → long-term investing or flexible savings by risk tolerance.

## Tests

`tests/unit/*.test.ts` verify, among others: stock purchase keeps net worth and consumption unchanged; card settlement is not double counted; opening positions don't reduce checking; transfers are neither income nor spending; refunds; average-cost sales; overselling is rejected; splits; cross-currency transfers; reconciliation; decimal exactness; goal math round-trips; allocation conflicts; deterministic simulations; plan numbers.
