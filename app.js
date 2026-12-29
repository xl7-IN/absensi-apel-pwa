/**
 * Antarmuka PWA Absensi Apel - RSUD dr. R. Soetijono Blora
 *
 * Ganti nilai API_URL di bawah dengan URL Web App Google Apps Script
 * yang berakhiran /exec setelah proses Deploy selesai.
 */
const API_URL = 'https://script.google.com/macros/s/AKfycbxILd_h-NKbALzgZbKS-A9jdYp9Tc4_Su2kSnblalR-8bvn4kHp1_2skzs70DI-2hGm/exec';

const DEVICE_STORAGE_KEY = 'rsud_blora_apel_device_id';
const IDB_NAME = 'rsud_blora_apel_db';
const IDB_STORE = 'meta';
const IOS_HINT_DISMISS_KEY = 'rsud_blora_ios_hint_dismissed';

const state = {
  deviceId: '',
  deviceInfo: '',
  publicInfo: null,
  serverOffsetMs: 0,
  clockTimer: null,
  gps: null,
  gpsCheck: null,
  gpsVerified: false,
  cameraStream: null,
  photoDataUrl: '',
  photoSizeBytes: 0,
  deferredInstallPrompt: null,
  isSubmitting: false,
  adminPin: '',
  adminData: null
};

const el = {};

document.addEventListener('DOMContentLoaded', () => {
  bindElements();
  bindEvents();
  registerServiceWorker();
  updateNetworkBadge();
  updateGreeting();
  initInstallPrompts();
  initDeviceIdentity().then(() => {
    el.deviceIdPreview.textContent = state.deviceId.slice(0, 8) + '...';
  });
  updateStepAndSubmitUI();
  loadPublicInfo();
  startClockLoop();
});

window.addEventListener('online', () => {
  updateNetworkBadge();
  loadPublicInfo();
});

window.addEventListener('offline', () => {
  updateNetworkBadge();
});

window.addEventListener('pagehide', stopCamera);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopCamera();
});

function bindElements() {
  const ids = [
    'appContainer', 'instansiTitle', 'greetingText', 'networkBadge', 'serverClock',
    'installBanner', 'btnInstallApp', 'iosInstallHint', 'btnDismissIosHint',
    'configWarningBanner', 'announcementBanner',
    'tabBtnPresensi', 'tabBtnAdmin', 'viewPresensi', 'viewAdmin',
    'btnRefreshInfo', 'sessionDate', 'sessionName', 'sessionStatusBadge', 'sessionCountdown',
    'stepCardNip', 'stepCardGps', 'stepCardPhoto',
    'stepStateNip', 'stepStateGps', 'stepStatePhoto', 'gpsInfoSummary',
    'presensiForm', 'nipInput', 'deviceIdPreview',
    'btnCheckGps', 'gpsStatusText', 'gpsDistanceText', 'gpsAccuracyText',
    'btnOpenCamera', 'btnCloseCamera', 'cameraStage', 'cameraVideo', 'btnCapturePhoto',
    'photoPreviewWrap', 'photoPreviewImg', 'photoSizeText', 'btnRetakePhoto', 'compressCanvas',
    'formFeedback', 'btnSubmitPresensi', 'submitHintText',
    'receiptCard', 'receiptCheckSvg', 'receiptContent',
    'adminLoginCard', 'adminLoginForm', 'adminPinInput', 'btnAdminLogin', 'adminLoginFeedback',
    'adminPanel', 'btnExportPresensiCsv', 'btnExportBelumCsv', 'btnAdminLogout',
    'filterTanggal', 'filterUnit', 'filterSesi', 'filterStatus', 'btnApplyFilter',
    'statAktif', 'statHadir', 'statTerlambat', 'statBelum', 'adminFeedback',
    'presensiTableBody', 'belumHadirTableBody', 'adminLogTableBody'
  ];
  ids.forEach((id) => {
    el[id] = document.getElementById(id);
  });
}

function bindEvents() {
  el.tabBtnPresensi.addEventListener('click', () => switchTab('presensi'));
  el.tabBtnAdmin.addEventListener('click', () => switchTab('admin'));
  el.btnRefreshInfo.addEventListener('click', loadPublicInfo);

  el.nipInput.addEventListener('input', () => {
    el.nipInput.value = el.nipInput.value.replace(/\D+/g, '').slice(0, 18);
    updateStepAndSubmitUI();
  });

  el.btnCheckGps.addEventListener('click', fetchAndVerifyGps);
  el.btnOpenCamera.addEventListener('click', openCamera);
  el.btnCloseCamera.addEventListener('click', stopCamera);
  el.btnCapturePhoto.addEventListener('click', captureAndCompressPhoto);
  el.btnRetakePhoto.addEventListener('click', () => {
    clearPhoto();
    openCamera();
  });

  el.presensiForm.addEventListener('submit', handleSubmitPresensi);

  el.adminLoginForm.addEventListener('submit', handleAdminLogin);
  el.btnApplyFilter.addEventListener('click', loadAdminDashboard);
  el.btnAdminLogout.addEventListener('click', handleAdminLogout);
  el.btnExportPresensiCsv.addEventListener('click', exportPresensiCsv);
  el.btnExportBelumCsv.addEventListener('click', exportBelumHadirCsv);

  el.btnInstallApp.addEventListener('click', triggerInstallPrompt);
  el.btnDismissIosHint.addEventListener('click', () => {
    try {
      localStorage.setItem(IOS_HINT_DISMISS_KEY, '1');
    } catch (e) {}
    el.iosInstallHint.classList.add('hidden');
  });
}

