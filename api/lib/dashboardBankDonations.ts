export const BANK_DONATION_SUMMARY_SQL = `WITH configured_banks AS (
  SELECT TRIM(account.bank_name) AS bankName
  FROM bank_accounts account
  WHERE NULLIF(TRIM(account.bank_name), '') IS NOT NULL
  GROUP BY TRIM(account.bank_name)
), income_by_bank AS (
  SELECT
    COALESCE(NULLIF(TRIM(account.bank_name), ''), fallback_bank.bankName) AS bankName,
    COUNT(*) AS resultCount,
    COALESCE(SUM(CAST(result.split_amount AS DECIMAL(18,2))), 0.00) AS incomeAmount
  FROM match_results result
  LEFT JOIN bank_flows flow ON flow.id = result.bank_flow_id
  LEFT JOIN bank_accounts account ON account.id = flow.bank_account_id
  LEFT JOIN configured_banks fallback_bank
    ON fallback_bank.bankName = TRIM(flow.bank_name)
  WHERE result.entry_time >= ?
    AND result.entry_time < ?
    AND result.income_type = '捐赠收入'
    AND result.donation_source = '银行直捐'
  GROUP BY COALESCE(NULLIF(TRIM(account.bank_name), ''), fallback_bank.bankName)
), invoice_by_bank AS (
  SELECT
    COALESCE(NULLIF(TRIM(account.bank_name), ''), fallback_bank.bankName) AS bankName,
    COALESCE(SUM(CAST(allocation.invoiced_amount AS DECIMAL(18,2))), 0.00) AS invoicedAmount,
    COUNT(DISTINCT allocation.request_id) AS invoicedCount
  FROM invoice_flow_allocations allocation
  INNER JOIN invoice_requests request ON request.id = allocation.request_id
  LEFT JOIN bank_flows flow ON flow.id = allocation.bank_flow_id
  LEFT JOIN bank_accounts account ON account.id = flow.bank_account_id
  LEFT JOIN configured_banks fallback_bank
    ON fallback_bank.bankName = TRIM(flow.bank_name)
  WHERE allocation.status = 'invoiced'
    AND request.status = 'invoice_success'
    AND request.invoice_method = 'bank_flow'
    AND request.invoiced_at >= ?
    AND request.invoiced_at < ?
  GROUP BY COALESCE(NULLIF(TRIM(account.bank_name), ''), fallback_bank.bankName)
)
SELECT
  bank.bankName,
  COALESCE(income.incomeAmount, 0.00) AS incomeAmount,
  COALESCE(income.resultCount, 0) AS resultCount,
  COALESCE(invoice.invoicedAmount, 0.00) AS invoicedAmount,
  COALESCE(invoice.invoicedCount, 0) AS invoicedCount
FROM configured_banks bank
LEFT JOIN income_by_bank income ON income.bankName = bank.bankName
LEFT JOIN invoice_by_bank invoice ON invoice.bankName = bank.bankName
ORDER BY bank.bankName`;

export const BANK_DONATION_UNMAPPED_SQL = `WITH configured_banks AS (
  SELECT TRIM(account.bank_name) AS bankName
  FROM bank_accounts account
  WHERE NULLIF(TRIM(account.bank_name), '') IS NOT NULL
  GROUP BY TRIM(account.bank_name)
), unmapped_income AS (
  SELECT
    COUNT(*) AS resultCount,
    COALESCE(SUM(CAST(result.split_amount AS DECIMAL(18,2))), 0.00) AS incomeAmount
  FROM match_results result
  LEFT JOIN bank_flows flow ON flow.id = result.bank_flow_id
  LEFT JOIN bank_accounts account ON account.id = flow.bank_account_id
  LEFT JOIN configured_banks fallback_bank
    ON fallback_bank.bankName = TRIM(flow.bank_name)
  WHERE result.entry_time >= ?
    AND result.entry_time < ?
    AND result.income_type = '捐赠收入'
    AND result.donation_source = '银行直捐'
    AND COALESCE(NULLIF(TRIM(account.bank_name), ''), fallback_bank.bankName) IS NULL
), unmapped_invoice AS (
  SELECT
    COUNT(DISTINCT allocation.request_id) AS invoicedCount,
    COALESCE(SUM(CAST(allocation.invoiced_amount AS DECIMAL(18,2))), 0.00) AS invoicedAmount
  FROM invoice_flow_allocations allocation
  INNER JOIN invoice_requests request ON request.id = allocation.request_id
  LEFT JOIN bank_flows flow ON flow.id = allocation.bank_flow_id
  LEFT JOIN bank_accounts account ON account.id = flow.bank_account_id
  LEFT JOIN configured_banks fallback_bank
    ON fallback_bank.bankName = TRIM(flow.bank_name)
  WHERE allocation.status = 'invoiced'
    AND request.status = 'invoice_success'
    AND request.invoice_method = 'bank_flow'
    AND request.invoiced_at >= ?
    AND request.invoiced_at < ?
    AND COALESCE(NULLIF(TRIM(account.bank_name), ''), fallback_bank.bankName) IS NULL
)
SELECT
  income.resultCount AS incomeResultCount,
  income.incomeAmount,
  invoice.invoicedCount,
  invoice.invoicedAmount
FROM unmapped_income income
CROSS JOIN unmapped_invoice invoice`;
