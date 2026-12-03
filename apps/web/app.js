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

const integrationForm = document.querySelector('#integration-form');
if (integrationForm) {
  const assetSelect = document.querySelector('#integration-asset');
  const operationSelect = document.querySelector('#integration-operation');
  const recordField = document.querySelector('#integration-record-field');
  const recordInput = document.querySelector('#integration-record');
  const dayInput = document.querySelector('#integration-day');
  const result = document.querySelector('#integration-result');
  const submitButton = integrationForm.querySelector('[type="submit"]');
  function updateFields() {
    const action = operationSelect.value;
    recordField.hidden = !['campaign', 'order'].includes(action);
    recordInput.required = !recordField.hidden;
    const dated = ['performance', 'orders', 'test', 'sync_ads', 'sync_orders', 'sync_refunds'].includes(action);
    dayInput.disabled = !dated || assetSelect.selectedOptions[0].dataset.source === 'provider_fixture';
  }
  function refreshOperations() {
    const selected = assetSelect.selectedOptions[0];
    const allowed = new Set((selected.dataset.operations || '').split(',').filter(Boolean));
    [...operationSelect.options].forEach(option => { option.hidden = !allowed.has(option.value); });
    const first = [...operationSelect.options].find(option => allowed.has(option.value));
    if (first) operationSelect.value = first.value;
    dayInput.value = selected.dataset.source === 'provider_fixture' ? integrationForm.dataset.fixtureDay : integrationForm.dataset.liveDay;
    updateFields();
  }
  assetSelect.addEventListener('change', refreshOperations);
  operationSelect.addEventListener('change', updateFields);
  refreshOperations();

  function showResult(payload) {
    const summary = document.createElement('p');
    summary.textContent = [payload.provenance, payload.health, payload.checkedAt, payload.status,
      Number.isInteger(payload.changed) ? payload.changed + ' rows changed' : null,
      payload.more ? 'Showing the first page' : null].filter(Boolean).join(' · ');
    result.replaceChildren(summary);
    if (!payload.rows?.length) {
      if (payload.rows) summary.append(' · No records');
      return;
    }
    const labels = { id: 'ID', status: 'Status', sourceDate: 'Source date', sourceTimezone: 'Timezone',
      reportedOrderValue: 'Reported order value', paymentRecordedAt: 'Payment recorded',
      sourceName: 'Source', paidRevenue: 'Paid revenue', netSales: 'Net sales',
      settledRevenue: 'Settled revenue', items: 'Items' };
    const keys = Object.keys(payload.rows[0]);
    const container = document.createElement('div');
    container.className = 'panel table-responsive';
    const table = document.createElement('table');
    table.className = 'table align-middle mb-0';
    container.append(table);
    const header = table.createTHead().insertRow();
    keys.forEach((key) => {
      const cell = document.createElement('th');
      cell.scope = 'col';
      cell.textContent = labels[key] || key.replace(/([a-z])([A-Z])/g, '$1 $2');
      header.append(cell);
    });
    const body = table.createTBody();
    payload.rows.forEach((row) => {
      const line = body.insertRow();
      keys.forEach((key) => {
        const value = row[key];
        line.insertCell().textContent = value == null ? 'Unknown' : Array.isArray(value)
          ? value.map(item => [item.itemId, item.modelId, item.quantity].map(part => part ?? 'Unknown').join(' / ')).join(', ')
          : String(value);
      });
    });
    result.append(container);
  }
  integrationForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const selected = assetSelect.selectedOptions[0];
    const data = new URLSearchParams({ tenant: integrationForm.dataset.tenant,
      connection: selected.dataset.connection, asset: selected.dataset.asset,
      operation: operationSelect.value, day: dayInput.value, record: recordInput.value });
    submitButton.disabled = assetSelect.disabled = operationSelect.disabled = true;
    result.textContent = 'Running action…';
    try {
      const response = await fetch('/provider-direct-read', { method: 'POST', body: data });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Provider operation failed');
      if (payload.reload) window.location.reload();
      else showResult(payload);
    } catch (error) {
      result.textContent = error.message || 'Provider operation failed.';
    } finally {
      submitButton.disabled = assetSelect.disabled = operationSelect.disabled = false;
    }
  });
}
