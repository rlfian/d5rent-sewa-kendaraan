// Core transaction engine implementing PRD v6.3 business rules deterministically

export function ms(iso) {
  return new Date(iso).getTime();
}

export function getBufferMs(db) {
  return Number(db.pengaturan_sistem.buffer_time_menit ?? 180) * 60_000;
}

export function cleanupExpiredInPlace(db, { kendaraanId = null, pelangganId = null, kuponId = null } = {}) {
  const now = Date.now();
  let changed = false;

  for (const r of db.reservasi) {
    if (r.status_reservasi !== 'menunggu_pembayaran') continue;
    if (ms(r.batas_bayar) > now) continue;
    const matchAll = kendaraanId === null && pelangganId === null && kuponId === null;
    const matches = matchAll ||
      (kendaraanId && r.kendaraan_id === kendaraanId) ||
      (pelangganId && r.pelanggan_id === pelangganId) ||
      (kuponId && r.kupon_id === kuponId);
    if (!matches) continue;

    r.status_reservasi = 'dibatalkan';
    r.jenis_pembatalan = 'expired';
    r.alasan_batal = 'Batas waktu pembayaran 30 menit terlewati';
    r.updated_at = new Date(now).toISOString();
    if (r.kupon_id) {
      const k = db.kupon_promo.find((x) => x.id === r.kupon_id);
      if (k && k.kuota_terpakai > 0) k.kuota_terpakai -= 1;
    }
    changed = true;
  }

  for (const ext of db.perpanjangan_sewa) {
    if (ext.status_perpanjangan === 'menunggu_pembayaran' && ms(ext.batas_bayar) <= now) {
      ext.status_perpanjangan = 'dibatalkan';
      changed = true;
    }
  }
  return changed;
}

export function effectiveEndMs(db, r, nowMs = Date.now()) {
  if (r.status_reservasi === 'selesai') {
    const ret = db.pengembalian.find((p) => p.reservasi_id === r.id);
    return ret ? ms(ret.waktu_kembali_aktual) : ms(r.waktu_selesai);
  }
  let endMs = ms(r.waktu_selesai);
  if (r.status_reservasi === 'sedang_disewa') {
    endMs = Math.max(endMs, nowMs);
    const pendingExt = db.perpanjangan_sewa.find(
      (e) => e.reservasi_id === r.id && e.status_perpanjangan === 'menunggu_pembayaran' && ms(e.batas_bayar) > nowMs
    );
    if (pendingExt) endMs = Math.max(endMs, ms(pendingExt.waktu_selesai_baru));
  }
  return endMs;
}

export function isReservationBlockingStatus(db, r, nowMs = Date.now()) {
  if (['menunggu_verifikasi_kyc', 'dikonfirmasi', 'sedang_disewa', 'selesai'].includes(r.status_reservasi)) {
    return true;
  }
  if (r.status_reservasi === 'menunggu_pembayaran') {
    return ms(r.batas_bayar) > nowMs;
  }
  return false;
}

export function hasVehicleOverlap(db, kendaraanId, reqStartMs, reqEndMs, excludeReservasiId = null) {
  const nowMs = Date.now();
  const bufferMs = getBufferMs(db);
  const reqEndWithBuf = reqEndMs + bufferMs;

  for (const r of db.reservasi) {
    if (r.kendaraan_id !== kendaraanId) continue;
    if (excludeReservasiId && r.id === excludeReservasiId) continue;
    if (!isReservationBlockingStatus(db, r, nowMs)) continue;

    const exStart = ms(r.waktu_mulai);
    const exEndWithBuf = effectiveEndMs(db, r, nowMs) + bufferMs;
    if (exStart < reqEndWithBuf && exEndWithBuf > reqStartMs) {
      return { conflict: true, type: 'reservasi', kode_booking: r.kode_booking, status: r.status_reservasi };
    }
  }

  for (const m of db.jadwal_perawatan) {
    if (m.kendaraan_id !== kendaraanId) continue;
    if (!['terjadwal', 'berlangsung'].includes(m.status)) continue;
    const mStart = ms(m.waktu_mulai);
    const mEnd = m.status === 'berlangsung' ? Math.max(ms(m.waktu_selesai), nowMs) : ms(m.waktu_selesai);
    if (mStart < reqEndWithBuf && mEnd > reqStartMs) {
      return { conflict: true, type: 'perawatan', jenis_perawatan: m.jenis_perawatan };
    }
  }
  return { conflict: false };
}

