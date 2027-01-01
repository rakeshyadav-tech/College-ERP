function setupReportsUI(request, loadDashboard) {
  const section = document.getElementById('reports-section');
  const form = document.getElementById('reports-form');
  const status = document.getElementById('reports-status');
  const summary = document.getElementById('reports-summary');
  const tableWrap = document.getElementById('reports-table-wrap');
  const exportPdfBtn = document.getElementById('export-report-pdf');
  const exportXlsxBtn = document.getElementById('export-report-xlsx');
  let generation = 0;
  const fields = form.elements;
  const options = [...fields.type.options];

  function updateFilters() {
    const students = fields.type.value === 'students';
    fields.status.closest('label').hidden = fields.status.disabled = !students;
    for (const field of [fields.fromDate, fields.toDate]) {
      field.closest('label').hidden = field.disabled = students;
      const dateKind = fields.type.value === 'outstanding-dues' ? 'due date' : 'payment date';
      field.closest('label').firstChild.textContent = `${field === fields.fromDate ? 'From' : 'To'} ${dateKind} (optional) `;
    }
  }
  form.addEventListener('input', () => {
    generation++;
    status.textContent = summary.textContent = '';
    tableWrap.replaceChildren();
    updateFilters();
  });

  function reset() {
    generation++;
    section.hidden = true;
    form.reset();
    status.textContent = '';
    summary.textContent = '';
    tableWrap.replaceChildren();
  }

  function show(role) {
    reset();
    if (role === 'Admin' || role === 'Accountant') {
      fields.type.replaceChildren(...options.filter(option =>
        role === 'Admin' || ['fee-collection', 'outstanding-dues'].includes(option.value)));
      fields.type.selectedIndex = 0;
      updateFilters();
      section.hidden = false;
    }
  }

  function buildParams(format) {
    const params = new URLSearchParams();
    if (format) params.set('format', format);
    if (!fields.fromDate.disabled && fields.fromDate.value) params.set('fromDate', fields.fromDate.value);
    if (!fields.toDate.disabled && fields.toDate.value) params.set('toDate', fields.toDate.value);
    if (fields.registrationNo.value.trim()) params.set('registrationNo', fields.registrationNo.value.trim());
    if (!fields.status.disabled && fields.status.value !== 'all') params.set('status', fields.status.value);
    return { type: fields.type.value, params };
  }

  function triggerDownload(blob, fallbackName, header) {
    const link = document.createElement('a');
    const matched = header?.match(/filename="?([^";]+)"?/i)?.[1];
    link.download = matched || fallbackName;
    link.href = URL.createObjectURL(blob);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  }

  async function runPreview() {
    const current = generation;
    const { type, params } = buildParams('json');
    status.textContent = 'Loading report...';
    summary.textContent = '';
    tableWrap.replaceChildren();
    try {
      const response = await request(`/api/reports/${type}?${params}`);
      if (current !== generation) return;
      if (response.status === 401 || response.status === 403) return loadDashboard();
      const data = await response.json();
      if (current !== generation) return;
      if (!response.ok) throw new Error(data.error || 'Report request failed.');
      status.textContent = data.rows.length ? '' : 'No records match the selected filters.';
      summary.textContent = `${data.title} — ${Object.entries(data.summary).map(([k, v]) => `${k}: ${v}`).join(' · ')}`;
      if (!data.rows.length) return;
      const table = document.createElement('table');
      table.className = 'data-table';
      const thead = document.createElement('thead');
      const headRow = document.createElement('tr');
      for (const c of data.columns) {
        const th = document.createElement('th');
        th.textContent = c.label;
        headRow.append(th);
      }
      thead.append(headRow);
      const tbody = document.createElement('tbody');
      for (const row of data.rows) {
        const tr = document.createElement('tr');
        for (const c of data.columns) {
          const td = document.createElement('td');
          td.textContent = String(row[c.key] ?? '');
          tr.append(td);
        }
        tbody.append(tr);
      }
      table.append(thead, tbody);
      tableWrap.append(table);
    } catch (error) {
      if (current === generation) status.textContent = error.message;
    }
  }

  async function runExport(format) {
    const current = generation;
    const { type, params } = buildParams(format);
    status.textContent = `Generating ${format.toUpperCase()} export...`;
    try {
      const response = await request(`/api/reports/${type}?${params}`);
      if (current !== generation) return;
      if (response.status === 401 || response.status === 403) return loadDashboard();
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.error || 'Export failed.');
      }
      const blob = await response.blob();
      if (current !== generation) return;
      triggerDownload(blob, `${type}-report.${format}`, response.headers.get('Content-Disposition'));
      status.textContent = `Downloaded ${type}-report.${format}.`;
    } catch (error) {
      if (current === generation) status.textContent = error.message;
    }
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    runPreview();
  });
  exportPdfBtn.addEventListener('click', () => runExport('pdf'));
  exportXlsxBtn.addEventListener('click', () => runExport('xlsx'));

  return { show, reset, triggerDownload };
}
