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
