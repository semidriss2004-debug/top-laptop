import type { Language } from '../types';

/**
 * The wording below is a draft written from what the site already says and does.
 * Until the shop owner confirms it, the pages open only by their address, carry a
 * "draft" notice, stay out of Google, and no menu links to them. Set this to true
 * after the owner has approved the text; that also adds the footer links.
 */
export const POLICIES_CONFIRMED: boolean = false;

export type PolicyId = 'retours' | 'conditions' | 'confidentialite';

interface PolicyText {
  title: string;
  description: string;
  sections: { heading: string; body: string[] }[];
}

export const POLICY_IDS: PolicyId[] = ['retours', 'conditions', 'confidentialite'];

export const POLICIES: Record<PolicyId, Record<Language, PolicyText>> = {
  retours: {
    ar: {
      title: 'سياسة الإرجاع والاستبدال',
      description: 'متى وكيف يمكن إرجاع منتج وصل متضررًا أو معيبًا.',
      sections: [
        {
          heading: 'متى يمكن الإرجاع',
          body: [
            'يمكنك طلب إرجاع المنتج إذا وصلك متضررًا أو معيبًا، بشرط إبلاغنا خلال 48 ساعة من الاستلام.',
          ],
        },
        {
          heading: 'كيف تطلب الإرجاع',
          body: [
            'اتصل بنا أو راسلنا عبر واتساب، واذكر رقم الطلبية، وأرسل صورًا أو فيديو قصيرًا يوضح المشكلة.',
            'احتفظ بالمنتج مع علبته وجميع ملحقاته إلى أن نتفق معك على طريقة الإرجاع.',
          ],
        },
        {
          heading: 'التكلفة',
          body: ['الإرجاع مجاني عندما يكون المنتج متضررًا أو معيبًا عند الاستلام.'],
        },
      ],
    },
    fr: {
      title: 'Retours et échanges',
      description: 'Quand et comment retourner un produit reçu endommagé ou défectueux.',
      sections: [
        {
          heading: 'Quand un retour est possible',
          body: [
            'Vous pouvez demander un retour si le produit arrive endommagé ou défectueux, à condition de nous prévenir dans les 48 heures suivant la réception.',
          ],
        },
        {
          heading: 'Comment demander un retour',
          body: [
            'Appelez-nous ou écrivez-nous sur WhatsApp avec le numéro de commande et des photos ou une courte vidéo du problème.',
            "Gardez le produit, sa boîte et tous ses accessoires jusqu'à ce que nous convenions ensemble du retour.",
          ],
        },
        {
          heading: 'Frais',
          body: ['Le retour est gratuit lorsque le produit est endommagé ou défectueux à la réception.'],
        },
      ],
    },
  },
  conditions: {
    ar: {
      title: 'شروط البيع',
      description: 'كيف يتم الطلب والتأكيد والتوصيل والدفع.',
      sections: [
        {
          heading: 'الطلب والتأكيد',
          body: ['ترسل طلبك من الموقع أو عبر واتساب، ثم نتصل بك لتأكيده قبل الإرسال.'],
        },
        {
          heading: 'الأسعار والدفع',
          body: [
            'الأسعار بالدينار الجزائري. يظهر سعر التوصيل والمجموع قبل إرسال الطلب.',
            'الدفع نقدًا عند الاستلام.',
          ],
        },
        {
          heading: 'التوصيل',
          body: [
            'نوصل إلى 69 ولاية، إلى المنزل أو إلى مكتب شركة التوصيل. السعر والمدة يتغيران حسب الولاية.',
          ],
        },
        {
          heading: 'الضمان',
          body: ['مدة الضمان مذكورة في صفحة كل منتج يشمله. إذا لم تكن مذكورة، اسألنا قبل الطلب.'],
        },
      ],
    },
    fr: {
      title: 'Conditions de vente',
      description: 'Commande, confirmation, livraison et paiement.',
      sections: [
        {
          heading: 'Commande et confirmation',
          body: [
            "Vous commandez sur le site ou par WhatsApp, puis nous vous appelons pour confirmer avant l'expédition.",
          ],
        },
        {
          heading: 'Prix et paiement',
          body: [
            "Les prix sont en dinars algériens. Les frais de livraison et le total s'affichent avant l'envoi de la commande.",
            'Le paiement se fait en espèces à la livraison.',
          ],
        },
        {
          heading: 'Livraison',
          body: [
            'Nous livrons dans les 69 wilayas, à domicile ou au bureau du transporteur. Le prix et le délai dépendent de la wilaya.',
          ],
        },
        {
          heading: 'Garantie',
          body: [
            "La durée de garantie figure sur la page de chaque produit couvert. Si elle n'y figure pas, demandez-la avant de commander.",
          ],
        },
      ],
    },
  },
  confidentialite: {
    ar: {
      title: 'سياسة الخصوصية',
      description: 'المعلومات التي نجمعها عند الطلب وكيف نستعملها.',
      sections: [
        {
          heading: 'المعلومات التي نطلبها',
          body: ['عند الطلب نسجل اسمك ورقم هاتفك وولايتك وبلديتك وعنوانك وتفاصيل الطلبية.'],
        },
        {
          heading: 'كيف نستعملها',
          body: [
            'نستعملها لتأكيد الطلبية وتوصيلها وتتبعها وخدمة ما بعد البيع.',
            'نعطي شركة التوصيل ما تحتاجه فقط لإيصال الطرد إليك.',
          ],
        },
        {
          heading: 'أدوات القياس',
          body: [
            'يستعمل الموقع أداة Meta Pixel لقياس إعلانات فيسبوك وإنستغرام. ترسل هذه الأداة إلى Meta الصفحات والمنتجات التي شاهدتها، وعند الطلب رقم الطلبية ومبلغها والولاية.',
            'يحفظ متصفحك أيضًا السلة واللغة المختارة على جهازك.',
          ],
        },
        {
          heading: 'حقوقك',
          body: ['يمكنك أن تطلب منا الاطلاع على معلوماتك أو تصحيحها أو حذفها عبر الهاتف أو واتساب.'],
        },
      ],
    },
    fr: {
      title: 'Politique de confidentialité',
      description: 'Les informations demandées à la commande et leur utilisation.',
      sections: [
        {
          heading: 'Informations demandées',
          body: [
            'À la commande, nous enregistrons votre nom, téléphone, wilaya, commune, adresse et le détail de la commande.',
          ],
        },
        {
          heading: 'Utilisation',
          body: [
            'Elles servent à confirmer, livrer et suivre la commande, et au service après-vente.',
            'Le transporteur reçoit uniquement ce dont il a besoin pour livrer le colis.',
          ],
        },
        {
          heading: 'Outils de mesure',
          body: [
            'Le site utilise Meta Pixel pour mesurer les publicités Facebook et Instagram. Cet outil transmet à Meta les pages et produits consultés et, lors d\'une commande, son numéro, son montant et la wilaya.',
            'Votre navigateur garde aussi le panier et la langue choisie sur votre appareil.',
          ],
        },
        {
          heading: 'Vos droits',
          body: [
            'Vous pouvez demander à consulter, corriger ou supprimer vos informations par téléphone ou WhatsApp.',
          ],
        },
      ],
    },
  },
};
