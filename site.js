'use strict';

// ---------------------------------------------------------------------------
// Filter state
// ---------------------------------------------------------------------------

let _rawData  = null;
let _allWorks = [];
let _workMss  = {};
let _allKeys  = new Set();
let _selected = new Set();

// Module-level refresh handles, set during init
let _refreshWord   = null;
let _refreshEnding = null;
let _refreshImpure = null;
let _msGroups = [];

function labelForWork(work) {
  const entry = _msGroups.find(g => g[work]);
  return (entry && entry[work].label) || work;
}

function _filteredData() {
  if (_selected.size === _allKeys.size) return _rawData;  // fast path: no filter
  const out = {};
  for (const [word, entry] of Object.entries(_rawData)) {
    const rhymes = entry.rhymes.filter(r => _selected.has(msKey(r.file)));
    if (rhymes.length > 0) out[word] = { ending: entry.ending, rhymes };
  }
  return out;
}

function _onFilterChange() {
  const data = _filteredData();
  _refreshWord(data);
  _refreshEnding(data);
  if (document.getElementById('tab-impure-rhymes').style.display !== 'none') {
    _refreshImpure(data);
  }
  if (document.getElementById('tab-stats').style.display !== 'none') {
    initStats(data);
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function workFromFile(f)   { return f.split('_')[0]; }
function siglumFromFile(f) { return f.split('_')[1].replace('.xml', ''); }
function msKey(f)          { return workFromFile(f) + '|' + siglumFromFile(f); }

function _uniqueRhymeCount(rhymes) {
  const seen = new Set();
  for (const r of rhymes) {
    seen.add(`${r.word}|${[r.verse, r.partner_verse].sort().join('↔')}|${workFromFile(r.file)}`);
  }
  return seen.size;
}

function esc(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Group rhyme entries by partner word → work → verse pair.
 * Each verse pair collects {sig, spelling} for every manuscript witness.
 */
function groupByPartner(rhymesArray) {
  const partnerMap = new Map();
  for (const r of rhymesArray) {
    if (!partnerMap.has(r.word)) partnerMap.set(r.word, new Map());
    const workMap = partnerMap.get(r.word);
    const work = workFromFile(r.file);
    if (!workMap.has(work)) workMap.set(work, new Map());
    const pairMap = workMap.get(work);
    const key = `${r.verse}↔${r.partner_verse}`;
    if (!pairMap.has(key)) pairMap.set(key, { verse: r.verse, partnerVerse: r.partner_verse, mss: [] });
    pairMap.get(key).mss.push({ sig: siglumFromFile(r.file), spelling: r.spelling });
  }
  return [...partnerMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'de'))
    .map(([partner, workMap]) => ({
      partner,
      works: [...workMap.entries()]
        .sort(([a], [b]) => a.localeCompare(b, 'de'))
        .map(([work, pairMap]) => ({ work, versePairs: [...pairMap.values()] })),
    }));
}

/** Render grouped partner rows: verse pair first, then a "x Hs." pill button. */
function renderPartners(groups) {
  if (!groups.length) return '<p class="text-muted small">Keine Reimpartner.</p>';
  const allWorks = new Set(groups.flatMap(g => g.works.map(w => w.work)));
  return groups.map(({ partner, works }) => {
    const worksHtml = works.map(({ work, versePairs }) => {
      const pairsHtml = versePairs.map(({ verse, partnerVerse, mss }) => {
        const msJson = JSON.stringify(mss).replace(/'/g, '&#39;');
        return `<span class="me-3 d-inline-flex align-items-center gap-1">
          <span>${esc(verse)}↔${esc(partnerVerse)}</span>
          <button class="ms-pill" data-mss='${msJson}'>${mss.length}&nbsp;Hs.</button>
        </span>`;
      }).join('');
      const heading = `<span class="work-heading">${esc(labelForWork(work))}</span>`;
      return heading + `<span class="sigla-list">${pairsHtml}</span>`;
    }).join('');
    return `<div class="partner-row">
      <a href="#" class="word-link partner-word" data-word="${esc(partner)}">${esc(partner)}</a><br>
      ${worksHtml}
    </div>`;
  }).join('');
}

// ---------------------------------------------------------------------------
// Shared manuscript popup
// ---------------------------------------------------------------------------

const _msPopup = document.createElement('div');
_msPopup.id = 'ms-popup';
_msPopup.style.display = 'none';
document.body.appendChild(_msPopup);

document.addEventListener('click', e => {
  const pill = e.target.closest('.ms-pill');
  if (pill) {
    e.stopPropagation();
    if (_msPopup.dataset.src === pill.dataset.mss && _msPopup.style.display !== 'none') {
      _msPopup.style.display = 'none';
      return;
    }
    const mss = JSON.parse(pill.dataset.mss);
    _msPopup.dataset.src = pill.dataset.mss;
    _msPopup.innerHTML = mss.map(({ sig, spelling }) =>
      `<div class="ms-row"><span class="ms-sig">${esc(sig)}</span><span>${esc(spelling)}</span></div>`
    ).join('');
    const rect = pill.getBoundingClientRect();
    const top  = rect.bottom + 6;
    let   left = rect.left;
    _msPopup.style.display = 'block';
    const pw = _msPopup.offsetWidth;
    if (left + pw > window.innerWidth - 8) left = Math.max(8, window.innerWidth - pw - 8);
    _msPopup.style.top  = top  + 'px';
    _msPopup.style.left = left + 'px';
    return;
  }
  if (!_msPopup.contains(e.target)) _msPopup.style.display = 'none';
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') _msPopup.style.display = 'none';
});

// Single document-level handler for all word-links (works in both panels).
document.addEventListener('click', e => {
  const link = e.target.closest('.word-link');
  if (!link) return;
  e.preventDefault();
  goToWord?.(link.dataset.word);
});

// ---------------------------------------------------------------------------
// Tab switching
// ---------------------------------------------------------------------------

// Set by buildWordTab; called from word-links in both panels.
let goToWord = null;

const TAB_IDS = ['by-word', 'by-ending', 'impure-rhymes', 'stats'];

function switchTab(tabName) {
  TAB_IDS.forEach(t => {
    document.getElementById(`tab-${t}`).style.display = t === tabName ? '' : 'none';
  });
  document.querySelectorAll('[data-tab]').forEach(b => {
    b.classList.toggle('active', b.dataset.tab === tabName);
  });
  if (tabName === 'impure-rhymes') _refreshImpure(_filteredData());
  if (tabName === 'stats') initStats(_filteredData());
}

document.querySelectorAll('[data-tab]').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

// ---------------------------------------------------------------------------
// By-Word tab
// ---------------------------------------------------------------------------

function buildWordTab(data) {
  function sortWords(keys) {
    return keys.sort((a, b) => {
      const fa = a[0], fb = b[0];
      if (fa !== fb) {
        const ba = fa.normalize('NFD').replace(/[̀-ͯ]/g, '');
        const bb = fb.normalize('NFD').replace(/[̀-ͯ]/g, '');
        if (ba !== bb) return ba.localeCompare(bb, 'de');
        return fa.localeCompare(fb, 'de', { sensitivity: 'variant' });
      }
      return a.localeCompare(b, 'de');
    });
  }

  let words = sortWords(Object.keys(data));

  const jumpContainer = document.getElementById('word-letter-jumps');
  const listEl        = document.getElementById('word-list');
  const detailEl      = document.getElementById('word-detail');

  function buildJumps(wordList) {
    const letters = [...new Set(wordList.map(w => w[0].toUpperCase()))];
    jumpContainer.innerHTML = letters.map(l => `<button data-letter="${l}">${l}</button>`).join('');
  }

  function renderList(filtered) {
    const showJumps = filtered.length === words.length;
    jumpContainer.style.display = showJumps ? '' : 'none';
    if (!filtered.length) {
      listEl.innerHTML = '<li class="word-item text-muted">Keine Treffer</li>';
      return;
    }
    let html = '';
    const shownHeaders = new Set();
    for (const word of filtered) {
      const first = word[0].toUpperCase();
      if (showJumps && !shownHeaders.has(first)) {
        shownHeaders.add(first);
        html += `<li class="letter-header" id="wletter-${first}">${first}</li>`;
      }
      html += `<li class="word-item" data-word="${esc(word)}">${esc(word)}</li>`;
    }
    listEl.innerHTML = html;
  }

  function showDetail(word) {
    const entry = _filteredData()[word];
    if (!entry) return;
    const groups = groupByPartner(entry.rhymes);
    detailEl.innerHTML = `
      <h4 class="mb-1">${esc(word)}</h4>
      <div class="ending-badge">Endung: ${esc(entry.ending)}</div>
      <h6 class="mt-3 mb-2 text-muted">Reimt mit:</h6>
      ${renderPartners(groups)}
    `;
  }

  buildJumps(words);
  renderList(words);

  goToWord = (word) => {
    switchTab('by-word');
    document.getElementById('word-search').value = '';
    renderList(words);
    const li = [...listEl.querySelectorAll('[data-word]')]
      .find(el => el.dataset.word === word);
    listEl.querySelectorAll('.word-item').forEach(el => el.classList.remove('active'));
    if (li) {
      li.classList.add('active');
      li.scrollIntoView({ block: 'center' });
    }
    showDetail(word);
  };

  jumpContainer.addEventListener('click', e => {
    if (!e.target.dataset.letter) return;
    document.getElementById(`wletter-${e.target.dataset.letter}`)?.scrollIntoView({ block: 'start' });
  });

  listEl.addEventListener('click', e => {
    const li = e.target.closest('.word-item');
    if (!li?.dataset.word) return;
    listEl.querySelectorAll('.word-item').forEach(el => el.classList.remove('active'));
    li.classList.add('active');
    showDetail(li.dataset.word);
  });

  document.getElementById('word-search').addEventListener('input', e => {
    const q = e.target.value.trim().toLowerCase();
    renderList(q ? words.filter(w => w.toLowerCase().includes(q)) : words);
  });

  // Return refresh: called whenever the filter changes
  return function refresh(newData) {
    words = sortWords(Object.keys(newData));
    buildJumps(words);
    document.getElementById('word-search').value = '';
    renderList(words);
    detailEl.innerHTML = '<p class="placeholder-msg">← Wort auswählen</p>';
  };
}

// ---------------------------------------------------------------------------
// By-Ending tab
// ---------------------------------------------------------------------------

function _buildEndingMaps(data) {
  const endingMap = new Map();
  const endingOccurrences = new Map();
  for (const [word, entry] of Object.entries(data)) {
    const e = entry.ending;
    if (!endingMap.has(e)) { endingMap.set(e, []); endingOccurrences.set(e, 0); }
    endingMap.get(e).push(word);
    endingOccurrences.set(e, endingOccurrences.get(e) + _uniqueRhymeCount(entry.rhymes));
  }
  const endingsAlpha = [...endingMap.keys()].sort((a, b) => a.localeCompare(b, 'de'));
  const endingsFreq  = [...endingMap.keys()].sort((a, b) =>
    endingOccurrences.get(b) - endingOccurrences.get(a));
  const endingsLen   = [...endingMap.keys()].sort((a, b) =>
    b.length - a.length || a.localeCompare(b, 'de'));
  return { endingMap, endingOccurrences, endingsAlpha, endingsFreq, endingsLen };
}

function buildEndingTab(data) {
  let { endingMap, endingOccurrences, endingsAlpha, endingsFreq, endingsLen } = _buildEndingMaps(data);
  let currentOrder = 'alpha';

  const listEl   = document.getElementById('ending-list');
  const detailEl = document.getElementById('ending-detail');

  function renderList(source, query = '') {
    const filtered = query ? source.filter(e => e.toLowerCase().includes(query)) : source;
    if (!filtered.length) {
      listEl.innerHTML = '<li class="word-item text-muted">Keine Treffer</li>';
      return;
    }
    listEl.innerHTML = filtered.map(ending => {
      const count = endingMap.get(ending).length;
      return `<li class="word-item d-flex justify-content-between align-items-center"
                  data-ending="${esc(ending)}">
        <span>${esc(ending)}</span>
        <span class="badge bg-secondary">${count}</span>
      </li>`;
    }).join('');
  }

  renderList(endingsAlpha);

  // Expose maps for stats builder
  buildEndingTab._endingMap         = endingMap;
  buildEndingTab._endingOccurrences = endingOccurrences;

  function setOrder(order) {
    currentOrder = order;
    ['alpha', 'freq', 'len'].forEach(o =>
      document.getElementById(`sort-${o}`).classList.toggle('active', o === order)
    );
    const q = document.getElementById('ending-search').value.trim().toLowerCase();
    renderList(order === 'alpha' ? endingsAlpha : order === 'freq' ? endingsFreq : endingsLen, q);
  }

  document.getElementById('sort-alpha').addEventListener('click', () => setOrder('alpha'));
  document.getElementById('sort-freq').addEventListener('click',  () => setOrder('freq'));
  document.getElementById('sort-len').addEventListener('click',   () => setOrder('len'));

  listEl.addEventListener('click', e => {
    const li = e.target.closest('.word-item');
    if (!li?.dataset.ending) return;
    listEl.querySelectorAll('.word-item').forEach(el => el.classList.remove('active'));
    li.classList.add('active');

    const ending   = li.dataset.ending;
    const wordList = (endingMap.get(ending) || []).sort((a, b) => a.localeCompare(b, 'de'));
    const items = wordList.map((word, i) => {
      const collapseId = `ep-${i}`;
      const groups = groupByPartner((_filteredData()[word]?.rhymes) || []);
      return `
        <div class="accordion-item">
          <h2 class="accordion-header">
            <button class="accordion-button collapsed py-2 ps-3" type="button"
                    data-bs-toggle="collapse" data-bs-target="#${collapseId}">
              ${esc(word)}
            </button>
          </h2>
          <div id="${collapseId}" class="accordion-collapse collapse">
            <div class="accordion-body py-2 ps-4">
              ${renderPartners(groups)}
            </div>
          </div>
        </div>`;
    }).join('');

    detailEl.innerHTML = `
      <h4 class="mb-1">-${esc(ending)}</h4>
      <div class="text-muted mb-3" style="font-size:.85rem">${wordList.length} Wörter</div>
      <div class="accordion">${items}</div>
    `;
  });

  document.getElementById('ending-search').addEventListener('input', e => {
    const q = e.target.value.trim().toLowerCase();
    const source = currentOrder === 'alpha' ? endingsAlpha : currentOrder === 'freq' ? endingsFreq : endingsLen;
    renderList(source, q);
  });

  // Return refresh: called whenever the filter changes
  return function refresh(newData) {
    ({ endingMap, endingOccurrences, endingsAlpha, endingsFreq, endingsLen } = _buildEndingMaps(newData));
    buildEndingTab._endingMap         = endingMap;
    buildEndingTab._endingOccurrences = endingOccurrences;
    const q = document.getElementById('ending-search').value.trim().toLowerCase();
    const source = currentOrder === 'alpha' ? endingsAlpha : currentOrder === 'freq' ? endingsFreq : endingsLen;
    renderList(source, q);
    detailEl.innerHTML = '<p class="placeholder-msg">← Endung auswählen</p>';
  };
}

// ---------------------------------------------------------------------------
// Impure Rhymes tab
// ---------------------------------------------------------------------------

function buildImpureTab(data) {
  let _pairGroups  = new Map();
  let _sortMode    = 'freq';
  let _query       = '';
  let _selectedKey = null;

  function buildPairGroups(d) {
    const groups = new Map();
    for (const [word, entry] of Object.entries(d)) {
      for (const r of entry.rhymes) {
        const partnerEntry = d[r.word];
        if (!partnerEntry || entry.ending === partnerEntry.ending) continue;

        const words = [word, r.word].sort();
        const wpKey = words.join('::');
        const [w1, w2] = words;

        const e1 = (w1 === word) ? entry.ending : partnerEntry.ending;
        const e2 = (w1 === word) ? partnerEntry.ending : entry.ending;
        const epKey = [e1, e2].sort().join(' / ');

        if (!groups.has(epKey)) groups.set(epKey, new Map());
        const wordMap = groups.get(epKey);
        if (!wordMap.has(wpKey)) {
          wordMap.set(wpKey, { word1: w1, word2: w2, e1, e2, rhymes: [] });
        }
        if (word === w1) {
          wordMap.get(wpKey).rhymes.push(r);
        }
      }
    }
    return groups;
  }

  const list   = document.getElementById('impure-list');
  const detail = document.getElementById('impure-detail');

  function sortedKeys() {
    let keys = [..._pairGroups.keys()];
    if (_query) keys = keys.filter(k => k.includes(_query));
    if (_sortMode === 'alpha') {
      keys.sort((a, b) => a.localeCompare(b, 'de'));
    } else {
      keys.sort((a, b) => _pairGroups.get(b).size - _pairGroups.get(a).size);
    }
    return keys;
  }

  function renderList() {
    const keys = sortedKeys();
    list.innerHTML = keys.map(k => {
      const n      = _pairGroups.get(k).size;
      const active = k === _selectedKey ? ' active' : '';
      return `<li class="word-item${active}" data-pair-key="${esc(k)}">
        <span>${esc(k)}</span>
        <span class="badge bg-secondary float-end">${n}</span>
      </li>`;
    }).join('');
    if (_selectedKey && !keys.includes(_selectedKey)) {
      _selectedKey = null;
      detail.innerHTML = '<p class="placeholder-msg">← Endungspaar auswählen</p>';
    }
  }

  function renderDetail(epKey) {
    const wordMap = _pairGroups.get(epKey);
    if (!wordMap) return;

    const endingBadge = `<span class="ending-badge">${esc(epKey)}</span>`;
    const pairs = [...wordMap.values()].sort((a, b) => b.rhymes.length - a.rhymes.length);

    const allWorks = new Set(pairs.flatMap(({ rhymes }) => rhymes.map(r => workFromFile(r.file))));
    const multiWork = allWorks.size > 1;

    const pairsHtml = pairs.map(({ word1, word2, e1, e2, rhymes }) => {
      const workMap = new Map();
      for (const r of rhymes) {
        const work = workFromFile(r.file);
        if (!workMap.has(work)) workMap.set(work, new Map());
        const pairMap = workMap.get(work);
        const vKey = `${r.verse}↔${r.partner_verse}`;
        if (!pairMap.has(vKey)) {
          pairMap.set(vKey, { verse: r.verse, partnerVerse: r.partner_verse, mss: [] });
        }
        pairMap.get(vKey).mss.push({ sig: siglumFromFile(r.file), spelling: r.spelling });
      }
      const versePairsHtml = [...workMap.entries()]
        .sort(([a], [b]) => a.localeCompare(b, 'de'))
        .map(([work, pairMap]) => {
          const heading = multiWork ? `<span class="work-heading">${esc(labelForWork(work))}</span>` : '';
          const vpHtml = [...pairMap.values()].map(({ verse, partnerVerse, mss }) => {
            const msJson = JSON.stringify(mss).replace(/'/g, '&#39;');
            return `<span class="me-3 d-inline-flex align-items-center gap-1">
              <span>${esc(verse)}↔${esc(partnerVerse)}</span>
              <button class="ms-pill" data-mss='${msJson}'>${mss.length}&nbsp;Hs.</button>
            </span>`;
          }).join('');
          return heading + `<span class="sigla-list">${vpHtml}</span>`;
        }).join('');

      return `<div class="partner-row">
        <span>
          <a href="#" class="word-link partner-word" data-word="${esc(word1)}">${esc(word1)}</a>
          <span class="text-muted small">(${esc(e1)})</span>
          <span class="mx-1 text-muted">↔</span>
          <a href="#" class="word-link partner-word" data-word="${esc(word2)}">${esc(word2)}</a>
          <span class="text-muted small">(${esc(e2)})</span>
        </span><br>
        ${versePairsHtml}
      </div>`;
    }).join('');

    detail.innerHTML = endingBadge + pairsHtml;
  }

  list.addEventListener('click', e => {
    const li = e.target.closest('[data-pair-key]');
    if (!li) return;
    _selectedKey = li.dataset.pairKey;
    list.querySelectorAll('.word-item').forEach(el =>
      el.classList.toggle('active', el.dataset.pairKey === _selectedKey)
    );
    renderDetail(_selectedKey);
  });

  document.getElementById('impure-search').addEventListener('input', e => {
    _query = e.target.value.trim().toLowerCase();
    renderList();
  });

  document.getElementById('impure-sort-freq').addEventListener('click', () => {
    _sortMode = 'freq';
    document.getElementById('impure-sort-freq').classList.add('active');
    document.getElementById('impure-sort-alpha').classList.remove('active');
    renderList();
  });
  document.getElementById('impure-sort-alpha').addEventListener('click', () => {
    _sortMode = 'alpha';
    document.getElementById('impure-sort-alpha').classList.add('active');
    document.getElementById('impure-sort-freq').classList.remove('active');
    renderList();
  });

  _pairGroups = buildPairGroups(data);
  renderList();

  return function refresh(newData) {
    _pairGroups = buildPairGroups(newData);
    renderList();
    if (_selectedKey && _pairGroups.has(_selectedKey)) {
      renderDetail(_selectedKey);
    }
  };
}

// ---------------------------------------------------------------------------
// Statistics tab
// ---------------------------------------------------------------------------

const _charts = {};

function initStats(data) {
  const endingMap = buildEndingTab._endingMap;
  const endingOcc = buildEndingTab._endingOccurrences;

  // Summary metrics
  {
    const uniqueWords   = Object.keys(data).length;
    const uniqueEndings = endingMap.size;
    const workVerseSet = new Set();
    const msVerseSet   = new Set();
    for (const entry of Object.values(data)) {
      for (const r of entry.rhymes) {
        workVerseSet.add(workFromFile(r.file) + '|' + r.verse);
        msVerseSet.add(r.file + '|' + r.verse);
      }
    }
    const fmt = n => n.toLocaleString('de-DE');
    document.getElementById('stats-summary').innerHTML = `
      <div class="stat-card">
        <div class="stat-value">${fmt(uniqueWords)}</div>
        <div class="stat-label">Reimwörter</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">${fmt(uniqueEndings)}</div>
        <div class="stat-label">Reimendungen</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">${fmt(workVerseSet.size)}</div>
        <div class="stat-label">Verse <span style="font-size:.7rem;font-weight:400;color:#adb5bd">(${fmt(msVerseSet.size)} mit Hs.)</span></div>
      </div>
    `;
  }

  const BLUE   = 'rgba(13,110,253,.75)';
  const GREEN  = 'rgba(25,135,84,.75)';
  const ORANGE = 'rgba(253,126,20,.75)';
  const PURPLE = 'rgba(111,66,193,.75)';

  const chartDefaults = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: false } },
  };

  function makeChart(id, config) {
    _charts[id]?.destroy();
    _charts[id] = new Chart(document.getElementById(id), config);
  }

  // 1. Top 25 endings by total occurrences (divided by 2 to deduplicate)
  {
    const top25 = [...endingOcc.entries()]
      .sort(([, a], [, b]) => b - a)
      .slice(0, 25)
      .reverse();
    makeChart('chart-top-endings', {
      type: 'bar',
      data: {
        labels: top25.map(([e]) => e),
        datasets: [{ data: top25.map(([, c]) => Math.round(c / 2)), backgroundColor: BLUE }],
      },
      options: {
        ...chartDefaults,
        indexAxis: 'y',
        scales: {
          x: { title: { display: true, text: 'Reimbelege' } },
          y: { ticks: { font: { size: 11 }, autoSkip: false } },
        },
      },
    });
  }

  // 2. Unique rhyme pairs per work
  {
    const workSeen = {};
    const workCounts = new Map();
    for (const [word, entry] of Object.entries(data)) {
      for (const r of entry.rhymes) {
        const work = workFromFile(r.file);
        if (!workSeen[work]) workSeen[work] = new Set();
        const vkey = `${r.word}|${[r.verse, r.partner_verse].sort().join('↔')}`;
        if (!workSeen[work].has(vkey)) {
          workSeen[work].add(vkey);
          workCounts.set(work, (workCounts.get(work) || 0) + 1);
        }
      }
    }
    const sorted = [...workCounts.entries()]
      .map(([s, c]) => ({ s, c: Math.round(c / 2) }))
      .sort((a, b) => b.c - a.c);
    makeChart('chart-by-ms', {
      type: 'bar',
      data: {
        labels: sorted.map(d => d.s),
        datasets: [{ data: sorted.map(d => d.c), backgroundColor: GREEN }],
      },
      options: {
        ...chartDefaults,
        scales: {
          y: { title: { display: true, text: 'Reimpaare' } },
          x: { ticks: { font: { size: 11 } } },
        },
      },
    });
  }

  // 3. Distribution: how many endings have 1, 2, 3, 4, 5–9, 10+ words
  {
    const bucketLabels = ['1', '2', '3', '4', '5–9', '10+'];
    const buckets = Object.fromEntries(bucketLabels.map(l => [l, 0]));
    for (const [, words] of endingMap) {
      const n = words.length;
      const key = n === 1 ? '1' : n === 2 ? '2' : n === 3 ? '3' : n === 4 ? '4' : n <= 9 ? '5–9' : '10+';
      buckets[key]++;
    }
    makeChart('chart-distribution', {
      type: 'bar',
      data: {
        labels: bucketLabels,
        datasets: [{ data: bucketLabels.map(l => buckets[l]), backgroundColor: PURPLE }],
      },
      options: {
        ...chartDefaults,
        scales: {
          y: { title: { display: true, text: 'Anzahl Endungen' } },
          x: { title: { display: true, text: 'Wörter pro Endung' } },
        },
      },
    });
  }

  // 4. Top 20 most frequent rhyme pairs (unique verse pairs, canonical order)
  {
    const pairSet = new Set();
    for (const [word, entry] of Object.entries(data)) {
      for (const r of entry.rhymes) {
        const vkey = [r.verse, r.partner_verse].sort().join('↔');
        pairSet.add(`${[word, r.word].sort().join(' / ')}||${vkey}||${workFromFile(r.file)}`);
      }
    }
    const pairCounts = new Map();
    for (const k of pairSet) {
      const pair = k.split('||')[0];
      pairCounts.set(pair, (pairCounts.get(pair) || 0) + 1);
    }
    const top20 = [...pairCounts.entries()]
      .map(([pair, c]) => ({ pair, c }))
      .sort((a, b) => b.c - a.c)
      .slice(0, 20)
      .reverse();
    makeChart('chart-top-pairs', {
      type: 'bar',
      data: {
        labels: top20.map(d => d.pair),
        datasets: [{ data: top20.map(d => d.c), backgroundColor: ORANGE }],
      },
      options: {
        ...chartDefaults,
        indexAxis: 'y',
        scales: {
          x: { title: { display: true, text: 'Reimbelege' } },
          y: { ticks: { font: { size: 11 } } },
        },
      },
    });
  }
}

// ---------------------------------------------------------------------------
// Filter bar (offcanvas-based)
// ---------------------------------------------------------------------------

function buildFilterBar(groups) {
  // groups format: array of { WorkName:{ label: "string", groups: {label, sigla}}, … } objects
  function groupsForWork(work) {
    if (!Array.isArray(groups)) return groups[work] || [];
    return groups.filter(g => g[work]).map(g => g[work].groups);
  }

  // Inject offcanvas shell into body once
  let offcanvas = document.getElementById('corpus-offcanvas');
  if (!offcanvas) {
    offcanvas = document.createElement('div');
    offcanvas.id = 'corpus-offcanvas';
    offcanvas.className = 'offcanvas offcanvas-end';
    offcanvas.tabIndex = -1;
    offcanvas.innerHTML = `
      <div class="offcanvas-header border-bottom">
        <h6 class="offcanvas-title mb-0 fw-semibold">Handschriften</h6>
        <div class="d-flex gap-1 ms-auto me-2">
          <button id="corpus-all-btn"  class="btn btn-sm btn-outline-primary">Alle</button>
          <button id="corpus-none-btn" class="btn btn-sm btn-outline-secondary">Keine</button>
        </div>
        <button type="button" class="btn-close" data-bs-dismiss="offcanvas" aria-label="Schließen"></button>
      </div>
      <div class="offcanvas-body" id="corpus-body"></div>
    `;
    document.body.appendChild(offcanvas);
  }

  // Build/replace the filter button in the filter bar
  const filterBar = document.getElementById('ms-filter-bar');
  filterBar.innerHTML = `
    <div id="ms-filter-top">
      <button id="corpus-open-btn"
              data-bs-toggle="offcanvas" data-bs-target="#corpus-offcanvas"
              aria-controls="corpus-offcanvas">
        Handschriften <span id="ms-count"></span> ▾
      </button>
    </div>
  `;

  function syncCount() {
    document.getElementById('ms-count').textContent = `${_selected.size} / ${_allKeys.size}`;
  }

  function buildBody() {
    const body = document.getElementById('corpus-body');
    const multiWork = _allWorks.length > 1;
    body.innerHTML = _allWorks.map((work, wi) => {
      const mss  = _workMss[work];
      const wgs  = groupsForWork(work);

      const workHeader = multiWork ? `
        <div class="d-flex align-items-center gap-2 mb-2">
          <span class="fw-semibold">${esc(labelForWork(work))}</span>
          <button class="btn btn-sm btn-outline-primary  corpus-work-all  py-0" data-work="${esc(work)}" style="font-size:.7rem">Alle</button>
          <button class="btn btn-sm btn-outline-secondary corpus-work-none py-0" data-work="${esc(work)}" style="font-size:.7rem">Keine</button>
        </div>` : '';

      const groupsHtml = wgs.length ? `
        <div class="d-flex flex-wrap gap-1 mb-2">
          ${wgs.map(g => {
            const keys    = g.sigla.map(s => work + '|' + s).filter(k => _allKeys.has(k));
            const allOn   = keys.length > 0 && keys.every(k => _selected.has(k));
            const json    = JSON.stringify(g.sigla).replace(/'/g, '&#39;');
            return `<button class="corpus-group-btn${allOn ? ' active' : ''}"
                            data-work="${esc(work)}" data-sigla='${json}'>${esc(g.label)}</button>`;
          }).join('')}
        </div>` : '';

      const pillsHtml = mss.map(s => {
        const key = work + '|' + s;
        return `<button class="ms-filter-pill${_selected.has(key) ? ' active' : ''}"
                        data-key="${esc(key)}">${esc(s)}</button>`;
      }).join(' ');

      const sep = (multiWork && wi < _allWorks.length - 1) ? '<hr class="my-3">' : '';
      return `<div>${workHeader}${groupsHtml}<div class="d-flex flex-wrap gap-1">${pillsHtml}</div></div>${sep}`;
    }).join('');
  }

  buildBody();
  syncCount();

  // Event delegation on offcanvas body (persists across buildBody() calls)
  document.getElementById('corpus-body').addEventListener('click', e => {
    const pill      = e.target.closest('[data-key]');
    const workAll   = e.target.closest('.corpus-work-all');
    const workNone  = e.target.closest('.corpus-work-none');
    const groupBtn  = e.target.closest('.corpus-group-btn');

    if (pill) {
      const key = pill.dataset.key;
      if (_selected.has(key)) { _selected.delete(key); pill.classList.remove('active'); }
      else                    { _selected.add(key);    pill.classList.add('active');    }
    } else if (workAll) {
      _workMss[workAll.dataset.work].forEach(s => _selected.add(workAll.dataset.work + '|' + s));
      buildBody();
    } else if (workNone) {
      _workMss[workNone.dataset.work].forEach(s => _selected.delete(workNone.dataset.work + '|' + s));
      buildBody();
    } else if (groupBtn) {
      const work = groupBtn.dataset.work;
      const keys = JSON.parse(groupBtn.dataset.sigla).map(s => work + '|' + s).filter(k => _allKeys.has(k));
      const allOn = keys.every(k => _selected.has(k));
      keys.forEach(k => allOn ? _selected.delete(k) : _selected.add(k));
      buildBody();
    } else {
      return;
    }
    syncCount();
    _onFilterChange();
  });

  document.getElementById('corpus-all-btn').addEventListener('click', () => {
    _selected = new Set(_allKeys);
    buildBody();
    syncCount();
    _onFilterChange();
  });
  document.getElementById('corpus-none-btn').addEventListener('click', () => {
    _selected = new Set();
    buildBody();
    syncCount();
    _onFilterChange();
  });
}

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------

Promise.all([
  fetch('rhymes.json').then(r => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }),
  fetch('ms-groups.json').then(r => r.json()).catch(() => []),
])
  .then(([data, groups]) => {
    _rawData = data;
    _msGroups = groups;

    const workMap = {};
    for (const entry of Object.values(data)) {
      for (const r of entry.rhymes) {
        const w = workFromFile(r.file), s = siglumFromFile(r.file);
        if (!workMap[w]) workMap[w] = new Set();
        workMap[w].add(s);
      }
    }
    _allWorks = Object.keys(workMap).sort();
    _workMss  = Object.fromEntries(_allWorks.map(w => [w, [...workMap[w]].sort()]));
    _allKeys  = new Set(_allWorks.flatMap(w => _workMss[w].map(s => w + '|' + s)));
    _selected = new Set(_allKeys);

    _refreshWord   = buildWordTab(data);
    _refreshEnding = buildEndingTab(data);
    _refreshImpure = buildImpureTab(data);
    buildFilterBar(groups);
    document.getElementById('loading-overlay').style.display = 'none';
  })
  .catch(err => {
    document.getElementById('loading-overlay').innerHTML =
      `<div class="alert alert-danger">Fehler beim Laden: ${esc(err.message)}</div>`;
  });

// ---------------------------------------------------------------------------
// Dark mode toggle
// ---------------------------------------------------------------------------

(function () {
  const saved = localStorage.getItem('theme');
  if (saved) {
    document.documentElement.setAttribute('data-bs-theme', saved);
    const btn = document.getElementById('dark-mode-btn');
    if (btn) btn.textContent = saved === 'dark' ? '☾' : '☀︎';
  }
})();

document.getElementById('dark-mode-btn').addEventListener('click', () => {
  const html = document.documentElement;
  const isDark = html.getAttribute('data-bs-theme') === 'dark';
  html.setAttribute('data-bs-theme', isDark ? 'light' : 'dark');
  document.getElementById('dark-mode-btn').textContent = isDark ? '☀︎' : '☾';
  localStorage.setItem('theme', isDark ? 'light' : 'dark');
});
