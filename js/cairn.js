// The Cairn button: prompts about one household, with its data, to copy into
// Cairn. The prompts live in cairn_exports.txt in the CRM folder. Nothing is
// sent anywhere: Jon copies the text or saves it as a file.
window.Cairn = (function() {
  var CRM = window.CRM, C = window.CrmConfig, U = window.Utils, esc = U.esc, FILE = 'cairn_exports.txt';

  // Built-in copy, written to the CRM folder the first time
  var DEFAULT = [
    "# cairn_exports.txt",
    "# Prompts for the Cairn button. Each one works on the selected household only.",
    "# Change the wording, add your own or delete any you don't use. Save this file,",
    "# then press Cairn again to see the change. Delete the file to get the",
    "# originals back.",
    "#",
    "# [Name]     the name shown in the window",
    "# when:      when to suggest it first, separated by commas (any one is enough)",
    "# include:   the parts of the card to add below the prompt",
    "# prompt:    what to ask Cairn. It runs until the next [Name].",
    "#",
    "# when can use:",
    "#   prospect, coi, social, community, client, any stage (lead, early,",
    "#   developing, discovery, presentation, not_ready), meeting (one is booked),",
    "#   reached (in the last 7 days), quiet (5 or more misses in a row), dark,",
    "#   stuck, no_phone, no_gaps, gaps, task_due",
    "#",
    "# include can use:",
    "#   who, contact, stage, money, counters, meetings, gaps, tasks, notes,",
    "#   attempts, history, other, gap_library, or all (everything on the card)",
    "#",
    "# \"Data only\" is always in the window. It copies the whole card with no prompt.",
    "",
    "[Prepare for a call]",
    "when: prospect, coi, social",
    "include: who, contact, stage, money, counters, meetings, gaps, tasks, notes, attempts, other",
    "prompt:",
    "I am about to call this household. Using only the record below, give me:",
    "1. Who they are and where we stand, in two sentences.",
    "2. The one goal for this call. Use the stage goal in the record unless something is missing that has to come first.",
    "3. An opening line that picks up from our last contact.",
    "4. Two questions to ask. If the record has a \"missing\" list, work one of those items in naturally.",
    "5. A 20-second voicemail in case they don't answer.",
    "Keep it to one screen. If the record is too thin to be useful, say so. Do not guess.",
    "",
    "[Get their phone number]",
    "when: no_phone",
    "include: who, contact, stage, counters, notes, attempts, other",
    "prompt:",
    "I have no phone number for this household. Many of these are older leads from my mailing list.",
    "Write me:",
    "1. An email of 90 words or less, with a subject line, that gives them a real reason to talk and asks for the best number and time to reach them.",
    "2. A shorter second email to send a week later if there is no reply.",
    "3. A LinkedIn message of 300 characters or less, if the record has a LinkedIn link.",
    "Use what the record says about how we met. Be warm and plain. Don't pretend to know them better than the record shows. Leave [brackets] where I need to fill something in.",
    "",
    "[Prepare for a meeting]",
    "when: meeting",
    "include: who, stage, money, meetings, gaps, tasks, notes, other",
    "prompt:",
    "I have a meeting booked with this household. Using only the record below, give me:",
    "1. The purpose of this meeting, based on its type and their stage.",
    "2. A short agenda with rough timings.",
    "3. What we already know, and what we still need to learn from each partner.",
    "4. Questions that would confirm or rule out each gap listed.",
    "5. The next step to ask for before we finish.",
    "If this is a Discovery meeting, give me questions only and no advice. Do not add facts that aren't in the record.",
    "",
    "[Plan the Discovery]",
    "when: early, developing",
    "include: who, stage, money, gaps, notes, other, gap_library",
    "prompt:",
    "I want to book and run a Discovery meeting with this household.",
    "1. Give me two ways to invite them, in one or two sentences each, that make it easy for both partners to come.",
    "2. From the gap library, pick the six gaps most worth exploring given what the record says. For each, give the code and one open question.",
    "3. List what I should ask them to bring.",
    "Use only the record and the library below.",
    "",
    "[Build the Presentation]",
    "when: discovery, presentation",
    "include: who, stage, money, meetings, gaps, notes, other, gap_library",
    "prompt:",
    "Turn what we learned into an outline for the Presentation meeting.",
    "1. Open with what they told us matters to them, in their own words where the notes have them.",
    "2. Take the gaps in order, mismatches (X codes) first, then red, amber and green. For each: what we heard, why it matters to them, and what happens in Execute, Protect or Sustain to solve it.",
    "3. List the objections they are most likely to raise and an honest answer to each.",
    "4. Finish with the exact next step to ask for.",
    "Flag anything we would be presenting without evidence in the notes.",
    "",
    "[Draft a follow-up message]",
    "when: reached",
    "include: who, contact, stage, meetings, tasks, notes",
    "prompt:",
    "Draft a follow-up message to this household from me. Give me a text of two sentences or less, and an email of 120 words or less with a subject line.",
    "Be warm and plain. Refer to our last contact if the record shows it. End with one clear next step.",
    "Do not mention products, returns or performance, and do not make promises. Leave [brackets] where I need to fill something in.",
    "",
    "[Re-engage someone quiet]",
    "when: quiet, dark, stuck",
    "include: who, contact, stage, counters, meetings, gaps, notes, attempts, history",
    "prompt:",
    "I have tried to reach this household several times without success. Using only the record below:",
    "1. Tell me what I have tried, by channel and time of day, and what I haven't.",
    "2. Suggest what to change on the next try, with a reason.",
    "3. Write one short message that gives them a fresh reason to reply and an easy way to say no.",
    "4. Say whether you would keep trying, move them to Not Ready or disqualify them, and why. The decision is mine.",
    "",
    "[Find the gaps]",
    "when: no_gaps",
    "include: who, stage, money, gaps, notes, other, gap_library",
    "prompt:",
    "Compare what we know about this household with the gap library below.",
    "1. List the gaps the record supports. For each, give the code, the name and the words that support it.",
    "2. List up to five more gaps worth asking about, with one question for each.",
    "3. Point out any mismatch (X codes) where both halves are present.",
    "Use only codes from the library. If the record is too thin to say, tell me that.",
    "",
    "[Referral conversation]",
    "when: coi",
    "include: who, contact, stage, counters, meetings, tasks, notes, other",
    "prompt:",
    "This is a centre of influence, not a prospect. Using only the record below:",
    "1. Describe their practice and the clients they are likely to see.",
    "2. Suggest two ways I could be useful to them first.",
    "3. Write a short, natural way to describe the households I help, so they would recognize one.",
    "4. Suggest a reason to meet in the next month and a two-sentence message to set it up.",
    "Don't suggest referral fees or anything that would need compliance approval without saying so.",
    "",
    "[Keep in touch]",
    "when: social",
    "include: who, contact, counters, notes, other",
    "prompt:",
    "This is a friend or social contact. Business is not the point of this message.",
    "Give me three short, personal reasons to reach out that fit what the record says, and a one or two sentence text for each. Mention a birthday or family news if the record has one coming up. No sales language.",
    "",
    "[Plan a client review]",
    "when: client",
    "include: who, stage, money, meetings, gaps, tasks, notes, other",
    "prompt:",
    "This household is a client. Prepare me for a review conversation.",
    "1. What we said we would do, and which items the record shows as done or still open.",
    "2. Gaps we have solved and gaps still open.",
    "3. Life changes to ask about, based on their ages, work and family.",
    "4. One question that would tell me whether they would introduce me to someone they care about.",
    "Use only the record below. Don't comment on performance.",
    "",
    "[Summarize the relationship]",
    "include: all",
    "prompt:",
    "Summarize this household for someone who has never met them, in 150 words or less. Cover who they are, how the relationship has developed, what matters to them, what is outstanding and what happens next. Then list anything I promised that isn't marked done, and anything in the record that looks out of date or contradictory. Use only the record below.",
    "",
    "[Clean up my dictated note]",
    "include: who, stage",
    "prompt:",
    "I will dictate notes about a contact with this household. Turn them into one clear note.",
    "Keep my words and meaning, and fix only grammar and order. Add no facts.",
    "Finish with separate lines for \"Next step:\" and \"Possible gaps:\", or \"none\".",
    "Reply \"Ready\" and wait for my notes."
  ].join('\r\n') + '\r\n';

  var PARTS = {
    who: ['guid','names','people','household_type','owner','large_prospect','relationship_tier','lead_source','tags'],
    contact: ['people','missing'],
    stage: ['character','branch','stage','stage_since','stage_goal','cadence','stuck','dark','missing'],
    money: ['aum','aum_label','estimated_annual_fee','below_minimum'],
    counters: ['attempts_since_last_success','attempts_ever','last_success'],
    meetings: ['meetings'], gaps: ['gaps'], tasks: ['tasks'], notes: ['notes'], attempts: ['attempts'], history: ['stage_history'], other: ['other_details']
  };

  function parse(text) {
    var out = {prompts: [], problems: []}, cur = null, body = false;
    text.replace(/^\ufeff/, '').split(/\r?\n/).forEach(function(l) {
      var h = /^\[(.+)\]\s*$/.exec(l);
      if(h) { cur = {name: h[1].trim(), when: [], include: [], text: []}; out.prompts.push(cur); body = false; return; }
      if(!cur || (!body && /^\s*(#|$)/.test(l))) return;
      if(body) { cur.text.push(l); return; }
      var m = /^(when|include|prompt)\s*:\s*(.*)$/i.exec(l);
      if(!m) { cur.bad = 'the line "' + l.slice(0, 40) + '" isn\'t understood'; return; }
      var k = m[1].toLowerCase();
      if(k === 'prompt') { body = true; if(m[2]) cur.text.push(m[2]); }
      else cur[k] = m[2].split(',').map(function(x) { return x.trim().toLowerCase(); }).filter(Boolean);
    });
    out.prompts = out.prompts.filter(function(p) {
      p.text = p.text.join('\n').trim();
      var odd = p.include.find(function(i) { return !PARTS[i] && i !== 'all' && i !== 'gap_library'; });
      var why = p.bad || (odd ? '"' + odd + '" isn\'t something it can include' : !p.include.length ? 'it has no include line' : !p.text ? 'it has no prompt' : '');
      if(why) out.problems.push('"' + p.name + '" was left out: ' + why + '.');
      return !why;
    });
    return out;
  }

  // What is true of this household now, in the words "when:" uses
  function facts(h) {
    var p = CRM.place(h), n = CRM.counts(h), f = [p.character];
    if(p.stage) { f.push(p.stage.key); if(p.stage.counts === 'won') f.push('client'); }
    if(CRM.openMeeting(h)) f.push('meeting');
    if(n.lastSuccess && U.daysBetween(n.lastSuccess.slice(0,10), U.today()) <= 7) f.push('reached');
    if(n.since >= 5) f.push('quiet');
    if(CRM.isDark(h)) f.push('dark');
    if(CRM.stuck(h)) f.push('stuck');
    if(!CRM.hasPhone(h)) f.push('no_phone');
    f.push(CRM.gapsOf(h).length ? 'gaps' : 'no_gaps');
    if(CRM.dueTasks(h).length) f.push('task_due');
    // Won Clients sit inside Prospecting, but they are clients, not prospects
    return p.stage && p.stage.counts === 'won' ? f.filter(function(x) { return x !== 'prospect'; }) : f;
  }
  // More specific matches first: a booked meeting says more than "prospect"
  function score(p, f) {
    var hit = p.when.filter(function(w) { return f.indexOf(w) !== -1; });
    return !hit.length ? 0 : hit.some(function(w) { return ['prospect','coi','social','community','client','no_gaps'].indexOf(w) === -1; }) ? 2 : 1;
  }

  function data(h, include) {
    var r = CRM.record(h), out = {};
    if(include.indexOf('all') !== -1) out = r;
    else include.forEach(function(i) { (PARTS[i] || []).forEach(function(k) { out[k] = r[k]; }); });
    return out;
  }
  function compose(h, p) {
    var t = 'HOUSEHOLD RECORD (from my CRM, ' + U.today() + ')\n' + JSON.stringify(data(h, p.include), null, 2);
    if(p.include.indexOf('gap_library') !== -1) t += '\n\nGAP LIBRARY\n' + C.Gaps.map(function(g) { return g.code + ' [' + g.priority + '] ' + g.name + '. ' + g.signal + (g.solved ? ' (Solved in: ' + g.solved + ')' : ''); }).join('\n');
    return (p.text ? p.text + '\n\n' : '') + t + '\n';
  }

  function load() {
    return window.FilePersistence.readFile(FILE).then(function(r) {
      if(r.text !== undefined) return r.text;
      if(r.missing) window.FilePersistence.saveFile(FILE, DEFAULT);
      return DEFAULT;
    });
  }

  function open(h) {
    return load().then(function(text) {
      var set = parse(text), f = facts(h), list = set.prompts.map(function(p, i) { return {p: p, s: score(p, f), i: i}; })
        .sort(function(a, b) { return b.s - a.s || a.i - b.i; });
      list.push({p: {name: 'Data only', include: ['all'], text: ''}, s: 0});
      var cur = list[0].p, sug = list.filter(function(x) { return x.s; }).length;
      window.Popup.open('Cairn: ' + CRM.displayName(h), (set.problems.length ? '<div class="callout bad">In ' + FILE + ': ' + set.problems.map(esc).join(' ') + '</div>' : '') +
        '<div class="cairn"><div class="cairn-list">' + list.map(function(x, i) { return (i === 0 && sug ? '<div class="muted">Suggested</div>' : i === sug ? '<div class="muted">Others</div>' : '') + '<button class="btn" type="button" data-prompt="' + i + '">' + esc(x.p.name) + '</button>'; }).join('') + '</div>' +
        '<div class="cairn-main"><label class="muted" for="cairnText">This is exactly what will be copied. You can edit it first.</label><textarea id="cairnText" rows="18" spellcheck="false"></textarea>' +
        '<details class="bio"><summary>Keep Cairn\'s reply on this card</summary><textarea id="cairnReply" rows="5" placeholder="Paste the reply here"></textarea><button class="btn small" type="button" id="cairnKeep">Save as a note, for information only</button></details></div></div>', [
        ['Close', '', window.Popup.close],
        ['Save as file', '', function() { window.Storage.exportFile('exports/cairn/' + U.today() + '-' + U.sanitize(cur.name) + '-' + U.sanitize(CRM.displayName(h)) + '.txt', box().value.replace(/\n/g, '\r\n')); }],
        ['Copy', 'accent', copy]
      ], true);
      function box() { return document.getElementById('cairnText'); }
      function pick(i) {
        cur = list[i].p; box().value = compose(h, cur); box().scrollTop = 0;
        document.querySelectorAll('[data-prompt]').forEach(function(b) { b.classList.toggle('accent', +b.dataset.prompt === i); });
      }
      function copy() {
        var done = function() { window.TouchTracker.showToast('Copied. Paste it into Cairn.'); };
        var old = function() { box().select(); if(document.execCommand('copy')) done(); else alert('The browser refused to copy. Select the text and press Ctrl+C.'); };
        if(navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(box().value).then(done, old); else old();
      }
      document.querySelectorAll('[data-prompt]').forEach(function(b) { b.onclick = function() { pick(+b.dataset.prompt); }; });
      document.getElementById('cairnKeep').onclick = function() {
        var v = document.getElementById('cairnReply').value.trim(), now = CRM.byId(h.id); if(!v || !now) return;
        window.UndoManager.capture('add', {parentId: h.id});
        var n = window.NodeOps.newNode('Cairn: ' + cur.name, 'Note', now); n.notes = v; n.source = 'cairn'; now.children.push(n);
        window.Storage.markDirty(); window.Render.renderMindMap(); window.Render.buildList();
        document.getElementById('cairnReply').value = '';
        window.TouchTracker.showToast('Saved as a note.');
      };
      pick(0);
    });
  }
  return {open: open, parse: parse, facts: facts, compose: compose, DEFAULT: DEFAULT};
})();
