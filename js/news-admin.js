// LACMS News: committee tools (migration 147). Loaded by js/news-feed.js only for people the database says can
// manage the feed (president, or Hub Access "News feed: post and edit").
//
//   * New post / Edit post: add photos and videos (drag to reorder, alt text, remove), choose the shape
//     (1:1, 4:5, 1.91:1, 9:16), write the caption, and set the DATE IT WAS POSTED, so old Instagram posts can be
//     added with their real date (a future date schedules it). Also: location, link to the Instagram post, how many
//     likes it had there, collaborators, a related event, pin, comments on/off, hide like count, show/hide.
//     "Save and add another" keeps the window open for adding lots of old posts in one go.
//   * Copy comments from Instagram: one at a time (username, comment, date, likes, reply to) or paste many at once.
//   * Story highlights: title, cover, stories (photos/videos) with the date each was posted, captions, link stickers,
//     order; move highlights left/right; hide or delete.
//   * Import stories: pick stories the website saved automatically (migration 149), or read Instagram's
//     "Download your information" export (.zip or folder) with each story's real date, into a highlight.
//   * Pin / unpin, hide / show and delete posts from the ⋯ menu.
// Photos are resized in the browser (long edge 1440px for posts, 1920px for stories, plus a small thumbnail) and
// re-encoded, which removes location and camera data. Videos upload as they are (up to 50 MB) with a still frame
// as the thumbnail.
(function () {
  'use strict';

  var A;               // API from news-feed.js
  var esc;
  var MAX_VIDEO = 50 * 1024 * 1024;
  var MAX_MEDIA = 20;
  var events = null;   // site_events for the "related event" list

  var SVG = function (p, sw) { return '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (sw || 2) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>'; };
  var IC = {
    plus: SVG('<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>'),
    close: SVG('<line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/>'),
    left: SVG('<polyline points="15 18 9 12 15 6"/>'),
    right: SVG('<polyline points="9 18 15 12 9 6"/>'),
    trash: SVG('<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/>'),
    upload: SVG('<path d="M12 16V4"/><polyline points="7 9 12 4 17 9"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>', 1.6),
    post: SVG('<rect x="3" y="3" width="18" height="18" rx="4"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/>'),
    circle: SVG('<circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/>'),
    comment: SVG('<path d="M20.7 11.6a8.4 8.4 0 0 1-12.3 7.5L3.3 20.7l1.6-4.9A8.4 8.4 0 1 1 20.7 11.6z"/>'),
    edit: SVG('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
    video: SVG('<rect x="2" y="5" width="15" height="14" rx="2"/><polygon points="22 7 17 11 17 13 22 17 22 7"/>'),
    ig: SVG('<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4.2"/><circle cx="17.4" cy="6.6" r="0.9" fill="currentColor" stroke="none"/>'),
    star: SVG('<path d="M12 2.8l2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3L2.9 9.5l6.3-.9z"/>')
  };

  // ---- Small helpers ---------------------------------------------------------------------------------------------
  function $(s, el) { return (el || document).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = new Uint8Array(16); crypto.getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    var h = Array.prototype.map.call(b, function (x) { return (x + 0x100).toString(16).slice(1); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function toInputs(iso) {
    var d = iso ? new Date(iso) : new Date();
    if (isNaN(d)) d = new Date();
    return { date: d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()), time: pad(d.getHours()) + ':' + pad(d.getMinutes()) };
  }
  function fromInputs(date, time) {
    if (!date) return null;
    var d = new Date(date + 'T' + (time || '12:00'));
    return isNaN(d) ? null : d.toISOString();
  }
  function cleanHandle(s) { return String(s || '').trim().replace(/^@+/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/[/?#].*$/, '').slice(0, 30); }
  function validHandle(s) { return /^[A-Za-z0-9._]{1,30}$/.test(s); }
  // Instagram share links carry tracking (?igsh=...); keep just the post address.
  function cleanIgUrl(u) {
    u = String(u || '').trim();
    if (!u) return '';
    try {
      var x = new URL(u);
      if (!/(^|\.)instagram\.com$/i.test(x.hostname)) return null;
      return 'https://www.instagram.com' + x.pathname.replace(/\/{2,}/g, '/');
    } catch (e) { return null; }
  }
  function sb() { return supabaseClient; }
  function storage() { return supabaseClient.storage.from(A.BUCKET); }
  function run(q) { return Promise.resolve(q).then(function (r) { if (r && r.error) throw r.error; return r ? r.data : null; }); }
  function inParallel(items, limit, fn) {
    var i = 0, active = 0, results = new Array(items.length);
    return new Promise(function (resolve, reject) {
      var failed = false;
      function next() {
        if (failed) return;
        if (i >= items.length && !active) { resolve(results); return; }
        while (active < limit && i < items.length) {
          (function (k) {
            active++;
            Promise.resolve(fn(items[k], k)).then(function (r) { results[k] = r; active--; next(); }, function (e) { failed = true; reject(e); });
          })(i++);
        }
      }
      next();
    });
  }

  // ---- Preparing files -----------------------------------------------------------------------------------------------
  function decodeImage(file) {
    if (window.createImageBitmap) return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(function () { return decodeWithImg(file); });
    return decodeWithImg(file);
  }
  function decodeWithImg(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { resolve(img); setTimeout(function () { URL.revokeObjectURL(url); }, 0); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('This photo can\'t be read. If it\'s an iPhone HEIC photo, share it as a JPEG first.')); };
      img.src = url;
    });
  }
  function size(src) { return { w: src.naturalWidth || src.videoWidth || src.width, h: src.naturalHeight || src.videoHeight || src.height }; }
  function drawScaled(src, maxEdge, crop) {
    var s = size(src);
    var sx = 0, sy = 0, sw = s.w, sh = s.h;
    if (crop === 'square') { var m = Math.min(s.w, s.h); sx = (s.w - m) / 2; sy = (s.h - m) / 2; sw = sh = m; }
    var scale = Math.min(1, maxEdge / Math.max(sw, sh));
    var tw = Math.max(1, Math.round(sw * scale)), th = Math.max(1, Math.round(sh * scale));
    var cur = src, cx = sx, cy = sy, cw = sw, ch = sh;
    while (cw / 2 >= tw * 1.05 && ch / 2 >= th * 1.05) {
      var half = document.createElement('canvas');
      half.width = Math.round(cw / 2); half.height = Math.round(ch / 2);
      var hc = half.getContext('2d');
      hc.imageSmoothingEnabled = true; hc.imageSmoothingQuality = 'high';
      hc.drawImage(cur, cx, cy, cw, ch, 0, 0, half.width, half.height);
      cur = half; cx = 0; cy = 0; cw = half.width; ch = half.height;
    }
    var out = document.createElement('canvas');
    out.width = tw; out.height = th;
    var ctx = out.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, tw, th);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(cur, cx, cy, cw, ch, 0, 0, tw, th);
    return out;
  }
  function toJpeg(canvas, q) {
    return new Promise(function (resolve, reject) { canvas.toBlob(function (b) { b ? resolve(b) : reject(new Error('encode')); }, 'image/jpeg', q); });
  }
  // -> { full, thumb, width, height }
  function prepareImage(file, fullEdge, thumbEdge) {
    return decodeImage(file).then(function (src) {
      var full = drawScaled(src, fullEdge);
      var thumb = drawScaled(full, thumbEdge);
      if (src.close) try { src.close(); } catch (e) { /* ignore */ }
      return Promise.all([toJpeg(full, 0.88), toJpeg(thumb, 0.8)]).then(function (b) {
        var r = { full: b[0], thumb: b[1], width: full.width, height: full.height };
        full.width = full.height = thumb.width = thumb.height = 0;
        return r;
      });
    });
  }
  function prepareCover(file) {
    return decodeImage(file).then(function (src) { return toJpeg(drawScaled(src, 400, 'square'), 0.85); });
  }
  // Size, length and a still frame from a video, read in the browser.
  function videoInfo(file, posterEdge) {
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(file);
      var v = document.createElement('video');
      var done = false;
      var finish = function (poster) {
        if (done) return; done = true;
        var w = v.videoWidth || 1080, h = v.videoHeight || 1920;
        var d = isFinite(v.duration) ? Math.round(v.duration * 100) / 100 : null;
        v.removeAttribute('src'); v.load();
        URL.revokeObjectURL(url);
        resolve({ width: w, height: h, duration: d, poster: poster, playable: !!v.videoWidth || !!poster });
      };
      var placeholder = function () {
        var c = document.createElement('canvas');
        c.width = 540; c.height = 960;
        var x = c.getContext('2d');
        var g = x.createLinearGradient(0, 0, 540, 960); g.addColorStop(0, '#1b1410'); g.addColorStop(1, '#0d1410');
        x.fillStyle = g; x.fillRect(0, 0, 540, 960);
        x.fillStyle = 'rgba(255,255,255,0.85)'; x.beginPath(); x.moveTo(220, 400); x.lineTo(340, 480); x.lineTo(220, 560); x.closePath(); x.fill();
        return toJpeg(c, 0.8);
      };
      var timer = setTimeout(function () { placeholder().then(finish); }, 15000);
      v.muted = true; v.playsInline = true; v.preload = 'auto';
      v.onloadedmetadata = function () {
        var t = isFinite(v.duration) ? Math.min(0.6, v.duration / 3) : 0.1;
        try { v.currentTime = t; } catch (e) { /* some browsers */ }
      };
      v.onseeked = function () {
        clearTimeout(timer);
        try {
          var c = drawScaled(v, posterEdge || 720);
          toJpeg(c, 0.82).then(finish, function () { placeholder().then(finish); });
        } catch (e) { placeholder().then(finish); }
      };
      v.onerror = function () { clearTimeout(timer); placeholder().then(finish); };
      v.src = url;
    });
  }
  function videoExt(file) {
    var t = (file.type || '').toLowerCase(), n = (file.name || '').toLowerCase();
    if (t === 'video/quicktime' || /\.mov$/.test(n)) return { ext: 'mov', type: 'video/quicktime' };
    if (t === 'video/webm' || /\.webm$/.test(n)) return { ext: 'webm', type: 'video/webm' };
    return { ext: 'mp4', type: 'video/mp4' };
  }
  function isVideo(file) { return /^video\//.test(file.type || '') || /\.(mp4|mov|m4v|webm)$/i.test(file.name || ''); }
  function isImage(file) { return /^image\//.test(file.type || '') || /\.(jpe?g|png|webp|heic|heif|gif)$/i.test(file.name || ''); }
  function mb(n) { return (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' MB'; }

  function upload(path, blob, type) {
    return Promise.resolve(storage().upload(path, blob, { contentType: type, cacheControl: '31536000', upsert: false })).then(function (r) {
      if (r.error) throw r.error;
      return path;
    });
  }
  function removeFiles(paths) {
    paths = (paths || []).filter(Boolean);
    if (!paths.length) return Promise.resolve();
    return Promise.resolve(storage().remove(paths)).catch(function () { /* leftover files are harmless */ });
  }

  // Uploads one new item (photo or video) to <folder>/<uuid>.<ext> plus a thumbnail. Returns the row fields.
  function uploadItem(item, folder, sizes) {
    var id = uuid();
    if (item.kind === 'video') {
      var vx = videoExt(item.file);
      var base = folder + '/' + id;
      return Promise.all([
        upload(base + '.' + vx.ext, item.file, vx.type),
        upload(base + '-thumb.jpg', item.poster, 'image/jpeg')
      ]).then(function (p) {
        return { kind: 'video', storage_path: p[0], thumb_path: p[1], width: item.width, height: item.height, duration_s: item.duration };
      });
    }
    return prepareImage(item.file, sizes.full, sizes.thumb).then(function (img) {
      var base2 = folder + '/' + id;
      return Promise.all([upload(base2 + '.jpg', img.full, 'image/jpeg'), upload(base2 + '-thumb.jpg', img.thumb, 'image/jpeg')]).then(function (p) {
        return { kind: 'image', storage_path: p[0], thumb_path: p[1], width: img.width, height: img.height, duration_s: null };
      });
    });
  }

  // ---- Video shrinking -------------------------------------------------------------------------------------------------
  // Supabase's free plan caps each file at 50 MB, and big files load slowly on phones anyway. A video over the limit (or a
  // heavy one under it) can be re-encoded here in the browser: it's played through once, off-screen and silently, drawn
  // at 720p onto a canvas and recorded (MediaRecorder: H.264 + AAC .mp4 in Safari and Chrome) at a bitrate picked so
  // the result lands under ~45 MB. It takes about as long as the video. Nothing leaves the computer until it's done.
  var SHRINK_TARGET = 45 * 1024 * 1024, SHRINK_OFFER = 25 * 1024 * 1024, SHRINK_EDGE = 1280;
  var shrinkQueue = Promise.resolve();
  function recorderType() {
    if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return '';
    // H.264 first: it plays everywhere, including older iPhones. Plain "video/mp4" can mean VP9 in Chrome.
    var list = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.4D401F,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a',
      'video/mp4;codecs=avc1,opus', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
    for (var i = 0; i < list.length; i++) if (MediaRecorder.isTypeSupported(list[i])) return list[i];
    return '';
  }
  function clock(sec) { sec = Math.max(0, Math.round(sec || 0)); return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); }
  // Asks first (the click also lets Safari play the video with sound), then shrinks. Resolves with the file to use.
  function offerShrink(file, info) {
    var p = shrinkQueue.then(function () { return askAndShrink(file, info); });
    shrinkQueue = p.catch(function () {});
    return p;
  }
  function askAndShrink(file, info) {
    return new Promise(function (resolve, reject) {
      var must = file.size > MAX_VIDEO;
      var type = recorderType();
      var canvasOk = !!(HTMLCanvasElement.prototype.captureStream || HTMLCanvasElement.prototype.mozCaptureStream);
      if (!type || !canvasOk) {
        if (must) reject(new Error(file.name + ' is ' + mb(file.size) + ' (the limit is 50 MB), and this browser can\'t make a smaller copy. Try Safari or Chrome, or export it smaller.'));
        else resolve(file);
        return;
      }
      var dur = info.duration || 0;
      var d = dialog('Make this video smaller?',
        '<p><strong>' + esc(file.name) + '</strong> is ' + mb(file.size) + (dur ? ', ' + clock(dur) + ' long' : '') + '. ' +
          (must ? 'Videos can be up to 50 MB, so the website will make a smaller copy for the News page.' : 'A smaller copy loads much faster for people on their phones.') + '</p>' +
        '<p class="nx-hint">It becomes a 720p .mp4 of about ' + mb(Math.min(SHRINK_TARGET, file.size * 0.6)) + ', which still looks sharp on phones. The video plays through once out of sight (no sound), so it takes about ' + (dur ? clock(dur) : 'as long as the video') + '. Keep this tab open and in front until it finishes. Your original file isn\'t changed.</p>' +
        '<div data-shrink-progress hidden><span class="nx-bar"><span style="transform:scaleX(0.02)"></span></span><p class="nx-hint" data-shrink-text></p></div>',
        '<div class="nx-status" data-nx-status hidden></div><div class="nx-foot-btns">' +
          '<button type="button" class="btn btn-outline" data-shrink-skip>' + (must ? 'Cancel' : 'Use it as it is') + '</button>' +
          '<button type="button" class="btn btn-primary" data-shrink-go>Make a smaller copy</button></div>');
      var settled = false;
      var finish = function (f, err) { if (settled) return; settled = true; d._busy = false; d.close(); if (err) reject(err); else resolve(f); };
      d._onClose = function () { if (!settled) { settled = true; if (must) reject(new Error(file.name + ' wasn\'t added (over 50 MB).')); else resolve(file); } };
      $('[data-shrink-skip]', d).addEventListener('click', function () {
        if (d._job) { d._job.cancel(); return; }
        d.close();
      });
      $('[data-shrink-go]', d).addEventListener('click', function () {
        var go = this; go.disabled = true;
        var skip = $('[data-shrink-skip]', d); skip.textContent = 'Stop';
        d._busy = true;
        $('[data-shrink-progress]', d).hidden = false;
        var bar = $('[data-shrink-progress] .nx-bar span', d), txt = $('[data-shrink-text]', d);
        // Started inside the click, so Safari lets the video and its sound play.
        d._job = shrinkVideo(file, info, type, function (frac, done) {
          bar.style.transform = 'scaleX(' + Math.max(0.02, Math.min(1, frac)) + ')';
          txt.textContent = Math.round(frac * 100) + '% · ' + clock(done) + ' of ' + clock(dur) + ' · keep this tab open';
        });
        d._job.promise.then(function (out) {
          if (out.size > MAX_VIDEO) throw new Error('The smaller copy is still ' + mb(out.size) + '. Trim the video and try again.');
          A.toast(esc(file.name) + ': ' + mb(file.size) + ' → ' + mb(out.size));
          finish(out);
        }).catch(function (e) {
          if (e && e.cancelled) { d._busy = false; d._job = null; go.disabled = false; skip.textContent = must ? 'Cancel' : 'Use it as it is'; $('[data-shrink-progress]', d).hidden = true; return; }
          finish(null, e instanceof Error ? e : new Error(String(e)));
        });
      });
    });
  }
  // Re-encodes a video by playing it into a canvas + audio stream and recording that. Returns { promise, cancel }.
  function shrinkVideo(file, info, type, onProgress) {
    var url = URL.createObjectURL(file);
    var v = document.createElement('video');
    v.playsInline = true; v.preload = 'auto'; v.src = url;
    v.setAttribute('playsinline', '');
    // Off-screen but "visible", so the browser keeps decoding frames at full speed.
    v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1';
    document.body.appendChild(v);
    var AC = window.AudioContext || window.webkitAudioContext;
    var ac = AC ? new AC() : null;
    if (ac && ac.resume) ac.resume();
    var unlocked = v.play();   // within the click: unlocks playback with sound for this element
    var stopped = false, rec = null, raf = 0;
    var cleanup = function () {
      stopped = true;
      if (raf && v.cancelVideoFrameCallback) try { v.cancelVideoFrameCallback(raf); } catch (e) { /* ignore */ }
      try { v.pause(); } catch (e) { /* ignore */ }
      v.removeAttribute('src'); try { v.load(); } catch (e) { /* ignore */ }
      v.remove(); URL.revokeObjectURL(url);
      if (ac && ac.close) ac.close().catch(function () {});
    };
    var cancelFn = function () {};
    var promise = new Promise(function (resolve, reject) {
      cancelFn = function () { if (stopped) return; var e = new Error('Stopped.'); e.cancelled = true; if (rec && rec.state !== 'inactive') { rec.onstop = null; rec.stop(); } cleanup(); reject(e); };
      Promise.resolve(unlocked).catch(function () { /* handled below */ }).then(function () {
        if (v.readyState >= 1) return;
        return new Promise(function (ok, bad) { v.onloadedmetadata = ok; v.onerror = function () { bad(new Error('This browser can\'t read ' + file.name + '.')); }; });
      }).then(function () {
        if (stopped) return;
        v.pause();
        var dur = isFinite(v.duration) && v.duration > 0 ? v.duration : (info.duration || 0);
        if (!dur) throw new Error('Couldn\'t tell how long ' + file.name + ' is.');
        var vw = v.videoWidth || info.width || 1080, vh = v.videoHeight || info.height || 1920;
        var k = Math.min(1, SHRINK_EDGE / Math.max(vw, vh));
        var cw = Math.round(vw * k / 2) * 2, ch = Math.round(vh * k / 2) * 2;
        var audioBps = 128000;
        var total = Math.floor(SHRINK_TARGET * 8 / dur * 0.9);
        var videoBps = Math.min(2500000, total - audioBps);
        if (videoBps < 500000) throw new Error(file.name + ' is ' + clock(dur) + ' long, too long to fit in 50 MB at a watchable quality. Trim it to under about ' + clock(SHRINK_TARGET * 8 * 0.9 / 628000) + ' first.');
        var c = document.createElement('canvas'); c.width = cw; c.height = ch;
        var x = c.getContext('2d');
        x.fillStyle = '#000'; x.fillRect(0, 0, cw, ch);
        var stream = (c.captureStream || c.mozCaptureStream).call(c, 30);
        if (ac) {
          try {
            var src = ac.createMediaElementSource(v);   // the sound goes only into the recording, not the speakers
            var dest = ac.createMediaStreamDestination();
            src.connect(dest);
            dest.stream.getAudioTracks().forEach(function (t) { stream.addTrack(t); });
          } catch (e) { /* no audio track: record the picture only */ }
        } else v.muted = true;
        var chunks = [];
        rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: videoBps, audioBitsPerSecond: audioBps });
        rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
        rec.onerror = function (e) { cleanup(); reject(new Error('The browser stopped while making the smaller copy' + (e && e.error && e.error.message ? ' (' + e.error.message + ')' : '') + '.')); };
        rec.onstop = function () {
          cleanup();
          var mime = type.split(';')[0];
          var out = new Blob(chunks, { type: mime });
          if (!out.size) { reject(new Error('The smaller copy came out empty. Keep the tab in front while it runs, and try again.')); return; }
          var name = String(file.name || 'video').replace(/\.[^.]+$/, '') + '-720p.' + (mime === 'video/webm' ? 'webm' : 'mp4');
          var f; try { f = new File([out], name, { type: mime }); } catch (e) { f = out; f.name = name; }
          resolve(f);
        };
        var draw = function () {
          if (stopped) return;
          x.drawImage(v, 0, 0, cw, ch);
          onProgress(Math.min(1, v.currentTime / dur), v.currentTime);
          raf = v.requestVideoFrameCallback ? v.requestVideoFrameCallback(draw) : requestAnimationFrame(draw);
        };
        v.onended = function () { setTimeout(function () { if (rec && rec.state !== 'inactive') rec.stop(); }, 250); };
        v.currentTime = 0;
        rec.start(1000);
        draw();
        return v.play().catch(function () {
          // Sound wasn't allowed after all: record without it rather than fail.
          v.muted = true; return v.play();
        });
      }).catch(function (e) { if (!stopped) { cleanup(); reject(e); } });
    });
    return { promise: promise, cancel: function () { cancelFn(); } };
  }

  // Reads a picked file just enough to preview it in the editor.
  function readForPreview(file) {
    if (isVideo(file)) {
      if (file.size > SHRINK_OFFER) {
        return videoInfo(file, 720).then(function (info) { return offerShrink(file, info); }).then(function (f) {
          if (f.size > MAX_VIDEO) throw new Error(file.name + ' is ' + mb(f.size) + '. Videos can be up to 50 MB.');
          return previewVideo(f);
        });
      }
      return previewVideo(file);
    }
    return readImageForPreview(file);
  }
  function previewVideo(file) {
    {
      return videoInfo(file, 720).then(function (info) {
        return { kind: 'video', file: file, width: info.width, height: info.height, duration: info.duration, poster: info.poster,
          preview: URL.createObjectURL(info.poster), warn: info.playable ? '' : 'This browser can\'t play this video, so check it plays on your phone after saving.' };
      });
    }
  }
  function readImageForPreview(file) {
    if (!isImage(file)) return Promise.reject(new Error(file.name + ' isn\'t a photo or video.'));
    return decodeImage(file).then(function (src) {
      var s = size(src);
      if (src.close) try { src.close(); } catch (e) { /* ignore */ }
      return { kind: 'image', file: file, width: s.w, height: s.h, preview: URL.createObjectURL(file) };
    });
  }

  // ---- Dialog shell ------------------------------------------------------------------------------------------------------
  function dialog(title, bodyHtml, footHtml, cls) {
    var d = document.createElement('dialog');
    d.className = 'nx-dialog' + (cls ? ' ' + cls : '');
    d.setAttribute('aria-label', title);
    d.innerHTML = '<div class="nx-shell">' +
      '<header class="nx-head"><h2 class="nx-title">' + esc(title) + '</h2><button type="button" class="ig-icon-btn" data-nx-close aria-label="Close">' + IC.close + '</button></header>' +
      '<div class="nx-body">' + bodyHtml + '</div>' +
      '<footer class="nx-foot">' + footHtml + '</footer></div>';
    document.body.appendChild(d);
    d.addEventListener('click', function (e) {
      if (e.target === d || e.target.closest('[data-nx-close]')) tryClose(d);
    });
    d.addEventListener('cancel', function (e) { e.preventDefault(); tryClose(d); });
    d.addEventListener('close', function () { if (d._onClose) d._onClose(); d.remove(); });
    d.showModal();
    return d;
  }
  function tryClose(d) {
    if (d._busy) { A.toast('Hang on, still saving…'); return; }
    if (d._dirty && d._dirty() && !window.confirm('Close without saving your changes?')) return;
    d.close();
  }
  function setBusy(d, busy, text, frac) {
    d._busy = busy;
    $$('.nx-foot button, [data-nx-close]', d).forEach(function (b) { b.disabled = busy; });
    var st = $('[data-nx-status]', d);
    if (st) {
      st.hidden = !text;
      st.innerHTML = text ? '<span>' + esc(text) + '</span>' + (frac != null ? '<span class="nx-bar"><span style="transform:scaleX(' + Math.max(0.02, Math.min(1, frac)) + ')"></span></span>' : '') : '';
    }
  }
  function fail(d, err) {
    setBusy(d, false);
    var st = $('[data-nx-status]', d);
    var msg = err && err.shownAsIs ? err.message : A.friendlyError(err);
    if (st) { st.hidden = false; st.innerHTML = '<span class="nx-error">' + esc(msg) + '</span>'; }
    else A.toast(esc(msg), true);
  }

  // ---- Post editor ---------------------------------------------------------------------------------------------------------
  var ASPECTS = [['1:1', 'Square', '1 / 1'], ['4:5', 'Portrait', '4 / 5'], ['1.91:1', 'Landscape', '1.91 / 1'], ['9:16', 'Reel', '9 / 16']];
  function guessAspect(item) {
    if (!item) return '4:5';
    var r = item.width / item.height;
    if (item.kind === 'video' && r < 0.66) return '9:16';
    if (r < 0.9) return '4:5';
    if (r > 1.25) return '1.91:1';
    return '1:1';
  }

  function loadEvents() {
    if (events) return Promise.resolve(events);
    return Promise.resolve(sb().from('site_events').select('id, name, slug, starts_on').order('starts_on', { ascending: false, nullsFirst: false }).limit(200))
      .then(function (r) { events = (r && r.data) || []; return events; }).catch(function () { events = []; return events; });
  }

  function openPostEditor(post) {
    var isNew = !post;
    var when = toInputs(post ? post.published_at : null);
    var st = {
      items: post ? (post._allMedia || post.media).filter(function (m) { return !m.external; }).map(function (m) {
        return { id: m.id, kind: m.kind, width: m.width, height: m.height, alt_text: m.alt_text || '', preview: A.publicUrl(m.thumb_path), storage_path: m.storage_path, thumb_path: m.thumb_path, orig_alt: m.alt_text || '' };
      }) : [],
      removed: [],
      aspect: post ? post.aspect : null,
      aspectTouched: !!post,
      cur: 0
    };
    var legacyImage = post && (post._allMedia || post.media).some(function (m) { return m.external; });
    var body =
      '<div class="nx-cols">' +
        '<div class="nx-col nx-col--media">' +
          '<div class="nx-preview" data-preview></div>' +
          '<div class="nx-aspects" role="radiogroup" aria-label="Shape">' + ASPECTS.map(function (a) {
            return '<button type="button" role="radio" class="ig-chip" data-aspect="' + a[0] + '" aria-checked="false">' + a[1] + ' <small>' + a[0] + '</small></button>';
          }).join('') + '</div>' +
          '<ul class="nx-strip" data-strip aria-label="Photos and videos in order"></ul>' +
          '<label class="nx-drop" data-drop tabindex="0">' + IC.upload +
            '<span><strong>Add photos or videos</strong><br><small>Drop them here or click to choose. Up to ' + MAX_MEDIA + ', in the order you want. Big videos are made smaller for you.</small></span>' +
            '<input type="file" accept="image/*,video/*" multiple hidden data-file></label>' +
          (legacyImage ? '<p class="nx-hint">This older post uses a picture link. Add photos here to replace it.</p>' : '') +
        '</div>' +
        '<div class="nx-col nx-col--fields">' +
          '<label class="nx-field"><span>Caption</span><textarea data-f="body" rows="6" maxlength="2200" placeholder="Write a caption… #hashtags and @mentions become links">' + esc(post ? post.body || '' : '') + '</textarea><small class="nx-count" data-count></small></label>' +
          '<div class="nx-row">' +
            '<label class="nx-field"><span>Date posted</span><input type="date" data-f="date" value="' + when.date + '" max="2100-12-31" required></label>' +
            '<label class="nx-field nx-field--time"><span>Time</span><input type="time" data-f="time" value="' + when.time + '"></label>' +
          '</div>' +
          '<p class="nx-hint" data-when></p>' +
          '<details class="nx-more"' + (post && (post.location || post.instagram_url || post.ig_like_count || post.collaborators.length || post.event_id || post.title) ? ' open' : '') + '><summary>Instagram details</summary>' +
            '<label class="nx-field"><span>Link to the Instagram post</span><input type="url" data-f="instagram_url" inputmode="url" placeholder="https://www.instagram.com/p/…" value="' + esc(post ? post.instagram_url || '' : '') + '"></label>' +
            '<div class="nx-row">' +
              '<label class="nx-field"><span>Likes on Instagram</span><input type="number" data-f="ig_like_count" min="0" max="100000000" step="1" inputmode="numeric" value="' + (post ? post.ig_like_count || 0 : 0) + '"><small>Added to likes from the website.</small></label>' +
              '<label class="nx-field"><span>Location</span><input type="text" data-f="location" maxlength="120" placeholder="e.g. University of Lincoln" value="' + esc(post ? post.location || '' : '') + '"></label>' +
            '</div>' +
            '<label class="nx-field"><span>Collaborators</span><input type="text" data-f="collaborators" placeholder="Instagram usernames, separated by commas" value="' + esc(post ? post.collaborators.join(', ') : '') + '"><small>Shown as “lincolnacms and …”. Up to 5.</small></label>' +
            '<label class="nx-field"><span>Related event</span><select data-f="event_id"><option value="">None</option></select></label>' +
            '<label class="nx-field"><span>Headline <small>(optional, not on Instagram)</small></span><input type="text" data-f="title" maxlength="150" value="' + esc(post ? post.title || '' : '') + '"></label>' +
          '</details>' +
          '<fieldset class="nx-toggles"><legend class="visually-hidden">Options</legend>' +
            toggle('is_active', 'Show on the website', post ? post.is_active !== false : true) +
            toggle('pinned', 'Pin to the top', post ? !!post.pinned : false) +
            toggle('comments_enabled', 'Allow comments', post ? post.comments_enabled !== false : true) +
            toggle('hide_like_count', 'Hide the like count', post ? !!post.hide_like_count : false) +
            (post && post.instagram_media_id ? toggle('ig_sync', 'Keep the caption the same as on Instagram (likes and comments always refresh)', post.ig_sync !== false) : '') +
          '</fieldset>' +
        '</div>' +
      '</div>';
    var foot = '<div class="nx-status" data-nx-status hidden></div>' +
      '<div class="nx-foot-btns">' +
        '<button type="button" class="btn btn-outline" data-nx-close>Cancel</button>' +
        (isNew ? '<button type="button" class="btn btn-outline" data-save="again">Save and add another</button>' : '') +
        '<button type="button" class="btn btn-primary" data-save="done">' + (isNew ? 'Share post' : 'Save changes') + '</button>' +
      '</div>';
    var d = dialog(isNew ? 'New post' : 'Edit post', body, foot, 'nx-dialog--wide');
    var f = function (k) { return $('[data-f="' + k + '"]', d); };
    var initial = null;
    d._dirty = function () { return snapshot() !== initial || st.items.some(function (i) { return i.file; }) || st.removed.length > 0; };
    d._onClose = function () { st.items.forEach(function (i) { if (i.file && i.preview) URL.revokeObjectURL(i.preview); }); };

    loadEvents().then(function (list) {
      var sel = f('event_id');
      sel.insertAdjacentHTML('beforeend', list.map(function (ev) {
        return '<option value="' + esc(ev.id) + '">' + esc(ev.name) + (ev.starts_on ? ' (' + esc(A.longDate(ev.starts_on)) + ')' : '') + '</option>';
      }).join(''));
      if (post && post.event_id) sel.value = post.event_id;
      initial = snapshot();
    });
    initial = snapshot();

    function snapshot() {
      return JSON.stringify(['body', 'date', 'time', 'instagram_url', 'ig_like_count', 'location', 'collaborators', 'event_id', 'title'].map(function (k) { return f(k).value; })
        .concat($$('[data-t]', d).map(function (t) { return t.checked; }), [st.aspect, st.items.map(function (i) { return (i.id || '') + i.alt_text; }).join('|')]));
    }

    function renderPreview() {
      var box = $('[data-preview]', d);
      var aspect = st.aspect || guessAspect(st.items[0]);
      var css = ASPECTS.filter(function (a) { return a[0] === aspect; })[0][2];
      var num = { '1:1': 1, '4:5': 0.8, '1.91:1': 1.91, '9:16': 0.5625 }[aspect];
      box.style.maxWidth = 'calc(56vh * ' + num + ')';
      $$('[data-aspect]', d).forEach(function (b) { b.setAttribute('aria-checked', b.getAttribute('data-aspect') === aspect ? 'true' : 'false'); b.classList.toggle('is-active', b.getAttribute('data-aspect') === aspect); });
      if (!st.items.length) {
        box.style.aspectRatio = css;
        box.innerHTML = '<div class="nx-preview-empty">' + IC.post + '<span>No photos yet. Leave it empty for a text update.</span></div>';
        return;
      }
      st.cur = Math.min(st.cur, st.items.length - 1);
      var it = st.items[st.cur];
      box.style.aspectRatio = css;
      box.innerHTML = '<img src="' + esc(it.preview) + '" alt="">' +
        (it.kind === 'video' ? '<span class="nx-badge">' + IC.video + (it.duration ? Math.round(it.duration) + 's' : 'Video') + '</span>' : '') +
        (st.items.length > 1 ? '<button type="button" class="ig-nav ig-nav--prev" data-pv="-1" aria-label="Previous"' + (st.cur === 0 ? ' hidden' : '') + '>' + IC.left + '</button>' +
          '<button type="button" class="ig-nav ig-nav--next" data-pv="1" aria-label="Next"' + (st.cur === st.items.length - 1 ? ' hidden' : '') + '>' + IC.right + '</button>' +
          '<span class="ig-count">' + (st.cur + 1) + '/' + st.items.length + '</span>' : '') +
        '<label class="nx-alt"><span class="visually-hidden">Alt text for this ' + (it.kind === 'video' ? 'video' : 'photo') + '</span><input type="text" data-alt maxlength="500" placeholder="Alt text: describe this ' + (it.kind === 'video' ? 'video' : 'photo') + ' for screen readers" value="' + esc(it.alt_text) + '"></label>' +
        (it.warn ? '<p class="nx-warn">' + esc(it.warn) + '</p>' : '');
    }
    function renderStrip() {
      $('[data-strip]', d).innerHTML = st.items.map(function (it, i) {
        return '<li class="nx-thumb' + (i === st.cur ? ' is-current' : '') + '" draggable="true" data-idx="' + i + '">' +
          '<button type="button" class="nx-thumb-pick" data-pick="' + i + '" aria-label="Show ' + (it.kind === 'video' ? 'video' : 'photo') + ' ' + (i + 1) + '"><img src="' + esc(it.preview) + '" alt="">' +
          (it.kind === 'video' ? '<span class="nx-thumb-kind">' + IC.video + '</span>' : '') + '<span class="nx-thumb-n">' + (i + 1) + '</span></button>' +
          '<span class="nx-thumb-ctl">' +
            '<button type="button" data-move="' + i + '" data-dir="-1" aria-label="Move earlier"' + (i === 0 ? ' disabled' : '') + '>' + IC.left + '</button>' +
            '<button type="button" data-remove="' + i + '" aria-label="Remove">' + IC.trash + '</button>' +
            '<button type="button" data-move="' + i + '" data-dir="1" aria-label="Move later"' + (i === st.items.length - 1 ? ' disabled' : '') + '>' + IC.right + '</button>' +
          '</span></li>';
      }).join('');
      $('[data-drop]', d).hidden = st.items.length >= MAX_MEDIA;
    }
    function renderWhen() {
      var iso = fromInputs(f('date').value, f('time').value);
      var el = $('[data-when]', d);
      if (!iso) { el.textContent = 'Choose the date it was posted on Instagram.'; el.className = 'nx-hint nx-error'; return; }
      var future = new Date(iso).getTime() > Date.now() + 60000;
      el.className = 'nx-hint' + (future ? ' nx-hint--sched' : '');
      el.textContent = future
        ? 'Scheduled: it will appear on ' + A.fullDateTime(iso) + '.'
        : 'Shows as posted ' + A.fullDateTime(iso) + '. Use the original Instagram date for older posts.';
    }
    function renderCount() {
      var n = f('body').value.length;
      $('[data-count]', d).textContent = n + ' / 2,200';
      $('[data-count]', d).classList.toggle('is-near', n > 2000);
    }
    function all() { renderPreview(); renderStrip(); }

    function addFiles(files) {
      files = Array.prototype.slice.call(files || []);
      var room = MAX_MEDIA - st.items.length;
      if (files.length > room) A.toast('A post can have up to ' + MAX_MEDIA + ' photos and videos. The first ' + room + ' were added.', true);
      files = files.slice(0, Math.max(0, room));
      if (!files.length) return;
      setBusy(d, true, 'Reading ' + (files.length === 1 ? '1 file' : files.length + ' files') + '…');
      var errors = [];
      inParallel(files, 3, function (file) {
        return readForPreview(file).catch(function (e) { errors.push(e.message || String(e)); return null; });
      }).then(function (list) {
        setBusy(d, false);
        list.filter(Boolean).forEach(function (it) { it.alt_text = ''; st.items.push(it); });
        if (!st.aspectTouched && st.items.length) st.aspect = guessAspect(st.items[0]);
        if (errors.length) A.toast(esc(errors.join(' ')), true);
        all();
      });
    }

    var drop = $('[data-drop]', d);
    var input = $('[data-file]', d);
    input.addEventListener('change', function () { addFiles(input.files); input.value = ''; });
    drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
    d.addEventListener('dragover', function (e) { if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types, 'Files') !== -1) { e.preventDefault(); drop.classList.add('is-over'); } });
    d.addEventListener('dragleave', function (e) { if (!d.contains(e.relatedTarget)) drop.classList.remove('is-over'); });
    d.addEventListener('drop', function (e) {
      if (!e.dataTransfer || !e.dataTransfer.files.length) return;
      e.preventDefault(); drop.classList.remove('is-over'); addFiles(e.dataTransfer.files);
    });

    // Drag thumbnails to reorder.
    var dragFrom = null;
    d.addEventListener('dragstart', function (e) { var li = e.target.closest && e.target.closest('.nx-thumb'); if (li) { dragFrom = +li.getAttribute('data-idx'); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', String(dragFrom)); } catch (x) { /* ignore */ } } });
    d.addEventListener('dragover', function (e) { var li = e.target.closest && e.target.closest('.nx-thumb'); if (li && dragFrom != null) { e.preventDefault(); $$('.nx-thumb', d).forEach(function (x) { x.classList.toggle('is-target', x === li); }); } });
    d.addEventListener('drop', function (e) {
      var li = e.target.closest && e.target.closest('.nx-thumb');
      if (!li || dragFrom == null) return;
      e.preventDefault();
      var to = +li.getAttribute('data-idx');
      var it = st.items.splice(dragFrom, 1)[0];
      st.items.splice(to, 0, it);
      st.cur = to; dragFrom = null; all();
    });
    d.addEventListener('dragend', function () { dragFrom = null; $$('.nx-thumb', d).forEach(function (x) { x.classList.remove('is-target'); }); });

    d.addEventListener('click', function (e) {
      var b;
      if ((b = e.target.closest('[data-aspect]'))) { st.aspect = b.getAttribute('data-aspect'); st.aspectTouched = true; renderPreview(); }
      else if ((b = e.target.closest('[data-pv]'))) { st.cur += +b.getAttribute('data-pv'); all(); }
      else if ((b = e.target.closest('[data-pick]'))) { st.cur = +b.getAttribute('data-pick'); all(); }
      else if ((b = e.target.closest('[data-move]'))) {
        var i = +b.getAttribute('data-move'), j = i + (+b.getAttribute('data-dir'));
        if (j < 0 || j >= st.items.length) return;
        var t = st.items[i]; st.items[i] = st.items[j]; st.items[j] = t; st.cur = j; all();
        var again = $('[data-move="' + j + '"][data-dir="' + b.getAttribute('data-dir') + '"]', d) || $('[data-pick="' + j + '"]', d);
        if (again) again.focus();
      }
      else if ((b = e.target.closest('[data-remove]'))) {
        var k = +b.getAttribute('data-remove');
        var gone = st.items.splice(k, 1)[0];
        if (gone.id) st.removed.push(gone);
        else if (gone.preview) URL.revokeObjectURL(gone.preview);
        if (!st.aspectTouched) st.aspect = st.items.length ? guessAspect(st.items[0]) : null;
        all();
      }
      else if ((b = e.target.closest('[data-save]'))) save(b.getAttribute('data-save') === 'again');
    });
    d.addEventListener('input', function (e) {
      if (e.target.hasAttribute('data-alt')) { st.items[st.cur].alt_text = e.target.value; return; }
      var k = e.target.getAttribute('data-f');
      if (k === 'body') renderCount();
      if (k === 'date' || k === 'time') renderWhen();
    });
    f('instagram_url').addEventListener('change', function () {
      var c = cleanIgUrl(this.value);
      if (c) this.value = c;
      this.setCustomValidity(c === null ? 'Paste a link to an instagram.com post.' : '');
    });

    function collect() {
      var body = f('body').value.trim();
      var title = f('title').value.trim();
      var iso = fromInputs(f('date').value, f('time').value);
      var ig = cleanIgUrl(f('instagram_url').value);
      var collabs = f('collaborators').value.split(/[,\s]+/).map(cleanHandle).filter(Boolean);
      var likes = parseInt(f('ig_like_count').value || '0', 10);
      var problems = [];
      if (!iso) problems.push('Choose the date it was posted.');
      if (ig === null) problems.push('The Instagram link must be an instagram.com address.');
      if (collabs.some(function (c) { return !validHandle(c); })) problems.push('Collaborators must be Instagram usernames (letters, numbers, . and _).');
      if (collabs.length > 5) problems.push('Up to 5 collaborators.');
      if (!(likes >= 0)) problems.push('Likes must be 0 or more.');
      if (!st.items.length && !body && !title && !legacyImage) problems.push('Add a photo or video, or write a caption.');
      var videos = st.items.filter(function (i) { return i.kind === 'video'; }).length;
      var aspect = st.aspect || guessAspect(st.items[0]);
      var type = !st.items.length && !legacyImage ? 'text' : (st.items.length === 1 && videos === 1 && aspect === '9:16' ? 'reel' : 'post');
      return {
        problems: problems,
        row: {
          body: body, title: title || null, published_at: iso, instagram_url: ig || null, location: f('location').value.trim() || null,
          collaborators: collabs, ig_like_count: likes || 0, event_id: f('event_id').value || null, aspect: aspect, post_type: type,
          is_active: $('[data-t="is_active"]', d).checked, pinned: $('[data-t="pinned"]', d).checked,
          comments_enabled: $('[data-t="comments_enabled"]', d).checked, hide_like_count: $('[data-t="hide_like_count"]', d).checked
        },
        igSync: $('[data-t="ig_sync"]', d)
      };
    }

    function save(again) {
      var c = collect();
      if (c.problems.length) { fail(d, new Error(c.problems.join(' '))); return; }
      var postId = isNew ? uuid() : post.id;
      var folder = 'posts/' + postId;
      var fresh = st.items.filter(function (i) { return i.file; });
      var uploaded = [];
      var doneCount = 0;
      setBusy(d, true, fresh.length ? 'Uploading 1 of ' + fresh.length + '…' : 'Saving…', fresh.length ? 0.02 : null);
      inParallel(fresh, 3, function (it) {
        return uploadItem(it, folder, { full: 1440, thumb: 640 }).then(function (r) {
          it.uploaded = r;
          uploaded.push(r.storage_path, r.thumb_path);
          doneCount++;
          setBusy(d, true, doneCount < fresh.length ? 'Uploading ' + (doneCount + 1) + ' of ' + fresh.length + '…' : 'Saving…', doneCount / fresh.length);
        });
      }).then(function () {
        var row = c.row;
        if (c.igSync) row.ig_sync = c.igSync.checked;
        if (isNew) { row.id = postId; return run(sb().from('news_posts').insert(row)); }
        if (legacyImage && st.items.length) row.image_url = null;
        return run(sb().from('news_posts').update(row).eq('id', postId));
      }).then(function () {
        var rows = fresh.map(function (it) {
          var u = it.uploaded;
          it.id = uuid();
          return { id: it.id, post_id: postId, kind: u.kind, storage_path: u.storage_path, thumb_path: u.thumb_path, width: u.width, height: u.height, duration_s: u.duration_s, alt_text: it.alt_text.trim() || null, display_order: 0 };
        });
        return rows.length ? run(sb().from('news_media').insert(rows)) : null;
      }).then(function () {
        var jobs = [];
        if (st.removed.length) {
          jobs.push(run(sb().from('news_media').delete().in('id', st.removed.map(function (r) { return r.id; }))).then(function () {
            return removeFiles([].concat.apply([], st.removed.map(function (r) { return [r.storage_path, r.thumb_path]; })));
          }));
        }
        st.items.forEach(function (it) {
          if (!it.file && it.alt_text !== it.orig_alt) jobs.push(run(sb().from('news_media').update({ alt_text: it.alt_text.trim() || null }).eq('id', it.id)));
        });
        if (st.items.length) jobs.push(run(sb().rpc('news_reorder', { p_table: 'media', p_ids: st.items.map(function (i) { return i.id; }) })));
        return Promise.all(jobs);
      }).then(function () {
        setBusy(d, false);
        st.items.forEach(function (i) { if (i.file && i.preview) URL.revokeObjectURL(i.preview); i.file = null; });
        d._dirty = function () { return false; };
        return A.reload(isNew ? null : postId).then(function () {
          A.toast(isNew ? (c.row.is_active ? (A.isScheduled({ published_at: c.row.published_at }) ? 'Post scheduled' : 'Post shared') : 'Saved as hidden') : 'Changes saved');
          if (again) { d.close(); openPostEditor(null); }
          else { d.close(); if (isNew && c.row.is_active) scrollToPost(postId); }
        });
      }).catch(function (err) {
        // A brand new post that failed part-way: tidy up whatever was uploaded so nothing is left behind.
        if (isNew) {
          Promise.resolve(sb().from('news_posts').delete().eq('id', postId)).catch(function () {});
          removeFiles(uploaded);
          fresh.forEach(function (it) { it.uploaded = null; if (it.id && !it.storage_path) it.id = null; });
        }
        fail(d, err);
      });
    }

    renderCount(); renderWhen(); all();
    setTimeout(function () { (st.items.length ? f('body') : drop).focus(); }, 30);
  }

  function toggle(key, label, on) {
    return '<label class="nx-toggle"><input type="checkbox" data-t="' + key + '"' + (on ? ' checked' : '') + '><span class="nx-switch" aria-hidden="true"></span><span>' + esc(label) + '</span></label>';
  }

  function scrollToPost(id) {
    setTimeout(function () {
      var el = document.getElementById('post-' + id);
      if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
      else A.openPost(id);
    }, 60);
  }

  // ---- Quick actions ----------------------------------------------------------------------------------------------------------
  function setField(p, patch, msg) {
    return run(sb().from('news_posts').update(patch).eq('id', p.id)).then(function () {
      return A.reload(p.id);
    }).then(function () { A.toast(msg); }).catch(function (e) { A.toast(A.friendlyError(e), true); });
  }
  function deletePost(p) {
    var what = p.media.length ? 'This removes the post, its ' + (p.media.length === 1 ? 'photo' : p.media.length + ' photos and videos') + ', likes and comments.' : 'This removes the post, its likes and comments.';
    if (!window.confirm('Delete this post? ' + what + ' It can\'t be undone. (To take it off the website for now, choose Hide instead.)')) return;
    var files = [].concat.apply([], (p._allMedia || p.media).filter(function (m) { return !m.external; }).map(function (m) { return [m.storage_path, m.thumb_path]; }));
    run(sb().from('news_posts').delete().eq('id', p.id)).then(function () {
      removeFiles(files);
      if (A.modalPost() && A.modalPost().id === p.id) A.closePost();
      return A.reload();
    }).then(function () { A.toast('Post deleted'); }).catch(function (e) { A.toast(A.friendlyError(e), true); });
  }

  // ---- Copy comments over from Instagram -------------------------------------------------------------------------------------
  // Paste formats it understands:
  //   username: comment                       (one per line; "> " or "↳" at the start makes it a reply to the one above)
  //   username: comment · 12 likes            (likes are optional)
  //   Text copied straight from Instagram on a computer (username, comment, "2w", "3 likes", "Reply" lines).
  function parsePasted(text, baseIso) {
    var lines = String(text || '').replace(/\r/g, '').split('\n');
    var out = [];
    var looksCopied = lines.filter(function (l) { return /^\s*reply\s*$/i.test(l); }).length >= 1 && !lines.some(function (l) { return /^\s*[>↳]?\s*@?[A-Za-z0-9._]{1,30}\s*:\s+\S/.test(l); });
    if (looksCopied) {
      var block = [];
      var flush = function () {
        var b = block.filter(function (l) { return l.trim() && !/^(verified|edited|see translation|·)$/i.test(l.trim()); });
        block = [];
        if (b.length < 2) return;
        var user = cleanHandle(b[0].split(/\s+/)[0]);
        if (!validHandle(user)) return;
        var age = null, likes = 0, textLines = [];
        b.slice(1).forEach(function (l) {
          var t = l.trim(), m;
          if ((m = t.match(/^(\d+)\s*([smhdw]|wk|wks|min|mins|hr|hrs|y)$/i))) age = ageMs(+m[1], m[2]);
          else if ((m = t.match(/^([\d,.]+)\s*likes?$/i))) likes = parseInt(m[1].replace(/[,.]/g, ''), 10) || 0;
          else if (!/^(view|hide)\s+(all\s+)?(\d+\s+)?(more\s+)?repl/i.test(t) && !/^(\d+)\s*([smhdw])\s*(·|•)?\s*([\d,]+\s*likes?)?\s*(·|•)?\s*reply$/i.test(t)) textLines.push(t);
        });
        if (!textLines.length) return;
        out.push({ user: user, body: textLines.join('\n'), likes: likes, reply: false, when: age != null ? new Date(Date.now() - age).toISOString() : null });
      };
      lines.forEach(function (l) { if (/^\s*reply\s*$/i.test(l)) flush(); else block.push(l); });
      flush();
    } else {
      lines.forEach(function (l) {
        var m = l.match(/^\s*([>↳]|-{1,2}>)?\s*@?([A-Za-z0-9._]{1,30})\s*:\s*(.+?)\s*$/);
        if (!m) {
          if (l.trim() && out.length) out[out.length - 1].body += '\n' + l.trim(); // a comment over several lines
          return;
        }
        var body = m[3], likes = 0, lm = body.match(/\s*[·•|-]\s*([\d,]+)\s*likes?\s*$/i);
        if (lm) { likes = parseInt(lm[1].replace(/,/g, ''), 10) || 0; body = body.slice(0, lm.index); }
        out.push({ user: m[2], body: body.trim(), likes: likes, reply: !!m[1] && out.length > 0, when: null });
      });
    }
    // Comments without a known time are spaced a minute apart from the chosen start, in order.
    var base = new Date(baseIso || Date.now()).getTime();
    out.forEach(function (c, i) { if (!c.when) c.when = new Date(base + i * 60000).toISOString(); });
    return out.filter(function (c) { return c.body; });
  }
  function ageMs(n, unit) {
    unit = unit.toLowerCase();
    var MIN = 60000, H = 60 * MIN, D = 24 * H;
    if (unit === 's') return n * 1000;
    if (unit === 'm' || unit === 'min' || unit === 'mins') return n * MIN;
    if (unit === 'h' || unit === 'hr' || unit === 'hrs') return n * H;
    if (unit === 'd') return n * D;
    if (unit === 'y') return n * 365 * D;
    return n * 7 * D;
  }

  function openCommentImport(p) {
    var startIso = new Date(new Date(p.published_at).getTime() + 30 * 60000).toISOString();
    var start = toInputs(startIso);
    var thumb = p.media[0] ? (p.media[0].external || A.publicUrl(p.media[0].thumb_path)) : '';
    var body =
      '<div class="nx-postref">' + (thumb ? '<img src="' + esc(thumb) + '" alt="">' : '') +
        '<div><strong>' + esc(p.title || String(p.body || '').slice(0, 90) || 'Post') + '</strong><small>Posted ' + esc(A.longDate(p.published_at)) + (p.instagram_url ? ' · <a href="' + esc(A.safeHttpUrl(p.instagram_url)) + '" target="_blank" rel="noopener">Open on Instagram</a>' : '') + '</small></div></div>' +
      '<div class="nx-tabs" role="tablist">' +
        '<button type="button" role="tab" class="nx-tab is-active" aria-selected="true" data-tab="one">One at a time</button>' +
        '<button type="button" role="tab" class="nx-tab" aria-selected="false" data-tab="many">Paste many</button>' +
      '</div>' +
      '<form class="nx-pane" data-pane="one">' +
        '<div class="nx-row">' +
          '<label class="nx-field"><span>Instagram username</span><input type="text" data-c="user" required maxlength="40" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="e.g. jane.doe"></label>' +
          '<label class="nx-field nx-field--sm"><span>Likes</span><input type="number" data-c="likes" min="0" value="0" inputmode="numeric"></label>' +
        '</div>' +
        '<label class="nx-field"><span>Comment</span><textarea data-c="body" rows="3" required maxlength="2200"></textarea></label>' +
        '<div class="nx-row">' +
          '<label class="nx-field"><span>Date</span><input type="date" data-c="date" value="' + start.date + '" required></label>' +
          '<label class="nx-field nx-field--time"><span>Time</span><input type="time" data-c="time" value="' + start.time + '"></label>' +
        '</div>' +
        '<label class="nx-field"><span>Reply to</span><select data-c="parent"><option value="">Nobody (a new comment)</option></select></label>' +
        '<button type="submit" class="btn btn-primary">Add comment</button>' +
      '</form>' +
      '<div class="nx-pane" data-pane="many" hidden>' +
        '<label class="nx-field"><span>Paste comments</span><textarea data-m="text" rows="8" spellcheck="false" placeholder="jane.doe: This was amazing 🔥\n> lincolnacms: Thank you Jane!\nsam_k: When is the next one? · 3 likes"></textarea>' +
          '<small>One per line as <code>username: comment</code>. Start a line with <code>&gt;</code> to make it a reply to the comment above. Add <code>· 3 likes</code> at the end for likes. Text copied straight from Instagram on a computer also works.</small></label>' +
        '<div class="nx-row">' +
          '<label class="nx-field"><span>First comment’s date</span><input type="date" data-m="date" value="' + start.date + '"></label>' +
          '<label class="nx-field nx-field--time"><span>Time</span><input type="time" data-m="time" value="' + start.time + '"></label>' +
        '</div>' +
        '<p class="nx-hint">Each comment is dated a minute after the one before, so they keep their order.</p>' +
        '<div data-m="preview"></div>' +
      '</div>' +
      '<h3 class="nx-sub">Comments on this post <span data-c="count"></span></h3>' +
      '<div class="nx-cmt-list" data-c="list"><p class="ig-muted">Loading…</p></div>';
    var foot = '<div class="nx-status" data-nx-status hidden></div><div class="nx-foot-btns"><button type="button" class="btn btn-outline" data-nx-close>Done</button></div>';
    var d = dialog('Copy comments from Instagram', body, foot, 'nx-dialog--comments');
    var rows = [];
    var parsed = [];
    var changed = false;
    d._onClose = function () { if (changed) A.reload(p.id); };

    function load() {
      return run(sb().from('news_comments').select('*').eq('post_id', p.id).order('created_at', { ascending: true })).then(function (data) {
        rows = data || [];
        renderList();
      }).catch(function (e) { $('[data-c="list"]', d).innerHTML = '<p class="nx-error">' + esc(A.friendlyError(e)) + '</p>'; });
    }
    function renderList() {
      var top = rows.filter(function (r) { return !r.parent_id; });
      var kids = {};
      rows.forEach(function (r) { if (r.parent_id) (kids[r.parent_id] = kids[r.parent_id] || []).push(r); });
      $('[data-c="count"]', d).textContent = rows.length ? '(' + rows.length + ')' : '';
      var one = function (r, isReply) {
        return '<li class="nx-cmt' + (isReply ? ' is-reply' : '') + '"><div><strong>' + esc(r.author_name) + '</strong>' +
          (r.source === 'instagram' ? ' <span class="nx-tag">Instagram</span>' : ' <span class="nx-tag nx-tag--site">Website</span>') +
          '<p>' + esc(r.body) + '</p><small>' + esc(A.fullDateTime(r.created_at)) + (r.ig_like_count ? ' · ' + r.ig_like_count + ' likes' : '') + '</small></div>' +
          '<button type="button" class="ig-icon-btn" data-del="' + esc(r.id) + '" aria-label="Delete comment by ' + esc(r.author_name) + '">' + IC.trash + '</button></li>';
      };
      $('[data-c="list"]', d).innerHTML = rows.length ? '<ul>' + top.map(function (r) {
        return one(r) + (kids[r.id] || []).map(function (k) { return one(k, true); }).join('');
      }).join('') + '</ul>' : '<p class="ig-muted">No comments yet.</p>';
      var sel = $('[data-c="parent"]', d), keep = sel.value;
      sel.innerHTML = '<option value="">Nobody (a new comment)</option>' + top.map(function (r) {
        return '<option value="' + esc(r.id) + '">' + esc(r.author_name) + ': ' + esc(String(r.body).slice(0, 50)) + '</option>';
      }).join('');
      sel.value = keep;
    }
    function renderParsed() {
      var box = $('[data-m="preview"]', d);
      if (!parsed.length) { box.innerHTML = ''; return; }
      box.innerHTML = '<table class="nx-table"><thead><tr><th scope="col">Username</th><th scope="col">Comment</th><th scope="col">Likes</th><th scope="col">Date</th><th scope="col"><span class="visually-hidden">Remove</span></th></tr></thead><tbody>' +
        parsed.map(function (c, i) {
          return '<tr' + (c.reply ? ' class="is-reply"' : '') + '><td>' + (c.reply ? '↳ ' : '') + esc(c.user) + '</td><td>' + esc(c.body) + '</td><td>' + (c.likes || '') + '</td><td>' + esc(A.shortAgo(c.when)) + '</td>' +
            '<td><button type="button" class="ig-icon-btn" data-drop-row="' + i + '" aria-label="Leave this one out">' + IC.close + '</button></td></tr>';
        }).join('') + '</tbody></table>' +
        '<button type="button" class="btn btn-primary" data-add-many>Add ' + (parsed.length === 1 ? '1 comment' : parsed.length + ' comments') + '</button>';
    }
    function reparse() {
      var text = $('[data-m="text"]', d).value;
      parsed = parsePasted(text, fromInputs($('[data-m="date"]', d).value, $('[data-m="time"]', d).value));
      var bad = parsed.filter(function (c) { return !validHandle(c.user); });
      parsed = parsed.filter(function (c) { return validHandle(c.user); });
      renderParsed();
      if (text.trim() && !parsed.length) $('[data-m="preview"]', d).innerHTML = '<p class="nx-error">Couldn\'t find any comments. Write them as <code>username: comment</code>, one per line.</p>';
      else if (bad.length) $('[data-m="preview"]', d).insertAdjacentHTML('afterbegin', '<p class="nx-warn">' + bad.length + ' line(s) skipped: the username isn\'t a valid Instagram username.</p>');
    }

    function addMany() {
      if (!parsed.length) return;
      var tops = [], replies = [];
      var lastTopId = null;
      parsed.forEach(function (c) {
        var row = { id: uuid(), post_id: p.id, member_id: null, source: 'instagram', author_name: c.user, body: c.body.slice(0, 2200), ig_like_count: c.likes || 0, created_at: c.when };
        if (c.reply && lastTopId) { row.parent_id = lastTopId; replies.push(row); }
        else { lastTopId = row.id; tops.push(row); }
      });
      setBusy(d, true, 'Adding ' + parsed.length + ' comments…');
      run(sb().from('news_comments').insert(tops)).then(function () {
        return replies.length ? run(sb().from('news_comments').insert(replies)) : null;
      }).then(function () {
        setBusy(d, false);
        changed = true;
        A.toast('Added ' + (parsed.length === 1 ? '1 comment' : parsed.length + ' comments'));
        parsed = []; $('[data-m="text"]', d).value = ''; renderParsed();
        return load();
      }).catch(function (e) { fail(d, e); });
    }

    d.addEventListener('click', function (e) {
      var b;
      if ((b = e.target.closest('[data-tab]'))) {
        var tab = b.getAttribute('data-tab');
        $$('[data-tab]', d).forEach(function (t) { var on = t === b; t.classList.toggle('is-active', on); t.setAttribute('aria-selected', on ? 'true' : 'false'); });
        $$('[data-pane]', d).forEach(function (pn) { pn.hidden = pn.getAttribute('data-pane') !== tab; });
      } else if ((b = e.target.closest('[data-drop-row]'))) {
        parsed.splice(+b.getAttribute('data-drop-row'), 1); renderParsed();
      } else if ((b = e.target.closest('[data-add-many]'))) addMany();
      else if ((b = e.target.closest('[data-del]'))) {
        var id = b.getAttribute('data-del');
        if (!window.confirm('Delete this comment' + (rows.some(function (r) { return r.parent_id === id; }) ? ' and its replies' : '') + '?')) return;
        run(sb().from('news_comments').delete().eq('id', id)).then(function () { changed = true; return load(); }).catch(function (er) { A.toast(A.friendlyError(er), true); });
      }
    });
    var pt = 0;
    d.addEventListener('input', function (e) {
      if (e.target.hasAttribute('data-m')) { clearTimeout(pt); pt = setTimeout(reparse, 200); }
    });
    $('[data-pane="one"]', d).addEventListener('submit', function (e) {
      e.preventDefault();
      var user = cleanHandle($('[data-c="user"]', d).value);
      var text = $('[data-c="body"]', d).value.trim();
      var iso = fromInputs($('[data-c="date"]', d).value, $('[data-c="time"]', d).value);
      if (!validHandle(user)) { fail(d, new Error('That isn\'t an Instagram username (letters, numbers, . and _ only).')); return; }
      if (!text || !iso) return;
      var row = { post_id: p.id, member_id: null, source: 'instagram', author_name: user, body: text, ig_like_count: parseInt($('[data-c="likes"]', d).value || '0', 10) || 0, created_at: iso };
      var parent = $('[data-c="parent"]', d).value;
      if (parent) row.parent_id = parent;
      setBusy(d, true, 'Adding…');
      run(sb().from('news_comments').insert(row)).then(function () {
        setBusy(d, false);
        changed = true;
        $('[data-c="user"]', d).value = ''; $('[data-c="body"]', d).value = ''; $('[data-c="likes"]', d).value = '0';
        // Next comment defaults to a minute later, so a run of comments stays in order.
        var nx = toInputs(new Date(new Date(iso).getTime() + 60000).toISOString());
        $('[data-c="date"]', d).value = nx.date; $('[data-c="time"]', d).value = nx.time;
        $('[data-c="user"]', d).focus();
        A.toast('Comment added');
        return load();
      }).catch(function (er) { fail(d, er); });
    });
    load();
    setTimeout(function () { $('[data-c="user"]', d).focus(); }, 30);
  }

  // ---- Import stories into a highlight -------------------------------------------------------------------------------------
  // Instagram's API never shares highlights, and only shares a story while it's live. So stories come from two places:
  //   * Saved automatically: every story posted since the importer was connected (instagram-sync saves live stories
  //     each hour into news_story_archive, migration 149).
  //   * Instagram's "Download your information" export, for anything older: read here in the browser (an unzipped
  //     folder, or the .zip itself, read piece by piece so even a large export is fine). Each story keeps the exact
  //     date and time Instagram recorded for it.

  // Minimal ZIP reader: lists entries from the central directory and inflates one entry at a time with the browser's
  // DecompressionStream, so the whole archive never has to fit in memory. Handles Zip64 (exports over 4 GB).
  function readZip(file) {
    function bytes(start, end) { return file.slice(start, end).arrayBuffer().then(function (b) { return new DataView(b); }); }
    function u64(dv, o) { return dv.getUint32(o, true) + dv.getUint32(o + 4, true) * 4294967296; }
    var tailLen = Math.min(file.size, 65557);
    return bytes(file.size - tailLen, file.size).then(function (dv) {
      var p = -1;
      for (var i = dv.byteLength - 22; i >= 0; i--) if (dv.getUint32(i, true) === 0x06054b50) { p = i; break; }
      if (p < 0) throw new Error('That file isn\'t a .zip file Instagram made. Unzip it and choose the folder instead.');
      var count = dv.getUint16(p + 10, true), cdSize = dv.getUint32(p + 12, true), cdOff = dv.getUint32(p + 16, true);
      if (count !== 0xffff && cdSize !== 0xffffffff && cdOff !== 0xffffffff) return { cdOff: cdOff, cdSize: cdSize };
      var loc = p - 20;
      if (loc < 0 || dv.getUint32(loc, true) !== 0x07064b50) throw new Error('This .zip file is damaged. Download it again from Instagram.');
      var z64 = u64(dv, loc + 8);
      return bytes(z64, z64 + 56).then(function (d6) {
        if (d6.getUint32(0, true) !== 0x06064b50) throw new Error('This .zip file is damaged. Download it again from Instagram.');
        return { cdOff: u64(d6, 48), cdSize: u64(d6, 40) };
      });
    }).then(function (cd) {
      return bytes(cd.cdOff, cd.cdOff + cd.cdSize).then(function (dv) {
        var out = [], o = 0, dec = new TextDecoder();
        while (o + 46 <= dv.byteLength && dv.getUint32(o, true) === 0x02014b50) {
          var method = dv.getUint16(o + 10, true);
          var comp = dv.getUint32(o + 20, true), size = dv.getUint32(o + 24, true);
          var nl = dv.getUint16(o + 28, true), xl = dv.getUint16(o + 30, true), cl = dv.getUint16(o + 32, true);
          var off = dv.getUint32(o + 42, true);
          var name = dec.decode(new Uint8Array(dv.buffer, dv.byteOffset + o + 46, nl));
          var x = o + 46 + nl, xe = x + xl;
          while (x + 4 <= xe) {
            var id = dv.getUint16(x, true), len = dv.getUint16(x + 2, true), q = x + 4;
            if (id === 1) {
              if (size === 0xffffffff) { size = u64(dv, q); q += 8; }
              if (comp === 0xffffffff) { comp = u64(dv, q); q += 8; }
              if (off === 0xffffffff) { off = u64(dv, q); }
            }
            x += 4 + len;
          }
          if (!/\/$/.test(name)) out.push(zipEntry(file, name, method, off, comp, size));
          o += 46 + nl + xl + cl;
        }
        return out;
      });
    });
  }
  function zipEntry(file, name, method, off, comp, size) {
    var cached = null;
    return {
      path: name, size: size,
      blob: function () {
        if (cached) return cached;
        cached = file.slice(off, off + 30).arrayBuffer().then(function (b) {
          var dv = new DataView(b);
          var start = off + 30 + dv.getUint16(26, true) + dv.getUint16(28, true);
          var raw = file.slice(start, start + comp);
          var type = mimeFor(name);
          if (method === 0) return raw.slice(0, raw.size, type);
          if (method !== 8 || typeof DecompressionStream === 'undefined') throw new Error('This browser can\'t open the .zip file. Unzip it and choose the folder instead.');
          return new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob().then(function (bl) { return bl.slice(0, bl.size, type); });
        });
        cached.catch(function () { cached = null; });
        return cached;
      }
    };
  }
  function mimeFor(name) {
    var m = /\.([a-z0-9]+)$/i.exec(name || '');
    var e = m ? m[1].toLowerCase() : '';
    return { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', gif: 'image/gif', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', json: 'application/json' }[e] || '';
  }
  function folderEntries(files) {
    return Array.prototype.map.call(files, function (f) {
      return { path: f.webkitRelativePath || f.name, size: f.size, blob: function () { return Promise.resolve(f); } };
    });
  }
  // Instagram's JSON escapes UTF-8 as Latin-1 ("CafÃ©"); this turns it back into normal text.
  function fixText(s) {
    s = String(s == null ? '' : s);
    try { return decodeURIComponent(escape(s)); } catch (e) { return s; }
  }
  var MEDIA_EXT = /\.(jpe?g|png|webp|heic|heif|gif|mp4|m4v|mov|webm)$/i;
  var VIDEO_EXT = /\.(mp4|m4v|mov|webm)$/i;
  function normPath(p) { return String(p || '').replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/\/{2,}/g, '/'); }
  // Is this file inside a stories folder (media/stories/202405/..., archived_stories/, story/ ...)?
  function inStoryFolder(p) { return /(^|\/)(stories|archived_stories|story|ig_stories)(\/|$)/i.test(p.slice(0, p.lastIndexOf('/') + 1)); }
  function isNoise(p) { return /(^|\/)(__MACOSX|\.Trash)(\/|$)|(^|\/)\._|(^|\/)\.DS_Store$/i.test(p); }
  // Seconds since 1970 from whatever Instagram called it (some fields are in milliseconds).
  function tsOf(v) {
    var keys = ['creation_timestamp', 'taken_at', 'timestamp', 'creation_timestamp_ms', 'taken_at_ms'];
    for (var i = 0; i < keys.length; i++) {
      var x = v[keys[i]];
      if (typeof x === 'string' && /^\d+$/.test(x)) x = +x;
      if (typeof x === 'number' && x > 0) return x > 1e12 ? Math.round(x / 1000) : x;
    }
    return null;
  }

  // Turns the files of one or more export downloads (zips and/or folders, any layout, any number of parts) into
  // { stories, mode, stats }. A file counts as a story if a stories/highlights JSON file points at it, or if it sits in
  // a stories folder. If neither finds anything, every photo and video is offered instead (mode 'all'), so nothing is
  // ever unreachable. Dates come from the JSON (exact), else the YYYYMM folder Instagram files media under (month).
  function parseExport(entries) {
    entries = entries.filter(function (e) { e.path = normPath(e.path); return !isNoise(e.path); });
    var media = entries.filter(function (e) { return MEDIA_EXT.test(e.path); });
    var stats = { files: entries.length, media: media.length, json: 0, folders: {} };
    media.forEach(function (e) { var parts = e.path.split('/'); var f = parts.slice(Math.max(0, parts.length - 3), parts.length - 1).join('/'); stats.folders[f] = (stats.folders[f] || 0) + 1; });
    // Look files up by their path from "media/" onwards, and by file name, so a JSON "uri" matches however the
    // download was zipped or unzipped (an extra top folder, a split into parts, Finder re-zipping it...).
    var byTail = {}, byName = {};
    media.forEach(function (e) {
      var low = e.path.toLowerCase();
      var mi = low.lastIndexOf('media/');
      byTail[mi >= 0 ? low.slice(mi) : low] = e;
      var nm = low.split('/').pop();
      (byName[nm] = byName[nm] || []).push(e);
    });
    function find(uri) {
      var low = normPath(uri).toLowerCase();
      var mi = low.lastIndexOf('media/');
      if (mi >= 0 && byTail[low.slice(mi)]) return byTail[low.slice(mi)];
      var hit = byName[low.split('/').pop()];
      return hit && hit.length === 1 ? hit[0] : null;
    }
    var info = new Map();   // entry -> { ts, caption, groups }
    var jsons = entries.filter(function (e) { return /\.json$/i.test(e.path) && e.size < 60 * 1048576 && !/(^|\/)(messages|inbox|message_requests)\//i.test(e.path); });
    return inParallel(jsons, 4, function (e) {
      return e.blob().then(function (b) { return b.text(); }).then(function (txt) {
        if (txt.indexOf('"uri"') === -1) return;
        var data; try { data = JSON.parse(txt); } catch (er) { return; }
        stats.json++;
        var fileIsHl = /highlight/i.test(e.path), fileIsStory = fileIsHl || /stor/i.test(e.path);
        (function walk(v, story, group, ts) {
          if (Array.isArray(v)) { v.forEach(function (x) { walk(x, story, group, ts); }); return; }
          if (!v || typeof v !== 'object') return;
          var myTs = tsOf(v) || ts, myGroup = group;
          if (fileIsHl && typeof v.title === 'string' && v.title && (Array.isArray(v.media) || Array.isArray(v.stories) || Array.isArray(v.items))) myGroup = fixText(v.title).slice(0, 30);
          if (typeof v.uri === 'string' && MEDIA_EXT.test(v.uri.split('?')[0])) {
            var hit = find(v.uri.split('?')[0]);
            if (hit && (story || inStoryFolder(hit.path) || /(^|\/)(stories|archived_stories)\//i.test(normPath(v.uri)))) {
              var rec = info.get(hit) || { groups: [] };
              info.set(hit, rec);
              var own = tsOf(v);
              if (own) rec.ts = own; else if (!rec.ts && myTs) rec.ts = myTs;
              if (!rec.caption && !fileIsHl && typeof v.title === 'string' && v.title) rec.caption = fixText(v.title).slice(0, 300);
              if (myGroup && rec.groups.indexOf(myGroup) === -1) rec.groups.push(myGroup);
            }
          }
          Object.keys(v).forEach(function (k) {
            if (k === 'uri' || typeof v[k] !== 'object') return;
            walk(v[k], story || /stor|highlight/i.test(k), myGroup, myTs);
          });
        })(data, fileIsStory, null, null);
      }).catch(function () { /* skip unreadable JSON */ });
    }).then(function () {
      media.forEach(function (e) { if (!info.has(e) && inStoryFolder(e.path)) info.set(e, { groups: [] }); });
      var mode = 'stories';
      if (!info.size) {
        if (!media.length) {
          var err = new Error(entries.length ?
            'This download has ' + entries.length + (entries.length === 1 ? ' file' : ' files') + ' but no photos or videos in it. Instagram often splits a big download into several .zip parts, with the photos and videos in the other parts: choose all the parts together.' :
            'Couldn\'t read any files from that. If it\'s a .zip, try unzipping it and choosing the folder instead.');
          return Promise.reject(err);
        }
        mode = 'all';
        media.forEach(function (e) { info.set(e, { groups: [] }); });
      }
      var stories = [];
      info.forEach(function (r, e) {
        var approx = false, when;
        if (r.ts) when = new Date(r.ts * 1000);
        else {
          var m = /(?:^|\/)(20\d{2})(\d{2})(?:\/|$)/.exec(e.path.slice(0, e.path.lastIndexOf('/') + 1)) || /(?:^|\/)(20\d{2})[-_](\d{2})/.exec(e.path);
          when = m && +m[2] >= 1 && +m[2] <= 12 ? new Date(+m[1], +m[2] - 1, 1, 12) : (e.date || new Date());
          approx = true;
        }
        stories.push({ key: 'x:' + e.path.toLowerCase(), entry: e, kind: VIDEO_EXT.test(e.path) ? 'video' : 'image', when: when, approx: approx,
          caption: r.caption || '', groups: mode === 'all' ? [] : r.groups, name: e.path.split('/').pop(), folder: e.path.split('/').slice(-3, -1).join('/') });
      });
      return { stories: stories, mode: mode, stats: stats };
    });
  }

  function storyGroups(list, byFolder) {
    if (byFolder) {
      var fo = {}, order = [];
      list.slice().sort(function (a, b) { return a.when - b.when; }).forEach(function (s) {
        if (!fo[s.folder]) { fo[s.folder] = { title: s.folder || 'Download', items: [] }; order.push(s.folder); }
        fo[s.folder].items.push(s);
      });
      return order.sort().reverse().map(function (k) { return fo[k]; });
    }
    var out = [], named = {}, months = {};
    list.slice().sort(function (a, b) { return a.when - b.when; }).forEach(function (s) {
      (s.groups || []).forEach(function (g) {
        if (!named[g]) { named[g] = { title: g, highlight: true, items: [] }; out.push(named[g]); }
        named[g].items.push(s);
      });
      var mk = s.when.getFullYear() + '-' + pad(s.when.getMonth() + 1);
      if (!months[mk]) months[mk] = { key: mk, title: s.when.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }), items: [] };
      months[mk].items.push(s);
    });
    return out.concat(Object.keys(months).sort().reverse().map(function (k) { return months[k]; }));
  }

  // opts.onAdd(items): called with [{ file, when, caption }] when adding to an open highlight editor.
  // Without onAdd, the chosen stories open in a new highlight.
  function openStoryImport(opts) {
    opts = opts || {};
    var st = { tab: 'saved', saved: null, savedErr: '', exp: null, expName: '', sel: {}, byKey: {} };
    var urls = [];
    var body =
      '<div class="nx-tabs" role="tablist">' +
        '<button type="button" role="tab" class="nx-tab is-active" aria-selected="true" data-stab="saved">Saved automatically</button>' +
        '<button type="button" role="tab" class="nx-tab" aria-selected="false" data-stab="export">From your Instagram download</button>' +
      '</div>' +
      '<div data-spane="saved"></div>' +
      '<div data-spane="export" hidden>' +
        '<p>For stories from before the website started saving them, use Instagram\'s own download of the account. It keeps every story with the exact date it was posted.</p>' +
        '<details class="nx-how"><summary>How to get the download from Instagram</summary><ol class="nx-steps">' +
          '<li>In Instagram, logged in as <strong>@lincolnacms</strong>: <strong>Settings → Accounts Centre → Your information and permissions → Download your information</strong>.</li>' +
          '<li>Choose <strong>Download or transfer information</strong>, pick lincolnacms, then <strong>Some of your information</strong> and tick <strong>Stories</strong> (under Your Instagram activity → Content). Tick other things too if you like, it doesn\'t matter.</li>' +
          '<li>Choose <strong>Download to device</strong>, Date range <strong>All time</strong>, Format <strong>JSON</strong>, Media quality <strong>High</strong>, then <strong>Create files</strong>.</li>' +
          '<li>Instagram emails when it\'s ready (usually within an hour or so). Download the .zip, then choose it below. Unzipped folders work too.</li>' +
        '</ol></details>' +
        '<div class="nx-pickers">' +
          '<label class="btn btn-primary">' + IC.upload + '<span data-zip-label>Choose the .zip</span><input type="file" accept=".zip,application/zip,application/x-zip-compressed" multiple hidden data-zip></label>' +
          '<label class="btn btn-outline">Choose an unzipped folder<input type="file" webkitdirectory multiple hidden data-dir></label>' +
        '</div>' +
        '<p class="nx-hint">If Instagram split the download into several .zip parts, choose them all at once (or one after another): they\'re read together.</p>' +
        '<div data-exp-sources class="nx-exp-sources" hidden></div>' +
        '<div data-exp-list></div>' +
      '</div>';
    var foot = '<div class="nx-status" data-nx-status hidden></div><div class="nx-foot-btns">' +
      '<span class="nx-sel-count" data-count aria-live="polite"></span><span class="nx-spacer"></span>' +
      '<button type="button" class="btn btn-outline" data-nx-close>Cancel</button>' +
      '<button type="button" class="btn btn-primary" data-sgo disabled>' + (opts.onAdd ? 'Add to highlight' : 'Make a highlight') + '</button></div>';
    var d = dialog('Import stories', body, foot, 'nx-dialog--wide nx-simport');
    d._onClose = function () { urls.forEach(function (u) { URL.revokeObjectURL(u); }); if (io) io.disconnect(); };

    // Thumbnails load as they scroll into view (an export can hold hundreds of stories).
    var io = 'IntersectionObserver' in window ? new IntersectionObserver(function (es) {
      es.forEach(function (en) { if (en.isIntersecting) { io.unobserve(en.target); loadThumb(en.target); } });
    }, { root: $('.nx-body', d), rootMargin: '300px' }) : null;
    function loadThumb(el) {
      var s = st.byKey[el.getAttribute('data-k')];
      if (!s || el.getAttribute('data-loaded')) return;
      el.setAttribute('data-loaded', '1');
      if (s.thumbUrl) { el.innerHTML = '<img src="' + esc(s.thumbUrl) + '" alt="" loading="lazy">'; return; }
      s.entry.blob().then(function (b) {
        var u = URL.createObjectURL(b); urls.push(u); s.localUrl = u;
        el.innerHTML = s.kind === 'video' ? '<video src="' + esc(u) + '#t=0.1" muted playsinline preload="metadata"></video>' : '<img src="' + esc(u) + '" alt="">';
      }).catch(function () { el.innerHTML = '<span class="nx-thumb-err">Can\'t open</span>'; });
    }

    function tile(s) {
      var on = !!st.sel[s.key];
      var dt = s.when.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) + (s.approx ? '' : ' · ' + s.when.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }));
      return '<li><button type="button" class="nx-stile' + (on ? ' is-on' : '') + '" data-skey="' + esc(s.key) + '" aria-pressed="' + on + '" aria-label="Story from ' + esc(dt) + (s.kind === 'video' ? ', video' : '') + '">' +
        '<span class="nx-stile-img" data-k="' + esc(s.key) + '"></span>' +
        (s.kind === 'video' ? '<span class="nx-thumb-kind">' + IC.video + '</span>' : '') +
        '<span class="nx-stile-check" aria-hidden="true"></span>' +
        '<span class="nx-stile-date">' + esc(s.approx ? s.when.toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) + ' (approx.)' : dt) + '</span>' +
      '</button></li>';
    }
    function groupsHtml(list, groups) {
      list.forEach(function (s) { st.byKey[s.key] = s; });
      return groups.map(function (g, gi) {
        return '<section class="nx-sgroup">' +
          '<header class="nx-sgroup-head"><strong>' + (g.highlight ? IC.circle : '') + esc(g.title) + '</strong><small>' + g.items.length + (g.items.length === 1 ? ' story' : ' stories') + (g.highlight ? ' · a highlight on Instagram' : '') + '</small>' +
          '<button type="button" class="ig-link-btn" data-sgroup="' + gi + '">Select all</button></header>' +
          '<ul class="nx-sgrid">' + g.items.map(tile).join('') + '</ul></section>';
      }).join('');
    }
    var groupCache = {};
    function renderPane(which) {
      var list = which === 'saved' ? st.saved : st.exp;
      var box = which === 'saved' ? $('[data-spane="saved"]', d) : $('[data-exp-list]', d);
      if (which === 'saved') {
        if (st.savedErr) { box.innerHTML = '<p class="nx-warn">' + esc(st.savedErr) + '</p>'; return; }
        if (!list) { box.innerHTML = '<p class="ig-muted">Loading…</p>'; return; }
        if (!list.length) {
          box.innerHTML = '<p>No stories saved yet. Once Instagram is connected (Import from Instagram), the website saves each new story from @lincolnacms within the hour, while it\'s still live, so it can go into a highlight later.</p>' +
            '<p class="nx-hint">For older stories, use the “From your Instagram download” tab.</p>';
          return;
        }
      } else if (!list) { box.innerHTML = ''; return; }
      var byFolder = which === 'export' && st.expMode === 'all';
      groupCache[which] = storyGroups(list, byFolder);
      var head = '';
      if (which === 'export') {
        head = byFolder ?
          '<p class="nx-warn">Couldn\'t tell which of these are stories (this download doesn\'t mark them), so here are all ' + list.length + ' photos and videos in it, by folder. Pick the stories you want; check each date in the highlight before saving.</p>' :
          '<p class="nx-hint">' + list.length + (list.length === 1 ? ' story' : ' stories') + ' found' + (list.some(function (x) { return x.approx; }) ? ' (some only have the month they were posted)' : (list.length === 1 ? ', with its exact date' : ', each with its exact date')) + '.</p>';
      }
      box.innerHTML = head + groupsHtml(list, groupCache[which]);
      $$('[data-k]', box).forEach(function (el) { if (io) io.observe(el); else loadThumb(el); });
    }
    function updateCount() {
      var n = Object.keys(st.sel).length;
      $('[data-count]', d).textContent = n ? n + (n === 1 ? ' story selected' : ' stories selected') : 'Tap stories to choose them';
      $('[data-sgo]', d).disabled = !n;
      $('[data-sgo]', d).textContent = (opts.onAdd ? 'Add ' : 'Make a highlight from ') + (n ? n + ' ' : '') + (n === 1 ? 'story' : 'stories');
    }

    function loadSaved() {
      run(sb().from('news_story_archive').select('*').order('posted_at', { ascending: false }).limit(1000)).then(function (rows) {
        st.saved = (rows || []).map(function (r) {
          return { key: 's:' + r.id, kind: r.kind, when: new Date(r.posted_at), approx: false, caption: '', groups: [], thumbUrl: A.publicUrl(r.thumb_path),
            entry: { blob: function () { return fetch(A.publicUrl(r.storage_path)).then(function (x) { if (!x.ok) throw new Error('download'); return x.blob(); }); } },
            name: r.storage_path.split('/').pop() };
        });
        renderPane('saved');
      }).catch(function (e) {
        st.savedErr = /news_story_archive|relation|schema cache/i.test((e && e.message) || '') ?
          'Saving stories automatically needs a one-off setup step: run db/migrations/149-news-story-archive.sql in Supabase (README section 194). You can still use the “From your Instagram download” tab.' : A.friendlyError(e);
        renderPane('saved');
      });
    }
    // Every zip / folder chosen so far; they're read together (Instagram splits big downloads into parts).
    st.sources = [];
    function renderSources() {
      var box = $('[data-exp-sources]', d);
      box.hidden = !st.sources.length;
      box.innerHTML = st.sources.length ? '<span>Reading together: ' + st.sources.map(function (x) { return '<strong>' + esc(x.label) + '</strong>'; }).join(', ') + '</span>' +
        '<button type="button" class="ig-link-btn" data-exp-clear>Start again</button>' : '';
      $('[data-zip-label]', d).textContent = st.sources.length ? 'Add another .zip part' : 'Choose the .zip';
    }
    function addSources(list) {
      // list: [{ label, entries: Promise<entry[]> }]
      setBusy(d, true, 'Reading ' + list.map(function (x) { return x.label; }).join(', ') + '…');
      Promise.all(list.map(function (x) {
        return x.entries.then(function (es) { return { label: x.label, entries: es }; }, function (e) {
          throw new Error(x.label + ': ' + (e && e.message ? e.message : e));
        });
      })).then(function (got) {
        got.forEach(function (g) {
          st.sources = st.sources.filter(function (o) { return o.label !== g.label; });
          st.sources.push(g);
        });
        renderSources();
        setBusy(d, true, 'Finding the stories…');
        var all = [].concat.apply([], st.sources.map(function (x) { return x.entries; }));
        return parseExport(all);
      }).then(function (r) {
        setBusy(d, false);
        st.exp = r.stories; st.expMode = r.mode; st.expStats = r.stats;
        renderPane('export');
      }).catch(function (e) { fail(d, e); });
    }
    $('[data-zip]', d).addEventListener('change', function (e) {
      var fs = Array.prototype.slice.call(e.target.files || []);
      e.target.value = '';
      if (fs.length) addSources(fs.map(function (f) { return { label: f.name, entries: readZip(f) }; }));
    });
    $('[data-dir]', d).addEventListener('change', function (e) {
      var fs = e.target.files;
      if (fs && fs.length) addSources([{ label: ((fs[0].webkitRelativePath || '').split('/')[0] || 'folder') + '/', entries: Promise.resolve(folderEntries(fs)) }]);
      e.target.value = '';
    });

    d.addEventListener('click', function (e) {
      var b;
      if ((b = e.target.closest('[data-stab]'))) {
        st.tab = b.getAttribute('data-stab');
        $$('[data-stab]', d).forEach(function (t) { var on = t === b; t.classList.toggle('is-active', on); t.setAttribute('aria-selected', on); });
        $$('[data-spane]', d).forEach(function (p) { p.hidden = p.getAttribute('data-spane') !== st.tab; });
      } else if ((b = e.target.closest('[data-skey]'))) {
        var k = b.getAttribute('data-skey');
        if (st.sel[k]) delete st.sel[k]; else st.sel[k] = true;
        $$('[data-skey="' + k + '"]', d).forEach(function (x) { x.classList.toggle('is-on', !!st.sel[k]); x.setAttribute('aria-pressed', !!st.sel[k]); });
        updateCount();
      } else if ((b = e.target.closest('[data-sgroup]'))) {
        var pane = b.closest('[data-spane]').getAttribute('data-spane');
        var g = groupCache[pane][+b.getAttribute('data-sgroup')];
        var all = g.items.every(function (s) { return st.sel[s.key]; });
        g.items.forEach(function (s) { if (all) delete st.sel[s.key]; else st.sel[s.key] = true; });
        g.items.forEach(function (s) { $$('[data-skey="' + s.key + '"]', d).forEach(function (x) { x.classList.toggle('is-on', !all); x.setAttribute('aria-pressed', !all); }); });
        b.textContent = all ? 'Select all' : 'Clear';
        updateCount();
      } else if ((b = e.target.closest('[data-exp-clear]'))) {
        st.sources = []; st.exp = null;
        Object.keys(st.sel).forEach(function (k) { if (k.indexOf('x:') === 0) delete st.sel[k]; });
        renderSources(); renderPane('export'); updateCount();
      } else if ((b = e.target.closest('[data-sgo]'))) go();
    });

    function go() {
      var chosen = Object.keys(st.sel).map(function (k) { return st.byKey[k]; }).filter(Boolean).sort(function (a, b) { return a.when - b.when; });
      if (!chosen.length) return;
      // A title when everything chosen comes from one Instagram highlight.
      var common = chosen[0].groups && chosen[0].groups.filter(function (g) { return chosen.every(function (s) { return (s.groups || []).indexOf(g) !== -1; }); })[0];
      var n = 0;
      setBusy(d, true, 'Getting 1 of ' + chosen.length + '…', 0.02);
      inParallel(chosen, 3, function (s) {
        return s.entry.blob().then(function (b) {
          n++; setBusy(d, true, n < chosen.length ? 'Getting ' + (n + 1) + ' of ' + chosen.length + '…' : 'Preparing…', n / chosen.length);
          var type = b.type || mimeFor(s.name) || (s.kind === 'video' ? 'video/mp4' : 'image/jpeg');
          var file;
          try { file = new File([b], s.name || ('story.' + (s.kind === 'video' ? 'mp4' : 'jpg')), { type: type }); } catch (er) { file = b; file.name = s.name; }
          return { file: file, when: s.when.toISOString(), caption: s.caption || '' };
        });
      }).then(function (items) {
        setBusy(d, false);
        d._dirty = function () { return false; };
        d.close();
        if (opts.onAdd) opts.onAdd(items);
        else openHighlightEditor(null, { title: common || '', items: items });
      }).catch(function (e) { fail(d, e); });
    }

    updateCount();
    loadSaved();
    renderPane('saved');
  }

  // ---- Highlights --------------------------------------------------------------------------------------------------------------
  // prefill (optional, new highlights only): { title, items: [{ file, when, caption }] } from Import stories.
  function openHighlightEditor(h, prefill) {
    var isNew = !h;
    var st = {
      items: h ? h.items.map(function (it) {
        return { id: it.id, kind: it.kind, preview: A.publicUrl(it.thumb_path), storage_path: it.storage_path, thumb_path: it.thumb_path, width: it.width, height: it.height, duration: it.duration_s,
          caption: it.caption || '', link_url: it.link_url || '', link_label: it.link_label || '', posted_at: it.posted_at, orig: JSON.stringify([it.caption || '', it.link_url || '', it.link_label || '', it.posted_at]) };
      }) : [],
      removed: [],
      cover: h && h.cover_path ? { path: h.cover_path, preview: A.publicUrl(h.cover_path) } : null,
      coverFromItem: null,
      open: -1
    };
    var body =
      '<div class="nx-hl-top">' +
        '<button type="button" class="nx-hl-cover" data-cover aria-label="Choose a cover"><span class="ig-hl-ring"><span class="ig-hl-img" data-cover-img></span></span><small>Change cover</small></button>' +
        '<input type="file" accept="image/*" hidden data-cover-file>' +
        '<div class="nx-hl-fields">' +
          '<label class="nx-field"><span>Highlight name</span><input type="text" data-h="title" maxlength="30" required placeholder="e.g. Gala 2026" value="' + esc(h ? h.title : (prefill && prefill.title) || '') + '"></label>' +
          toggle('is_active', 'Show on the website', h ? h.is_active : true) +
        '</div>' +
      '</div>' +
      '<h3 class="nx-sub">Stories <small>in the order they play</small></h3>' +
      '<ol class="nx-stories" data-stories></ol>' +
      '<div class="nx-hl-add">' +
        '<button type="button" class="nx-drop nx-drop--ig" data-simport>' + IC.ig + '<span><strong>Import stories from Instagram</strong><br><small>Stories the website saved, or from Instagram\'s download of the account. Keeps each story\'s real date.</small></span></button>' +
        '<label class="nx-drop" data-drop tabindex="0">' + IC.upload + '<span><strong>Add photos or videos</strong><br><small>From this device (big videos are made smaller for you). Stories are 9:16.</small></span><input type="file" accept="image/*,video/*" multiple hidden data-file></label>' +
      '</div>' +
      '<div class="nx-row nx-row--end"><label class="nx-field"><span>Date posted for new stories</span><input type="date" data-h="newdate" value="' + toInputs().date + '"></label></div>';
    var foot = '<div class="nx-status" data-nx-status hidden></div><div class="nx-foot-btns">' +
      (isNew ? '' : '<button type="button" class="btn btn-outline nx-danger" data-hl-delete>Delete highlight</button>' +
        '<button type="button" class="btn btn-outline" data-hl-move="-1" aria-label="Move this highlight left">' + IC.left + '</button>' +
        '<button type="button" class="btn btn-outline" data-hl-move="1" aria-label="Move this highlight right">' + IC.right + '</button>') +
      '<span class="nx-spacer"></span>' +
      '<button type="button" class="btn btn-outline" data-nx-close>Cancel</button>' +
      '<button type="button" class="btn btn-primary" data-hl-save>' + (isNew ? 'Create highlight' : 'Save changes') + '</button></div>';
    var d = dialog(isNew ? 'New highlight' : 'Edit highlight', body, foot, 'nx-dialog--wide');
    var initial;
    d._dirty = function () { return snap() !== initial || st.items.some(function (i) { return i.file; }) || st.removed.length > 0 || (st.cover && st.cover.file); };
    d._onClose = function () { st.items.forEach(function (i) { if (i.file && i.preview) URL.revokeObjectURL(i.preview); }); };
    function snap() { return JSON.stringify([$('[data-h="title"]', d).value, $('[data-t="is_active"]', d).checked, st.items.map(function (i) { return i.id + i.caption + i.link_url + i.link_label + i.posted_at; }), st.coverFromItem]); }

    function coverSrc() {
      if (st.coverFromItem != null && st.items[st.coverFromItem]) return st.items[st.coverFromItem].preview;
      if (st.cover) return st.cover.preview;
      return st.items[0] ? st.items[0].preview : '';
    }
    function renderCover() {
      var src = coverSrc();
      $('[data-cover-img]', d).innerHTML = src ? '<img src="' + esc(src) + '" alt="">' : '<span class="ig-hl-plus">' + IC.plus + '</span>';
    }
    function renderItems() {
      $('[data-stories]', d).innerHTML = st.items.map(function (it, i) {
        var dt = toInputs(it.posted_at);
        var open = st.open === i;
        return '<li class="nx-story' + (open ? ' is-open' : '') + '">' +
          '<div class="nx-story-thumb"><img src="' + esc(it.preview) + '" alt="">' + (it.kind === 'video' ? '<span class="nx-thumb-kind">' + IC.video + '</span>' : '') + '<span class="nx-thumb-n">' + (i + 1) + '</span></div>' +
          '<div class="nx-story-main">' +
            '<div class="nx-row">' +
              '<label class="nx-field"><span>Posted</span><input type="date" data-s="date" data-i="' + i + '" value="' + dt.date + '"></label>' +
              '<label class="nx-field nx-field--time"><span>Time</span><input type="time" data-s="time" data-i="' + i + '" value="' + dt.time + '"></label>' +
            '</div>' +
            '<button type="button" class="ig-link-btn" data-open="' + i + '" aria-expanded="' + open + '">' + (open ? 'Hide caption and link' : (it.caption || it.link_url ? 'Edit caption and link' : 'Add caption or link')) + '</button>' +
            (open ? '<label class="nx-field"><span>Caption</span><input type="text" data-s="caption" data-i="' + i + '" maxlength="300" value="' + esc(it.caption) + '"></label>' +
              '<div class="nx-row"><label class="nx-field"><span>Link</span><input type="url" data-s="link_url" data-i="' + i + '" placeholder="https://…" value="' + esc(it.link_url) + '"></label>' +
              '<label class="nx-field nx-field--sm"><span>Link text</span><input type="text" data-s="link_label" data-i="' + i + '" maxlength="40" placeholder="e.g. Get tickets" value="' + esc(it.link_label) + '"></label></div>' : '') +
            (it.warn ? '<p class="nx-warn">' + esc(it.warn) + '</p>' : '') +
          '</div>' +
          '<div class="nx-story-ctl">' +
            '<button type="button" class="ig-icon-btn" data-smove="' + i + '" data-dir="-1" aria-label="Move earlier"' + (i === 0 ? ' disabled' : '') + '>' + SVG('<polyline points="18 15 12 9 6 15"/>') + '</button>' +
            '<button type="button" class="ig-icon-btn" data-smove="' + i + '" data-dir="1" aria-label="Move later"' + (i === st.items.length - 1 ? ' disabled' : '') + '>' + SVG('<polyline points="6 9 12 15 18 9"/>') + '</button>' +
            '<button type="button" class="ig-icon-btn' + (st.coverFromItem === i ? ' is-on' : '') + '" data-as-cover="' + i + '" aria-label="Use as cover" title="Use as cover">' + IC.star + '</button>' +
            '<button type="button" class="ig-icon-btn nx-danger" data-sremove="' + i + '" aria-label="Remove story">' + IC.trash + '</button>' +
          '</div></li>';
      }).join('') || '<li class="ig-muted nx-story-empty">No stories yet. Add some below.</li>';
      renderCover();
    }
    function addFiles(files) {
      files = Array.prototype.slice.call(files || []);
      if (!files.length) return;
      var when = fromInputs($('[data-h="newdate"]', d).value, '12:00') || new Date().toISOString();
      setBusy(d, true, 'Reading ' + (files.length === 1 ? '1 file' : files.length + ' files') + '…');
      var errors = [];
      inParallel(files, 3, function (f) {
        var file = f.file || f;
        return readForPreview(file).then(function (it) {
          it.caption = (f.caption || '').slice(0, 300); it.link_url = ''; it.link_label = ''; it.posted_at = f.when || when;
          return it;
        }).catch(function (e) { errors.push(e.message || String(e)); return null; });
      }).then(function (list) {
        setBusy(d, false);
        list.filter(Boolean).forEach(function (it) { st.items.push(it); });
        // Stories imported with their real dates play oldest first, after the ones already saved.
        if (files[0] && files[0].when) {
          var kept = st.items.filter(function (i) { return i.id; }), added = st.items.filter(function (i) { return !i.id; });
          added.sort(function (x, y) { return new Date(x.posted_at) - new Date(y.posted_at); });
          st.items = kept.concat(added);
          st.coverFromItem = null; st.open = -1;
        }
        if (errors.length) A.toast(esc(errors.join(' ')), true);
        renderItems();
      });
    }
    var input = $('[data-file]', d), drop = $('[data-drop]', d);
    input.addEventListener('change', function () { addFiles(input.files); input.value = ''; });
    drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
    d.addEventListener('dragover', function (e) { if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types, 'Files') !== -1) { e.preventDefault(); drop.classList.add('is-over'); } });
    d.addEventListener('drop', function (e) { if (e.dataTransfer && e.dataTransfer.files.length) { e.preventDefault(); drop.classList.remove('is-over'); addFiles(e.dataTransfer.files); } });
    var coverInput = $('[data-cover-file]', d);
    coverInput.addEventListener('change', function () {
      var file = coverInput.files[0];
      coverInput.value = '';
      if (!file) return;
      prepareCover(file).then(function (blob) {
        if (st.cover && st.cover.file && st.cover.preview) URL.revokeObjectURL(st.cover.preview);
        st.cover = { file: blob, preview: URL.createObjectURL(blob), oldPath: st.cover ? (st.cover.oldPath || st.cover.path) : (h && h.cover_path) };
        st.coverFromItem = null;
        renderItems();
      }).catch(function (e) { A.toast(esc(e.message), true); });
    });

    d.addEventListener('input', function (e) {
      var k = e.target.getAttribute('data-s');
      if (!k) return;
      var it = st.items[+e.target.getAttribute('data-i')];
      if (k === 'date' || k === 'time') {
        var row = e.target.closest('.nx-story');
        var iso = fromInputs($('[data-s="date"]', row).value, $('[data-s="time"]', row).value);
        if (iso) it.posted_at = iso;
      } else it[k] = e.target.value;
    });
    d.addEventListener('click', function (e) {
      var b;
      if ((b = e.target.closest('[data-cover]'))) coverInput.click();
      else if ((b = e.target.closest('[data-simport]'))) openStoryImport({ onAdd: addFiles });
      else if ((b = e.target.closest('[data-open]'))) { var oi = +b.getAttribute('data-open'); st.open = st.open === oi ? -1 : oi; renderItems(); var f1 = $('[data-s="caption"][data-i="' + oi + '"]', d); if (f1) f1.focus(); }
      else if ((b = e.target.closest('[data-smove]'))) {
        var i = +b.getAttribute('data-smove'), j = i + (+b.getAttribute('data-dir'));
        if (j < 0 || j >= st.items.length) return;
        var t = st.items[i]; st.items[i] = st.items[j]; st.items[j] = t;
        if (st.coverFromItem === i) st.coverFromItem = j; else if (st.coverFromItem === j) st.coverFromItem = i;
        if (st.open === i) st.open = j; else if (st.open === j) st.open = i;
        renderItems();
        var again = $('[data-smove="' + j + '"][data-dir="' + b.getAttribute('data-dir') + '"]', d);
        if (again && !again.disabled) again.focus();
      }
      else if ((b = e.target.closest('[data-as-cover]'))) { st.coverFromItem = +b.getAttribute('data-as-cover'); renderItems(); }
      else if ((b = e.target.closest('[data-sremove]'))) {
        var k = +b.getAttribute('data-sremove');
        var gone = st.items.splice(k, 1)[0];
        if (gone.id) st.removed.push(gone); else if (gone.preview) URL.revokeObjectURL(gone.preview);
        if (st.coverFromItem === k) st.coverFromItem = null; else if (st.coverFromItem > k) st.coverFromItem--;
        st.open = -1;
        renderItems();
      }
      else if ((b = e.target.closest('[data-hl-save]'))) save();
      else if ((b = e.target.closest('[data-hl-delete]'))) del();
      else if ((b = e.target.closest('[data-hl-move]'))) move(+b.getAttribute('data-hl-move'));
    });

    function save() {
      var title = $('[data-h="title"]', d).value.trim();
      var problems = [];
      if (!title) problems.push('Give the highlight a name.');
      if (!st.items.length) problems.push('Add at least one story.');
      st.items.forEach(function (it, i) {
        if (it.link_url && !/^https:\/\/\S+$/i.test(it.link_url.trim())) problems.push('Story ' + (i + 1) + ': links must start with https://');
      });
      if (problems.length) { fail(d, new Error(problems.join(' '))); return; }
      var hid = isNew ? uuid() : h.id;
      var folder = 'highlights/' + hid;
      var fresh = st.items.filter(function (i) { return i.file; });
      var uploaded = [];
      var n = 0;
      var coverPath = st.cover ? st.cover.path || null : null;
      setBusy(d, true, fresh.length ? 'Uploading 1 of ' + fresh.length + '…' : 'Saving…', fresh.length ? 0.02 : null);
      inParallel(fresh, 3, function (it) {
        return uploadItem(it, folder, { full: 1920, thumb: 480 }).then(function (r) {
          it.uploaded = r; uploaded.push(r.storage_path, r.thumb_path); n++;
          setBusy(d, true, n < fresh.length ? 'Uploading ' + (n + 1) + ' of ' + fresh.length + '…' : 'Saving…', n / fresh.length);
        });
      }).then(function () {
        if (st.cover && st.cover.file) {
          return upload(folder + '/' + uuid() + '-cover.jpg', st.cover.file, 'image/jpeg').then(function (p) { uploaded.push(p); coverPath = p; });
        }
      }).then(function () {
        if (st.coverFromItem != null && st.items[st.coverFromItem]) {
          var ci = st.items[st.coverFromItem];
          coverPath = ci.uploaded ? ci.uploaded.thumb_path : ci.thumb_path;
        }
        var row = { title: title, is_active: $('[data-t="is_active"]', d).checked, cover_path: coverPath };
        if (isNew) {
          row.id = hid;
          row.display_order = (A.S.highlights.reduce(function (m, x) { return Math.max(m, x.display_order || 0); }, 0)) + 10;
          return run(sb().from('news_highlights').insert(row));
        }
        return run(sb().from('news_highlights').update(row).eq('id', hid));
      }).then(function () {
        var rows = fresh.map(function (it) {
          var u = it.uploaded; it.id = uuid();
          return { id: it.id, highlight_id: hid, kind: u.kind, storage_path: u.storage_path, thumb_path: u.thumb_path, width: u.width, height: u.height, duration_s: u.duration_s,
            caption: it.caption.trim() || null, link_url: it.link_url.trim() || null, link_label: it.link_label.trim() || null, posted_at: it.posted_at, display_order: 0 };
        });
        return rows.length ? run(sb().from('news_highlight_items').insert(rows)) : null;
      }).then(function () {
        var jobs = [];
        st.items.forEach(function (it) {
          if (it.file || !it.orig) return;
          if (JSON.stringify([it.caption, it.link_url, it.link_label, it.posted_at]) === it.orig) return;
          jobs.push(run(sb().from('news_highlight_items').update({ caption: it.caption.trim() || null, link_url: it.link_url.trim() || null, link_label: it.link_label.trim() || null, posted_at: it.posted_at }).eq('id', it.id)));
        });
        if (st.removed.length) {
          jobs.push(run(sb().from('news_highlight_items').delete().in('id', st.removed.map(function (r) { return r.id; }))).then(function () {
            return removeFiles([].concat.apply([], st.removed.map(function (r) { return r.thumb_path === coverPath ? [r.storage_path] : [r.storage_path, r.thumb_path]; })));
          }));
        }
        if (st.cover && st.cover.file && st.cover.oldPath && /-cover\.jpg$/.test(st.cover.oldPath)) jobs.push(removeFiles([st.cover.oldPath]));
        jobs.push(run(sb().rpc('news_reorder', { p_table: 'stories', p_ids: st.items.map(function (i) { return i.id; }) })));
        return Promise.all(jobs);
      }).then(function () {
        setBusy(d, false);
        d._dirty = function () { return false; };
        return A.reload().then(function () { A.toast(isNew ? 'Highlight created' : 'Highlight saved'); d.close(); });
      }).catch(function (err) {
        if (isNew) { Promise.resolve(sb().from('news_highlights').delete().eq('id', hid)).catch(function () {}); removeFiles(uploaded); }
        fail(d, err);
      });
    }
    function del() {
      if (!window.confirm('Delete the “' + h.title + '” highlight and its ' + h.items.length + ' stories? This can\'t be undone. (To take it off the website for now, untick Show on the website.)')) return;
      var files = [].concat.apply([], h.items.map(function (i) { return [i.storage_path, i.thumb_path]; }));
      if (h.cover_path) files.push(h.cover_path);
      setBusy(d, true, 'Deleting…');
      run(sb().from('news_highlights').delete().eq('id', h.id)).then(function () {
        removeFiles(files);
        setBusy(d, false);
        d._dirty = function () { return false; };
        return A.reload().then(function () { A.toast('Highlight deleted'); d.close(); });
      }).catch(function (e) { fail(d, e); });
    }
    function move(dir) {
      var list = A.S.highlights.slice();
      var i = list.indexOf(list.filter(function (x) { return x.id === h.id; })[0]);
      var j = i + dir;
      if (i < 0 || j < 0 || j >= list.length) { A.toast(dir < 0 ? 'It\'s already first.' : 'It\'s already last.'); return; }
      var t = list[i]; list[i] = list[j]; list[j] = t;
      run(sb().rpc('news_reorder', { p_table: 'highlights', p_ids: list.map(function (x) { return x.id; }) })).then(function () {
        return A.reload();
      }).then(function () { A.toast('Moved ' + (dir < 0 ? 'left' : 'right')); }).catch(function (e) { A.toast(A.friendlyError(e), true); });
    }

    renderItems();
    initial = snap();
    if (prefill && prefill.items && prefill.items.length) addFiles(prefill.items);
    setTimeout(function () { $('[data-h="title"]', d).focus(); }, 30);
  }

  // ---- Import from Instagram (migration 148 + Edge Function instagram-sync) ----------------------------------------------
  // Errors from the Edge Function are already written for people, so they're shown word for word.
  function igError(msg) { var e = new Error(msg); e.shownAsIs = true; return e; }
  function callIg(body) {
    return Promise.resolve(sb().functions.invoke('instagram-sync', { body: body })).then(function (r) {
      if (!r.error) {
        if (r.data && r.data.error) throw igError(r.data.error);
        return r.data;
      }
      var e = r.error;
      if (e.context && typeof e.context.json === 'function') {
        return e.context.json().then(function (j) { if (j && j.error) throw igError(j.error); throw e; }, function () { throw e; });
      }
      if (/Failed to send|FunctionsFetchError|404/i.test(e.message || '')) throw new Error('The instagram-sync Edge Function isn\'t deployed yet (README-members-setup.md, section 193).');
      throw e;
    });
  }

  // Meta stops sharing data 90 days after the token was made ("Data access expires"). Warn three weeks ahead.
  var RENEW_WARN_DAYS = 21;
  function renewDaysLeft(res) {
    var t = res && res.data_access_expires_at ? new Date(res.data_access_expires_at).getTime() : 0;
    return t ? Math.floor((t - Date.now()) / 864e5) : null;
  }
  function renewHtml(res, withSteps) {
    var days = renewDaysLeft(res);
    if (days == null || days > RENEW_WARN_DAYS) return '';
    var when = days < 0 ? 'ran out on ' + esc(A.longDate(res.data_access_expires_at)) + ', so new posts and stories have stopped coming in'
      : days === 0 ? 'runs out today' : 'runs out in ' + days + (days === 1 ? ' day' : ' days') + ' (' + esc(A.longDate(res.data_access_expires_at)) + ')';
    return '<div class="nx-error"><p><strong>Renew the Instagram connection:</strong> Meta\'s data access for it ' + when + '. Everything already on the website stays.</p>' +
      (withSteps ? '<ol class="nx-steps"><li>developers.facebook.com → LACMS Website → <strong>Tools → Graph API Explorer</strong>, then <strong>Generate Access Token</strong> and approve the LACMS Page and @lincolnacms.</li>' +
        '<li>Press the <strong>ⓘ</strong> by the token → <strong>Open in Access Token Tool</strong> → <strong>Extend Access Token</strong>, and paste the long token back into the Explorer.</li>' +
        '<li>Run <code>me/accounts?fields=name,access_token</code> and copy the LACMS Page\'s <code>access_token</code>.</li>' +
        '<li>Here: <strong>Disconnect</strong>, paste it, account id <strong>17841432027740722</strong>, <strong>Connect Instagram</strong>.</li></ol>' : '<p>Open <strong>Import from Instagram</strong> for the steps.</p>') +
      '</div>';
  }

  function openInstagram() {
    var d = dialog('Import from Instagram', '<div data-ig-body><p class="ig-muted">Checking the connection…</p></div>',
      '<div class="nx-status" data-nx-status hidden></div><div class="nx-foot-btns"><button type="button" class="btn btn-outline" data-nx-close>Done</button></div>', 'nx-dialog--comments');
    var box = $('[data-ig-body]', d);
    var changed = false;
    var lastResult = '';   // kept when the panel re-renders after a refresh
    var showResult = function (html) { lastResult = html; var el = $('[data-result]', d); if (el) el.innerHTML = html; };
    d._onClose = function () { if (changed) A.reload(); };

    function load() {
      return Promise.resolve(sb().rpc('instagram_status')).then(function (r) {
        if (r.error) {
          box.innerHTML = '<p class="nx-error">' + esc(/instagram_status|function/i.test(r.error.message) ? 'Run db/migrations/148-instagram-import.sql in Supabase first (README-members-setup.md, section 193).' : A.friendlyError(r.error)) + '</p>';
          return;
        }
        render(r.data || {});
      });
    }

    // Story saving: is it set up, when did it last check, what did it find, and what went wrong.
    function storiesHtml(st, res) {
      var probs = [];
      if (st.archive_ready === false) probs.push('Story saving isn\'t set up yet: run <code>db/migrations/149-news-story-archive.sql</code> in Supabase.');
      if (st.cron === false) probs.push('The hourly job can\'t run: turn on <strong>pg_cron</strong> and <strong>pg_net</strong> in Supabase (Database → Extensions), then run <code>db/migrations/153-instagram-sync-health.sql</code>.');
      else if (st.cron_job === false) probs.push('The hourly job isn\'t scheduled, so nothing runs by itself: run <code>db/migrations/153-instagram-sync-health.sql</code> in Supabase.');
      if (st.auto_sync === false) probs.push('The daily refresh is switched off above, so stories aren\'t saved by themselves.');
      if (st.cron_last_status && st.cron_last_status !== 'succeeded') probs.push('The hourly job\'s last run failed: ' + esc(st.cron_last_message || st.cron_last_status) + '.');
      if (st.auto_sync !== false && st.cron_job && st.last_sync_at && Date.now() - new Date(st.last_sync_at).getTime() > 3 * 3600e3) probs.push('The hourly job is scheduled but the website hasn\'t heard back from it for ' + esc(A.shortAgo(st.last_sync_at)) + '. Check the instagram-sync function is deployed with “Enforce JWT verification” turned off.');
      if (res.stories_error) probs.push('Last story check: ' + esc(res.stories_error));
      var line = res.stories_checked_at ?
        'Last checked ' + (A.shortAgo(res.stories_checked_at) === 'now' ? 'just now' : esc(A.shortAgo(res.stories_checked_at)) + ' ago') +
          (res.stories_live != null ? ': ' + res.stories_live + ' live on Instagram' + (res.stories ? ', ' + res.stories + ' new saved' : '') : '') + '.' :
        'Not checked yet' + (st.cron_job === undefined ? ' (or this site\'s database is missing migration 153, which reports it).' : '.');
      return '<h3 class="nx-sub">Stories</h3>' +
        '<p class="nx-hint">Instagram only shares a story while it\'s live (24 hours), so the website checks every hour and keeps a copy of each new one for highlights (Import stories → Saved automatically).</p>' +
        '<p class="nx-hint nx-ig-last">' + line + (st.archived_stories != null ? ' ' + st.archived_stories + ' saved so far' + (st.last_story_at ? ', newest from ' + esc(A.longDate(st.last_story_at)) : '') + '.' : '') + '</p>' +
        probs.map(function (p) { return '<p class="nx-warn">' + p + '</p>'; }).join('') +
        '<button type="button" class="btn btn-outline" data-stories-now>Check for new stories now</button>';
    }

    function render(st) {
      if (!st.connected) {
        box.innerHTML =
          '<p>Connect the LACMS Instagram account once, then paste any of our post links here to bring the photos, caption, date, likes and comments over. Likes and comments then refresh every day.</p>' +
          '<ol class="nx-steps"><li>The <strong>@lincolnacms</strong> account must be a Professional account (Business or Creator).</li>' +
          '<li>In the Meta developer app for LACMS, open <strong>Use cases → Customise → API setup with Unified login</strong> (or Instagram login), add the account and press <strong>Generate token</strong>.</li>' +
          '<li>Paste the token below. It\'s kept privately in the database; it either never expires or renews itself.</li></ol>' +
          '<p class="nx-hint">Step-by-step guide: README-members-setup.md, section 193.</p>' +
          '<form data-connect><label class="nx-field"><span>Instagram access token</span><textarea data-token rows="3" spellcheck="false" autocomplete="off" required placeholder="EAA… or IGAA…"></textarea></label>' +
          '<label class="nx-field"><span>Instagram account id <small>(optional, only if asked)</small></span><input data-account inputmode="numeric" autocomplete="off" placeholder="1784…"></label>' +
          '<button type="submit" class="btn btn-primary">Connect Instagram</button></form>';
        $('[data-connect]', d).addEventListener('submit', function (e) {
          e.preventDefault();
          setBusy(d, true, 'Checking the token with Instagram…');
          callIg({ action: 'connect', token: $('[data-token]', d).value.trim(), account_id: $('[data-account]', d).value.trim() }).then(function (r) {
            setBusy(d, false);
            A.toast('Connected to @' + esc(r.username || 'instagram'));
            load();
          }).catch(function (er) { fail(d, er); });
        });
        return;
      }
      var res = st.last_sync_result || {};
      box.innerHTML =
        '<div class="nx-postref nx-ig-conn"><span class="nx-ig-dot" aria-hidden="true"></span><div><strong>Connected to @' + esc(st.username || 'instagram') + '</strong>' +
          '<small>' + st.linked_posts + ' imported ' + (st.linked_posts === 1 ? 'post' : 'posts') + (st.missing_posts ? ' (' + st.missing_posts + ' since deleted or archived on Instagram, still kept here)' : '') + (st.token_expires_at ? ' · access renews itself (next due by ' + esc(A.longDate(st.token_expires_at)) + ')' : res.data_access_expires_at ? ' · Meta needs the token renewed by ' + esc(A.longDate(res.data_access_expires_at)) : ' · access doesn\'t expire') + '</small></div>' +
          '<button type="button" class="ig-link-btn nx-danger" data-disconnect>Disconnect</button></div>' +
        '<form data-import class="nx-import">' +
          '<label class="nx-field"><span>Link to one of our Instagram posts or reels</span><input type="url" data-url required inputmode="url" placeholder="https://www.instagram.com/p/…" autocomplete="off"></label>' +
          '<button type="submit" class="btn btn-primary">Import post</button>' +
        '</form>' +
        '<p class="nx-hint">Brings over every photo and video, the caption, the date it was posted, its likes and all comments and replies. Importing a post that\'s already here just refreshes it. If a post is later deleted or archived on Instagram, it stays here (marked “Not on Instagram” for the committee) until you remove it.</p>' +
        '<div data-result>' + lastResult + '</div>' +
        '<h3 class="nx-sub">Bring everything over</h3>' +
        '<p class="nx-hint">Imports every post on @' + esc(st.username || 'instagram') + ' that isn\'t on the website yet, newest first. It can take a few minutes; keep this window open.</p>' +
        '<button type="button" class="btn btn-outline" data-import-all>Import all missing posts</button>' +
        '<h3 class="nx-sub">Daily refresh</h3>' +
        toggle('auto_sync', 'Every hour: import new posts and stories, refresh likes, comments and captions daily', st.auto_sync !== false) +
        
        '<p class="nx-hint nx-ig-last">' + (st.last_sync_at ? 'Last refresh: ' + (A.shortAgo(st.last_sync_at) === 'now' ? 'just now' : esc(A.shortAgo(st.last_sync_at)) + ' ago') + (res.synced != null ? ': ' + res.synced + ' updated' + (res.failed ? ', ' + res.failed + ' failed' : '') + (res.new_posts ? ', ' + res.new_posts + ' new ' + (res.new_posts === 1 ? 'post' : 'posts') + ' imported' : '') + (res.stories ? ', ' + res.stories + ' new ' + (res.stories === 1 ? 'story' : 'stories') + ' saved' : '') + (res.waiting ? ', ' + res.waiting + ' waiting for the next run' : '') : '') + '.' : 'Not refreshed yet.') + '</p>' +
        renewHtml(res, true) +
        (st.last_error ? '<p class="nx-error">Last problem' + (st.last_error_at ? ' (' + esc(A.shortAgo(st.last_error_at)) + ')' : '') + ': ' + esc(st.last_error) + '</p>' : '') +
        '<button type="button" class="btn btn-outline" data-sync-all>Refresh now</button>' +
        storiesHtml(st, res);

      $('[data-import]', d).addEventListener('submit', function (e) {
        e.preventDefault();
        var url = $('[data-url]', d).value.trim();
        setBusy(d, true, 'Importing from Instagram… photos and videos can take a little while.');
        callIg({ action: 'import', url: url }).then(function (r) {
          setBusy(d, false);
          changed = true;
          $('[data-url]', d).value = '';
          showResult('<div class="nx-result"><strong>' + (r.existing ? 'Already here, so it was refreshed' : 'Imported') + '</strong>' +
            '<span>' + (r.existing ? (r.likes != null ? r.likes + ' likes on Instagram, ' : '') + r.comments + ' comments' : r.media + (r.media === 1 ? ' photo or video, ' : ' photos and videos, ') + r.comments + (r.comments === 1 ? ' comment' : ' comments')) + '</span>' +
            ((r.warnings || []).length ? '<span class="nx-warn">' + esc(r.warnings.join(' ')) + '</span>' : '') +
            '<button type="button" class="btn btn-outline" data-open-imported="' + esc(r.post_id) + '">Open post</button></div>');
        }).catch(function (er) { fail(d, er); });
      });
      $('[data-import-all]', d).addEventListener('click', function () {
        var total = 0, warnings = [];
        var step = function () {
          setBusy(d, true, 'Importing… ' + total + ' brought over so far. Keep this window open.');
          return callIg({ action: 'import_missing', max: 8 }).then(function (r) {
            total += r.imported; warnings = warnings.concat(r.warnings || []);
            changed = changed || r.imported > 0;
            if (!r.done && r.imported > 0) return step();
            setBusy(d, false);
            showResult('<div class="nx-result"><strong>' + (total ? 'Imported ' + total + (total === 1 ? ' post' : ' posts') : 'Everything is already here') + '</strong>' +
              (warnings.length ? '<span class="nx-warn">' + esc(warnings.slice(0, 4).join(' ')) + (warnings.length > 4 ? ' (+' + (warnings.length - 4) + ' more)' : '') + '</span>' : '') + '</div>');
            return load();
          });
        };
        step().catch(function (er) { fail(d, er); if (total) changed = true; });
      });
      $('[data-stories-now]', d).addEventListener('click', function () {
        setBusy(d, true, 'Checking Instagram for live stories…');
        callIg({ action: 'capture_stories' }).then(function (r) {
          setBusy(d, false);
          A.toast(!r.live ? 'No stories are live on Instagram right now' : (r.saved ? 'Saved ' + r.saved + ' new ' + (r.saved === 1 ? 'story' : 'stories') : 'All ' + r.live + ' live ' + (r.live === 1 ? 'story was' : 'stories were') + ' already saved'));
          load();
        }).catch(function (er) { fail(d, er); load(); });
      });
      $('[data-sync-all]', d).addEventListener('click', function () {
        setBusy(d, true, 'Refreshing from Instagram…');
        callIg({ action: 'sync' }).then(function (r) {
          setBusy(d, false);
          changed = true;
          A.toast(r.synced ? 'Refreshed ' + r.synced + (r.synced === 1 ? ' post' : ' posts') : 'Everything was refreshed in the last day already');
          load();
        }).catch(function (er) { fail(d, er); });
      });
      $('[data-t="auto_sync"]', d).addEventListener('change', function () {
        var on = this.checked;
        run(sb().rpc('set_instagram_auto_sync', { p_on: on })).then(function () { A.toast(on ? 'Daily refresh on' : 'Daily refresh off'); }).catch(function (er) { A.toast(A.friendlyError(er), true); });
      });
      $('[data-disconnect]', d).addEventListener('click', function () {
        if (!window.confirm('Disconnect Instagram? Imported posts stay, but stop refreshing until you connect again.')) return;
        callIg({ action: 'disconnect' }).then(load).catch(function (er) { fail(d, er); });
      });
    }

    d.addEventListener('click', function (e) {
      var b = e.target.closest('[data-open-imported]');
      if (!b) return;
      var id = b.getAttribute('data-open-imported');
      changed = false;
      d._dirty = function () { return false; };
      A.reload().then(function () { d.close(); A.openPost(id); });
    });
    load().then(function () { var u = $('[data-url]', d) || $('[data-token]', d); if (u) u.focus(); });
  }

  function syncOne(p) {
    A.toast('Refreshing from Instagram…');
    callIg({ action: 'sync', post_id: p.id }).then(function (r) {
      return A.reload(p.id).then(function () { A.toast('Refreshed: ' + (r.likes != null ? r.likes + ' likes on Instagram, ' : '') + r.comments + ' comments'); });
    }).catch(function (e) { A.reload(p.id).then(function () { A.toast(esc(e.message || String(e)), true); }); });
  }

  // ---- Wiring into the feed ------------------------------------------------------------------------------------------------
  var renewRes = null;
  function renderManageBar() {
    var bar = document.querySelector('[data-ig-manage]');
    if (!bar) return;
    bar.hidden = false;
    if (A.S.needsMigration) {
      bar.innerHTML = '<p class="ig-manage-note">To post here, run <code>db/migrations/147-news-instagram-feed.sql</code> in Supabase first (README-members-setup.md, section 192).</p>';
      return;
    }
    var hidden = A.S.posts.filter(function (p) { return p.is_active === false; }).length;
    var sched = A.S.posts.filter(function (p) { return p.is_active !== false && A.isScheduled(p); }).length;
    var gone = A.S.posts.filter(function (p) { return !!p.ig_missing_since; }).length;
    bar.innerHTML =
      '<button type="button" class="btn btn-primary" data-admin="new-post">' + IC.post + 'New post</button>' +
      '<button type="button" class="btn btn-outline" data-admin="new-highlight">' + IC.circle + 'New highlight</button>' +
      '<button type="button" class="btn btn-outline" data-admin="import-stories">' + IC.upload + 'Import stories</button>' +
      '<button type="button" class="btn btn-outline" data-admin="instagram">' + IC.ig + 'Import from Instagram</button>' +
      ((hidden || sched) ? '<p class="ig-manage-note">' + [hidden ? hidden + ' hidden' : '', sched ? sched + ' scheduled' : ''].filter(Boolean).join(', ') + ' (only the committee can see ' + (hidden + sched === 1 ? 'it' : 'them') + ').</p>' : '') +
      (renewRes ? renewHtml(renewRes, false) : '') +
      (gone ? '<p class="ig-manage-note">' + gone + (gone === 1 ? ' post was' : ' posts were') + ' deleted or archived on Instagram. ' + (gone === 1 ? 'It\'s' : 'They\'re') + ' still shown here, marked “Not on Instagram”. Remove ' + (gone === 1 ? 'it' : 'them') + ' from the ⋯ menu if you want.</p>' : '');
  }

  window.LACMSNewsAdmin = {
    init: function (api) {
      A = api;
      esc = api.esc;
      renderManageBar();
      // Check once whether the Instagram connection needs renewing soon, so the warning shows without opening anything.
      Promise.resolve(sb().rpc('instagram_status')).then(function (r) {
        var res = r && r.data && r.data.connected && r.data.last_sync_result;
        if (res && renewDaysLeft(res) != null && renewDaysLeft(res) <= RENEW_WARN_DAYS) { renewRes = res; renderManageBar(); }
      }, function () {});
    },
    afterRender: function () { if (A) renderManageBar(); },
    menuItems: function (p) {
      if (A.S.needsMigration) return [];
      return [
        ['edit', 'Edit post', 'strong'],
        ['comments', 'Copy comments from Instagram'],
      ].concat(p.instagram_media_id ? [['igsync', 'Refresh from Instagram now']] : []).concat([
        ['pin', p.pinned ? 'Unpin from the top' : 'Pin to the top'],
        ['hide', p.is_active === false ? 'Show on the website' : 'Hide from the website'],
        ['delete', 'Delete post', 'danger']
      ]);
    },
    menuAction: function (act, p) {
      if (act === 'edit') openPostEditor(p);
      else if (act === 'comments') openCommentImport(p);
      else if (act === 'igsync') syncOne(p);
      else if (act === 'pin') setField(p, { pinned: !p.pinned }, p.pinned ? 'Unpinned' : 'Pinned to the top');
      else if (act === 'hide') setField(p, { is_active: p.is_active === false }, p.is_active === false ? 'Showing on the website' : 'Hidden from the website');
      else if (act === 'delete') deletePost(p);
    },
    action: function (name, id) {
      if (A.S.needsMigration) { A.toast(A.friendlyError({ message: 'news_media' }), true); return; }
      if (name === 'new-post') openPostEditor(null);
      else if (name === 'new-highlight') openHighlightEditor(null);
      else if (name === 'instagram') openInstagram();
      else if (name === 'import-stories') openStoryImport();
      else if (name === 'edit-highlight') {
        var h = A.S.highlights.filter(function (x) { return x.id === id; })[0];
        if (h) openHighlightEditor(h);
      } else if (name === 'import-comments' || name === 'edit-post') {
        var p = A.findPost(id);
        if (p) (name === 'edit-post' ? openPostEditor : openCommentImport)(p);
      }
    },
    decorateModal: function (p, slot) {
      if (!slot || A.S.needsMigration) return;
      slot.innerHTML = '<div class="nx-modal-tools">' +
        '<button type="button" class="btn btn-outline" data-admin="import-comments" data-id="' + esc(p.id) + '">' + IC.comment + 'Copy comments from Instagram</button>' +
        '<button type="button" class="btn btn-outline" data-admin="edit-post" data-id="' + esc(p.id) + '">' + IC.edit + 'Edit</button></div>';
    },
    _parsePasted: parsePasted
  };
})();
