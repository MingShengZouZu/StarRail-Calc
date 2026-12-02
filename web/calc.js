(() => {
  /* =====================================================================
   * 养成计算器模块（角色 + 光锥 + 遗器 + 内嵌行迹图 + 刷取计划）
   * ===================================================================== */
  function create(ctx) {
    const { D, chars, cones, items, relics, CURVES, MAXLV, $, fmt, esc, star, iconUrl, matChip } = ctx;

    const calcView = $('#calc');
    const calcChar = $('#calc-char');
    const calcCone = $('#calc-cone');
    const calcFrom = $('#calc-from');
    const calcTo = $('#calc-to');
    const calcFromR = $('#calc-from-range');
    const calcToR = $('#calc-to-range');
    const calcWarn = $('#calc-warn');
    const calcOut = $('#calc-out');
    const calcOcrHost = $('#calc-ocr-host');
    const calcSlots = $('#calc-slots');
    const calcTraceBox = $('#calc-trace-box');
    const calcPicker = $('#calc-picker');
    const calcSettings = $('#calc-settings');
    const calcToast = $('#calc-toast');
    const btnCalcInfo = $('#btn-calc-info');
    const calcInfoPopover = $('#calc-info-popover');
    const calcInfoAnchor = $('#calc-info-anchor');
    const btnCalcSettings = $('#btn-calc-settings');

    const P_PLAN = 'sr.planOwned';
    const P_RATES = 'sr.rates';
    const P_CALC = 'sr.calcState';
    const P_OCR = 'sr.ocrInventory';
    const P_STAM_OPTS = 'sr.staminaOpts';
    const P_UI_OPTS = 'sr.uiOpts';

    const state = {
      lcFrom: 1,
      lcTo: MAXLV,
      lcSync: true,
      charAscended: false,
      lcAscended: false,
      relicOuter1: '',
      relicOuter2: '',
      relicOuterMode: '4', // '4' | '2+2'
      relicInner: '',
      relicCount: 0,
      relicFrom: 0,
      relicTo: 15,
      activeTab: 'plan', // 'plan' | 'mats' | 'routes' | 'inventory'
      traceOpen: false,
      ocrCollapsed: false,
      traceMountedCid: null,
      traceSummary: null, // { cid, credits, mats, preset, activeCount, totalCount }
      lastRecCharId: null,
      picker: null, // { kind, slot, q, rarity, element, path, samePathOnly }
      ocr: null, // { exists, source, updatedAt, count, items, stamina, rev }
      staminaOpts: { usePower: true, useReserved: false, useFuel: false },
      showMainStamPills: true,
      ocrPolling: false,
      ocrSyncedOnce: false,
      ocrPulse: false,
      ocrToast: '',
      ocrBarSig: '',
      serverStatus: null,
      settingsOpen: false,
      infoPinned: false,
      hideDone: false,
      invQuery: '',
      invOnlyUsed: false,
      lastNeedMap: {},
      lastTotals: null,
    };

    const ELEM_MAP = {
      Physical: '物理', Fire: '火', Ice: '冰', Thunder: '雷',
      Wind: '风', Quantum: '量子', Imaginary: '虚数',
    };

    function readJSON(key, dflt) {
      try { return JSON.parse(localStorage.getItem(key) || JSON.stringify(dflt)); }
      catch (e) { return dflt; }
    }
    function writeJSON(key, v) {
      try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* 隐私模式忽略 */ }
    }
    function saveCalcPrefs() { /* 刷新恢复默认，不跨刷新持久化 */ }
    // 页面加载/刷新时全部恢复默认（防止浏览器表单恢复或残留已填数量）
    if (calcChar) calcChar.value = '';
    if (calcCone) calcCone.value = '';
    if (calcFrom) calcFrom.value = '1';
    if (calcTo) calcTo.value = String(MAXLV);
    if (calcFromR) calcFromR.value = '1';
    if (calcToR) calcToR.value = String(MAXLV);
    try {
      localStorage.removeItem(P_CALC);
      localStorage.removeItem(P_PLAN);
    } catch (e) { /* ignore */ }

    /* ---------- StarRailOCR 背包库存与体力同步 ---------- */
    const OCR_CORE_KEYS = new Set(['ok', 'exists', 'schema', 'source', 'updatedAt', 'receivedAt', 'count', 'items', 'stamina', 'rev', 'extraKeys', 'extras']);
    function emptyOcr() {
      return { exists: false, source: '', updatedAt: '', count: 0, items: {}, stamina: null, extras: {}, rev: 0 };
    }
    function normalizeOcrPayload(raw, prev) {
      if (!raw || typeof raw !== 'object') return emptyOcr();
      const base = prev && prev.exists ? prev : emptyOcr();
      // 支持整包 inventory+stamina，也兼容单独导入 stamina.json 与未来扩展字段
      const isStaminaOnly = raw.schema === 'starrail-magicdata-stamina-v1' && !raw.items && ('power' in raw || 'fuel' in raw);
      const rawItems = isStaminaOnly ? base.items : (raw.items && typeof raw.items === 'object' ? raw.items : base.items);
      const cleanItems = {};
      for (const [k, v] of Object.entries(rawItems || {})) {
        const n = Number(v);
        if (k && Number.isFinite(n) && n >= 0) cleanItems[String(k)] = n;
      }
      const rawStam = isStaminaOnly ? raw : (raw.stamina && typeof raw.stamina === 'object' ? raw.stamina : (raw.stamina === null ? null : base.stamina));
      let stamina = null;
      if (rawStam && typeof rawStam === 'object') {
        const power = Math.max(0, Number(rawStam.power != null ? rawStam.power : rawStam.current) || 0);
        const powerMax = Math.max(1, Number(rawStam.powerMax != null ? rawStam.powerMax : rawStam.max) || 300);
        const reservedPower = Math.max(0, Number(rawStam.reservedPower != null ? rawStam.reservedPower : rawStam.reserve) || 0);
        const fuel = Math.max(0, Number(rawStam.fuel) || 0);
        const fuelPowerValue = Math.max(1, Number(rawStam.fuelPowerValue) || 60);
        const totalAvailablePower = Number.isFinite(Number(rawStam.totalAvailablePower))
          ? Math.max(0, Number(rawStam.totalAvailablePower))
          : (power + reservedPower + fuel * fuelPowerValue);
        stamina = {
          ...rawStam,
          schema: rawStam.schema || 'starrail-magicdata-stamina-v1',
          source: rawStam.source || raw.source || base.source || 'StarRailOCR',
          updatedAt: rawStam.updatedAt || raw.updatedAt || '',
          power, powerMax, reservedPower, fuel, fuelPowerValue, totalAvailablePower,
          stellarJade: Math.max(0, Number(rawStam.stellarJade) || 0),
        };
      }
      const extras = { ...(base.extras || {}) };
      if (raw.extras && typeof raw.extras === 'object') Object.assign(extras, raw.extras);
      if (!isStaminaOnly) {
        for (const [k, v] of Object.entries(raw)) {
          if (!OCR_CORE_KEYS.has(k) && v !== undefined) extras[k] = v;
        }
      }
      const count = Object.keys(cleanItems).length;
      const hasExtras = Object.keys(extras).length > 0;
      const exists = raw.exists === false ? false : (count > 0 || !!stamina || hasExtras);
      return {
        exists,
        source: raw.source || (stamina && stamina.source) || base.source || 'StarRailOCR',
        updatedAt: raw.updatedAt || (stamina && stamina.updatedAt) || base.updatedAt || '',
        count,
        items: cleanItems,
        stamina,
        extras,
        rev: Number(raw.rev) || (base.rev || 0),
      };
    }
    state.ocr = normalizeOcrPayload(readJSON(P_OCR, null));
    {
      const savedOpts = readJSON(P_STAM_OPTS, null);
      if (savedOpts && typeof savedOpts === 'object') {
        state.staminaOpts = {
          usePower: savedOpts.usePower !== false,
          useReserved: !!savedOpts.useReserved,
          useFuel: !!savedOpts.useFuel,
        };
      }
      const savedUi = readJSON(P_UI_OPTS, null);
      if (savedUi && typeof savedUi === 'object' && typeof savedUi.showMainStamPills === 'boolean') {
        state.showMainStamPills = savedUi.showMainStamPills;
      }
    }

    let toastTimer = null;
    function showToast(msg, kind = 'info') {
      if (!calcToast || !msg) return;
      calcToast.textContent = msg;
      calcToast.className = `calc-toast is-show is-${kind}`;
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        calcToast.classList.remove('is-show');
      }, 2600);
    }

    function ocrBarSignature() {
      const ocr = state.ocr || emptyOcr();
      const st = ocr.stamina;
      const o = state.staminaOpts || {};
      return JSON.stringify([
        ocr.exists, ocr.rev, ocr.count,
        !!state.showMainStamPills,
        st ? [st.power, st.powerMax, st.reservedPower, st.fuel, st.fuelPowerValue] : null,
        !!o.usePower, !!o.useReserved, !!o.useFuel,
      ]);
    }

    function syncOcrBarHost(force) {
      if (!calcOcrHost) return;
      const sig = ocrBarSignature();
      if (!force && state.ocrBarSig === sig && calcOcrHost.firstElementChild) return;
      state.ocrBarSig = sig;
      calcOcrHost.innerHTML = renderOcrBar(state.lastTotals);
      bindOcrConsole(calcOcrHost);
    }

    function applyInventory(payload, opts = {}) {
      const next = normalizeOcrPayload(payload, opts.merge ? state.ocr : null);
      state.ocr = next;
      if (next.exists) writeJSON(P_OCR, next);
      else { try { localStorage.removeItem(P_OCR); } catch (e) { /* ignore */ } }
      if (opts.resetManual !== false) {
        try { localStorage.removeItem(P_PLAN); } catch (e) { /* ignore */ }
      }
      if (opts.rerender !== false && !calcView.hidden) {
        syncOcrBarHost(true);
        renderResultsOnly();
      }
      if (state.settingsOpen) renderSettingsModal();
      return next;
    }

    async function fetchServerInventory(silent) {
      if (typeof fetch !== 'function' || !/^https?:$/i.test(location.protocol || '')) {
        return { ok: false, exists: false, changed: false, count: 0 };
      }
      try {
        const r = await fetch('/api/inventory', { cache: 'no-store' });
        if (!r.ok) return { ok: false, exists: false, changed: false, count: 0 };
        const data = await r.json();
        if (!data || !data.ok) return { ok: false, exists: false, changed: false, count: 0 };
        if (data.exists) {
          const prevExists = !!(state.ocr && state.ocr.exists);
          const prevRev = (state.ocr && state.ocr.rev) || 0;
          const changed = data.rev !== prevRev || !prevExists;
          if (changed) {
            if (prevRev > 0) {
              state.ocrPulse = true;
              setTimeout(() => {
                state.ocrPulse = false;
                const el = document.getElementById('ocr-bar');
                if (el) el.classList.remove('is-pulse');
              }, 2200);
            }
            applyInventory(data, { resetManual: true, rerender: true });
            if (silent && prevRev > 0) {
              showToast(`✦ 已自动同步最新数据（${data.count || 0} 项材料）`, 'ok');
            }
          }
          return { ok: true, exists: true, changed, count: data.count || 0 };
        }
        const hadOld = !!(state.ocr && state.ocr.exists && data.rev > state.ocr.rev);
        if (hadOld) {
          applyInventory(emptyOcr(), { resetManual: true, rerender: true });
        }
        return { ok: true, exists: false, changed: hadOld, count: 0 };
      } catch (e) {
        return { ok: false, exists: false, changed: false, count: 0 };
      }
    }

    async function clearServerInventory() {
      applyInventory(emptyOcr(), { resetManual: true, rerender: true });
      if (typeof fetch === 'function' && /^https?:$/i.test(location.protocol || '')) {
        try {
          await fetch('/api/inventory', { method: 'DELETE', headers: { 'X-SR-Request': '1' } });
        } catch (e) { /* ignore */ }
      }
      showToast('已清空背包与体力同步数据', 'info');
    }

    function staminaCreditInfo(needStamina) {
      const st = state.ocr && state.ocr.stamina;
      const need = Math.max(0, Number(needStamina) || 0);
      const baseDays = need > 0 ? Math.round((need / 240) * 10) / 10 : 0;
      if (!st) {
        return { hasStamina: false, deduct: 0, netStamina: need, netDays: baseDays, power: 0, reserved: 0, fuel: 0, fuelPower: 0, totalAvail: 0 };
      }
      const power = Math.max(0, Number(st.power) || 0);
      const reserved = Math.max(0, Number(st.reservedPower) || 0);
      const fuel = Math.max(0, Number(st.fuel) || 0);
      const fuelVal = Math.max(1, Number(st.fuelPowerValue) || 60);
      const fuelPower = fuel * fuelVal;
      const o = state.staminaOpts || { usePower: true, useReserved: false, useFuel: false };
      const deduct = (o.usePower ? power : 0) + (o.useReserved ? reserved : 0) + (o.useFuel ? fuelPower : 0);
      const netStamina = Math.max(0, need - deduct);
      const netDays = netStamina > 0 ? Math.round((netStamina / 240) * 10) / 10 : 0;
      return { hasStamina: true, deduct, netStamina, netDays, power, reserved, fuel, fuelPower, totalAvail: st.totalAvailablePower || (power + reserved + fuelPower) };
    }

    function fmtSyncTime(iso) {
      if (!iso) return '';
      const m = String(iso).match(/(\d{2}-\d{2})[T ](\d{2}:\d{2})/);
      return m ? `${m[1]} ${m[2]}` : String(iso).slice(0, 16);
    }

    function fmtEtaDate(days) {
      if (!days || days <= 0) return '';
      try {
        const d = new Date(Date.now() + Math.ceil(days) * 86400000);
        return `${d.getMonth() + 1}月${d.getDate()}日`;
      } catch (e) {
        return '';
      }
    }

    function renderInfoNoteHtml() {
      return `
        <div class="info-pop-title">计算口径与说明</div>
        <ul class="info-pop-list">
          <li><b>经验曲线</b>：角色 1→80 = 5,800,000（290 本漫游指南）；光锥按星级分别校准（5★ 995,700 / 4★ 663,800 / 3★ 398,280），段内平滑插值 ±2%。</li>
          <li><b>信用点</b>：升级信用点 = 经验 × ${CURVES.character.creditsRate}（角色）/ × ${CURVES.lightcone.creditsRate}（光锥）；晋阶与行迹按游戏数据表精确累加。</li>
          <li><b>遗器与周本</b>：5★ 遗器 +0→+15 每件需 76,000 经验与 76,000 信用点（不估算遗器刷取体力）；命运的足迹不计入周本次数。</li>
        </ul>`;
    }

    // §8.6 图标美学红线：优先底库原版游戏图标（16px），无素材时自动回退 16×16 单色线性星轨金/灰 SVG，严禁系统彩色 Emoji
    const RES_ICON_META = {
      power: {
        rel: 'icon/item/11.png',
        svg: '<path d="M9.2 1.8 3.6 8.6h4.1L6.8 14.2l5.6-6.8H8.3l.9-5.6Z" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" fill="none"/>',
      },
      reserved: {
        rel: 'icon/item/12.png',
        svg: '<circle cx="8" cy="8" r="5.6" stroke="currentColor" stroke-width="1.35" fill="none"/><path d="M8 4.6v3.5l2.3 1.4" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
      },
      fuel: {
        rel: 'icon/item/201.png',
        svg: '<path d="M5.5 2.4h5M6.2 2.4v2.1L4.4 6.6v5.8c0 .9.7 1.6 1.6 1.6h4c.9 0 1.6-.7 1.6-1.6V6.6L9.8 4.5V2.4M5.4 9.2h5.2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
      },
      jade: {
        rel: 'icon/item/1.png',
        svg: '<path d="M8 1.8 10.2 5.8 14.2 8l-4 2.2L8 14.2 5.8 10.2 1.8 8l4-2.2L8 1.8Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" fill="none"/>',
      },
    };
    const resIconHtml = (kind) => {
      const m = RES_ICON_META[kind];
      if (!m) return '';
      const src = iconUrl(m.rel);
      return `<span class="sr-res-ico" aria-hidden="true">${src ? `<img class="sr-res-ico-img" src="${esc(src)}" alt="" width="16" height="16" loading="lazy" onerror="this.hidden=true;if(this.nextElementSibling)this.nextElementSibling.hidden=false">` : ''}<svg class="sr-res-ico-svg" viewBox="0 0 16 16" width="16" height="16"${src ? ' hidden' : ''}>${m.svg}</svg></span>`;
    };

    function renderOcrBar() {
      const ocr = state.ocr || emptyOcr();
      const st = ocr.stamina;
      const o = state.staminaOpts || { usePower: true, useReserved: false, useFuel: false };
      const isEmbedded = document.documentElement.classList.contains('sr-embedded');
      const scanTip = st
        ? `上次同步：${ocr.updatedAt ? fmtSyncTime(ocr.updatedAt) : '未知'} · 折合总可用开拓力 ${fmt(st.totalAvailablePower)}`
        : '监听本机 StarRailOCR 背包与开拓力同步';

      let pillsHtml = '';
      if (st && state.showMainStamPills) {
        const isFull = st.power >= st.powerMax;
        pillsHtml = `
          <div class="ocr-pills sr-glass-capsule" role="group" aria-label="开拓力抵扣选项" title="${esc(scanTip)}">
            <label class="ocr-pill ${o.usePower ? 'is-checked' : ''} ${isFull ? 'is-full' : ''}" title="勾选后用当前开拓力抵扣预计刷取体力">
              <input type="checkbox" data-stam-opt="usePower" ${o.usePower ? 'checked' : ''}>
              ${resIconHtml('power')}
              <span class="pill-k">开拓力</span>
              <span class="pill-v">${fmt(st.power)}<small>/${fmt(st.powerMax)}</small></span>
            </label>
            <label class="ocr-pill ${o.useReserved ? 'is-checked' : ''}" title="勾选后计入后备开拓力（上限 2,400）">
              <input type="checkbox" data-stam-opt="useReserved" ${o.useReserved ? 'checked' : ''}>
              ${resIconHtml('reserved')}
              <span class="pill-k">后备</span>
              <span class="pill-v">${fmt(st.reservedPower)}</span>
            </label>
            <label class="ocr-pill ${o.useFuel ? 'is-checked' : ''}" title="勾选后计入燃料（+${st.fuelPowerValue || 60} 体力/个）">
              <input type="checkbox" data-stam-opt="useFuel" ${o.useFuel ? 'checked' : ''}>
              ${resIconHtml('fuel')}
              <span class="pill-k">燃料</span>
              <span class="pill-v">${fmt(st.fuel)}</span>
            </label>
          </div>`;
      }

      return `
        <div class="ocr-strip ${ocr.exists ? 'is-on' : 'is-off'} ${state.ocrPulse ? 'is-pulse' : ''}" id="ocr-bar">
          <div class="ocr-strip-left">
            <span class="ocr-dot" aria-hidden="true"></span>
            <span class="ocr-strip-lbl">${ocr.exists ? 'OCR 已同步' : '背包未同步'}</span>
            ${pillsHtml}
          </div>
          <div class="ocr-strip-acts">
            <button type="button" class="chip sm ocr-sync-btn" id="ocr-sync-btn" title="从本机服务拉取最新 StarRailOCR 背包与开拓力数据">
              <span class="sync-ico" aria-hidden="true">&#x21BB;</span><span class="sync-txt">刷新同步</span>
            </button>
            ${isEmbedded ? '<button type="button" class="chip sm ghost-chip" id="ocr-open-info" title="计算口径说明">i</button>' : ''}
            ${isEmbedded ? '<button type="button" class="chip sm ghost-chip" id="ocr-open-settings" title="设置与状态">&#x2699;</button>' : ''}
          </div>
        </div>`;
    }

    async function triggerManualSync(btnEl) {
      const btn = btnEl || document.getElementById('ocr-sync-btn');
      if (btn && btn.classList.contains('is-loading')) return;
      if (btn) { btn.classList.add('is-loading'); btn.disabled = true; }
      const res = await fetchServerInventory(false);
      const targets = [document.getElementById('ocr-sync-btn'), document.getElementById('set-sync-btn')].filter(Boolean);
      targets.forEach(b => {
        b.classList.remove('is-loading', 'is-ok', 'is-err');
        b.disabled = false;
        b.classList.add(res.ok ? 'is-ok' : 'is-err');
      });
      setTimeout(() => {
        [document.getElementById('ocr-sync-btn'), document.getElementById('set-sync-btn')].filter(Boolean)
          .forEach(b => b.classList.remove('is-ok', 'is-err'));
      }, 1500);
      if (!res.ok) {
        showToast('✕ 同步失败：未检测到本机服务', 'err');
      } else if (!res.exists) {
        showToast('本机服务在线，暂无 StarRailOCR 同步数据', 'warn');
      } else if (res.changed) {
        showToast(`✓ 同步成功 · 已更新 ${res.count} 项背包数据`, 'ok');
      } else {
        showToast(`✓ 同步成功 · 已是最新数据（${res.count} 项）`, 'ok');
      }
      if (state.settingsOpen) renderSettingsModal();
    }

    function bindOcrConsole(scope) {
      const root = scope || calcOcrHost || calcOut;
      if (!root) return;
      const syncBtn = root.querySelector('#ocr-sync-btn');
      if (syncBtn) syncBtn.onclick = () => triggerManualSync(syncBtn);

      const embInfoBtn = root.querySelector('#ocr-open-info');
      if (embInfoBtn) embInfoBtn.onclick = () => showToast('经验 1→80=580万；升级信用点=经验×0.1/0.5；5★遗器+15每件7.6万', 'info');
      const embSetBtn = root.querySelector('#ocr-open-settings');
      if (embSetBtn) embSetBtn.onclick = () => openSettingsModal();

      root.querySelectorAll('[data-stam-opt]').forEach(chk => {
        chk.onchange = () => {
          state.staminaOpts[chk.dataset.stamOpt] = !!chk.checked;
          writeJSON(P_STAM_OPTS, state.staminaOpts);
          const pill = chk.closest('.ocr-pill');
          if (pill) pill.classList.toggle('is-checked', !!chk.checked);
          state.ocrBarSig = ocrBarSignature();
          if (planBaseCache) refreshPlan();
          else renderResultsOnly();
        };
      });
    }

    async function fetchServerStatus() {
      if (typeof fetch !== 'function' || !/^https?:$/i.test(location.protocol || '')) return null;
      try {
        const r = await fetch('/api/status', { cache: 'no-store' });
        if (!r.ok) return null;
        const s = await r.json();
        if (s && typeof s === 'object') state.serverStatus = s;
        return s;
      } catch (e) {
        return null;
      }
    }

    function openSettingsModal() {
      if (!calcSettings) return;
      state.settingsOpen = true;
      calcSettings.hidden = false;
      requestAnimationFrame(() => calcSettings.classList.add('is-open'));
      document.body.style.overflow = 'hidden';
      renderSettingsModal();
      fetchServerStatus().then(() => { if (state.settingsOpen) renderSettingsModal(); });
    }

    function closeSettingsModal() {
      if (!calcSettings || calcSettings.hidden) return;
      state.settingsOpen = false;
      calcSettings.classList.remove('is-open');
      document.body.style.overflow = '';
      setTimeout(() => { if (!state.settingsOpen) calcSettings.hidden = true; }, 180);
    }

    function renderSettingsModal() {
      if (!calcSettings) return;
      const ocr = state.ocr || emptyOcr();
      const st = ocr.stamina;
      const o = state.staminaOpts || { usePower: true, useReserved: false, useFuel: false };
      const t = state.lastTotals;
      const needStam = t ? (t.stamina || 0) : 0;
      const sc = staminaCreditInfo(needStam);
      const srv = state.serverStatus;
      const ver = (srv && srv.version) ? `v${srv.version}` : 'v1.4.3';
      const dataRoot = (srv && srv.dataRoot) ? srv.dataRoot : '未连接到本机服务';
      const srvOnline = !!(srv && srv.ok);
      const isEmbedded = document.documentElement.classList.contains('sr-embedded') || !!(srv && srv.embedded);
      const upd = state.appUpdate || null;
      const packs = (srv && srv.packs) || null;
      const packSummary = packs
        ? ['core-meta', 'icons-common', 'art-hd'].map(k => {
          const ok = packs[k] || (k === 'core-meta' ? packs.coreMeta : (k === 'icons-common' ? packs.iconsCommon : packs.artHd));
          return `${k}${ok ? ' ✓' : ' —'}`;
        }).join(' · ')
        : '—';
      const curRates = (planBaseCache && planBaseCache.rates)
        || (typeof SRData !== 'undefined' && SRData.plan ? SRData.plan({ rates: readJSON(P_RATES, {}) }).rates : null);
      const hasCustomRates = Object.keys(readJSON(P_RATES, {}) || {}).length > 0;

      let resCardsHtml = '';
      if (st) {
        const isFull = st.power >= st.powerMax;
        const fuelPower = st.fuel * (st.fuelPowerValue || 60);
        const covPct = needStam > 0 ? Math.min(100, Math.round((sc.deduct / needStam) * 100)) : (sc.deduct > 0 ? 100 : 0);
        const scanTip = `上次同步：${ocr.updatedAt ? fmtSyncTime(ocr.updatedAt) : '未知'} · 折合总可用开拓力 ${fmt(st.totalAvailablePower)}`;
        resCardsHtml = `
          <div class="sr-res-capsule-bar sr-glass-capsule" title="${esc(scanTip)}">
            <label class="sr-res-cap ${o.usePower ? 'is-on' : ''} ${isFull ? 'is-full' : ''}" data-set-stam-card="usePower">
              <input type="checkbox" data-set-stam-opt="usePower" ${o.usePower ? 'checked' : ''}>
              ${resIconHtml('power')}<span>开拓力</span><b>${fmt(st.power)}/${fmt(st.powerMax)}</b>
            </label>
            <label class="sr-res-cap ${o.useReserved ? 'is-on' : ''}" data-set-stam-card="useReserved">
              <input type="checkbox" data-set-stam-opt="useReserved" ${o.useReserved ? 'checked' : ''}>
              ${resIconHtml('reserved')}<span>后备</span><b>${fmt(st.reservedPower)}</b>
            </label>
            <label class="sr-res-cap ${o.useFuel ? 'is-on' : ''}" data-set-stam-card="useFuel" title="折合 +${fmt(fuelPower)} 开拓力">
              <input type="checkbox" data-set-stam-opt="useFuel" ${o.useFuel ? 'checked' : ''}>
              ${resIconHtml('fuel')}<span>燃料</span><b>${fmt(st.fuel)}</b>
            </label>
            <span class="sr-res-cap is-static" title="${esc(scanTip)}">
              ${resIconHtml('jade')}<span>星琼</span><b class="jade">${fmt(st.stellarJade || 0)}</b>
            </span>
          </div>
          ${needStam > 0 ? `
            <div class="ocr-cover settings-cover">
              <div class="ocr-cover-head">
                <span>已勾选抵扣 <b>${fmt(sc.deduct)}</b> / 本次需刷 <b>${fmt(needStam)}</b> 开拓力</span>
                ${sc.netStamina <= 0
                  ? '<span class="ok">✓ 现有体力已足够刷齐</span>'
                  : `<span>覆盖 <b>${covPct}%</b> · 还差 <b>${fmt(sc.netStamina)}</b>（约 ${sc.netDays} 天${fmtEtaDate(sc.netDays) ? ` · 预计 ${fmtEtaDate(sc.netDays)}` : ''}）</span>`}
              </div>
              <div class="ocr-prog ${sc.netStamina <= 0 ? 'is-ok' : ''}"><i style="width:${covPct}%"></i></div>
            </div>` : ''}`;
      }

      calcSettings.innerHTML = `
        <div class="picker-dialog settings-dialog">
          <div class="picker-head">
            <h3>设置与状态</h3>
            <button type="button" class="lc-close" id="settings-close" aria-label="关闭">✕</button>
          </div>
          <div class="settings-body">
            <div class="settings-sec">
              <div class="settings-sec-head">
                <span class="settings-sec-title">背包与开拓力同步（StarRailOCR）</span>
                <span class="settings-sync-pill ${ocr.exists ? 'is-on' : ''}">${ocr.exists ? `✦ ${esc(ocr.source || 'StarRailOCR')} · ${fmt(ocr.count)} 项${ocr.updatedAt ? ` · ${esc(fmtSyncTime(ocr.updatedAt))}` : ''}` : '未同步'}</span>
              </div>
              ${resCardsHtml || '<p class="hint settings-empty-hint">监听本机 <code>POST /api/inventory</code>，可直接用 StarRailOCR 实时回填或点击下方「导入 JSON」。</p>'}
              <div class="settings-acts">
                <button type="button" class="chip sm ocr-sync-btn" id="set-sync-btn"><span class="sync-ico" aria-hidden="true">&#x21BB;</span><span class="sync-txt">刷新同步</span></button>
                <button type="button" class="chip sm" id="set-import-btn" title="手动选择 inventory.json 或 stamina.json">导入 JSON</button>
                <input type="file" id="set-file-input" accept=".json,application/json" hidden>
                ${ocr.exists ? '<button type="button" class="chip sm" id="set-restore-btn" title="清除手动微调并恢复为 OCR 数值">恢复 OCR</button>' : ''}
                ${ocr.exists ? '<button type="button" class="chip sm ghost-chip" id="set-clear-btn" title="清空已同步的背包与体力数据">清空数据</button>' : ''}
              </div>
            </div>
            <div class="settings-sec">
              <div class="settings-sec-title">界面显示</div>
              <label class="settings-toggle-row">
                <span>主界面显示开拓力快捷抵扣选项</span>
                <input type="checkbox" id="set-show-pills" ${state.showMainStamPills ? 'checked' : ''}>
              </label>
            </div>
            ${curRates ? `
            <div class="settings-sec">
              <div class="settings-sec-head">
                <span class="settings-sec-title">掉落参数（每次期望，默认取均衡 5 档）</span>
                ${hasCustomRates ? '<button type="button" class="chip sm ghost-chip" id="set-rates-reset">恢复默认</button>' : ''}
              </div>
              <details class="plan-rates settings-rates">
                <summary>展开调整副本掉落期望与周本上限</summary>
                <div class="rates-grid">${rateInputs(curRates)}</div>
                <p class="hint settings-rates-hint">花萼按「最高阶等效」折算（低阶 3:1 合成），行迹花萼一次产 0.155 紫 + 1 蓝 + 1.25 绿 ⇒ 约 0.63 紫/次；凝滞虚影 30 体力、周本 30 体力。</p>
              </details>
            </div>` : ''}
            <div class="settings-sec">
              <div class="settings-sec-head">
                <span class="settings-sec-title">更新与底库</span>
                <span class="settings-sync-pill ${srvOnline ? 'is-on' : ''}">${srvOnline ? '本机服务在线' : '离线模式'}</span>
              </div>
              <div class="sr-upd-grid">
                <div class="sr-upd-card">
                  <div class="sr-upd-top">
                    <b>StarRailCalc</b>
                    <span class="sr-upd-ver">${esc(ver)}</span>
                  </div>
                  <div class="sr-upd-sub">
                    ${isEmbedded
                      ? '由 StarRailToolbox 内嵌托管，请由 Toolbox 统一更新'
                      : (upd && upd.hasUpdate ? `发现新版本 v${esc(upd.latestVersion)}` : '桌面应用本体（支持轻量增量更新）')}
                  </div>
                  ${srvOnline && !isEmbedded ? `<div class="sr-upd-acts">
                    <button type="button" class="chip sm" id="set-check-upd">检查更新</button>
                    ${upd && upd.hasUpdate && upd.hasPatch ? `<button type="button" class="chip sm accent-chip" id="set-apply-upd">一键增量更新</button>` : ''}
                    ${upd && upd.hasUpdate && !upd.hasPatch && upd.releaseUrl ? `<button type="button" class="chip sm accent-chip" id="set-open-rel" data-open-release="${esc(upd.releaseUrl)}">前往下载完整包</button>` : ''}
                  </div>` : ''}
                </div>
                <div class="sr-upd-card">
                  <div class="sr-upd-top">
                    <b>StarRailCore 底库</b>
                    <span class="sr-upd-ver">${esc((srv && srv.coreVersion) ? `v${srv.coreVersion}` : '共享底库')}</span>
                  </div>
                  <div class="sr-upd-badges">
                    ${['core-meta', 'icons-common', 'art-hd'].map(k => {
                      const ok = packs && (packs[k] || (k === 'core-meta' ? packs.coreMeta : (k === 'icons-common' ? packs.iconsCommon : packs.artHd)));
                      return `<span class="sr-upd-badge ${ok ? 'is-ok' : ''}">${esc(k)}${ok ? ' ✓' : ''}</span>`;
                    }).join('')}
                  </div>
                  <div class="sr-upd-path mono" title="${esc(dataRoot)}">${esc(dataRoot)}</div>
                  ${srvOnline ? `<div class="sr-upd-acts">
                    <button type="button" class="chip sm" id="set-sync-core">同步底库</button>
                    <button type="button" class="chip sm" id="set-pick-root">切换目录</button>
                  </div>` : ''}
                </div>
              </div>
              <div id="set-task-host"></div>
            </div>
          </div>
        </div>`;

      const cls = calcSettings.querySelector('#settings-close');
      if (cls) cls.onclick = closeSettingsModal;
      calcSettings.onclick = (e) => { if (e.target === calcSettings) closeSettingsModal(); };

      const setSyncBtn = calcSettings.querySelector('#set-sync-btn');
      if (setSyncBtn) setSyncBtn.onclick = () => triggerManualSync(setSyncBtn);

      calcSettings.querySelectorAll('[data-set-stam-card]').forEach(card => {
        card.onclick = (ev) => {
          if (ev.target.closest('input, label')) return;
          const chk = card.querySelector('[data-set-stam-opt]');
          if (!chk) return;
          chk.checked = !chk.checked;
          chk.dispatchEvent(new Event('change'));
        };
      });
      calcSettings.querySelectorAll('[data-set-stam-opt]').forEach(chk => {
        chk.onchange = () => {
          state.staminaOpts[chk.dataset.setStamOpt] = !!chk.checked;
          writeJSON(P_STAM_OPTS, state.staminaOpts);
          syncOcrBarHost(true);
          if (planBaseCache) refreshPlan();
          else renderResultsOnly();
          renderSettingsModal();
        };
      });

      const showPillsCb = calcSettings.querySelector('#set-show-pills');
      if (showPillsCb) {
        showPillsCb.onchange = () => {
          state.showMainStamPills = !!showPillsCb.checked;
          writeJSON(P_UI_OPTS, { showMainStamPills: state.showMainStamPills });
          syncOcrBarHost(true);
        };
      }

      calcSettings.querySelectorAll('[data-rate]').forEach(inp => {
        inp.onchange = () => {
          const path = inp.dataset.rate.split('.');
          const over = readJSON(P_RATES, {});
          let node = over;
          for (let i = 0; i < path.length - 1; i++) node = node[path[i]] = (node[path[i]] && typeof node[path[i]] === 'object') ? node[path[i]] : {};
          const v = Number(inp.value);
          if (Number.isFinite(v) && v >= 0) node[path[path.length - 1]] = v;
          writeJSON(P_RATES, over);
          renderResultsOnly();
          showToast('✓ 掉落参数已更新', 'ok');
        };
      });
      const resetRatesBtn = calcSettings.querySelector('#set-rates-reset');
      if (resetRatesBtn) {
        resetRatesBtn.onclick = () => {
          try { localStorage.removeItem(P_RATES); } catch (e) { /* ignore */ }
          renderResultsOnly();
          renderSettingsModal();
          showToast('✓ 已恢复默认掉落参数', 'ok');
        };
      }

      const impBtn = calcSettings.querySelector('#set-import-btn');
      const fileInp = calcSettings.querySelector('#set-file-input');
      if (impBtn && fileInp) {
        impBtn.onclick = () => fileInp.click();
        fileInp.onchange = () => {
          const f = fileInp.files && fileInp.files[0];
          if (!f) return;
          const reader = new FileReader();
          reader.onload = () => {
            try {
              const obj = JSON.parse(String(reader.result || '{}'));
              const next = applyInventory(obj, { merge: true, resetManual: true, rerender: true });
              showToast(`✓ 已导入 ${next.count || 0} 项背包数据`, 'ok');
            } catch (e) {
              showToast('✕ JSON 格式无法解析：' + e.message, 'err');
            }
          };
          reader.readAsText(f, 'utf-8');
          fileInp.value = '';
        };
      }
      const restoreBtn = calcSettings.querySelector('#set-restore-btn');
      if (restoreBtn) restoreBtn.onclick = () => {
        try { localStorage.removeItem(P_PLAN); } catch (e) { /* ignore */ }
        renderResultsOnly();
        showToast('✓ 已恢复为 OCR 原始数值', 'ok');
      };
      const clrBtn = calcSettings.querySelector('#set-clear-btn');
      if (clrBtn) clrBtn.onclick = () => { clearServerInventory(); };
      const pickRootBtn = calcSettings.querySelector('#set-pick-root');
      if (pickRootBtn) pickRootBtn.onclick = async () => {
        pickRootBtn.disabled = true;
        try {
          const r = await fetch('/api/hub/data-root', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-SR-Request': '1' },
            body: JSON.stringify({ pick: true }),
          });
          const j = await r.json();
          if (j && j.ok && !j.cancelled) {
            showToast('✓ 已切换共享目录，正在重新加载…', 'ok');
            setTimeout(() => location.reload(), 600);
          }
        } catch (e) {
          showToast('✕ 切换目录失败', 'err');
        }
        pickRootBtn.disabled = false;
      };

      const taskHost = calcSettings.querySelector('#set-task-host');
      const startTaskWithPoll = async (endpoint, payload, onSuccessReload) => {
        if (!window.__SR_TASK_UI__) return;
        try {
          const r = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-SR-Request': '1' },
            body: JSON.stringify(payload || {}),
          });
          const j = await r.json();
          if (!j || !j.ok) {
            showToast('✕ ' + ((j && (j.error || j.message)) || '任务启动失败'), 'err');
            return;
          }
          if (state._stopTaskPoll) state._stopTaskPoll();
          const skipped = Array.isArray(payload && payload.skipMirrors) ? [...payload.skipMirrors] : [];
          state._stopTaskPoll = window.__SR_TASK_UI__.pollTask(taskHost, {
            onRetry: (m) => {
              if (m && !skipped.includes(m)) skipped.push(m);
              startTaskWithPoll(endpoint, { ...(payload || {}), skipMirrors: skipped }, onSuccessReload);
            },
            onDone: (p) => {
              if (p && p.stage === 'done' && !p.error) {
                fetchServerStatus().then(() => { if (state.settingsOpen) renderSettingsModal(); });
                showToast('✓ ' + (p.stageLabel || '操作已完成'), 'ok');
                if (onSuccessReload && !p.needFullRelease) setTimeout(() => location.reload(), 900);
              }
            },
          });
        } catch (e) {
          showToast('✕ 请求失败：' + (e.message || e), 'err');
        }
      };

      const syncCoreBtn = calcSettings.querySelector('#set-sync-core');
      if (syncCoreBtn) syncCoreBtn.onclick = () => startTaskWithPoll('/api/core/sync', {}, false);

      const checkUpdBtn = calcSettings.querySelector('#set-check-upd');
      if (checkUpdBtn) checkUpdBtn.onclick = async () => {
        checkUpdBtn.disabled = true;
        checkUpdBtn.textContent = '检查中…';
        try {
          const r = await fetch('/api/app/check?force=1', { cache: 'no-store' });
          const j = await r.json();
          if (j && j.ok) {
            state.appUpdate = j;
            if (btnCalcSettings) btnCalcSettings.classList.toggle('has-update', !!j.hasUpdate);
            showToast(j.hasUpdate ? `✦ 发现新版本 v${j.latestVersion}` : `✓ 当前已是最新版本 v${j.currentVersion}`, 'ok');
            renderSettingsModal();
          } else {
            showToast('✕ ' + ((j && j.error) || '检查更新失败'), 'err');
          }
        } catch (e) {
          showToast('✕ 检查更新失败', 'err');
        }
        checkUpdBtn.disabled = false;
      };

      const applyUpdBtn = calcSettings.querySelector('#set-apply-upd');
      if (applyUpdBtn) applyUpdBtn.onclick = () => startTaskWithPoll('/api/app/update', {}, false);

      const openRelBtn = calcSettings.querySelector('#set-open-rel');
      if (openRelBtn && window.__SR_TASK_UI__) {
        openRelBtn.onclick = () => window.__SR_TASK_UI__.openReleaseUrl(openRelBtn.dataset.openRelease);
      }
    }

    // §5.4 后台非阻塞版本检查（延迟 1.8s，不阻塞首屏渲染；有新版时顶栏亮星轨金点）
    if (typeof fetch === 'function' && /^https?:$/i.test(location.protocol || '')) {
      setTimeout(() => {
        fetch('/api/app/check', { cache: 'no-store' })
          .then(r => r.json())
          .then(j => {
            if (j && j.ok) {
              state.appUpdate = j;
              if (btnCalcSettings) btnCalcSettings.classList.toggle('has-update', !!j.hasUpdate);
              if (state.settingsOpen) renderSettingsModal();
            }
          })
          .catch(() => {});
      }, 1800);
    }

    function initTopbarPopovers() {
      if (calcInfoPopover) {
        calcInfoPopover.innerHTML = renderInfoNoteHtml();
      }
      if (btnCalcInfo && calcInfoPopover && calcInfoAnchor) {
        let hideTimer = null;
        const showPop = () => {
          if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
          calcInfoPopover.hidden = false;
          requestAnimationFrame(() => calcInfoPopover.classList.add('is-open'));
          btnCalcInfo.setAttribute('aria-expanded', 'true');
        };
        const hidePop = (force) => {
          if (!force && state.infoPinned) return;
          calcInfoPopover.classList.remove('is-open');
          btnCalcInfo.setAttribute('aria-expanded', 'false');
          hideTimer = setTimeout(() => {
            if (!calcInfoPopover.classList.contains('is-open')) calcInfoPopover.hidden = true;
          }, 160);
        };
        calcInfoAnchor.addEventListener('mouseenter', showPop);
        calcInfoAnchor.addEventListener('mouseleave', () => hidePop(false));
        btnCalcInfo.addEventListener('click', (e) => {
          e.stopPropagation();
          state.infoPinned = !state.infoPinned;
          btnCalcInfo.classList.toggle('is-active', state.infoPinned);
          if (state.infoPinned) showPop();
          else hidePop(true);
        });
        document.addEventListener('click', (e) => {
          if (state.infoPinned && !calcInfoAnchor.contains(e.target)) {
            state.infoPinned = false;
            btnCalcInfo.classList.remove('is-active');
            hidePop(true);
          }
        });
      }
      if (btnCalcSettings) {
        btnCalcSettings.addEventListener('click', openSettingsModal);
      }
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && state.settingsOpen) closeSettingsModal();
      });
    }
    initTopbarPopovers();

    function startOcrPolling() {
      if (state.ocrPolling || typeof fetch !== 'function' || !/^https?:$/i.test(location.protocol || '')) return;
      state.ocrPolling = true;
      const checkRev = async () => {
        if (calcView.hidden) return;
        const s = await fetchServerStatus();
        if (s && typeof s.inventoryRev === 'number' && s.inventoryRev !== state.ocr.rev) {
          await fetchServerInventory(true);
        }
      };
      checkRev();
      setInterval(checkRev, 3500);
      window.addEventListener('focus', checkRev);
    }

    function specialIconUrl(kind) {
      if (kind === 'credit') {
        if (items['2'] && items['2'].icon) return iconUrl(items['2'].icon);
        return (window.SRIcons && window.SRIcons.credit) || '';
      }
      if (kind === 'relicCrystal') return (window.SRIcons && window.SRIcons.relicCrystal) || '';
      if (kind === 'relicFragment') return (window.SRIcons && window.SRIcons.relicFragment) || '';
      return '';
    }
    function specialIconImg(kind, cls = 'inline-mat-ico') {
      const u = specialIconUrl(kind);
      return u ? `<img class="${cls}" src="${u}" alt="" onerror="this.style.display='none'">` : '';
    }

    function num(v) {
      if (v === null || v === undefined || !Number.isFinite(v)) return '—';
      return Number.isInteger(v) ? fmt(v) : (Math.round(v * 10) / 10).toLocaleString('en-US');
    }

    function pickByName(list, raw) {
      const s = (raw || '').trim().toLowerCase();
      if (!s) return null;
      return list.find(x => x.name.toLowerCase() === s)
        || list.find(x => x.name.toLowerCase().includes(s))
        || null;
    }

    function findRelic(idOrName) {
      if (!idOrName) return null;
      return relics.find(r => r.id === idOrName || r.name === idOrName) || null;
    }

    function isInnerRelic(r) {
      return !!(r && (r.kind === '位面饰品' || r.kind === 'ornament'));
    }

    function paintRanges(scope) {
      (scope || document).querySelectorAll('input[type="range"]').forEach(el => {
        const min = Number(el.min) || 0, max = Number(el.max) || 0, v = Number(el.value) || 0;
        const p = max > min ? ((v - min) / (max - min)) * 100 : 0;
        el.style.setProperty('--p', p + '%');
      });
    }

    function syncRangeFromNum() {
      if (calcFromR) calcFromR.value = calcFrom.value;
      if (calcToR) calcToR.value = calcTo.value;
      if (state.lcSync) {
        state.lcFrom = clampLv(calcFrom.value, 1);
        state.lcTo = clampLv(calcTo.value, MAXLV);
      }
    }

    function syncNumFromRange(which) {
      const src = which === 'from' ? calcFromR : calcToR;
      const dst = which === 'from' ? calcFrom : calcTo;
      if (src && dst) dst.value = src.value;
      if (state.lcSync) {
        state.lcFrom = clampLv(calcFrom.value, 1);
        state.lcTo = clampLv(calcTo.value, MAXLV);
      }
    }

    function clampLv(v, fallback) {
      let n = parseInt(v, 10);
      if (!Number.isFinite(n)) n = fallback;
      return Math.min(Math.max(n, 1), MAXLV);
    }

    function readPlanOwned() { return readJSON(P_PLAN, {}); }

    function currentTraceOverride(c) {
      if (!c) return null;
      if (state.traceSummary && state.traceSummary.cid === c.id) {
        return { credits: state.traceSummary.credits, mats: state.traceSummary.mats };
      }
      return null;
    }

    function relicSummary() {
      if (typeof SRData === 'undefined' || !SRData.relicExp) {
        return { from: 0, to: 15, count: 0, expPerPiece: 0, exp: 0, credits: 0, crystals: 0, fragments: 0, rest: 0 };
      }
      return SRData.relicExp(state.relicFrom, state.relicTo, state.relicCount);
    }

    /* ---------- 槽位卡片渲染（角色 / 光锥 / 遗器） ---------- */
    function renderSlots(c, lc, cx, cy, lx, ly) {
      if (!calcSlots) return;
      const rel = relicSummary();
      const outer1 = findRelic(state.relicOuter1);
      const outer2 = state.relicOuterMode === '2+2' ? findRelic(state.relicOuter2) : null;
      const inner = findRelic(state.relicInner);
      const hasRec = !!(c && c.relicRec && ((c.relicRec.sets4 && c.relicRec.sets4.length) || (c.relicRec.sets2 && c.relicRec.sets2.length)));

      const promoLvs = (D.meta && D.meta.promoLevels) || [20, 30, 40, 50, 60, 70];
      const showCharAsc = promoLvs.includes(cx) && cx < cy;
      const showLcAsc = promoLvs.includes(lx) && lx < ly;
      const useHdArt = !(state.serverStatus && state.serverStatus.packs && state.serverStatus.packs.artHd === false);
      const artSrc = (ent) => iconUrl(useHdArt ? (ent.preview || ent.icon) : (ent.icon || ent.preview));
      const charCard = `
        <div class="panel calc-slot calc-slot-char">
          <div class="slot-head">
            <span class="slot-tag">角色</span>
            <div class="slot-head-acts">
              <button type="button" class="chip sm" data-pick="char">${c ? '更换' : '选择角色'}</button>
              ${c ? '<button type="button" class="chip sm ghost-chip" data-clear="char">清空</button>' : ''}
            </div>
          </div>
          ${c ? `
            <div class="slot-entity" data-pick="char" title="点击更换角色">
              <div class="slot-art char-art r${c.rarity}">
                <img src="${artSrc(c)}" alt="${esc(c.name)}" onerror="this.src='${iconUrl(c.icon)}'">
              </div>
              <div class="slot-info">
                <div class="slot-name">${esc(c.name)}</div>
                <div class="slot-meta"><span class="stars r${c.rarity}">${star(c.rarity)}</span> · ${esc(c.element)} · ${esc(c.path)}</div>
                <div class="slot-sub-hint">点击卡片更换角色</div>
              </div>
            </div>
          ` : `
            <button type="button" class="slot-empty" data-pick="char">
              <span class="slot-plus">+</span>
              <span>点击选择要培养的角色</span>
              <span class="hint">支持按星级 / 属性 / 命途筛选</span>
            </button>
          `}
          <div class="slot-lv">
            <div class="slot-lv-row">
              <span class="slot-lv-lbl">等级区间</span>
              <span class="slot-lv-inputs">
                <input type="number" class="lv-num" data-lv="cFrom" min="1" max="${MAXLV}" value="${cx}" aria-label="角色起始等级">
                <span class="lv-arrow">→</span>
                <input type="number" class="lv-num" data-lv="cTo" min="1" max="${MAXLV}" value="${cy}" aria-label="角色目标等级">
              </span>
            </div>
            <div class="slot-sliders">
              <input type="range" class="lv-rng" data-lv="cFrom" min="1" max="${MAXLV}" value="${cx}" aria-label="角色起始等级滑块">
              <input type="range" class="lv-rng" data-lv="cTo" min="1" max="${MAXLV}" value="${cy}" aria-label="角色目标等级滑块">
            </div>
            <div class="slot-quick">
              <button type="button" class="chip sm" data-qchar="1,80">1→80</button>
              <button type="button" class="chip sm" data-qchar="1,70">1→70</button>
              <button type="button" class="chip sm" data-qchar="70,80">70→80</button>
              <button type="button" class="chip sm" data-qchar="80,80">满级</button>
              ${showCharAsc ? `<label class="asc-toggle" title="当前 ${cx} 级已完成突破（${cx}/${cx + 10}），跳过本次晋阶消耗"><input type="checkbox" id="calc-char-asc" ${state.charAscended ? 'checked' : ''}> 已突破(${cx}/${cx + 10})</label>` : ''}
            </div>
          </div>
        </div>`;

      const lcCard = `
        <div class="panel calc-slot calc-slot-lc">
          <div class="slot-head">
            <span class="slot-tag">光锥 <em class="opt">可选</em></span>
            <div class="slot-head-acts">
              <label class="sync-toggle" title="跟随角色等级区间自动变化">
                <input type="checkbox" id="calc-lc-sync" ${state.lcSync ? 'checked' : ''}> 同步
              </label>
              <button type="button" class="chip sm" data-pick="lc">${lc ? '更换' : '选择'}</button>
              ${lc ? '<button type="button" class="chip sm ghost-chip" data-clear="lc">清空</button>' : ''}
            </div>
          </div>
          ${lc ? `
            <div class="slot-entity" data-pick="lc" title="点击更换光锥">
              <div class="slot-art lc-art r${lc.rarity}">
                <img src="${artSrc(lc)}" alt="${esc(lc.name)}" onerror="this.src='${iconUrl(lc.icon)}'">
              </div>
              <div class="slot-info">
                <div class="slot-name">${esc(lc.name)}</div>
                <div class="slot-meta"><span class="stars r${lc.rarity}">${star(lc.rarity)}</span>${lc.path ? ' · ' + esc(lc.path) : ''}</div>
                ${c && lc.path && lc.path !== c.path ? `<div class="slot-warn-mini">命途与 ${esc(c.name)} 不同</div>` : '<div class="slot-sub-hint">点击卡片更换光锥</div>'}
              </div>
            </div>
          ` : `
            <button type="button" class="slot-empty" data-pick="lc">
              <span class="slot-plus">+</span>
              <span>点击选择搭配光锥</span>
              <span class="hint">${c ? `优先展示「${esc(c.path)}」光锥` : '可独立计算光锥材料'}</span>
            </button>
          `}
          <div class="slot-lv">
            <div class="slot-lv-row">
              <span class="slot-lv-lbl">等级区间</span>
              <span class="slot-lv-inputs">
                <input type="number" class="lv-num" data-lv="lFrom" min="1" max="${MAXLV}" value="${lx}" aria-label="光锥起始等级">
                <span class="lv-arrow">→</span>
                <input type="number" class="lv-num" data-lv="lTo" min="1" max="${MAXLV}" value="${ly}" aria-label="光锥目标等级">
              </span>
            </div>
            <div class="slot-sliders">
              <input type="range" class="lv-rng" data-lv="lFrom" min="1" max="${MAXLV}" value="${lx}" aria-label="光锥起始等级滑块">
              <input type="range" class="lv-rng" data-lv="lTo" min="1" max="${MAXLV}" value="${ly}" aria-label="光锥目标等级滑块">
            </div>
            <div class="slot-quick">
              <button type="button" class="chip sm" data-qlc="1,80">1→80</button>
              <button type="button" class="chip sm" data-qlc="1,70">1→70</button>
              <button type="button" class="chip sm" data-qlc="70,80">70→80</button>
              <button type="button" class="chip sm" data-qlc="80,80">满级</button>
              ${showLcAsc ? `<label class="asc-toggle" title="当前 ${lx} 级已完成突破（${lx}/${lx + 10}），跳过本次晋阶消耗"><input type="checkbox" id="calc-lc-asc" ${state.lcAscended ? 'checked' : ''}> 已突破(${lx}/${lx + 10})</label>` : ''}
            </div>
          </div>
        </div>`;

      const relicItemBtn = (slotKey, label, r) => `
        <button type="button" class="relic-pick-row" data-pick="relic" data-slot="${slotKey}">
          ${r
            ? `<img src="${iconUrl(r.icon)}" alt="" onerror="this.style.visibility='hidden'">
               <span class="rp-body">
                 <span class="rp-name">${esc(r.name)}</span>
                 <span class="rp-src">${esc(r.source || r.kind || '')}</span>
               </span>`
            : `<span class="rp-placeholder">+</span>
               <span class="rp-body">
                 <span class="rp-name muted">选择${label}</span>
                 <span class="rp-src">点击打开遗器列表</span>
               </span>`}
        </button>`;

      const relicCard = `
        <div class="panel calc-slot calc-slot-relic">
          <div class="slot-head">
            <span class="slot-tag">遗器 <em class="opt">配装</em></span>
            <div class="slot-head-acts">
              ${hasRec ? '<button type="button" class="chip sm accent-chip" id="calc-apply-rec" title="套用当前角色推荐遗器套装">推荐</button>' : ''}
              <button type="button" class="chip sm" id="calc-relic-mode" title="切换外圈 4 件套或 2+2 散搭">${state.relicOuterMode === '4' ? '2+2' : '4件套'}</button>
              ${(outer1 || outer2 || inner || state.relicCount > 0) ? '<button type="button" class="chip sm ghost-chip" data-clear="relic">清空</button>' : ''}
            </div>
          </div>
          <div class="relic-slot-list">
            ${relicItemBtn('outer1', state.relicOuterMode === '4' ? '外圈 4件套' : '外圈 2件套 A', outer1)}
            ${state.relicOuterMode === '2+2' ? relicItemBtn('outer2', '外圈 2件套 B', outer2) : ''}
            ${relicItemBtn('inner', '内圈 2件套（位面饰品）', inner)}
          </div>
          <div class="relic-enh">
            <div class="slot-lv-row">
              <span class="slot-lv-lbl">强化估算</span>
              <span class="slot-lv-inputs">
                <select id="calc-rel-cnt" aria-label="强化件数">
                  ${[0, 1, 2, 3, 4, 5, 6].map(n => `<option value="${n}" ${state.relicCount === n ? 'selected' : ''}>${n} 件</option>`).join('')}
                </select>
                <span class="lv-arrow">·</span>
                <input type="number" class="lv-num sm-num" id="calc-rel-from" min="0" max="15" value="${state.relicFrom}" aria-label="遗器起始等级">
                <span class="lv-arrow">→</span>
                <input type="number" class="lv-num sm-num" id="calc-rel-to" min="0" max="15" value="${state.relicTo}" aria-label="遗器目标等级">
              </span>
            </div>
            <div class="slot-quick">
              <button type="button" class="chip sm ${state.relicCount === 6 && state.relicFrom === 0 && state.relicTo === 15 ? 'on' : ''}" data-qrel="6,0,15">6件 +15</button>
              <button type="button" class="chip sm ${state.relicCount === 4 && state.relicFrom === 0 && state.relicTo === 15 ? 'on' : ''}" data-qrel="4,0,15">4件 +15</button>
              <button type="button" class="chip sm ${state.relicCount === 0 ? 'on' : ''}" data-qrel="0,0,15">不计</button>
            </div>
            <div class="relic-enh-sum" title="${rel.exp > 0 ? '' : '仅统计强化经验与信用点，不计入刷取体力'}">
              ${rel.exp > 0
                ? `<span>经验 <b>${fmt(rel.exp)}</b></span><span>${specialIconImg('relicCrystal')}晶块 <b>×${fmt(rel.crystals)}</b>${rel.fragments ? ` + 碎金×${rel.fragments}` : ''}</span><span>${specialIconImg('credit')}<b class="gold">${fmt(rel.credits)}</b></span>`
                : '<span class="hint">仅计强化经验与信用点（不计体力）</span>'}
            </div>
          </div>
        </div>`;

      const A = window.SRAnim;
      if (A && A.smoothSize) {
        A.smoothSize(calcSlots, () => { calcSlots.innerHTML = charCard + lcCard + relicCard; });
      } else {
        calcSlots.innerHTML = charCard + lcCard + relicCard;
      }
      paintRanges(calcSlots);
      bindSlotEvents(c);
    }

    function applyCharRelicRec(c, enableEnhanceIfZero) {
      if (!c || !c.relicRec) return false;
      const s4 = (c.relicRec.sets4 || [])[0];
      const s2 = (c.relicRec.sets2 || [])[0];
      if (!s4 && !s2) return false;
      state.relicOuterMode = '4';
      state.relicOuter1 = s4 ? s4.name : '';
      state.relicOuter2 = '';
      state.relicInner = s2 ? s2.name : '';
      if (enableEnhanceIfZero && state.relicCount === 0) {
        state.relicCount = 6;
        state.relicFrom = 0;
        state.relicTo = 15;
      }
      saveCalcPrefs();
      return true;
    }

    function resetRelicSlot() {
      state.relicOuterMode = '4';
      state.relicOuter1 = '';
      state.relicOuter2 = '';
      state.relicInner = '';
      state.relicCount = 0;
      state.relicFrom = 0;
      state.relicTo = 15;
      saveCalcPrefs();
    }

    function bindSlotEvents(c) {
      calcSlots.querySelectorAll('[data-pick]').forEach(el => {
        el.addEventListener('click', () => openPicker(el.dataset.pick, el.dataset.slot || ''));
      });
      calcSlots.querySelectorAll('[data-clear]').forEach(el => {
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          const k = el.dataset.clear;
          if (k === 'char') {
            calcChar.value = '';
            state.traceMountedCid = null;
            state.traceSummary = null;
            state.lastRecCharId = null;
            resetRelicSlot();
          } else if (k === 'lc') {
            calcCone.value = '';
          } else if (k === 'relic') {
            resetRelicSlot();
          }
          render();
        });
      });

      const applyRec = calcSlots.querySelector('#calc-apply-rec');
      if (applyRec && c && c.relicRec) {
        applyRec.addEventListener('click', () => {
          applyCharRelicRec(c, true);
          render();
        });
      }

      const modeBtn = calcSlots.querySelector('#calc-relic-mode');
      if (modeBtn) {
        modeBtn.addEventListener('click', () => {
          state.relicOuterMode = state.relicOuterMode === '4' ? '2+2' : '4';
          if (state.relicOuterMode === '4') state.relicOuter2 = '';
          saveCalcPrefs();
          render();
        });
      }

      const syncCb = calcSlots.querySelector('#calc-lc-sync');
      if (syncCb) {
        syncCb.addEventListener('change', () => {
          state.lcSync = syncCb.checked;
          if (state.lcSync) {
            state.lcFrom = clampLv(calcFrom.value, 1);
            state.lcTo = clampLv(calcTo.value, MAXLV);
            state.lcAscended = state.charAscended;
          }
          saveCalcPrefs();
          render();
        });
      }

      const charAscCb = calcSlots.querySelector('#calc-char-asc');
      if (charAscCb) {
        charAscCb.addEventListener('change', () => {
          state.charAscended = charAscCb.checked;
          if (state.lcSync) state.lcAscended = state.charAscended;
          render();
        });
      }
      const lcAscCb = calcSlots.querySelector('#calc-lc-asc');
      if (lcAscCb) {
        lcAscCb.addEventListener('change', () => {
          state.lcAscended = lcAscCb.checked;
          render();
        });
      }

      calcSlots.querySelectorAll('[data-lv]').forEach(inp => {
        const key = inp.dataset.lv;
        const onVal = () => {
          const v = clampLv(inp.value, key.endsWith('From') ? 1 : MAXLV);
          if (key === 'cFrom') {
            calcFrom.value = String(v);
            if (calcFromR) calcFromR.value = String(v);
            if (state.lcSync) state.lcFrom = v;
          } else if (key === 'cTo') {
            calcTo.value = String(v);
            if (calcToR) calcToR.value = String(v);
            if (state.lcSync) state.lcTo = v;
          } else if (key === 'lFrom') {
            state.lcSync = false;
            state.lcFrom = v;
          } else if (key === 'lTo') {
            state.lcSync = false;
            state.lcTo = v;
          }
          saveCalcPrefs();
          // 仅同步同槽位的配对控件，避免拖动滑块时丢失焦点
          calcSlots.querySelectorAll(`[data-lv="${key}"]`).forEach(other => {
            if (other !== inp) other.value = String(v);
          });
          if (state.lcSync && (key === 'cFrom' || key === 'cTo')) {
            const lk = key === 'cFrom' ? 'lFrom' : 'lTo';
            calcSlots.querySelectorAll(`[data-lv="${lk}"]`).forEach(other => { other.value = String(v); });
          }
          if (!state.lcSync && syncCb) syncCb.checked = false;
          paintRanges(calcSlots);
          renderResultsOnly();
        };
        inp.addEventListener('input', onVal);
        inp.addEventListener('change', onVal);
      });

      calcSlots.querySelectorAll('[data-qchar]').forEach(b => {
        b.addEventListener('click', () => {
          const [f, t] = b.dataset.qchar.split(',');
          calcFrom.value = f;
          calcTo.value = t;
          syncRangeFromNum();
          saveCalcPrefs();
          render();
        });
      });

      calcSlots.querySelectorAll('[data-qlc]').forEach(b => {
        b.addEventListener('click', () => {
          const [f, t] = b.dataset.qlc.split(',').map(Number);
          state.lcSync = false;
          state.lcFrom = f;
          state.lcTo = t;
          saveCalcPrefs();
          render();
        });
      });

      const relCnt = calcSlots.querySelector('#calc-rel-cnt');
      const relFrom = calcSlots.querySelector('#calc-rel-from');
      const relTo = calcSlots.querySelector('#calc-rel-to');
      if (relCnt) relCnt.addEventListener('change', () => {
        state.relicCount = Number(relCnt.value) || 0;
        saveCalcPrefs();
        render();
      });
      [relFrom, relTo].forEach(el => {
        if (!el) return;
        el.addEventListener('change', () => {
          state.relicFrom = Math.max(0, Math.min(15, parseInt(relFrom.value, 10) || 0));
          state.relicTo = Math.max(0, Math.min(15, parseInt(relTo.value, 10) || 0));
          if (state.relicTo < state.relicFrom) state.relicTo = state.relicFrom;
          saveCalcPrefs();
          render();
        });
      });
      calcSlots.querySelectorAll('[data-qrel]').forEach(b => {
        b.addEventListener('click', () => {
          const [cnt, f, t] = b.dataset.qrel.split(',').map(Number);
          state.relicCount = cnt;
          state.relicFrom = f;
          state.relicTo = t;
          saveCalcPrefs();
          render();
        });
      });
    }

    /* ---------- 嵌入行迹图面板 ---------- */
    function syncEmbeddedTrace(c) {
      if (!calcTraceBox) return;
      if (!c) {
        calcTraceBox.hidden = true;
        calcTraceBox.innerHTML = '';
        state.traceMountedCid = null;
        state.traceSummary = null;
        return;
      }
      calcTraceBox.hidden = false;
      if (state.traceMountedCid === c.id && calcTraceBox.querySelector('.tr-svg')) {
        updateTracePanelBadge();
        return;
      }
      state.traceMountedCid = c.id;
      const withTraces = localStorage.getItem('sr.traces') !== '0';
      const presetDefs = [
        { id: 'full', label: '全满', tip: '全部行迹点满' },
        { id: 'advanced', label: '进阶', tip: '1/10/10/10 + 全部额外能力与属性' },
        { id: 'common', label: '常用', tip: '1/8/8/8 + 全部额外能力与属性' },
        { id: 'starter', label: '开荒', tip: '1/6/6/6 + 关键额外能力' },
        { id: 'none', label: '不计', tip: '清空行迹消耗' },
      ];
      calcTraceBox.innerHTML = `
        <div class="panel calc-trace-panel ${state.traceOpen ? 'is-open' : ''}">
          <div class="calc-trace-head">
            <div class="calc-trace-title">
              <h3>${esc(c.name)} · 行迹</h3>
              <span class="badge" id="calc-trace-badge">加载行迹图…</span>
            </div>
            <div class="calc-trace-bar-acts">
              <div class="calc-trace-presets" role="group" aria-label="快捷行迹档位">
                ${presetDefs.map(p => `<button type="button" class="chip sm" data-quick-preset="${p.id}" title="${p.tip}">${p.label}</button>`).join('')}
              </div>
              <button type="button" class="chip sm accent-chip calc-trace-toggle" id="calc-trace-toggle" aria-expanded="${state.traceOpen ? 'true' : 'false'}"><span class="tt-lbl">${state.traceOpen ? '收起图' : '行迹图'}</span><span class="tt-chev" aria-hidden="true">▾</span></button>
            </div>
          </div>
          <div class="calc-trace-collapse" aria-hidden="${state.traceOpen ? 'false' : 'true'}">
            <div class="calc-trace-stage"><div class="calc-trace-stage-inner"></div></div>
          </div>
        </div>`;

      const stage = calcTraceBox.querySelector('.calc-trace-stage-inner');
      const collapseEl = calcTraceBox.querySelector('.calc-trace-collapse');
      const tog = calcTraceBox.querySelector('#calc-trace-toggle');
      calcTraceBox.querySelectorAll('[data-quick-preset]').forEach(btn => {
        btn.addEventListener('click', () => {
          const target = stage.querySelector(`.tr-preset-btn[data-preset="${btn.dataset.quickPreset}"]`);
          if (target) target.click();
        });
      });
      if (tog) {
        tog.addEventListener('click', () => {
          const panel = calcTraceBox.querySelector('.calc-trace-panel');
          state.traceOpen = !state.traceOpen;
          if (panel) panel.classList.toggle('is-open', state.traceOpen);
          if (collapseEl) collapseEl.setAttribute('aria-hidden', state.traceOpen ? 'false' : 'true');
          tog.setAttribute('aria-expanded', state.traceOpen ? 'true' : 'false');
          const lbl = tog.querySelector('.tt-lbl');
          if (lbl) lbl.textContent = state.traceOpen ? '收起图' : '行迹图';
        });
      }

      if (typeof window.SRTraceView !== 'undefined' && window.SRTraceView.render) {
        window.SRTraceView.render(c.id, {
          D, chars, items, fmt, esc, iconUrl,
          embed: true,
          uid: 'calc-tr',
          container: stage,
          defaultPreset: withTraces ? 'full' : 'none',
          onChange: (summary) => {
            if (state.traceMountedCid !== summary.cid) return;
            const prev = state.traceSummary;
            state.traceSummary = summary;
            if (prev && prev.cid === summary.cid && summary.credits > 0 && localStorage.getItem('sr.traces') === '0') {
              try { localStorage.setItem('sr.traces', '1'); } catch (e) { /* ignore */ }
            }
            updateTracePanelBadge();
            renderResultsOnly();
          },
        });
      } else {
        stage.innerHTML = '<p class="hint">行迹图模块未加载</p>';
      }
    }

    function updateTracePanelBadge() {
      const badge = calcTraceBox && calcTraceBox.querySelector('#calc-trace-badge');
      if (!badge) return;
      const s = state.traceSummary;
      if (!s) { badge.textContent = '使用默认满行迹'; return; }
      const pMap = { none: '不计行迹', starter: '开荒 1/6/6/6', common: '常用 1/8/8/8', advanced: '进阶 1/10/10/10', full: '全满', custom: '自定义' };
      badge.textContent = `${pMap[s.preset] || '自定义'} · 信用点 ${fmt(s.credits)}`;
      calcTraceBox.querySelectorAll('[data-quick-preset]').forEach(btn => {
        btn.classList.toggle('on', btn.dataset.quickPreset === s.preset);
      });
    }

    function matChipOcr(id, need) {
      const baseHtml = matChip(id, need);
      if (!state.ocr || !state.ocr.exists) return baseHtml;
      const bag = state.ocr.items || {};
      if (!Object.prototype.hasOwnProperty.call(bag, String(id))) return baseHtml;
      const have = Math.max(0, Number(bag[String(id)]) || 0);
      const ok = have >= need;
      const tag = ok
        ? `<span class="mchip-ocr ok">✓ ${fmt(have)}</span>`
        : `<span class="mchip-ocr lack">有 ${fmt(have)}</span>`;
      let html = baseHtml.replace(/<\/span>\s*$/, `${tag}</span>`);
      if (ok) html = html.replace('class="mchip', 'class="mchip ocr-enough');
      return html;
    }

    /* ---------- 计算明细模块 ---------- */
    function calcPart(kind, target, x, y, ascended) {
      if (!target) return '';
      const r = SRData.materials(kind, target, x, y, { ascended: !!ascended });
      const exp = r.exp, credits = r.levelCredits, ascCredits = r.ascCredits;
      const books = { list: r.books, rest: r.rest };
      const stages = r.stages;
      const label = kind === 'character' ? '角色' : '光锥';
      const pathInfo = kind === 'character' ? ` · ${esc(target.path)}·${esc(target.element)}` : (target.path ? ` · ${esc(target.path)}` : '');

      const booksHtml = books.list.map(b => {
        const it = items[b.id] || { name: b.id, rarity: 4, sources: [] };
        const src = (it.sources || [])[0];
        return `<li class="mat r${it.rarity}" title="${esc(it.name)} ×${fmt(b.count)}${src ? '\n' + esc(src.text) : ''}">
          <img src="${iconUrl(it.icon)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
          <div class="mline"><span class="nm">${esc(it.name)}</span><span class="num">×${fmt(b.count)}</span></div>
          <div class="src"><span class="key">${esc(src ? src.text : '拟造花萼（金）· 各处')}</span><span>${esc(label)}经验材料</span></div>
        </li>`;
      }).join('') || '<li class="hint">经验为 0</li>';

      const stageHtml = stages.length ? stages.map(s => `
        <div class="stage">
          <span class="stage-lv">${s.level} 级突破</span>
          <div class="mchipset">${(Array.isArray(s.mats) ? s.mats.map(m => matChipOcr(m.id, m.count)) : Object.entries(s.mats).map(([id, n]) => matChipOcr(id, n))).join('')}
            <span class="mchip credit">${specialIconImg('credit', '')}<span>信用点</span> <b>${fmt(s.credits)}</b></span></div>
        </div>`).join('') : '<p class="hint">这一段不跨晋阶节点，无需晋阶材料。</p>';

      return `
        <div class="panel calc-part">
          <h3>${label}：${esc(target.name)}${pathInfo} <span class="badge">${x} → ${y} 级</span></h3>
          <div class="summary">
            <div><div class="k">所需经验</div><div class="v">${fmt(exp)}</div></div>
            <div><div class="k">升级信用点</div><div class="v">${fmt(credits)}</div></div>
            <div><div class="k">晋阶信用点</div><div class="v">${fmt(ascCredits)}</div></div>
            <div><div class="k">信用点合计</div><div class="v">${fmt(credits + ascCredits)}</div></div>
          </div>
          <div class="credits">经验书折算 ${books.rest ? `（余 ${fmt(books.rest)} 经验，可按低级书微调）` : '（刚好）'}</div>
          <ul class="mats">${booksHtml}</ul>
          <h4 class="subhead">晋阶材料</h4>
          ${stageHtml}
        </div>`;
    }

    function renderTraceMatsPart(c, withTraces) {
      if (!c) return '';
      const ov = currentTraceOverride(c);
      const tr = !withTraces ? { credits: 0, mats: {} } : (ov || c.trace || { credits: 0, mats: {} });
      const entries = Object.entries(tr.mats || {}).filter(([, n]) => n > 0);
      return `
        <div class="panel calc-part">
          <h3>行迹材料：${esc(c.name)} <span class="badge">${withTraces ? `信用点 ${fmt(tr.credits || 0)}` : '已关闭计入'}</span></h3>
          ${entries.length
            ? `<div class="mchipset">${entries.map(([id, n]) => matChipOcr(id, n)).join('')}<span class="mchip credit">${specialIconImg('credit', '')}<span>信用点</span> <b>${fmt(tr.credits || 0)}</b></span></div>`
            : '<p class="hint">当前行迹配置无需消耗材料。</p>'}
        </div>`;
    }

    function renderRelicMatsPart() {
      const outer1 = findRelic(state.relicOuter1);
      const outer2 = state.relicOuterMode === '2+2' ? findRelic(state.relicOuter2) : null;
      const inner = findRelic(state.relicInner);
      const rel = relicSummary();
      if (!outer1 && !outer2 && !inner && rel.exp === 0) return '';
      const setsHtml = [
        outer1 && { tag: state.relicOuterMode === '4' ? '外圈 4件套' : '外圈 2件套 A', r: outer1 },
        outer2 && { tag: '外圈 2件套 B', r: outer2 },
        inner && { tag: '内圈 2件套', r: inner },
      ].filter(Boolean).map(({ tag, r }) => `
        <div class="calc-rel-detail">
          <img src="${iconUrl(r.icon)}" alt="" onerror="this.style.visibility='hidden'">
          <div>
            <div class="crd-head"><span class="badge">${tag}</span> <b>${esc(r.name)}</b> <span class="hint">${esc(r.source || '')}</span></div>
            ${r.set2 ? `<div class="crd-fx"><b>2件：</b>${esc(r.set2)}</div>` : ''}
            ${state.relicOuterMode === '4' && r.set4 ? `<div class="crd-fx"><b>4件：</b>${esc(r.set4)}</div>` : ''}
          </div>
        </div>`).join('');

      return `
        <div class="panel calc-part">
          <h3>遗器配置与强化 <span class="badge">${rel.count > 0 ? `${rel.count} 件 · +${rel.from} → +${rel.to}` : '仅配装参考'}</span></h3>
          ${setsHtml}
          ${rel.exp > 0 ? `
            <div class="summary" style="margin-top:12px">
              <div><div class="k">遗器经验</div><div class="v">${fmt(rel.exp)}</div></div>
              <div><div class="k">${specialIconImg('relicCrystal')}遗失晶块 (1000)</div><div class="v">×${fmt(rel.crystals)}</div></div>
              <div><div class="k">${specialIconImg('relicFragment')}遗失碎金 (500)</div><div class="v">×${fmt(rel.fragments)}${rel.rest ? ` (+${rel.rest})` : ''}</div></div>
              <div><div class="k">${specialIconImg('credit')}强化信用点</div><div class="v">${fmt(rel.credits)}</div></div>
            </div>` : ''}
        </div>`;
    }

    function renderRoutesTab(c, lc, cRes, lcRes, withTraces) {
      if (!c && !lc) return '<div class="panel"><p class="hint">先选择角色或光锥。</p></div>';
      const bag = new Map();
      const pushMat = (id, n) => {
        if (!n || n <= 0) return;
        const it = items[id] || {};
        for (const s of it.sources || []) {
          if (!['stagnant', 'calyx', 'echo'].includes(s.kind) || !s.place) continue;
          const key = s.kind + '|' + s.place;
          if (!bag.has(key)) bag.set(key, { kind: s.kind, place: s.place, items: new Map() });
          const b = bag.get(key);
          b.items.set(id, (b.items.get(id) || 0) + n);
        }
      };
      if (cRes && cRes.mats) for (const m of cRes.mats) pushMat(m.id, m.count);
      if (lcRes && lcRes.mats) for (const m of lcRes.mats) pushMat(m.id, m.count);
      if (c && withTraces) {
        const ov = currentTraceOverride(c);
        const tr = ov || c.trace || {};
        for (const [id, n] of Object.entries(tr.mats || {})) pushMat(id, n);
      }
      const order = { stagnant: 0, calyx: 1, echo: 2 };
      const list = [...bag.values()]
        .sort((a, b) => order[a.kind] - order[b.kind] || a.place.localeCompare(b.place))
        .map(b => ({
          kind: b.kind,
          place: b.place,
          items: [...b.items.entries()].map(([id, count]) => ({ id, count })),
        }));
      const outer1 = findRelic(state.relicOuter1);
      const outer2 = state.relicOuterMode === '2+2' ? findRelic(state.relicOuter2) : null;
      const inner = findRelic(state.relicInner);
      const kindLbl = { stagnant: '凝滞虚影', calyx: '拟造花萼', echo: '历战余响' };
      const rowsHtml = list.map(g => `
        <div class="route-row">
          <div class="route-head"><span class="badge">${kindLbl[g.kind] || g.kind}</span><b>${esc(g.place)}</b></div>
          <div class="mchipset">${g.items.map(m => matChip(m.id, m.count)).join('')}</div>
        </div>`).join('');
      const relicPlaces = [outer1, outer2, inner].filter(Boolean).map(r => `
        <div class="route-row">
          <div class="route-head"><span class="badge">${isInnerRelic(r) ? '差分宇宙' : '侵蚀隧洞'}</span><b>${esc(r.source || r.name)}</b></div>
          <div class="mchipset"><span class="mchip route-relic-chip"><img src="${iconUrl(r.icon)}" alt="" loading="lazy" onerror="this.style.display='none'"><span>${esc(r.name)}</span></span></div>
        </div>`).join('');
      return `
        <div class="panel">
          <h3>材料与遗器刷取出处 <span class="hint">已按当前等级区间、光锥与行迹勾选实时汇总</span></h3>
          ${rowsHtml || '<p class="hint">当前等级区间与行迹配置暂无需要刷取的秘境材料。</p>'}
          ${relicPlaces}
        </div>`;
    }

    /* ---------- 刷取计划 ---------- */
    function rateInputs(R) {
      const rows = [
        ['calyx.trace.purple', '行迹花萼「紫」/次', R.calyx.trace.purple],
        ['calyx.trace.blue', '行迹花萼「蓝」/次', R.calyx.trace.blue],
        ['calyx.trace.green', '行迹花萼「绿」/次', R.calyx.trace.green],
        ['calyx.exp.character', '角色经验/次', R.calyx.exp.character],
        ['calyx.exp.lightcone', '光锥经验/次', R.calyx.exp.lightcone],
        ['calyx.credits', '信用点/次', R.calyx.credits],
        ['stagnant.perRun', '凝滞虚影材料/次', R.stagnant.perRun],
        ['echo.perRun', '周本材料/次', R.echo.perRun],
        ['echo.weeklyCap', '周本每周上限', R.echo.weeklyCap],
      ];
      return rows.map(([k, label, v]) => `
        <label class="rate"><span>${label}</span>
          <input type="number" step="any" min="0" data-rate="${k}" value="${v}">
        </label>`).join('');
    }

    function planBase(c, lc, cx, cy, lx, ly, extraCredits) {
      const over = readJSON(P_RATES, {});
      const withTraces = localStorage.getItem('sr.traces') !== '0';
      const ocrOwned = (state.ocr && state.ocr.exists) ? state.ocr.items : undefined;
      const p = SRData.plan({
        character: c || undefined,
        lightCone: lc || undefined,
        charFrom: cx, charTo: cy,
        lcFrom: lx, lcTo: ly,
        charAscended: state.charAscended,
        lcAscended: state.lcAscended,
        rates: over,
        owned: ocrOwned,
        includeTraces: withTraces,
        traceOverride: withTraces ? currentTraceOverride(c) : null,
        extraCredits: extraCredits || 0,
      });
      return {
        rates: p.rates,
        weeklyCap: (p.rates.echo && p.rates.echo.weeklyCap) || 3,
        rows: p.rows.map(r => ({
          key: r.key, kind: r.kind, label: r.label, icon: r.icon || '', detail: r.detail, detailItems: r.detailItems || null, need: r.need,
          ocrOwned: r.owned || 0,
          perRun: r.perRun, perRunUnit: r.perRunUnit, source: r.source || '', unit: r.unit,
        })),
      };
    }

    function rowCalc(r, owned, rates) {
      const need = r.need || 0;
      const hasManual = owned && Object.prototype.hasOwnProperty.call(owned, r.key);
      const rawOwn = Math.max(0, Number(hasManual ? owned[r.key] : (r.ocrOwned || 0)));
      const own = rawOwn >= need - 1e-4 ? need : rawOwn;
      const lack = Math.max(0, need - own);
      const up = (n) => (n > 1e-9 ? Math.ceil(n - 1e-9) : 0);
      const runs = r.perRun > 0 ? up(lack / r.perRun) : ((r.kind === 'enemy' || r.kind === 'fate') ? null : 0);
      const st = (rates && rates.stamina) || { calyx: 10, stagnant: 30, echo: 30 };
      const perRunStamina = { 'calyx-exp': st.calyx, 'calyx-credits': st.calyx, 'calyx-trace': st.calyx, stagnant: st.stagnant, echo: st.echo }[r.kind] || 0;
      return { own, lack, runs, stamina: runs ? runs * perRunStamina : 0 };
    }

    function planTotals(base, owned) {
      let runs = 0, stamina = 0, echoRuns = 0, calyxRuns = 0, stagnantRuns = 0;
      let totalRatio = 0, ratioCnt = 0;
      for (const r of base.rows) {
        const d = rowCalc(r, owned, base.rates);
        runs += d.runs || 0;
        stamina += d.stamina || 0;
        if (r.kind === 'echo') echoRuns += d.runs || 0;
        else if (r.kind === 'stagnant') stagnantRuns += d.runs || 0;
        else if (r.kind && r.kind.startsWith('calyx')) calyxRuns += d.runs || 0;
        if (r.need > 0 && r.kind !== 'enemy' && r.kind !== 'fate') {
          totalRatio += Math.min(1, d.own / r.need);
          ratioCnt += 1;
        }
      }
      const sc = staminaCreditInfo(stamina);
      const readyPct = ratioCnt > 0 ? Math.round((totalRatio / ratioCnt) * 100) : 100;
      return {
        runs, stamina, echoRuns, calyxRuns, stagnantRuns,
        days: stamina > 0 ? Math.round((stamina / 240) * 10) / 10 : 0,
        deductStamina: sc.deduct,
        netStamina: sc.netStamina,
        netDays: sc.netDays,
        hasStaminaCredit: sc.hasStamina,
        readyPct,
        weeks: base.weeklyCap ? Math.ceil(echoRuns / base.weeklyCap) : 0,
      };
    }

    function staminaSubText(t) {
      if (!t || !t.stamina) return '无需额外开拓力';
      if (t.hasStaminaCredit && t.deductStamina > 0) {
        if (t.netStamina <= 0) return `扣现有 ${fmt(t.deductStamina)} 后已足够（当天可刷齐）`;
        const eta = fmtEtaDate(t.netDays);
        return `扣现有 ${fmt(t.deductStamina)} 后还需 ${fmt(t.netStamina)}（约 ${t.netDays} 天${eta ? ` · 预计 ${eta}` : ''}）`;
      }
      const eta = fmtEtaDate(t.days);
      return `约 ${t.days} 天（按 240/天${eta ? ` · 预计 ${eta}` : ''}）`;
    }

    function rowBagBreakdown(r) {
      if (!state.ocr || !state.ocr.exists) return '';
      const bag = state.ocr.items || {};
      if (r.kind === 'calyx-exp') {
        const isLc = r.key === 'exp-lightcone';
        const ids = isLc ? [['223', '紫'], ['222', '蓝'], ['221', '绿']] : [['213', '紫'], ['212', '蓝'], ['211', '绿']];
        const parts = ids.map(([id, lbl]) => `${lbl} ${fmt(Number(bag[id]) || 0)}`);
        if (!ids.some(([id]) => Number(bag[id]) > 0)) return '';
        return `<div class="pdetail-bag">背包经验书：${parts.join(' · ')} ⇒ 折算 <b>${fmt(Math.round(r.ocrOwned || 0))}</b> 经验</div>`;
      }
      if (r.kind === 'calyx-trace' && r.detailItems && r.detailItems.length) {
        // 查同系列 紫/蓝/绿 3 阶材料（按同 series/icon 前缀或 detailItems 的稀有度）
        const byRar = { 4: [], 3: [], 2: [] };
        for (const m of r.detailItems) {
          const it = items[m.id];
          const rar = (it && it.rarity) || 4;
          if (byRar[rar]) byRar[rar].push({ id: String(m.id), name: m.name, n: Number(bag[String(m.id)]) || 0 });
        }
        const parts = [];
        if (byRar[4].length) parts.push(`紫 ${fmt(byRar[4].reduce((s, x) => s + x.n, 0))}`);
        if (byRar[3].length) parts.push(`蓝 ${fmt(byRar[3].reduce((s, x) => s + x.n, 0))}`);
        if (byRar[2].length) parts.push(`绿 ${fmt(byRar[2].reduce((s, x) => s + x.n, 0))}`);
        if (!parts.length || !(r.ocrOwned > 0)) return '';
        return `<div class="pdetail-bag">背包三阶合成：${parts.join(' · ')} ⇒ 折算 <b>${num(r.ocrOwned)}</b> 紫</div>`;
      }
      return '';
    }

    function renderInventoryTab(needMap) {
      const ocr = state.ocr || emptyOcr();
      if (!ocr.exists) {
        return `<div class="panel">
          <h3>背包库存 <span class="hint">尚未同步数据</span></h3>
          <p class="hint">连接 StarRailOCR 推送 <code>POST /api/inventory</code>，或点击右上角「⚙ 设置」导入本地 JSON 后，即可在此按分类核对与微调全部材料数量。</p>
        </div>`;
      }
      const bag = ocr.items || {};
      const q = (state.invQuery || '').trim().toLowerCase();
      const onlyUsed = !!state.invOnlyUsed;
      const groups = [
        { key: 'common', title: '通用资产（信用点 / 经验书）', list: [] },
        { key: 'stagnant', title: '晋阶材料（凝滞虚影）', list: [] },
        { key: 'calyx', title: '行迹材料（拟造花萼）', list: [] },
        { key: 'weekly', title: '历战余响 & 命运的足迹', list: [] },
        { key: 'enemy', title: '敌方掉落 & 其它', list: [] },
      ];
      const gMap = Object.fromEntries(groups.map(g => [g.key, g]));
      const ids = new Set([...Object.keys(bag), ...Object.keys(needMap || {})]);
      for (const id of ids) {
        const it = items[id];
        if (!it && !(id in bag)) continue;
        const name = (it && it.name) || `材料 #${id}`;
        const have = Math.max(0, Number(bag[id]) || 0);
        const need = Math.max(0, Number((needMap || {})[id]) || 0);
        if (onlyUsed && need <= 0) continue;
        if (q && !name.toLowerCase().includes(q) && !String(id).includes(q)) continue;
        let gKey = 'enemy';
        if (id === '2' || ['211', '212', '213', '221', '222', '223'].includes(id)) gKey = 'common';
        else if (it && it.kind === 'stagnant') gKey = 'stagnant';
        else if (it && it.kind === 'calyx') gKey = 'calyx';
        else if (it && (it.kind === 'weekly' || it.kind === 'echo' || it.kind === 'trace_stone' || id === '241')) gKey = 'weekly';
        gMap[gKey].list.push({ id, name, icon: (it && it.icon) || '', rarity: (it && it.rarity) || 3, have, need });
      }
      const sections = groups.filter(g => g.list.length > 0).map(g => {
        g.list.sort((a, b) => (b.need > 0 ? 1 : 0) - (a.need > 0 ? 1 : 0) || b.rarity - a.rarity || a.name.localeCompare(b.name, 'zh'));
        const cards = g.list.map(x => {
          const used = x.need > 0;
          const enough = used && x.have >= x.need;
          const subHtml = used
            ? (enough ? `<span class="ok">本次需 ${fmt(x.need)} · 已齐 ✓</span>` : `<span class="lack">本次需 ${fmt(x.need)} · 缺 ${fmt(x.need - x.have)}</span>`)
            : `<span>ID ${esc(x.id)}</span>`;
          const icoSrc = x.icon ? iconUrl(x.icon) : (x.id === '2' ? specialIconUrl('credit') : '');
          return `<div class="inv-card ${used ? 'is-used' : ''} ${enough ? 'is-enough' : ''}">
            ${icoSrc ? `<img class="inv-ico" src="${icoSrc}" alt="" loading="lazy" onerror="this.style.display='none'">` : ''}
            <div class="inv-body">
              <div class="inv-name" title="${esc(x.name)}">${esc(x.name)}</div>
              <div class="inv-sub">${subHtml}</div>
            </div>
            <input type="number" class="inv-edit" min="0" step="1" data-inv-id="${esc(x.id)}" value="${Math.round(x.have)}" aria-label="${esc(x.name)} 数量">
          </div>`;
        }).join('');
        return `<div class="inv-group"><h4 class="inv-group-title">${g.title} <span class="badge">${g.list.length}</span></h4><div class="inv-grid">${cards}</div></div>`;
      }).join('');

      return `<div class="panel">
        <h3>背包库存核对 <span class="hint">支持直接修改单条数量以修正偶发 OCR 识别偏差，改动立即重算刷取计划</span></h3>
        <div class="inv-toolbar">
          <input type="search" class="inv-search" id="inv-search" placeholder="搜索材料名或 ID…" value="${esc(state.invQuery || '')}">
          <label class="trace-toggle"><input type="checkbox" id="inv-only-used" ${onlyUsed ? 'checked' : ''}> 仅看本次养成相关</label>
        </div>
        ${sections || '<p class="hint">没有匹配的材料。</p>'}
      </div>`;
    }

    function totalsHtml(t) {
      const stamExtra = t.stamina
        ? (t.hasStaminaCredit && t.deductStamina > 0
          ? (t.netStamina <= 0 ? `（现有 ${fmt(t.deductStamina)} 已够）` : `（扣现有后还需 ${fmt(t.netStamina)}，约 ${t.netDays} 天）`)
          : `（约 ${t.days} 天）`)
        : '';
      return `<span>合计 <b>${fmt(t.runs)}</b> 次</span>
        <span>开拓力 <b>${fmt(t.stamina)}</b>${stamExtra}</span>
        <span>其中历战余响 <b>${fmt(t.echoRuns)}</b> 次${t.weeks > 1 ? `（约 ${t.weeks} 周）` : ''}</span>`;
    }

    let planBaseCache = null;

    function renderPlan(base) {
      if (typeof SRData === 'undefined' || !SRData.plan) {
        return '<div class="panel plan"><h3>刷取计划</h3><p class="hint">srdata.js 未加载</p></div>';
      }
      if (!base) {
        return '<div class="panel plan"><h3>刷取计划</h3><p class="hint">先选角色或光锥。</p></div>';
      }
      const owned = readPlanOwned();
      const withTraces = localStorage.getItem('sr.traces') !== '0';
      const rows = base.rows.filter(r => r.kind !== 'enemy' && r.kind !== 'fate');
      const noStamRows = base.rows.filter(r => r.kind === 'fate' || r.kind === 'enemy');
      const detailChips = (list, withLack, rowLack) => list.map(m => {
        const ico = m.icon || (items[m.id] && items[m.id].icon) || '';
        const img = ico ? `<img class="pdetail-ico" src="${iconUrl(ico)}" alt="" loading="lazy" onerror="this.style.display='none'">` : '';
        const effLack = (withLack && list.length === 1 && rowLack != null) ? rowLack : m.lack;
        const lackTxt = withLack && effLack != null ? `（缺 <span class="dlack">${fmt(Math.round(effLack))}</span>）` : '';
        return `<span class="pdetail-chip">${img}<span>${esc(m.name)}</span> <b>×${fmt(m.count)}</b>${lackTxt}</span>`;
      }).join('');

      const body = rows.map(r => {
        const d = rowCalc(r, owned, base.rates);
        const done = d.lack <= 1e-4 && r.need > 0;
        const hasManual = Object.prototype.hasOwnProperty.call(owned, r.key);
        const hasOcr = !!(state.ocr && state.ocr.exists && (r.ocrOwned || 0) > 0);
        const srcBadge = hasManual
          ? `<span class="src-tag manual">手动</span>`
          : (hasOcr ? `<span class="src-tag ocr">OCR</span>` : '');
        const resetOneBtn = (hasManual && state.ocr && state.ocr.exists)
          ? `<button type="button" class="plan-reset-one" title="恢复为 OCR 数值">↺OCR</button>` : '';
        const isFloat = !Number.isInteger(r.need);
        const stepAttr = isFloat ? '0.1' : '1';
        const ownDisplay = isFloat ? Math.round(d.own * 100) / 100 : Math.round(d.own);
        const rowIconSrc = r.icon
          ? iconUrl(r.icon)
          : (r.kind === 'calyx-credits' ? specialIconUrl('credit') : '');
        const detailHtml = r.detailItems && r.detailItems.length
          ? `<div class="pdetail">${detailChips(r.detailItems, r.kind === 'echo', d.lack)}</div>`
          : (r.detail ? `<div class="pdetail">${r.detail.map(esc).join(' · ')}</div>` : '');
        const bagHtml = rowBagBreakdown(r);
        const hideCls = (state.hideDone && done) ? ' is-hidden-done' : '';
        return `<tr data-key="${esc(r.key)}" data-kind="${esc(r.kind)}" data-float="${isFloat ? '1' : '0'}" class="${done ? 'is-done' : ''}${hideCls}">
          <td>
            <div class="plan-item-cell">
              ${rowIconSrc ? `<img class="plan-ico" src="${rowIconSrc}" alt="" loading="lazy" onerror="this.style.display='none'">` : ''}
              <div>
                <b>${esc(r.label)}</b>${srcBadge}
                ${r.source ? `<span class="psrc">${esc(r.source)}</span>` : ''}
                ${detailHtml}
                ${bagHtml}
              </div>
            </div>
          </td>
          <td class="r need" data-label="需要">${num(r.need)}</td>
          <td class="owncell" data-label="已有">
            <div class="own-wrap">
              <input type="range" class="orng" min="0" max="${r.need}" step="${stepAttr}" value="${ownDisplay}" aria-label="${esc(r.label)} 已拥有">
              <input type="number" class="onum" min="0" max="${r.need}" step="${stepAttr}" value="${ownDisplay}" aria-label="${esc(r.label)} 已拥有数量">
              <button type="button" class="plan-fill" title="${done ? '清零' : '标记已齐'}">${done ? '↺' : '✓'}</button>
              ${resetOneBtn}
            </div>
          </td>
          <td class="r lack" data-label="缺少">${done ? '<span class="done-tag">已齐</span>' : num(d.lack)}</td>
          <td class="r per" data-label="每次">${r.perRun ? num(r.perRun) : '—'}</td>
          <td class="r runs" data-label="次数">${d.runs ? fmt(d.runs) : '—'}</td>
          <td class="r stam" data-label="体力">${d.stamina ? fmt(d.stamina) : '—'}</td>
        </tr>`;
      }).join('');
      const enemyNote = noStamRows.map((r, idx) => {
        const showLack = !!(state.ocr && state.ocr.exists);
        const bag = (state.ocr && state.ocr.items) || {};
        const list = r.detailItems || [];
        let sumBadge = '';
        if (r.kind === 'fate') {
          const totalNeed = list.reduce((acc, it) => acc + (Number(it.count) || 0), 0);
          if (showLack && list.length) {
            const lack = list.reduce((acc, it) => acc + Math.max(0, (Number(it.count) || 0) - Math.max(0, Number(bag[String(it.id)]) || 0)), 0);
            sumBadge = lack <= 0
              ? `<span class="ef-badge is-ok">需 ${fmt(totalNeed)} · ✓ 已齐</span>`
              : `<span class="ef-badge is-lack">需 ${fmt(totalNeed)} · 缺 ${fmt(lack)}</span>`;
          } else {
            sumBadge = `<span class="ef-badge">需 ${fmt(totalNeed)}</span>`;
          }
        } else {
          const totalKinds = list.length || (r.detail ? r.detail.length : 0);
          if (showLack && list.length) {
            const lackKinds = list.filter(it => Math.max(0, Number(bag[String(it.id)]) || 0) < (Number(it.count) || 0)).length;
            sumBadge = lackKinds === 0
              ? `<span class="ef-badge is-ok">共 ${totalKinds} 种 · ✓ 已齐</span>`
              : `<span class="ef-badge is-lack">共 ${totalKinds} 种 · 缺 ${lackKinds} 种</span>`;
          } else {
            sumBadge = `<span class="ef-badge">共 ${totalKinds} 种</span>`;
          }
        }
        const bodyChips = list.length
          ? `<span class="enemy-chips">${detailChips(list, showLack)}</span>`
          : r.detail.map(esc).join('，');
        const tailHint = r.kind === 'fate'
          ? '不耗开拓力，通过模拟/差分宇宙积分、无名勋礼、活动或商店兑换获取'
          : '不耗开拓力，按地图 / 模拟宇宙刷取';
        return `
          <div class="enemy-fold" data-enemy-fold="${idx}">
            <button type="button" class="enemy-fold-head" aria-expanded="false">
              <span class="ef-title">${esc(r.label)}</span>
              ${sumBadge}
              <span class="ef-chev" aria-hidden="true">▾</span>
            </button>
            <div class="enemy-fold-collapse" aria-hidden="true">
              <div class="enemy-fold-body">
                <div class="enemy-fold-inner">
                  ${bodyChips}
                  <div class="hint ef-hint">${tailHint}</div>
                </div>
              </div>
            </div>
          </div>`;
      }).join('');
      const t = planTotals(base, owned);
      return `<div class="panel plan">
        <h3>刷取计划 <span class="hint">拖动每行「已有」，缺口与次数实时重算</span>
          <span class="plan-head-tools">
            <label class="trace-toggle"><input type="checkbox" id="plan-hide-done" ${state.hideDone ? 'checked' : ''}> 只看缺口</label>
            <label class="trace-toggle"><input type="checkbox" id="plan-traces" ${withTraces ? 'checked' : ''}> 含行迹</label>
          </span></h3>
        <div class="plan-table-wrap">
          <table class="plan-table">
            <thead><tr><th>项目</th><th class="r">需要</th><th>已有</th><th class="r">缺少</th><th class="r">每次</th><th class="r">次数</th><th class="r">体力</th></tr></thead>
            <tbody>${body}</tbody>
          </table>
        </div>
        ${enemyNote}
        <div class="plan-foot">
          <div class="plan-total">${totalsHtml(t)}</div>
          <div class="plan-foot-acts">
            <button type="button" class="chip sm accent-chip" id="plan-export-runner" title="将当前缺口刷取计划写入 <dataRoot>/user/farm_plan.json，供 StarRailRunner 自动读取">同步刷本计划</button>
            <button type="button" class="chip sm" id="plan-clear">清空已填</button>
          </div>
        </div>
      </div>`;
    }

    function updateDashboard(t, totalCredits, breakdownText) {
      const dash = calcOut.querySelector('.calc-dash');
      if (!dash) return;
      const bump = (el, next) => {
        if (!el || el.textContent === next) return;
        el.textContent = next;
        if (window.SRAnim && window.SRAnim.bump) window.SRAnim.bump(el);
      };
      const elC = dash.querySelector('[data-dash="credits"]');
      const elS = dash.querySelector('[data-dash="stamina"]');
      const elR = dash.querySelector('[data-dash="runs"]');
      const elE = dash.querySelector('[data-dash="echo"]');
      if (elC && totalCredits != null) {
        bump(elC.querySelector('.dv'), fmt(totalCredits));
        if (breakdownText != null) elC.querySelector('.ds').textContent = breakdownText;
      }
      if (elS && t) {
        bump(elS.querySelector('.dv'), fmt(t.stamina));
        elS.querySelector('.ds').textContent = staminaSubText(t);
      }
      if (elR && t) {
        bump(elR.querySelector('.dv'), fmt(t.runs) + ' 次');
        elR.querySelector('.ds').textContent = `花萼 ${t.calyxRuns} · 虚影 ${t.stagnantRuns} · 周本 ${t.echoRuns} · 已备齐 ${t.readyPct}%`;
        const bar = elR.querySelector('.dash-prog > i');
        if (bar) bar.style.width = t.readyPct + '%';
      }
      if (elE && t) {
        bump(elE.querySelector('.dv'), fmt(t.echoRuns) + ' 次');
        elE.querySelector('.ds').innerHTML = t.weeks ? `约需 ${t.weeks} 周（每周 3 次）` : '<span class="dash-ok">无需刷周本 / 已齐</span>';
      }
    }

    function refreshPlan() {
      const base = planBaseCache;
      if (!base) return;
      const owned = readPlanOwned();
      calcOut.querySelectorAll('.plan-table tbody tr').forEach(tr => {
        const r = base.rows.find(x => x.key === tr.dataset.key);
        if (!r) return;
        const d = rowCalc(r, owned, base.rates);
        const done = d.lack <= 1e-4 && r.need > 0;
        tr.classList.toggle('is-done', done);
        tr.classList.toggle('is-hidden-done', !!(state.hideDone && done));
        tr.querySelector('.lack').innerHTML = done ? '<span class="done-tag">已齐</span>' : num(d.lack);
        tr.querySelector('.runs').textContent = d.runs ? fmt(d.runs) : '—';
        tr.querySelector('.stam').textContent = d.stamina ? fmt(d.stamina) : '—';
        if (r.kind === 'echo') {
          const dl = tr.querySelector('.dlack');
          if (dl) dl.textContent = fmt(Math.round(d.lack));
        }
        const fb = tr.querySelector('.plan-fill');
        if (fb) { fb.textContent = done ? '↺' : '✓'; fb.title = done ? '清零' : '标记已齐'; }
      });
      const t = planTotals(base, owned);
      state.lastTotals = t;
      const box = calcOut.querySelector('.plan-total');
      if (box) box.innerHTML = totalsHtml(t);
      updateDashboard(t, null, null);
    }

    function bindPlan() {
      if (!calcOcrHost) bindOcrConsole(calcOut);

      calcOut.querySelectorAll('.calc-tab-btn').forEach(b => {
        b.addEventListener('click', () => {
          if (state.activeTab === b.dataset.tab) return;
          state.activeTab = b.dataset.tab;
          calcOut.querySelectorAll('.calc-tab-btn').forEach(x => x.classList.toggle('on', x === b));
          calcOut.querySelectorAll('[data-tab-panel]').forEach(p => {
            const active = p.dataset.tabPanel === state.activeTab;
            p.hidden = !active;
            if (active) {
              p.classList.remove('tab-fade-in');
              void p.offsetWidth;
              p.classList.add('tab-fade-in');
            }
          });
        });
      });

      // 背包库存 Tab 交互
      const invSearch = calcOut.querySelector('#inv-search');
      if (invSearch) {
        invSearch.oninput = () => {
          state.invQuery = invSearch.value;
          const panel = calcOut.querySelector('[data-tab-panel="inventory"]');
          if (panel) {
            panel.innerHTML = renderInventoryTab(state.lastNeedMap);
            bindInventoryControls();
            const inp = calcOut.querySelector('#inv-search');
            if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
          }
        };
      }
      bindInventoryControls();

      if (!calcOut.querySelector('.plan')) return;
      const trs = calcOut.querySelectorAll('.plan-table tbody tr');
      trs.forEach(tr => {
        const key = tr.dataset.key;
        const rng = tr.querySelector('.orng'), numEl = tr.querySelector('.onum'), fillBtn = tr.querySelector('.plan-fill');
        const resetOne = tr.querySelector('.plan-reset-one');
        if (!rng || !numEl) return;
        const max = Number(rng.max) || 0;
        const isFloat = tr.dataset.float === '1';
        const setVal = (v, from) => {
          const raw = Number(v);
          let val = Number.isFinite(raw) ? raw : 0;
          if (!isFloat) val = Math.round(val);
          else if (max - val < 1e-4) val = max;
          else val = Math.round(val * 100) / 100;
          val = Math.max(0, Math.min(val, max));
          const disp = isFloat ? String(Math.round(val * 100) / 100) : String(val);
          if (from !== rng) rng.value = disp;
          if (from !== numEl) numEl.value = disp;
          const owned = readPlanOwned(); owned[key] = val; writeJSON(P_PLAN, owned);
          paintRanges(tr);
          refreshPlan();
        };
        rng.addEventListener('input', () => setVal(rng.value, rng));
        numEl.addEventListener('input', () => setVal(numEl.value, numEl));
        numEl.addEventListener('change', () => setVal(numEl.value, numEl));
        if (fillBtn) {
          fillBtn.addEventListener('click', () => {
            const cur = Number(readPlanOwned()[key] || numEl.value || 0);
            setVal(cur >= max - 1e-4 ? 0 : max, null);
          });
        }
        if (resetOne) {
          resetOne.addEventListener('click', () => {
            const owned = readPlanOwned();
            delete owned[key];
            writeJSON(P_PLAN, owned);
            renderResultsOnly();
          });
        }
      });
      paintRanges(calcOut);
      const hd = $('#plan-hide-done');
      if (hd) hd.onchange = () => {
        state.hideDone = !!hd.checked;
        refreshPlan();
      };
      calcOut.querySelectorAll('.enemy-fold-head').forEach(btn => {
        btn.addEventListener('click', () => {
          const fold = btn.closest('.enemy-fold');
          if (!fold) return;
          const open = fold.classList.toggle('is-open');
          btn.setAttribute('aria-expanded', open ? 'true' : 'false');
          const col = fold.querySelector('.enemy-fold-collapse');
          if (col) col.setAttribute('aria-hidden', open ? 'false' : 'true');
        });
      });
      const tt = $('#plan-traces');
      if (tt) tt.onchange = () => {
        try { localStorage.setItem('sr.traces', tt.checked ? '1' : '0'); } catch (e) { /* ignore */ }
        renderResultsOnly();
      };
      const clr = $('#plan-clear');
      if (clr) clr.onclick = () => {
        try { localStorage.removeItem(P_PLAN); } catch (e) { /* ignore */ }
        renderResultsOnly();
      };
      const expBtn = $('#plan-export-runner');
      if (expBtn) expBtn.onclick = async () => {
        if (!planBaseCache) return;
        const owned = readPlanOwned();
        const domainMap = {
          'calyx-trace': 'calyx_crimson',
          'calyx-exp-char': 'calyx_golden_exp',
          'calyx-exp-lc': 'calyx_golden_lc',
          'calyx-credits': 'calyx_golden_credits',
          'stagnant': 'stagnant_shadow',
          'echo': 'echo_of_war',
        };
        const outRows = [];
        let prio = 1;
        for (const r of planBaseCache.rows || []) {
          if (r.kind === 'enemy' || r.kind === 'fate') continue;
          const d = rowCalc(r, owned, planBaseCache.rates);
          if (!d.runs || d.runs <= 0) continue;
          const firstItem = (r.detailItems && r.detailItems[0]) ? String(r.detailItems[0].id || '') : '';
          outRows.push({
            domainType: domainMap[r.kind] || r.kind,
            domainId: r.key,
            label: r.label,
            source: r.source || '',
            itemId: firstItem,
            runs: d.runs,
            stamina: d.stamina || 0,
            priority: prio++,
          });
        }
        try {
          const resp = await fetch('/api/farm-plan', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-SR-Request': '1' },
            body: JSON.stringify({ schema: 'starrail-farm-plan-v1', source: 'calc', rows: outRows }),
          });
          const j = await resp.json();
          if (j && j.ok) showToast(`✓ 已写入刷取计划（${outRows.length} 项）供 StarRailRunner 读取`, 'ok');
          else showToast('✕ 写入刷取计划失败', 'err');
        } catch (e) {
          showToast('✕ 未连接到本机服务，无法写入刷取计划', 'err');
        }
      };
    }

    function bindInventoryControls() {
      const onlyChk = calcOut.querySelector('#inv-only-used');
      if (onlyChk) {
        onlyChk.onchange = () => {
          state.invOnlyUsed = !!onlyChk.checked;
          const panel = calcOut.querySelector('[data-tab-panel="inventory"]');
          if (panel) {
            panel.innerHTML = renderInventoryTab(state.lastNeedMap);
            bindInventoryControls();
          }
        };
      }
      calcOut.querySelectorAll('.inv-edit[data-inv-id]').forEach(inp => {
        inp.onchange = () => {
          const id = inp.dataset.invId;
          const v = Math.max(0, Math.round(Number(inp.value) || 0));
          inp.value = String(v);
          if (!state.ocr || !state.ocr.exists) return;
          state.ocr.items[id] = v;
          state.ocr.count = Object.keys(state.ocr.items).length;
          writeJSON(P_OCR, state.ocr);
          renderResultsOnly();
        };
      });
    }

    /* ---------- 结果区渲染 ---------- */
    function readInputs() {
      const cx = clampLv(calcFrom.value, 1);
      const cy = clampLv(calcTo.value, MAXLV);
      const lx = state.lcSync ? cx : clampLv(state.lcFrom, 1);
      const ly = state.lcSync ? cy : clampLv(state.lcTo, MAXLV);
      const c = pickByName(chars, calcChar.value);
      const lc = pickByName(cones, calcCone.value);
      return { cx, cy, lx, ly, c, lc };
    }

    function renderResultsOnly() {
      if (calcView.hidden) return;
      const { cx, cy, lx, ly, c, lc } = readInputs();
      const rel = relicSummary();

      let warn = '';
      if (cy < cx) warn = '目标等级需高于起始等级';
      else if (ly < lx && lc) warn = '光锥目标等级需高于起始等级';
      else if (cy === cx && (!lc || ly === lx)) warn = '起始=目标：已在该等级，不再消耗经验/晋阶材料（行迹仍按下方勾选计算）';
      if (calcChar.value.trim() && !c) warn = '没找到这个角色';
      else if (calcCone.value.trim() && !lc) warn = '没找到这个光锥';
      calcWarn.textContent = warn;

      if (cy < cx || (lc && ly < lx)) {
        calcOut.innerHTML = '<p class="hint">把目标等级设成比起始等级大即可开始计算。</p>';
        return;
      }

      const withTraces = localStorage.getItem('sr.traces') !== '0';
      const cRes = c ? SRData.materials('character', c, cx, cy, { ascended: state.charAscended }) : null;
      const lcRes = lc ? SRData.materials('lightcone', lc, lx, ly, { ascended: state.lcAscended }) : null;
      const traceOv = currentTraceOverride(c);
      const traceCredits = (c && withTraces)
        ? (traceOv ? traceOv.credits : ((c.trace && c.trace.credits) || 0))
        : 0;
      const ascAndExpCredits = (cRes ? cRes.totalCredits : 0) + (lcRes ? lcRes.totalCredits : 0);
      const grandCredits = ascAndExpCredits + traceCredits + rel.credits;

      const hasEntity = !!(c || lc);
      const base = hasEntity ? planBase(c, lc, cx, cy, lx, ly, rel.credits) : null;
      planBaseCache = base;
      const owned = readPlanOwned();
      const t = base ? planTotals(base, owned) : { runs: 0, stamina: 0, echoRuns: 0, calyxRuns: 0, stagnantRuns: 0, days: 0, weeks: 0, readyPct: 100, deductStamina: 0, netStamina: 0, netDays: 0, hasStaminaCredit: false };
      state.lastTotals = t;

      // 汇总本次养成所需的全量材料表（供背包库存核对 Tab 使用）
      const needMap = {};
      if (grandCredits > 0) needMap['2'] = grandCredits;
      const addMats = (arr) => {
        for (const m of arr || []) {
          if (m && m.id && m.count > 0) needMap[String(m.id)] = (needMap[String(m.id)] || 0) + m.count;
        }
      };
      if (cRes) { addMats(cRes.mats); addMats(cRes.books); }
      if (lcRes) { addMats(lcRes.mats); addMats(lcRes.books); }
      if (c && withTraces) {
        const tr = traceOv || c.trace || {};
        for (const [id, n] of Object.entries(tr.mats || {})) {
          if (n > 0) needMap[String(id)] = (needMap[String(id)] || 0) + n;
        }
      }
      state.lastNeedMap = needMap;

      syncOcrBarHost(false);

      const creditParts = [];
      if (cRes) creditParts.push(`角色 ${fmt(cRes.totalCredits)}`);
      if (lcRes) creditParts.push(`光锥 ${fmt(lcRes.totalCredits)}`);
      if (traceCredits) creditParts.push(`行迹 ${fmt(traceCredits)}`);
      if (rel.credits) creditParts.push(`遗器 ${fmt(rel.credits)}`);

      const hasBagCredits = !!(state.ocr && state.ocr.exists && Object.prototype.hasOwnProperty.call(state.ocr.items || {}, '2'));
      const bagCredits = hasBagCredits ? Math.max(0, Number(state.ocr.items['2']) || 0) : 0;
      const creditLack = Math.max(0, grandCredits - bagCredits);
      const creditPct = grandCredits > 0 ? Math.min(100, Math.round((bagCredits / grandCredits) * 100)) : 100;
      const creditSubHtml = hasBagCredits && grandCredits > 0
        ? (creditLack <= 0
          ? `<span class="dash-ok">背包已有 ${fmt(bagCredits)} · 已足够 ✓</span>`
          : `背包已有 ${fmt(bagCredits)} · 还差 <b>${fmt(creditLack)}</b>`)
        : (creditParts.length ? creditParts.join(' · ') : '选择角色 / 光锥 / 遗器后显示明细');

      const outHtml = `
        ${calcOcrHost ? '' : renderOcrBar(t)}
        <div class="calc-dash">
          <div class="dash-card dash-credits" data-dash="credits" title="${esc(creditParts.join(' · ') || '')}">
            <div class="dk">本次养成总信用点</div>
            <div class="dv gold">${fmt(grandCredits)}</div>
            <div class="ds">${creditSubHtml}</div>
            ${hasBagCredits && grandCredits > 0 ? `<div class="dash-prog"><i style="width:${creditPct}%"></i></div>` : ''}
          </div>
          <div class="dash-card dash-stamina" data-dash="stamina">
            <div class="dk">预计总开拓力</div>
            <div class="dv">${fmt(t.stamina)}</div>
            <div class="ds">${staminaSubText(t)}</div>
          </div>
          <div class="dash-card dash-runs" data-dash="runs">
            <div class="dk">刷取总次数</div>
            <div class="dv">${fmt(t.runs)} 次</div>
            <div class="ds">花萼 ${t.calyxRuns} · 虚影 ${t.stagnantRuns} · 周本 ${t.echoRuns} · 已备齐 ${t.readyPct}%</div>
            ${hasEntity ? `<div class="dash-prog"><i style="width:${t.readyPct}%"></i></div>` : ''}
          </div>
          <div class="dash-card dash-echo" data-dash="echo">
            <div class="dk">历战余响（周本）</div>
            <div class="dv">${fmt(t.echoRuns)} 次</div>
            <div class="ds">${t.weeks ? `约需 ${t.weeks} 周（每周 3 次）` : '<span class="dash-ok">无需刷周本 / 已齐</span>'}</div>
          </div>
        </div>

        <div class="calc-tabs" role="tablist">
          <button type="button" class="calc-tab-btn ${state.activeTab === 'plan' ? 'on' : ''}" data-tab="plan">刷取计划</button>
          <button type="button" class="calc-tab-btn ${state.activeTab === 'mats' ? 'on' : ''}" data-tab="mats">材料明细</button>
          <button type="button" class="calc-tab-btn ${state.activeTab === 'routes' ? 'on' : ''}" data-tab="routes">刷取路线</button>
          <button type="button" class="calc-tab-btn ${state.activeTab === 'inventory' ? 'on' : ''}" data-tab="inventory">背包库存${state.ocr && state.ocr.exists ? ` <span class="badge">${state.ocr.count}</span>` : ''}</button>
        </div>

        <div data-tab-panel="plan" ${state.activeTab === 'plan' ? '' : 'hidden'}>
          ${renderPlan(base)}
        </div>
        <div data-tab-panel="mats" ${state.activeTab === 'mats' ? '' : 'hidden'}>
          ${calcPart('character', c, cx, cy, state.charAscended)}
          ${calcPart('lightcone', lc, lx, ly, state.lcAscended)}
          ${renderTraceMatsPart(c, withTraces)}
          ${renderRelicMatsPart()}
          ${!hasEntity && rel.exp === 0 ? '<div class="panel"><p class="hint">选择角色、光锥或遗器后即可查看材料明细。</p></div>' : ''}
        </div>
        <div data-tab-panel="routes" ${state.activeTab === 'routes' ? '' : 'hidden'}>
          ${renderRoutesTab(c, lc, cRes, lcRes, withTraces)}
        </div>
        <div data-tab-panel="inventory" ${state.activeTab === 'inventory' ? '' : 'hidden'}>
          ${renderInventoryTab(needMap)}
        </div>`;
      const prevScrollY = window.scrollY;
      calcOut.innerHTML = outHtml;
      if (Math.abs(window.scrollY - prevScrollY) > 1) {
        window.scrollTo(0, prevScrollY);
      }
      bindPlan();
    }

    function render() {
      if (calcView.hidden) return;
      if (!state.ocrSyncedOnce) {
        state.ocrSyncedOnce = true;
        fetchServerInventory(true);
        startOcrPolling();
      }
      const { cx, cy, lx, ly, c, lc } = readInputs();
      if (c && c.id !== state.lastRecCharId) {
        state.lastRecCharId = c.id;
        applyCharRelicRec(c, false);
      } else if (!c && state.lastRecCharId) {
        state.lastRecCharId = null;
        resetRelicSlot();
      }
      renderSlots(c, lc, cx, cy, lx, ly);
      syncEmbeddedTrace(c);
      renderResultsOnly();
    }

    /* ---------- 可视化选择器弹窗 ---------- */
    function openPicker(kind, slot) {
      if (!calcPicker) return;
      const c = pickByName(chars, calcChar.value);
      state.picker = {
        kind,
        slot: slot || '',
        q: '',
        rarity: 0,
        element: '',
        path: '',
        samePathOnly: kind === 'lc' && !!c,
      };
      calcPicker.hidden = false;
      requestAnimationFrame(() => calcPicker.classList.add('is-open'));
      document.body.style.overflow = 'hidden';
      renderPicker();
      const inp = calcPicker.querySelector('.picker-q');
      if (inp) setTimeout(() => inp.focus(), 10);
    }

    function closePicker() {
      if (!calcPicker || calcPicker.hidden) return;
      calcPicker.classList.remove('is-open');
      state.picker = null;
      document.body.style.overflow = '';
      setTimeout(() => { if (!state.picker) calcPicker.hidden = true; }, 160);
    }

    function renderPicker() {
      const p = state.picker;
      if (!p || !calcPicker) return;
      const c = pickByName(chars, calcChar.value);
      const qv = p.q.trim().toLowerCase();

      let title = '选择角色';
      let filtersHtml = '';
      let gridHtml = '';

      if (p.kind === 'char') {
        title = '选择要培养的角色';
        const elems = [...new Set(chars.map(x => x.element).filter(Boolean))];
        const paths = [...new Set(chars.map(x => x.path).filter(Boolean))];
        filtersHtml = `
          <div class="picker-chips">
            ${[0, 5, 4].map(r => `<button type="button" class="chip sm ${p.rarity === r ? 'on' : ''}" data-pf="rarity" data-pv="${r}">${r ? r + '★' : '全星级'}</button>`).join('')}
            ${['', ...elems].map(e => `<button type="button" class="chip sm ${p.element === e ? 'on' : ''}" data-pf="element" data-pv="${esc(e)}">${e || '全属性'}</button>`).join('')}
          </div>
          <div class="picker-chips">
            ${['', ...paths].map(pt => `<button type="button" class="chip sm ${p.path === pt ? 'on' : ''}" data-pf="path" data-pv="${esc(pt)}">${pt || '全命途'}</button>`).join('')}
          </div>`;
        const list = chars.filter(x =>
          (!p.rarity || x.rarity === p.rarity)
          && (!p.element || x.element === p.element)
          && (!p.path || x.path === p.path)
          && (!qv || x.name.toLowerCase().includes(qv) || (x.element || '').toLowerCase().includes(qv) || (x.path || '').toLowerCase().includes(qv))
        );
        gridHtml = list.length ? `<div class="picker-grid char-pgrid">${list.map(x => `
          <button type="button" class="pcard r${x.rarity} ${c && c.id === x.id ? 'picked' : ''}" data-choose="${esc(x.name)}">
            <img src="${iconUrl(x.preview || x.icon)}" alt="${esc(x.name)}" loading="lazy" onerror="this.src='${iconUrl(x.icon)}'">
            <div class="pcard-foot">
              <div class="pcard-nm">${esc(x.name)}</div>
              <div class="pcard-sub">${star(x.rarity)} · ${esc(x.element)}</div>
            </div>
          </button>`).join('')}</div>` : '<p class="empty">没有匹配的角色</p>';
      } else if (p.kind === 'lc') {
        title = '选择搭配光锥';
        const paths = [...new Set(cones.map(x => x.path).filter(Boolean))];
        filtersHtml = `
          <div class="picker-chips">
            ${c ? `<button type="button" class="chip sm ${p.samePathOnly ? 'on' : ''}" data-pf="samePath" data-pv="1">仅看「${esc(c.path)}」命途</button>` : ''}
            ${[0, 5, 4, 3].map(r => `<button type="button" class="chip sm ${p.rarity === r ? 'on' : ''}" data-pf="rarity" data-pv="${r}">${r ? r + '★' : '全星级'}</button>`).join('')}
            ${['', ...paths].map(pt => `<button type="button" class="chip sm ${!p.samePathOnly && p.path === pt ? 'on' : ''}" data-pf="path" data-pv="${esc(pt)}">${pt || '全命途'}</button>`).join('')}
          </div>`;
        const curLc = pickByName(cones, calcCone.value);
        const coneById = new Map(cones.map(x => [x.id, x]));
        const recList = (c && c.lcRec ? c.lcRec.map(r => coneById.get(r.id)).filter(Boolean) : []).filter(x => {
          if (p.rarity && x.rarity !== p.rarity) return false;
          if (qv && !(x.name.toLowerCase().includes(qv) || (x.path || '').toLowerCase().includes(qv) || ((x.skill && x.skill.name) || '').toLowerCase().includes(qv))) return false;
          return true;
        });
        let list = cones.filter(x => {
          if (p.rarity && x.rarity !== p.rarity) return false;
          if (p.samePathOnly && c && x.path !== c.path) return false;
          if (!p.samePathOnly && p.path && x.path !== p.path) return false;
          if (qv && !(x.name.toLowerCase().includes(qv) || (x.path || '').toLowerCase().includes(qv) || ((x.skill && x.skill.name) || '').toLowerCase().includes(qv))) return false;
          return true;
        });
        if (c && !p.samePathOnly) {
          list = [...list].sort((a, b) => (b.path === c.path ? 1 : 0) - (a.path === c.path ? 1 : 0) || b.rarity - a.rarity);
        }
        const recHtml = recList.length ? `
          <div class="picker-rec-sec">
            <div class="picker-sec-head"><b>推荐光锥</b><span class="badge">${esc(c.name)} · 社区推荐</span></div>
            <div class="dlc-grid picker-rec-grid">${recList.map((x, i) => {
              const skName = (x.skill && x.skill.name) || '';
              return `
              <button type="button" class="dlc-card r${x.rarity}${i === 0 ? ' is-top' : ''}${curLc && curLc.id === x.id ? ' picked' : ''}" data-choose="${esc(x.name)}">
                <div class="dlc-art">
                  <img src="${iconUrl(x.preview || x.icon)}" alt="${esc(x.name)}" loading="lazy" onerror="this.src='${iconUrl(x.icon)}'">
                </div>
                <div class="dlc-info">
                  <div class="dlc-nm"><span>${esc(x.name)}</span><span class="dlc-rec-tag${i === 0 ? ' top' : ''}">${i === 0 ? '首选' : '推荐'}</span></div>
                  <div class="dlc-sub"><span class="stars r${x.rarity}">${star(x.rarity)}</span>${skName ? ` · ${esc(skName)}` : ''}</div>
                </div>
              </button>`;
            }).join('')}</div>
          </div>` : '';
        const allHead = recList.length && list.length
          ? `<div class="picker-sec-head all"><b>${p.samePathOnly && c ? `全部「${esc(c.path)}」光锥` : '全部光锥'}</b><span class="badge">共 ${list.length} 张</span></div>`
          : '';
        gridHtml = recHtml + allHead + (list.length ? `<div class="picker-grid lc-pgrid">${list.map(x => `
          <button type="button" class="pcard lc-pcard r${x.rarity} ${curLc && curLc.id === x.id ? 'picked' : ''}" data-choose="${esc(x.name)}">
            <img src="${iconUrl(x.preview || x.icon)}" alt="${esc(x.name)}" loading="lazy" onerror="this.src='${iconUrl(x.icon)}'">
            <div class="pcard-foot">
              <div class="pcard-nm">${esc(x.name)}</div>
              <div class="pcard-sub">${star(x.rarity)}${x.path ? ' · ' + esc(x.path) : ''}</div>
            </div>
          </button>`).join('')}</div>` : '<p class="empty">没有匹配的光锥</p>');
      } else if (p.kind === 'relic') {
        const isInner = p.slot === 'inner';
        title = isInner ? '选择内圈 2件套（位面饰品）' : '选择外圈隧洞遗器';
        const list = relics.filter(r =>
          (isInner ? isInnerRelic(r) : !isInnerRelic(r))
          && (!qv || r.name.toLowerCase().includes(qv) || (r.set2 || '').toLowerCase().includes(qv) || (r.set4 || '').toLowerCase().includes(qv) || (r.source || '').toLowerCase().includes(qv))
        );
        gridHtml = list.length ? `<div class="picker-relic-list">${list.map(r => `
          <button type="button" class="prelic" data-choose="${esc(r.name)}">
            <img src="${iconUrl(r.icon)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
            <div class="prelic-body">
              <div class="prelic-head"><b>${esc(r.name)}</b><span class="hint">${esc(r.source || '')}</span></div>
              ${r.set2 ? `<div class="prelic-fx"><b>2件：</b>${esc(r.set2)}</div>` : ''}
              ${r.set4 ? `<div class="prelic-fx"><b>4件：</b>${esc(r.set4)}</div>` : ''}
            </div>
          </button>`).join('')}</div>` : '<p class="empty">没有匹配的遗器套装</p>';
      }

      calcPicker.innerHTML = `
        <div class="picker-dialog" role="document">
          <div class="picker-head">
            <h3>${title}</h3>
            <button type="button" class="lc-close" aria-label="关闭">×</button>
          </div>
          <div class="picker-search">
            <input type="search" class="picker-q" placeholder="输入关键词搜索…" value="${esc(p.q)}" autocomplete="off">
          </div>
          ${filtersHtml}
          <div class="picker-body">${gridHtml}</div>
        </div>`;

      calcPicker.querySelector('.lc-close').addEventListener('click', closePicker);
      const qInp = calcPicker.querySelector('.picker-q');
      qInp.addEventListener('input', () => {
        p.q = qInp.value;
        const pos = qInp.selectionStart;
        renderPicker();
        const nextInp = calcPicker.querySelector('.picker-q');
        if (nextInp) { nextInp.focus(); try { nextInp.setSelectionRange(pos, pos); } catch (e) {} }
      });
      calcPicker.querySelectorAll('[data-pf]').forEach(b => {
        b.addEventListener('click', () => {
          const f = b.dataset.pf, v = b.dataset.pv;
          if (f === 'rarity') p.rarity = Number(v);
          else if (f === 'element') p.element = v;
          else if (f === 'path') { p.path = v; p.samePathOnly = false; }
          else if (f === 'samePath') { p.samePathOnly = !p.samePathOnly; if (p.samePathOnly) p.path = ''; }
          renderPicker();
        });
      });
      calcPicker.querySelectorAll('[data-choose]').forEach(b => {
        b.addEventListener('click', () => {
          const name = b.dataset.choose;
          if (p.kind === 'char') {
            calcChar.value = name;
          } else if (p.kind === 'lc') {
            calcCone.value = name;
          } else if (p.kind === 'relic') {
            if (p.slot === 'outer1') state.relicOuter1 = name;
            else if (p.slot === 'outer2') state.relicOuter2 = name;
            else state.relicInner = name;
            if (state.relicCount === 0) state.relicCount = 6;
            saveCalcPrefs();
          }
          closePicker();
          render();
        });
      });
    }

    if (calcPicker) {
      calcPicker.addEventListener('click', (e) => { if (e.target === calcPicker) closePicker(); });
    }
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && calcPicker && !calcPicker.hidden) closePicker();
    });

    /* ---------- 兼容旧控件事件 ---------- */
    [calcChar, calcCone, calcFrom, calcTo].forEach(el => {
      if (!el) return;
      el.addEventListener('input', () => { syncRangeFromNum(); render(); });
      el.addEventListener('change', () => { syncRangeFromNum(); render(); });
    });
    [[calcFromR, 'from'], [calcToR, 'to']].forEach(([el, which]) => {
      if (!el) return;
      el.addEventListener('input', () => { syncNumFromRange(which); render(); });
    });

    /* ---------- 外部快捷预填接口 ---------- */
    function prefillChar(cid) {
      const c = chars.find(x => x.id === cid);
      if (c) calcChar.value = c.name;
    }
    function prefillLightCone(lid) {
      const lc = cones.find(x => x.id === lid || x.name === lid);
      if (lc) calcCone.value = lc.name;
    }
    function prefillRelic(ridOrName) {
      const r = findRelic(ridOrName);
      if (!r) return;
      if (isInnerRelic(r)) {
        state.relicInner = r.name;
      } else {
        state.relicOuter1 = r.name;
      }
      if (state.relicCount === 0) state.relicCount = 6;
      saveCalcPrefs();
    }

    return {
      render,
      prefillChar,
      prefillLightCone,
      prefillRelic,
      applyInventory,
      ELEM_MAP,
    };
  }

  window.SRCalcView = { create };
})();
