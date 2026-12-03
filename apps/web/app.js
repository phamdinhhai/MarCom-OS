const form = document.querySelector('#csv-form');
if (form) {
  const result = document.querySelector('#import-result');
  const kind = document.querySelector('#csv-kind');
  const file = document.querySelector('#csv-file');
  const commit = document.querySelector('#commit');
  let approved = null;

  form.addEventListener('change', () => {
    approved = null;
    if (commit) commit.disabled = true;
  });

  async function submit(mode, snapshot) {
    if (!snapshot.file) return;
    const query = new URLSearchParams({ tenant: form.dataset.tenant, kind: snapshot.kind });
    const preview = form.querySelector('[type="submit"]');
    preview.disabled = true;
    if (commit) commit.disabled = true;
    result.textContent = mode === 'preview' ? 'Validating…' : 'Committing…';
    try {
      const response = await fetch('/csv/' + mode + '?' + query, {
        method: 'POST',
        body: snapshot.file,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      result.textContent = [
        data.valid_count + ' valid rows · ' + data.rejected.length + ' rejected rows',
        ...(mode === 'commit' ? [data.changed_rows + ' database rows changed'] : []),
        ...data.rejected.map(row => 'Line ' + row.line + ' · ' + row.field + ' · ' + row.message),
      ].join('\n');
      approved = mode === 'preview' && data.valid_count > 0 &&
        snapshot.file === file.files[0] && snapshot.kind === kind.value ? snapshot : null;
    } catch (error) {
      approved = null;
      result.textContent = error.message || 'Request failed.';
    } finally {
      preview.disabled = false;
      if (commit) commit.disabled = !approved;
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    approved = null;
    submit('preview', { kind: kind.value, file: file.files[0] });
  });
  commit?.addEventListener('click', () => {
    if (approved) submit('commit', approved);
  });
}

const overviewData = document.querySelector('#overview-data');
if (overviewData && window.Chart) {
  const data = JSON.parse(overviewData.textContent);
  const palette = ['#2b5946', '#5e9f7f', '#a6cdb7', '#d39b5e', '#c96a6a'];
  const money = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: data.currency });
  const makeChart = (id, config) => {
    const element = document.getElementById(id);
    if (!config.data.datasets.some(dataset => dataset.data.some(value => value != null))) {
      element.parentElement.textContent = 'No data for this period.';
      return;
    }
    config.options.maintainAspectRatio = false;
    config.options.plugins.tooltip = { callbacks: { label: (item) => item.raw == null
      ? 'Unknown' : (item.dataset.label || item.label) + ' · ' + money.format(item.raw) } };
    new Chart(element, config);
  };
  makeChart('overview-trend', {
    type: 'line', data: { labels: data.trends.map(row => row.date), datasets: [
      { label: 'Net revenue', data: data.trends.map(row => row.revenue), borderColor: '#2b5946', backgroundColor: '#2b5946', tension: .25 },
      { label: 'Ad spend', data: data.trends.map(row => row.spend), borderColor: '#d39b5e', backgroundColor: '#d39b5e', tension: .25 },
    ] }, options: { responsive: true, interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'bottom' } }, scales: { y: { beginAtZero: true } } },
  });
  const distribution = (id, values) => makeChart(id, {
    type: 'bar', data: { labels: values.map(row => row.label || row.channel),
      datasets: [{ data: values.map(row => row.value), backgroundColor: palette }] },
    options: { indexAxis: 'y', responsive: true, plugins: { legend: { display: false } },
      scales: { x: { beginAtZero: true, ticks: { maxTicksLimit: 4 } } } },
  });
  distribution('overview-spend', data.spend);
  distribution('overview-revenue', data.revenue);
}

const auditButton = document.querySelector('#run-audit');
if (auditButton) {
  auditButton.addEventListener('click', async () => {
    const result = document.querySelector('#audit-result');
    auditButton.disabled = true;
    result.textContent = 'Running read-only diagnostics…';
    try {
      const account = document.querySelector('#audit-account').selectedOptions[0];
      const query = new URLSearchParams({ tenant: auditButton.dataset.tenant,
        from: auditButton.dataset.from, day: auditButton.dataset.day,
        connection: account.value, account: account.dataset.account });
      const response = await fetch('/marketing-audit', { method: 'POST', body: query });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Audit failed');
      result.textContent = [
        'Status: ' + payload.status.replaceAll('_', ' '),
        payload.provenance,
        'Coverage: ' + Math.round((payload.coverage || 0) * 100) + '%',
        'Health score: ' + (payload.health_score ?? 'Insufficient data'),
        'Wasted spend: ' + (payload.wasted_spend ?? 'Unknown'),
        ...payload.anomalies,
        ...(payload.recommendations || []),
      ].join('\n');
    } catch (error) {
      result.textContent = error.message || 'Audit failed.';
    } finally {
      auditButton.disabled = false;
    }
  });
}

const integrationButtons = document.querySelectorAll('[data-integration-action]');
if (integrationButtons.length) {
  const showResult = (result, payload) => {
    const summary = document.createElement('p');
    summary.textContent = [payload.provenance, payload.health, payload.status,
      Number.isInteger(payload.changed) ? payload.changed + ' rows changed' : null,
      payload.more ? 'Showing the first page' : null].filter(Boolean).join(' · ') || 'Action completed.';
    result.replaceChildren(summary);
    if (!payload.rows?.length) {
      if (payload.rows) summary.append(' · No records');
      return;
    }
    const wrapper = document.createElement('div');
    wrapper.className = 'table-responsive';
    const table = document.createElement('table');
    table.className = 'table table-sm';
    wrapper.append(table);
    const keys = [...new Set(payload.rows.flatMap(row => Object.keys(row)))];
    const headings = table.createTHead().insertRow();
    keys.forEach((key) => {
      const cell = document.createElement('th');
      cell.scope = 'col';
      cell.textContent = key.replace(/([a-z])([A-Z])/g, '$1 $2');
      headings.append(cell);
    });
    const body = table.createTBody();
    payload.rows.forEach(row => {
      const tr = body.insertRow();
      keys.forEach(key => {
        const value = row[key];
        tr.insertCell().textContent = value == null ? 'Unknown' : Array.isArray(value)
          ? value.map(item => [item.itemId, item.modelId, item.quantity].map(part => part ?? 'Unknown').join(' / ')).join(', ')
          : String(value);
      });
    });
    result.append(wrapper);
  };
  integrationButtons.forEach((button) => button.addEventListener('click', async () => {
    const card = button.closest('[data-provider-card]');
    const result = card.querySelector('[data-operation-result]');
    const day = card.querySelector('[data-operation-day]')?.value || '';
    const record = card.querySelector('[data-operation-record]')?.value || '';
    if (['campaign', 'order'].includes(button.dataset.integrationAction) && !record.trim()) {
      result.textContent = 'Enter a campaign or order ID.';
      card.querySelector('[data-operation-record]').focus();
      return;
    }
    const data = new URLSearchParams({ tenant: button.dataset.tenant, connection: button.dataset.connection,
      asset: button.dataset.asset, operation: button.dataset.integrationAction, day, record });
    const controls = card.querySelectorAll('[data-integration-action]');
    controls.forEach(item => { item.disabled = true; });
    result.textContent = 'Running action…';
    try {
      const response = await fetch('/provider-direct-read', { method: 'POST', body: data });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Provider operation failed');
      if (payload.reload) window.location.reload(); else showResult(result, payload);
    } catch (error) {
      result.textContent = error.message || 'Provider operation failed.';
    } finally {
      controls.forEach(item => { item.disabled = false; });
    }
  }));
}
