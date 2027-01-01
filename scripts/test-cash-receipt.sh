#!/bin/bash
set -euo pipefail
{
 sed '/0114_family_alerts.sql/,$d' tests/family-alerts.sql
 cat database/reference-compat/0114_family_alerts.sql
 echo
 sed '/^-- SCENARIO/,$d' tests/cash-receipt-alert.sql
 for fn in finance_student_outstanding finance_record_payment; do
   sed -n "/^CREATE OR REPLACE FUNCTION public.$fn(/,/^.*[$]function[$];/p" database/reference-compat/0049a_operational_finance_reference.sql
 done
 for pass in 1 2; do cat database/reference-compat/cash_receipt_alert.sql; done
 sed '1,/^-- SCENARIO/d' tests/cash-receipt-alert.sql
} | sudo -u postgres psql -X -v ON_ERROR_STOP=1
