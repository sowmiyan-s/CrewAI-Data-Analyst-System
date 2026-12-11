// Crewlyze v2 — Hex-Class Dual-Mode Workspace (Published BI App, Notebook DAG, Context Studio, Real-Time Threads)
(function () {
  const $ = (id) => document.getElementById(id);

  function getActiveProjectId() {
    if (window.state && window.state.sessionId) return window.state.sessionId;
    if (window.state && window.state.activeProject && window.state.activeProject.id) return window.state.activeProject.id;
    return localStorage.getItem('crewlyze_active_project_id') || '';
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderMiniTable(rows, columns) {
    if (!rows || !rows.length) return '';
    const cols = (columns && columns.length) ? columns : Object.keys(rows[0] || {});
    const head = cols.map(c => `<th style="padding:5px 8px; border-bottom:1px solid rgba(255,255,255,0.12); text-align:left; color:var(--text-secondary);">${esc(c)}</th>`).join('');
    const body = rows.slice(0, 8).map(r => `<tr>${cols.map(c => `<td style="padding:5px 8px; border-bottom:1px solid rgba(255,255,255,0.05);">${esc(r[c])}</td>`).join('')}</tr>`).join('');
    return `
      <div style="overflow-x:auto; margin-top:8px; border:1px solid rgba(255,255,255,0.08); border-radius:6px;">
        <table style="width:100%; border-collapse:collapse; font-size:0.75rem; color:#e4e4e7;">
          <thead><tr>${head}</tr></thead>
          <tbody>${body}</tbody>
        </table>
      </div>
    `;
  }

  function switchKingdomSubtab(tabName) {
    document.querySelectorAll('.kingdom-subtab-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.ktab === tabName);
    });
    document.querySelectorAll('.kingdom-subpanel').forEach(p => {
      p.classList.toggle('hidden', p.id !== `kingdomPanel-${tabName}`);
    });
  }

  async function loadPublishedApp(projectId) {
    const appKpis = $('kingdomAppKpis');
    const appCharts = $('kingdomAppCharts');
    if (!appKpis || !appCharts) return;

    const resp = await fetch(`/api/projects/${encodeURIComponent(projectId)}/app`);
    if (!resp.ok) {
      appCharts.innerHTML = '<p class="text-secondary">Upload a dataset to launch the Published BI App.</p>';
      return;
    }
    const data = await resp.json();
    renderAppPayload(data, projectId);
  }

  function renderAppPayload(data, projectId) {
    const appSlicers = $('kingdomAppSlicers');
    const appAlerts = $('kingdomAppAlerts');
    const appKpis = $('kingdomAppKpis');
    const appCharts = $('kingdomAppCharts');

    const inputs = data.inputs || [];
    if (appSlicers) {
      if (!inputs.length) {
        appSlicers.innerHTML = `<span style="font-size:0.74rem; color:var(--text-secondary);">${(data.rows_count ?? 0).toLocaleString()} active rows</span>`;
      } else {
        appSlicers.innerHTML = `
          <span style="font-size:0.75rem; font-weight:600; color:var(--text-secondary); text-transform:uppercase;">Slicers:</span>
          ${inputs.map(inp => {
            if (inp.input_type === 'date') {
              return `
                <label style="display:inline-flex; align-items:center; gap:6px; font-size:0.8rem; color:#e4e4e7;">
                  <span>${esc(inp.label)}</span>
                  <input type="date" class="kingdom-slicer-sel" data-name="${esc(inp.name)}" value="${esc(inp.value || '')}" style="background:rgba(255,255,255,0.06); color:#fff; border:1px solid var(--border-mid); border-radius:6px; padding:4px 8px;" />
                </label>
              `;
            }
            return `
              <label style="display:inline-flex; align-items:center; gap:6px; font-size:0.8rem; color:#e4e4e7;">
                <span>${esc(inp.label)}</span>
                <select class="kingdom-slicer-sel" data-name="${esc(inp.name)}" style="background:rgba(255,255,255,0.06); color:#fff; border:1px solid var(--border-mid); border-radius:6px; padding:4px 8px;">
                  ${(inp.options || ['ALL']).map(o => `<option value="${esc(o)}" ${o === inp.value ? 'selected' : ''}>${esc(o)}</option>`).join('')}
                </select>
              </label>
            `;
          }).join('')}
          <span style="font-size:0.74rem; color:var(--text-secondary); margin-left:auto;">${(data.rows_count ?? 0).toLocaleString()} active rows</span>
        `;
        appSlicers.querySelectorAll('.kingdom-slicer-sel').forEach(sel => {
          sel.addEventListener('change', async () => {
            const values = {};
            appSlicers.querySelectorAll('.kingdom-slicer-sel').forEach(s => { values[s.dataset.name] = s.value; });
            const r = await fetch(`/api/projects/${encodeURIComponent(projectId)}/app/slice`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ values })
            });
            if (r.ok) renderAppPayload(await r.json(), projectId);
          });
        });
      }
    }

    if (appAlerts) {
      appAlerts.innerHTML = (data.alerts || []).map(a => `
        <div style="padding:8px 12px; border-radius:8px; margin-bottom:6px; font-size:0.82rem; background:${a.severity === 'critical' ? 'rgba(239,68,68,0.12)' : 'rgba(245,158,11,0.12)'}; border:1px solid ${a.severity === 'critical' ? 'rgba(239,68,68,0.4)' : 'rgba(245,158,11,0.4)'}; color:#f4f4f5;">
          <strong style="text-transform:uppercase; font-size:0.72rem; margin-right:6px;">[${esc(a.severity)}]</strong>${esc(a.action)}
        </div>
      `).join('');
    }

    const kpis = data.kpi_cards || [];
    if (appKpis) {
      appKpis.innerHTML = kpis.map(k => {
        const val = typeof k.value === 'number' ? k.value.toLocaleString(undefined, { maximumFractionDigits: 2 }) : esc(k.value);
        return `
          <div style="background:linear-gradient(135deg, rgba(124,58,237,0.14), rgba(6,182,212,0.06)); border:1px solid rgba(167,139,250,0.3); border-radius:10px; padding:14px;">
            <div style="font-size:0.72rem; text-transform:uppercase; color:var(--text-secondary);">${esc(k.label)}</div>
            <div style="font-size:1.35rem; font-weight:700; color:#fff; margin-top:4px;">${val}</div>
          </div>
        `;
      }).join('');
    }

    const charts = data.charts || [];
    if (appCharts) {
      appCharts.innerHTML = '';
      charts.forEach((ch, idx) => {
        const card = document.createElement('div');
        card.className = 'chart-card';
        const plotId = `kingdomPlot_${idx}`;
        card.innerHTML = `
          <div style="padding:12px 14px; border-bottom:1px solid rgba(255,255,255,0.06);">
            <div style="font-weight:700; color:#fff; font-size:0.92rem;">${esc(ch.title)}</div>
            ${ch.question ? `<div style="font-size:0.75rem; color:var(--text-secondary); margin-top:2px;">${esc(ch.question)}</div>` : ''}
          </div>
          <div id="${plotId}" style="width:100%; height:310px;"></div>
        `;
        appCharts.appendChild(card);
        if (window.Plotly && ch.fig_json) {
          Plotly.newPlot(plotId, ch.fig_json.data || [], {
            ...(ch.fig_json.layout || {}),
            paper_bgcolor: 'transparent',
            plot_bgcolor: 'transparent',
            font: { color: '#d4d4d8', size: 11 },
            margin: { t: 24, r: 16, b: 44, l: 50 },
          }, { responsive: true, displayModeBar: false });
        }
      });
    }
  }

  async function loadNotebookStudio(projectId) {
    const list = $('kingdomCellsList');
    if (!list) return;
    const resp = await fetch(`/api/projects/${encodeURIComponent(projectId)}/notebook`);
    if (!resp.ok) {
      list.innerHTML = '<p class="text-secondary">No notebook found for this project.</p>';
      return;
    }
    const data = await resp.json();
    renderNotebookCells(data.cells || [], projectId);
  }

  function renderNotebookCells(cells, projectId) {
    const list = $('kingdomCellsList');
    if (!list) return;
    list.innerHTML = cells.map(c => {
      const deps = (c.depends_on || []).join(', ') || 'root';
      const out = c.output_summary || {};
      let outPreview = '';
      if (out.type === 'dataframe') {
        outPreview = `<div style="font-size:0.76rem; color:#34d399; margin-top:6px;">DataFrame: ${out.rows} rows × ${out.cols} cols</div>${renderMiniTable(out.preview, out.columns)}`;
      } else if (out.type === 'kpi') {
        outPreview = `<div style="font-size:0.76rem; color:#c084fc; margin-top:6px;">KPI Output: ${esc(out.label)} = ${esc(out.value)}</div>`;
      } else if (out.type === 'chart') {
        outPreview = `<div style="font-size:0.76rem; color:#38bdf8; margin-top:6px;">Chart Compiled: ${esc(out.title)}</div>`;
      } else if (out.type === 'error') {
        outPreview = `<div style="font-size:0.76rem; color:#ef4444; margin-top:6px;">Error: ${esc(out.error)}</div>`;
      }

      const isCode = c.cell_type === 'sql' || c.cell_type === 'python';
      return `
        <div class="kingdom-cell-card" data-cid="${esc(c.id)}" style="background:rgba(255,255,255,0.03); border:1px solid var(--border-low); border-radius:10px; padding:12px 14px; margin-bottom:12px;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:8px;">
            <div style="display:flex; align-items:center; gap:8px;">
              <span style="font-size:0.68rem; text-transform:uppercase; padding:2px 8px; border-radius:999px; background:rgba(124,58,237,0.2); color:#c084fc; font-weight:700;">${esc(c.cell_type)}</span>
              <strong style="color:#fff; font-size:0.88rem;">${esc(c.name)}</strong>
              <span style="font-size:0.72rem; color:var(--text-secondary);">deps: ${esc(deps)} • ${c.duration_ms || 0}ms</span>
            </div>
            <div style="display:flex; gap:6px;">
              ${isCode ? `<button class="btn-primary btn-xs kingdom-run-cell-btn" data-cid="${esc(c.id)}" style="font-size:0.74rem; padding:4px 10px;">Run + Downstream</button>` : ''}
              <button class="btn-ghost btn-xs kingdom-del-cell-btn" data-cid="${esc(c.id)}" style="font-size:0.74rem; padding:4px 8px; color:#fca5a5;">Delete</button>
            </div>
          </div>
          ${isCode ? `<textarea class="kingdom-cell-src" data-cid="${esc(c.id)}" rows="3" style="width:100%; background:#09090b; color:#e4e4e7; border:1px solid var(--border-mid); border-radius:6px; padding:8px; font-family:monospace; font-size:0.8rem;">${esc(c.source)}</textarea>` : ''}
          ${outPreview}
        </div>
      `;
    }).join('');

    list.querySelectorAll('.kingdom-run-cell-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const cid = btn.dataset.cid;
        const ta = list.querySelector(`.kingdom-cell-src[data-cid="${cid}"]`);
        const source = ta ? ta.value : '';
        btn.disabled = true;
        btn.textContent = 'Running...';
        const r = await fetch(`/api/projects/${encodeURIComponent(projectId)}/notebook/run`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dirty_cell_id: cid, updates: { source } })
        });
        if (r.ok) {
          const updated = await r.json();
          renderNotebookCells(updated.cells || [], projectId);
          loadPublishedApp(projectId);
        }
      });
    });

    list.querySelectorAll('.kingdom-del-cell-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const cid = btn.dataset.cid;
        const r = await fetch(`/api/projects/${encodeURIComponent(projectId)}/notebook/cell/${encodeURIComponent(cid)}`, { method: 'DELETE' });
        if (r.ok) {
          const updated = await r.json();
          renderNotebookCells(updated.cells || [], projectId);
          loadPublishedApp(projectId);
        }
      });
    });
  }

  async function loadTablesExplorer(projectId) {
    const tList = $('kingdomTablesList');
    if (!tList) return;
    const r = await fetch(`/api/projects/${encodeURIComponent(projectId)}/tables`);
    if (!r.ok) return;
    const data = await r.json();
    tList.innerHTML = (data.tables || []).map(t => `
      <div style="background:#09090b; border:1px solid rgba(255,255,255,0.08); border-radius:8px; padding:10px 12px;">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <strong style="color:#38bdf8; font-size:0.84rem;">${esc(t.name)}</strong>
          <span style="font-size:0.74rem; color:var(--text-secondary);">${t.rows.toLocaleString()} rows × ${t.cols} cols</span>
        </div>
        <div style="margin-top:6px; display:flex; gap:6px; flex-wrap:wrap;">
          ${(t.columns || []).map(c => `<span style="font-size:0.7rem; background:rgba(255,255,255,0.05); padding:2px 7px; border-radius:4px; color:#d4d4d8;">${esc(c.name)} <em style="color:var(--text-secondary);">(${esc(c.dtype)})</em></span>`).join('')}
        </div>
      </div>
    `).join('');
  }

  async function loadContextStudio(projectId) {
    await loadTablesExplorer(projectId);
    const el = $('kingdomContextEditor');
    if (!el) return;
    const r = await fetch(`/api/projects/${encodeURIComponent(projectId)}/context-studio`);
    if (!r.ok) return;
    const model = await r.json();
    const metrics = Object.keys(model.column_roles || {}).filter(c => model.column_roles[c] === 'metric');
    el.innerHTML = `
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:12px; margin-bottom:14px;">
        <div>
          <label style="font-size:0.75rem; color:var(--text-secondary);">Primary KPI</label>
          <select id="csPrimaryKpi" style="width:100%; margin-top:4px; background:#09090b; color:#fff; border:1px solid var(--border-mid); border-radius:6px; padding:6px 10px;">
            ${metrics.map(m => `<option value="${esc(m)}" ${m === model.primary_kpi ? 'selected' : ''}>${esc(m)}</option>`).join('')}
          </select>
        </div>
        <div>
          <label style="font-size:0.75rem; color:var(--text-secondary);">Excluded Identifier Columns (comma-separated)</label>
          <input id="csExcludedIds" type="text" value="${esc((model.excluded_identifiers || []).join(', '))}" style="width:100%; margin-top:4px; background:#09090b; color:#fff; border:1px solid var(--border-mid); border-radius:6px; padding:6px 10px;" />
        </div>
      </div>
      <div style="margin-bottom:12px;">
        <label style="font-size:0.75rem; color:var(--text-secondary);">Workspace Semantic Rules (one per line — enforced in Threads &amp; BI Agents)</label>
        <textarea id="csWorkspaceRules" rows="4" style="width:100%; margin-top:4px; background:#09090b; color:#fff; border:1px solid var(--border-mid); border-radius:6px; padding:8px;">${esc((model.workspace_rules || []).join('\n'))}</textarea>
      </div>
      <button id="csSaveBtn" class="btn-primary btn-sm">Save Context Studio</button>
    `;
    const saveBtn = $('csSaveBtn');
    if (saveBtn) {
      saveBtn.onclick = async () => {
        const primary_kpi = $('csPrimaryKpi')?.value || null;
        const excluded_identifiers = ($('csExcludedIds')?.value || '').split(',').map(s => s.trim()).filter(Boolean);
        const workspace_rules = ($('csWorkspaceRules')?.value || '').split('\n').map(s => s.trim()).filter(Boolean);
        const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/context-studio`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ primary_kpi, excluded_identifiers, workspace_rules })
        });
        if (res.ok && window.toast) window.toast('Context Studio saved.', 'success');
      };
    }

    // Populate real schema-driven followup chips in Threads
    const followupsEl = $('kingdomThreadFollowups');
    if (followupsEl && metrics.length) {
      const dims = Object.keys(model.column_roles || {}).filter(c => model.column_roles[c] === 'dimension' && !(model.excluded_identifiers || []).includes(c));
      const kpi = model.primary_kpi || metrics[0];
      const chips = [];
      if (dims[0]) chips.push(`Break down ${kpi} by ${dims[0]}`);
      if (model.time_column) chips.push(`Show ${kpi} trend over ${model.time_column}`);
      if (metrics[1]) chips.push(`Compare ${kpi} and ${metrics[1]}`);
      followupsEl.innerHTML = chips.map(q => `<button class="btn-ghost btn-xs kingdom-followup-chip" style="border:1px solid var(--border-mid); border-radius:999px; padding:4px 10px; font-size:0.75rem;">${esc(q)}</button>`).join('');
      followupsEl.querySelectorAll('.kingdom-followup-chip').forEach(ch => {
        ch.onclick = () => {
          const inp = $('kingdomThreadInput');
          if (inp) { inp.value = ch.textContent; $('kingdomThreadAskBtn')?.click(); }
        };
      });
    }
  }

  function appendThreadCard(data, projectId, prepend = true) {
    const out = $('kingdomThreadOutput');
    if (!out) return;
    const card = document.createElement('div');
    const chartDivId = `threadPlot_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    card.style.cssText = 'background:rgba(255,255,255,0.03); border:1px solid var(--border-low); border-radius:10px; padding:14px; margin-bottom:12px;';
    card.innerHTML = `
      <div style="font-weight:700; color:#fff; margin-bottom:6px;">Q: ${esc(data.question)}</div>
      <div style="font-size:0.86rem; color:#e4e4e7; margin-bottom:8px;">${esc(data.answer)}</div>
      <details style="margin-bottom:8px;">
        <summary style="cursor:pointer; font-size:0.75rem; color:#38bdf8;">Auditable DuckDB SQL (${data.rows || 0} rows)</summary>
        <pre style="background:#09090b; padding:8px; border-radius:6px; font-size:0.75rem; color:#38bdf8; overflow-x:auto; margin-top:6px;">${esc(data.sql)}</pre>
      </details>
      ${renderMiniTable(data.preview, data.columns)}
      <div id="${chartDivId}" style="width:100%; height:260px; margin-top:8px;"></div>
      <div style="display:flex; justify-content:space-between; align-items:center; margin-top:8px; flex-wrap:wrap; gap:8px;">
        <span style="font-size:0.74rem; color:var(--text-secondary);">Grounded in Context Studio (${(data.assumptions_applied || []).length} rules)</span>
        <button class="btn-primary btn-xs kingdom-pin-btn">Pin to BI App</button>
      </div>
    `;
    if (prepend) out.prepend(card);
    else out.appendChild(card);

    if (window.Plotly && data.chart && data.chart.fig_json && (data.chart.fig_json.data || []).length) {
      Plotly.newPlot(chartDivId, data.chart.fig_json.data || [], {
        ...(data.chart.fig_json.layout || {}),
        paper_bgcolor: 'transparent',
        plot_bgcolor: 'transparent',
        font: { color: '#d4d4d8', size: 11 },
        margin: { t: 28, r: 16, b: 40, l: 48 },
      }, { responsive: true, displayModeBar: false });
    } else {
      const plotEl = $(chartDivId);
      if (plotEl) plotEl.style.display = 'none';
    }

    const pinBtn = card.querySelector('.kingdom-pin-btn');
    if (pinBtn && data.pin_cells) {
      pinBtn.onclick = async () => {
        const pr = await fetch(`/api/projects/${encodeURIComponent(projectId)}/threads/pin`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin_cells: data.pin_cells })
        });
        if (pr.ok) {
          pinBtn.textContent = 'Pinned!';
          pinBtn.disabled = true;
          loadPublishedApp(projectId);
          loadNotebookStudio(projectId);
        }
      };
    }
  }

  async function loadThreadsHistory(projectId) {
    const out = $('kingdomThreadOutput');
    if (!out) return;
    out.innerHTML = '';
    const r = await fetch(`/api/projects/${encodeURIComponent(projectId)}/threads`);
    if (!r.ok) return;
    const data = await r.json();
    (data.threads || []).slice().reverse().forEach(item => appendThreadCard(item, projectId, false));
  }

  function wireThreads(projectId) {
    const askBtn = $('kingdomThreadAskBtn');
    const input = $('kingdomThreadInput');
    const liveSteps = $('kingdomThreadLiveSteps');
    if (!askBtn || !input) return;

    const runQuery = async () => {
      const q = input.value.trim();
      if (!q) return;
      askBtn.disabled = true;
      askBtn.textContent = 'Thinking...';
      if (liveSteps) {
        liveSteps.classList.remove('hidden');
        liveSteps.innerHTML = '<div>Connecting to real-time Threads agent...</div>';
      }

      try {
        const resp = await fetch(`/api/projects/${encodeURIComponent(projectId)}/threads/stream`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question: q,
            use_llm: true,
            provider: $('llmProvider')?.value,
            model: $('llmModel')?.value === '__custom__' ? '' : $('llmModel')?.value,
            api_key: $('apiKey')?.value
          })
        });

        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split('\n\n');
          buffer = parts.pop() || '';
          for (const part of parts) {
            const line = part.trim();
            if (!line.startsWith('data:')) continue;
            const payload = line.slice(5).trim();
            if (payload === '[DONE]') continue;
            try {
              const evt = JSON.parse(payload);
              if (evt.event === 'step' && liveSteps) {
                liveSteps.innerHTML += `<div style="margin-top:4px;">✓ <strong>${esc(evt.step)}</strong>: ${esc(evt.detail)}</div>`;
              } else if (evt.event === 'result' && evt.data) {
                appendThreadCard(evt.data, projectId, true);
              }
            } catch (_) {}
          }
        }
        input.value = '';
      } finally {
        askBtn.disabled = false;
        askBtn.textContent = 'Ask Thread';
        if (liveSteps) setTimeout(() => liveSteps.classList.add('hidden'), 1500);
      }
    };

    askBtn.onclick = runQuery;
    input.onkeydown = (e) => { if (e.key === 'Enter') runQuery(); };
  }

  function initKingdom() {
    const areaKingdom = $('areaKingdom');
    const addCellBtn = $('kingdomAddCellBtn');
    const tableUploadInput = $('kingdomUploadTableInput');

    document.querySelectorAll('.kingdom-subtab-btn').forEach(btn => {
      btn.addEventListener('click', () => switchKingdomSubtab(btn.dataset.ktab));
    });

    const openKingdomWorkspace = (initialTab = 'app') => {
      const pid = getActiveProjectId();
      if (!pid) return;
      document.querySelectorAll('.section-area').forEach(a => a.classList.add('hidden'));
      if (areaKingdom) areaKingdom.classList.remove('hidden');
      switchKingdomSubtab(initialTab);
      loadPublishedApp(pid);
      loadNotebookStudio(pid);
      loadContextStudio(pid);
      loadThreadsHistory(pid);
      wireThreads(pid);
    };

    const cardBindings = [
      ['btnEnterApp', 'app'],
      ['btnEnterNotebook', 'notebook'],
      ['btnEnterContext', 'context'],
      ['btnEnterThreads', 'threads'],
    ];
    cardBindings.forEach(([id, tab]) => {
      const el = $(id);
      if (el) el.addEventListener('click', () => openKingdomWorkspace(tab));
    });

    if (tableUploadInput) {
      tableUploadInput.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        const pid = getActiveProjectId();
        if (!file || !pid) return;
        const fd = new FormData();
        fd.append('file', file);
        const r = await fetch(`/api/projects/${encodeURIComponent(pid)}/tables`, { method: 'POST', body: fd });
        if (r.ok) {
          await loadTablesExplorer(pid);
          if (window.toast) window.toast(`Table '${file.name}' added for DuckDB JOINs.`, 'success');
        }
        tableUploadInput.value = '';
      });
    }

    const backBtn = $('kingdomBackToHubBtn');
    if (backBtn) {
      backBtn.addEventListener('click', () => {
        if (typeof window.switchSection === 'function') window.switchSection('hub');
        else if (areaKingdom) areaKingdom.classList.add('hidden');
      });
    }
    const pdfBtn = $('kingdomExportPdfBtn');
    if (pdfBtn) pdfBtn.addEventListener('click', () => {
      const pid = getActiveProjectId();
      if (pid) window.open(`/api/projects/${encodeURIComponent(pid)}/export-pdf`, '_blank');
    });
    const pptxBtn = $('kingdomExportPptxBtn');
    if (pptxBtn) pptxBtn.addEventListener('click', () => {
      const pid = getActiveProjectId();
      if (pid) window.open(`/api/projects/${encodeURIComponent(pid)}/export-pptx`, '_blank');
    });

    if (addCellBtn) {
      addCellBtn.addEventListener('click', async () => {
        const pid = getActiveProjectId();
        const ctype = $('kingdomNewCellType')?.value || 'sql';
        if (!pid) return;
        let payload = { cell_type: ctype, source: '' };
        if (ctype === 'sql') {
          payload.source = 'SELECT * FROM dataset LIMIT 25';
        } else if (ctype === 'python') {
          payload.source = 'result = dataset.describe().reset_index()';
        } else if (ctype === 'chart') {
          const cs = await (await fetch(`/api/projects/${encodeURIComponent(pid)}/context-studio`)).json();
          const roles = cs.column_roles || {};
          const dim = Object.keys(roles).find(k => roles[k] === 'dimension') || Object.keys(roles)[0];
          const met = cs.primary_kpi || Object.keys(roles).find(k => roles[k] === 'metric');
          payload.config = { source_cell: 'filtered_data', chart_type: 'bar', x: dim, y: met, title: `${met || 'Count'} by ${dim}` };
        } else if (ctype === 'kpi') {
          const cs = await (await fetch(`/api/projects/${encodeURIComponent(pid)}/context-studio`)).json();
          const met = cs.primary_kpi || Object.keys(cs.column_roles || {})[0];
          payload.config = { source_cell: 'filtered_data', metric: met, aggregation: 'SUM', label: `SUM of ${met}` };
        }
        const r = await fetch(`/api/projects/${encodeURIComponent(pid)}/notebook/cell`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (r.ok) {
          const updated = await r.json();
          renderNotebookCells(updated.cells || [], pid);
          loadPublishedApp(pid);
        }
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initKingdom);
  } else {
    initKingdom();
  }
})();
