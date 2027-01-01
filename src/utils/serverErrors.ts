// Refusals the staff can meet in daily work, in Arabic and French.
const BY_CODE: Record<string, string> = {
  STALE_RECORD: 'لم يُحفظ: غيّر شخص آخر هذه البيانات قبلك. أغلق النافذة وافتحها من جديد ثم أعد التعديل. / Non enregistré : quelqu’un a modifié cette fiche avant vous. Fermez-la, rouvrez-la, puis refaites la modification.',
  STALE_LIST: 'لم يُحفظ: قائمتك قديمة. حدّث الصفحة ثم أعد المحاولة. / Non enregistré : votre liste n’est plus à jour. Actualisez la page puis réessayez.',
  CONFLICT: 'لم يُحفظ: الخادم مشغول. أعد المحاولة. / Non enregistré : serveur occupé. Réessayez.',
  DELETION_LIMIT: 'بلغت الحد اليومي للحذف. اطلب من المدير العام. / Limite de suppressions du jour atteinte. Demandez au Super Admin.',
  LAST_RECORD: 'لا يمكن حذف آخر شركة توصيل. / Impossible de supprimer la dernière société de livraison.',
  DOCUMENT_LOCKED: 'هذا المستند صادر ولا يمكن تعديله. / Ce document est émis : il ne peut plus être modifié.',
  COUNTER_IN_USE: 'لا يمكن إنزال العداد تحت رقم مستعمل. / Le compteur ne peut pas descendre sous un numéro déjà utilisé.',
};
const FORBIDDEN = 'ليست لديك صلاحية لهذه العملية. / Vous n’avez pas l’autorisation pour cette action.';
const SIGNED_OUT = 'انتهت الجلسة. سجّل الدخول من جديد. / Session terminée. Reconnectez-vous.';

/** The message to show, or null when the server's own text should be used. */
export function serverErrorText(status: number, code?: string): string | null {
  if (code && BY_CODE[code]) return BY_CODE[code];
  if (status === 401) return SIGNED_OUT;
  if (status === 403) return FORBIDDEN;
  return null;
}
