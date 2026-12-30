import { Wilaya } from '../types';

// Numbers and communes of wilayas 59 to 69: law 26-06 of 4 April 2026 (Journal officiel n° 25).
export const INITIAL_69_WILAYAS: Wilaya[] = [
  {
    code: 1,
    nameFr: '01 - Adrar',
    nameAr: '01 - أدرار',
    isActive: true,
    communes: [
      { id: '1-1', nameFr: 'Adrar Centre', nameAr: 'أدرار المركز' },
      { id: '1-2', nameFr: 'Reggane', nameAr: 'رقان' },
      { id: '1-3', nameFr: 'Aoulef', nameAr: 'أولف' },
      { id: '1-4', nameFr: 'Tsabit', nameAr: 'تسابيت' },
      { id: '1-5', nameFr: 'Zaouiet Kounta', nameAr: 'زاوية كنتة' }
    ]
  },
  {
    code: 2,
    nameFr: '02 - Chlef',
    nameAr: '02 - الشلف',
    isActive: true,
    communes: [
      { id: '2-1', nameFr: 'Chlef', nameAr: 'الشلف' },
      { id: '2-2', nameFr: 'Ténès', nameAr: 'تنس' },
      { id: '2-3', nameFr: 'Boukadir', nameAr: 'بوقادير' },
      { id: '2-4', nameFr: 'Oued Fodda', nameAr: 'وادي الفضة' },
      { id: '2-5', nameFr: 'El Karimia', nameAr: 'الكريمية' }
    ]
  },
  {
    code: 3,
    nameFr: '03 - Laghouat',
    nameAr: '03 - الأغواط',
    isActive: true,
    communes: [
      { id: '3-1', nameFr: 'Laghouat', nameAr: 'الأغواط' },
      { id: '3-2', nameFr: 'Hassi R\'Mel', nameAr: 'حاسي الرمل' },
      { id: '3-3', nameFr: 'Ksar El Hirane', nameAr: 'قصر الحيران' },
      { id: '3-4', nameFr: 'Sidi Makhlouf', nameAr: 'سيدي مخلوف' }
    ]
  },
  {
    code: 4,
    nameFr: '04 - Oum El Bouaghi',
    nameAr: '04 - أم البواقي',
    isActive: true,
    communes: [
      { id: '4-1', nameFr: 'Oum El Bouaghi', nameAr: 'أم البواقي' },
      { id: '4-2', nameFr: 'Aïn Beïda', nameAr: 'عين البيضاء' },
      { id: '4-3', nameFr: 'Aïn M\'lila', nameAr: 'عين مليلة' },
      { id: '4-4', nameFr: 'Meskiana', nameAr: 'مسكيانة' }
    ]
  },
  {
    code: 5,
    nameFr: '05 - Batna',
    nameAr: '05 - باتنة',
    isActive: true,
    communes: [
      { id: '5-1', nameFr: 'Batna', nameAr: 'باتنة' },
      { id: '5-2', nameFr: 'Aïn Touta', nameAr: 'عين التوتة' },
      { id: '5-3', nameFr: 'Merouana', nameAr: 'مروانة' },
      { id: '5-4', nameFr: 'N\'Gaous', nameAr: 'نقاوس' },
      { id: '5-5', nameFr: 'Arris', nameAr: 'أريس' }
    ]
  },
  {
    code: 6,
    nameFr: '06 - Béjaïa',
    nameAr: '06 - بجاية',
    isActive: true,
    communes: [
      { id: '6-1', nameFr: 'Béjaïa', nameAr: 'بجاية' },
      { id: '6-2', nameFr: 'Amizour', nameAr: 'أميزور' },
      { id: '6-3', nameFr: 'Akbou', nameAr: 'أقبو' },
      { id: '6-4', nameFr: 'El Kseur', nameAr: 'القصر' },
      { id: '6-5', nameFr: 'Kherrata', nameAr: 'خراطة' }
    ]
  },
  {
    code: 7,
    nameFr: '07 - Biskra',
    nameAr: '07 - بسكرة',
    isActive: true,
    communes: [
      { id: '7-1', nameFr: 'Biskra', nameAr: 'بسكرة' },
      { id: '7-2', nameFr: 'Tolga', nameAr: 'طولقة' },
      { id: '7-3', nameFr: 'Sidi Okba', nameAr: 'سيدي عقبة' }
    ]
  },
  {
    code: 8,
    nameFr: '08 - Béchar',
    nameAr: '08 - بشار',
    isActive: true,
    communes: [
      { id: '8-1', nameFr: 'Béchar', nameAr: 'بشار' },
      { id: '8-2', nameFr: 'Kenadsa', nameAr: 'القنادسة' },
      { id: '8-3', nameFr: 'Taghit', nameAr: 'تاغيت' },
      { id: '8-4', nameFr: 'Abadla', nameAr: 'العبادلة' }
    ]
  },
  {
    code: 9,
    nameFr: '09 - Blida',
    nameAr: '09 - البليدة',
    isActive: true,
    communes: [
      { id: '9-1', nameFr: 'Blida', nameAr: 'البليدة' },
      { id: '9-2', nameFr: 'Boufarik', nameAr: 'بوفاريك' },
      { id: '9-3', nameFr: 'Ouled Yaïch', nameAr: 'أولاد يعيش' },
      { id: '9-4', nameFr: 'Larbaâ', nameAr: 'الأربعاء' },
      { id: '9-5', nameFr: 'Mouzaïa', nameAr: 'موزاية' }
    ]
  },
  {
    code: 10,
    nameFr: '10 - Bouira',
    nameAr: '10 - البويرة',
    isActive: true,
    communes: [
      { id: '10-1', nameFr: 'Bouira', nameAr: 'البويرة' },
      { id: '10-2', nameFr: 'Lakhdaria', nameAr: 'الأخضرية' },
      { id: '10-3', nameFr: 'Sour El Ghozlane', nameAr: 'سور الغزلان' },
      { id: '10-4', nameFr: 'Aïn Bessem', nameAr: 'عين بسام' },
      { id: '10-5', nameFr: 'M\'Chedallah', nameAr: 'مشد الله' }
    ]
  },
  {
    code: 11,
    nameFr: '11 - Tamanrasset',
    nameAr: '11 - تمنراست',
    isActive: true,
    communes: [
      { id: '11-1', nameFr: 'Tamanrasset', nameAr: 'تمنراست' },
      { id: '11-2', nameFr: 'Abalessa', nameAr: 'أباليسا' },
      { id: '11-3', nameFr: 'Idles', nameAr: 'إدلس' },
      { id: '11-4', nameFr: 'Tazrouk', nameAr: 'تاظروك' }
    ]
  },
  {
    code: 12,
    nameFr: '12 - Tébessa',
    nameAr: '12 - تبسة',
    isActive: true,
    communes: [
      { id: '12-1', nameFr: 'Tébessa', nameAr: 'تبسة' },
      { id: '12-2', nameFr: 'Chéria', nameAr: 'الشريعة' },
      { id: '12-3', nameFr: 'Ouenza', nameAr: 'الونزة' },
      { id: '12-4', nameFr: 'El Aouinet', nameAr: 'العوينات' }
    ]
  },
  {
    code: 13,
    nameFr: '13 - Tlemcen',
    nameAr: '13 - تلمسان',
    isActive: true,
    communes: [
      { id: '13-1', nameFr: 'Tlemcen', nameAr: 'تلمسان' },
      { id: '13-2', nameFr: 'Mansourah', nameAr: 'منصورة' },
      { id: '13-3', nameFr: 'Maghnia', nameAr: 'مغنية' },
      { id: '13-4', nameFr: 'Ghazaouet', nameAr: 'الغزوات' },
      { id: '13-5', nameFr: 'Remchi', nameAr: 'الرمشي' }
    ]
  },
  {
    code: 14,
    nameFr: '14 - Tiaret',
    nameAr: '14 - تيارت',
    isActive: true,
    communes: [
      { id: '14-1', nameFr: 'Tiaret', nameAr: 'تيارت' },
      { id: '14-2', nameFr: 'Sougueur', nameAr: 'السوقر' },
      { id: '14-3', nameFr: 'Frenda', nameAr: 'فرندة' },
      { id: '14-4', nameFr: 'Mahdia', nameAr: 'مهدية' }
    ]
  },
  {
    code: 15,
    nameFr: '15 - Tizi Ouzou',
    nameAr: '15 - تيزي وزو',
    isActive: true,
    communes: [
      { id: '15-1', nameFr: 'Tizi Ouzou', nameAr: 'تيزي وزو' },
      { id: '15-2', nameFr: 'Azazga', nameAr: 'عزازقة' },
      { id: '15-3', nameFr: 'Draâ Ben Khedda', nameAr: 'ذراع بن خدة' },
      { id: '15-4', nameFr: 'Tigzirt', nameAr: 'تيقزيرت' },
      { id: '15-5', nameFr: 'Boghni', nameAr: 'بوغني' }
    ]
  },
  {
    code: 16,
    nameFr: '16 - Alger',
    nameAr: '16 - الجزائر',
    isActive: true,
    communes: [
      { id: '16-1', nameFr: 'Alger Centre', nameAr: 'الجزائر الوسطى' },
      { id: '16-2', nameFr: 'Sidi M\'Hamed', nameAr: 'سيدي امحمد' },
      { id: '16-3', nameFr: 'Hydra', nameAr: 'حيدرة' },
      { id: '16-4', nameFr: 'Ben Aknoun', nameAr: 'بن عكنون' },
      { id: '16-5', nameFr: 'Bab El Oued', nameAr: 'باب الوادي' },
      { id: '16-6', nameFr: 'Kouba', nameAr: 'القبة' },
      { id: '16-7', nameFr: 'Hussein Dey', nameAr: 'حسين داي' },
      { id: '16-8', nameFr: 'Chéraga', nameAr: 'الشراقة' },
      { id: '16-9', nameFr: 'Dely Ibrahim', nameAr: 'دالي إبراهيم' },
      { id: '16-10', nameFr: 'Dar El Beïda', nameAr: 'الدار البيضاء' },
      { id: '16-11', nameFr: 'Rouïba', nameAr: 'الرويبة' },
      { id: '16-12', nameFr: 'Zéralda', nameAr: 'زرالدة' }
    ]
  },
  {
    code: 17,
    nameFr: '17 - Djelfa',
    nameAr: '17 - الجلفة',
    isActive: true,
    communes: [
      { id: '17-1', nameFr: 'Djelfa', nameAr: 'الجلفة' },
      { id: '17-2', nameFr: 'Hassi Bahbah', nameAr: 'حاسي بحبح' },
      { id: '17-3', nameFr: 'Dar Chioukh', nameAr: 'دار الشيوخ' }
    ]
  },
  {
    code: 18,
    nameFr: '18 - Jijel',
    nameAr: '18 - جيجل',
    isActive: true,
    communes: [
      { id: '18-1', nameFr: 'Jijel', nameAr: 'جيجل' },
      { id: '18-2', nameFr: 'Taher', nameAr: 'الطاهير' },
      { id: '18-3', nameFr: 'El Milia', nameAr: 'الميلية' },
      { id: '18-4', nameFr: 'El Aouana', nameAr: 'العوانة' }
    ]
  },
  {
    code: 19,
    nameFr: '19 - Sétif',
    nameAr: '19 - سطيف',
    isActive: true,
    communes: [
      { id: '19-1', nameFr: 'Sétif', nameAr: 'سطيف' },
      { id: '19-2', nameFr: 'Aïn Oulmene', nameAr: 'عين ولمان' },
      { id: '19-3', nameFr: 'Aïn Arnat', nameAr: 'عين أرنات' },
      { id: '19-4', nameFr: 'Bougaa', nameAr: 'بوقاعة' },
      { id: '19-5', nameFr: 'El Eulma', nameAr: 'العلمة' },
      { id: '19-6', nameFr: 'Bazer Sakhra', nameAr: 'بازر سكرة' },
      { id: '19-7', nameFr: 'Guellal', nameAr: 'قلال' }
    ]
  },
  {
    code: 20,
    nameFr: '20 - Saïda',
    nameAr: '20 - سعيدة',
    isActive: true,
    communes: [
      { id: '20-1', nameFr: 'Saïda', nameAr: 'سعيدة' },
      { id: '20-2', nameFr: 'Youb', nameAr: 'يوب' },
      { id: '20-3', nameFr: 'Aïn El Hadjar', nameAr: 'عين الحجر' }
    ]
  },
  {
    code: 21,
    nameFr: '21 - Skikda',
    nameAr: '21 - سكيكدة',
    isActive: true,
    communes: [
      { id: '21-1', nameFr: 'Skikda', nameAr: 'سكيكدة' },
      { id: '21-2', nameFr: 'Collo', nameAr: 'القل' },
      { id: '21-3', nameFr: 'Azzaba', nameAr: 'عزابة' },
      { id: '21-4', nameFr: 'El Harrouch', nameAr: 'الحروش' }
    ]
  },
  {
    code: 22,
    nameFr: '22 - Sidi Bel Abbès',
    nameAr: '22 - سيدي بلعباس',
    isActive: true,
    communes: [
      { id: '22-1', nameFr: 'Sidi Bel Abbès', nameAr: 'سيدي بلعباس' },
      { id: '22-2', nameFr: 'Telagh', nameAr: 'تلاغ' },
      { id: '22-3', nameFr: 'Sfiha', nameAr: 'سفيحة' },
      { id: '22-4', nameFr: 'Ben Badis', nameAr: 'ابن باديس' }
    ]
  },
  {
    code: 23,
    nameFr: '23 - Annaba',
    nameAr: '23 - عنابة',
    isActive: true,
    communes: [
      { id: '23-1', nameFr: 'Annaba Centre', nameAr: 'عنابة المركز' },
      { id: '23-2', nameFr: 'El Bouni', nameAr: 'البوني' },
      { id: '23-3', nameFr: 'El Hadjar', nameAr: 'الحجار' },
      { id: '23-4', nameFr: 'Berrahal', nameAr: 'برحال' },
      { id: '23-5', nameFr: 'Seraïdi', nameAr: 'سرايدي' }
    ]
  },
  {
    code: 24,
    nameFr: '24 - Guelma',
    nameAr: '24 - قالمة',
    isActive: true,
    communes: [
      { id: '24-1', nameFr: 'Guelma', nameAr: 'قالمة' },
      { id: '24-2', nameFr: 'Oued Zenati', nameAr: 'وادي الزناتي' },
      { id: '24-3', nameFr: 'Bouchegouf', nameAr: 'بوشقوف' }
    ]
  },
  {
    code: 25,
    nameFr: '25 - Constantine',
    nameAr: '25 - قسنطينة',
    isActive: true,
    communes: [
      { id: '25-1', nameFr: 'Constantine Centre', nameAr: 'قسنطينة' },
      { id: '25-2', nameFr: 'El Khroub', nameAr: 'الخروب' },
      { id: '25-3', nameFr: 'Ali Mendjeli', nameAr: 'علي منجلي' },
      { id: '25-4', nameFr: 'Hamma Bouziane', nameAr: 'حامة بوزيان' },
      { id: '25-5', nameFr: 'Didouche Mourad', nameAr: 'ديدوش مراد' }
    ]
  },
  {
    code: 26,
    nameFr: '26 - Médéa',
    nameAr: '26 - المدية',
    isActive: true,
    communes: [
      { id: '26-1', nameFr: 'Médéa', nameAr: 'المدية' },
      { id: '26-2', nameFr: 'Berrouaghia', nameAr: 'البرواقية' },
      { id: '26-3', nameFr: 'Beni Slimane', nameAr: 'بني سليمان' }
    ]
  },
  {
    code: 27,
    nameFr: '27 - Mostaganem',
    nameAr: '27 - مستغانم',
    isActive: true,
    communes: [
      { id: '27-1', nameFr: 'Mostaganem', nameAr: 'مستغانم' },
      { id: '27-2', nameFr: 'Aïn Tedeles', nameAr: 'عين تادلس' },
      { id: '27-3', nameFr: 'Sidi Ali', nameAr: 'سيدي علي' }
    ]
  },
  {
    code: 28,
    nameFr: '28 - M\'Sila',
    nameAr: '28 - المسيلة',
    isActive: true,
    communes: [
      { id: '28-1', nameFr: 'M\'Sila', nameAr: 'المسيلة' },
      { id: '28-2', nameFr: 'Sidi Aïssa', nameAr: 'سيدي عيسى' },
      { id: '28-3', nameFr: 'Magra', nameAr: 'مقرة' }
    ]
  },
  {
    code: 29,
    nameFr: '29 - Mascara',
    nameAr: '29 - معسكر',
    isActive: true,
    communes: [
      { id: '29-1', nameFr: 'Mascara', nameAr: 'معسكر' },
      { id: '29-2', nameFr: 'Sig', nameAr: 'سيق' },
      { id: '29-3', nameFr: 'Mohammadia', nameAr: 'المحمدية' },
      { id: '29-4', nameFr: 'Tighennif', nameAr: 'تيغنيف' }
    ]
  },
  {
    code: 30,
    nameFr: '30 - Ouargla',
    nameAr: '30 - ورقلة',
    isActive: true,
    communes: [
      { id: '30-1', nameFr: 'Ouargla', nameAr: 'ورقلة' },
      { id: '30-2', nameFr: 'Hassi Messaoud', nameAr: 'حاسي مسعود' },
      { id: '30-3', nameFr: 'Rouissat', nameAr: 'الرويسات' }
    ]
  },
  {
    code: 31,
    nameFr: '31 - Oran',
    nameAr: '31 - وهران',
    isActive: true,
    communes: [
      { id: '31-1', nameFr: 'Oran Centre', nameAr: 'وهران المركز' },
      { id: '31-2', nameFr: 'Bir El Djir', nameAr: 'بئر الجير' },
      { id: '31-3', nameFr: 'Es Senia', nameAr: 'السانية' },
      { id: '31-4', nameFr: 'Arzew', nameAr: 'أرزيو' },
      { id: '31-5', nameFr: 'Aïn El Turk', nameAr: 'عين الترك' }
    ]
  },
  {
    code: 32,
    nameFr: '32 - El Bayadh',
    nameAr: '32 - البيض',
    isActive: true,
    communes: [
      { id: '32-1', nameFr: 'El Bayadh', nameAr: 'البيض' },
      { id: '32-2', nameFr: 'Rogassa', nameAr: 'رقاصة' },
      { id: '32-3', nameFr: 'Brezina', nameAr: 'بريزينة' }
    ]
  },
  {
    code: 33,
    nameFr: '33 - Illizi',
    nameAr: '33 - إيليزي',
    isActive: true,
    communes: [
      { id: '33-1', nameFr: 'Illizi', nameAr: 'إيليزي' },
      { id: '33-2', nameFr: 'In Amenas', nameAr: 'إن أمناس' },
      { id: '33-3', nameFr: 'Bordj Omar Driss', nameAr: 'برج عمر إدريس' }
    ]
  },
  {
    code: 34,
    nameFr: '34 - Bordj Bou Arreridj',
    nameAr: '34 - برج بوعريريج',
    isActive: true,
    communes: [
      { id: '34-1', nameFr: 'Bordj Bou Arreridj', nameAr: 'برج بوعريريج' },
      { id: '34-2', nameFr: 'Ras El Oued', nameAr: 'رأس الوادي' },
      { id: '34-3', nameFr: 'Mansoura', nameAr: 'المنصورة' }
    ]
  },
  {
    code: 35,
    nameFr: '35 - Boumerdès',
    nameAr: '35 - بومرداس',
    isActive: true,
    communes: [
      { id: '35-1', nameFr: 'Boumerdès', nameAr: 'بومرداس' },
      { id: '35-2', nameFr: 'Khemis El Khechna', nameAr: 'خميس الخشنة' },
      { id: '35-3', nameFr: 'Boudouaou', nameAr: 'بودواو' },
      { id: '35-4', nameFr: 'Dellys', nameAr: 'دلس' }
    ]
  },
  {
    code: 36,
    nameFr: '36 - El Tarf',
    nameAr: '36 - الطارف',
    isActive: true,
    communes: [
      { id: '36-1', nameFr: 'El Tarf', nameAr: 'الطارف' },
      { id: '36-2', nameFr: 'Ben M\'Hidi', nameAr: 'ابن مهيدي' },
      { id: '36-3', nameFr: 'El Kala', nameAr: 'القالة' }
    ]
  },
  {
    code: 37,
    nameFr: '37 - Tindouf',
    nameAr: '37 - تندوف',
    isActive: true,
    communes: [
      { id: '37-1', nameFr: 'Tindouf', nameAr: 'تندوف' },
      { id: '37-2', nameFr: 'Oum El Assel', nameAr: 'أم العسل' }
    ]
  },
  {
    code: 38,
    nameFr: '38 - Tissemsilt',
    nameAr: '38 - تيسمسيلت',
    isActive: true,
    communes: [
      { id: '38-1', nameFr: 'Tissemsilt', nameAr: 'تيسمسيلت' },
      { id: '38-2', nameFr: 'Théniet El Had', nameAr: 'ثنية الاحد' },
      { id: '38-3', nameFr: 'Lardjem', nameAr: 'لرجام' }
    ]
  },
  {
    code: 39,
    nameFr: '39 - El Oued',
    nameAr: '39 - الوادي',
    isActive: true,
    communes: [
      { id: '39-1', nameFr: 'El Oued', nameAr: 'الوادي' },
      { id: '39-2', nameFr: 'Robbah', nameAr: 'رباح' },
      { id: '39-3', nameFr: 'Guemar', nameAr: 'قمار' },
      { id: '39-4', nameFr: 'Magrane', nameAr: 'المقرن' },
      { id: '39-5', nameFr: 'Debila', nameAr: 'الدبيلة' },
      { id: '39-6', nameFr: 'Hassani Abdelkrim', nameAr: 'حساني عبد الكريم' },
      { id: '39-7', nameFr: 'Trifaoui', nameAr: 'الطريفاوي' }
    ]
  },
  {
    code: 40,
    nameFr: '40 - Khenchela',
    nameAr: '40 - خنشلة',
    isActive: true,
    communes: [
      { id: '40-1', nameFr: 'Khenchela', nameAr: 'خنشلة' },
      { id: '40-2', nameFr: 'Kais', nameAr: 'قايس' },
      { id: '40-3', nameFr: 'Chechar', nameAr: 'ششار' }
    ]
  },
  {
    code: 41,
    nameFr: '41 - Souk Ahras',
    nameAr: '41 - سوق أهراس',
    isActive: true,
    communes: [
      { id: '41-1', nameFr: 'Souk Ahras', nameAr: 'سوق أهراس' },
      { id: '41-2', nameFr: 'Seddrata', nameAr: 'سدراتة' },
      { id: '41-3', nameFr: 'M\'daourouch', nameAr: 'مداوروش' }
    ]
  },
  {
    code: 42,
    nameFr: '42 - Tipaza',
    nameAr: '42 - تيبازة',
    isActive: true,
    communes: [
      { id: '42-1', nameFr: 'Tipaza', nameAr: 'تيبازة' },
      { id: '42-2', nameFr: 'Koléa', nameAr: 'القليعة' },
      { id: '42-3', nameFr: 'Bou Ismaïl', nameAr: 'بواسماعيل' },
      { id: '42-4', nameFr: 'Cherchell', nameAr: 'شرشال' },
      { id: '42-5', nameFr: 'Hadjout', nameAr: 'حجوط' }
    ]
  },
  {
    code: 43,
    nameFr: '43 - Mila',
    nameAr: '43 - ميلة',
    isActive: true,
    communes: [
      { id: '43-1', nameFr: 'Mila', nameAr: 'ميلة' },
      { id: '43-2', nameFr: 'Chelghoum Laïd', nameAr: 'شلغوم العيد' },
      { id: '43-3', nameFr: 'Tadjenanet', nameAr: 'تاجنانت' }
    ]
  },
  {
    code: 44,
    nameFr: '44 - Aïn Defla',
    nameAr: '44 - عين الدفلى',
    isActive: true,
    communes: [
      { id: '44-1', nameFr: 'Aïn Defla', nameAr: 'عين الدفلى' },
      { id: '44-2', nameFr: 'El Attaf', nameAr: 'العطاف' },
      { id: '44-3', nameFr: 'Djelida', nameAr: 'جليدة' },
      { id: '44-4', nameFr: 'Khemis Miliana', nameAr: 'خميس مليانة' },
      { id: '44-5', nameFr: 'Sidi Lakhdar', nameAr: 'سيدي لخضر' },
      { id: '44-6', nameFr: 'Aïn Soltane', nameAr: 'عين السلطان' }
    ]
  },
  {
    code: 45,
    nameFr: '45 - Naâma',
    nameAr: '45 - النعامة',
    isActive: true,
    communes: [
      { id: '45-1', nameFr: 'Naâma', nameAr: 'النعامة' },
      { id: '45-2', nameFr: 'Mecheria', nameAr: 'المشرية' },
      { id: '45-3', nameFr: 'Aïn Sefra', nameAr: 'عين الصفراء' }
    ]
  },
  {
    code: 46,
    nameFr: '46 - Aïn Témouchent',
    nameAr: '46 - عين تموشنت',
    isActive: true,
    communes: [
      { id: '46-1', nameFr: 'Aïn Témouchent', nameAr: 'عين تموشنت' },
      { id: '46-2', nameFr: 'Béni Saf', nameAr: 'بني صاف' },
      { id: '46-3', nameFr: 'Hammam Bouhadjar', nameAr: 'حمام بوحجر' }
    ]
  },
  {
    code: 47,
    nameFr: '47 - Ghardaïa',
    nameAr: '47 - غرداية',
    isActive: true,
    communes: [
      { id: '47-1', nameFr: 'Ghardaïa', nameAr: 'غرداية' },
      { id: '47-2', nameFr: 'Bounoura', nameAr: 'بونورة' },
      { id: '47-3', nameFr: 'Metlili', nameAr: 'متليلي' },
      { id: '47-4', nameFr: 'El Guerrara', nameAr: 'القرارة' }
    ]
  },
  {
    code: 48,
    nameFr: '48 - Relizane',
    nameAr: '48 - غليزان',
    isActive: true,
    communes: [
      { id: '48-1', nameFr: 'Relizane', nameAr: 'غليزان' },
      { id: '48-2', nameFr: 'Oued Rhiou', nameAr: 'وادي ارهيو' },
      { id: '48-3', nameFr: 'Mazouna', nameAr: 'مازونة' }
    ]
  },
  {
    code: 49,
    nameFr: '49 - Timimoun',
    nameAr: '49 - تيميمون',
    isActive: true,
    communes: [
      { id: '49-1', nameFr: 'Timimoun', nameAr: 'تيميمون' },
      { id: '49-2', nameFr: 'Aougrout', nameAr: 'أوقروت' },
      { id: '49-3', nameFr: 'Tinerkouk', nameAr: 'تينركوك' }
    ]
  },
  {
    code: 50,
    nameFr: '50 - Bordj Badji Mokhtar',
    nameAr: '50 - برج باجي مختار',
    isActive: true,
    communes: [
      { id: '50-1', nameFr: 'Bordj Badji Mokhtar', nameAr: 'برج باجي مختار' },
      { id: '50-2', nameFr: 'Timiaouine', nameAr: 'تيمياوين' }
    ]
  },
  {
    code: 51,
    nameFr: '51 - Ouled Djellal',
    nameAr: '51 - أولاد جلال',
    isActive: true,
    communes: [
      { id: '51-1', nameFr: 'Ouled Djellal', nameAr: 'أولاد جلال' },
      { id: '51-2', nameFr: 'Sidi Khaled', nameAr: 'سيدي خالد' }
    ]
  },
  {
    code: 52,
    nameFr: '52 - Béni Abbès',
    nameAr: '52 - بني عباس',
    isActive: true,
    communes: [
      { id: '52-1', nameFr: 'Béni Abbès', nameAr: 'بني عباس' },
      { id: '52-2', nameFr: 'Kerzaz', nameAr: 'كرزاز' },
      { id: '52-3', nameFr: 'Tabelbala', nameAr: 'تبلبالة' }
    ]
  },
  {
    code: 53,
    nameFr: '53 - In Salah',
    nameAr: '53 - عين صالح',
    isActive: true,
    communes: [
      { id: '53-1', nameFr: 'In Salah', nameAr: 'عين صالح' },
      { id: '53-2', nameFr: 'Foggaret Ezzaouia', nameAr: 'فقارة الزاوية' },
      { id: '53-3', nameFr: 'In Ghar', nameAr: 'إن غار' }
    ]
  },
  {
    code: 54,
    nameFr: '54 - In Guezzam',
    nameAr: '54 - عين قزام',
    isActive: true,
    communes: [
      { id: '54-1', nameFr: 'In Guezzam', nameAr: 'عين قزام' },
      { id: '54-2', nameFr: 'Tin Zaouatine', nameAr: 'تين زواتين' }
    ]
  },
  {
    code: 55,
    nameFr: '55 - Touggourt',
    nameAr: '55 - تقرت',
    isActive: true,
    communes: [
      { id: '55-1', nameFr: 'Touggourt', nameAr: 'تقرت' },
      { id: '55-2', nameFr: 'Nezla', nameAr: 'النزلة' },
      { id: '55-3', nameFr: 'Tebesbest', nameAr: 'تبسبست' }
    ]
  },
  {
    code: 56,
    nameFr: '56 - Djanet',
    nameAr: '56 - جانت',
    isActive: true,
    communes: [
      { id: '56-1', nameFr: 'Djanet', nameAr: 'جانت' },
      { id: '56-2', nameFr: 'Bordj El Haouas', nameAr: 'برج الحواس' }
    ]
  },
  {
    code: 57,
    nameFr: '57 - El M\'Ghair',
    nameAr: '57 - المغير',
    isActive: true,
    communes: [
      { id: '57-1', nameFr: 'El M\'Ghair', nameAr: 'المغير' },
      { id: '57-2', nameFr: 'Djamaa', nameAr: 'جامعة' }
    ]
  },
  {
    code: 58,
    nameFr: '58 - El Meniaa',
    nameAr: '58 - المنيعة',
    isActive: true,
    communes: [
      { id: '58-1', nameFr: 'El Meniaa', nameAr: 'المنيعة' },
      { id: '58-2', nameFr: 'Hassi Gara', nameAr: 'حاسي القارة' }
    ]
  },
  // ==========================================
  // NEW ALGERIAN PROMOTED WILAYAS (59 TO 69)
  // ==========================================
  {
    code: 59,
    nameFr: '59 - Aflou',
    nameAr: '59 - أفلو',
    isActive: true,
    communes: [
      { id: '59-1', nameFr: 'Aflou', nameAr: 'أفلو' },
      { id: '59-2', nameFr: 'Ain Sidi Ali', nameAr: 'عين سيدي علي' },
      { id: '59-3', nameFr: 'Beidha', nameAr: 'بيضاء' },
      { id: '59-4', nameFr: 'Brida', nameAr: 'بريدة' },
      { id: '59-5', nameFr: 'El Ghicha', nameAr: 'الغيشة' },
      { id: '59-6', nameFr: 'Gueltat Sidi Saad', nameAr: 'قلتة سيدي سعد' },
      { id: '59-7', nameFr: 'Hadj Mechri', nameAr: 'الحاج المشري' },
      { id: '59-8', nameFr: 'Oued M\'Zi', nameAr: 'وادي مزي' },
      { id: '59-9', nameFr: 'Oued Morra', nameAr: 'وادي مرة' },
      { id: '59-10', nameFr: 'Sebgag', nameAr: 'سبقاق' },
      { id: '59-11', nameFr: 'Sidi Bouzid', nameAr: 'سيدي بوزيد' },
      { id: '59-12', nameFr: 'Taouiala', nameAr: 'تاويالة' }
    ]
  },
  {
    code: 60,
    nameFr: '60 - Barika',
    nameAr: '60 - بريكة',
    isActive: true,
    communes: [
      { id: '60-1', nameFr: 'Barika', nameAr: 'بريكة' },
      { id: '60-2', nameFr: 'Bitam', nameAr: 'بيطام' },
      { id: '60-3', nameFr: 'Djezzar', nameAr: 'الجزار' },
      { id: '60-4', nameFr: 'M\'doukel', nameAr: 'أمدوكال' },
      { id: '60-5', nameFr: 'Azil Abdelkader (Metkaouak)', nameAr: 'عزيل عبد القادر' },
      { id: '60-6', nameFr: 'Ouled Ammar', nameAr: 'أولاد عمار' },
      { id: '60-7', nameFr: 'Seggana', nameAr: 'سقانة' },
      { id: '60-8', nameFr: 'Tilatou', nameAr: 'تيلاطو' }
    ]
  },
  {
    code: 61,
    nameFr: '61 - El Kantara',
    nameAr: '61 - القنطرة',
    isActive: true,
    communes: [
      { id: '61-1', nameFr: 'El Kantara', nameAr: 'القنطرة' },
      { id: '61-2', nameFr: 'Ain Zaatout', nameAr: 'عين زعطوط' },
      { id: '61-3', nameFr: 'Branis', nameAr: 'البرانس' },
      { id: '61-4', nameFr: 'Djemorah', nameAr: 'جمورة' },
      { id: '61-5', nameFr: 'El Outaya', nameAr: 'لوطاية' }
    ]
  },
  {
    code: 62,
    nameFr: '62 - Bir El Ater',
    nameAr: '62 - بئر العاتر',
    isActive: true,
    communes: [
      { id: '62-1', nameFr: 'Bir El Ater', nameAr: 'بئر العاتر' },
      { id: '62-2', nameFr: 'El Ogla', nameAr: 'العقلة' },
      { id: '62-3', nameFr: 'Ferkane', nameAr: 'فركان' },
      { id: '62-4', nameFr: 'Negrine', nameAr: 'نقرين' }
    ]
  },
  {
    code: 63,
    nameFr: '63 - El Aricha',
    nameAr: '63 - العريشة',
    isActive: true,
    communes: [
      { id: '63-1', nameFr: 'El Aricha', nameAr: 'العريشة' },
      { id: '63-2', nameFr: 'El Bouihi', nameAr: 'البويهي' },
      { id: '63-3', nameFr: 'El Gor', nameAr: 'الغور' },
      { id: '63-4', nameFr: 'Sidi Djillali', nameAr: 'سيدي الجيلالي' }
    ]
  },
  {
    code: 64,
    nameFr: '64 - Ksar Chellala',
    nameAr: '64 - قصر الشلالة',
    isActive: true,
    communes: [
      { id: '64-1', nameFr: 'Ksar Chellala', nameAr: 'قصر الشلالة' },
      { id: '64-2', nameFr: 'Bougara', nameAr: 'بوقرة' },
      { id: '64-3', nameFr: 'Hamadia', nameAr: 'الحمادية' },
      { id: '64-4', nameFr: 'Rechaiga', nameAr: 'الرشايقة' },
      { id: '64-5', nameFr: 'Serghine', nameAr: 'سرغين' },
      { id: '64-6', nameFr: 'Zmalet El Emir Abdelkader', nameAr: 'زمالة الأمير عبد القادر' }
    ]
  },
  {
    code: 65,
    nameFr: '65 - Aïn Oussera',
    nameAr: '65 - عين وسارة',
    isActive: true,
    communes: [
      { id: '65-1', nameFr: 'Aïn Oussera', nameAr: 'عين وسارة' },
      { id: '65-2', nameFr: 'Ain Fekka', nameAr: 'عين افقة' },
      { id: '65-3', nameFr: 'Benhar', nameAr: 'بنهار' },
      { id: '65-4', nameFr: 'Birine', nameAr: 'البيرين' },
      { id: '65-5', nameFr: 'Bouira Lahdeb', nameAr: 'بويرة الأحداب' },
      { id: '65-6', nameFr: 'El Khemis', nameAr: 'الخميس' },
      { id: '65-7', nameFr: 'Guernini', nameAr: 'القرنيني' },
      { id: '65-8', nameFr: 'Had Sahary', nameAr: 'حد الصحاري' },
      { id: '65-9', nameFr: 'Hassi Fedoul', nameAr: 'حاسي فدول' },
      { id: '65-10', nameFr: 'Sidi Ladjel', nameAr: 'سيدي لعجال' }
    ]
  },
  {
    code: 66,
    nameFr: '66 - Messaad',
    nameAr: '66 - مسعد',
    isActive: true,
    communes: [
      { id: '66-1', nameFr: 'Messaad', nameAr: 'مسعد' },
      { id: '66-2', nameFr: 'Amourah', nameAr: 'عمورة' },
      { id: '66-3', nameFr: 'Deldoul', nameAr: 'دلدول' },
      { id: '66-4', nameFr: 'Feidh El Botma', nameAr: 'فيض البطمة' },
      { id: '66-5', nameFr: 'Guettara', nameAr: 'قتارة' },
      { id: '66-6', nameFr: 'Oum Laadham', nameAr: 'ام العظام' },
      { id: '66-7', nameFr: 'Sed Rahal', nameAr: 'سد رحال' },
      { id: '66-8', nameFr: 'Selmana', nameAr: 'سلمانة' }
    ]
  },
  {
    code: 67,
    nameFr: '67 - Ksar El Boukhari',
    nameAr: '67 - قصر البخاري',
    isActive: true,
    communes: [
      { id: '67-1', nameFr: 'Ksar El Boukhari', nameAr: 'قصر البخاري' },
      { id: '67-2', nameFr: 'Ain Boucif', nameAr: 'عين بوسيف' },
      { id: '67-3', nameFr: 'Ain Ouksir', nameAr: 'عين القصير' },
      { id: '67-4', nameFr: 'Aziz', nameAr: 'عزيز' },
      { id: '67-5', nameFr: 'Boghar', nameAr: 'بوغار' },
      { id: '67-6', nameFr: 'Bouaiche', nameAr: 'بوعيش' },
      { id: '67-7', nameFr: 'Boughezoul', nameAr: 'بوغزول' },
      { id: '67-8', nameFr: 'Chahbounia', nameAr: 'الشهبونية' },
      { id: '67-9', nameFr: 'Chelalet El Adhaoura', nameAr: 'شلالة العذاورة' },
      { id: '67-10', nameFr: 'Cheniguel', nameAr: 'شنيقل' },
      { id: '67-11', nameFr: 'Derrag', nameAr: 'دراق' },
      { id: '67-12', nameFr: 'El Ouinet', nameAr: 'العوينات' },
      { id: '67-13', nameFr: 'Kef Lakhdar', nameAr: 'الكاف الأخضر' },
      { id: '67-14', nameFr: 'Meftaha', nameAr: 'المفاتحة' },
      { id: '67-15', nameFr: 'Ouled Antar', nameAr: 'أولاد عنتر' },
      { id: '67-16', nameFr: 'Ouled Hellal', nameAr: 'أولاد هلال' },
      { id: '67-17', nameFr: 'Ouled Maaref', nameAr: 'أولاد معرف' },
      { id: '67-18', nameFr: 'Oum El Djalil', nameAr: 'أم الجليل' },
      { id: '67-19', nameFr: 'Saneg', nameAr: 'سانق' },
      { id: '67-20', nameFr: 'Sidi Damed', nameAr: 'سيدي دامد' },
      { id: '67-21', nameFr: 'Tafraout', nameAr: 'تافراوت' }
    ]
  },
  {
    code: 68,
    nameFr: '68 - Bou Saâda',
    nameAr: '68 - بوسعادة',
    isActive: true,
    communes: [
      { id: '68-1', nameFr: 'Bou Saâda', nameAr: 'بوسعادة' },
      { id: '68-2', nameFr: 'Ain El Melh', nameAr: 'عين الملح' },
      { id: '68-3', nameFr: 'Ain Errich', nameAr: 'عين الريش' },
      { id: '68-4', nameFr: 'Ain Fares', nameAr: 'عين فارس' },
      { id: '68-5', nameFr: 'Ben Srour', nameAr: 'بن سرور' },
      { id: '68-6', nameFr: 'Benzouh', nameAr: 'بن الزوه' },
      { id: '68-7', nameFr: 'Bir Foda', nameAr: 'بير الفضة' },
      { id: '68-8', nameFr: 'Djebel Messaad', nameAr: 'جبل مساعد' },
      { id: '68-9', nameFr: 'El Hamel', nameAr: 'الهامل' },
      { id: '68-10', nameFr: 'El Houamed', nameAr: 'الحوامد' },
      { id: '68-11', nameFr: 'Khoubana', nameAr: 'خبانة' },
      { id: '68-12', nameFr: 'M\'cif', nameAr: 'مسيف' },
      { id: '68-13', nameFr: 'Medjedel', nameAr: 'مجدل' },
      { id: '68-14', nameFr: 'Mohamed Boudiaf (Oued Chaïr)', nameAr: 'محمد بوضياف' },
      { id: '68-15', nameFr: 'Menaa (Ouled Atia)', nameAr: 'منعة' },
      { id: '68-16', nameFr: 'Ouled Sidi Brahim', nameAr: 'أولاد سيدي ابراهيم' },
      { id: '68-17', nameFr: 'Ouled Slimane', nameAr: 'أولاد سليمان' },
      { id: '68-18', nameFr: 'Oultene', nameAr: 'ولتام' },
      { id: '68-19', nameFr: 'Sidi Ameur', nameAr: 'سيدي عامر' },
      { id: '68-20', nameFr: 'Sidi Mhamed', nameAr: 'سيدي محمد' },
      { id: '68-21', nameFr: 'Slim', nameAr: 'سليم' },
      { id: '68-22', nameFr: 'Tamsa', nameAr: 'تامسة' },
      { id: '68-23', nameFr: 'Zarzour', nameAr: 'الزرزور' }
    ]
  },
  {
    code: 69,
    nameFr: '69 - El Abiodh Sidi Cheikh',
    nameAr: '69 - الأبيض سيدي الشيخ',
    isActive: true,
    communes: [
      { id: '69-1', nameFr: 'El Abiodh Sidi Cheikh', nameAr: 'الأبيض سيدي الشيخ' },
      { id: '69-2', nameFr: 'Ain El Orak', nameAr: 'عين العراك' },
      { id: '69-3', nameFr: 'Arbaouat', nameAr: 'أربوات' },
      { id: '69-4', nameFr: 'Boussemghoun', nameAr: 'بوسمغون' },
      { id: '69-5', nameFr: 'Chellala', nameAr: 'شلالة' },
      { id: '69-6', nameFr: 'El Bnoud', nameAr: 'البنود' },
      { id: '69-7', nameFr: 'El Mehara', nameAr: 'المهارة' }
    ]
  }
];