/* ==================== SERVICE WORKER & INSTALASI PWA ==================== */

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch((err) => {
      console.warn('Pendaftaran Service Worker gagal:', err);
    });
  }
}

function initInstallPrompts() {
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;

  if (isStandalone) return;

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    state.deferredInstallPrompt = event;
    el.installBanner.classList.remove('hidden');
  });

  window.addEventListener('appinstalled', () => {
    state.deferredInstallPrompt = null;
    el.installBanner.classList.add('hidden');
  });

  const ua = navigator.userAgent || '';
  const isIos = /iPad|iPhone|iPod/.test(ua) && !window.MSStream;
  const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
  let dismissed = false;
  try {
    dismissed = localStorage.getItem(IOS_HINT_DISMISS_KEY) === '1';
  } catch (e) {}

  if (isIos && isSafari && !dismissed) {
    el.iosInstallHint.classList.remove('hidden');
  }
}

async function triggerInstallPrompt() {
  if (!state.deferredInstallPrompt) return;
  state.deferredInstallPrompt.prompt();
  await state.deferredInstallPrompt.userChoice;
  state.deferredInstallPrompt = null;
  el.installBanner.classList.add('hidden');
}

/* ==================== NAVIGASI & STATUS JARINGAN ==================== */

function switchTab(tab) {
  if (tab === 'presensi') {
    document.body.classList.remove('view-admin-active');
    el.tabBtnPresensi.classList.add('active');
    el.tabBtnPresensi.setAttribute('aria-selected', 'true');
    el.tabBtnAdmin.classList.remove('active');
    el.tabBtnAdmin.setAttribute('aria-selected', 'false');
    el.viewPresensi.classList.remove('hidden');
    el.viewAdmin.classList.add('hidden');
    el.appContainer.classList.remove('wide');
    updateStepAndSubmitUI();
  } else {
    stopCamera();
    document.body.classList.add('view-admin-active');
    el.tabBtnAdmin.classList.add('active');
    el.tabBtnAdmin.setAttribute('aria-selected', 'true');
    el.tabBtnPresensi.classList.remove('active');
    el.tabBtnPresensi.setAttribute('aria-selected', 'false');
    el.viewAdmin.classList.remove('hidden');
    el.viewPresensi.classList.add('hidden');
    el.appContainer.classList.add('wide');
  }
}

function updateNetworkBadge() {
  if (navigator.onLine) {
    el.networkBadge.textContent = 'Terhubung';
    el.networkBadge.className = 'pill pill-online';
  } else {
    el.networkBadge.textContent = 'Luring';
    el.networkBadge.className = 'pill pill-offline';
  }
  if (el.btnSubmitPresensi) {
    updateStepAndSubmitUI();
  }
}

function isApiConfigured() {
  return API_URL && API_URL.startsWith('https://script.google.com/');
}

async function apiPost(payload) {
  if (!isApiConfigured()) {
    throw new Error('URL Web App Apps Script belum diisi pada berkas app.js.');
  }
  if (!navigator.onLine) {
    throw new Error('Tidak ada koneksi internet. Presensi tidak disimpan secara luring. Hubungkan ke jaringan lalu coba kembali.');
  }

  let response;
  try {
    response = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8'
      },
      body: JSON.stringify(payload),
      cache: 'no-store'
    });
  } catch (err) {
    throw new Error('Gagal menghubungi server presensi. Periksa koneksi internet Anda atau coba beberapa saat lagi.');
  }

  let json;
  try {
    json = await response.json();
  } catch (err) {
    throw new Error('Respons server tidak valid. Pastikan Web App di-deploy dengan akses Anyone.');
  }

  if (!json.ok) {
    throw new Error(json.error || 'Permintaan ditolak oleh server.');
  }
  return json.data;
}

/* ==================== KUNCI PERANGKAT (localStorage + IndexedDB) ==================== */

async function initDeviceIdentity() {
  let lsId = '';
  try {
    lsId = localStorage.getItem(DEVICE_STORAGE_KEY) || '';
  } catch (e) {}

  let idbId = '';
  try {
    idbId = await readIdbDeviceId();
  } catch (e) {}

  let chosen = lsId || idbId;
  if (!chosen) {
    chosen = generateUuid();
  }

  try {
    localStorage.setItem(DEVICE_STORAGE_KEY, chosen);
  } catch (e) {}

  try {
    await writeIdbDeviceId(chosen);
  } catch (e) {}

  state.deviceId = chosen;
  state.deviceInfo = buildDeviceInfo();
}

function generateUuid() {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') {
    return window.crypto.randomUUID();
  }
  if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return 'dev-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 14);
}

function openMetaDb() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('IndexedDB tidak tersedia'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readIdbDeviceId() {
  const db = await openMetaDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).get(DEVICE_STORAGE_KEY);
    req.onsuccess = () => resolve(req.result || '');
    req.onerror = () => reject(req.error);
  });
}

