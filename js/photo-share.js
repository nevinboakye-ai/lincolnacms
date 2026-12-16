// Share a Gallery or event-album photo to Instagram, WhatsApp, Messages and the rest.
//
//   LACMSPhotoShare.open({ src, link, title, text, filename })
//     src       the full-size photo URL
//     link      a link back to this photo on the site (shared with the link-only options)
//     title     e.g. "Winter Social - LACMS"
//     text      optional caption to go with the share
//     filename  base name for the saved file (no extension)
//     onClose   optional fn() once the window closes
//
// The window it opens shows the photo with a small LACMS tag in the corner, and offers:
//   - Share: the phone's own share sheet with the picture attached. This is the only way a website can reach
//     Instagram (feed, Stories, DMs), and it also covers WhatsApp, Messages, Snapchat, AirDrop and so on.
//   - Save image and Copy image, for posting from an app on a computer.
//   - WhatsApp, Messages, X, Facebook and Copy link: these share the link (websites can't attach a picture to them).
//
// The tagged picture is made in the visitor's own browser; nothing is uploaded. If the photo can't be read
// (an old browser, or the storage didn't allow it), the window still offers the link options.
(function () {
  'use strict';

  var MAX_EDGE = 2160;                 // longest side of the shared picture, in px
  var LOGO = 'Media/ACMS%20Branding/logo.png';
  var BODY = "Inter, -apple-system, 'Segoe UI', Arial, sans-serif";

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function svg(p) {
    return '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + p + '</svg>';
  }
  var IC = {
    share: svg('<path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/>'),
    save: svg('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>'),
    copy: svg('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>'),
    link: svg('<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>'),
    msg: svg('<path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-3.9-.9L3 20.5l1.6-4.4A8 8 0 0 1 3 11.5 8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5z"/>'),
    close: svg('<line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/>'),
    // Brand marks, drawn simply in the current colour.
    wa: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.2 2.2 2.2 0 0 0 .1-1.3c0-.1-.2-.2-.4-.3z"/></svg>',
    x: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M17.8 3h3.1l-6.8 7.7L22 21h-6.2l-4.9-6.4L5.3 21H2.2l7.2-8.3L1.8 3h6.4l4.4 5.8L17.8 3zm-1.1 16.2h1.7L7.4 4.7H5.6l11.1 14.5z"/></svg>',
    fb: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M22 12a10 10 0 1 0-11.6 9.9v-7H7.9V12h2.5V9.8c0-2.5 1.5-3.9 3.8-3.9 1.1 0 2.2.2 2.2.2v2.5h-1.3c-1.2 0-1.6.8-1.6 1.6V12h2.8l-.4 2.9h-2.3v7A10 10 0 0 0 22 12z"/></svg>'
  };

  var touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

  // ---------------------------------------------------------------------------------------------
  // Making the tagged picture
  // ---------------------------------------------------------------------------------------------
  function loadImage(url) {
    return new Promise(function (resolve, reject) {
      var im = new Image();
      im.crossOrigin = 'anonymous';
      im.decoding = 'async';
      im.onload = function () { resolve(im); };
      im.onerror = function () { reject(new Error('load')); };
      im.src = url;
    });
  }
  // The page may already have shown this photo without asking for permission to read it, and some
  // browsers then reuse that copy and refuse. Fetching it fresh, as data, avoids that.
  function readPhoto(url) {
    if (!window.fetch) return loadImage(url);
    return fetch(url, { mode: 'cors', cache: 'no-cache', credentials: 'omit' }).then(function (r) {
      if (!r.ok) throw new Error('http ' + r.status);
      return r.blob();
    }).then(function (blob) {
      var obj = URL.createObjectURL(blob);
      return loadImage(obj).then(function (im) { URL.revokeObjectURL(obj); return im; },
        function (e) { URL.revokeObjectURL(obj); throw e; });
    }).catch(function () { return loadImage(url); });
  }
  var logoP = null;
  function logo() {
    if (!logoP) logoP = loadImage(LOGO).catch(function () { return null; });
    return logoP;
  }
  function fontReady() {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    return document.fonts.load('700 24px Inter').catch(function () {});
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // The photo as it is, with a small "[badge] LACMS" pill in the bottom-right corner.
  function render(src) {
    return Promise.all([readPhoto(src), logo(), fontReady()]).then(function (res) {
      var im = res[0], badge = res[1];
      var w = im.naturalWidth, h = im.naturalHeight;
      var k = Math.min(1, MAX_EDGE / Math.max(w, h));
      w = Math.round(w * k); h = Math.round(h * k);
      var cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      var ctx = cv.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(im, 0, 0, w, h);

      // Sized from the short side, so it's the same small mark on portrait and landscape photos.
      var s = Math.min(w, h);
      var ph = Math.max(22, Math.round(s * 0.048));   // pill height
      var m = Math.round(s * 0.03);                    // margin from the edges
      var pad = Math.round(ph * 0.16);
      var bd = badge ? ph - pad * 2 : 0;               // badge diameter
      var fs = Math.round(ph * 0.42);
      ctx.font = '700 ' + fs + 'px ' + BODY;
      if ('letterSpacing' in ctx) ctx.letterSpacing = Math.round(fs * 0.12) + 'px';
      var label = 'LACMS';
      var tw = ctx.measureText(label).width;
      var gap = badge ? Math.round(ph * 0.22) : 0;
      var pw = Math.round(pad + bd + gap + tw + ph * 0.38);
      var x = w - m - pw, y = h - m - ph;

      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.25)';
      ctx.shadowBlur = Math.round(ph * 0.3);
      roundRect(ctx, x, y, pw, ph, ph / 2);
      ctx.fillStyle = 'rgba(10,10,12,0.52)';
      ctx.fill();
      ctx.restore();

      if (badge) ctx.drawImage(badge, x + pad, y + pad, bd, bd);
      ctx.fillStyle = 'rgba(255,255,255,0.94)';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x + pad + bd + gap, y + ph / 2 + 1);

      return new Promise(function (resolve, reject) {
        cv.toBlob(function (b) { b ? resolve(b) : reject(new Error('encode')); }, 'image/jpeg', 0.92);
      });
    });
  }

  // ---------------------------------------------------------------------------------------------
  // The window
  // ---------------------------------------------------------------------------------------------
  var els = null, state = null, lastFocus = null;

  function build() {
    var m = document.createElement('div');
    m.className = 'pshare';
    m.hidden = true;
    m.innerHTML =
      '<div class="pshare-backdrop" data-psh-close></div>' +
      '<div class="pshare-panel" role="dialog" aria-modal="true" aria-labelledby="pshare-title" tabindex="-1">' +
        '<div class="pshare-head">' +
          '<h2 class="pshare-title" id="pshare-title">Share photo</h2>' +
          '<button type="button" class="pshare-x" data-psh-close aria-label="Close">' + IC.close + '</button>' +
        '</div>' +
        '<div class="pshare-preview"><img alt="" data-psh-img><span class="pshare-spin" data-psh-busy aria-hidden="true"></span></div>' +
        '<button type="button" class="pshare-main" data-psh-native hidden>' + IC.share +
          '<span><strong>Share</strong><small>Instagram, WhatsApp, Messages and more</small></span></button>' +
        '<div class="pshare-row">' +
          '<button type="button" class="pshare-btn" data-psh-save>' + IC.save + '<span>Save image</span></button>' +
          '<button type="button" class="pshare-btn" data-psh-copyimg hidden>' + IC.copy + '<span>Copy image</span></button>' +
        '</div>' +
        '<p class="pshare-sub">Send a link</p>' +
        '<div class="pshare-links">' +
          '<a class="pshare-link" data-psh-wa target="_blank" rel="noopener">' + IC.wa + '<span>WhatsApp</span></a>' +
          '<a class="pshare-link" data-psh-sms hidden>' + IC.msg + '<span>Messages</span></a>' +
          '<a class="pshare-link" data-psh-x target="_blank" rel="noopener">' + IC.x + '<span>X</span></a>' +
          '<a class="pshare-link" data-psh-fb target="_blank" rel="noopener">' + IC.fb + '<span>Facebook</span></a>' +
          '<button type="button" class="pshare-link" data-psh-copylink>' + IC.link + '<span>Copy link</span></button>' +
        '</div>' +
        '<p class="pshare-note" data-psh-note></p>' +
        '<p class="pshare-status" role="status" aria-live="polite" data-psh-status></p>' +
      '</div>';
    document.body.appendChild(m);
    var q = function (s) { return m.querySelector(s); };
    els = {
      m: m, panel: q('.pshare-panel'), img: q('[data-psh-img]'), busy: q('[data-psh-busy]'),
      native: q('[data-psh-native]'), save: q('[data-psh-save]'), copyImg: q('[data-psh-copyimg]'),
      wa: q('[data-psh-wa]'), sms: q('[data-psh-sms]'), x: q('[data-psh-x]'), fb: q('[data-psh-fb]'),
      note: q('[data-psh-note]'), status: q('[data-psh-status]')
    };
    m.addEventListener('click', onClick);
    m.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
      if (e.key !== 'Tab') return;
      var f = Array.prototype.filter.call(els.panel.querySelectorAll('button, a[href]'), function (n) { return !n.hidden && n.offsetParent !== null; });
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    });
  }

  function say(msg, bad) {
    els.status.textContent = '';
    els.status.classList.toggle('is-bad', !!bad);
    setTimeout(function () { els.status.textContent = msg || ''; }, 30);
  }
  function fileFor() {
    return new File([state.blob], state.filename + '.jpg', { type: 'image/jpeg' });
  }
  function shareText() { return (state.text ? state.text + ' ' : '') + state.link; }

  function onClick(e) {
    var t = e.target;
    if (t.closest('[data-psh-close]')) { close(); return; }
    if (t.closest('[data-psh-copylink]')) {
      (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(state.link) : Promise.reject())
        .then(function () { say('Link copied.'); }, function () { window.prompt('Copy this link', state.link); });
      return;
    }
    if (t.closest('[data-psh-native]')) {
      var data = state.blob && state.canFiles
        ? { files: [fileFor()], title: state.title, text: state.text || state.title }
        : { title: state.title, text: state.text || state.title, url: state.link };
      navigator.share(data).then(function () { say('Shared!'); }, function (err) {
        if (err && err.name === 'AbortError') return;
        say('Couldn\'t open sharing here. Try Save image instead.', true);
      });
      return;
    }
    if (!state.blob) {
      if (t.closest('[data-psh-save], [data-psh-copyimg]')) say(state.failed ? 'This photo can\'t be saved from here, but you can still share the link.' : 'One moment, getting the photo ready...', !!state.failed);
      return;
    }
    if (t.closest('[data-psh-save]')) {
      var a = document.createElement('a');
      a.href = state.url; a.download = state.filename + '.jpg';
      document.body.appendChild(a); a.click(); a.remove();
      say(touch ? 'Saved. If nothing downloaded, touch and hold the photo and choose Save.' : 'Saved to your downloads.');
      return;
    }
    if (t.closest('[data-psh-copyimg]')) {
      // Clipboards take PNG, so the JPEG is redrawn once for this.
      toPng(state.url).then(function (png) {
        return navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      }).then(function () { say('Photo copied. Paste it into a message or post.'); },
        function () { say('Couldn\'t copy the photo here. Use Save image instead.', true); });
    }
  }
  function toPng(url) {
    return loadImage(url).then(function (im) {
      var cv = document.createElement('canvas');
      cv.width = im.naturalWidth; cv.height = im.naturalHeight;
      cv.getContext('2d').drawImage(im, 0, 0);
      return new Promise(function (resolve, reject) { cv.toBlob(function (b) { b ? resolve(b) : reject(); }, 'image/png'); });
    });
  }

  function open(opts) {
    if (!opts || !opts.src) return;
    if (!els) build();
    if (state && state.url) URL.revokeObjectURL(state.url);
    lastFocus = document.activeElement;
    var link = opts.link || window.location.href;
    state = {
      src: opts.src, link: link, title: opts.title || 'LACMS', text: opts.text || '',
      filename: String(opts.filename || 'lacms-photo').replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'lacms-photo',
      blob: null, url: null, canFiles: false, failed: false, token: (state ? state.token : 0) + 1,
      onClose: typeof opts.onClose === 'function' ? opts.onClose : null
    };
    var token = state.token;

    var text = shareText();
    els.wa.href = 'https://wa.me/?text=' + encodeURIComponent(text);
    els.sms.href = 'sms:?&body=' + encodeURIComponent(text);
    els.sms.hidden = !touch;
    els.x.href = 'https://twitter.com/intent/tweet?text=' + encodeURIComponent(state.text || state.title) + '&url=' + encodeURIComponent(link);
    els.fb.href = 'https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(link);
    els.copyImg.hidden = !(window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) || touch;
    // Until the picture is ready the Share button shares the link, so it's never a dead button.
    els.native.hidden = !navigator.share;
    els.note.textContent = '';
    els.status.textContent = '';
    els.img.removeAttribute('src');
    els.img.style.visibility = 'hidden';
    els.busy.hidden = false;
    els.panel.classList.add('is-loading');

    els.m.hidden = false;
    document.documentElement.classList.add('pshare-open');
    requestAnimationFrame(function () { els.m.classList.add('is-open'); els.panel.focus({ preventScroll: true }); });

    render(opts.src).then(function (blob) {
      if (token !== state.token) return;
      state.blob = blob;
      state.url = URL.createObjectURL(blob);
      try { state.canFiles = !!(navigator.canShare && navigator.canShare({ files: [fileFor()] })); } catch (x) { state.canFiles = false; }
      els.img.onload = function () { if (token === state.token) { els.busy.hidden = true; els.img.style.visibility = 'visible'; els.panel.classList.remove('is-loading'); } };
      els.img.src = state.url;
      if (!state.canFiles) {
        els.note.textContent = touch
          ? 'To post on Instagram, tap Save image, then add it from the Instagram app.'
          : 'To post on Instagram, save the image and upload it from the Instagram app or instagram.com.';
      }
    }, function () {
      if (token !== state.token) return;
      state.failed = true;
      els.busy.hidden = true;
      els.panel.classList.remove('is-loading');
      els.img.onload = function () { if (token === state.token) els.img.style.visibility = 'visible'; };
      els.img.src = opts.src; // show the photo anyway; the link options still work
      els.note.textContent = 'This photo can\'t be attached from this browser, but you can share its link.';
    });
  }

  function close() {
    if (!els || els.m.hidden) return;
    els.m.classList.remove('is-open');
    document.documentElement.classList.remove('pshare-open');
    if (state) state.token++;
    window.setTimeout(function () {
      els.m.hidden = true;
      if (state && state.url) { URL.revokeObjectURL(state.url); state.url = null; state.blob = null; }
      els.img.removeAttribute('src');
    }, 200);
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
    if (state && state.onClose) { var fn = state.onClose; state.onClose = null; fn(); }
  }

  window.LACMSPhotoShare = {
    open: open,
    close: close,
    isOpen: function () { return !!(els && !els.m.hidden); },
    render: render,
    icon: IC.share
  };
})();
