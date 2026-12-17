/* @ds-bundle: {"format":4,"namespace":"ChurchScreens","components":[{"name":"Logo"},{"name":"Icon"},{"name":"Button"},{"name":"Badge"},{"name":"Banner"},{"name":"Card"},{"name":"TextField"},{"name":"Select"},{"name":"Switch"},{"name":"Tabs"},{"name":"SegmentedControl"},{"name":"NavItem"},{"name":"StatCard"},{"name":"SlideCard"},{"name":"ScheduleBlock"},{"name":"Avatar"}]} */
(function () {
  /* React is looked up when a component renders, so the bundle can load before or after it. */
  function R() { return window.React; }
  function h() { var r = R(); return r.createElement.apply(r, arguments); }
  function useState(v) { return R().useState(v); }
  function useId() { var r = R(); if (r.useId) return r.useId(); var ref = r.useRef(null); if (!ref.current) ref.current = 'cs' + Math.random().toString(36).slice(2, 8); return ref.current; }
  function cx() { return Array.prototype.slice.call(arguments).filter(Boolean).join(' '); }
  function omit(o, keys) { var r = {}; for (var k in o) if (keys.indexOf(k) < 0) r[k] = o[k]; return r; }

  var PATHS = {
    dashboard: 'M4 4h7v9H4zM13 4h7v5h-7zM13 11h7v9h-7zM4 15h7v5H4z',
    slides: 'M4 4h16v16H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01',
    playlists: 'M4 6h12M4 12h12M4 18h8M17 15v6l4-3z',
    schedule: 'M4 5h16v16H4zM4 10h16M9 3v4M15 3v4',
    screens: 'M3 4h18v12H3zM8 20h8M12 16v4',
    media: 'M3 6h6l2 2h10v11H3z',
    settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
    plus: 'M12 5v14M5 12h14',
    clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
    search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
    check: 'M5 12l5 5 9-10',
    x: 'M6 6l12 12M18 6L6 18',
    'chevron-left': 'M15 6l-6 6 6 6',
    'chevron-right': 'M9 6l6 6-6 6',
    alert: 'M12 3l9 16H3zM12 10v4M12 17h.01',
    info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01',
    play: 'M8 5v14l11-7z',
    pause: 'M8 5v14M16 5v14',
    volume: 'M4 9h4l5-4v14l-5-4H4zM17 9a4 4 0 0 1 0 6M19.5 6.5a8 8 0 0 1 0 11',
    'volume-off': 'M4 9h4l5-4v14l-5-4H4zM17 9l5 6M22 9l-5 6',
    upload: 'M12 16V4M7 9l5-5 5 5M4 20h16',
    edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
    approve: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12l3 3 5-6'
  };

  function Icon(p) {
    var size = p.size || 18;
    var label = p.label;
    return h('svg', {
      className: cx('cs-icon', p.className), width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
      strokeWidth: p.strokeWidth || 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
      'aria-hidden': label ? undefined : 'true', role: label ? 'img' : undefined, 'aria-label': label
    }, h('path', { d: PATHS[p.name] || PATHS.info }));
  }

  function Logo(p) {
    var size = p.size || 32;
    var mark = h('svg', { width: size, height: size, viewBox: '0 0 64 64', 'aria-hidden': p.showWordmark === false ? undefined : 'true', role: p.showWordmark === false ? 'img' : undefined, 'aria-label': p.showWordmark === false ? 'ChurchScreens' : undefined },
      h('path', { className: 'mark-body', d: 'M10 60V30a22 22 0 0 1 44 0v30z' }),
      h('path', { className: 'mark-glow', d: 'M22 50V32a10 10 0 0 1 20 0v18z' }));
    if (p.showWordmark === false) return h('span', { className: 'cs-logo' }, mark);
    return h('span', { className: 'cs-logo' }, mark, h('span', { className: 'cs-logo-word', style: { fontSize: Math.round(size * 0.56) + 'px' } }, 'ChurchScreens'));
  }

  function Button(p) {
    var variant = p.variant || 'secondary';
    var rest = omit(p, ['variant', 'size', 'icon', 'iconOnly', 'className', 'children', 'href']);
    var cls = cx('cs-btn', 'cs-btn-' + variant, p.size === 'sm' && 'cs-btn-sm', p.iconOnly && 'cs-btn-icon', p.className);
    var kids = [p.icon ? h(Icon, { key: 'i', name: p.icon, size: p.size === 'sm' ? 16 : 18 }) : null, p.iconOnly ? null : p.children];
    if (p.href) return h('a', Object.assign({ className: cls, href: p.href }, rest), kids);
    return h('button', Object.assign({ type: 'button', className: cls }, rest), kids);
  }

  function Badge(p) {
    var tone = p.tone || 'neutral';
    return h('span', { className: cx('cs-badge', 'cs-badge-' + tone, p.className) }, p.dot ? h('span', { className: 'cs-badge-dot', 'aria-hidden': 'true' }) : null, p.children);
  }

  var BANNER_ICON = { pending: 'clock', live: 'check', offline: 'alert', info: 'info' };
  function Banner(p) {
    var tone = p.tone || 'info';
    return h('div', { role: tone === 'offline' ? 'alert' : 'status', className: cx('cs-banner', 'cs-banner-' + tone, p.className) },
      h(Icon, { name: BANNER_ICON[tone] || 'info', size: 20 }),
      h('div', { className: 'cs-banner-body' }, p.title ? h('span', { className: 'cs-banner-title' }, p.title) : null, p.children ? h('span', null, p.children) : null),
      p.action || null);
  }

  function Card(p) {
    var head = (p.title || p.action) ? h('div', { className: 'cs-card-head' }, p.title ? h('h2', { className: 'cs-card-title' }, p.title) : h('span'), p.action || null) : null;
    return h('section', { className: cx('cs-card', p.className), style: p.style }, head, p.flush ? p.children : h('div', { className: 'cs-card-body' }, p.children));
  }

  function TextField(p) {
    var id = useId();
    var rest = omit(p, ['label', 'hint', 'error', 'multiline', 'className']);
    var describedBy = (p.error || p.hint) ? id + '-d' : undefined;
    var control = h(p.multiline ? 'textarea' : 'input', Object.assign({ id: id, 'aria-invalid': p.error ? 'true' : undefined, 'aria-describedby': describedBy }, rest));
    return h('div', { className: cx('cs-field', p.error && 'cs-field-invalid', p.className) },
      h('label', { className: 'cs-field-label', htmlFor: id }, p.label), control,
      p.error ? h('span', { id: describedBy, className: 'cs-field-error' }, p.error) : p.hint ? h('span', { id: describedBy, className: 'cs-field-hint' }, p.hint) : null);
  }

  function Select(p) {
    var id = useId();
    var rest = omit(p, ['label', 'hint', 'options', 'className']);
    return h('div', { className: cx('cs-field', p.className) },
      h('label', { className: 'cs-field-label', htmlFor: id }, p.label),
      h('select', Object.assign({ id: id }, rest), (p.options || []).map(function (o) {
        var v = typeof o === 'string' ? o : o.value; var l = typeof o === 'string' ? o : o.label;
        return h('option', { key: v, value: v }, l);
      })),
      p.hint ? h('span', { className: 'cs-field-hint' }, p.hint) : null);
  }

  function Switch(p) {
    var controlled = p.checked !== undefined;
    var st = useState(!!p.defaultChecked); var on = controlled ? p.checked : st[0];
    function change(e) { if (!controlled) st[1](e.target.checked); if (p.onChange) p.onChange(e.target.checked); }
    return h('label', { className: cx('cs-switch', p.className) },
      h('input', { type: 'checkbox', role: 'switch', checked: on, onChange: change, disabled: p.disabled }),
      h('span', { className: 'cs-switch-track', 'aria-hidden': 'true' }, h('span', { className: 'cs-switch-thumb' })),
      h('span', { className: 'cs-switch-text' }, h('span', { style: { fontWeight: 600 } }, p.label), p.description ? h('span', { className: 'cs-switch-desc' }, p.description) : null));
  }

  function Tabs(p) {
    var items = p.items || [];
    var controlled = p.value !== undefined;
    var st = useState(items[0] && items[0].id); var cur = controlled ? p.value : st[0];
    return h('div', { role: 'tablist', 'aria-label': p.label, className: cx('cs-tabs', p.className) }, items.map(function (it) {
      var sel = it.id === cur;
      return h('button', { key: it.id, type: 'button', role: 'tab', 'aria-selected': sel ? 'true' : 'false', className: 'cs-tab', onClick: function () { if (!controlled) st[1](it.id); if (p.onChange) p.onChange(it.id); } },
        it.label, it.count != null ? h('span', { className: 'cs-tab-count', style: it.tone === 'pending' ? { background: 'var(--candle-soft)', color: 'var(--candle-ink)' } : null }, it.count) : null);
    }));
  }

  function SegmentedControl(p) {
    var opts = p.options || [];
    var controlled = p.value !== undefined;
    var st = useState(p.defaultValue || (opts[0] && (opts[0].value || opts[0]))); var cur = controlled ? p.value : st[0];
    return h('div', { role: 'group', 'aria-label': p.label, className: cx('cs-seg', p.className) }, opts.map(function (o) {
      var v = typeof o === 'string' ? o : o.value; var l = typeof o === 'string' ? o : o.label;
      return h('button', { key: v, type: 'button', className: 'cs-seg-opt', 'aria-pressed': v === cur ? 'true' : 'false', onClick: function () { if (!controlled) st[1](v); if (p.onChange) p.onChange(v); } }, l);
    }));
  }

  function NavItem(p) {
    return h('a', { href: p.href || '#', className: cx('cs-nav', p.className), 'aria-current': p.active ? 'page' : undefined },
      p.icon ? h(Icon, { name: p.icon }) : null, h('span', { className: 'cs-nav-label' }, p.label),
      p.count ? h('span', { className: 'cs-nav-count', 'aria-label': p.count + ' waiting' }, p.count) : null);
  }

  function StatCard(p) {
    return h('div', { className: cx('cs-stat', p.tone && 'cs-stat-' + p.tone, p.className) },
      h('span', { className: 'cs-stat-label' }, p.label), h('span', { className: 'cs-stat-value' }, p.value), p.note ? h('span', { className: 'cs-stat-note' }, p.note) : null);
  }

  var STATUS = { live: ['live', 'Live'], pending: ['pending', 'Pending approval'], editPending: ['pending', 'Edit pending'], draft: ['neutral', 'Draft'], archived: ['neutral', 'Archived'] };
  function SlideCard(p) {
    var statuses = p.statuses || ['live'];
    var art = p.image ? { backgroundImage: 'url(' + p.image + ')' } : { background: p.color || 'var(--pine)' };
    return h('article', { className: cx('cs-slide', p.className) },
      h('div', { className: 'cs-slide-art', style: art },
        p.kicker ? h('span', { className: 'cs-slide-kicker' }, p.kicker) : null,
        p.image ? null : h('span', { className: 'cs-slide-headline' }, p.title)),
      h('div', { className: 'cs-slide-body' },
        h('div', { className: 'cs-slide-badges' }, statuses.map(function (s) { var d = STATUS[s] || ['neutral', s]; return h(Badge, { key: s, tone: d[0] }, d[1]); })),
        h('span', { className: 'cs-slide-title' }, p.title),
        p.window ? h('span', { className: 'cs-slide-meta' }, h(Icon, { name: 'clock', size: 14 }), p.window) : null,
        p.playlists ? h('span', { className: 'cs-slide-sub' }, p.playlists) : null));
  }

  function ScheduleBlock(p) {
    return h('div', { className: cx('cs-block', 'cs-block-' + (p.tone || 'pine'), p.className), style: p.style },
      h('div', { className: 'cs-block-name' }, p.name), p.time ? h('div', { className: 'cs-block-time' }, p.time) : null);
  }

  function Avatar(p) {
    var size = p.size || 32;
    var initials = (p.name || '?').split(/\s+/).map(function (w) { return w[0]; }).slice(0, 2).join('').toUpperCase();
    return h('span', { className: cx('cs-avatar', p.className), style: { width: size, height: size, fontSize: Math.round(size * 0.42) }, role: 'img', 'aria-label': p.name }, initials);
  }

  var api = { Logo: Logo, Icon: Icon, Button: Button, Badge: Badge, Banner: Banner, Card: Card, TextField: TextField, Select: Select, Switch: Switch, Tabs: Tabs, SegmentedControl: SegmentedControl, NavItem: NavItem, StatCard: StatCard, SlideCard: SlideCard, ScheduleBlock: ScheduleBlock, Avatar: Avatar, iconNames: Object.keys(PATHS) };
  window.ChurchScreens = Object.assign(window.ChurchScreens || {}, api);
})();
