// Scorecard: activity and results for today, the week, the quarter and the
// year. Everything is worked out from the logs. Migrated history isn't counted.
window.Scorecard = (function() {
  var CRM = window.CRM, C = window.CrmConfig, U = window.Utils, state = window.AppState, esc = U.esc;
  function money(n) { return '$' + Math.round(n).toLocaleString('en-CA'); }

  function periods() {
    var t = U.today(), w = (new Date(t + 'T00:00:00Z').getUTCDay() + 6) % 7, q = Math.floor((+t.slice(5,7) - 1) / 3);
    return {today: t, week: U.advanceDate(t, -w), quarter: t.slice(0,4) + '-' + String(q * 3 + 1).padStart(2, '0') + '-01', year: t.slice(0,4) + '-01-01', q: q};
  }
  function measure(from) {
    var hs = CRM.households(), byId = {}, m = {attempts: 0, successes: 0, leads: 0, sources: {}, reads: 0, discoveries: 0, meetings: 0, goalDays: 0, clients: 0, fees: 0, aum: 0, noAum: 0};
    hs.forEach(function(h) { byId[h.id] = h; });
    var perDay = {}, min = CRM.cfg().dailyMin;
    state.db.attempts.forEach(function(a) {
      if(a.at.slice(0,10) < from || a.source === 'migration' || a.source === 'meeting') return;
      m.attempts++; var d = a.at.slice(0,10); perDay[d] = (perDay[d] || 0) + 1; if(a.result === 'success') m.successes++;
    });
    m.goalDays = Object.keys(perDay).filter(function(d) { return perDay[d] >= min; }).length;
    hs.forEach(function(h) {
      if(CRM.place(h).character === 'prospect' && !h.crm.migrated && h.crm.createdAt >= from) {
        m.leads++; var s = h.crm.leadSource || ''; m.sources[s] = (m.sources[s] || 0) + 1;
      }
      CRM.meetings(h).forEach(function(x) { if(x.status === 'held' && x.start.slice(0,10) >= from) { m.meetings++; if(x.mtype === 'discovery') m.discoveries++; } });
    });
    // First time each household enters Discovery, and first time it becomes a client
    var won = C.Stages.filter(function(s) { return s.counts === 'won'; }).map(function(s) { return s.key; }), seen = {};
    state.db.stageLog.forEach(function(s) {
      var h = byId[s.hid]; if(!h) return;
      var kind = s.to === 'discovery' ? 'r' : won.indexOf(s.to) !== -1 ? 'c' : '';
      if(!kind || seen[kind + s.hid]) return;
      seen[kind + s.hid] = 1;
      if(s.migrated || s.at.slice(0,10) < from) return;
      if(kind === 'r') { m.reads++; return; }
      if(won.indexOf(CRM.stageKey(h)) === -1) return; // moved back out: not a new client after all
      var a = CRM.aum(h); m.clients++; m.aum += a; m.fees += CRM.fee(a).amount; if(!a) m.noAum++;
    });
    return m;
  }
  function pct(a, b) { return b ? Math.round(a / b * 100) + '%' : '–'; }

  function build() {
    CRM.invalidate();
    var p = periods(), cols = [['Today', p.today], ['This week', p.week], ['This quarter', p.quarter], ['This year', p.year]].map(function(x) { return {name: x[0], m: measure(x[1])}; });
    function row(label, fn) { return '<tr><td>' + label + '</td>' + cols.map(function(c) { return '<td>' + fn(c.m) + '</td>'; }).join('') + '</tr>'; }
    var y = cols[3].m, tg = (C.Targets[+p.today.slice(0,4)] || [])[p.q];
    var html = '<h2>Scorecard</h2><table class="score"><tr><th></th>' + cols.map(function(c) { return '<th>' + c.name + '</th>'; }).join('') + '</tr>' +
      row('Attempts', function(m) { return m.attempts; }) + row('Days with ' + CRM.cfg().dailyMin + ' or more', function(m) { return m.goalDays; }) + row('Reached', function(m) { return m.successes; }) + row('Success rate', function(m) { return pct(m.successes, m.attempts); }) +
      row('New leads', function(m) { return m.leads; }) + row('Reads (entered Discovery)', function(m) { return m.reads; }) + row('Discovery meetings held', function(m) { return m.discoveries; }) + row('All meetings held', function(m) { return m.meetings; }) +
      row('New clients', function(m) { return m.clients; }) + row('New annual fees, estimated', function(m) { return money(m.fees); }) + row('New client AUM', function(m) { return money(m.aum); }) + '</table>';
    if(y.noAum) html += '<p class="muted">' + y.noAum + ' new client' + (y.noAum > 1 ? 's have' : ' has') + ' no AUM entered, so fees are understated.</p>';

    html += '<div class="analytics-grid">';
    html += card('Targets to the end of this quarter', tg ? [['Leads', y.leads, tg.leads], ['Reads', y.reads, tg.reads], ['New clients', y.clients, tg.clients], ['New fees', y.fees, tg.fees, 1], ['New AUM', y.aum, tg.aum, 1]].map(function(t) {
      return '<div class="target"><span>' + t[0] + '</span><b>' + (t[3] ? money(t[1]) : t[1]) + ' of ' + (t[3] ? money(t[2]) : t[2]) + '</b><i><i style="width:' + Math.min(100, t[1] / t[2] * 100) + '%"></i></i></div>';
    }).join('') : '<p class="muted">Targets start in 2027.</p>');
    html += card('New fees this year', '<p>Leads × Read rate × Read close rate × Price</p><p><b>' + y.leads + ' × ' + pct(y.reads, y.leads) + ' × ' + pct(y.clients, y.discoveries) + ' × ' + (y.clients ? money(y.fees / y.clients) : '–') + '</b></p><p class="muted">Read rate is Reads ÷ new leads. Close rate is new clients ÷ Discovery meetings held. Price is the average fee of a new client.</p>');
    html += card('Leads by source, this year', C.LeadSources.map(function(s) { return y.sources[s[0]] ? '<div class="target"><span>' + s[1] + '</span><b>' + y.sources[s[0]] + '</b></div>' : ''; }).join('') || '<p class="muted">No new leads yet.</p>');
    var t = CRM.totals(state.map), hs = CRM.households(), by = {}, gaps = {};
    hs.forEach(function(h) { var k = CRM.stageKey(h); by[k] = (by[k] || 0) + 1; CRM.gapsOf(h).forEach(function(g) { gaps[g.code] = (gaps[g.code] || 0) + 1; }); });
    html += card('Right now', line('Potential AUM', money(t.potential)) + (t.large ? line('of which large prospects', money(t.large)) : '') + line('Won Clients AUM', money(t.won)) + line('Stuck', hs.filter(CRM.stuck).length) + line('Dark', hs.filter(CRM.isDark).length));
    html += card('Households by stage', Object.keys(by).map(function(k) { return line(esc(CRM.stageName(k === 'null' ? null : k)), by[k]); }).join('') || '<p class="muted">None yet.</p>');
    html += card('Most common gaps', Object.keys(gaps).sort(function(a, b) { return gaps[b] - gaps[a]; }).slice(0, 8).map(function(k) { return line(k + ' ' + esc((C.Gaps.find(function(g) { return g.code === k; }) || {name: ''}).name), gaps[k]); }).join('') || '<p class="muted">No gaps selected yet.</p>');
    html += '</div>';
    if(state.db.legacyWeekly) html += '<details class="bio"><summary>Weekly numbers from the old Analytics tab (' + Object.keys(state.db.legacyWeekly).length + ' weeks)</summary><button class="btn small" type="button" id="oldWeeks">Download</button></details>';
    window.DOM.scorecard.innerHTML = html;
    var b = document.getElementById('oldWeeks');
    if(b) b.onclick = function() { window.Storage.download('old-analytics.json', JSON.stringify(state.db.legacyWeekly, null, 2)); };
  }
  function card(t, h) { return '<div class="analytics-card"><h3>' + t + '</h3>' + h + '</div>'; }
  function line(a, b) { return '<div class="target"><span>' + a + '</span><b>' + b + '</b></div>'; }
  return {build: build, measure: measure};
})();
