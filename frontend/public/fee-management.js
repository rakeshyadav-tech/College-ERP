function setupFeeManagement(request, loadDashboard) {
  const lookup = document.querySelector('#fee-lookup');
  const assignForm = document.querySelector('#assign-new-fee');
  const form = document.querySelector('#manage-fees');
  const status = document.querySelector('#fee-management-status');
  const owner = document.querySelector('#fee-owner');
  const history = document.querySelector('#adjustment-history');
  const fields = form.elements;
  let record;
  let generation = 0;
  function reset() {
    generation++;
    record = null;
    assignForm.hidden = true;
    assignForm.reset();
    assignForm.elements.planId.replaceChildren();
    form.hidden = true;
    form.reset();
    for (const select of [fields.assignmentId, fields.adjustmentId, fields.planId]) select.replaceChildren();
    history.replaceChildren();
    owner.textContent = status.textContent = '';
  }
  function displayAction() {
    for (const [id, enabled] of [['adjustment', fields.operation.value !== 'replace'],
      ['replacement', fields.operation.value === 'replace'], ['correction', fields.operation.value === 'correct']]) {
      const group = document.querySelector(`#${id}-fields`);
      group.hidden = group.disabled = !enabled;
    }
  }
  function displayAssignment() {
    history.replaceChildren();
    fields.adjustmentId.replaceChildren();
    for (const item of record.adjustments.filter(a => a.fee_assignment_id === Number(fields.assignmentId.value))) {
      const label = `#${item.adjustment_id} ${item.adjustment_type}: NPR ${item.amount} (${item.status}) - ${item.reason}`;
      const li = document.createElement('li');
      li.textContent = label;
      history.append(li);
      if (item.status === 'Active') fields.adjustmentId.add(new Option(label, item.adjustment_id));
    }
    fields.operation.querySelector('[value="correct"]').disabled = !fields.adjustmentId.length;
    fields.operation.querySelector('[value="replace"]').disabled = !fields.planId.length;
    fields.operation.value = 'approve';
    fields.amount.value = fields.reason.value = fields.correctionReason.value = '';
    displayAction();
  }
  async function post(path, body) {
    const response = await request(`/api/fee-management/${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    if (response.status === 401 || response.status === 403) {
      await loadDashboard();
      return null;
    }
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    return result;
  }
  lookup.elements.registrationNo.addEventListener('input', reset);
  lookup.addEventListener('submit', async event => {
    event.preventDefault();
    reset();
    const current = generation;
    try {
      const result = await post('lookup', { registrationNo: lookup.elements.registrationNo.value });
      if (!result || current !== generation) return;
      record = result;
      owner.textContent = `${result.name} (${result.registrationNo})`;
      for (const a of result.assignments) fields.assignmentId.add(new Option(
        `#${a.fee_assignment_id} ${a.academic_year} v${a.version_no} - NPR ${a.outstanding} remaining of ${a.total_fee}`, a.fee_assignment_id));
      for (const p of result.plans) {
        fields.planId.add(new Option(`${p.academic_year} v${p.version_no} - NPR ${p.total_fee}`, p.fee_structure_id));
        assignForm.elements.planId.add(new Option(`${p.academic_year} v${p.version_no} - NPR ${p.total_fee}`, p.fee_structure_id));
      }
      assignForm.hidden = !result.plans.length;
      if (!result.assignments.length) {
        status.textContent = 'This student has no active fee assignments.';
        return;
      }
      displayAssignment();
      form.hidden = false;
    } catch (error) {
      if (current === generation) status.textContent = `Lookup failed: ${error.message}`;
    }
  });
  fields.assignmentId.addEventListener('change', displayAssignment);
  fields.operation.addEventListener('change', displayAction);
  assignForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!record || assignForm.hidden) return;
    const planId = Number(assignForm.elements.planId.value);
    const firstDueDate = assignForm.elements.firstDueDate.value;
    if (!window.confirm(`Assign ${assignForm.elements.planId.selectedOptions[0].text} to ${record.registrationNo} starting ${firstDueDate}?`)) return;
    const registrationNo = record.registrationNo;
    reset();
    const current = generation;
    status.textContent = 'Assigning fee plan...';
    try {
      const saved = await post('assign', { registrationNo, planId, firstDueDate });
      if (saved && current === generation) status.textContent = `Assigned new fee assignment #${saved.assignmentId}. Find fee assignments again to view it.`;
    } catch (error) {
      if (current === generation) status.textContent = error.message;
    }
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!record || form.hidden) return;
    const { operation, ...data } = Object.fromEntries(new FormData(form));
    data.registrationNo = record.registrationNo;
    for (const key of ['assignmentId','adjustmentId','planId']) if (key in data) data[key] = Number(data[key]);
    const detail = operation === 'replace'
      ? `Cancel and replace with ${fields.planId.selectedOptions[0].text} starting ${data.firstDueDate}`
      : `${operation === 'correct' ? `Replace adjustment #${data.adjustmentId} with` : 'Approve'} ${data.adjustmentType}: NPR ${data.amount}`;
    if (!window.confirm(`${owner.textContent}, assignment #${data.assignmentId}\n${detail}?\nReason: ${data.reason}`)) return;
    reset();
    const current = generation;
    status.textContent = 'Saving fee change...';
    lookup.querySelector('button').disabled = true;
    try {
      const saved = await post(operation, data);
      if (saved && current === generation) status.textContent = `Saved ${operation === 'replace' ? `replacement assignment #${saved.assignmentId}` : `adjustment #${saved.adjustmentId}`}. Find fee assignments again to review the balance.`;
    } catch (error) {
      if (current === generation) status.textContent = `${error.message} Look up the student and verify the balance and history before retrying.`;
    } finally {
      lookup.querySelector('button').disabled = false;
    }
  });
  return () => { lookup.reset(); reset(); };
}
