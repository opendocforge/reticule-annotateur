(() => {
  'use strict';

  const CRITERIA = [
    { code: 'atypical_pigment_network', num: 1, key: '1', weight: 2, label: 'Réseau pigmentaire atypique' },
    { code: 'blue_white_veil',          num: 2, key: '2', weight: 2, label: 'Voile bleu-blanc' },
    { code: 'atypical_vascular_pattern',num: 3, key: '3', weight: 2, label: 'Vaisseaux atypiques' },
    { code: 'irregular_streaks',        num: 4, key: '4', weight: 1, label: 'Stries irrégulières / pseudopodes' },
    { code: 'irregular_dots_globules',  num: 5, key: '5', weight: 1, label: 'Points ou globules irréguliers' },
    { code: 'irregular_blotches',       num: 6, key: '6', weight: 1, label: 'Taches pigmentaires irrégulières' },
    { code: 'regression_structures',    num: 7, key: '7', weight: 1, label: 'Structures de régression' },
  ];

  const COLORS = [
    { code: 'white',       key: 'a', label: 'Blanc',      hex: '#f8fafc' },
    { code: 'red',         key: 'b', label: 'Rouge',      hex: '#dc2626' },
    { code: 'light_brown', key: 'c', label: 'Brun clair', hex: '#b8834a' },
    { code: 'dark_brown',  key: 'd', label: 'Brun foncé', hex: '#5a3219' },
    { code: 'blue_gray',   key: 'e', label: 'Bleu-gris',  hex: '#64748b' },
    { code: 'black',       key: 'f', label: 'Noir',       hex: '#09090b' },
  ];

  const STRUCTURES = [
    { code: 'pigment_network',    label: 'Réseau pigmentaire' },
    { code: 'structureless_areas',label: 'Aires sans structure' },
    { code: 'branched_streaks',   label: 'Stries ramifiées' },
    { code: 'dots',               label: 'Points' },
    { code: 'globules',           label: 'Globules' },
  ];

  const CONF_FR = { high: 'haute', moderate: 'modérée', low: 'faible' };
  const PREFS_KEY = 'reticule_pwa_prefs_v1';

  const state = {
    batchId: 'pilot-30-isic-cc0',
    batchTitle: '',
    batchModel: 'Gemini Pro',
    items: [],
    validations: {}, // isic_id -> saved record
    idx: 0,
    draft: null,
    caseEnteredAt: Date.now(),
    blindMode: false,
    revealedInBlind: false,
    showPins: true,
    placingCrit: null,
    annotator: 'medecin_generaliste',
    theme: 'dark',
    zoom: 1,
    panX: 0,
    panY: 0,
  };

  // ── Helpers ──────────────────────────────────────────────────
  const $ = (id) => document.getElementById(id);
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const sortedCopy = (arr) => [...new Set(arr || [])].sort();

  function storageKeyForBatch(batchId) {
    return `reticule_pwa_val_${batchId}`;
  }

  function loadPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
      if (typeof p.blindMode === 'boolean') state.blindMode = p.blindMode;
      if (typeof p.annotator === 'string' && p.annotator.trim()) state.annotator = p.annotator.trim();
      if (p.theme === 'light' || p.theme === 'dark') state.theme = p.theme;
    } catch (_) {}
    applyTheme();
  }

  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({
        blindMode: state.blindMode,
        annotator: state.annotator,
        theme: state.theme,
      }));
    } catch (_) {}
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', state.theme === 'light' ? '#f4f6f8' : '#0c1015');
    const lbl = $('theme-label');
    if (lbl) lbl.textContent = state.theme === 'light' ? 'Clair' : 'Sombre';
  }

  function loadValidations(batchId) {
    const merged = {};
    const keys = batchId === 'pilot-30-isic-cc0'
      ? [storageKeyForBatch(batchId)]
      : [storageKeyForBatch('pilot-30-isic-cc0'), storageKeyForBatch(batchId)];
    for (const k of keys) {
      try {
        const parsed = JSON.parse(localStorage.getItem(k) || '{}');
        if (parsed && typeof parsed === 'object') Object.assign(merged, parsed);
      } catch (_) {}
    }
    return merged;
  }

  function persistValidations() {
    try {
      localStorage.setItem(storageKeyForBatch(state.batchId), JSON.stringify(state.validations));
    } catch (_) {
      toast('Stockage local plein : pensez à exporter le JSONL');
    }
  }

  let toastTimer = null;
  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
  }

  function blankDraft(isicId) {
    const criteria = {};
    CRITERIA.forEach((c) => { criteria[c.code] = false; });
    return {
      isic_id: isicId,
      criteria,
      colors: [],
      differential_structures: [],
      asymmetry_axes: 0,
      abrupt_border_segments: 0,
      points: {},
      notes: '',
    };
  }

  function draftFromPreannotation(item) {
    const d = blankDraft(item.isic_id);
    const pre = item.preannotation;
    if (!pre) return d;
    CRITERIA.forEach((c) => {
      d.criteria[c.code] = Boolean(pre.criteria && pre.criteria[c.code]);
    });
    d.colors = sortedCopy(pre.colors);
    d.differential_structures = sortedCopy(pre.differential_structures);
    d.asymmetry_axes = Number(pre.asymmetry_axes || 0);
    d.abrupt_border_segments = Number(pre.abrupt_border_segments || 0);
    d.points = clone(pre.points || {});
    return d;
  }

  function diffFromPreannotation(draft, pre) {
    if (!pre) return [];
    const changed = [];
    CRITERIA.forEach((c) => {
      const a = Boolean(draft.criteria[c.code]);
      const b = Boolean(pre.criteria && pre.criteria[c.code]);
      if (a !== b) changed.push(`criteria.${c.code}`);
    });
    if (JSON.stringify(sortedCopy(draft.colors)) !== JSON.stringify(sortedCopy(pre.colors))) {
      changed.push('colors');
    }
    if (JSON.stringify(sortedCopy(draft.differential_structures)) !== JSON.stringify(sortedCopy(pre.differential_structures))) {
      changed.push('differential_structures');
    }
    if (Number(draft.asymmetry_axes) !== Number(pre.asymmetry_axes || 0)) {
      changed.push('asymmetry_axes');
    }
    if (Number(draft.abrupt_border_segments) !== Number(pre.abrupt_border_segments || 0)) {
      changed.push('abrupt_border_segments');
    }
    const prePts = pre.points || {};
    const curPts = draft.points || {};
    const allPtKeys = new Set([...Object.keys(prePts), ...Object.keys(curPts)]);
    for (const k of allPtKeys) {
      const p1 = prePts[k];
      const p2 = curPts[k];
      if (!p1 && !p2) continue;
      if (!p1 || !p2 || Math.hypot(p1[0] - p2[0], p1[1] - p2[1]) > 0.02) {
        changed.push(`points.${k}`);
      }
    }
    return changed;
  }

  function computeScores(d) {
    let s7 = 0;
    CRITERIA.forEach((c) => {
      if (d.criteria[c.code]) s7 += c.weight;
    });
    const s3 =
      (d.asymmetry_axes >= 1 ? 1 : 0) +
      (d.criteria.atypical_pigment_network ? 1 : 0) +
      (d.criteria.blue_white_veil || d.criteria.regression_structures ? 1 : 0);
    const cCount = (d.colors || []).length;
    const dCount = (d.differential_structures || []).length;
    const tdsCenti = 130 * Number(d.asymmetry_axes || 0) + 10 * Number(d.abrupt_border_segments || 0) + 50 * cCount + 50 * dCount;
    return { s7, s3, tdsCenti };
  }

  function formatFrenchDecimal(centi) {
    return (centi / 100).toFixed(2).replace('.', ',');
  }

  // ── Batch Loading ────────────────────────────────────────────
  function initBatch(bundle, customSource = false) {
    if (!bundle || !Array.isArray(bundle.items) || bundle.items.length === 0) {
      toast('Format de lot invalide (champ items manquant)');
      return;
    }
    state.batchId = bundle.batch_id || (customSource ? `custom-${bundle.count || bundle.items.length}` : 'pilot-30-isic-cc0');
    state.batchTitle = bundle.title || `Lot de ${bundle.items.length} images`;
    state.batchModel = bundle.model || 'Gemini Pro';
    state.items = bundle.items;
    state.validations = loadValidations(state.batchId);

    const firstUnvalidated = state.items.findIndex((it) => !state.validations[it.isic_id]);
    loadCase(firstUnvalidated >= 0 ? firstUnvalidated : 0);
  }

  async function boot() {
    loadPrefs();
    $('annotator-input').value = state.annotator;
    bindEvents();

    // Check if user previously loaded a custom batch
    let loaded = false;
    try {
      const savedCustom = localStorage.getItem('reticule_pwa_custom_batch_v1');
      if (savedCustom) {
        initBatch(JSON.parse(savedCustom), true);
        loaded = true;
      }
    } catch (_) {}

    if (!loaded) {
      try {
        const resp = await fetch('data/lot_preannote.json');
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const bundle = await resp.json();
        initBatch(bundle, false);
      } catch (err) {
        $('ai-rationale').textContent = `Impossible de charger le lot pré-annoté (${err.message}). Utilisez le menu Export ☰ pour charger un fichier .json.`;
      }
    }

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  // ── Case Navigation ──────────────────────────────────────────
  function loadCase(index) {
    if (!state.items.length) return;
    const i = Math.max(0, Math.min(state.items.length - 1, index));
    state.idx = i;
    state.placingCrit = null;
    state.revealedInBlind = false;
    state.caseEnteredAt = Date.now();
    resetZoom();

    const item = state.items[i];
    const saved = state.validations[item.isic_id];
    if (saved) {
      state.draft = {
        isic_id: item.isic_id,
        criteria: clone(saved.criteria),
        colors: sortedCopy(saved.colors),
        differential_structures: sortedCopy(saved.differential_structures),
        asymmetry_axes: Number(saved.asymmetry_axes || 0),
        abrupt_border_segments: Number(saved.abrupt_border_segments || 0),
        points: clone(saved.points || {}),
        notes: saved.notes || '',
      };
      state.revealedInBlind = true;
    } else if (state.blindMode) {
      state.draft = blankDraft(item.isic_id);
    } else {
      state.draft = draftFromPreannotation(item);
    }

    // Load image with remote fallback
    const img = $('lesion-img');
    img.dataset.fallbackUsed = '';
    img.src = item.image_url || item.remote_image_url || '';
    img.onerror = () => {
      if (!img.dataset.fallbackUsed && item.remote_image_url && img.src !== item.remote_image_url) {
        img.dataset.fallbackUsed = '1';
        img.src = item.remote_image_url;
      }
    };

    // Preload next image silently for instant clinic flow
    const nextItem = state.items[i + 1];
    if (nextItem && (nextItem.image_url || nextItem.remote_image_url)) {
      const preImg = new Image();
      preImg.src = nextItem.image_url || nextItem.remote_image_url;
    }

    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function isAiVisible() {
    return !state.blindMode || state.revealedInBlind;
  }

  // ── Rendering ────────────────────────────────────────────────
  function render() {
    const item = state.items[state.idx];
    if (!item || !state.draft) return;
    const pre = item.preannotation || null;
    const saved = state.validations[item.isic_id] || null;
    const aiVisible = isAiVisible();
    const diffs = pre ? diffFromPreannotation(state.draft, pre) : [];

    // Header & progress
    const doneCount = state.items.filter((it) => Boolean(state.validations[it.isic_id])).length;
    const pct = state.items.length ? Math.round((doneCount / state.items.length) * 100) : 0;
    $('case-counter').textContent = `${state.idx + 1} / ${state.items.length}`;
    $('progress-fill').style.width = `${pct}%`;
    $('progress-bar').setAttribute('aria-valuenow', String(pct));

    const blindBtn = $('btn-blind-mode');
    blindBtn.classList.toggle('blind-on', state.blindMode);
    $('mode-label').textContent = state.blindMode ? 'Aveugle' : 'Pré-annoté';

    // Clinical metadata (strictly blind to diagnosis)
    $('meta-id').textContent = item.isic_id;
    const clinParts = [
      item.site,
      item.age !== '' && item.age !== null && item.age !== undefined ? `${item.age} ans` : '',
      item.sex,
      item.license || 'CC-0',
    ].filter(Boolean);
    $('meta-clinical').textContent = clinParts.length ? ` · ${clinParts.join(' · ')}` : '';

    // Status badge
    const stEl = $('case-status');
    if (saved) {
      if (saved.modified_from_preannotation) {
        stEl.className = 'status-badge modified';
        stEl.textContent = 'Corrigé ✓';
      } else {
        stEl.className = 'status-badge validated';
        stEl.textContent = 'Confirmé ✓';
      }
    } else {
      stEl.className = 'status-badge pending';
      stEl.textContent = 'À relire';
    }

    // AI card
    $('ai-visible').classList.toggle('hidden', !aiVisible);
    $('ai-hidden').classList.toggle('hidden', aiVisible);
    if (pre) {
      $('ai-model-label').textContent = `Pré-annotation ${state.batchModel}`;
      $('ai-conf').textContent = `Confiance : ${CONF_FR[pre.confidence] || pre.confidence || 'modérée'}`;
      $('ai-rationale').textContent = pre.rationale_fr || 'Aucune description disponible.';
    } else {
      $('ai-rationale').textContent = 'Aucune pré-annotation IA pour cette image.';
    }

    // Live deterministic scores
    const { s7, s3, tdsCenti } = computeScores(state.draft);
    const s7El = $('score-7pt');
    s7El.textContent = `${s7} / 10`;
    s7El.className = `score-val ${s7 >= 3 ? 'alert' : 'ok'}`;

    const s3El = $('score-3pt');
    s3El.textContent = `${s3} / 3`;
    s3El.className = `score-val ${s3 >= 2 ? 'alert' : 'ok'}`;

    const tdsEl = $('score-tds');
    tdsEl.textContent = formatFrenchDecimal(tdsCenti);
    tdsEl.className = `score-val ${tdsCenti > 545 ? 'high' : tdsCenti >= 475 ? 'alert' : 'ok'}`;

    // Placing banner
    const banner = $('placing-banner');
    const frame = $('viewer-frame');
    if (state.placingCrit) {
      const cObj = CRITERIA.find((c) => c.code === state.placingCrit);
      banner.classList.remove('hidden');
      frame.classList.add('placing');
      $('placing-label').textContent = `Touchez la lésion : repère ${cObj.num} (${cObj.label})`;
    } else {
      banner.classList.add('hidden');
      frame.classList.remove('placing');
    }

    // 7-point list
    const critList = $('crit-list');
    critList.innerHTML = '';
    CRITERIA.forEach((c) => {
      const on = Boolean(state.draft.criteria[c.code]);
      const aiOn = Boolean(aiVisible && pre && pre.criteria && pre.criteria[c.code]);
      const modified = aiVisible && pre && on !== aiOn;
      const unchangedAi = aiVisible && !saved && on && aiOn;
      const hasPin = Boolean(state.draft.points && state.draft.points[c.code]);

      const row = document.createElement('div');
      row.className = 'crit-row' +
        (on ? ' on' : '') +
        (unchangedAi ? ' from-ai' : '') +
        (!on && aiOn ? ' diff-removed' : '');
      row.setAttribute('role', 'checkbox');
      row.setAttribute('aria-checked', String(on));
      row.tabIndex = 0;

      let badgeHtml = '';
      if (aiVisible && pre) {
        if (modified && on) badgeHtml = '<span class="mini-tag mod">+ Ajouté</span>';
        else if (modified && !on) badgeHtml = '<span class="mini-tag mod">Retiré (IA : oui)</span>';
        else if (aiOn && !saved) badgeHtml = '<span class="mini-tag ai">Pré-proposé IA</span>';
      }

      row.innerHTML = `
        <span class="crit-num">${c.num}</span>
        <div class="crit-body">
          <span class="crit-name">${c.label}</span>
          <span class="crit-meta">+${c.weight} pt${c.weight > 1 ? 's' : ''} ${badgeHtml}</span>
        </div>
      `;

      row.addEventListener('click', (e) => {
        if (e.target.closest('.pin-btn')) return;
        toggleCriterion(c.code);
      });
      row.addEventListener('keydown', (e) => {
        if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggleCriterion(c.code); }
      });

      if (on) {
        const pinBtn = document.createElement('button');
        pinBtn.type = 'button';
        pinBtn.className = 'pin-btn' +
          (hasPin ? ' has-pin' : '') +
          (state.placingCrit === c.code ? ' placing-now' : '');
        pinBtn.title = hasPin ? 'Déplacer le repère sur la photo' : 'Placer un repère sur la photo';
        pinBtn.textContent = '📍';
        pinBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          state.placingCrit = state.placingCrit === c.code ? null : c.code;
          state.showPins = true;
          render();
        });
        row.appendChild(pinBtn);
      }

      critList.appendChild(row);
    });

    // Colors grid
    const colorGrid = $('color-grid');
    colorGrid.innerHTML = '';
    const aiColors = new Set(aiVisible && pre ? (pre.colors || []) : []);
    COLORS.forEach((col) => {
      const on = state.draft.colors.includes(col.code);
      const unchangedAi = aiVisible && !saved && on && aiColors.has(col.code);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'color-chip' + (on ? ' on' : '') + (unchangedAi ? ' from-ai' : '');
      btn.innerHTML = `<span class="swatch" style="background:${col.hex}"></span><span>${col.label}</span>`;
      btn.addEventListener('click', () => toggleColor(col.code));
      colorGrid.appendChild(btn);
    });
    const cLen = state.draft.colors.length;
    $('colors-count').textContent = `${cLen} couleur${cLen > 1 ? 's' : ''}`;

    // Asymmetry A
    document.querySelectorAll('#asym-group .seg-btn').forEach((btn) => {
      const val = Number(btn.dataset.a);
      const on = state.draft.asymmetry_axes === val;
      const unchangedAi = aiVisible && !saved && pre && on && Number(pre.asymmetry_axes) === val;
      btn.className = 'seg-btn' + (on ? ' on' : '') + (unchangedAi ? ' from-ai' : '');
    });

    // Borders B (0..8 clickable pills)
    const borderGrid = $('border-grid');
    borderGrid.innerHTML = '';
    for (let b = 0; b <= 8; b += 1) {
      const on = state.draft.abrupt_border_segments === b;
      const unchangedAi = aiVisible && !saved && pre && on && Number(pre.abrupt_border_segments) === b;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'b-cell' + (on ? ' on' : '') + (unchangedAi ? ' from-ai' : '');
      btn.textContent = String(b);
      btn.addEventListener('click', () => {
        state.draft.abrupt_border_segments = b;
        render();
      });
      borderGrid.appendChild(btn);
    }
    $('ab-summary').textContent = `A = ${state.draft.asymmetry_axes} · B = ${state.draft.abrupt_border_segments}/8`;

    // Differential structures D
    const structList = $('struct-list');
    structList.innerHTML = '';
    const aiStructs = new Set(aiVisible && pre ? (pre.differential_structures || []) : []);
    STRUCTURES.forEach((st) => {
      const on = state.draft.differential_structures.includes(st.code);
      const unchangedAi = aiVisible && !saved && on && aiStructs.has(st.code);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'struct-chip' + (on ? ' on' : '') + (unchangedAi ? ' from-ai' : '');
      btn.textContent = st.label;
      btn.addEventListener('click', () => toggleStructure(st.code));
      structList.appendChild(btn);
    });
    $('struct-count').textContent = `${state.draft.differential_structures.length} / 5`;

    // Note
    const noteEl = $('note-input');
    if (noteEl.value !== (state.draft.notes || '')) {
      noteEl.value = state.draft.notes || '';
    }

    // Pins on photo
    renderPins(pre, aiVisible);

    // Bottom primary button label
    const saveBtn = $('btn-save-next');
    const saveLbl = $('save-label');
    if (state.blindMode && !state.revealedInBlind) {
      saveBtn.className = 'btn-primary corrected';
      saveLbl.textContent = 'Valider (aveugle) & suivante ✓';
    } else if (diffs.length > 0) {
      saveBtn.className = 'btn-primary corrected';
      saveLbl.textContent = `Valider corrections (${diffs.length}) & suivante ✓`;
    } else {
      saveBtn.className = 'btn-primary';
      saveLbl.textContent = 'Tout confirmer & suivante ✓';
    }

    $('btn-toggle-pins').classList.toggle('active', state.showPins);
    $('btn-zoom').textContent = `${state.zoom}×`;
  }

  function renderPins(pre, aiVisible) {
    const layer = $('pins-layer');
    layer.innerHTML = '';
    if (!state.showPins) return;
    const prePts = (pre && pre.points) || {};
    Object.entries(state.draft.points || {}).forEach(([code, pt]) => {
      if (!state.draft.criteria[code] || !Array.isArray(pt) || pt.length < 2) return;
      const cObj = CRITERIA.find((c) => c.code === code);
      if (!cObj) return;
      const dot = document.createElement('div');
      const p0 = prePts[code];
      const moved = !aiVisible || !p0 || Math.hypot(p0[0] - pt[0], p0[1] - pt[1]) > 0.02;
      dot.className = 'pin-dot' +
        (moved ? ' edited' : '') +
        (state.placingCrit === code ? ' active-pin' : '');
      dot.style.left = `${pt[0] * 100}%`;
      dot.style.top = `${pt[1] * 100}%`;
      dot.textContent = String(cObj.num);
      layer.appendChild(dot);
    });
  }

  // ── Draft Mutations ──────────────────────────────────────────
  function toggleCriterion(code) {
    const next = !state.draft.criteria[code];
    state.draft.criteria[code] = next;
    if (!next) {
      delete state.draft.points[code];
      if (state.placingCrit === code) state.placingCrit = null;
    } else {
      // Restore AI pin if available and visible
      const item = state.items[state.idx];
      if (isAiVisible() && item.preannotation && item.preannotation.points && item.preannotation.points[code]) {
        state.draft.points[code] = clone(item.preannotation.points[code]);
      }
    }
    render();
  }

  function toggleColor(code) {
    const idx = state.draft.colors.indexOf(code);
    if (idx >= 0) state.draft.colors.splice(idx, 1);
    else state.draft.colors.push(code);
    state.draft.colors.sort();
    render();
  }

  function toggleStructure(code) {
    const idx = state.draft.differential_structures.indexOf(code);
    if (idx >= 0) state.draft.differential_structures.splice(idx, 1);
    else state.draft.differential_structures.push(code);
    state.draft.differential_structures.sort();
    render();
  }

  function saveAndNext() {
    const item = state.items[state.idx];
    if (!item || !state.draft) return;
    const pre = item.preannotation || null;
    const diffs = diffFromPreannotation(state.draft, pre);
    const mode = state.blindMode
      ? (state.revealedInBlind ? 'blind_then_revealed' : 'blind_first')
      : 'preannotated';

    const record = {
      isic_id: item.isic_id,
      criteria: clone(state.draft.criteria),
      colors: sortedCopy(state.draft.colors),
      differential_structures: sortedCopy(state.draft.differential_structures),
      asymmetry_axes: Number(state.draft.asymmetry_axes || 0),
      abrupt_border_segments: Number(state.draft.abrupt_border_segments || 0),
      points: clone(state.draft.points || {}),
      notes: (state.draft.notes || '').trim(),
      annotator: state.annotator || 'medecin_generaliste',
      mode,
      modified_from_preannotation: diffs.length > 0,
      changed_fields: diffs,
      review_duration_ms: Math.max(0, Date.now() - state.caseEnteredAt),
      saved_at: new Date().toISOString(),
      preannotation: pre ? clone(pre) : null,
    };

    state.validations[item.isic_id] = record;
    persistValidations();

    // Advance to next unvalidated image after current, or simply next
    const nextUnval = state.items.findIndex((it, k) => k > state.idx && !state.validations[it.isic_id]);
    const anyUnval = state.items.findIndex((it) => !state.validations[it.isic_id]);
    if (nextUnval >= 0) {
      toast(diffs.length > 0 ? 'Corrections enregistrées ✓' : 'Pré-annotation confirmée ✓');
      loadCase(nextUnval);
    } else if (anyUnval >= 0) {
      toast('Enregistré ✓ — retour sur un cas restant');
      loadCase(anyUnval);
    } else {
      render();
      toast(`Lot terminé (${state.items.length}/${state.items.length}) ✓ Pensez à exporter le JSONL !`);
      openMenu();
    }
  }

  function skipToNextPending() {
    if (!state.items.length) return;
    const nextUnval = state.items.findIndex((it, k) => k > state.idx && !state.validations[it.isic_id]);
    if (nextUnval >= 0) { loadCase(nextUnval); return; }
    const wrap = state.items.findIndex((it) => !state.validations[it.isic_id]);
    if (wrap >= 0 && wrap !== state.idx) { loadCase(wrap); return; }
    loadCase((state.idx + 1) % state.items.length);
  }

  // ── Zoom, Pan & Pin Placement ────────────────────────────────
  function applyTransform() {
    const stage = $('stage-transform');
    stage.style.transform = `translate(${state.panX}px, ${state.panY}px) scale(${state.zoom})`;
    stage.style.setProperty('--inv-zoom', String(1 / state.zoom));
    $('btn-zoom').textContent = `${state.zoom}×`;
  }

  function resetZoom() {
    state.zoom = 1;
    state.panX = 0;
    state.panY = 0;
    applyTransform();
  }

  function cycleZoom() {
    if (state.zoom === 1) state.zoom = 2;
    else if (state.zoom === 2) state.zoom = 3;
    else { resetZoom(); return; }
    applyTransform();
  }

  function handlePlacePin(clientX, clientY) {
    if (!state.placingCrit) return false;
    const rect = $('lesion-img').getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    const x = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
    state.draft.points[state.placingCrit] = [Number(x.toFixed(4)), Number(y.toFixed(4))];
    const cObj = CRITERIA.find((c) => c.code === state.placingCrit);
    state.placingCrit = null;
    toast(`Repère ${cObj ? cObj.num : ''} placé ✓`);
    render();
    return true;
  }

  function setupViewerGestures() {
    const frame = $('viewer-frame');
    let dragging = false;
    let movedDist = 0;
    let startX = 0;
    let startY = 0;
    let origPanX = 0;
    let origPanY = 0;
    let lastTap = 0;

    frame.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.viewer-hud') || e.target.closest('.placing-banner')) return;
      dragging = true;
      movedDist = 0;
      startX = e.clientX;
      startY = e.clientY;
      origPanX = state.panX;
      origPanY = state.panY;
      frame.setPointerCapture(e.pointerId);
    });

    frame.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      movedDist = Math.hypot(dx, dy);
      if (state.zoom > 1 && !state.placingCrit) {
        const limit = 160 * state.zoom;
        state.panX = Math.max(-limit, Math.min(limit, origPanX + dx));
        state.panY = Math.max(-limit, Math.min(limit, origPanY + dy));
        applyTransform();
      }
    });

    frame.addEventListener('pointerup', (e) => {
      if (!dragging) return;
      dragging = false;
      if (movedDist < 8) {
        if (state.placingCrit) {
          handlePlacePin(e.clientX, e.clientY);
          return;
        }
        const now = Date.now();
        if (now - lastTap < 300) {
          if (state.zoom === 1) { state.zoom = 2; applyTransform(); }
          else resetZoom();
          lastTap = 0;
        } else {
          lastTap = now;
        }
      }
    });
  }

  // ── Modals, Stats, Export/Import & Cohen's Kappa ─────────────
  function openModal(id) {
    $(id).classList.add('open');
  }
  function closeModal(id) {
    $(id).classList.remove('open');
  }

  function openCasePicker() {
    const grid = $('case-grid');
    grid.innerHTML = '';
    state.items.forEach((it, idx) => {
      const saved = state.validations[it.isic_id];
      const tile = document.createElement('button');
      tile.type = 'button';
      tile.className = 'case-tile' +
        (idx === state.idx ? ' current' : '') +
        (saved ? ' done' : '') +
        (saved && saved.modified_from_preannotation ? ' mod' : '');
      tile.textContent = saved ? `${idx + 1}✓` : String(idx + 1);
      tile.title = it.isic_id;
      tile.addEventListener('click', () => {
        closeModal('modal-cases');
        loadCase(idx);
      });
      grid.appendChild(tile);
    });
    openModal('modal-cases');
    const cur = grid.querySelector('.case-tile.current');
    if (cur) cur.scrollIntoView({ block: 'center', behavior: 'instant' });
  }

  function openMenu() {
    const vals = state.items.map((it) => state.validations[it.isic_id]).filter(Boolean);
    const total = state.items.length;
    $('kpi-done').textContent = `${vals.length} / ${total}`;
    if (vals.length > 0) {
      const modCount = vals.filter((v) => v.modified_from_preannotation).length;
      $('kpi-mod').textContent = `${Math.round((modCount / vals.length) * 100)} %`;
      const times = vals.map((v) => v.review_duration_ms || 0).filter((t) => t > 0).sort((a, b) => a - b);
      const med = times.length ? times[Math.floor(times.length / 2)] : 0;
      $('kpi-time').textContent = med ? `${Math.max(1, Math.round(med / 1000))} s` : '–';
    } else {
      $('kpi-mod').textContent = '–';
      $('kpi-time').textContent = '–';
    }
    openModal('modal-menu');
  }

  async function exportJsonl() {
    const ordered = state.items.map((it) => state.validations[it.isic_id]).filter(Boolean);
    if (!ordered.length) {
      toast('Aucun cas validé à exporter pour le moment');
      return;
    }
    const content = ordered.map((rec) => JSON.stringify(rec)).join('\n') + '\n';
    const stamp = new Date().toISOString().slice(0, 10);
    const safeName = (state.annotator || 'medecin').replace(/[^a-zA-Z0-9_-]+/g, '_');
    const filename = `reticule_${safeName}_${stamp}.jsonl`;

    // Native smartphone share sheet when supported
    if (navigator.share && typeof File !== 'undefined') {
      try {
        const file = new File([content], filename, { type: 'application/x-ndjson' });
        if (!navigator.canShare || navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: 'Annotations dermoscopiques Réticule',
            text: `${ordered.length} lésions validées (${state.batchId})`,
            files: [file],
          });
          toast(`Export partagé (${ordered.length} cas) ✓`);
          return;
        }
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    // Standard download fallback
    const blob = new Blob([content], { type: 'application/x-ndjson;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(`Fichier ${filename} téléchargé (${ordered.length} cas) ✓`);
  }

  function parseJsonl(text) {
    const map = {};
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const obj = JSON.parse(line);
      if (obj && obj.isic_id) map[obj.isic_id] = obj;
    }
    return map;
  }

  function cohenKappa(a, b) {
    const n = a.length;
    if (!n) return NaN;
    let agree = 0;
    let sumA = 0;
    let sumB = 0;
    for (let i = 0; i < n; i += 1) {
      if (a[i] === b[i]) agree += 1;
      if (a[i]) sumA += 1;
      if (b[i]) sumB += 1;
    }
    const po = agree / n;
    const pa = sumA / n;
    const pb = sumB / n;
    const pe = pa * pb + (1 - pa) * (1 - pb);
    if (Math.abs(1 - pe) < 1e-9) return po === 1 ? 1 : 0;
    return (po - pe) / (1 - pe);
  }

  function renderKappaTable(mapA, mapB, labelA, labelB) {
    const common = Object.keys(mapA).filter((id) => Boolean(mapB[id]));
    const out = $('kappa-result');
    if (!common.length) {
      out.textContent = 'Aucune image validée en commun pour calculer le kappa.';
      return;
    }
    let rows = '';
    CRITERIA.forEach((c) => {
      const va = common.map((id) => Boolean(mapA[id].criteria && mapA[id].criteria[c.code]));
      const vb = common.map((id) => Boolean(mapB[id].criteria && mapB[id].criteria[c.code]));
      const agree = Math.round((va.filter((x, i) => x === vb[i]).length / common.length) * 100);
      const k = cohenKappa(va, vb);
      rows += `<tr><td>${c.num}. ${c.label}</td><td>${agree} %</td><td><b>${k.toFixed(2)}</b></td></tr>`;
    });
    const plural = common.length > 1 ? 's' : '';
    out.innerHTML = `
      <div style="margin-bottom:6px;"><b>${common.length}</b> image${plural} commune${plural} (${labelA} vs ${labelB})</div>
      <table class="kappa-table">
        <thead><tr><th>Critère</th><th>Accord</th><th>κ</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  }

  // ── Event Binding ────────────────────────────────────────────
  function bindEvents() {
    setupViewerGestures();

    $('btn-case-picker').addEventListener('click', openCasePicker);
    $('btn-menu').addEventListener('click', openMenu);
    $('btn-prev').addEventListener('click', () => loadCase(state.idx - 1));
    $('btn-skip').addEventListener('click', skipToNextPending);
    $('btn-save-next').addEventListener('click', saveAndNext);
    $('btn-zoom').addEventListener('click', cycleZoom);
    $('btn-toggle-pins').addEventListener('click', () => {
      state.showPins = !state.showPins;
      render();
    });
    $('btn-cancel-place').addEventListener('click', () => {
      state.placingCrit = null;
      render();
    });

    $('btn-blind-mode').addEventListener('click', () => {
      state.blindMode = !state.blindMode;
      savePrefs();
      const item = state.items[state.idx];
      if (item && !state.validations[item.isic_id]) {
        state.revealedInBlind = false;
        state.draft = state.blindMode ? blankDraft(item.isic_id) : draftFromPreannotation(item);
      }
      toast(state.blindMode ? 'Mode aveugle activé (anti-biais IA)' : 'Mode pré-annoté activé');
      render();
    });

    $('btn-reveal-ai').addEventListener('click', () => {
      state.revealedInBlind = true;
      render();
    });

    document.querySelectorAll('#asym-group .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.draft.asymmetry_axes = Number(btn.dataset.a);
        render();
      });
    });

    $('note-input').addEventListener('input', (e) => {
      if (state.draft) state.draft.notes = e.target.value;
    });

    $('annotator-input').addEventListener('change', (e) => {
      state.annotator = e.target.value.trim() || 'medecin_generaliste';
      savePrefs();
      toast(`Annotateur : ${state.annotator}`);
    });

    $('btn-export-jsonl').addEventListener('click', exportJsonl);

    $('btn-import-jsonl').addEventListener('click', () => $('file-import-jsonl').click());
    $('file-import-jsonl').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        const imported = parseJsonl(await f.text());
        Object.assign(state.validations, imported);
        persistValidations();
        toast(`${Object.keys(imported).length} annotations importées ✓`);
        closeModal('modal-menu');
        const nextUnval = state.items.findIndex((it) => !state.validations[it.isic_id]);
        loadCase(nextUnval >= 0 ? nextUnval : state.idx);
      } catch (err) {
        toast(`Import impossible : ${err.message}`);
      }
      e.target.value = '';
    });

    $('btn-import-lot').addEventListener('click', () => $('file-import-lot').click());
    $('file-import-lot').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        const raw = await f.text();
        const bundle = JSON.parse(raw);
        try { localStorage.setItem('reticule_pwa_custom_batch_v1', raw); } catch (_) {}
        initBatch(bundle, true);
        closeModal('modal-menu');
        toast(`Lot chargé (${bundle.items.length} images) ✓`);
      } catch (err) {
        toast(`Lot invalide : ${err.message}`);
      }
      e.target.value = '';
    });

    $('btn-toggle-theme').addEventListener('click', () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      applyTheme();
      savePrefs();
    });

    $('btn-kappa-ai').addEventListener('click', () => {
      const aiMap = {};
      state.items.forEach((it) => {
        if (it.preannotation) aiMap[it.isic_id] = it.preannotation;
      });
      renderKappaTable(state.validations, aiMap, 'Vous', 'IA');
    });

    $('btn-kappa-file').addEventListener('click', () => $('file-kappa-b').click());
    $('file-kappa-b').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        const other = parseJsonl(await f.text());
        renderKappaTable(state.validations, other, 'Vous', f.name);
      } catch (err) {
        toast(`Lecture impossible : ${err.message}`);
      }
      e.target.value = '';
    });

    $('btn-reset').addEventListener('click', () => {
      if (!window.confirm('Effacer toutes vos validations locales pour ce lot ? (Exportez le .jsonl avant si besoin.)')) return;
      state.validations = {};
      localStorage.removeItem(storageKeyForBatch(state.batchId));
      localStorage.removeItem('reticule_pwa_custom_batch_v1');
      closeModal('modal-menu');
      loadCase(0);
      toast('Progression locale effacée');
    });

    document.querySelectorAll('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.close));
    });
    document.querySelectorAll('.overlay').forEach((ov) => {
      ov.addEventListener('click', (e) => {
        if (e.target === ov) ov.classList.remove('open');
      });
    });

    // Desktop keyboard shortcuts (same layout as tools/annotateur.py)
    document.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      if (document.querySelector('.overlay.open')) {
        if (e.key === 'Escape') document.querySelectorAll('.overlay.open').forEach((o) => o.classList.remove('open'));
        return;
      }
      const k = e.key.toLowerCase();
      const crit = CRITERIA.find((c) => c.key === k);
      if (crit) { toggleCriterion(crit.code); return; }
      const col = COLORS.find((c) => c.key === k);
      if (col) { toggleColor(col.code); return; }
      if (k === 'z') { state.draft.asymmetry_axes = 0; render(); }
      else if (k === 'x') { state.draft.asymmetry_axes = 1; render(); }
      else if (k === 'c') { state.draft.asymmetry_axes = 2; render(); }
      else if (k === 'p') { state.showPins = !state.showPins; render(); }
      else if (e.key === 'Enter') { e.preventDefault(); saveAndNext(); }
      else if (e.key === 'ArrowLeft') loadCase(state.idx - 1);
      else if (e.key === 'ArrowRight') skipToNextPending();
      else if (e.key === 'Escape' && state.placingCrit) { state.placingCrit = null; render(); }
    });
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
