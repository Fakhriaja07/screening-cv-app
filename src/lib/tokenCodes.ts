// Hash SHA-256 dari kode token Analisis AI yang sah (batch 1, dibuat 2026-11-21).
//
// PERINGATAN — berkas ini HANYA boleh diimpor oleh endpoint server
// api/redeem-token.ts. JANGAN PERNAH mengimpornya dari kode klien
// (src/lib/payment.ts, App.tsx, atau modul browser mana pun): daftar
// hash yang ikut ke bundle publik bisa ditebak paksa secara offline.
//
// Kode asli tidak ada di repo ini dan dipegang pemilik situs di luar
// repo. Pengguna membayar via QRIS, admin memeriksa pembayaran lalu
// memberikan 1 kode; pengguna menukarkan kode di kartu Analisis AI.
// Sejak cutover 2026-11-29 validasi berjalan di SERVER: klien mengirim
// kode ke POST /api/redeem-token, server mencocokkan hash SHA-256
// input (dinormalisasi uppercase) ke daftar ini dan mencatat
// pemakaian secara atomik — lihat redeemTokenOnServer di
// api/redeem-token.ts. src/lib/payment.ts hanya memanggil endpoint
// itu dan mengelola saldo lokal; ia TIDAK memvalidasi kode.

export const TOKEN_CODE_HASHES: readonly string[] = [
  'c5aa1faf6e810e53172762f23f39f96bc8cc5033633c1da6e89606e66cdcec3b',
  '511984b586919ba7ee8ce72cf030e8482f533cf96cbddde160b33ecff6cc9a2b',
  'dbb05076d67a09f1bd6a24e1a48e06ef6ae336b4aa380295540227de51eb71ca',
  'fd33a938aeaf8a5e918be42da1f812b9b3f4b6dc7db12bbd56932419d6463b85',
  'bd7feaffae28ad46c4f9b26ea5788c1451bf1172b96d499619730b42c6938259',
  '2dd9ea2c877c376384cd5a9f086148becf27cd272a1324b60c333e13e6aac92c',
  '5e7d655e8aed5bd36315abb5eaa5339f7d51b3265b866c38f6b60a66fba5563e',
  '2cab97e0d03cbe4141a4ac08cb6dfa0b7acf266ac9286fa6d5afbe29a673c346',
  'd3e6325f3fc4651a92132d4aaf1d2d8931294022dd267a869349b6e4ea9606e6',
  '13e18a3f18f3244483383aabf741ab93388938ede02b77c54161a3fd2ac1958e',
  'eb13718ed5a9c4cd8cbcd3a06702778e7a887e24b601ca0559c895383d915681',
  'dcae9160f442c4f4d3e3b3c9b58916f7148c8120028034a02e765ba9c3a8cb03',
  '4dd77ecddb12007cc61e86bfc318e487bc11a5ea4a9994b6b767400381cac783',
  '8fa2cef63a9f465ad3e4748cb34a6bb4899e7bff8d395b27f260a1be65f7ed43',
  '9c27acf2eea290d30be0c9daf866e7631e92b1268191441b33036bc278001078',
  'cbd3b8e6086b9a2ceffbdb69bb59a28559a79945cb5722878c80b069ac1ab3da',
  'beb35ee22c455f5a106c47b39345a9d2bb154aeb83a577adf12de626fce10d30',
  'bf5dcd297a6fedd5596cdb9147c957ccb8f0e5a35f71bc9c18371e8bd2105606',
  '83ccf0481532c309959a69e0e7b96b6838aca651e97461a8f2e6607b9a53cba7',
  'e2219c46e9ac82fdaf52d771447070a70ae5e9db58dfdcbe9d451e2b8b844758',
  '61a06517f781c45133fd209548a2c6432b9baa3a456a77ec8e351305b5c86e9e',
  'bc58fca30f5da33b8e03784b5ad2b47ef39690e4ee42ea5e95a94f10b15036fa',
  '0e356cc66b55a23625164fe280d99a8b852a740eadad032a26c45257b29bcc37',
  '9eddba53e0d6564371f3211dd9260e5fe96e45704d04201d607a11a8fe588ec4',
  '0e57c329eb736457274b3fe31cd622db415c5b8cd4ad4577038344edfbb2f262',
  '22f5f698387d486b7af6afa61b119677ab476f5502ef9322abe5736f0835496a',
  '18eb7bda9854ef5a7e89e1f3b6babde8d4c95635633fd1a437684e7087ad1797',
  '798a77ecb4f483f29ad413ee8adfa692d4aa96fa830cfc615dc49f0c9bf9bb1f',
  'e040a816f81a0d4aca3da5ca68683180fb4a0ee09ba95c0325a7c0ab927a6b9f',
  '70f717b8240d5224b59a797d40579f5878b08a749bd14d91cc938313047a0281',
  '3bd2a9c620b480294226c9cbf23f8bc4c8dbb91fb4c5a961e905c94db630cf0c',
  'd1d3f7eeeba23bb1774120e280ca3d7a94983e36067e2919b45a95a9ee298db0',
  '968ec965773b218a6c323d2a70168f9a0e80c04786fea70a7f1298e8379869e2',
  '4f70815920809882ec51def36a369b413f39d6a4193b1c5d72b44790e0ec30fc',
  '335a21719f9a70ccfdaff11eeb27030687872aa5d75ceb56e9ff244b3738b58a',
  '35a1df7fcd3c0d09401fc3b73841fbb0b9a2e9c4f27d6399efc301fcd2aea188',
  '658bbc1b68906976bbac343a0d9737c500a21bd0d3c521231d9618204d8db56b',
  'e60d6a1b272a3c0f8ee61cc3f50189f13d7a76d85d4b35e11feb3ce5dfa553a7',
  '22c19136739340385f4f34371f55479d303c548d9cb666ab57dd79295aae210f',
  '32107f999910eeeed3464c7240e6669f4eb1df888b4b9ea1135b79ad613d693a',
  'bfaad664214e2654cfd110553ab97e8f99dafbdd07b2847757e3ed04739df6dd',
  '59356d559e73efc29fd89aee701b3c4dfa4c1b078fef88f3a3c13c72c819b35f',
  '464621994165fa56a96cabbbbee67a4ded3893f7725cdc36129b5a7777db1996',
  '2cd2b8e6c05bc07f7f6fc8e47e30e5ab3fe1d2edda9dffe81d96593f025c422a',
  'f55137708d07f8c32d2ad706401bfd3fc4fe89bff68565c88049777e2870566a',
  'd22b331092e8dfd5085e542b8d915e39b2d62eb2f8a7ca58539124c38b4bf0c9',
  'b940472f193a370eb1c982fda8cccdcba5f546e79296d359658abdfdc892c67e',
  'd0799859558324cf7ca925e0469efc0c1018119196c3c5d0207dc5e26ac6954c',
  '4612830d757e52620cd2150b16c51ee08ba45fc30a52e804f6afaf2c6782e150',
  'd69ee03dee5670fc3fc26c2488ba7b083140d03230774df93eea1253b83a5a61',
]
