// President's "Festive Theme" section on the dashboard.
//
// Saves the site_settings row "festive_theme", which js/christmas.js reads on
// every page: "on", "off", or no row at all for automatic (on from 1 December
// to 6 January). Only the president can write site_settings (database policy);
// this file just renders the choice and sends it.
(function () {
  'use strict';

  if (typeof supabaseIsConfigured === 'undefined' || !supabaseIsConfigured || typeof supabaseClient === 'undefined' || !supabaseClient) return;
  var panel = document.getElementById('dash-panel-festive');
  if (!panel) return;

  var KEY = 'festive_theme';
  var form = document.getElementById('festive-form');
  var saveBtn = document.getElementById('festive-save');
  var savedEl = document.getElementById('festive-saved');
  var statusEl = document.getElementById('festive-status');
  var nowDot = document.getElementById('festive-now-dot');
  var nowText = document.getElementById('festive-now-text');
  var countEl = document.getElementById('dash-count-festive');
  var radios = form.querySelectorAll('input[name="festive"]');

  var saved = 'auto';

  function inSeason() {
    var d = new Date(), m = d.getMonth();
    return m === 11 || (m === 0 && d.getDate() <= 6);
  }
  function isOn(v) { return v === 'on' ? true : v === 'off' ? false : inSeason(); }
  function selected() {
    for (var i = 0; i < radios.length; i++) if (radios[i].checked) return radios[i].value;
    return saved;
  }
  function showStatus(msg) { statusEl.textContent = msg || ''; statusEl.style.display = msg ? 'block' : 'none'; }

  function renderNow() {
    var on = isOn(saved);
    nowDot.classList.toggle('is-on', on);
    var how = saved === 'auto' ? ' (automatic)' : '';
    nowText.innerHTML = 'The festive theme is <b>' + (on ? 'on' : 'off') + '</b> on the website right now' + how + '.';
    if (countEl) countEl.textContent = on ? 'On' : 'Off';
  }
  function render() {
    for (var i = 0; i < radios.length; i++) radios[i].checked = radios[i].value === saved;
    saveBtn.disabled = true;
    renderNow();
  }

  function load() {
    supabaseClient.from('site_settings').select('value').eq('key', KEY).maybeSingle().then(function (res) {
      if (res.error) { showStatus('Couldn’t load the current setting. ' + res.error.message); return; }
      var v = res.data ? String(res.data.value || '').trim().toLowerCase() : 'auto';
      saved = (v === 'on' || v === 'off') ? v : 'auto';
      render();
    });
  }

  form.addEventListener('change', function () {
    saveBtn.disabled = selected() === saved;
    savedEl.hidden = true;
  });

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var v = selected();
    if (v === saved) return;
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving…';
    showStatus('');
    var job = v === 'auto'
      ? supabaseClient.from('site_settings').delete().eq('key', KEY)
      : supabaseClient.from('site_settings').upsert({ key: KEY, value: v, updated_at: new Date().toISOString() }, { onConflict: 'key' });
    job.then(function (res) {
      saveBtn.textContent = 'Save';
      if (res.error) {
        saveBtn.disabled = false;
        showStatus('Couldn’t save. ' + res.error.message);
        return;
      }
      saved = v;
      render();
      savedEl.textContent = isOn(v) ? 'Saved. The Christmas look is on for everyone.' : 'Saved. The website is back to its normal look.';
      savedEl.hidden = false;
      if (window.lacmsFestive) window.lacmsFestive.apply(v);
    });
  });

  load();
})();
