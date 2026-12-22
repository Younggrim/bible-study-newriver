/* Listen: a play button above the chapter text that reads the chapter in
   whichever translation is showing.

   Where the sound comes from, in order:
     1. ESV            the ESV API's recording
     2. anything else  a Faith Comes By Hearing recording from Bible Brain,
                       when one exists for that same translation; the verse
                       being read is highlighted when Bible Brain has timings
     3. neither        the device's own speech voice, labelled "Device voice"
                       so nobody takes it for a recording

   1 and 2 are looked up by the bible-audio Supabase Edge Function
   (supabase/functions/bible-audio), which holds the API keys. This page only
   ever sees the URL of the publisher's own MP3, and streams it from there.
   If the function is unreachable or has no key, this quietly becomes 3.

   Nothing is looked up until someone presses play, so the ESV API quota is
   only spent on people who listen. On iPhone a sound may only start from a
   tap, and the lookup takes a moment, so the tap itself starts a silent clip
   and a silent utterance; whichever the answer needs is then allowed to play.

   Continuous play (on by default) carries on into the next chapter when one
   ends, in the same translation and speed. Next and previous follow the
   page's own chapter arrows (script.js), so book boundaries use the site's
   book order, and it stops after Revelation 22.

   The next chapter is brought into this page rather than loaded as a new
   one. Browsers will not start sound on a page that has not been tapped
   (iPhone for everything, Android for the device voice), and a locked phone
   cannot start anything; this page has been tapped and keeps its <audio>
   element, which just changes src. Halfway through a chapter the next
   chapter's HTML and recording are fetched. When this one ends, <main>, the
   sidebar, title and pickers are replaced from that HTML, the address
   changes with pushState, and a "bible-chapter" event tells the other
   chapter scripts (study.js, translations.js, progress.js, plans.js,
   chapter-notes.js, i18n.js, mapgeo.js, script.js) to set themselves up for
   it. Back or forward afterwards reloads properly.

   If that fails (offline, say), it falls back to an ordinary visit to the
   next chapter, which starts playing by itself where the browser allows
   and otherwise shows a "Keep listening" button.

   Speed and continuous play are remembered: in the account
   (user_metadata.audio_rate, user_metadata.audio_continuous) when signed in,
   in localStorage otherwise. Lock screen, Control Center and headphone
   controls come from the Media Session API.

   Kept identical in both repositories. It wraps switchTranslation() from
   outside, the way translations.js does.                                    */
