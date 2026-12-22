// Fatura / proforma gibi belgelerde kullanılan firma ve banka bilgileri.
// Telefon veya e-posta eklemek isterseniz aşağıdaki boş alanları doldurun.
export const COMPANY = {
  name: 'Alfa Spor Giyim San. ve Tic. Ltd. Sti.',
  address: 'Meric Mh. MTK Sit. 5746/3 Sk. No:21',
  city: '35090 Bornova / Izmir',
  country: 'Turkey',
  taxOffice: 'Ege V.D.',
  taxNo: '0510031091',
  phone: '',
  email: '',
};

// Para birimine göre banka hesabı. Başka bir para birimi için hesap eklemek isterseniz yeni bir satır ekleyin.
export const BANKS = [
  {
    currency: 'EUR',
    bank: 'Garanti Bankasi - Toptancilar Carsisi Branch',
    holder: 'Alfa Spor Giyim San. ve Tic. Ltd. Sti.',
    iban: 'TR35 0006 2000 2690 0009 0050 99',
    swift: 'TGBATRISXXX',
  },
];
