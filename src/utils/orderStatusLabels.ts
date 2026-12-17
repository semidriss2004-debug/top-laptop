const LABELS: Record<string, { fr: string; ar: string }> = {
  new: { fr: 'Commande reçue', ar: 'طلب جديد' },
  confirmed: { fr: 'Confirmée', ar: 'مؤكدة' },
  preparing: { fr: 'En préparation', ar: 'قيد التجهيز' },
  ready_shipping: { fr: 'Prête pour expédition', ar: 'جاهزة للشحن' },
  shipped: { fr: 'Expédiée', ar: 'تم الشحن' },
  out_for_delivery: { fr: 'En cours de livraison', ar: 'قيد التوصيل' },
  delivered: { fr: 'Livrée', ar: 'تم التسليم' },
  cancelled: { fr: 'Annulée', ar: 'ملغاة' },
  returned: { fr: 'Retournée', ar: 'مسترجعة' },
};

/** Customer-facing name of an order status, in the page language. */
export function orderStatusLabel(status: string | undefined, language: string): string {
  if (!status) return '';
  const entry = LABELS[status];
  if (!entry) return status;
  return language === 'ar' ? entry.ar : entry.fr;
}
