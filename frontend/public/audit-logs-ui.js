function setupAuditLogsUI(request, loadDashboard) {
  const section = document.getElementById('audit-logs-section');
  const form = document.getElementById('audit-filter-form');
  const status = document.getElementById('audit-status');
  const list = document.getElementById('audit-list');
  const olderBtn = document.getElementById('older-audit-logs');
  let generation = 0;
  let cursor = null;
  let lastFilters = {};

  function reset() {
    generation++;
    section.hidden = true;
    form.reset();
    status.textContent = '';
    list.replaceChildren();
    olderBtn.hidden = true;
    cursor = null;
    lastFilters = {};
  }

  async function load(more) {
    const current = generation;
    if (!more) {
      list.replaceChildren();
      cursor = null;
      const f = form.elements;
      lastFilters = {
        action: f.action.value.trim(),
        entityType: f.entityType.value.trim(),
        fromDate: f.fromDate.value,
        toDate: f.toDate.value
      };
    }
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(lastFilters)) if (v) params.set(k, v);
    if (more && cursor) params.set('before', cursor);
    olderBtn.disabled = true;
    try {
      const response = await request(`/api/audit-logs?${params}`);
      if (current !== generation) return;
      if (response.status === 401 || response.status === 403) return loadDashboard();
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not load audit logs.');
      for (const row of data.logs) {
        const li = document.createElement('li');
        let line = `#${row.audit_log_id} · ${row.created_at} · ${row.username} (${row.role}) · ${row.action} · ${row.entity_type}#${row.entity_id}: ${row.description}`;
        if (row.old_values !== null && row.old_values !== undefined) line += ` | Old: ${typeof row.old_values === 'string' ? row.old_values : JSON.stringify(row.old_values)}`;
        if (row.new_values !== null && row.new_values !== undefined) line += ` | New: ${typeof row.new_values === 'string' ? row.new_values : JSON.stringify(row.new_values)}`;
        li.textContent = line;
        list.append(li);
      }
      cursor = data.next;
      olderBtn.hidden = !cursor;
      status.textContent = list.children.length ? '' : 'No audit log entries match the selected filters.';
    } catch (error) {
      if (current === generation) status.textContent = error.message;
    } finally {
      olderBtn.disabled = false;
    }
  }

  function show(role) {
    reset();
    if (role === 'Admin') {
      section.hidden = false;
      load(false);
    }
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    load(false);
  });
  olderBtn.addEventListener('click', () => load(true));

  return { show, reset };
}
