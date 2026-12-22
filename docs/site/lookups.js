/* Tap-to-open boxes in the Scripture text.

   Names and terms in the chapter get a faint dotted underline. Tapping one opens
   a card from the bottom of the screen:
     Person      who they are and how they fit the story, family, where to read more
     Place       where it is and why it matters, with a link to Maps
     Group       Pharisees, Samaritans, tax collectors, centurions...
     Money & measures, customs
     Feast       Passover, Booths, Sabbath...
     OT quote    a small "OT" mark after a verse that quotes the Old Testament;
                 the card shows the passage it quotes and links to it

   Data: docs/bible/LOOK/<page>.json, built by build_lookups.py. Which person or
   place a name means is decided per verse (Theographic Bible Metadata, CC BY-SA
   4.0), so "Mary" in Luke 10 opens Mary of Bethany. The write-ups are written
   with AI help, like the Deep Dives.

   Works in the English translations (ESV, BSB, KJV, ASV, NET, WEB). Runs after
   study.js has tagged each verse with data-v, and again when the ESV arrives or
   continuous listening swaps in the next chapter. A tap on a name opens its card
   instead of the verse sheet; a tap anywhere else in the verse still selects it.

   Kept identical in both repositories; colors come from the CSS custom properties. */
(function () {
    'use strict';

    var BASE = 'bible/LOOK/';
    var ENGLISH = { ESV: 1, BSB: 1, KJV: 1, ASV: 1, NET: 1, WEB: 1 };
    var KIND = { p: 'Person', l: 'Place', g: 'Group or title', m: 'Money, measures & customs', f: 'Feast or holy day', q: 'Old Testament quote' };
    var GAP = 4;                // link the same name or term at most once every few verses, so Paul in Acts is not underlined in every verse
    var OFF_KEY = 'lookupsOff';

    function el(tag, cls, kids) {
        var n = document.createElement(tag);
        if (cls) n.className = cls;
        (kids == null ? [] : [].concat(kids)).forEach(function (c) {
            if (c == null || c === false) return;
            n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
        });
        return n;
    }
    function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
    function off() { try { return localStorage.getItem(OFF_KEY) === '1'; } catch (e) { return false; } }

    var container = document.querySelector('.scripture-container');
    if (!container) return;
    function currentPage() {
        var block = container.querySelector('.translation-block[data-passage]');
        var p = block && block.getAttribute('data-passage');      // "John 3", "1 Corinthians 13"
        if (p) {
            var m = /^(.*) (\d+)$/.exec(p);
            if (m) return m[1].toLowerCase().replace(/\s+/g, '') + m[2];
        }
        return (location.pathname.split('/').pop() || '').replace(/\.html$/, '');
    }

    /* ---------- styles ---------- */

    var STYLE = ''
        // One color per kind, so a reader learns what a tap will open: people blue, places green, everything else gold.
        // These are kind accents (like the per-translation colors), the same on both sites.
        + ':root{--lk-p:#2f6fb0;--lk-l:#2e8b57;--lk-t:#c08a1e}'
        + '@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){--lk-p:#7fb2e8;--lk-l:#6fcf97;--lk-t:#e6c477}}'
        + ':root[data-theme="dark"]{--lk-p:#7fb2e8;--lk-l:#6fcf97;--lk-t:#e6c477}'
        + '.lk{--lk-c:var(--lk-t);cursor:pointer;text-decoration:underline;text-decoration-style:dotted;text-decoration-color:var(--lk-c);text-decoration-thickness:2.5px;text-underline-offset:4px;text-decoration-skip-ink:none;border-radius:3px}'
        + '.lk-p{--lk-c:var(--lk-p)}.lk-l{--lk-c:var(--lk-l)}'
        + '.lk:active{background:color-mix(in srgb,var(--lk-c) 18%,transparent)}'
        + '.lk-dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px;vertical-align:0}'
        + '.lk-legend{display:flex;flex-wrap:wrap;gap:4px 14px;align-items:center;max-width:900px;margin:0 auto 10px;padding:0 4px;font:500 .75rem/1.4 "Inter",-apple-system,sans-serif;color:var(--text-faint)}'
        + '.lk-legend b{font-weight:700;letter-spacing:.08em;text-transform:uppercase;font-size:.68rem}'
        + '.lk:hover,.lk:focus-visible{background:var(--bg-tint);outline:none}'
        + '.lk-q{display:inline-block;vertical-align:super;font:600 .58em/1 "Inter",-apple-system,sans-serif;letter-spacing:.04em;color:var(--accent-link);border:1px solid var(--border-light);background:var(--bg-card,#fff);border-radius:5px;padding:2px 4px;margin:0 2px;cursor:pointer}'
        + '.lk-q:focus-visible{outline:2px solid var(--accent-link);outline-offset:1px}'
        + '.lk-off .lk{text-decoration:none;cursor:inherit}.lk-off .lk-q{display:none}'
        + '.lk-veil{position:fixed;inset:0;z-index:9500;background:rgba(0,0,0,.28);display:flex;align-items:flex-end;justify-content:center}'
        + '.lk-panel{background:var(--bg-card,#fff);color:var(--ink-deep);width:100%;max-width:560px;max-height:80vh;max-height:80dvh;display:flex;flex-direction:column;border-radius:14px 14px 0 0;box-shadow:0 -6px 24px rgba(0,0,0,.18);font-family:"Inter",-apple-system,sans-serif;animation:lk-up .18s ease-out}'
        + '@keyframes lk-up{from{transform:translateY(24px);opacity:.6}to{transform:none;opacity:1}}'
        + '@media (prefers-reduced-motion:reduce){.lk-panel{animation:none}}'
        + '.lk-head{display:flex;align-items:flex-start;gap:8px;padding:12px 12px 10px 16px;border-bottom:1px solid var(--rule-soft)}'
        + '.lk-head h2{flex:1;margin:0;font-size:1.05rem;font-weight:700;font-family:inherit;color:var(--ink-deep);line-height:1.3}'
        + '.lk-head h2 small{display:block;font-weight:700;font-size:.66rem;letter-spacing:.08em;text-transform:uppercase;color:var(--text-faint);margin-bottom:2px}'
        + '.lk-btn{font:inherit;font-size:.85rem;font-weight:600;background:var(--bg-tint);color:var(--ink-deep);border:1px solid var(--border-light);border-radius:8px;padding:5px 10px;cursor:pointer;flex:0 0 auto}'
        + '.lk-btn:focus-visible,.lk-links a:focus-visible,.lk-fam button:focus-visible{outline:2px solid var(--accent-link);outline-offset:2px}'
        + '.lk-body{overflow-y:auto;-webkit-overflow-scrolling:touch;padding:12px 16px calc(18px + env(safe-area-inset-bottom))}'
        + '.lk-bio{font-size:.95rem;line-height:1.6;color:var(--text-body);margin:0 0 10px}'
        + '.lk-x{font-size:.85rem;color:var(--text-secondary);background:var(--bg-tint);border-radius:8px;padding:8px 10px;margin:0 0 10px}'
        + '.lk-sec{font-size:.68rem;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--text-faint);margin:14px 0 6px}'
        + '.lk-fam{display:flex;flex-wrap:wrap;gap:6px}'
        + '.lk-fam span,.lk-fam button{font:inherit;font-size:.82rem;border-radius:999px;padding:4px 10px;border:1px solid var(--border-light);background:var(--bg-card,#fff);color:var(--ink-deep)}'
        + '.lk-fam button{cursor:pointer;color:var(--accent-link)}'
        + '.lk-fam i{font-style:normal;color:var(--text-faint);margin-right:4px}'
        + '.lk-links{display:flex;flex-wrap:wrap;gap:6px}'
        + '.lk-links a{font-size:.82rem;padding:4px 9px;border-radius:6px;background:var(--bg-tint);color:var(--ink-deep);text-decoration:none}'
        + '.lk-links a.here{background:var(--accent-link);color:var(--on-accent)}'
        + '.lk-links a.lk-study{background:transparent;border:1px solid var(--accent-link);color:var(--accent-link);font-weight:600}'
        + '.lk-quote{border-left:3px solid var(--accent-link);padding:2px 0 2px 12px;margin:6px 0 4px;font-family:Georgia,"Times New Roman",serif;font-size:1rem;line-height:1.6;color:var(--text-body)}'
        + '.lk-quote-ref{font-size:.85rem;font-weight:700;margin:12px 0 0;color:var(--ink-deep)}'
        + '.lk-quote-ref a{color:var(--accent-link);font-weight:600;margin-left:6px;font-size:.8rem}'
        + '.lk-meta{font-size:.8rem;color:var(--text-muted);margin:6px 0 0}'
        + '.lk-credit{font-size:.7rem;line-height:1.5;color:var(--text-faint);margin:18px 0 0}'
        + '.lk-credit a{color:inherit}'
        + '.lk-toggle{display:block;margin:10px 0 0;font:inherit;font-size:.78rem;background:none;border:0;padding:0;color:var(--text-faint);text-decoration:underline;cursor:pointer}';

    function injectStyle() {
        if (document.getElementById('lk-style')) return;
        var s = document.createElement('style');
        s.id = 'lk-style'; s.textContent = STYLE;
        document.head.appendChild(s);
    }

    /* ---------- data ---------- */

    var data = null, dataPage = null, loading = null;
    function load(page) {
        if (dataPage === page && (data || loading)) return loading || Promise.resolve(data);
        dataPage = page; data = null;
        loading = fetch(BASE + page + '.json').then(function (r) { return r.ok ? r.json() : null; })
            .catch(function () { return null; })
            .then(function (d) { if (dataPage === page) { data = d; loading = null; } return d; });
        return loading;
    }

    /* ---------- marking the text ---------- */

    var SKIP_SEL = '.verse-num,.chapter-num,sup,.footnote,a,h1,h2,h3,h4,.lk,.lk-q,.bs-bm,.og-kv';
    function verseNodes(block) {
        // [verse, [text nodes]] in reading order
        var by = {}, order = [];
        block.querySelectorAll('[data-v]').forEach(function (holder) {
            var v = holder.getAttribute('data-v');
            var walker = document.createTreeWalker(holder, NodeFilter.SHOW_TEXT, {
                acceptNode: function (n) {
                    var p = n.parentElement;
                    if (!p || (p.closest && p.closest(SKIP_SEL))) return NodeFilter.FILTER_REJECT;
                    return /\S/.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
                }
            });
            var n;
            if (!by[v]) { by[v] = []; order.push(v); }
            while ((n = walker.nextNode())) by[v].push(n);
        });
        return order.map(function (v) { return [v, by[v]]; });
    }

    var reCache = {};
    function regexFor(forms, caseSensitive) {
        var key = (caseSensitive ? 'c' : 'i') + forms.join('|');
        if (!reCache[key]) {
            var alts = forms.slice().sort(function (a, b) { return b.length - a.length; }).map(function (f) {
                return esc(f).replace(/['’]/g, "['’]");
            }).join('|');
            reCache[key] = new RegExp('(^|[^A-Za-z0-9_\'’-])(' + alts + ')(?![A-Za-z0-9_-])', caseSensitive ? 'g' : 'gi');
        }
        return reCache[key];
    }

    function findAll(text, items) {
        // every match of every item: {start, end, item}
        var hits = [];
        items.forEach(function (it) {
            var re = regexFor(it.forms, it.cs), m;
            re.lastIndex = 0;
            while ((m = re.exec(text))) {
                var s = m.index + m[1].length;
                hits.push({ start: s, end: s + m[2].length, item: it });
                if (re.lastIndex === m.index) re.lastIndex++;
            }
        });
        // earliest first, longest first at the same spot
        hits.sort(function (a, b) { return a.start - b.start || (b.end - b.start) - (a.end - a.start); });
        return hits;
    }

    function wrap(node, start, end, key) {
        var mid = node.splitText(start);
        mid.splitText(end - start);
        var k = key.charAt(0);
        var span = el('span', 'lk lk-' + (k === 'p' || k === 'l' ? k : 't'));
        span.setAttribute('data-lk', key);
        span.setAttribute('role', 'button');
        span.setAttribute('tabindex', '0');
        mid.parentNode.insertBefore(span, mid);
        span.appendChild(mid);
        return span;
    }

    function markBlock(block, d) {
        if (block.getAttribute('data-lk-done') === dataPage) return;
        var tr = block.getAttribute('data-translation');
        if (!ENGLISH[tr]) return;
        if (tr === 'ESV' && !block.getAttribute('data-bs-tagged')) return;   // ESV not here yet, or not yet tagged
        var verses = verseNodes(block);
        if (!verses.length) return;
        block.setAttribute('data-lk-done', dataPage);

        var terms = (d.t || []).map(function (t) { return { kind: t[0], id: t[1], forms: t[2], cs: t[3], key: t[0] + ':' + t[1] }; });
        var last = {};
        verses.forEach(function (pair) {
            var v = pair[0], nodes = pair[1];
            var items = (d.v[v] || []).map(function (r) { return { kind: r[0], id: r[1], forms: r[2], cs: true, key: r[0] + ':' + r[1] }; });
            var vn = parseInt(v, 10);
            items = items.filter(function (t) { return !(last[t.key] > vn - GAP); });
            terms.forEach(function (t) { if (!(last[t.key] > vn - GAP)) items.push(t); });
            if (items.length) {
                var used = {};
                nodes.forEach(function (node) {
                    var text = node.nodeValue, hits = findAll(text, items), cut = 0, keep = [];
                    hits.forEach(function (h) {
                        if (h.start < cut || used[h.item.key]) return;
                        used[h.item.key] = 1; keep.push(h); cut = h.end;
                    });
                    // wrap from the end so earlier offsets stay valid
                    for (var i = keep.length - 1; i >= 0; i--) wrap(node, keep[i].start, keep[i].end, keep[i].item.key);
                });
                Object.keys(used).forEach(function (k) { last[k] = vn; });
            }
            if (d.q && d.q[v] && nodes.length) {
                var lastNode = nodes[nodes.length - 1];
                var b = el('button', 'lk-q', 'OT');
                b.type = 'button';
                b.setAttribute('data-lk-q', v);
                b.setAttribute('aria-label', 'Old Testament quote: ' + d.q[v].map(function (q) { return q[2]; }).join(', '));
                lastNode.parentNode.insertBefore(b, lastNode.nextSibling);
            }
        });
    }

    // A one-line key above the Scripture: what the colored underlines mean.
    function legend() {
        var have = document.querySelector('.lk-legend');
        if (have) { if (have.nextElementSibling !== container) container.parentNode.insertBefore(have, container); return; }
        var dot = function (c) { var d = el('span', 'lk-dot'); d.style.background = 'var(' + c + ')'; return d; };
        var row = el('div', 'lk-legend', [el('b', null, 'Tap to learn more'),
            el('span', null, [dot('--lk-p'), 'People']), el('span', null, [dot('--lk-l'), 'Places']),
            el('span', null, [dot('--lk-t'), 'Terms & customs'])]);
        container.parentNode.insertBefore(row, container);
    }

    function markAll() {
        if (!data) return;
        injectStyle();
        if (!off()) legend();
        container.classList.toggle('lk-off', off());
        container.querySelectorAll('.translation-block').forEach(function (b) { markBlock(b, data); });
    }

    var timer = null;
    function soon() { clearTimeout(timer); timer = setTimeout(markAll, 60); }

    function start() {
        var page = currentPage();
        load(page).then(function (d) { if (d) soon(); });
    }

    // The ESV and other blocks arrive later; study.js tags them, then we mark them.
    new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) {
            var t = muts[i].target;
            if (muts[i].type === 'attributes' || (t.closest && !t.closest('.lk'))) { soon(); return; }
        }
    }).observe(container, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-bs-tagged'] });
    window.addEventListener('bible-chapter', function () { start(); });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();

    /* ---------- the card ---------- */

    var veil = null, panel = null, stack = [], lastFocus = null;

    function close() {
        if (!veil) return;
        veil.remove(); veil = null; panel = null; stack = [];
        document.removeEventListener('keydown', onKey, true);
        if (lastFocus && lastFocus.focus) try { lastFocus.focus({ preventScroll: true }); } catch (e) {}
    }
    function onKey(e) {
        if (e.key === 'Escape') { e.preventDefault(); if (stack.length > 1) { stack.pop(); render(); } else close(); }
    }

    function open(view) {
        injectStyle();
        if (!veil) {
            lastFocus = document.activeElement;
            veil = el('div', 'lk-veil');
            veil.addEventListener('click', function (e) { if (e.target === veil) close(); });
            panel = el('div', 'lk-panel');
            panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true');
            veil.appendChild(panel);
            document.body.appendChild(veil);
            document.addEventListener('keydown', onKey, true);
        }
        stack.push(view);
        render();
    }

    function verseLink(label, page, v) {
        var a = el('a', null, label);
        a.href = page + '.html#v' + v;
        if (page === currentPage()) {
            a.className = 'here';
            a.addEventListener('click', function (e) {
                e.preventDefault(); close();
                var block = container.querySelector('.translation-block.active');
                var t = block && block.querySelector('[data-v="' + v + '"]');
                if (t) t.scrollIntoView({ behavior: 'smooth', block: 'center' });
            });
        }
        return a;
    }

    // "Study more": the site's own topical pages that cover this person, term or prophecy.
    function studyMore(links, into, heading) {
        if (!links || !links.length) return;
        if (heading !== false) into.appendChild(el('p', 'lk-sec', 'Study more on this site'));
        var row = el('div', 'lk-links');
        links.forEach(function (l) {
            var a = el('a', 'lk-study', l[0] + ' ›');
            a.href = l[1];
            row.appendChild(a);
        });
        into.appendChild(row);
    }

    function render() {
        var key = stack[stack.length - 1];
        var kind = key.charAt(0), e = data && data.e[key];
        var head = el('div', 'lk-head');
        if (stack.length > 1) {
            var back = el('button', 'lk-btn', '‹ Back');
            back.type = 'button';
            back.addEventListener('click', function () { stack.pop(); render(); });
            head.appendChild(back);
        }
        var body = el('div', 'lk-body');
        var title;

        if (kind === 'Q') {                       // Old Testament quote: key is "Q<verse>"
            var v = key.slice(1), list = (data.q && data.q[v]) || [];
            title = 'Verse ' + v + ' quotes ' + list.map(function (q) { return q[2]; }).join(' and ');
            list.forEach(function (q) {
                var ref = el('p', 'lk-quote-ref', q[2]);
                var a = el('a', null, 'Read in context ›');
                a.href = q[0] + '.html#v' + q[1];
                ref.appendChild(a);
                body.append(ref, el('blockquote', 'lk-quote', q[3]));
                if (q[4]) studyMore(q[4], body, false);
            });
            body.appendChild(el('p', 'lk-meta', 'New Testament writers often quote from memory or from the Greek translation of the Old Testament, so the wording can differ.'));
            body.appendChild(el('p', 'lk-credit', 'Old Testament text: Berean Standard Bible (public domain).'));
            kind = 'q';
        } else if (e) {
            title = e.n;
            body.appendChild(el('p', 'lk-bio', e.b));
            if (e.x) body.appendChild(el('p', 'lk-x', e.x));
            if (kind === 'p') {
                if (e.f && e.f.length) {
                    body.appendChild(el('p', 'lk-sec', 'Family'));
                    var fam = el('div', 'lk-fam');
                    e.f.forEach(function (f) {
                        var known = f[2] && data.e['p:' + f[2]];
                        if (known) {
                            var b = el('button', null, [el('i', null, f[0]), f[1]]);
                            b.type = 'button';
                            b.addEventListener('click', function () { open('p:' + f[2]); });
                            fam.appendChild(b);
                        } else fam.appendChild(el('span', null, [el('i', null, f[0]), f[1]]));
                    });
                    body.appendChild(fam);
                }
                if (e.r && e.r.length) {
                    body.appendChild(el('p', 'lk-sec', 'Where to read more'));
                    var links = el('div', 'lk-links');
                    e.r.forEach(function (r) { links.appendChild(verseLink(r[0], r[1], r[2])); });
                    body.appendChild(links);
                }
                if (e.c > 1) body.appendChild(el('p', 'lk-meta', 'Named in ' + e.c + ' verses of the Bible.'));
            }
            if (kind === 'l') {
                if (e.m) body.appendChild(el('p', 'lk-meta', 'Today: ' + e.m));
                var row = el('div', 'lk-links');
                row.style.marginTop = '10px';
                if (e.ll) {
                    var map = el('a', null, 'Open in Maps ›');
                    map.href = 'https://maps.apple.com/?ll=' + e.ll[0] + ',' + e.ll[1] + '&q=' + encodeURIComponent(e.n) + '&t=k&z=10';
                    map.target = '_blank'; map.rel = 'noopener';
                    row.appendChild(map);
                }
                if (document.querySelector('.study-tab[data-tab="mapgeo"]') && typeof window.switchTab === 'function') {
                    var mg = el('a', null, 'Chapter map ›');
                    mg.href = '#mapgeo';
                    mg.addEventListener('click', function (ev) {
                        ev.preventDefault(); close();
                        window.switchTab('mapgeo');
                        var tabs = document.querySelector('.study-tabs');
                        if (tabs) tabs.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    });
                    row.appendChild(mg);
                }
                if (row.childNodes.length) body.appendChild(row);
            }
            studyMore(e.s, body);
            var credit = el('p', 'lk-credit', 'Written with AI help. ');
            if (kind === 'p' || kind === 'l') {
                credit.appendChild(document.createTextNode('Who and where each name refers to: '));
                var tg = el('a', null, 'Theographic Bible Metadata');
                tg.href = 'https://theographic.com'; tg.target = '_blank'; tg.rel = 'noopener';
                credit.append(tg, ', CC BY-SA 4.0. ');
            }
            var how = el('a', null, 'How this site is made');
            how.href = 'about.html';
            credit.appendChild(how);
            body.appendChild(credit);
        } else {
            title = '';
            body.appendChild(el('p', 'lk-bio', 'Not available.'));
        }

        var toggle = el('button', 'lk-toggle', 'Hide these underlines');
        toggle.type = 'button';
        toggle.addEventListener('click', function () {
            try { localStorage.setItem(OFF_KEY, '1'); } catch (err) {}
            container.classList.add('lk-off'); close();
            var lg = document.querySelector('.lk-legend'); if (lg) lg.remove();
            showUndo();
        });
        body.appendChild(toggle);

        var h2 = el('h2', null, [el('small', null, KIND[kind] || ''), title]);
        h2.id = 'lk-title';
        var x = el('button', 'lk-btn', '×');
        x.type = 'button'; x.setAttribute('aria-label', 'Close');
        x.addEventListener('click', close);
        head.append(h2, x);
        panel.setAttribute('aria-labelledby', 'lk-title');
        panel.innerHTML = '';
        panel.append(head, body);
        x.focus({ preventScroll: true });
    }

    // Once hidden, a small chip under the chapter brings them back.
    function showUndo() {
        if (document.querySelector('.lk-undo')) return;
        var b = el('button', 'lk-toggle lk-undo', 'Show names & places underlines');
        b.type = 'button';
        b.style.margin = '8px auto 0'; b.style.textAlign = 'center';
        b.addEventListener('click', function () {
            try { localStorage.removeItem(OFF_KEY); } catch (err) {}
            container.classList.remove('lk-off'); b.remove(); if (data) legend();
        });
        container.parentNode.insertBefore(b, container.nextSibling);
    }
    if (off()) { document.addEventListener('DOMContentLoaded', function () { injectStyle(); showUndo(); }); }

    /* ---------- taps ---------- */

    function hit(e) {
        if (off()) return null;
        var t = e.target;
        if (!t || !t.closest) return null;
        var lk = t.closest('.lk');
        if (lk && container.contains(lk)) return lk.getAttribute('data-lk');
        var q = t.closest('.lk-q');
        if (q && container.contains(q)) return 'Q' + q.getAttribute('data-lk-q');
        return null;
    }
    // Capture phase, so the verse sheet (study.js, which listens on the container) never sees the tap.
    document.addEventListener('click', function (e) {
        var key = hit(e);
        if (!key || !data) return;
        var sel = window.getSelection && window.getSelection();
        if (sel && !sel.isCollapsed && String(sel).trim()) return;   // selecting text to copy
        e.preventDefault(); e.stopPropagation();
        stack = [];
        open(key);
    }, true);
    document.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        var key = hit(e);
        if (!key || !data) return;
        e.preventDefault(); e.stopPropagation();
        stack = []; open(key);
    }, true);
})();
