# Rwanda finance activation

## Before publishing

The company policy starts inactive. Existing orders and historical creator earnings are not rewritten.
New proposals divide distributable earnings into SIGA 30%, BESOFT 30%, and Creator Fund 40%.
This is a share of utility commissions, RRA agent earnings, or other-service net earnings,
not 40% of gross sales. No additional 2% sales contribution is added.
Historical active policies, frozen transactions and previously earned rewards remain unchanged.
Company transfers debit the reviewed SIGA funding phone and credit separate beneficiaries.
They are not withdrawals from BeSoft's merchant balance.

Publish uses the managed development-to-production schema comparison.
Do not overwrite production data with development data.
Do not add schema-push commands to a production build or application startup.

## Audit protection

Replit's managed schema publishing does not copy custom PostgreSQL functions or triggers.
After publishing the tables, the database owner must install the audit protection definition
from `lib/db/src/schema/company-finance-audit.sql` in the production database SQL console.
The application checks this protection before audit insertion and refuses payment-setting
activation or company transfers when it is missing. It never installs production DDL itself.

## Owner approval

Open QTONE Administration → Earnings → Payment & commission settings.
Review all destination accounts, rates, supplier-product mappings and RRA bands.
Request the email code and enter it before its expiry.
The code authorizes only that frozen proposal and cannot be reused.
An email notification and encrypted before/after audit follow successful activation.

## Real settlement verification

Do not create fictional earnings or fake cash-out requests.
A real creator must submit a genuine eligible RWF cash-out.
The administrator reviews the exact batch (up to twenty credits), funding phone and total.
The funding-phone owner approves the mobile-money prompt.
Only individually verified credits become paid; unknown outcomes retain reservations.
Status checks never send another debit. Fees must be zero.

For utility/RRA testing, obtain fresh consent for the exact real service, recipient and
total charge first. Confirm collection, real supplier delivery, ledger allocations,
separate company entitlements and recipient credit references.
Without those owner actions, real-payment verification is incomplete.