export function hasDriverOverlap(db, supirId, reqStartMs, reqEndMs, excludeReservasiId = null) {
  const nowMs = Date.now();
  const bufferMs = getBufferMs(db);
  const reqEndWithBuf = reqEndMs + bufferMs;

  for (const r of db.reservasi) {
    if (r.supir_id !== supirId) continue;
    if (excludeReservasiId && r.id === excludeReservasiId) continue;
    if (!isReservationBlockingStatus(db, r, nowMs)) continue;
    const exStart = ms(r.waktu_mulai);
    const exEndWithBuf = effectiveEndMs(db, r, nowMs) + bufferMs;
    if (exStart < reqEndWithBuf && exEndWithBuf > reqStartMs) return true;
  }
  return false;
}

export function computePriceBreakdown(db, { kendaraan, startIso, endIso, denganSupir = false, supirTarif = 150000, kodePromo = '', pelangganId = null }) {
  const startMs = ms(startIso);
  const endMs = ms(endIso);
  const totalMenit = Math.round((endMs - startMs) / 60_000);
  const durasiHari = Math.max(1, Math.ceil(totalMenit / 1440));
  const tarifHarian = Number(kendaraan.tarif_harian);
  const biayaDasar = durasiHari * tarifHarian;

  // Precedence: vehicle > category > global
  const scopedRules = db.aturan_tarif.filter((a) => {
    if (!a.aktif) return false;
    if (a.kendaraan_id === kendaraan.id) return true;
    if (a.kendaraan_id === null && a.kategori_id === kendaraan.kategori_id) return true;
    if (a.kendaraan_id === null && a.kategori_id === null) return true;
    return false;
  });

  const scopeRank = (a) => (a.kendaraan_id ? 3 : a.kategori_id ? 2 : 1);
  const peakRules = scopedRules.filter((a) => a.tipe_aturan === 'peak_multiplier' && a.waktu_mulai && a.waktu_selesai);
  const bestPeakRank = peakRules.length ? Math.max(...peakRules.map(scopeRank)) : 0;
  const candidatePeaks = peakRules.filter((a) => scopeRank(a) === bestPeakRank);

  let peakPenyesuaian = 0;
  let appliedPeakNames = [];
  for (let k = 0; k < durasiHari; k++) {
    const blockStart = startMs + k * 86400_000;
    const blockEnd = blockStart + 86400_000;
    let maxPctForBlock = 0;
    let peakName = null;
    for (const p of candidatePeaks) {
      const pStart = ms(p.waktu_mulai);
      const pEnd = ms(p.waktu_selesai);
      const overlapHrs = Math.max(0, Math.min(blockEnd, pEnd) - Math.max(blockStart, pStart)) / 3600_000;
      if (overlapHrs >= 12 && Number(p.persentase_penyesuaian) > maxPctForBlock) {
        maxPctForBlock = Number(p.persentase_penyesuaian);
        peakName = p.nama_aturan;
      }
    }
    if (maxPctForBlock > 0) {
      peakPenyesuaian += Math.round((maxPctForBlock / 100) * tarifHarian);
      if (peakName && !appliedPeakNames.includes(peakName)) appliedPeakNames.push(peakName);
    }
  }

  // Duration discount: pick highest min_hari satisfied (non-stacking)
  const durRules = scopedRules.filter((a) => a.tipe_aturan === 'diskon_durasi' && durasiHari >= (a.min_hari || 1));
  const bestDurRank = durRules.length ? Math.max(...durRules.map(scopeRank)) : 0;
  const candidateDurs = durRules
    .filter((a) => scopeRank(a) === bestDurRank)
    .sort((a, b) => (b.min_hari || 0) - (a.min_hari || 0));
  const chosenDiscount = candidateDurs[0] || null;
  const diskonDurasiNilai = chosenDiscount
    ? Math.round((Number(chosenDiscount.persentase_penyesuaian) / 100) * biayaDasar)
    : 0; // negative number

  const penyesuaianTarifSnapshot = peakPenyesuaian + diskonDurasiNilai;
  const biayaSupir = denganSupir ? durasiHari * Number(supirTarif) : 0;
  const subtotalSebelumKupon = Math.max(0, biayaDasar + penyesuaianTarifSnapshot + biayaSupir);

  // Coupon check
  let kupon = null;
  let diskonKupon = 0;
  let kuponError = null;
  if (kodePromo && kodePromo.trim()) {
    const code = kodePromo.trim().toUpperCase();
    const found = db.kupon_promo.find((k) => k.kode_promo.toUpperCase() === code && !k.deleted_at);
    const nowMs = Date.now();
    if (!found || !found.aktif || nowMs < ms(found.berlaku_mulai) || nowMs > ms(found.berlaku_selesai)) {
      kuponError = 'Kode promo tidak valid atau sudah tidak berlaku.';
    } else if (durasiHari < found.min_durasi_hari) {
      kuponError = `Promo ${code} memerlukan minimal sewa ${found.min_durasi_hari} hari.`;
    } else if (found.kuota_maks !== null && found.kuota_terpakai >= found.kuota_maks) {
      kuponError = `Kuota promo ${code} sudah habis.`;
    } else {
      const userUses = pelangganId
        ? db.reservasi.filter((r) => r.pelanggan_id === pelangganId && r.kupon_id === found.id && r.status_reservasi !== 'dibatalkan').length
        : 0;
      if (pelangganId && userUses >= found.batas_per_user) {
        kuponError = `Batas pemakaian promo ${code} per akun sudah tercapai.`;
      } else {
        kupon = found;
        if (found.tipe_diskon === 'persen') {
          diskonKupon = Math.round((Number(found.nilai_diskon) / 100) * subtotalSebelumKupon);
          if (found.maks_potongan) diskonKupon = Math.min(diskonKupon, Number(found.maks_potongan));
        } else {
          diskonKupon = Number(found.nilai_diskon);
        }
        diskonKupon = Math.min(subtotalSebelumKupon, Math.max(0, diskonKupon));
      }
    }
  }

  const totalBiayaSewa = Math.max(0, subtotalSebelumKupon - diskonKupon);
  return {
    totalMenit,
    durasiHari,
    isKelipatan24: totalMenit % 1440 === 0,
    tarifHarian,
    biayaDasar,
    peakPenyesuaian,
    appliedPeakNames,
    diskonDurasiNama: chosenDiscount ? chosenDiscount.nama_aturan : null,
    diskonDurasiNilai,
    penyesuaianTarifSnapshot,
    biayaSupir,
    tarifSupirSnapshot: denganSupir ? Number(supirTarif) : 0,
    kupon,
    diskonKupon,
    kuponError,
    totalBiayaSewa
  };
}

export function calculateLateFine({
  waktuSelesaiIso,
  waktuKembaliIso,
  tarifHarianSnapshot,
  gracePeriodMenit,
  persenDendaPerJam,
  persenCapDendaHarian
}) {
  const diffMin = Math.max(0, Math.floor((ms(waktuKembaliIso) - ms(waktuSelesaiIso)) / 60_000));
  if (diffMin <= gracePeriodMenit) {
    return { menitTerlambat: diffMin, dendaKeterlambatan: 0 };
  }
  const blokHari = Math.floor(diffMin / 1440);
  const sisaJam = Math.ceil((diffMin % 1440) / 60);
  const capHarian = (persenCapDendaHarian / 100) * tarifHarianSnapshot;
  const dendaPerJam = (persenDendaPerJam / 100) * tarifHarianSnapshot;
  const dendaKeterlambatan = Math.round(blokHari * capHarian + Math.min(sisaJam * dendaPerJam, capHarian));
  return { menitTerlambat: diffMin, dendaKeterlambatan };
}