async function writeIdbDeviceId(val) {
  const db = await openMetaDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(val, DEVICE_STORAGE_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function buildDeviceInfo() {
  const ua = navigator.userAgent || '';
  let os = 'Perangkat Lain';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac OS/i.test(ua)) os = 'macOS';

  let browser = 'Browser';
  if (/Edg/i.test(ua)) browser = 'Edge';
  else if (/Chrome|CriOS/i.test(ua)) browser = 'Chrome';
  else if (/Safari/i.test(ua)) browser = 'Safari';
  else if (/Firefox|FxiOS/i.test(ua)) browser = 'Firefox';

  return `${os} ${browser} (${screen.width}x${screen.height})`;
}

/* ==================== INFORMASI SESI, SAPAAN & JAM WIB ==================== */

async function loadPublicInfo() {
  if (!isApiConfigured()) {
    showBanner(el.configWarningBanner, 'URL Web App Google Apps Script belum dimasukkan pada konstanta API_URL di berkas app.js.');
    el.sessionName.textContent = 'Belum Terhubung';
    el.sessionStatusBadge.textContent = 'Menunggu Konfigurasi';
    el.sessionStatusBadge.className = 'badge badge-danger';
    updateStepAndSubmitUI();
    return;
  }

  try {
    const data = await apiPost({ action: 'get_public_info' });
    state.publicInfo = data;
    state.serverOffsetMs = data.epochMs - Date.now();

    el.instansiTitle.textContent = data.namaInstansi;
    el.sessionDate.textContent = data.tanggalServer;

    if (!data.terkonfigurasi) {
      showBanner(el.configWarningBanner, data.pesanKonfigurasi);
    } else {
      el.configWarningBanner.classList.add('hidden');
    }

    if (data.pengumuman) {
      showBanner(el.announcementBanner, data.pengumuman);
    } else {
      el.announcementBanner.classList.add('hidden');
    }

    if (!el.filterTanggal.value) {
      el.filterTanggal.value = data.tanggalServer;
    }

    updateGreeting();
    renderSessionStatus();
  } catch (err) {
    el.sessionName.textContent = 'Gagal Memuat';
    el.sessionStatusBadge.textContent = 'Luring / Gangguan';
    el.sessionStatusBadge.className = 'badge badge-danger';
    el.sessionCountdown.textContent = '-';
    showFeedback(el.formFeedback, err.message, 'error');
    updateStepAndSubmitUI();
  }
}

function getSyncedNow() {
  return new Date(Date.now() + state.serverOffsetMs);
}

function getTimeGreeting(dateObj) {
  let hour = dateObj.getHours();
  try {
    const hStr = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      hour12: false
    }).format(dateObj);
    hour = parseInt(hStr, 10);
  } catch (e) {}

  if (hour >= 4 && hour < 11) return 'Selamat pagi';
  if (hour >= 11 && hour < 15) return 'Selamat siang';
  if (hour >= 15 && hour < 18) return 'Selamat sore';
  return 'Selamat malam';
}

function updateGreeting() {
  if (!el.greetingText) return;
  el.greetingText.textContent = getTimeGreeting(getSyncedNow());
}

function formatWibClock(dateObj) {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).format(dateObj).replace(/\./g, ':') + ' WIB';
  } catch (e) {
    return dateObj.toTimeString().slice(0, 8) + ' WIB';
  }
}

