// CRM rules: branches, stages, cadence, goals, gap library and targets.
// Everything Jon may want to tune lives here. Values under Defaults can be
// overridden from the Settings window (saved in state.db.config).
window.CrmConfig = (function() {
  var Defaults = {
    dailyCap: 45,
    dailyMin: 35,   // the day's goal. New households are started until the day holds this many
    perGroup: 5,    // contacts shown per group in the Tasks view. 0 = all
    ownDomains: ['rbc.com'], // colleagues: never matched to a card in the Outlook import
    newPerDay: 4,
    goals: [10, 20, 30, 40],
    redSinceSuccess: 10,
    darkEver: 30,
    recheckDays: 7,
    clientsMin: 2,  // client calls a day. Topped up to this many with clients due within 2 weeks
    clientsMax: 4,
    clientMaxAttemptsPerDay: 2,
    csvMaxAgeDays: 7,
    lineWidth: 6,   // thickness of the lines from the root, in pixels
    lineFade: 30,   // how much thinner each next line is, in percent
    taskDueDays: 7,  // a new task is due this many days from today
    muted: false,
    blocks: [
      {key: 'morning', name: 'Morning', start: '08:30', end: '10:00'},
      {key: 'midday', name: 'Mid-day', start: '11:30', end: '13:00'},
      {key: 'evening', name: 'Evening', start: '15:00', end: '17:00'}
    ],
    // Alberta statutory and bank holidays. Edit in Settings.
    holidays: ['2027-01-01','2027-02-15','2027-03-26','2027-05-24','2027-07-01','2027-08-02',
               '2027-09-06','2027-09-30','2027-10-11','2027-11-11','2027-12-27','2027-12-28']
  };

  // A Sub-Tree is given a role with one label. Households take the role of
  // their nearest labelled ancestor.
  var Branches = [
    {key: 'prospecting', color: '#005daa', name: 'Prospecting', character: 'prospect', cadence: 'hard_contact'},
    {key: 'coi', color: '#0f766e', name: 'COI', character: 'coi', cadence: 'coi_quarterly'},
    {key: 'social', color: '#c2410c', name: 'Social', character: 'social', cadence: 'social'},
    {key: 'projects', color: '#7c3aed', name: 'Projects', character: 'project', cadence: 'none'}, // things to do, not people
    {key: 'community', color: '#15803d', name: 'Community Work', character: 'community', cadence: 'none'},
    {key: 'not_yet', color: '#64748b', name: 'Not Yet Prospects', character: 'not_yet', cadence: 'none'},
    {key: 'other', color: '#64748b', name: 'Other (no calls)', character: 'other', cadence: 'none'}
  ];

  // limit = days in stage before a household is flagged stuck (workdays if limitWork)
  var Stages = [
    {key: 'lead', name: 'Lead', branch: 'prospecting', rank: 1, limit: 21, counts: 'potential', cadence: 'hard_contact', goal: 'Book a call or coffee'},
    {key: 'early', name: 'Early', branch: 'prospecting', rank: 2, limit: 30, counts: 'potential', cadence: 'hard_contact', goal: 'Book Discovery with both partners'},
    {key: 'developing', name: 'Developing', branch: 'prospecting', rank: 3, limit: 60, counts: 'potential', cadence: 'hard_contact', goal: 'Book Discovery'},
    {key: 'discovery', name: 'Discovery', branch: 'prospecting', rank: 4, limit: 10, limitWork: true, counts: 'potential', cadence: 'hard_contact', goal: 'Book the Presentation'},
    {key: 'presentation', name: 'Presentation', branch: 'prospecting', rank: 5, limit: 14, counts: 'potential', cadence: 'hard_contact', goal: 'Get to signing'},
    {key: 'not_ready', name: 'Not Ready', branch: 'prospecting', rank: 0, counts: null, cadence: 'check_in', goal: 'Check in and stay in touch'},
    {key: 'won', name: 'Won Clients', branch: 'prospecting', rank: 0, counts: 'won', cadence: 'none', group: true},
    {key: 'onboarding', name: 'On-boarding', branch: 'prospecting', rank: 0, counts: 'won', cadence: 'none', under: 'won'},
    {key: 'transfers', name: 'Transfers', branch: 'prospecting', rank: 0, counts: 'won', cadence: 'none', under: 'won'},
    {key: 'client', name: 'Client', branch: 'prospecting', rank: 0, counts: 'won', cadence: 'none', under: 'won'},
    {key: 'nurture', name: 'Nurture', branch: 'prospecting', rank: 0, counts: 'won', cadence: 'none', under: 'won'},
    {key: 'dq', name: 'Disqualified', branch: 'prospecting', rank: 0, counts: null, cadence: 'none', group: true},
    {key: 'dq_assets', name: 'Assets', branch: 'prospecting', rank: 0, counts: null, cadence: 'none', under: 'dq'},
    {key: 'dq_interest', name: 'Interest', branch: 'prospecting', rank: 0, counts: null, cadence: 'none', under: 'dq'},
    {key: 'coi_identified', name: 'Identified', branch: 'coi', rank: 0, counts: null, cadence: 'coi_quarterly', goal: 'Get introduced'},
    {key: 'coi_met', name: 'Met', branch: 'coi', rank: 0, counts: null, cadence: 'coi_quarterly', goal: 'Find a way to work together'},
    {key: 'coi_active', name: 'Active', branch: 'coi', rank: 0, counts: null, cadence: 'coi_quarterly', goal: 'Keep referrals flowing both ways'},
    {key: 'coi_dormant', name: 'Dormant', branch: 'coi', rank: 0, counts: null, cadence: 'coi_quarterly', goal: 'Restart the conversation'}
  ];

  // pattern = attempts on each workday of a cycle.
  // noPhonePattern is used while a household has no phone number: three
  // messages a cycle asking for one, instead of nine calls.
  var Cadence = {
    hard_contact:  {name: 'Prospect ladder', pattern: [3,2,1,1,0,0,2], noPhonePattern: [1,0,0,1,0,0,1], rests: ['P7D','P1M','P3M']},
    coi_quarterly: {name: 'COI quarterly', every: 'P3M', pattern: [3,2,1,1,0,0,2], noPhonePattern: [1,0,0,1,0,0,1], retryAfter: 'P7D', retries: 1},
    social:        {name: 'Social', every: 'P3M', pattern: [1,1], retryAfter: 'P7D', retries: 1},
    check_in:      {name: 'Quarterly check-in', every: 'P3M', pattern: [1,1], retryAfter: 'P7D', retries: 1},
    none:          {name: 'No calls'}
  };
  // Block index used by each attempt of a day, by number of attempts that day.
  var BlocksByCount = {3: [0,1,2], 2: [0,2], 1: [1]};

  var Frequencies = [
    {key: 'P14D', name: 'Bi-weekly'}, {key: 'P1M', name: 'Monthly'}, {key: 'P3M', name: 'Quarterly'},
    {key: 'P6M', name: 'Twice a year'}, {key: 'P1Y', name: 'Annually'}
  ];
  // How often a Task card comes back once it is done
  var Repeats = [['','Once'],['P1D','Daily (workdays)'],['P7D','Weekly'],['P14D','Bi-weekly'],['P1M','Monthly'],['P3M','Quarterly'],['P6M','Twice a year'],['P1Y','Annually']];
  // Put in the Projects tree the first time. weekday: 1 = Monday
  var StarterProjects = [{title: 'Social media posts', repeat: 'P7D', weekday: 1}, {title: 'Mailing list email', repeat: 'P7D', weekday: 3}];
  var LegacyFreq = {monthly: 'P1M', quarterly: 'P3M', biannually: 'P6M', annually: 'P1Y'};
  var Segments = {'Top': 'P3M', 'A': 'P3M', 'B': 'P3M', 'C': 'P3M', 'D': 'P1Y'};

  var Channels = [['phone','Phone'],['text','Text'],['email','Email'],['linkedin','LinkedIn']];
  var NoteChannels = Channels.concat([['meeting','Meeting'],['in_person','In person']]);
  var MeetingTypes = [['meeting','Meeting'],['call','Call'],['coffee','Coffee'],['discovery','Discovery'],['presentation','Presentation'],
                      ['execution','Execution'],['review','Review'],['coi','COI'],['community','Community']];
  var HouseholdTypes = [['','Not set'],['couple','Couple'],['family','Family'],['individual','Individual'],['business_owner','Business owner'],
                        ['professional','Professional'],['foundation','Foundation'],['other','Other']];
  var LeadSources = [['','Not set'],['room_guest','Room guest'],['rsvp_no_show','RSVP no-show'],['linkedin_decline','LinkedIn decline'],
                     ['networking','Networking'],['client_referral','Client referral'],['coi_referral','COI referral'],['other','Other']];

  // Cumulative targets by quarter
  var Targets = {
    2027: [
      {leads: 100, reads: 20, clients: 12, fees: 102000, aum: 9000000},
      {leads: 200, reads: 40, clients: 24, fees: 204000, aum: 17000000},
      {leads: 300, reads: 60, clients: 36, fees: 306000, aum: 26000000},
      {leads: 400, reads: 80, clients: 48, fees: 408000, aum: 35000000}
    ]
  };

  var Gaps = [
    {"code": "W1-1", "priority": "amber", "name": "No full picture", "signal": "\"We'd have to look.\" Accounts at 3+ institutions", "solved": "Execute: one-page net worth"},
    {"code": "W1-2", "priority": "amber", "name": "Unused tax room", "signal": "RRSP, TFSA or FHSA room on the NOAs; no spousal RRSP despite unequal incomes", "solved": "Execute"},
    {"code": "W1-3", "priority": "amber", "name": "No retirement paycheque", "signal": "\"Not sure when we can stop.\"", "solved": "Execute: retirement income plan"},
    {"code": "W1-4", "priority": "amber", "name": "Concentration", "signal": "Employer stock or RSUs, one sector, one property", "solved": "Execute: tax-aware diversification"},
    {"code": "W1-5", "priority": "green", "name": "Idle cash", "signal": "Large chequing or savings balances beyond what they need on hand", "solved": "Execute: liquidity line in the IPS"},
    {"code": "W1-6", "priority": "amber", "name": "Debt structure", "signal": "Non-deductible debt beside investments; renewal coming", "solved": "Protect: specialist"},
    {"code": "W2-1", "priority": "amber", "name": "Rules not understood", "signal": "Can't explain their pension, LIRA or holdco", "solved": "Execute: structure explainer"},
    {"code": "W2-2", "priority": "amber", "name": "Corporation not integrated", "signal": "Retained earnings in cash, or no corporate IPS", "solved": "Execute + their accountant"},
    {"code": "W2-3", "priority": "amber", "name": "Pension decision pending", "signal": "DB pension vs commuted value; default DC funds", "solved": "Execute: decision analysis"},
    {"code": "W2-4", "priority": "amber", "name": "Inheritance or trust terms unknown", "signal": "\"Something's coming from my parents.\"", "solved": "Protect: lawyer or trustee"},
    {"code": "W2-5", "priority": "amber", "name": "Insurance with no stated purpose", "signal": "Permanent or corporate-owned policy nobody can explain", "solved": "Protect: insurance specialist"},
    {"code": "W2-6", "priority": "red", "name": "Liquidity event ahead", "signal": "Business sale, buyout or large bonus with no plan for the proceeds", "solved": "Execute: proceeds roadmap"},
    {"code": "W3-1", "priority": "red", "name": "Wills missing or out of date", "signal": "\"Since before we were together,\" or none", "solved": "Protect: estate lawyer"},
    {"code": "W3-2", "priority": "red", "name": "No incapacity plan", "signal": "No powers of attorney for property and personal care", "solved": "Protect: estate lawyer"},
    {"code": "W3-3", "priority": "red", "name": "Beneficiaries stale or missing", "signal": "Can't say who's named on RRSP, TFSA, pension or insurance", "solved": "Execute: designation review"},
    {"code": "W3-4", "priority": "red", "name": "Survivor exposed", "signal": "Depends on one income or pension; thin life or disability cover", "solved": "Protect: insurance"},
    {"code": "W3-5", "priority": "amber", "name": "Aging parents unplanned", "signal": "Support or inheritance expected, no conversation yet", "solved": "Sustain: family conversation"},
    {"code": "W3-6", "priority": "green", "name": "Family intentions with no vehicle", "signal": "Want to help nieces, nephews or kids; no RESP, gift or trust plan", "solved": "Execute"},
    {"code": "W3-7", "priority": "amber", "name": "Shared property with no agreement", "signal": "Cabin or rental co-owned with siblings", "solved": "Protect: lawyer"},
    {"code": "W4-1", "priority": "green", "name": "Reactive giving", "signal": "\"We give when asked.\"", "solved": "Sustain: giving plan"},
    {"code": "W4-2", "priority": "amber", "name": "Tax-inefficient giving", "signal": "Giving cash while holding appreciated securities; no DAF", "solved": "Execute"},
    {"code": "W4-3", "priority": "amber", "name": "Legacy intent not documented", "signal": "\"We'd leave something to charity,\" but not in the will", "solved": "Protect: estate lawyer"},
    {"code": "W4-4", "priority": "amber", "name": "Foundation without policy", "signal": "No IPS, spending policy or disbursement-quota planning", "solved": "Execute: IPS"},
    {"code": "C-F1", "priority": "red", "name": "Financial: One partner runs everything", "signal": "Only one partner answers money questions", "solved": ""},
    {"code": "C-F2", "priority": "amber", "name": "Financial: No shared cash-flow view", "signal": "Separate finances, no joint picture", "solved": ""},
    {"code": "C-F3", "priority": "green", "name": "Financial: Tax not understood", "signal": "Can't name their marginal rate or how the RRSP refund works", "solved": ""},
    {"code": "C-W1", "priority": "amber", "name": "Wealth: Can't explain what they own", "signal": "Corporation, pension or trust treated as a black box", "solved": ""},
    {"code": "C-W2", "priority": "amber", "name": "Wealth: No coordinated team", "signal": "Accountant, lawyer and advisor have never spoken", "solved": ""},
    {"code": "C-W3", "priority": "green", "name": "Wealth: Wealth identity strain", "signal": "Family requests, discomfort with wealth, unclear relationship agreements", "solved": ""},
    {"code": "C-G1", "priority": "amber", "name": "Governance: No way to decide together", "signal": "Big decisions cause friction, or one partner decides", "solved": ""},
    {"code": "C-G2", "priority": "green", "name": "Governance: No regular money meeting", "signal": "\"We talk when something comes up.\"", "solved": ""},
    {"code": "C-G3", "priority": "amber", "name": "Governance: Joint ownership without governance", "signal": "Co-owned business or property, no agreement", "solved": ""},
    {"code": "C-B1", "priority": "amber", "name": "Business: Assets not productive", "signal": "Business or rental with no clear return", "solved": ""},
    {"code": "C-B2", "priority": "red", "name": "Business: No exit or succession plan", "signal": "Owner can't name a timeline", "solved": ""},
    {"code": "C-B3", "priority": "amber", "name": "Business: Partner shut out of the business", "signal": "The other partner couldn't run or sell it", "solved": ""},
    {"code": "C-P1", "priority": "green", "name": "Philanthropic: No giving mission", "signal": "Can't name what they want their giving to change", "solved": ""},
    {"code": "C-P2", "priority": "green", "name": "Philanthropic: Vehicles unknown", "signal": "Never heard of a DAF or gifting securities in kind", "solved": ""},
    {"code": "X-1", "priority": "red", "name": "Accounts in one name (W1) · One partner carries Financial (C-F1)", "signal": "The surviving or caregiving partner inherits a mystery", "solved": ""},
    {"code": "X-2", "priority": "red", "name": "Joint or shared assets (W3) · Governance (C-G1, C-G3)", "signal": "The plan breaks at the first disagreement or incapacity", "solved": ""},
    {"code": "X-3", "priority": "red", "name": "A liquidity event (W2-6) · Business, in both partners (C-B3)", "signal": "A large sum arrives and only one of them is ready", "solved": ""},
    {"code": "X-4", "priority": "amber", "name": "Corporation or holdco (W2-2) · Wealth (C-W1)", "signal": "Corporate money drifts with no policy", "solved": ""},
    {"code": "X-5", "priority": "amber", "name": "An inheritance coming (W2-4) · Wealth (C-W1, C-W3)", "signal": "Money arrives before the couple has a plan", "solved": ""},
    {"code": "X-6", "priority": "amber", "name": "Giving intent (W4) · Philanthropic (C-P1, C-P2)", "signal": "Giving stays reactive and tax-costly", "solved": ""}
  ];

  return {
    Defaults: Defaults, Branches: Branches, Stages: Stages, Cadence: Cadence, BlocksByCount: BlocksByCount,
    Frequencies: Frequencies, Repeats: Repeats, StarterProjects: StarterProjects, LegacyFreq: LegacyFreq, Segments: Segments, Channels: Channels, NoteChannels: NoteChannels,
    MeetingTypes: MeetingTypes, HouseholdTypes: HouseholdTypes, LeadSources: LeadSources, Targets: Targets, Gaps: Gaps
  };
})();
