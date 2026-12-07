/* Winter Social HQ: Instagram story images (1080 x 1920), drawn on a canvas on the phone.
   WSStory.race({ players, stops, showPlaces, photos }) and WSStory.winners({ games }) -> Promise<Blob>
   WSStory.share(blob, filename, title) shares to Instagram (or anywhere) where the phone allows it, otherwise downloads. */
(function () {
  'use strict';
  var W = 1080, H = 1920;
  var COLS = [['#e0363d', '#8e1419'], ['#2b9a5b', '#135a33'], ['#d9ad37', '#8a6512'], ['#7a5cf0', '#3b2696'], ['#27b5c9', '#0e5d6b'], ['#f08a3c', '#8a4210'], ['#e05a9b', '#85174f'], ['#5a7bd9', '#1e3f8a']];
  var logo = null;
  function loadImg(src, cors) {
    return new Promise(function (res) { var i = new Image(); if (cors) i.crossOrigin = 'anonymous'; i.onload = function () { res(i); }; i.onerror = function () { res(null); }; i.src = src; });
  }
  function fonts() {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    return Promise.all(['72px "Kaushan Script"', '600 40px Fraunces', '700 40px Inter', '600 40px Inter'].map(function (f) { return document.fonts.load(f).catch(function () {}); }));
  }
  function base(g, sub) {
    var bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#6a1217'); bg.addColorStop(0.45, '#3d0a0d'); bg.addColorStop(1, '#1c0405');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    var rg = g.createRadialGradient(W / 2, 0, 50, W / 2, 0, 900);
    rg.addColorStop(0, 'rgba(193,39,45,.55)'); rg.addColorStop(1, 'rgba(193,39,45,0)');
    g.fillStyle = rg; g.fillRect(0, 0, W, H);
    // snow
    var seed = 7; function rnd() { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; }
    for (var i = 0; i < 160; i++) { g.globalAlpha = 0.25 + rnd() * 0.55; g.fillStyle = '#fff'; g.beginPath(); g.arc(rnd() * W, rnd() * H, 1.5 + rnd() * 3.5, 0, 7); g.fill(); }
    g.globalAlpha = 1;
    // string lights
    g.strokeStyle = '#140405'; g.lineWidth = 4; g.beginPath(); g.moveTo(0, 40);
    for (var x = 0; x <= W; x += 270) g.quadraticCurveTo(x + 135, 110, x + 270, 40);
    g.stroke();
    var bc = ['#ffe9a6', '#ff8a8f', '#9be8b6'];
    for (var b = 0; b < 12; b++) {
      var bx = 45 + b * 90, by = 52 + Math.sin((bx / 270) * Math.PI) * 32;
      g.save(); g.shadowColor = bc[b % 3]; g.shadowBlur = 30; g.fillStyle = bc[b % 3];
      g.beginPath(); g.ellipse(bx, by + 18, 12, 19, 0, 0, 7); g.fill(); g.restore();
      g.fillStyle = '#222'; g.fillRect(bx - 7, by - 4, 14, 9);
    }
    // header
    if (logo) { g.save(); g.beginPath(); g.arc(W / 2, 210, 62, 0, 7); g.closePath(); g.clip(); g.drawImage(logo, W / 2 - 62, 148, 124, 124); g.restore(); g.strokeStyle = 'rgba(232,199,103,.6)'; g.lineWidth = 4; g.beginPath(); g.arc(W / 2, 210, 64, 0, 7); g.stroke(); }
    g.textAlign = 'center'; g.fillStyle = '#e8c767'; g.font = '700 30px Inter'; spaced(g, sub, W / 2, 330, 10);
  }
  function spaced(g, text, x, y, sp) {
    text = String(text).toUpperCase();
    var total = 0, i; for (i = 0; i < text.length; i++) total += g.measureText(text[i]).width + sp;
    total -= sp; var cx = x - total / 2; g.textAlign = 'left';
    for (i = 0; i < text.length; i++) { g.fillText(text[i], cx, y); cx += g.measureText(text[i]).width + sp; }
    g.textAlign = 'center';
  }
  function title(g, text, y, size) {
    g.font = (size || 150) + 'px "Kaushan Script", cursive'; g.fillStyle = '#fff'; g.textAlign = 'center';
    g.save(); g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 24; g.shadowOffsetY = 8; g.fillText(text, W / 2, y); g.restore();
  }
  function pill(g, text, x, y, bgc, fgc) {
    g.font = '800 30px Inter'; var w = g.measureText(text).width + 70;
    round(g, x - w / 2, y - 34, w, 60, 30); g.fillStyle = bgc; g.fill();
    g.fillStyle = '#49c07a'; g.beginPath(); g.arc(x - w / 2 + 30, y - 4, 9, 0, 7); g.fill();
    g.fillStyle = fgc; g.textAlign = 'left'; g.fillText(text, x - w / 2 + 50, y + 7); g.textAlign = 'center';
  }
  function round(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function tricolor(g, y) { var c = ['#c1272d', '#1e7a46', '#d4a62b', '#111']; for (var i = 0; i < 4; i++) { g.fillStyle = c[i]; g.fillRect(i * W / 4, y, W / 4 + 1, 14); } }
  function footer(g, text) {
    tricolor(g, H - 150);
    g.fillStyle = 'rgba(255,255,255,.85)'; g.font = '600 34px Inter'; g.textAlign = 'center'; g.fillText(text, W / 2, H - 70);
  }
  function token(g, x, y, r, p, img) {
    var c = COLS[(p.col || 0) % 8];
    g.save(); g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 18; g.shadowOffsetY = 6;
    g.beginPath(); g.arc(x, y, r, 0, 7); var gr = g.createLinearGradient(x - r, y - r, x + r, y + r); gr.addColorStop(0, c[0]); gr.addColorStop(1, c[1]); g.fillStyle = gr; g.fill(); g.restore();
    if (img) { g.save(); g.beginPath(); g.arc(x, y, r - 4, 0, 7); g.clip(); var s = Math.max((2 * r) / img.width, (2 * r) / img.height); g.drawImage(img, x - img.width * s / 2, y - img.height * s / 2, img.width * s, img.height * s); g.restore(); }
    else { g.fillStyle = '#fff'; g.font = '800 ' + Math.round(r * 0.8) + 'px Inter'; g.textAlign = 'center'; g.fillText(String(p.n || '?').slice(0, 1).toUpperCase(), x, y + r * 0.29); }
    g.strokeStyle = '#fff'; g.lineWidth = 5; g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke();
  }

  function race(o) {
    o = o || {};
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var g = cv.getContext('2d');
    var players = (o.players || []).filter(function (p) { return !p.flagged; });
    var stops = o.stops || [];
    return Promise.all([fonts(), logo ? Promise.resolve(logo) : loadImg('Media/ACMS%20Branding/logo.png').then(function (i) { logo = i; }),
      Promise.all(players.map(function (p) { return o.photos && p.photoUrl ? loadImg(p.photoUrl, true) : Promise.resolve(null); }))]).then(function (res) {
      var imgs = res[2];
      base(g, 'The LACMS Winter');
      title(g, 'Treasure Hunt', 470, 132);
      var now = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date()).replace(' ', '').toLowerCase();
      pill(g, o.finalTitle ? 'FINAL RESULTS' : 'LIVE RACE · ' + now, W / 2, 530, 'rgba(0,0,0,.35)', '#fff');
      // Track: 7 nodes zig-zagging upwards, start at the bottom
      var top = 750, bottom = 1430, nodes = [];
      for (var i = 0; i <= 6; i++) { var y = bottom - (bottom - top) * (i / 6); var x = i % 2 ? 760 : 320; if (i === 0 || i === 6) x = 540; nodes.push([x, y]); }
      g.lineCap = 'round';
      g.setLineDash([2, 26]); g.strokeStyle = 'rgba(255,236,200,.55)'; g.lineWidth = 12;
      g.beginPath(); g.moveTo(nodes[0][0], nodes[0][1]);
      for (i = 1; i <= 6; i++) { var a = nodes[i - 1], b = nodes[i]; g.bezierCurveTo(a[0], (a[1] + b[1]) / 2, b[0], (a[1] + b[1]) / 2, b[0], b[1]); }
      g.stroke(); g.setLineDash([]);
      var icons = ['🎄', '🌉', '🛗', '🦉', '📚', '🎯', '🎁'];
      for (i = 0; i <= 6; i++) {
        var n = nodes[i];
        g.save(); g.shadowColor = i === 6 ? 'rgba(232,199,103,.9)' : 'rgba(0,0,0,.5)'; g.shadowBlur = i === 6 ? 50 : 20;
        g.beginPath(); g.arc(n[0], n[1], i === 6 ? 62 : 50, 0, 7);
        var ng = g.createRadialGradient(n[0] - 15, n[1] - 15, 5, n[0], n[1], 60);
        if (i === 6) { ng.addColorStop(0, '#f4d784'); ng.addColorStop(1, '#9b6d10'); } else { ng.addColorStop(0, '#2a9a5b'); ng.addColorStop(1, '#0f4d2b'); }
        g.fillStyle = ng; g.fill(); g.restore();
        g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 4; g.beginPath(); g.arc(n[0], n[1], i === 6 ? 62 : 50, 0, 7); g.stroke();
        var emo = i === 0 || i === 6 || o.showPlaces;
        g.font = emo ? (i === 6 ? 56 : 46) + 'px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif' : '700 48px Fraunces, Georgia, serif'; g.textAlign = 'center'; g.fillStyle = '#fff';
        g.fillText(emo ? icons[i] : String(i), n[0], n[1] + (emo ? 18 : 17));
        var label = i === 0 ? 'START' : i === 6 ? 'THE TREASURE' : (o.showPlaces && stops[i] ? String(stops[i].place || '').split(':')[0].toUpperCase() : 'STOP ' + i);
        g.font = '800 26px Inter'; g.fillStyle = i === 6 ? '#ffe7a3' : 'rgba(255,255,255,.9)';
        var lx = i === 0 || i === 6 ? n[0] : (n[0] < 540 ? n[0] - 80 : n[0] + 80);
        g.textAlign = i === 0 || i === 6 ? 'center' : (n[0] < 540 ? 'right' : 'left');
        g.fillText(label, lx, i === 6 ? n[1] - 84 : (i === 0 ? n[1] + 88 : n[1] + 9));
      }
      // Tokens around each node
      var byStage = [[], [], [], [], [], [], []];
      players.forEach(function (p, k) { byStage[Math.min(6, p.stage)].push([p, imgs[k]]); });
      for (i = 0; i <= 6; i++) {
        var list = byStage[i], nn = nodes[i], max = 6, R = 34;
        var side = (i === 0 || i === 6) ? 0 : (nn[0] < 540 ? 1 : -1);
        list.slice(0, max).forEach(function (pi, k) {
          var tx, ty;
          if (side === 0) { tx = nn[0] + (k - (Math.min(list.length, max) - 1) / 2) * 76; ty = nn[1] + (i === 0 ? -100 : 100); }
          else { tx = nn[0] + side * (110 + (k % 3) * 74); ty = nn[1] - 28 + Math.floor(k / 3) * 74 - 30; }
          token(g, tx, ty, R, pi[0], pi[1]);
        });
        if (list.length > max) { g.fillStyle = '#fff'; g.font = '800 28px Inter'; g.textAlign = 'center'; g.fillText('+' + (list.length - max), nn[0] + (side || 1) * 330, nn[1] + 10); }
      }
      // Leaderboard
      var lead = players.slice().sort(function (a, b) { return (b.stage - a.stage) || ((a.position || 99) - (b.position || 99)) || (Date.parse(a.stage_at) - Date.parse(b.stage_at)); }).slice(0, 4);
      var ly = 1590;
      round(g, 70, ly - 20, W - 140, 64 + lead.length * 0, 0);
      g.textAlign = 'center'; g.fillStyle = '#e8c767'; g.font = '800 28px Inter'; spaced(g, players.length + ' hunters · ' + players.filter(function (p) { return p.finished_at; }).length + ' finished', W / 2, ly, 5);
      lead.forEach(function (p, k) {
        var y = ly + 56 + k * 0;
        var x = 160 + k * 253;
        token(g, x, y + 20, 30, p, null);
        g.fillStyle = '#fff'; g.font = '700 26px Inter'; g.textAlign = 'center';
        g.fillText((p.position === 1 ? '🏆 ' : '') + firstName(p.name), x, y + 90);
        g.fillStyle = 'rgba(255,255,255,.65)'; g.font = '600 22px Inter';
        g.fillText(p.finished_at ? 'finished' : 'stop ' + p.stage + '/6', x, y + 120);
      });
      footer(g, 'lincolnacms.uk/winter-social');
      return new Promise(function (r) { cv.toBlob(function (b) { r(b); }, 'image/png'); });
    });
  }
  function firstName(n) { var f = String(n || '').trim().split(/\s+/)[0] || ''; return f.charAt(0).toUpperCase() + f.slice(1); }

  function winners(o) {
    o = o || {};
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var g = cv.getContext('2d');
    var games = (o.games || []).filter(function (x) { return x.status === 'revealed' && (x.winner_text || x.winner_label); });
    return Promise.all([fonts(), logo ? Promise.resolve(logo) : loadImg('Media/ACMS%20Branding/logo.png').then(function (i) { logo = i; })]).then(function () {
      base(g, 'The LACMS Winter Social');
      title(g, 'Hall of Fame', 480, 140);
      var y = 620, rowH = Math.min(190, Math.floor(1000 / Math.max(1, games.length)));
      games.forEach(function (gm, k) {
        var yy = y + k * rowH;
        round(g, 80, yy, W - 160, rowH - 24, 34);
        var rg = g.createLinearGradient(80, yy, W - 80, yy); rg.addColorStop(0, 'rgba(232,199,103,.28)'); rg.addColorStop(1, 'rgba(232,199,103,.06)');
        g.fillStyle = rg; g.fill(); g.strokeStyle = 'rgba(232,199,103,.5)'; g.lineWidth = 3; g.stroke();
        var cy = yy + (rowH - 24) / 2;
        g.font = '72px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'; g.textAlign = 'center'; g.fillText(gm.emoji || '🏆', 175, cy + 26);
        g.textAlign = 'left'; g.fillStyle = '#e8c767'; g.font = '800 28px Inter'; g.fillText(String(gm.title).toUpperCase(), 250, cy - 18);
        g.fillStyle = '#fff'; g.font = '600 52px Fraunces, Georgia, serif'; g.fillText(fit(g, gm.winner_text || gm.winner_label, W - 360), 250, cy + 44);
      });
      if (!games.length) { g.fillStyle = '#fff'; g.font = '600 44px Inter'; g.textAlign = 'center'; g.fillText('Winners coming soon…', W / 2, 900); }
      footer(g, 'Thank you for an amazing semester 💛');
      return new Promise(function (r) { cv.toBlob(function (b) { r(b); }, 'image/png'); });
    });
  }
  function fit(g, t, max) { t = String(t || ''); while (g.measureText(t).width > max && t.length > 3) t = t.slice(0, -2); return t; }

  function share(blob, name, ttl) {
    var file = null;
    try { file = new File([blob], name, { type: 'image/png' }); } catch (e) { file = null; }
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      return navigator.share({ files: [file], title: ttl || 'LACMS Winter Social' }).catch(function () { download(blob, name); });
    }
    download(blob, name);
    return Promise.resolve();
  }
  function download(blob, name) {
    var url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
  }
  window.WSStory = { race: race, winners: winners, share: share, download: download };
})();
