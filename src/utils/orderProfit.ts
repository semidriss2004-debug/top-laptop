/**
 * Profit on the products of an order. The delivery price goes to the delivery
 * company, so it is never counted as profit; computed from the stored amounts so
 * that orders saved before this rule are right too.
 */
export function orderProductProfit(order: {
  totalDZD?: unknown;
  deliveryFeeDZD?: unknown;
  totalPurchaseCostDZD?: unknown;
}): number {
  return (Number(order.totalDZD) || 0) - (Number(order.deliveryFeeDZD) || 0) - (Number(order.totalPurchaseCostDZD) || 0);
}
