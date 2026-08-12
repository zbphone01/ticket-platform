export const PUBLIC_PLATFORM_SUMMARY_SQL = `WITH project_platform_map AS (
  SELECT project.code AS projectCode, MIN(project.platform_id) AS platformId
  FROM projects project
  INNER JOIN fundraising_platforms platform
    ON platform.platform_id = project.platform_id
  WHERE project.level = 3
  GROUP BY project.code
  HAVING COUNT(DISTINCT project.platform_id) = 1
), income_by_platform AS (
  SELECT
    project_map.platformId,
    COUNT(*) AS resultCount,
    COALESCE(SUM(CAST(result.split_amount AS DECIMAL(18,2))), 0.00) AS incomeAmount
  FROM match_results result
  INNER JOIN project_platform_map project_map
    ON project_map.projectCode = SUBSTRING_INDEX(
      SUBSTRING_INDEX(
        COALESCE(
          NULLIF(TRIM(result.platform_project_display_name), ''),
          NULLIF(TRIM(result.platform_project_name), '')
        ),
        ' / ', -1
      ),
      '_', 1
    )
  WHERE result.entry_time >= ?
    AND result.entry_time < ?
    AND (
      (result.income_type = '捐赠收入' AND result.donation_source = '互联网募捐平台')
      OR result.income_type = '订单退款'
    )
  GROUP BY project_map.platformId
), invoice_by_platform AS (
  SELECT
    allocation.platform_id AS platformId,
    COALESCE(SUM(CAST(allocation.invoiced_amount AS DECIMAL(18,2))), 0.00) AS invoicedAmount,
    COUNT(DISTINCT allocation.request_id) AS invoicedCount
  FROM invoice_platform_allocations allocation
  INNER JOIN invoice_requests request ON request.id = allocation.request_id
  WHERE request.status = 'invoice_success'
    AND request.invoiced_at >= ?
    AND request.invoiced_at < ?
  GROUP BY allocation.platform_id
)
SELECT
  platform.platform_id AS platformId,
  platform.name,
  COALESCE(income.incomeAmount, 0.00) AS incomeAmount,
  COALESCE(income.resultCount, 0) AS resultCount,
  COALESCE(invoice.invoicedAmount, 0.00) AS invoicedAmount,
  COALESCE(invoice.invoicedCount, 0) AS invoicedCount
FROM fundraising_platforms platform
LEFT JOIN income_by_platform income ON income.platformId = platform.platform_id
LEFT JOIN invoice_by_platform invoice ON invoice.platformId = platform.platform_id
ORDER BY platform.platform_id`;

export const PUBLIC_PLATFORM_UNMAPPED_INCOME_SQL = `WITH project_platform_map AS (
  SELECT project.code AS projectCode, MIN(project.platform_id) AS platformId
  FROM projects project
  INNER JOIN fundraising_platforms platform
    ON platform.platform_id = project.platform_id
  WHERE project.level = 3
  GROUP BY project.code
  HAVING COUNT(DISTINCT project.platform_id) = 1
)
SELECT
  COUNT(*) AS resultCount,
  COALESCE(SUM(CAST(result.split_amount AS DECIMAL(18,2))), 0.00) AS incomeAmount
FROM match_results result
LEFT JOIN project_platform_map project_map
  ON project_map.projectCode = SUBSTRING_INDEX(
    SUBSTRING_INDEX(
      COALESCE(
        NULLIF(TRIM(result.platform_project_display_name), ''),
        NULLIF(TRIM(result.platform_project_name), '')
      ),
      ' / ', -1
    ),
    '_', 1
  )
WHERE result.entry_time >= ?
  AND result.entry_time < ?
  AND (
    (result.income_type = '捐赠收入' AND result.donation_source = '互联网募捐平台')
    OR result.income_type = '订单退款'
  )
  AND project_map.platformId IS NULL`;

export const PUBLIC_PLATFORM_TOTAL_INVOICE_COUNT_SQL = `SELECT COUNT(DISTINCT allocation.request_id) AS invoicedCount
FROM invoice_platform_allocations allocation
INNER JOIN invoice_requests request ON request.id = allocation.request_id
WHERE request.status = 'invoice_success'
  AND request.invoiced_at >= ?
  AND request.invoiced_at < ?`;