function formatDuration(totalSec) {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}j ${String(m).padStart(2, '0')}m ${String(sec).padStart(2, '0')}d`;
  return `${String(m).padStart(2, '0')}m ${String(sec).padStart(2, '0')}d`;
}

function renderSessionStatus() {
  const info = state.publicInfo;
  if (!info) {
    updateStepAndSubmitUI();
    return;
  }

  if (info.sesiAktif) {
    const s = info.sesiAktif;
    el.sessionName.textContent = `${s.nama} (${s.mulai}-${s.tutup})`;
    if (s.sisaDetik <= 0) {
      el.sessionStatusBadge.textContent = 'Ditutup';
      el.sessionStatusBadge.className = 'badge badge-danger';
      el.sessionCountdown.textContent = '00m 00d';
    } else if (s.sisaTepatWaktuDetik > 0) {
      el.sessionStatusBadge.textContent = 'Dibuka - Tepat Waktu';
      el.sessionStatusBadge.className = 'badge badge-ok';
      el.sessionCountdown.textContent = `${formatDuration(s.sisaDetik)} (sisa tepat waktu ${formatDuration(s.sisaTepatWaktuDetik)})`;
    } else {
      el.sessionStatusBadge.textContent = 'Dibuka - Terlambat';
      el.sessionStatusBadge.className = 'badge badge-warn';
      el.sessionCountdown.textContent = formatDuration(s.sisaDetik);
    }
  } else if (info.sesiBerikutnya) {
    const b = info.sesiBerikutnya;
    el.sessionName.textContent = `${b.nama} (buka ${b.mulai})`;
    el.sessionStatusBadge.textContent = 'Belum Dibuka';
    el.sessionStatusBadge.className = 'badge badge-neutral';
    el.sessionCountdown.textContent = `Mulai ${formatDuration(b.mulaiDalamDetik)}`;
  } else {
    el.sessionName.textContent = info.hariIniAktif ? 'Berakhir' : 'Bukan Hari Apel';
    el.sessionStatusBadge.textContent = 'Ditutup';
    el.sessionStatusBadge.className = 'badge badge-danger';
    el.sessionCountdown.textContent = '-';
  }

  updateStepAndSubmitUI();
}

function startClockLoop() {
  if (state.clockTimer) clearInterval(state.clockTimer);
  state.clockTimer = setInterval(() => {
    const now = getSyncedNow();
    el.serverClock.textContent = formatWibClock(now);
    updateGreeting();
    const info = state.publicInfo;
    if (info && info.sesiAktif) {
      info.sesiAktif.sisaDetik = Math.max(0, info.sesiAktif.sisaDetik - 1);
      info.sesiAktif.sisaTepatWaktuDetik = Math.max(0, info.sesiAktif.sisaTepatWaktuDetik - 1);
      renderSessionStatus();
    } else if (info && info.sesiBerikutnya) {
      info.sesiBerikutnya.mulaiDalamDetik = Math.max(0, info.sesiBerikutnya.mulaiDalamDetik - 1);
      if (info.sesiBerikutnya.mulaiDalamDetik === 0) {
        loadPublicInfo();
      } else {
        renderSessionStatus();
      }
    }
  }, 1000);
}

/* ==================== VALIDASI VISUAL LANGKAH & TOMBOL KIRIM ==================== */

function updateStepAndSubmitUI() {
  if (!el.btnSubmitPresensi) return;

  const nipValid = el.nipInput.value.replace(/\D+/g, '').trim().length === 18;
  const gpsValid = Boolean(state.gps && state.gpsVerified);
  const photoValid = Boolean(state.photoDataUrl);

  el.stepCardNip.classList.toggle('is-valid', nipValid);
  el.stepStateNip.textContent = nipValid ? 'Valid - 18 digit lengkap' : 'Belum lengkap';

  el.stepCardGps.classList.toggle('is-valid', gpsValid);
  el.stepStateGps.textContent = gpsValid ? 'Valid - Dalam radius apel' : 'Periksa GPS';
  if (el.gpsInfoSummary) {
    el.gpsInfoSummary.textContent = gpsValid
      ? 'Sinyal GPS aktif dan posisi Anda tervalidasi di dalam radius halaman apel.'
      : 'Aktifkan lokasi akurasi tinggi dan berada di area terbuka halaman apel sebelum memeriksa lokasi.';
  }

  el.stepCardPhoto.classList.toggle('is-valid', photoValid);
  el.stepStatePhoto.textContent = photoValid ? 'Valid - Swafoto siap dikirim' : 'Belum diambil';

  const sesiDibuka = Boolean(
    state.publicInfo &&
    state.publicInfo.sesiAktif &&
    state.publicInfo.sesiAktif.sisaDetik > 0
  );

  const missing = [];
  if (!nipValid) missing.push('Isi NIP');
  if (!gpsValid) missing.push('Cek Lokasi');
  if (!photoValid) missing.push('Swafoto');

  const canSubmit =
    isApiConfigured() &&
    navigator.onLine &&
    sesiDibuka &&
    nipValid &&
    gpsValid &&
    photoValid &&
    !state.isSubmitting;

  el.btnSubmitPresensi.disabled = !canSubmit;

  if (!el.submitHintText) return;
  el.submitHintText.classList.remove('is-ready');

  if (state.isSubmitting) {
    el.submitHintText.textContent = 'Sedang mengirim presensi ke server...';
  } else if (!isApiConfigured()) {
    el.submitHintText.textContent = 'URL Web App Apps Script belum dikonfigurasi.';
  } else if (!navigator.onLine) {
    el.submitHintText.textContent = 'Perangkat sedang luring. Sambungkan internet untuk mengirim.';
  } else if (!state.publicInfo) {
    el.submitHintText.textContent = 'Menunggu status sesi apel dari server.';
  } else if (!sesiDibuka) {
    el.submitHintText.textContent = 'Sesi apel sedang ditutup.';
  } else if (missing.length > 0) {
    el.submitHintText.textContent = 'Lengkapi langkah: ' + missing.join(', ');
  } else {
    el.submitHintText.textContent = 'Semua langkah valid. Presensi siap dikirim.';
    el.submitHintText.classList.add('is-ready');
  }
}

/* ==================== GPS & CEK RADIUS SERVER ==================== */

async function fetchAndVerifyGps() {
  if (!navigator.geolocation) {
    state.gpsVerified = false;
    el.gpsStatusText.textContent = 'GPS tidak didukung peramban';
    showFeedback(el.formFeedback, 'Perangkat atau peramban ini tidak mendukung Geolocation GPS.', 'error');
    updateStepAndSubmitUI();
    return;
  }

  state.gpsVerified = false;
  updateStepAndSubmitUI();

  el.btnCheckGps.disabled = true;
  el.gpsStatusText.textContent = 'Mencari sinyal GPS akurat...';
  el.gpsDistanceText.textContent = '-';
  el.gpsAccuracyText.textContent = '-';
  hideFeedback(el.formFeedback);

  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      state.gps = {
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        accuracy: pos.coords.accuracy
      };
      el.gpsAccuracyText.textContent = `${Math.round(pos.coords.accuracy)} m`;

      try {
        const res = await apiPost({
          action: 'check_location',
          latitude: state.gps.latitude,
          longitude: state.gps.longitude,
          accuracy: state.gps.accuracy
        });
        state.gpsCheck = res;
        state.gpsVerified = Boolean(res.dalamRadius && res.akurasiValid);
        el.gpsDistanceText.textContent = `${res.jarakMeter} m (batas ${res.radiusMeter} m)`;
        el.gpsAccuracyText.textContent = `${res.akurasiMeter} m (batas ${res.maxAkurasiGpsMeter} m)`;

        if (res.dalamRadius && res.akurasiValid) {
          el.gpsStatusText.textContent = 'Valid - Dalam Radius';
          showFeedback(el.formFeedback, res.pesan, 'ok');
        } else {
          el.gpsStatusText.textContent = 'Perlu Penyesuaian';
          showFeedback(el.formFeedback, res.pesan, 'warn');
        }
      } catch (err) {
        state.gpsVerified = false;
        el.gpsStatusText.textContent = 'Koordinat diambil (cek server gagal)';
        showFeedback(el.formFeedback, err.message, 'error');
      } finally {
        el.btnCheckGps.disabled = false;
        updateStepAndSubmitUI();
      }
    },
    (geoErr) => {
      el.btnCheckGps.disabled = false;
      state.gps = null;
      state.gpsCheck = null;
      state.gpsVerified = false;
      let msg = 'Gagal mendapatkan lokasi GPS.';
      if (geoErr.code === geoErr.PERMISSION_DENIED) {
        msg = 'Izin lokasi ditolak. Aktifkan izin lokasi pada pengaturan peramban untuk situs ini.';
      } else if (geoErr.code === geoErr.POSITION_UNAVAILABLE) {
        msg = 'Sinyal lokasi tidak tersedia. Pastikan fitur GPS ponsel telah diaktifkan.';
      } else if (geoErr.code === geoErr.TIMEOUT) {
        msg = 'Waktu pencarian GPS habis. Pindah ke area terbuka lalu tekan Ambil & Cek GPS kembali.';
      }
      el.gpsStatusText.textContent = 'Gagal';
      showFeedback(el.formFeedback, msg, 'error');
      updateStepAndSubmitUI();
    },
    {
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 0
    }
  );
}

/* ==================== KAMERA LANGSUNG, WATERMARK & KOMPRESI ==================== */

async function openCamera() {
  hideFeedback(el.formFeedback);
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showFeedback(el.formFeedback, 'Peramban tidak mendukung akses kamera langsung. Gunakan Chrome atau Safari versi terbaru melalui HTTPS.', 'error');
    return;
  }

  stopCamera();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: 'user' },
        width: { ideal: 1280 },
        height: { ideal: 960 }
      },
      audio: false
    });
    state.cameraStream = stream;
    el.cameraVideo.srcObject = stream;
    el.cameraStage.classList.remove('hidden');
    el.btnCloseCamera.classList.remove('hidden');
    el.photoPreviewWrap.classList.add('hidden');
  } catch (err) {
    let msg = 'Kamera tidak dapat dibuka.';
    if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
      msg = 'Izin kamera ditolak. Izinkan akses kamera pada pengaturan peramban lalu coba kembali.';
    } else if (err.name === 'NotFoundError') {
      msg = 'Kamera depan tidak ditemukan pada perangkat ini.';
    }
    showFeedback(el.formFeedback, msg, 'error');
  }
}

function stopCamera() {
  if (state.cameraStream) {
    state.cameraStream.getTracks().forEach((track) => track.stop());
    state.cameraStream = null;
  }
  if (el.cameraVideo) {
    el.cameraVideo.srcObject = null;
  }
  if (el.cameraStage) el.cameraStage.classList.add('hidden');
  if (el.btnCloseCamera) el.btnCloseCamera.classList.add('hidden');
}

function clearPhoto() {
  state.photoDataUrl = '';
  state.photoSizeBytes = 0;
  el.photoPreviewImg.src = '';
  el.photoPreviewWrap.classList.add('hidden');
  updateStepAndSubmitUI();
}

function captureAndCompressPhoto() {
  const video = el.cameraVideo;
  if (!video || !video.videoWidth || !video.videoHeight) {
    showFeedback(el.formFeedback, 'Video kamera belum siap. Tunggu satu detik lalu tekan Ambil Swafoto.', 'warn');
    return;
  }

  const info = state.publicInfo || {};
  const maxWidthInit = info.lebarMaksFoto || 720;
  const initQuality = info.kualitasJpeg || 0.72;
  const maxBytes = (info.maksUkuranFotoKb || 600) * 1024;
  const enableWatermark = info.watermarkFoto !== false;

  const canvas = el.compressCanvas;
  const ctx = canvas.getContext('2d');

  let targetWidth = Math.min(maxWidthInit, video.videoWidth);
  let targetHeight = Math.round((video.videoHeight / video.videoWidth) * targetWidth);
  let quality = initQuality;
  let dataUrl = '';
  let byteLen = 0;

  for (let attempt = 0; attempt < 5; attempt++) {
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    ctx.save();
    ctx.translate(targetWidth, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, targetWidth, targetHeight);
    ctx.restore();

    if (enableWatermark) {
      drawWatermark(ctx, targetWidth, targetHeight, info.namaInstansi || 'RSUD dr. R. Soetijono Blora');
    }

    dataUrl = canvas.toDataURL('image/jpeg', quality);
    byteLen = estimateBase64Bytes(dataUrl);

    if (byteLen <= maxBytes) break;
    if (quality > 0.48) {
      quality = Math.max(0.45, quality - 0.1);
    } else {
      targetWidth = Math.round(targetWidth * 0.85);
      targetHeight = Math.round((video.videoHeight / video.videoWidth) * targetWidth);
    }
  }

  state.photoDataUrl = dataUrl;
  state.photoSizeBytes = byteLen;

  stopCamera();
  el.photoPreviewImg.src = dataUrl;
  el.photoSizeText.textContent = `Ukuran terkompresi: ${Math.round(byteLen / 1024)} KB (${canvas.width}x${canvas.height} px)`;
  el.photoPreviewWrap.classList.remove('hidden');
  updateStepAndSubmitUI();
}

function drawWatermark(ctx, width, height, instansi) {
  const barHeight = Math.max(66, Math.round(height * 0.13));
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.fillRect(0, height - barHeight, width, barHeight);

  const fontSize = Math.max(12, Math.round(width * 0.026));
  const padX = Math.max(10, Math.round(width * 0.025));
  const now = getSyncedNow();
  const tanggal = formatWibDate(now);
  const jam = formatWibClock(now);
  const nipText = el.nipInput.value.trim() || '-';
  const gpsText = state.gps
    ? `${state.gps.latitude.toFixed(6)}, ${state.gps.longitude.toFixed(6)} (±${Math.round(state.gps.accuracy)}m)`
    : 'GPS belum diambil';

  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'top';
  ctx.font = `bold ${fontSize}px sans-serif`;
  ctx.fillText(instansi, padX, height - barHeight + Math.round(barHeight * 0.12));

  ctx.font = `${Math.max(11, fontSize - 1)}px sans-serif`;
  ctx.fillText(`${tanggal} ${jam} | NIP: ${nipText}`, padX, height - barHeight + Math.round(barHeight * 0.44));
  ctx.fillText(`Koordinat: ${gpsText}`, padX, height - barHeight + Math.round(barHeight * 0.71));
}

function formatWibDate(dateObj) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(dateObj);
  } catch (e) {
    return dateObj.toISOString().slice(0, 10);
  }
}

function estimateBase64Bytes(dataUrl) {
  const idx = dataUrl.indexOf(',');
  const b64 = idx === -1 ? dataUrl : dataUrl.slice(idx + 1);
  return Math.floor((b64.length * 3) / 4);
}

/* ==================== PENGIRIMAN PRESENSI ==================== */

async function handleSubmitPresensi(event) {
  event.preventDefault();
  hideFeedback(el.formFeedback);
  el.receiptCard.classList.add('hidden');
  if (el.receiptCheckSvg) {
    el.receiptCheckSvg.classList.remove('is-animated');
  }

  if (!navigator.onLine) {
    showFeedback(el.formFeedback, 'Tidak ada koneksi internet. Presensi tidak disimpan secara luring. Silakan sambungkan ke jaringan lalu kirim ulang.', 'error');
    return;
  }

  const nip = el.nipInput.value.replace(/\D+/g, '').trim();
  if (nip.length !== 18) {
    showFeedback(el.formFeedback, 'NIP wajib berisi tepat 18 digit angka.', 'error');
    el.nipInput.focus();
    return;
  }

  if (!state.gps) {
    showFeedback(el.formFeedback, 'Silakan tekan tombol Ambil & Cek GPS terlebih dahulu sebelum mengirim presensi.', 'error');
    return;
  }

  if (!state.photoDataUrl) {
    showFeedback(el.formFeedback, 'Swafoto kamera langsung wajib diambil terlebih dahulu.', 'error');
    return;
  }

  state.isSubmitting = true;
  const origLabel = el.btnSubmitPresensi.textContent;
  el.btnSubmitPresensi.textContent = 'Mengirim Presensi...';
  updateStepAndSubmitUI();

  try {
    const res = await apiPost({
      action: 'submit_presensi',
      nip,
      deviceId: state.deviceId,
      deviceInfo: state.deviceInfo,
      latitude: state.gps.latitude,
      longitude: state.gps.longitude,
      accuracy: state.gps.accuracy,
      fotoBase64: state.photoDataUrl,
      userAgent: navigator.userAgent || ''
    });

    showFeedback(el.formFeedback, res.pesan, 'ok');
    renderReceipt(res);
    clearPhoto();
    loadPublicInfo();
  } catch (err) {
    showFeedback(el.formFeedback, err.message, 'error');
  } finally {
    state.isSubmitting = false;
    el.btnSubmitPresensi.textContent = origLabel;
    updateStepAndSubmitUI();
  }
}

function renderReceipt(data) {
  el.receiptContent.innerHTML = `
    <div><span class="label-muted">ID Log</span><strong>${escapeHtml(data.idLog)}</strong></div>
    <div><span class="label-muted">Status</span><strong>${escapeHtml(data.statusPresensi)}</strong></div>
    <div><span class="label-muted">Tanggal &amp; Waktu</span><strong>${escapeHtml(data.tanggal)} ${escapeHtml(data.waktuWib)} WIB</strong></div>
    <div><span class="label-muted">Sesi</span><strong>${escapeHtml(data.sesi)}</strong></div>
    <div><span class="label-muted">NIP</span><strong>${escapeHtml(data.nip)}</strong></div>
    <div><span class="label-muted">Nama</span><strong>${escapeHtml(data.nama)}</strong></div>
    <div><span class="label-muted">Unit Kerja</span><strong>${escapeHtml(data.unitKerja)}</strong></div>
    <div><span class="label-muted">Jarak / Akurasi</span><strong>${escapeHtml(String(data.jarakMeter))} m / ${escapeHtml(String(data.akurasiGpsMeter))} m</strong></div>
  `;
  el.receiptCard.classList.remove('hidden');

  if (el.receiptCheckSvg) {
    el.receiptCheckSvg.classList.remove('is-animated');
    void el.receiptCheckSvg.getBoundingClientRect();
    el.receiptCheckSvg.classList.add('is-animated');
  }
  el.receiptCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

/* ==================== DASBOR ADMIN ==================== */

async function handleAdminLogin(event) {
  event.preventDefault();
  hideFeedback(el.adminLoginFeedback);

  const pin = el.adminPinInput.value.trim();
  if (!pin) {
    showFeedback(el.adminLoginFeedback, 'Masukkan PIN admin terlebih dahulu.', 'error');
    return;
  }

  state.adminPin = pin;
  el.btnAdminLogin.disabled = true;
  el.btnAdminLogin.textContent = 'Memverifikasi...';

  const ok = await loadAdminDashboard(true);
  el.btnAdminLogin.disabled = false;
  el.btnAdminLogin.textContent = 'Masuk Dasbor Admin';

  if (ok) {
    el.adminPinInput.value = '';
    el.adminLoginCard.classList.add('hidden');
    el.adminPanel.classList.remove('hidden');
  } else {
    state.adminPin = '';
  }
}

function handleAdminLogout() {
  state.adminPin = '';
  state.adminData = null;
  el.adminPanel.classList.add('hidden');
  el.adminLoginCard.classList.remove('hidden');
  hideFeedback(el.adminFeedback);
}

async function loadAdminDashboard(isLoginAttempt = false) {
  if (!state.adminPin) return false;
  hideFeedback(el.adminFeedback);

  try {
    const data = await apiPost({
      action: 'admin_login_and_dashboard',
      pin: state.adminPin,
      tanggal: el.filterTanggal.value || '',
      unitKerja: el.filterUnit.value || '',
      sesi: el.filterSesi.value || '',
      status: el.filterStatus.value || 'SEMUA'
    });

    state.adminData = data;
    el.filterTanggal.value = data.tanggal;
    populateSelect(el.filterUnit, data.filterOptions.unitKerja, 'Semua Unit', el.filterUnit.value);
    populateSelect(el.filterSesi, data.filterOptions.sesi, 'Semua Sesi', el.filterSesi.value);

    el.statAktif.textContent = String(data.ringkasan.pegawaiAktif);
    el.statHadir.textContent = String(data.ringkasan.hadir);
    el.statTerlambat.textContent = String(data.ringkasan.terlambat);
    el.statBelum.textContent = String(data.ringkasan.belumHadir);

    renderPresensiTable(data.presensi);
    renderBelumHadirTable(data.belumHadir);
    renderAdminLogs(data.adminLogs);
    return true;
  } catch (err) {
    if (isLoginAttempt) {
      showFeedback(el.adminLoginFeedback, err.message, 'error');
    } else {
      showFeedback(el.adminFeedback, err.message, 'error');
    }
    return false;
  }
}

function populateSelect(selectEl, options, defaultLabel, currentValue) {
  const opts = [`<option value="">${escapeHtml(defaultLabel)}</option>`];
  (options || []).forEach((val) => {
    const sel = val === currentValue ? ' selected' : '';
    opts.push(`<option value="${escapeHtml(val)}"${sel}>${escapeHtml(val)}</option>`);
  });
  selectEl.innerHTML = opts.join('');
}

function renderPresensiTable(rows) {
  if (!rows || rows.length === 0) {
    el.presensiTableBody.innerHTML = '<tr><td colspan="10">Tidak ada data presensi sesuai filter.</td></tr>';
    return;
  }
  el.presensiTableBody.innerHTML = rows.map((r) => {
    const badgeClass = r.statusPresensi === 'TEPAT WAKTU' ? 'badge-ok' : 'badge-warn';
    const safeUrl = r.urlFoto && r.urlFoto.startsWith('https://')
      ? `<a href="${escapeHtml(r.urlFoto)}" target="_blank" rel="noopener noreferrer">Lihat</a>`
      : '-';
    return `
      <tr>
        <td>${escapeHtml(r.waktuWib)}</td>
        <td>${escapeHtml(r.sesi)}</td>
        <td><code>${escapeHtml(r.nip)}</code></td>
        <td>${escapeHtml(r.nama)}</td>
        <td>${escapeHtml(r.unitKerja)}</td>
        <td>${escapeHtml(r.jarakMeter)}m / ±${escapeHtml(r.akurasiGpsMeter)}m</td>
        <td><span class="badge ${badgeClass}">${escapeHtml(r.statusPresensi)}</span></td>
        <td><code>${escapeHtml(r.deviceIdShort)}</code></td>
        <td>${safeUrl}</td>
        <td><button type="button" class="btn btn-danger-outline" data-reset-nip="${escapeHtml(r.nip)}" data-reset-nama="${escapeHtml(r.nama)}">Reset</button></td>
      </tr>
    `;
  }).join('');

  el.presensiTableBody.querySelectorAll('[data-reset-nip]').forEach((btn) => {
    btn.addEventListener('click', () => confirmResetDevice(btn.dataset.resetNip, btn.dataset.resetNama));
  });
}

function renderBelumHadirTable(rows) {
  if (!rows || rows.length === 0) {
    el.belumHadirTableBody.innerHTML = '<tr><td colspan="6">Tidak ada pegawai dalam daftar belum hadir.</td></tr>';
    return;
  }
  el.belumHadirTableBody.innerHTML = rows.map((r) => `
    <tr>
      <td><code>${escapeHtml(r.nip)}</code></td>
      <td>${escapeHtml(r.nama)}</td>
      <td>${escapeHtml(r.unitKerja)}</td>
      <td>${escapeHtml(r.jabatan)}</td>
      <td><code>${escapeHtml(r.deviceIdShort)}</code></td>
      <td>${r.terikat
        ? `<button type="button" class="btn btn-danger-outline" data-reset-nip="${escapeHtml(r.nip)}" data-reset-nama="${escapeHtml(r.nama)}">Reset</button>`
        : '<span class="small-text">-</span>'
      }</td>
    </tr>
  `).join('');

  el.belumHadirTableBody.querySelectorAll('[data-reset-nip]').forEach((btn) => {
    btn.addEventListener('click', () => confirmResetDevice(btn.dataset.resetNip, btn.dataset.resetNama));
  });
}

function renderAdminLogs(rows) {
  if (!rows || rows.length === 0) {
    el.adminLogTableBody.innerHTML = '<tr><td colspan="5">Belum ada log aktivitas admin.</td></tr>';
    return;
  }
  el.adminLogTableBody.innerHTML = rows.map((r) => `
    <tr>
      <td>${escapeHtml(r.waktuWib)}</td>
      <td>${escapeHtml(r.aksi)}</td>
      <td><code>${escapeHtml(r.nipTarget)}</code></td>
      <td>${escapeHtml(r.detail)}</td>
      <td>${escapeHtml(r.keterangan)}</td>
    </tr>
  `).join('');
}

async function confirmResetDevice(nipTarget, nama) {
  const alasan = window.prompt(
    `Reset ikatan perangkat untuk ${nama} (${nipTarget}).\nMasukkan keterangan singkat (misalnya: ganti ponsel baru):`,
    'Ganti perangkat'
  );
  if (alasan === null) return;

  try {
    const res = await apiPost({
      action: 'admin_reset_device',
      pin: state.adminPin,
      nipTarget,
      keterangan: alasan.trim() || 'Reset dari dasbor admin'
    });
    showFeedback(el.adminFeedback, res.pesan, 'ok');
    loadAdminDashboard();
  } catch (err) {
    showFeedback(el.adminFeedback, err.message, 'error');
  }
}

/* ==================== EKSPOR CSV ==================== */

function exportPresensiCsv() {
  if (!state.adminData || !state.adminData.presensi.length) {
    showFeedback(el.adminFeedback, 'Tidak ada data presensi untuk diunduh.', 'warn');
    return;
  }
  const headers = ['TANGGAL', 'WAKTU_WIB', 'SESI', 'NIP', 'NAMA', 'UNIT_KERJA', 'JARAK_METER', 'AKURASI_GPS_METER', 'STATUS_PRESENSI', 'ID_PERANGKAT_RINGKAS', 'URL_FOTO'];
  const rows = state.adminData.presensi.map((r) => [
    r.tanggal, r.waktuWib, r.sesi, r.nip, r.nama, r.unitKerja,
    r.jarakMeter, r.akurasiGpsMeter, r.statusPresensi, r.deviceIdShort, r.urlFoto
  ]);
  downloadCsv(`rekap-presensi-apel-${state.adminData.tanggal}.csv`, headers, rows);
}

function exportBelumHadirCsv() {
  if (!state.adminData || !state.adminData.belumHadir.length) {
    showFeedback(el.adminFeedback, 'Tidak ada data pegawai belum hadir untuk diunduh.', 'warn');
    return;
  }
  const headers = ['TANGGAL', 'NIP', 'NAMA', 'UNIT_KERJA', 'JABATAN', 'PERANGKAT'];
  const rows = state.adminData.belumHadir.map((r) => [
    state.adminData.tanggal, r.nip, r.nama, r.unitKerja, r.jabatan, r.deviceIdShort
  ]);
  downloadCsv(`belum-hadir-apel-${state.adminData.tanggal}.csv`, headers, rows);
}

function downloadCsv(filename, headers, rows) {
  const csvLines = [headers.map(csvCell).join(',')];
  rows.forEach((row) => csvLines.push(row.map(csvCell).join(',')));
  const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function csvCell(val) {
  let str = String(val === null || val === undefined ? '' : val);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = "'" + str;
  }
  return '"' + str.replace(/"/g, '""') + '"';
}

/* ==================== UTILITAS UI ==================== */

function showBanner(element, message) {
  element.textContent = message;
  element.classList.remove('hidden');
}

function showFeedback(element, message, type) {
  element.textContent = message;
  element.className = 'alert span-full ' + (
    type === 'ok' ? 'alert-ok' :
    type === 'warn' ? 'alert-warn' : 'alert-error'
  );
  element.classList.remove('hidden');
}

function hideFeedback(element) {
  element.classList.add('hidden');
  element.textContent = '';
}

function escapeHtml(str) {
  return String(str === null || str === undefined ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}