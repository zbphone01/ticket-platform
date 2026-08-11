export function getInvoiceLookupExecutionMode(method: "bank_flow" | "order") {
  return method === "order" ? "segmented" as const : "whole_task" as const;
}

export function getInvoiceLookupConsumerLockName(sharedHeavyLockName: string) {
  if (!/:heavy:v1$/.test(sharedHeavyLockName)) {
    throw new Error("数据库重任务锁名称无效，无法生成开票查找消费者锁");
  }
  return sharedHeavyLockName.replace(/:heavy:v1$/, ":invoice-lookup:v1");
}

export function getInvoiceOrderLookupConsumerLockName(sharedHeavyLockName: string) {
  if (!/:heavy:v1$/.test(sharedHeavyLockName)) {
    throw new Error("数据库重任务锁名称无效，无法生成订单查找消费者锁");
  }
  return sharedHeavyLockName.replace(/:heavy:v1$/, ":invoice-order-lookup:v1");
}

export function getInvoiceRefundLookupConsumerLockName(sharedHeavyLockName: string) {
  if (!/:heavy:v1$/.test(sharedHeavyLockName)) {
    throw new Error("数据库重任务锁名称无效，无法生成退款查找消费者锁");
  }
  return sharedHeavyLockName.replace(/:heavy:v1$/, ":invoice-refund-lookup:v1");
}
