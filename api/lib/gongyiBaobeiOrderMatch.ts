import type { Connection, RowDataPacket } from "mysql2/promise";
import { lookupGongyiParents, type InvoiceOrderLookupRow } from "./invoiceOrderLookup";
import { formatInvoiceOrderPlatformProject } from "./invoiceOrderRemarks";
import { runWithCrossAppDbHeavyLock } from "./crossAppDbHeavyLock";

type Line = { main: string; child: string; amount: string; reason: string | null; lineNo: number };

export async function loadGongyiLines(connection: Connection, requestId: number) {
  const [rows] = await connection.query<Array<RowDataPacket & Line>>(
    `SELECT line_no AS lineNo, main_no AS main, child_no AS child, amount, lookup_reason AS reason
     FROM gongyi_baobei_order_lines WHERE request_id = ? ORDER BY line_no`, [requestId],
  );
  return rows;
}

export async function matchGongyiLines(connection: Connection, lines: Line[], rules: number[]) {

  const mains = [...new Set(lines.map(line => line.main))];
  const reasons = new Map<number, string>();
  const children = new Map<string, InvoiceOrderLookupRow[]>();
  const byTable = new Map<string, Map<number, InvoiceOrderLookupRow>>();
  const parents = await lookupGongyiParents(connection, mains, rules);
  for (const orders of parents.values()) {
    if (orders.length !== 1) continue;
    const parent = orders[0];
    if (parent.operationStatus !== "split_replaced" || !parent.splitChildCount || parent.splitChildCount !== parent.splitRecognizedChildCount) continue;
    const group = byTable.get(parent.sourceTable) ?? new Map<number, InvoiceOrderLookupRow>();
    group.set(Number(parent.id), parent);
    byTable.set(parent.sourceTable, group);
  }
  for (const [table, group] of byTable) {
    if (table !== "bill_details" && !/^bill_details_archive_\d{6}$/.test(table)) throw new Error("订单来源表异常");
    const ids = [...group.keys()];
    for (let start = 0; start < ids.length; start += 200) {
      const [rows] = await runWithCrossAppDbHeavyLock("gongyi-split-lookup", () => connection.query<RowDataPacket[]>(
        `SELECT c.id, c.split_source_detail_id AS parentId, c.total_amount AS totalAmount,
                c.refund_amount_snapshot AS refundAmount, c.match_result_id AS matchResultId,
                c.operation_status AS operationStatus, c.lifecycle_status AS lifecycleStatus,
                c.description, c.rule_item_id AS ruleItemId, c.raw_data AS rawData, f.order_no_field AS orderField,
                r.platform_project_display_name AS projectDisplayName, r.platform_project_name AS projectName,
                r.income_project AS incomeProject, claim.status AS parentClaim
         FROM ${table} c JOIN detail_split_files f ON f.id = c.detail_split_file_id
         LEFT JOIN match_results r ON r.id = c.match_result_id
         LEFT JOIN invoice_order_claims claim ON claim.source_type = 'recognition_order' AND claim.bill_detail_id = c.split_source_detail_id
         WHERE c.split_source_detail_id IN (?)`, [ids.slice(start, start + 200)],
      ));
      for (const row of rows) {
        const parent = group.get(Number(row.parentId))!;
        const raw = typeof row.rawData === "string" ? JSON.parse(row.rawData) : row.rawData;
        const childNo = String(raw?.[row.orderField] ?? raw?.__normalizedOrderNo ?? "").trim();
        const key = JSON.stringify([parent.id, childNo.replace(/\s+/g, "").toUpperCase()]);
        const matches = children.get(key) ?? [];
        matches.push({ ...parent, id: row.id, billNo: childNo, description: row.description, ruleItemId: row.ruleItemId,
          totalAmount: row.totalAmount, refundAmount: row.refundAmount, matchResultId: row.matchResultId,
          operationStatus: row.operationStatus, lifecycleStatus: row.lifecycleStatus, parentClaim: row.parentClaim,
          recognitionProjectNames: [formatInvoiceOrderPlatformProject(row.projectDisplayName || row.projectName || row.incomeProject)].filter(Boolean),
          hasClaimedChild: false, splitChildCount: 0, splitRecognizedChildCount: 0,
          identifiers: [{ type: "order_no", fieldName: "子订单号", value: childNo }] });
        children.set(key, matches);
      }
    }
  }
  const matches = lines.map(line => {
    const hits = parents.get(line.main) ?? [];
    const split = line.main !== line.child;
    const parent = hits[0];
    let reason: string | undefined;
    let orders: InvoiceOrderLookupRow[] = [];
    if (!parent) reason = split ? "无匹配主订单" : "无匹配订单";
    else if (hits.length > 1) reason = "匹配到多条主订单";
    else if (!split) {
      orders = [parent];
      if (parent.operationStatus === "split_replaced") reason = "匹配订单为拆分订单";
      else if (!Number(parent.matchResultId)) reason = "订单未认账";
    } else if ((parent.operationStatus === "split_replaced" && (!parent.splitChildCount || parent.splitChildCount !== parent.splitRecognizedChildCount))
      || (parent.operationStatus !== "split_replaced" && !Number(parent.matchResultId))) {
      reason = "主订单未认账";
    } else {
      const kids = children.get(JSON.stringify([parent.id, line.child.replace(/\s+/g, "").toUpperCase()])) ?? [];
      if (kids.length !== 1) reason = kids.length ? "匹配到多条子订单" : "无匹配子订单";
      else {
        orders = kids;
        if (kids[0].parentClaim) reason = "主订单已被占用或已开票";
      }
    }
    if (!reason && orders.length && String(orders[0].totalAmount) !== line.amount) reason = split ? "子订单金额不一致" : "订单金额不一致";
    if (reason) reasons.set(line.lineNo, reason);
    return { input: line.child, orderCount: orders.length, orders };
  });
  return { matches, reasons };
}