(function () {
    'use strict';

    var FUNCTION_URL = 'https://vqgumrfjxlhkzzzfgejl.supabase.co/functions/v1/bible-audio';
    var RATES = [0.75, 0.9, 1, 1.1, 1.25, 1.5];
    var RATE_KEY = 'bs-audio-rate', CONT_KEY = 'bs-audio-continuous';
    var ENGLISH = { ESV: 1, BSB: 1, KJV: 1, ASV: 1, NET: 1, WEB: 1 };

    var page = (location.pathname.split('/').pop() || '').replace(/\.html$/, '');
    var container = document.querySelector('.scripture-container');
    if (!container || !/^\d?[a-z]+\d+$/.test(page)) return;

    function t(key, fallback) { return window.BibleI18n ? window.BibleI18n.t(key, fallback) : fallback; }
    function el(tag, cls, text) {
        var n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text != null) n.textContent = text;
        return n;
    }

    /* ---------- the button (top bar) and the strip above the text ----------
       The play button sits in the fixed top bar beside the translation picker,
       so it stays in reach while scrolling through the chapter. The strip above
       the text holds what goes with it: where the sound comes from, the speed,
       and the publisher's credit. It appears once someone starts listening.  */

    var STYLE = ''
        + '.bs-audio{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin:0 0 14px;padding:10px 12px;border:1px solid var(--border-light);border-radius:10px;background:var(--bg-tint-2);font-family:"Inter",-apple-system,sans-serif;font-size:.85rem;color:var(--text-secondary)}'
        + '.bs-audio[hidden]{display:none}'
        + '.bs-audio-play{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:6px 12px;border-radius:6px;border:none;background:var(--accent-link);color:var(--on-accent);font-family:"Inter",-apple-system,sans-serif;font-size:.85rem;font-weight:600;cursor:pointer;white-space:nowrap}'
        + '.bs-audio-play i{width:1em;text-align:center}'
        + '@media (max-width:600px){.top-nav .bs-audio-play{padding:5px 0;width:32px;min-height:30px}.top-nav .bs-audio-label{display:none}}'
        + '.bs-audio-play:disabled{opacity:.55;cursor:default}'
        + '.bs-audio-play:focus-visible,.bs-audio-rate:focus-visible{outline:2px solid var(--accent-link);outline-offset:2px}'
        + '.bs-audio-src{color:var(--text-muted)}'
        + '.bs-audio-src b{font-weight:600;color:var(--ink-deep)}'
        + '.bs-audio-rate{margin-left:auto;font:inherit;color:var(--ink-deep);background:#fff;border:1px solid var(--border-medium);border-radius:6px;padding:6px 8px;min-height:36px}'
        + '.bs-audio-cont{display:inline-flex;align-items:center;gap:6px;cursor:pointer;white-space:nowrap}'
        + '.bs-audio-cont input{width:16px;height:16px;margin:0;accent-color:var(--accent-link)}'
        + '.bs-audio-keep{display:inline-flex;align-items:center;gap:8px;min-height:40px;padding:0 16px;border-radius:20px;border:none;background:var(--accent-link);color:var(--on-accent);font:inherit;font-weight:600;cursor:pointer}'
        + '.bs-audio-keep[hidden]{display:none}'
        + '.bs-audio-credit{flex-basis:100%;margin:0;font-size:.72rem;line-height:1.5;color:var(--text-faint)}'
        + '.bs-audio-credit:empty{display:none}'
        + '.bs-audio-credit a{color:inherit}'
        + '.scripture-container [data-v].bs-reading{background:var(--bg-tint);box-shadow:0 0 0 2px var(--bg-tint);border-radius:3px}';
    var style = document.createElement('style');
    style.textContent = STYLE;
    document.head.appendChild(style);

    var bar = el('div', 'bs-audio');
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', t('audio.region', 'Listen to this chapter'));
    var playBtn = el('button', 'bs-audio-play');
    playBtn.type = 'button';
    var icon = el('i', 'fas fa-play');
    icon.setAttribute('aria-hidden', 'true');
    var playText = el('span', 'bs-audio-label', t('audio.listen', 'Listen'));
    playBtn.append(icon, playText);
    var srcLabel = el('span', 'bs-audio-src');
    srcLabel.setAttribute('aria-live', 'polite');
    var rateSel = el('select', 'bs-audio-rate');
    rateSel.setAttribute('aria-label', t('audio.speed', 'Playback speed'));
    RATES.forEach(function (r) {
        var o = el('option', null, r + '×');
        o.value = String(r);
        rateSel.appendChild(o);
    });
    var contBox = el('input');
    contBox.type = 'checkbox';
    var contLabel = el('label', 'bs-audio-cont');
    contLabel.append(contBox, t('audio.continuous', 'Continuous play'));
    contLabel.title = t('audio.continuous.note', 'When a chapter ends, go on to the next one');
    // Shown when this chapter was reached by continuous play but the browser wants a tap to start it.
    var keepBtn = el('button', 'bs-audio-keep');
    keepBtn.type = 'button';
    keepBtn.hidden = true;
    var keepIcon = el('i', 'fas fa-play');
    keepIcon.setAttribute('aria-hidden', 'true');
    keepBtn.append(keepIcon, t('audio.keep', 'Keep listening'));
    var credit = el('p', 'bs-audio-credit');
    bar.append(keepBtn, srcLabel, contLabel, rateSel, credit);
    container.parentNode.insertBefore(bar, container);
    var picker = document.querySelector('.top-nav select.nav-translation');
    var inNav = !!picker;
    if (inNav) picker.parentNode.insertBefore(playBtn, picker.nextSibling);
    else bar.insertBefore(playBtn, bar.firstChild);   // a page without the top bar keeps everything together

    // Hidden until there is something to say: playing, paused, or a message.
    function syncBar() { bar.hidden = inNav && state === 'idle' && !srcLabel.textContent; }

    /* ---------- settings: speed and continuous play, remembered ---------- */

    function validRate(r) { r = Number(r); return RATES.indexOf(r) >= 0 ? r : null; }
    var rate = 1, continuous = true;
    try { rate = validRate(localStorage.getItem(RATE_KEY)) || 1; } catch (e) {}
    try { continuous = localStorage.getItem(CONT_KEY) !== '0'; } catch (e) {}
    rateSel.value = String(rate);
    contBox.checked = continuous;

    var account = window.BibleAccount, signedIn = null, saveTimer = null;
    // Settings saved in the account win over this device's, since they may come from another device.
    function adopt(user) {
        var meta = user && user.user_metadata;
        if (!meta) return;
        var saved = validRate(meta.audio_rate);
        if (saved && saved !== rate) applyRate(saved, false);
        if (typeof meta.audio_continuous === 'boolean' && meta.audio_continuous !== continuous) applyContinuous(meta.audio_continuous, false);
    }
    if (account) account.onChange(function (user) { signedIn = user; adopt(user); });

    function persist() {
        if (!account || !signedIn) return;
        clearTimeout(saveTimer);
        saveTimer = setTimeout(function () {
            account.ready().then(function (c) { return c.auth.updateUser({ data: { audio_rate: rate, audio_continuous: continuous } }); }).catch(function () {});
        }, 800);
    }

    function applyRate(r, save) {
        rate = r;
        rateSel.value = String(r);
        try { localStorage.setItem(RATE_KEY, String(r)); } catch (e) {}
        if (audio) { audio.defaultPlaybackRate = r; audio.playbackRate = r; }
        if (engine === 'speech' && state === 'playing') speakFrom(verseIndex);   // takes effect from this verse
        if (save) persist();
    }
    rateSel.addEventListener('change', function () { applyRate(validRate(rateSel.value) || 1, true); });

    function applyContinuous(on, save) {
        continuous = !!on;
        contBox.checked = continuous;
        try { localStorage.setItem(CONT_KEY, continuous ? '1' : '0'); } catch (e) {}
        if (save) persist();
    }
    contBox.addEventListener('change', function () { applyContinuous(contBox.checked, true); });

    /* ---------- state ---------- */

    var state = 'idle';          // idle | loading | playing | paused
    var engine = null;           // 'media' | 'speech'
    var gen = 0;                 // bumped by stop(); late answers for an older generation are dropped
    var found = {};              // "translation|chapter" -> lookup answer, for this page view
    var swapping = false;        // true while a chapter is being brought in, so switchTranslation() does not stop playback
    var audio = null, timings = [], verses = [], verseIndex = 0, utterance = null;

    function currentTranslation() {
        var b = container.querySelector('.translation-block.active');
        return { code: b ? b.getAttribute('data-translation') : 'ESV', block: b };
    }

    function setState(s) {
        state = s;
        if (s !== 'paused') keepBtn.hidden = true;
        icon.className = s === 'playing' ? 'fas fa-pause' : s === 'loading' ? 'fas fa-spinner fa-spin' : 'fas fa-play';
        playText.textContent = s === 'playing' ? t('audio.pause', 'Pause') : s === 'paused' ? t('audio.resume', 'Resume')
            : s === 'loading' ? t('audio.loading', 'Loading…') : t('audio.listen', 'Listen');
        playBtn.setAttribute('aria-label', playText.textContent);
        playBtn.title = playText.textContent;
        syncBar();
        // The chapter Audio tab (extras.js) shows its own button for this same player.
        try { window.dispatchEvent(new CustomEvent('bible-audio-state', { detail: { state: s, label: playText.textContent } })); } catch (e) {}
        if ('mediaSession' in navigator) {
            try { navigator.mediaSession.playbackState = s === 'playing' ? 'playing' : s === 'paused' ? 'paused' : 'none'; } catch (e) {}
        }
    }

    function showSource(answer) {
        srcLabel.replaceChildren();
        credit.replaceChildren();
        if (answer) fillSource(answer);
        syncBar();
    }

    function fillSource(answer) {
        if (answer.source === 'esv' || answer.source === 'fcbh') {
            srcLabel.append(el('b', null, answer.source === 'esv' ? t('audio.esv', 'ESV audio') : t('audio.recording', 'Audio recording')),
                answer.source === 'fcbh' ? ' · Faith Comes By Hearing' + (answer.drama ? ' · ' + t('audio.drama', 'dramatized') : '') : '',
                isRecording(answer) && !(answer.timings && answer.timings.length) ? ' · ' + t('audio.approx', 'verse shading is approximate') : '');
            if (answer.credit) {
                credit.append(answer.credit.text + ' ');
                if (answer.credit.link) {
                    var a = el('a', null, answer.credit.link.replace(/^https?:\/\/(www\.)?/, ''));
                    a.href = answer.credit.link; a.target = '_blank'; a.rel = 'noopener';
                    credit.append(a);
                }
            }
        } else if (answer.source === 'speech') {
            srcLabel.append(el('b', null, t('audio.device', 'Device voice')));
            credit.textContent = t('audio.device.note', 'Read aloud by your device’s built-in voice. This is not a recording.');
        } else if (answer.source === 'unavailable') {
            srcLabel.textContent = answer.message;
        }
    }

    function clearHighlight() {
        container.querySelectorAll('.bs-reading').forEach(function (n) { n.classList.remove('bs-reading'); });
    }

    var lastUserScroll = 0, shownVerse = 0;
    ['wheel', 'touchmove', 'keydown'].forEach(function (ev) {
        window.addEventListener(ev, function () { lastUserScroll = Date.now(); }, { passive: true });
    });
    function highlight(v) {
        if (v === shownVerse) return;
        shownVerse = v;
        clearHighlight();
        var block = currentTranslation().block;
        if (!block || !v) return;
        var nodes = block.querySelectorAll('[data-v="' + v + '"]');
        nodes.forEach(function (n) { n.classList.add('bs-reading'); });
        // Follow along, unless the reader has scrolled away on purpose in the last few seconds.
        var first = nodes[0];
        if (first && Date.now() - lastUserScroll > 4000) {
            var r = first.getBoundingClientRect();
            if (r.top < 60 || r.bottom > window.innerHeight - 40) first.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
    }

    function stop() {
        gen++;
        if (audio) {
            audio.pause();
            audio.removeAttribute('src');
            try { audio.load(); } catch (e) {}
        }
        if (window.speechSynthesis) { utterance = null; window.speechSynthesis.cancel(); }
        engine = null; timings = []; verses = []; verseIndex = 0; shownVerse = 0; readied = null; estimating = false;
        clearHighlight();
        setState('idle');
    }

    /* ---------- the tap ---------- */

    // A few milliseconds of silence, played inside the tap so iOS lets this element play later.
    var silence = null;
    function silentClip() {
        if (silence) return silence;
        var n = 800, buf = new ArrayBuffer(44 + n * 2), d = new DataView(buf);
        function s(o, str) { for (var i = 0; i < str.length; i++) d.setUint8(o + i, str.charCodeAt(i)); }
        s(0, 'RIFF'); d.setUint32(4, 36 + n * 2, true); s(8, 'WAVE'); s(12, 'fmt ');
        d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true);
        d.setUint32(24, 8000, true); d.setUint32(28, 16000, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true);
        s(36, 'data'); d.setUint32(40, n * 2, true);
        silence = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
        return silence;
    }

    function ensureAudio() {
        if (audio) return audio;
        audio = new Audio();
        audio.preload = 'none';
        audio.addEventListener('timeupdate', function () {
            if (engine !== 'media') return;
            var now = audio.currentTime, d = audio.duration;
            // Halfway through, or under 45 seconds left: get the next chapter ready.
            if (d && (now > d / 2 || d - now < 45)) prefetchNext();
            if (!timings.length) return;
            var v = 0;
            for (var i = 0; i < timings.length && timings[i][1] <= now + 0.15; i++) v = timings[i][0];
            highlight(v);
        });
        audio.addEventListener('ended', function () { if (engine === 'media') finished(); });
        audio.addEventListener('error', function () {
            if (engine !== 'media') return;
            delete found[currentTranslation().code + '|' + page];   // a signed URL may have expired; look it up afresh next time
            stop();
            showSource({ source: 'unavailable', message: t('audio.failed', 'The recording could not be played. Tap Listen to try again.') });
        });
        return audio;
    }

    function unlock() {
        var a = ensureAudio();
        a.src = silentClip();
        var p = a.play();
        if (p && p.catch) p.catch(function () {});
        if (window.speechSynthesis) {
            var u = new SpeechSynthesisUtterance(' ');
            u.volume = 0;
            window.speechSynthesis.speak(u);
        }
    }

    function lookup(code, pg) {
        var key = code + '|' + pg;
        if (found[key]) return Promise.resolve(found[key]);
        var ctrl = 'AbortController' in window ? new AbortController() : null;
        var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 8000);
        return fetch(FUNCTION_URL + '?t=' + encodeURIComponent(code) + '&page=' + encodeURIComponent(pg) + '&v=2', ctrl ? { signal: ctrl.signal } : {})
            .then(function (r) { return r.ok ? r.json() : { source: 'none' }; })
            .catch(function () { return { source: 'none', transient: true }; })
            .then(function (answer) {
                clearTimeout(timer);
                if (!answer.transient) found[key] = answer;
                return answer;
            });
    }

    playBtn.addEventListener('click', function () {
        if (state === 'playing') { pause(); return; }
        if (state === 'paused') { resume(); return; }
        if (state === 'loading') return;

        var my = ++gen, tr = currentTranslation();
        unlock();
        if (found[tr.code + '|' + page]) { begin(found[tr.code + '|' + page], tr); return; }
        setState('loading');
        if (account && signedIn) {
            // Another device may have changed the settings since this session was stored.
            account.ready().then(function (c) { return c.auth.getUser(); }).then(function (res) {
                adopt(res && res.data && res.data.user);
            }).catch(function () {});
        }
        lookup(tr.code, page).then(function (answer) {
            if (my !== gen) return;   // stopped, or the translation changed, while looking
            begin(answer, currentTranslation());
        });
    });

    // One player per page: the Audio tab's button just presses this one, so
    // iOS keeps the single <audio> element and the lock-screen controls.
    window.BibleAudio = {
        toggle: function () { playBtn.click(); },
        state: function () { return state; },
        label: function () { return playText.textContent; }
    };

    function isRecording(answer) { return !!(answer && answer.url && (answer.source === 'esv' || answer.source === 'fcbh')); }

    // Starts a recording on the one <audio> element: a new src, never a new element,
    // which is what lets iOS carry on from one chapter to the next without a tap.
    function playRecording(answer) {
        var a = ensureAudio();
        if (window.speechSynthesis) { utterance = null; window.speechSynthesis.cancel(); }
        engine = 'media';
        timings = answer.timings || [];
        // The ESV's recordings, and some Bible Brain ones (BSB, Urdu, Arabic...), come
        // with no verse timings; estimate them (see estimateTimings).
        estimating = !timings.length;
        estimateSource = answer.source;
        shownVerse = 0;
        a.src = answer.url;
        a.defaultPlaybackRate = rate;
        a.playbackRate = rate;
        setState('playing');
        var p = a.play();
        if (p && p.then) p.then(function () { autostart = false; });
        if (p && p.catch) p.catch(function (e) { if (engine !== 'media') return; if (e && e.name === 'NotAllowedError' && autostart) askForTap(); else setState('paused'); });
        // Some browsers reset the speed when a new source loads.
        a.addEventListener('loadedmetadata', function once() {
            a.removeEventListener('loadedmetadata', once);
            a.playbackRate = rate;
            if (estimating) estimate(a);
        });
    }

    function begin(answer, tr) {
        if (isRecording(answer)) {
            playRecording(answer);
            showSource(answer);
            setMediaSession(tr.code, answer);
            return;
        }
        speak(tr);
    }

    function pause() {
        if (engine === 'media' && audio) audio.pause();
        if (engine === 'speech' && window.speechSynthesis) { utterance = null; window.speechSynthesis.cancel(); }
        setState('paused');
    }

    function resume() {
        if (engine === 'media' && audio) {
            setState('playing');
            var p = audio.play();
            if (p && p.catch) p.catch(function () { setState('paused'); });
        } else if (engine === 'speech') {
            setState('playing');
            speakFrom(verseIndex);   // restart the verse that was interrupted
        } else {
            stop();
        }
    }

    /* ---------- device voice ---------- */

    function langOf(code, block) {
        if (ENGLISH[code]) return 'en';
        return (block && block.lang) || document.documentElement.lang || 'en';
    }

    function voiceFor(lang) {
        var voices = window.speechSynthesis.getVoices() || [];
        var want = lang.toLowerCase(), prefixes;
        if (want === 'zh-hans') prefixes = ['zh-cn', 'cmn-cn', 'zh'];
        else if (want === 'zh-hant') prefixes = ['zh-tw', 'zh-hk', 'cmn-tw', 'zh'];
        else if (want === 'en') prefixes = ['en-us', 'en-gb', 'en'];
        else prefixes = [want];
        for (var i = 0; i < prefixes.length; i++) {
            var p = prefixes[i];
            var matches = voices.filter(function (v) {
                var l = (v.lang || '').replace('_', '-').toLowerCase();
                return l === p || l.indexOf(p + '-') === 0;
            });
            if (matches.length) {
                return matches.filter(function (v) { return v.localService; })[0] || matches[0];
            }
        }
        return null;
    }

    function voices() {
        // Voices load asynchronously the first time; wait briefly for them.
        return new Promise(function (resolve) {
            if (window.speechSynthesis.getVoices().length) { resolve(); return; }
            var done = false;
            function finish() { if (!done) { done = true; resolve(); } }
            window.speechSynthesis.addEventListener('voiceschanged', finish, { once: true });
            setTimeout(finish, 1500);
        });
    }

    var SKIP = '.verse-num,.chapter-num,.bs-bm,.copyright,.extra_text,.footnote,.footnotes,sup,.bs-credit,.bs-msg';
    var TITLES = 'h4.psalm-title,h4.psalm-acrostic-title';

    /* ---------- estimated shading for the ESV's recordings ----------
       Crossway's MP3s carry no verse timings, and its server does not allow
       the page to analyse the sound (no CORS), so where each verse starts is
       estimated from the text: the recording's length is shared out in
       proportion to each verse's syllables, plus the pauses a reader makes
       at the end of each line of poetry and after a psalm's title. The
       recordings start straight into verse 1, do not read section headings,
       do read a psalm's title ("A Psalm of David."), and end about 0.4
       seconds after the last word.

       Measured against word timings transcribed from ESV recordings (John
       3, Genesis 2, Romans 8, Mark 1, Psalms 1, 23 and 121), each chapter
       checked with weights fitted on the others: syllables beat characters
       and words, punctuation weights did not hold up on chapters they were
       not fitted to, and a line of poetry pauses for about 3 syllables' time,
       a psalm title for about 9. The shading is typically about a second
       from the reader and on the right verse 80-90% of the time. The label
       says it is approximate.                                               */
    var EST_TAIL = 0.4, EST_LINE = 3, EST_TITLE = 9;
    // Faith Comes By Hearing recordings open by announcing the book and chapter
    // and leave a longer pause at the end. Fitted on their own timings for
    // 2 John and John 3 in KJV, WEB, Hindi, Chinese and French (Dec 2026).
    var FCBH_HEAD = 3.5, FCBH_TAIL = 5;
    var estimating = false, estimateSource = 'esv';

    // Roughly how long a stretch of text takes to read, in syllables. English
    // counts vowel groups (what was measured above). Other scripts, for Bible
    // Brain recordings without timings: accented Latin letters (French,
    // Vietnamese) count like English once the accents are dropped, a Chinese
    // character is a syllable, and an Arabic-script word is reckoned
    // at about one syllable per two letters. Only the proportions within one
    // chapter matter, so these need only be consistent, not exact.
    var CJK = /[\u3400-\u9fff\uf900-\ufaff]/g;
    function syllables(text) {
        return (text.match(/[\p{L}\p{M}\u2019']+/gu) || []).reduce(function (n, w) {
            // Latin letters, accents removed first (French, Vietnamese "được" -> "duoc"): vowel groups.
            var plain = w.normalize('NFD').replace(/\p{M}/gu, '').replace(/[\u0111\u0110]/g, 'd');
            if (/^[A-Za-z\u2019']+$/.test(plain)) return n + Math.max(1, (plain.toLowerCase().replace(/e$/, '').match(/[aeiouy]+/g) || []).length);
            var han = (w.match(CJK) || []).length;
            if (han) return n + han;
            return n + Math.max(1, Math.round(w.replace(/\p{M}/gu, '').length / 2));
        }, 0);
    }

    function estimateTimings(block, duration, source) {
        var byVerse = {}, order = [], lead = '', last = null;
        block.querySelectorAll('[data-v],.line,' + TITLES).forEach(function (n) {
            if (n.matches(TITLES)) { lead += ' ' + n.textContent; return; }
            // A new line of poetry: the reader paused at the end of the line before,
            // which belongs to the verse being read then.
            if (n.matches('.line')) { if (last) byVerse[last].lines++; return; }
            if (n.closest(SKIP)) return;
            var c = n.cloneNode(true);
            c.querySelectorAll(SKIP).forEach(function (x) { x.remove(); });
            var text = c.textContent.replace(/\s+/g, ' ');
            if (!/[^\s()]/.test(text)) return;
            var v = n.getAttribute('data-v');
            if (!(v in byVerse)) { byVerse[v] = { lead: lead, text: '', lines: 0 }; order.push(v); lead = ''; }
            byVerse[v].text += text;
            last = v;
        });
        if (!order.length || !(duration > 0)) return [];
        var parts = order.map(function (v) {
            var d = byVerse[v], title = syllables(d.lead);
            return { v: parseInt(v, 10), before: title ? title + EST_TITLE : 0, own: syllables(d.text) + EST_LINE * d.lines };
        });
        var total = parts.reduce(function (a, p) { return a + p.before + p.own; }, 0);
        if (!total) return [];
        var head = source === 'fcbh' ? FCBH_HEAD : 0, tail = source === 'fcbh' ? FCBH_TAIL : EST_TAIL;
        var span = Math.max(duration - head - tail, 1), at = 0;
        return parts.map(function (p) {
            at += p.before;
            var start = (at ? head : 0) + span * at / total;
            at += p.own;
            return [p.v, start];
        });
    }

    // Once the recording's length is known, and the ESV text has arrived.
    function estimate(a) {
        var my = gen, pg = page, block = currentTranslation().block;
        textOf(block).then(function () {
            if (my !== gen || pg !== page || !estimating || engine !== 'media') return;
            timings = estimateTimings(block, a.duration, estimateSource);
        });
    }
    function readVerses(block) {
        var byVerse = {}, order = [];
        block.querySelectorAll('[data-v]').forEach(function (n) {
            if (n.closest(SKIP)) return;
            var c = n.cloneNode(true);
            c.querySelectorAll(SKIP).forEach(function (x) { x.remove(); });
            var text = c.textContent.replace(/\s+/g, ' ');
            if (!/[^\s()]/.test(text)) return;
            var v = n.getAttribute('data-v');
            if (!(v in byVerse)) { byVerse[v] = ''; order.push(v); }
            byVerse[v] += text;
        });
        return order.map(function (v) { return { v: parseInt(v, 10), text: byVerse[v].trim() }; }).filter(function (x) { return x.text; });
    }

    function speak(tr) {
        var my = gen;
        var block = tr.block;
        if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
            setState('idle');
            showSource({ source: 'unavailable', message: t('audio.none', 'No audio is available for this translation on this device.') });
            return;
        }
        textOf(block).then(function (list) {
            if (my !== gen) return null;
            if (!list.length) {
                setState('idle');
                showSource({ source: 'unavailable', message: t('audio.wait', 'The text is still loading. Try again in a moment.') });
                return null;
            }
            return voices().then(function () { return list; });
        }).then(function (list) {
            if (!list || my !== gen) return;
            var lang = langOf(tr.code, block), voice = voiceFor(lang);
            if (!voice) {
                setState('idle');
                showSource({ source: 'unavailable', message: t('audio.novoice', 'No recording of this translation, and this device has no voice for its language.') });
                return;
            }
            if (audio) audio.pause();
            engine = 'speech';
            verses = list;
            speakVoice = voice;
            speakLang = voice.lang || lang;
            showSource({ source: 'speech' });
            setMediaSession(tr.code, { source: 'speech' });
            setState('playing');
            speakFrom(0);
        });
    }

    // The verses of a block. A chapter just opened by continuous play may still
    // be fetching its ESV or other-language text, so wait for it (up to 10 seconds).
    function textOf(block) {
        var list = block ? readVerses(block) : [];
        if (list.length || !block) return Promise.resolve(list);
        return new Promise(function (resolve) {
            var done = false, obs = null, timer = null;
            function check() {
                var l = readVerses(block);
                if (l.length && !done) { done = true; obs.disconnect(); clearTimeout(timer); resolve(l); }
            }
            obs = new MutationObserver(check);
            obs.observe(block, { childList: true, subtree: true, characterData: true });
            timer = setTimeout(function () { if (!done) { done = true; obs.disconnect(); resolve(readVerses(block)); } }, 10000);
        });
    }

    var speakVoice = null, speakLang = 'en';
    // One utterance per verse: it is what lets the verse being read be highlighted,
    // a new speed apply straight away, and avoids Chrome cutting off long utterances.
    function speakFrom(i) {
        var synth = window.speechSynthesis;
        utterance = null;
        synth.cancel();
        verseIndex = i;
        if (i >= verses.length) { finished(); return; }
        if (i >= verses.length / 2) prefetchNext();
        var u = new SpeechSynthesisUtterance(verses[i].text);
        u.voice = speakVoice; u.lang = speakLang; u.rate = rate;
        u.onstart = function () { if (utterance === u) highlight(verses[i].v); };
        u.onend = function () { if (utterance === u && state === 'playing') speakFrom(i + 1); };
        u.onerror = function (e) {
            if (utterance !== u || e.error === 'interrupted' || e.error === 'canceled') return;
            if (e.error === 'not-allowed' && autostart) { askForTap(); return; }
            stop();
        };
        // iPhone neither speaks nor says why when no one has tapped the page yet.
        if (autostart && i === 0) setTimeout(function () { if (utterance === u && !u.__started && state === 'playing') askForTap(); }, 2500);
        var started = u.onstart;
        u.onstart = function (e) { u.__started = true; autostart = false; if (started) started(e); };
        utterance = u;   // keep a reference: Chrome drops events for utterances it has garbage-collected
        highlight(verses[i].v);
        synth.speak(u);
    }

    /* ---------- continuous play: on to the next chapter's page ---------- */

    // The chapter the page's own arrows point to (script.js builds them in the
    // site's book order: Malachi 4 -> Matthew 1, nothing after Revelation 22).
    function neighbour(rel) {
        var a = document.querySelector('.chapter-nav-arrows a[rel="' + rel + '"]');
        var m = a && /^(\d?[a-z]+\d+)\.html$/.exec(a.getAttribute('href') || '');
        return m ? m[1] : null;
    }

    // Halfway through, fetch the next page and look up its recording, so both
    // come from the browser's cache when it opens.
    var readied = null;
    function prefetchNext() {
        var pg = neighbour('next'), code = currentTranslation().code;
        if (!continuous || !pg || readied === code + '|' + pg) return;
        readied = code + '|' + pg;
        fetchPage(pg).catch(function () {});
        lookup(code, pg);
    }

    var pages = {};   // chapter -> Promise of its HTML
    function fetchPage(pg) {
        if (!pages[pg]) {
            pages[pg] = fetch(pg + '.html').then(function (r) {
                if (!r.ok) throw new Error(r.status);
                return r.text();
            });
            pages[pg].catch(function () { delete pages[pg]; });
        }
        return pages[pg];
    }

    var END_MESSAGE = 'End of Revelation. You have listened through to the end of the Bible.';
    function finished() {
        var pg = continuous && neighbour('next');
        if (pg) { goChapter(pg); return; }
        var last = !neighbour('next');
        stop();
        if (continuous && last) showSource({ source: 'unavailable', message: t('audio.end', END_MESSAGE) });
    }

    // On to chapter pg: note that it should carry on playing, then an ordinary visit.
    // Carry on into chapter pg: same translation, same speed, same <audio> element.
    function goChapter(pg) {
        var code = currentTranslation().code, ready = found[code + '|' + pg];
        var my = ++gen;
        // When the recording is already known, start it now, inside the 'ended'
        // event or the lock-screen button press, before anything waits.
        var early = isRecording(ready);
        if (early) playRecording(ready);
        else {
            if (audio) audio.pause();
            if (window.speechSynthesis) { utterance = null; window.speechSynthesis.cancel(); }
            setState('loading');
        }
        clearHighlight();
        fetchPage(pg).then(function (html) {
            if (my !== gen) return;
            if (!swapTo(pg, html, code)) throw new Error('swap');
            if (early) {
                showSource(ready); setMediaSession(code, ready);
                if (estimating && audio.duration) estimate(audio);
                return;
            }
            return lookup(code, pg).then(function (answer) {
                if (my === gen) begin(answer, currentTranslation());
            });
        }).catch(function () {
            if (my === gen) handOff(pg, code);
        });
    }

    var swapped = false;
    function swapTo(pg, html, code) {
        var doc = new DOMParser().parseFromString(html, 'text/html');
        var main = document.querySelector('main.main-content'), next = doc.querySelector('main.main-content');
        if (!main || !next || !next.querySelector('.scripture-container')) return false;

        bar.remove();
        main.replaceWith(document.adoptNode(next));
        var side = document.querySelector('aside.left-sidebar'), nextSide = doc.querySelector('aside.left-sidebar');
        if (side && nextSide) { nextSide.className = side.className; side.replaceWith(document.adoptNode(nextSide)); }
        ['bookSelect', 'chapterSelect'].forEach(function (id) {
            var mine = document.getElementById(id), theirs = doc.getElementById(id);
            if (mine && theirs) { mine.innerHTML = theirs.innerHTML; mine.value = theirs.value; }
        });
        document.title = doc.title;
        var desc = document.querySelector('meta[name="description"]'), nextDesc = doc.querySelector('meta[name="description"]');
        if (desc && nextDesc) desc.setAttribute('content', nextDesc.getAttribute('content'));

        page = pg;
        container = document.querySelector('.scripture-container');
        container.parentNode.insertBefore(bar, container);
        history.pushState({ bsChapter: pg }, '', pg + '.html');
        swapped = true;
        window.scrollTo(0, 0);
        shownVerse = 0;

        // Everything else on the page sets itself up for the new chapter, then
        // this translation is shown (and its text fetched, for the ESV and other languages).
        swapping = true;
        try {
            window.dispatchEvent(new CustomEvent('bible-chapter', { detail: { page: pg } }));
            if (typeof window.switchTranslation === 'function') window.switchTranslation(code);
        } finally { swapping = false; }
        return true;
    }

    // Back or forward after a swap: load that address properly.
    window.addEventListener('popstate', function () { if (swapped) location.reload(); });

    // The fallback: an ordinary visit to chapter pg, noted so that it carries on there.
    var HANDOFF = 'bs-audio-handoff';
    function handOff(pg, code) {
        try { sessionStorage.setItem(HANDOFF, JSON.stringify({ page: pg, t: code, at: Date.now() })); } catch (e) {}
        location.href = pg + '.html';
    }

    // Arrived here by continuous play: start, in the translation that was playing.
    var autostart = false;
    function carryOn() {
        var h = null;
        try { h = JSON.parse(sessionStorage.getItem(HANDOFF)); sessionStorage.removeItem(HANDOFF); } catch (e) {}
        if (!h || h.page !== page || Date.now() - h.at > 120000) return;
        var tr = currentTranslation();
        if (tr.code !== h.t) return;
        autostart = true;
        var my = ++gen;
        setState('loading');
        lookup(tr.code, page).then(function (answer) {
            if (my === gen) begin(answer, currentTranslation());
        });
    }
    // After script.js has put back the saved translation.
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', carryOn);
    else setTimeout(carryOn, 0);

    // This browser wants a tap before it will play here.
    function askForTap() {
        if (engine === 'speech' && window.speechSynthesis) { utterance = null; window.speechSynthesis.cancel(); }
        setState('paused');
        keepBtn.hidden = false;
        srcLabel.textContent = t('audio.tap', 'Tap Keep listening to carry on.');
        credit.replaceChildren();
        syncBar();
        autostart = false;
    }
    keepBtn.addEventListener('click', function () { if (state === 'paused') resume(); });

    /* ---------- lock screen, Control Center and headphone controls ---------- */

    function translationName(code) {
        var o = document.querySelector('select.nav-translation option[value="' + code + '"]');
        return (o && (o.title || o.textContent) || code).trim();
    }

    var handlersSet = false;
    function setMediaSession(code, answer) {
        if (!('mediaSession' in navigator)) return;
        var ms = navigator.mediaSession;
        if (window.MediaMetadata) {
            var title = (document.title.split(' — ')[0] || page).trim();
            var kind = answer && answer.source === 'speech' ? t('audio.device', 'Device voice') : '';
            try {
                ms.metadata = new MediaMetadata({
                    title: title,
                    artist: translationName(code) + (kind ? ' · ' + kind : ''),
                    album: (document.title.split(' — ')[1] || '').trim(),
                    artwork: [{ src: 'site/icon-512.png', sizes: '512x512', type: 'image/png' }]
                });
            } catch (e) {}
        }
        if (handlersSet) return;
        handlersSet = true;
        var on = function (action, fn) { try { ms.setActionHandler(action, fn); } catch (e) {} };
        on('play', function () { if (state === 'paused') resume(); });
        on('pause', function () { if (state === 'playing') pause(); });
        on('nexttrack', function () { var pg = neighbour('next'); if (pg && state !== 'idle') goChapter(pg); });
        on('previoustrack', function () { var pg = neighbour('prev'); if (pg && state !== 'idle') goChapter(pg); });
    }

    /* ---------- stop cleanly when the text changes ---------- */

    var original = window.switchTranslation;
    if (typeof original === 'function') {
        window.switchTranslation = function (code) {
            var before = currentTranslation().code;
            original(code);
            if (swapping) return;
            if (code !== before || state !== 'idle') { stop(); showSource(null); }
        };
    }
    // Leaving the page. Safari can keep speaking across a page load, so cancel it.
    window.addEventListener('pagehide', function () { stop(); });
    window.addEventListener('pageshow', function (e) { if (e.persisted) { stop(); showSource(null); } });

    setState('idle');
})();
