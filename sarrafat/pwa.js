/* الصيرفات — أربيل | PWA: تسجيل الـ Service Worker + واجهة التثبيت */
(function () {
  'use strict';

  var DISMISS_KEY = 'srft_install_dismissed';
  var deferredPrompt = null;
  var barShown = false;

  /* ---------- 1) تسجيل الـ Service Worker ---------- */
  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    try {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(function () { });
    } catch (e) { /* صامت */ }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', registerSW);
  } else {
    registerSW();
  }

  /* ---------- 2) أدوات مساعدة ---------- */
  function isDismissed() {
    try { return localStorage.getItem(DISMISS_KEY) === '1'; } catch (e) { return false; }
  }
  function dismiss() {
    try { localStorage.setItem(DISMISS_KEY, '1'); } catch (e) { }
    var el = document.getElementById('pwaBar');
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }
  function isStandalone() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true;
  }
  function isIOS() {
    return /iphone|ipad|ipod/i.test(navigator.userAgent || '');
  }

  /* ---------- 3) شريط التثبيت ---------- */
  function injectStyle() {
    if (document.getElementById('pwaStyle')) return;
    var css = '' +
      '#pwaBar{position:fixed;left:10px;right:10px;bottom:66px;z-index:60;direction:rtl;' +
      'display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:14px;' +
      'background:linear-gradient(180deg,#121006,#0a0a0a);border:1px solid rgba(212,175,55,.35);' +
      'box-shadow:0 8px 26px rgba(0,0,0,.6);color:#f4efe2;font-family:"Segoe UI",Tahoma,Arial,sans-serif;font-size:13px;line-height:1.6}' +
      '#pwaBar .pwa-txt{flex:1;min-width:0}' +
      '#pwaBar .pwa-txt b{display:block;font-size:13px;font-weight:900;color:#f3d67a}' +
      '#pwaBar .pwa-txt span{font-size:11px;color:#a39a82}' +
      '#pwaBar .pwa-go{flex:0 0 auto;border:0;border-radius:10px;padding:8px 14px;font-family:inherit;font-weight:900;font-size:12px;' +
      'color:#1a1405;background:linear-gradient(180deg,#f3d67a,#c69d2e);cursor:pointer}' +
      '#pwaBar .pwa-x{flex:0 0 auto;border:0;background:transparent;color:#a39a82;font-size:18px;line-height:1;cursor:pointer;padding:4px 2px}' +
      '@media (max-width:360px){#pwaBar{font-size:12px;gap:6px}}';
    var st = document.createElement('style');
    st.id = 'pwaStyle';
    st.textContent = css;
    document.head.appendChild(st);
  }

  function showBar(title, subtitle, buttonLabel, onButton) {
    if (barShown || isDismissed() || isStandalone()) return;
    if (!document.body) return;
    injectStyle();
    var bar = document.createElement('div');
    bar.id = 'pwaBar';
    bar.setAttribute('role', 'dialog');
    bar.setAttribute('aria-label', title);

    var txt = document.createElement('div');
    txt.className = 'pwa-txt';
    var b = document.createElement('b'); b.textContent = title;
    var sp = document.createElement('span'); sp.textContent = subtitle;
    txt.appendChild(b); txt.appendChild(sp);

    var go = document.createElement('button');
    go.type = 'button';
    go.className = 'pwa-go';
    go.textContent = buttonLabel;
    go.addEventListener('click', function () { onButton(bar); });

    var x = document.createElement('button');
    x.type = 'button';
    x.className = 'pwa-x';
    x.setAttribute('aria-label', 'إغلاق');
    x.textContent = '×';
    x.addEventListener('click', dismiss);

    bar.appendChild(txt); bar.appendChild(go); bar.appendChild(x);
    document.body.appendChild(bar);
    barShown = true;
  }

  /* ---------- 4) قبل التثبيت (أندرويد/كروم) ---------- */
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredPrompt = e;
    showBar('أضف الصيرفات إلى شاشتك', 'أيقونة على هاتفك — بدون متجر', 'تثبيت', function () {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      deferredPrompt.userChoice.then(function () {
        deferredPrompt = null;
        var el = document.getElementById('pwaBar');
        if (el && el.parentNode) el.parentNode.removeChild(el);
      }).catch(function () { });
    });
  });

  window.addEventListener('appinstalled', function () {
    try { localStorage.setItem(DISMISS_KEY, '1'); } catch (e) { }
    var el = document.getElementById('pwaBar');
    if (el && el.parentNode) el.parentNode.removeChild(el);
  });

  /* ---------- 5) آيفون/سفاري: تلميحة واحدة ---------- */
  function iosTip() {
    if (!isIOS() || isStandalone() || isDismissed()) return;
    showBar('أضف الصيرفات إلى شاشتك', 'اضغط زر المشاركة ثم «إضافة إلى الشاشة الرئيسية»', 'فهمت', function () { dismiss(); });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(iosTip, 2200); });
  } else {
    setTimeout(iosTip, 2200);
  }
})();
