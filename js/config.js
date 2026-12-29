// Configuration and Constants
window.AppConfig = {
  // RBC-themed color palette for nodes
  Palette: ['#003168','#005daa','#0073cc','#10b981','#f59e0b','#8b5cf6','#ef4444','#38bdf8','#60a5fa','#3b82f6','#34d399','#fbbf24','#a78bfa','#f87171','#93c5fd','#86efac'],

  // Default frame colour of a new card
  TemplateDefaultsColor: {
    'Household':'#003168',
    'Task':'#f59e0b',
    'Note':'#38bdf8',
    'Gaps':'#ef4444',
    'Meeting':'#8b5cf6',
    'Sub-Tree':'#0073cc'
  },

  // Colour of the type chip on each card
  TemplateChipColors: {
    'Household':'#003168',
    'Task':'#f59e0b',
    'Note':'#06b6d4',
    'Gaps':'#ef4444',
    'Meeting':'#8b5cf6',
    'Sub-Tree':'#6366f1'
  },

  // Default directory hint for folder-backed persistence (see js/file-persistence.js)
  CrmFolderHint: 'C:\\Users\\591556352\\Local\\CRM\\actual_database',

  // Record fields of each card type, and what its card shows on the map
  Templates: {
    'Household': {
      // The first person's details, plus everything about the household that
      // has no control of its own. More people live in node.people.
      fields: {
        'First Name':'',
        'Last Name':'',
        'Email':'',
        'Cell Number':'',
        'Phone':'',
        'LinkedIn':'',
        'AUM':'',
        'Birthday':'',
        'Occupation':'',
        'Employer':'',
        'Lead Source':'',
        'Risk':'Moderate',
        'Business Type':'',
        'Last Contact':'',
        'Next Contact':'',
        'Next Meeting':'',
        'Salesforce':'',
        'Tags':''
      },
      show: function(n) {
        var U = window.Utils, CRM = window.CRM, esc = U.esc, info = [], ps = CRM.people(n);
        ps.forEach(function(p) {
          var who = ps.length > 1 && p.first ? '<span class="muted">' + esc(p.first) + '</span> ' : '';
          if(p.email) info.push('<div>' + who + U.emailLink(p.email) + '</div>');
          if(p.cell || p.phone) info.push('<div>' + who + U.phoneLink(p.cell || p.phone) + '</div>');
        });
        return '<strong>' + esc(CRM.displayName(n)) + '</strong>' + (info.length ? '<div class="contact-info">' + info.join('') + '</div>' : '');
      }
    },
    'Task': {
      fields: {'Tags':''}
    },
    'Note': {
      fields: {'Tags':''},
      show: function(n) {
        var esc = window.Utils.esc, t = n.notes || '';
        return '<strong>' + esc(n.title) + '</strong>' + (t && t !== n.title ? '<div class="card-text">' + esc(t.slice(0, 280)) + (t.length > 280 ? '…' : '') + '</div>' : '');
      }
    },
    'Gaps': {
      fields: {'Tags':''},
      show: function(n) {
        var esc = window.Utils.esc, h = window.NodeOps.findParentContact(n.id), list = h ? window.CRM.gapsOf(h) : [];
        return '<strong>Gaps</strong><div class="card-text">' + (list.map(function(g) { return '<div class="gap ' + g.priority + '"><b>' + g.code + '</b> ' + esc(g.name) + '</div>'; }).join('') || 'None selected') + '</div>';
      }
    },
    'Meeting': {
      fields: {'Tags':''},
      show: function(n) {
        var F = window.CardForms, type = F.typeName(n.mtype);
        return '<strong>' + window.Utils.esc(n.title || type) + '</strong><div class="card-text">' + (n.title && n.title !== type ? window.Utils.esc(type) + ' · ' : '') + F.when(n.start) + (n.location ? ' · ' + window.Utils.esc(n.location) : '') + '</div>';
      }
    },
    'Sub-Tree': {
      fields: {'Tags':''},
      show: function(n, depth) {
        var esc = window.Utils.esc, t = window.CRM.totals(n), money = function(x) { return '$' + Math.round(x).toLocaleString('en-CA'); };
        return '<strong style="font-size:' + Math.max(15, 26 - depth * 4) + 'px;display:block;line-height:1.1">' + esc(n.title) + '</strong>' +
          (n.notes ? '<div class="card-text">' + esc(n.notes) + '</div>' : '') +
          (t.potential ? '<div class="aum-line">Potential AUM: ' + money(t.potential) + (t.large ? ' (large: ' + money(t.large) + ')' : '') + '</div>' : '') +
          (t.won ? '<div class="aum-line won">Won Clients AUM: ' + money(t.won) + '</div>' : '');
      }
    }
  }
};
