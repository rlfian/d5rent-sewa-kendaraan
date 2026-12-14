// DriveFive business settings: delivery/pick-up, add-ons and security deposit.
// Defaults are applied when a key is missing, so databases created before these
// settings existed keep working; the admin can change every value in Pengaturan.

export const BUSINESS_DEFAULTS = {
  deposit_jaminan: 500000,
  biaya_antar: 75000,
  biaya_jemput: 75000,
  harga_addon_kursi_anak: 35000,
  harga_addon_proteksi: 50000,
  harga_addon_etoll: 100000,
  // Placeholder until the owner fills in the real garage address in Pengaturan.
  alamat_garasi: 'Kota Bandung, Jawa Barat',
  area_layanan: 'Kota Bandung, Kab. Bandung, Cimahi, dan Sumedang (Jatinangor)'
};

export const BUSINESS_NUMERIC_LIMITS = {
  deposit_jaminan: [0, 10_000_000],
  biaya_antar: [0, 2_000_000],
  biaya_jemput: [0, 2_000_000],
  harga_addon_kursi_anak: [0, 1_000_000],
  harga_addon_proteksi: [0, 1_000_000],
  harga_addon_etoll: [0, 2_000_000]
};

export const BUSINESS_TEXT_LIMITS = { alamat_garasi: 200, area_layanan: 200 };

export function applyBusinessDefaults(settings) {
  for (const [k, v] of Object.entries(BUSINESS_DEFAULTS)) {
    if (settings[k] === undefined || settings[k] === null || settings[k] === '') settings[k] = v;
  }
  return settings;
}

// Add-on catalogue. `per_hari` add-ons are charged per rental day (and again on
// extension); the rest are charged once per reservation.
export function addonCatalog(settings) {
  return [
    { kode: 'kursi_anak', nama: 'Kursi Anak (Car Seat)', harga: Number(settings.harga_addon_kursi_anak), per_hari: true },
    { kode: 'proteksi', nama: 'Proteksi Ekstra (tanggungan kerusakan ringan maks. Rp 1 jt)', harga: Number(settings.harga_addon_proteksi), per_hari: true },
    { kode: 'etoll', nama: 'Kartu e-Toll Terisi Rp 100.000', harga: Number(settings.harga_addon_etoll), per_hari: false }
  ];
}

// Prices delivery/pick-up and add-ons for a booking. Throws { code, message } on invalid input.
export function computeServices(settings, { durasiHari, layananAntar, alamatAntar, layananJemput, alamatJemput, addons }) {
  const antar = Boolean(layananAntar);
  const jemput = Boolean(layananJemput);
  const cleanAntar = antar ? String(alamatAntar || '').trim() : '';
  const cleanJemput = jemput ? String(alamatJemput || '').trim() : '';
  if (antar && (cleanAntar.length < 10 || cleanAntar.length > 300)) {
    throw { code: 'INVALID_ADDRESS', message: 'Alamat antar wajib diisi lengkap (10–300 karakter).' };
  }
  if (jemput && (cleanJemput.length < 10 || cleanJemput.length > 300)) {
    throw { code: 'INVALID_ADDRESS', message: 'Alamat jemput wajib diisi lengkap (10–300 karakter).' };
  }
  const biayaAntar = antar ? Number(settings.biaya_antar) : 0;
  const biayaJemput = jemput ? Number(settings.biaya_jemput) : 0;

  const catalog = addonCatalog(settings);
  const wanted = [...new Set(Array.isArray(addons) ? addons.map(String) : [])];
  const lines = [];
  for (const kode of wanted) {
    const item = catalog.find((c) => c.kode === kode);
    if (!item) throw { code: 'INVALID_ADDON', message: `Layanan tambahan "${kode}" tidak dikenal.` };
    const subtotal = item.per_hari ? item.harga * durasiHari : item.harga;
    lines.push({ kode: item.kode, nama: item.nama, harga: item.harga, per_hari: item.per_hari, subtotal });
  }
  const biayaAddon = lines.reduce((s, l) => s + l.subtotal, 0);
  const biayaAddonHarian = lines.filter((l) => l.per_hari).reduce((s, l) => s + l.harga, 0);

  return {
    layananAntar: antar,
    alamatAntar: cleanAntar || null,
    layananJemput: jemput,
    alamatJemput: cleanJemput || null,
    biayaAntar,
    biayaJemput,
    biayaAntarJemput: biayaAntar + biayaJemput,
    addonLines: lines,
    biayaAddon,
    biayaAddonHarian,
    depositJaminan: Number(settings.deposit_jaminan)
  };
}
