function setupPaymentTools(request, loadDashboard, paymentForm) {
  const byId = id => document.getElementById(id);
  const previewButton = byId('preview-payment');
  const manual = byId('manual-payment');
  const payable = byId('payable-rows');
  const previewStatus = byId('payable-status');
  let previewVersion = 0;
  function clearPreview() {
    previewVersion++;
    payable.replaceChildren();
    previewStatus.textContent = '';
    manual.disabled = true;
    manual.checked = false;
  }
  for (const key of ['registrationNo','paymentDate']) paymentForm.elements[key].addEventListener('input', clearPreview);
  previewButton.addEventListener('click', async () => {
    clearPreview();
    const version = previewVersion;
    const { registrationNo, paymentDate } = paymentForm.elements;
    if (!registrationNo.reportValidity() || !paymentDate.reportValidity()) return;
    try {
      const response = await request('/api/payments/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ registrationNo: registrationNo.value, paymentDate: paymentDate.value }) });
      if (version !== previewVersion) return;
      if ([401,403].includes(response.status)) return await loadDashboard();
      const result = await response.json();
      if (version !== previewVersion) return;
      if (!response.ok) throw new Error(result.error);
      previewStatus.textContent = result.installments.length ? `Payable on ${paymentDate.value}: NPR ${result.total}` :
        'NPR 0 payable. No unpaid installment on an active assignment is eligible on this date; later installments cannot take advance payments.';
      for (const row of result.installments) {
        const label = document.createElement('label');
        label.textContent = `Assignment ${row.fee_assignment_id}, installment ${row.installment_number}, due ${row.due_date}: up to NPR ${row.available}`;
        const input = document.createElement('input');
        input.type = 'number';
        input.min = '0'; input.max = row.available; input.step = '1';
        input.dataset.installment = row.installment_id;
        input.placeholder = 'Amount to allocate';
        input.disabled = input.hidden = true;
        label.append(input);
        payable.append(label);
      }
      manual.disabled = !result.installments.length;
    } catch (error) {
      if (version === previewVersion) previewStatus.textContent = `Preview failed: ${error.message}`;
    }
  });
  manual.addEventListener('change', () => {
    for (const input of payable.querySelectorAll('input')) input.hidden = input.disabled = !manual.checked;
  });
  function applyManual(payment) {
    if (!manual.checked) return true;
    payment.allocations = [...payable.querySelectorAll('input')].filter(input => Number(input.value) > 0)
      .map(input => ({ installmentId: Number(input.dataset.installment), amount: String(Number(input.value)) }));
    if (payment.allocations.length && payment.allocations.reduce((sum, a) => sum + Number(a.amount), 0) === Number(payment.amount)) return true;
    previewStatus.textContent = 'The manual split must equal the amount received. No payment was submitted.';
    return false;
  }

  const section = byId('payment-history'), search = byId('history-search'), my = byId('my-history');
  const historyList = byId('history-list'), status = byId('history-status'), older = byId('older-payments');
  let historyVersion = 0, role, cursor, filter;
  function clearHistory() {
    historyVersion++;
    historyList.replaceChildren();
    status.textContent = '';
    older.hidden = true;
    cursor = null;
  }
  function show(nextRole) {
    clearPreview();
    clearHistory();
    search.reset();
    role = nextRole;
    section.hidden = !role;
    search.hidden = role === 'Student';
    my.hidden = role !== 'Student';
  }
  async function action(row, reverse, button, reasonInput) {
    const version = historyVersion;
    const reason = reasonInput?.value.trim();
    if (reverse && !reason) {
      status.textContent = 'Enter a reason before reversing the payment.';
      reasonInput.focus();
      return;
    }
    if (reverse && !window.confirm(`Reverse the entire NPR ${row.amount} payment for ${row.registration_no}?\nReceipt: ${row.receipt_number}\nReason: ${reason}`)) return;
    button.disabled = true;
    try {
      const response = await request(`/api/payments/${row.payment_id}/${reverse ? 'reverse' : 'receipt'}`,
        reverse ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }) } : {});
      if (version !== historyVersion) return;
      if ([401,403].includes(response.status)) return await loadDashboard();
      if (!response.ok) throw new Error((await response.json()).error);
      if (reverse) {
        clearPreview();
        await list(false);
        if (!section.hidden && historyList.children.length) status.textContent = `Reversed ${row.receipt_number}. Original records are preserved.`;
      } else {
        const blob = await response.blob();
        if (version !== historyVersion) return;
        const link = document.createElement('a');
        link.download = response.headers.get('Content-Disposition')?.match(/filename="?(payment-\d+(?:-REVERSED)?\.pdf)"?/i)?.[1] || `payment-${row.payment_id}.pdf`;
        link.href = URL.createObjectURL(blob);
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      }
    } catch (error) {
      if (version === historyVersion) status.textContent = `${error.message}${reverse ? ' Refresh history before retrying.' : ''}`;
    } finally { button.disabled = false; }
  }
  async function list(more) {
    if (!more) {
      clearHistory();
      filter = role === 'Student' ? '' : search.elements.registrationNo.value.trim();
    }
    const version = ++historyVersion;
    const params = new URLSearchParams();
    if (filter) params.set('registrationNo', filter);
    if (more && cursor) params.set('before', cursor);
    older.disabled = true;
    try {
      const response = await request(`/api/payments/history?${params}`);
      if (version !== historyVersion) return;
      if ([401,403].includes(response.status)) return await loadDashboard();
      const data = await response.json();
      if (version !== historyVersion) return;
      if (!response.ok) throw new Error(data.error);
      for (const row of data.payments) {
        const li = document.createElement('li');
        li.textContent = `${row.registration_no} - NPR ${row.amount} (${row.payment_method}), received ${row.payment_date}, entered ${row.entered_at} by ${row.accountant}. Receipt ${row.receipt_number}${row.reversal_id ? ' - REVERSED' : ''}. `;
        for (const reverse of [false,true]) {
          if (reverse && (row.reversal_id || role === 'Student')) continue;
          const button = document.createElement('button');
          let reasonInput;
          if (reverse) {
            const label = document.createElement('label');
            label.textContent = 'Reversal reason';
            reasonInput = document.createElement('input');
            reasonInput.maxLength = 1000;
            label.append(reasonInput);
            li.append(label);
          }
          button.textContent = reverse ? 'Reverse full payment' : 'Download PDF receipt';
          button.addEventListener('click', () => action(row, reverse, button, reasonInput));
          li.append(button);
        }
        historyList.append(li);
      }
      cursor = data.next;
      older.hidden = !cursor;
      status.textContent = historyList.children.length ? '' : 'No payments found.';
    } catch (error) {
      if (version === historyVersion) status.textContent = `History unavailable: ${error.message}`;
    } finally { older.disabled = false; }
  }
  search.addEventListener('submit', event => { event.preventDefault(); list(false); });
  search.elements.registrationNo.addEventListener('input', clearHistory);
  my.addEventListener('click', () => list(false));
  older.addEventListener('click', () => list(true));
  return { show, applyManual, clearPreview, clearHistory };
}
