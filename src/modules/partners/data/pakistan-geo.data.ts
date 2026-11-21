// Pakistan province -> region (division) -> district -> tehsil tree.
// Copied from the student system's frontend dataset
// (studentSmartCard/Student-Smart-Card/src/data/pakistanGeo.js) so partner addresses use the
// same geography as student and corporate registration. Keep this copy in sync with that file.
// A district with an empty tehsil list accepts a free-text tehsil, as the student form does.

export type PakistanGeoTree = Readonly<
  Record<string, Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>>
>;

export const PAKISTAN_GEO: PakistanGeoTree = {
  Punjab: {
    'Lahore Division': {
      Lahore: ['Lahore City', 'Lahore Cantt', 'Model Town', 'Raiwind', 'Shalimar', 'Wagha'],
      Kasur: ['Kasur', 'Chunian', 'Pattoki', 'Kot Radha Kishan'],
      'Nankana Sahib': ['Nankana Sahib', 'Shahkot', 'Sangla Hill'],
      Sheikhupura: ['Sheikhupura', 'Ferozewala', 'Muridke', 'Sharaqpur'],
    },
    'Gujranwala Division': {
      Gujranwala: [
        'Gujranwala City',
        'Gujranwala Saddar',
        'Kamoke',
        'Nowshera Virkan',
        'Wazirabad',
      ],
      Gujrat: ['Gujrat', 'Kharian', 'Sarai Alamgir'],
      Hafizabad: ['Hafizabad', 'Pindi Bhattian'],
      'Mandi Bahauddin': ['Mandi Bahauddin', 'Malakwal', 'Phalia'],
      Narowal: ['Narowal', 'Shakargarh', 'Zafarwal'],
      Sialkot: ['Sialkot', 'Daska', 'Pasrur', 'Sambrial'],
    },
    'Faisalabad Division': {
      Faisalabad: [
        'Faisalabad City',
        'Faisalabad Saddar',
        'Chak Jhumra',
        'Jaranwala',
        'Samundri',
        'Tandlianwala',
      ],
      Chiniot: ['Chiniot', 'Bhawana', 'Lalian'],
      Jhang: ['Jhang', 'Shorkot', 'Ahmadpur Sial', '18-Hazari'],
      'Toba Tek Singh': ['Toba Tek Singh', 'Gojra', 'Kamalia', 'Pir Mahal'],
    },
    'Rawalpindi Division': {
      Rawalpindi: [
        'Rawalpindi',
        'Gujar Khan',
        'Kahuta',
        'Kallar Syedan',
        'Kotli Sattian',
        'Taxila',
        'Murree',
      ],
      Attock: ['Attock', 'Fateh Jang', 'Hasan Abdal', 'Hazro', 'Jand', 'Pindi Gheb'],
      Chakwal: ['Chakwal', 'Choa Saidan Shah', 'Kallar Kahar', 'Lawa', 'Talagang'],
      Jhelum: ['Jhelum', 'Dina', 'Pind Dadan Khan', 'Sohawa'],
    },
    'Sargodha Division': {
      Sargodha: ['Sargodha', 'Bhalwal', 'Bhera', 'Kot Momin', 'Sahiwal', 'Shahpur', 'Sillanwali'],
      Bhakkar: ['Bhakkar', 'Darya Khan', 'Kalur Kot', 'Mankera'],
      Khushab: ['Khushab', 'Noorpur Thal', 'Quaidabad', 'Naushera'],
      Mianwali: ['Mianwali', 'Isakhel', 'Piplan'],
    },
    'Multan Division': {
      Multan: ['Multan City', 'Multan Saddar', 'Shujabad', 'Jalalpur Pirwala'],
      Khanewal: ['Khanewal', 'Jahanian', 'Kabirwala', 'Mian Channu'],
      Lodhran: ['Lodhran', 'Dunyapur', 'Kahror Pakka'],
      Vehari: ['Vehari', 'Burewala', 'Mailsi'],
    },
    'Dera Ghazi Khan Division': {
      'Dera Ghazi Khan': ['Dera Ghazi Khan', 'Taunsa', 'Kot Chutta', 'De-Excluded Area'],
      Layyah: ['Layyah', 'Chaubara', 'Karor Lal Esan'],
      Muzaffargarh: ['Muzaffargarh', 'Alipur', 'Jatoi', 'Kot Addu'],
      Rajanpur: ['Rajanpur', 'Jampur', 'Rojhan'],
    },
    'Bahawalpur Division': {
      Bahawalpur: [
        'Bahawalpur City',
        'Bahawalpur Saddar',
        'Ahmadpur East',
        'Hasilpur',
        'Khairpur Tamewali',
        'Yazman',
      ],
      Bahawalnagar: ['Bahawalnagar', 'Chishtian', 'Fort Abbas', 'Haroonabad', 'Minchinabad'],
      'Rahim Yar Khan': ['Rahim Yar Khan', 'Khanpur', 'Liaquatpur', 'Sadiqabad'],
    },
    'Sahiwal Division': {
      Sahiwal: ['Sahiwal', 'Chichawatni'],
      Okara: ['Okara', 'Depalpur', 'Renala Khurd'],
      Pakpattan: ['Pakpattan', 'Arifwala'],
    },
  },

  Sindh: {
    'Karachi Division': {
      'Karachi East': ['Gulshan-e-Iqbal', 'Gulzar-e-Hijri', 'Jamshed', 'Ferozabad'],
      'Karachi West': ['Baldia', 'Orangi', 'Mominabad', 'SITE'],
      'Karachi Central': ['Liaquatabad', 'Nazimabad', 'New Karachi', 'North Nazimabad', 'Gulberg'],
      'Karachi South': ['Saddar', 'Lyari', 'Garden', 'Civil Lines'],
      Malir: ['Malir', 'Shah Mureed', 'Ibrahim Hyderi', 'Gadap', 'Murad Memon'],
      Korangi: ['Korangi', 'Landhi', 'Model Colony', 'Shah Faisal'],
      Keamari: ['Keamari', 'Baba Bhit', 'Harbour', 'Manora'],
    },
    'Hyderabad Division': {
      Hyderabad: ['Hyderabad City', 'Latifabad', 'Qasimabad', 'Hyderabad Rural'],
      Badin: ['Badin', 'Matli', 'Talhar', 'Tando Bago', 'Golarchi (Shaheed Fazil Rahu)'],
      Dadu: ['Dadu', 'Johi', 'Khairpur Nathan Shah', 'Mehar'],
      Jamshoro: ['Jamshoro', 'Kotri', 'Manjhand', 'Sehwan'],
      Matiari: ['Matiari', 'Hala', 'Saeedabad', 'New Saeedabad'],
      'Tando Allahyar': ['Tando Allahyar', 'Chamber', 'Jhando Mari', 'Nasarpur'],
      'Tando Muhammad Khan': ['Tando Muhammad Khan', 'Bulri Shah Karim', 'Tando Ghulam Hyder'],
      Thatta: ['Thatta', 'Ghorabari', 'Keti Bandar', 'Mirpur Sakro'],
      Sujawal: ['Sujawal', 'Jati', 'Kharo Chan', 'Mirpur Bathoro', 'Shah Bandar'],
    },
    'Sukkur Division': {
      Sukkur: ['Sukkur City', 'New Sukkur', 'Rohri', 'Pano Akil', 'Salehpat'],
      Ghotki: ['Ghotki', 'Daharki', 'Khangarh', 'Mirpur Mathelo', 'Ubauro'],
      Khairpur: ['Khairpur', 'Gambat', 'Kingri', 'Kot Diji', 'Mirwah', 'Nara', 'Sobho Dero'],
      Shikarpur: ['Shikarpur', 'Garhi Yasin', 'Khanpur', 'Lakhi'],
    },
    'Larkana Division': {
      Larkana: ['Larkana', 'Bakrani', 'Dokri', 'Ratodero'],
      Jacobabad: ['Jacobabad', 'Garhi Khairo', 'Thul'],
      Kashmore: ['Kashmore', 'Kandhkot', 'Tangwani'],
      'Kambar Shahdadkot': [
        'Kambar',
        'Shahdadkot',
        'Miro Khan',
        'Nasirabad',
        'Qubo Saeed Khan',
        'Sijawal Junejo',
        'Warah',
      ],
    },
    'Mirpur Khas Division': {
      'Mirpur Khas': ['Mirpur Khas', 'Digri', 'Jhuddo', 'Kot Ghulam Muhammad', 'Sindhri'],
      Tharparkar: ['Mithi', 'Chachro', 'Dahli', 'Diplo', 'Islamkot', 'Kaloi', 'Nagarparkar'],
      Umerkot: ['Umerkot', 'Kunri', 'Pithoro', 'Samaro'],
    },
    'Shaheed Benazirabad Division': {
      'Shaheed Benazirabad': ['Nawabshah', 'Daur', 'Kazi Ahmed', 'Sakrand'],
      'Naushahro Feroze': ['Naushahro Feroze', 'Bhiria', 'Kandiaro', 'Moro'],
      Sanghar: ['Sanghar', 'Jam Nawaz Ali', 'Khipro', 'Shahdadpur', 'Sinjhoro', 'Tando Adam'],
    },
  },

  'Khyber Pakhtunkhwa': {
    'Peshawar Division': {
      Peshawar: ['Peshawar City', 'Peshawar Saddar', 'Chamkani', 'Mattani'],
      Charsadda: ['Charsadda', 'Shabqadar', 'Tangi'],
      Nowshera: ['Nowshera', 'Pabbi', 'Jehangira'],
      Khyber: ['Jamrud', 'Landi Kotal', 'Bara', 'Mula Gori'],
      Mohmand: ['Ghallanai', 'Ekka Ghund', 'Pindiali', 'Safi', 'Yakaghund'],
    },
    'Mardan Division': {
      Mardan: ['Mardan', 'Takht Bhai', 'Katlang', 'Rustam'],
      Swabi: ['Swabi', 'Lahor', 'Razar', 'Topi'],
    },
    'Hazara Division': {
      Abbottabad: ['Abbottabad', 'Havelian', 'Lora', 'Lower Tanawal'],
      Haripur: ['Haripur', 'Ghazi', 'Khanpur'],
      Mansehra: ['Mansehra', 'Balakot', 'Baffa-Pakhal', 'Oghi'],
      Battagram: ['Battagram', 'Allai', 'Banna'],
      Torghar: ['Judbah', 'Kandar Hassanzai', 'Maidan'],
      'Lower Kohistan': ['Pattan', 'Palas'],
      'Upper Kohistan': ['Dassu', 'Kandia'],
    },
    'Malakand Division': {
      Swat: ['Mingora', 'Babuzai', 'Barikot', 'Kabal', 'Khwazakhela', 'Matta', 'Charbagh'],
      Shangla: ['Alpuri', 'Besham', 'Puran', 'Chakesar', 'Martung'],
      Buner: ['Daggar', 'Gagra', 'Khadukhel', 'Mandanr', 'Gadezai'],
      'Lower Dir': ['Timergara', 'Adenzai', 'Balambat', 'Lal Qila', 'Munda', 'Samar Bagh'],
      'Upper Dir': ['Dir', 'Wari', 'Barawal', 'Sheringal'],
      'Lower Chitral': ['Chitral', 'Drosh', 'Booni'],
      'Upper Chitral': ['Mastuj', 'Torkhow', 'Mulkhow'],
      Malakand: ['Batkhela', 'Dargai', 'Sam Ranizai', 'Swat Ranizai'],
      Bajaur: ['Khar', 'Nawagai', 'Mamund', 'Salarzai', 'Utman Khel', 'Barang', 'Chamarkand'],
    },
    'Kohat Division': {
      Kohat: ['Kohat', 'Lachi', 'Gumbat'],
      Hangu: ['Hangu', 'Tall', 'Thall'],
      Karak: ['Karak', 'Banda Daud Shah', 'Takht-e-Nasrati'],
      Orakzai: ['Kalaya', 'Ghiljo', 'Upper Orakzai', 'Lower Orakzai'],
    },
    'Bannu Division': {
      Bannu: ['Bannu', 'Domel', 'Kakki', 'Miryan'],
      'Lakki Marwat': ['Lakki Marwat', 'Naurang', 'Sarai Naurang'],
      'North Waziristan': ['Miranshah', 'Mir Ali', 'Datta Khel', 'Ghulam Khan', 'Razmak', 'Shewa'],
    },
    'Dera Ismail Khan Division': {
      'Dera Ismail Khan': [
        'Dera Ismail Khan',
        'Daraban',
        'Kulachi',
        'Paharpur',
        'Paroa',
        'Kot Nawab',
      ],
      Tank: ['Tank', 'Jandola'],
      'Lower South Waziristan': ['Wana', 'Toi Khula', 'Birmal', 'Lower Wazir'],
      'Upper South Waziristan': ['Ladha', 'Makin', 'Sararogha', 'Sarwakai', 'Tiarza'],
    },
  },

  Balochistan: {
    'Quetta Division': {
      Quetta: ['Quetta City', 'Panjpai', 'Kuchlak', 'Saddar'],
      Pishin: ['Pishin', 'Barshore', 'Karezat', 'Saranan', 'Huramzai'],
      'Killa Abdullah': ['Killa Abdullah', 'Chaman', 'Dobandi', 'Gulistan'],
    },
    'Kalat Division': {
      Kalat: ['Kalat', 'Mangochar', 'Gazg'],
      Khuzdar: ['Khuzdar', 'Wadh', 'Zehri', 'Nal', 'Moola'],
      Mastung: ['Mastung', 'Dasht', 'Khadkocha'],
      Awaran: ['Awaran', 'Mashkai', 'Jhal Jhao'],
      Lasbela: ['Uthal', 'Bela', 'Dureji', 'Gadani', 'Hub', 'Kanraj', 'Lakhra', 'Sonmiani'],
      Kharan: ['Kharan', 'Tohumulk', 'Sar Kharan'],
      Washuk: ['Washuk', 'Basima', 'Mashkhel'],
    },
    'Makran Division': {
      Gwadar: ['Gwadar', 'Jiwani', 'Ormara', 'Pasni', 'Suntsar'],
      'Kech (Turbat)': ['Turbat', 'Buleda', 'Dasht', 'Hoshab', 'Mand', 'Tump', 'Balnigwar'],
      Panjgur: ['Panjgur', 'Gichk', 'Paroom', 'Gwargo'],
    },
    'Nasirabad Division': {
      Nasirabad: ['Dera Murad Jamali', 'Chattar', 'Tamboo'],
      Jafarabad: ['Dera Allah Yar', 'Gandakha', 'Sohbatpur (old)'],
      'Jhal Magsi': ['Jhal Magsi', 'Gandawah', 'Mirpur'],
      'Kachhi (Bolan)': ['Dhadar', 'Bhag', 'Balanari', 'Mach', 'Sanni'],
      Sohbatpur: ['Sohbatpur', 'Faridabad', 'Hairdin'],
      'Usta Muhammad': ['Usta Muhammad', 'Manjipur'],
    },
    'Sibi Division': {
      Sibi: ['Sibi', 'Kutmandai', 'Sangan', 'Lehri'],
      Ziarat: ['Ziarat', 'Sanjavi'],
      Harnai: ['Harnai', 'Shahrag'],
      Kohlu: ['Kohlu', 'Kahan', 'Grisani', 'Mawand'],
      'Dera Bugti': ['Dera Bugti', 'Sui', 'Phelawagh', 'Loti'],
    },
    'Zhob Division': {
      Zhob: ['Zhob', 'Ashwat', 'Kakar Khurasan'],
      Sherani: ['Sherani', 'Manikwa'],
      'Killa Saifullah': ['Killa Saifullah', 'Muslim Bagh', 'Loiband'],
      Musakhel: ['Musakhel', 'Kingri', 'Drug'],
    },
    'Loralai Division': {
      Loralai: ['Loralai', 'Bori', 'Mekhtar'],
      Barkhan: ['Barkhan', 'Rakhni'],
      Duki: ['Duki', 'Thal'],
    },
    'Rakhshan Division': {
      Chagai: ['Dalbandin', 'Nokkundi', 'Taftan'],
      Nushki: ['Nushki', 'Dalbandin (border)'],
    },
  },

  'Islamabad Capital Territory': {
    'Islamabad Capital Territory': {
      Islamabad: ['Islamabad City', 'Islamabad Rural', 'Nilore', 'Bara Kahu', 'Tarnol', 'Sihala'],
    },
  },

  'Azad Jammu & Kashmir': {
    'Muzaffarabad Division': {
      Muzaffarabad: ['Muzaffarabad', 'Naseerabad', 'Pattika'],
      'Hattian Bala': ['Hattian Bala', 'Chikar', 'Leepa', 'Chinari'],
      Neelum: ['Athmuqam', 'Sharda', 'Kel'],
    },
    'Poonch Division': {
      'Poonch (Rawalakot)': ['Rawalakot', 'Hajira', 'Thorar', 'Abbaspur'],
      Bagh: ['Bagh', 'Dhirkot', 'Harighel'],
      Haveli: ['Forward Kahuta', 'Khurshidabad', 'Mumtazabad'],
      Sudhanoti: ['Palandri', 'Trarkhal', 'Mang', 'Baloch'],
    },
    'Mirpur Division': {
      Mirpur: ['Mirpur', 'Dadyal', 'Islamgarh'],
      Bhimber: ['Bhimber', 'Samahni', 'Barnala'],
      Kotli: ['Kotli', 'Charhoi', 'Fatehpur Thakiala', 'Khuiratta', 'Sehnsa', 'Nakyal'],
    },
  },

  'Gilgit-Baltistan': {
    'Gilgit Division': {
      Gilgit: ['Gilgit', 'Danyore', 'Juglot'],
      Ghizer: ['Gahkuch', 'Gupis', 'Yasin', 'Ishkoman', 'Punial'],
      Hunza: ['Aliabad', 'Gojal', 'Central Hunza'],
      Nagar: ['Nagar', 'Chalt', 'Minapin'],
    },
    'Baltistan Division': {
      Skardu: ['Skardu', 'Gamba', 'Roundu'],
      Shigar: ['Shigar', 'Basha', 'Braldu'],
      Kharmang: ['Kharmang', 'Tolti'],
      Ghanche: ['Khaplu', 'Mashabrum', 'Daghoni'],
    },
    'Diamer Division': {
      'Diamer (Chilas)': ['Chilas', 'Darel', 'Tangir'],
      Astore: ['Eidgah', 'Shounter', 'Bunji'],
    },
  },
};
