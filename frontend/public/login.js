const form = document.querySelector('form');
const username = document.querySelector('#username');
const password = document.querySelector('#password');
const button = form.querySelector('button');
const logout = document.querySelector('#logout');
const changeForm = document.querySelector('#change-password');
const changeButton = changeForm.querySelector('button');
const title = document.querySelector('h1');
const hint = document.querySelector('#hint');
const statusMessage = document.querySelector('#status');
const courses = document.querySelector('#courses');
const courseForm = document.querySelector('#add-course');
const courseButton = courseForm.querySelector('button');
const courseMessage = document.querySelector('#course-message');
const courseList = document.querySelector('#course-list');
const planForm = document.querySelector('#fee-plan');
const planCourse = document.querySelector('#plan-course');
const planButton = planForm.querySelector('button');
const planList = document.querySelector('#plan-list');
const planMessage = document.querySelector('#plan-message');
const registration = document.querySelector('#register-student');
const registrationPlan = registration.elements.planId;
const registerButton = registration.querySelector('button');
const registrationStatus = document.querySelector('#registration-status');
const credentialBox = document.querySelector('#student-credentials');
const credentialText = document.querySelector('#student-login-details');
const accountantForm = document.querySelector('#create-accountant');
const accountantButton = accountantForm.querySelector('button');
const accountantStatus = document.querySelector('#accountant-status');
function showCredentials(result, status) {
  status.after(credentialBox);
  credentialText.textContent = `Username: ${result.username} | Temporary password: ${result.temporaryPassword}`;
  credentialBox.hidden = false;
}
function clearCredentials() {
  credentialBox.hidden = true;
  credentialText.textContent = '';
}
document.querySelector('#dismiss-credentials').addEventListener('click', clearCredentials);
const cancelEdit = document.querySelector('#cancel-edit');
let editingId = null;
function resetCourseForm() {
  editingId = null;
  courseForm.reset();
  courseButton.textContent = 'Add course';
  cancelEdit.hidden = true;
}
cancelEdit.addEventListener('click', () => {
  if (courseButton.disabled) return;
  resetCourseForm();
  courseMessage.textContent = '';
});
let expiryTimer;
const myFees = document.querySelector('#my-fees');
const feeSummary = document.querySelector('#fee-summary');
const schedules = document.querySelector('#my-schedules');
const paymentSection = document.querySelector('#payment-section');
const paymentForm = document.querySelector('#record-payment');
const paymentButton = paymentForm.querySelector('button[type="submit"]');
const paymentStatus = document.querySelector('#payment-status');
const paymentSplit = document.querySelector('#payment-split');
const resetFeeManagement = setupFeeManagement(request, loadDashboard);
const paymentTools = setupPaymentTools(request, loadDashboard, paymentForm);
const directory = setupDirectoryManagement(request, loadDashboard, showCredentials);
const summary = setupDashboardSummary(request, loadDashboard);
const reportsUI = setupReportsUI(request, loadDashboard);
const auditLogsUI = setupAuditLogsUI(request, loadDashboard);
const shellUI = setupShellUI((tabId, role) => {
  if (tabId === 'overview') summary.show(role);
  if (tabId === 'audit-logs' && role === 'Admin') auditLogsUI.show(role);
  if (tabId === 'my-fees' && role === 'Student') loadStudentFees().catch(() => {});
});

function showView(signedIn, heading, message) {
  clearTimeout(expiryTimer);
  shellUI.showSignedOut();
  resetFeeManagement();
  directory.reset();
  summary.reset();
  reportsUI.reset();
  auditLogsUI.reset();
  paymentTools.show(null);
  paymentSection.hidden = true;
  paymentForm.reset();
  paymentStatus.textContent = '';
  paymentSplit.replaceChildren();
  myFees.hidden = true;
  feeSummary.textContent = '';
  schedules.replaceChildren();
  courses.hidden = true;
  planForm.reset();
  planCourse.replaceChildren();
  planList.replaceChildren();
  planMessage.textContent = '';
  registration.reset();
  registrationPlan.replaceChildren();
  registrationStatus.textContent = '';
  accountantForm.reset();
  accountantStatus.textContent = '';
  clearCredentials();
  resetCourseForm();
  courseMessage.textContent = '';
  courseList.replaceChildren();
  changeForm.hidden = true;
  changeForm.reset();
  form.hidden = hint.hidden = signedIn;
  logout.hidden = !signedIn;
  title.textContent = heading;
  document.title = `College ERP | ${heading}`;
  statusMessage.textContent = message;
}

function request(path, options) {
  return fetch(path, { redirect: 'error', signal: AbortSignal.timeout(10000), ...options });
}

async function loadDashboard() {
  const response = await request('/api/dashboard');
  const result = await response.json();
  if (response.status === 401) {
    showView(false, 'Sign in', form.hidden ? 'Your session has ended. Sign in again.' : '');
  } else if (response.status === 403) {
    showView(true, result.mustChangePassword ? 'Change temporary password' : 'Dashboard unavailable', result.error);
    changeForm.hidden = !result.mustChangePassword;
    shellUI.showTempPassword();
  } else if (response.ok) {
    showView(true, `${result.role} dashboard`, `Signed in as ${result.username}.`);
    shellUI.showSignedIn(result.role, result.username);
    expiryTimer = setTimeout(() => showView(false, 'Sign in', 'Your session has expired.'),
      Math.max(0, result.expiresAt - Date.now()));
    paymentTools.show(result.role);
    directory.show(result.role, result.username);
    summary.show(result.role);
    reportsUI.show(result.role);
    auditLogsUI.show(result.role);
    if (result.role === 'Admin') {
      courses.hidden = false;
      await loadCourses();
    } else if (result.role === 'Accountant') {
      paymentSection.hidden = false;
    } else if (result.role === 'Student') {
      myFees.hidden = false;
      await loadStudentFees();
    }
  } else {
    throw new Error(result.error ?? `Dashboard request failed (HTTP ${response.status}).`);
  }
}

async function loadStudentFees() {
  const response = await request('/api/me/fees');
  if (response.status === 401 || response.status === 403) return loadDashboard();
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  if (myFees.hidden) return;
  schedules.replaceChildren();
  const { assigned, adjusted, paid, outstanding } = result.totals;
  feeSummary.textContent = result.installments.length
    ? `Assigned: NPR ${assigned} · Adjustments: NPR ${adjusted} · Paid: NPR ${paid} · Outstanding: NPR ${outstanding}`
    : 'No active fee assignment.';
  let assignmentId;
  let list;
  for (const row of result.installments) {
    if (row.fee_assignment_id !== assignmentId) {
      assignmentId = row.fee_assignment_id;
      const heading = document.createElement('h3');
      heading.textContent = `${row.course_name} · ${row.academic_year} · v${row.version_no} `;
      const statementBtn = document.createElement('button');
      statementBtn.type = 'button';
      statementBtn.textContent = 'Download fee statement PDF';
      const currentAssignmentId = assignmentId;
      statementBtn.addEventListener('click', async () => {
        try {
          const res = await request(`/api/me/statement/${currentAssignmentId}`);
          if (res.status === 401 || res.status === 403) return loadDashboard();
          if (!res.ok) throw new Error((await res.json()).error || 'Could not download statement.');
          const blob = await res.blob();
          reportsUI.triggerDownload(blob, `fee-statement-${currentAssignmentId}.pdf`, res.headers.get('Content-Disposition'));
        } catch (error) {
          statusMessage.textContent = error.message;
        }
      });
      heading.append(statementBtn);
      list = document.createElement('ol');
      schedules.append(heading, list);
    }
    const item = document.createElement('li');
    item.value = row.installment_number;
    const statusLabel = [row.payment_status, row.due_status].filter(Boolean).join(' · ');
    item.textContent = `Due ${row.due_date}: NPR ${row.amount_due} scheduled, NPR ${row.outstanding} remaining${statusLabel ? ` (${statusLabel})` : ''}`;
    list.append(item);
  }
}

async function run(action) {
  paymentButton.disabled = true;
  accountantButton.disabled = true;
  registerButton.disabled = true;
  planButton.disabled = true;
  button.disabled = logout.disabled = changeButton.disabled = courseButton.disabled = true;
  try {
    await action();
  } catch (error) {
    statusMessage.textContent = `Request failed. Check the backend and try again. ${error.message}`;
  } finally {
    planButton.disabled = !planCourse.value;
    registerButton.disabled = !registrationPlan.value;
    accountantButton.disabled = false;
    paymentButton.disabled = false;
    button.disabled = logout.disabled = changeButton.disabled = courseButton.disabled = false;
  }
}

form.addEventListener('submit', event => {
  event.preventDefault();
  if (button.disabled) return;
  run(async () => {
    const body = JSON.stringify({ username: username.value, password: password.value });
    password.value = '';
    const response = await request('/api/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body
    });
    if (!response.ok) {
      statusMessage.textContent = (await response.json()).error;
      password.focus();
      return;
    }
    await loadDashboard();
  });
});

changeForm.addEventListener('submit', event => {
  event.preventDefault();
  if (changeButton.disabled) return;
  const replacement = document.querySelector('#replacement');
  if (replacement.value !== document.querySelector('#confirmation').value) {
    statusMessage.textContent = 'The two new passwords do not match.';
    return;
  }
  run(async () => {
    const body = JSON.stringify({ currentPassword: document.querySelector('#temporary').value, newPassword: replacement.value });
    changeForm.reset();
    const response = await request('/api/auth/change-password', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body
    });
    if (response.status === 401) {
      showView(false, 'Sign in', 'Your session has ended. Sign in again.');
    } else if (!response.ok) {
      statusMessage.textContent = (await response.json()).error;
    } else {
      showView(false, 'Sign in', 'Password changed. Sign in with your new password.');
      password.focus();
    }
  });
});

logout.addEventListener('click', () => run(async () => {
  const response = await request('/api/auth/logout', { method: 'POST' });
  if (!response.ok) throw new Error(`Sign out failed (HTTP ${response.status}).`);
  showView(false, 'Sign in', 'You have signed out.');
  username.focus();
}));

async function loadCourses() {
  const response = await request('/api/courses');
  if (response.status === 401 || response.status === 403) return loadDashboard();
  const rows = await response.json();
  if (!response.ok) throw new Error(rows.error);
  if (courses.hidden) return;
  const previous = planCourse.value;
  planCourse.replaceChildren(...rows.filter(row => row.is_active).map(row => new Option(row.course_name, row.course_id)));
  if ([...planCourse.options].some(option => option.value === previous)) planCourse.value = previous;
  if (!planCourse.options.length) planCourse.add(new Option('Add an active course first', ''));
  courseList.replaceChildren(...rows.map(row => {
    const item = document.createElement('li');
    item.textContent = `${row.course_name} — ${row.duration_months} months (${row.is_active ? 'active' : 'inactive'})`;
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.textContent = 'Edit';
    edit.addEventListener('click', () => {
      if (courseButton.disabled) return;
      editingId = row.course_id;
      document.querySelector('#course-name').value = row.course_name;
      document.querySelector('#duration').value = row.duration_months;
      courseButton.textContent = 'Save changes';
      cancelEdit.hidden = false;
      courseMessage.textContent = `Editing ${row.course_name}.`;
      document.querySelector('#course-name').focus();
    });
    item.append(' ', edit);
    if (row.is_active) {
      const deactivate = document.createElement('button');
      deactivate.type = 'button';
      deactivate.textContent = 'Deactivate';
      deactivate.addEventListener('click', () => {
        if (courseButton.disabled || !window.confirm(`Deactivate ${row.course_name}? Existing records will be kept.`)) return;
        run(() => saveCourse(row.course_id, { isActive: false }, `Deactivated ${row.course_name}.`));
      });
      item.append(' ', deactivate);
    }
    return item;
  }));
  if (!rows.length) courseMessage.textContent = 'No courses yet.';
  await loadPlans();
}

async function loadPlans() {
  const response = await request('/api/fee-plans');
  if (response.status === 401 || response.status === 403) return loadDashboard();
  const plans = await response.json();
  if (!response.ok) throw new Error(plans.error);
  if (courses.hidden) return;
  planList.replaceChildren(...plans.map(plan => {
    const item = document.createElement('li');
    item.textContent = `${plan.course_name} · ${plan.academic_year} · v${plan.version_no}: NPR ${plan.total_fee}, ${plan.installment_count} installments (${plan.is_active ? 'active' : 'inactive'})`;
    if (plan.is_active) {
      const deactivate = document.createElement('button');
      deactivate.type = 'button';
      deactivate.textContent = 'Deactivate';
      deactivate.addEventListener('click', () => {
        if (!window.confirm(`Deactivate ${plan.course_name} ${plan.academic_year} v${plan.version_no}? Existing assignments stay intact.`)) return;
        run(async () => {
          const res = await request(`/api/fee-plans/${plan.fee_structure_id}`, {
            method: 'PATCH', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ isActive: false })
          });
          if (res.status === 401 || res.status === 403) return loadDashboard();
          if (!res.ok) {
            planMessage.textContent = (await res.json()).error;
            return;
          }
          planMessage.textContent = `Deactivated ${plan.course_name} ${plan.academic_year} v${plan.version_no}.`;
          await loadPlans();
        });
      });
      item.append(' ', deactivate);
    }
    return item;
  }));
  const previous = registrationPlan.value;
  registrationPlan.replaceChildren(new Option('Choose an active course and fee plan', ''));
  for (const plan of plans.filter(p => p.course_active && p.is_active && Number(p.total_fee) > 0)) {
    const option = new Option(`${plan.course_name} · ${plan.academic_year} · v${plan.version_no} · NPR ${plan.total_fee}`, plan.fee_structure_id);
    option.dataset.courseId = plan.course_id;
    registrationPlan.add(option);
  }
  if ([...registrationPlan.options].some(o => o.value === previous)) registrationPlan.value = previous;
  if (!plans.length) planMessage.textContent = 'No fee plans yet.';
}

planForm.addEventListener('submit', event => {
  event.preventDefault();
  if (planButton.disabled) return;
  run(async () => {
    const response = await request('/api/fee-plans', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ courseId: Number(planCourse.value), academicYear: document.querySelector('#plan-year').value, totalFee: document.querySelector('#plan-fee').value })
    });
    if (response.status === 401 || response.status === 403) return loadDashboard();
    const result = await response.json();
    if (!response.ok) {
      planMessage.textContent = result.error;
      if (response.status === 409) await loadCourses();
      return;
    }
    planForm.reset();
    planMessage.textContent = `Saved fee plan version ${result.version_no}.`;
    await loadPlans();
  });
});

async function saveCourse(id, changes, message) {
    const response = await request(id === null ? '/api/courses' : `/api/courses/${id}`, {
      method: id === null ? 'POST' : 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(changes)
    });
    if (response.status === 401 || response.status === 403) return loadDashboard();
    if (!response.ok) {
      courseMessage.textContent = (await response.json()).error;
      return;
    }
    resetCourseForm();
    courseMessage.textContent = message;
    await loadCourses();
}

courseForm.addEventListener('submit', event => {
  event.preventDefault();
  if (courseButton.disabled) return;
  const courseName = document.querySelector('#course-name').value.trim();
  run(() => saveCourse(editingId, { courseName, durationMonths: document.querySelector('#duration').valueAsNumber },
    `${editingId === null ? 'Added' : 'Updated'} ${courseName}.`));
});

registrationPlan.addEventListener('change', () => { registerButton.disabled = !registrationPlan.value || courseButton.disabled; });
registration.addEventListener('submit', event => {
  event.preventDefault();
  if (registerButton.disabled) return;
  clearCredentials();
  run(async () => {
    const fields = Object.fromEntries(new FormData(registration));
    fields.courseId = Number(registrationPlan.selectedOptions[0].dataset.courseId);
    fields.planId = Number(fields.planId);
    if (!fields.email.trim()) delete fields.email;
    const response = await request('/api/students', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fields)
    });
    if (response.status === 401 || response.status === 403) return loadDashboard();
    const result = await response.json();
    if (courses.hidden) return;
    if (!response.ok) {
      registrationStatus.textContent = result.error;
      return;
    }
    registration.reset();
    registrationStatus.textContent = 'Registered student with 12 installments.';
    showCredentials(result, registrationStatus);
  });
});

accountantForm.addEventListener('submit', event => {
  event.preventDefault();
  if (accountantButton.disabled) return;
  clearCredentials();
  accountantStatus.textContent = '';
  run(async () => {
    const response = await request('/api/accountants', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: accountantForm.elements.username.value.trim() })
    });
    if (response.status === 401 || response.status === 403) return loadDashboard();
    const result = await response.json();
    if (courses.hidden) return;
    if (!response.ok) {
      accountantStatus.textContent = result.error;
      return;
    }
    accountantForm.reset();
    accountantStatus.textContent = 'Accountant created. A password change is required on first login.';
    showCredentials(result, accountantStatus);
  });
});

paymentForm.addEventListener('submit', event => {
  event.preventDefault();
  if (paymentButton.disabled) return;
  const payment = Object.fromEntries(new FormData(paymentForm));
  if (!paymentTools.applyManual(payment)) return;
  if (!window.confirm(`Record NPR ${payment.amount} for ${payment.registrationNo} on ${payment.paymentDate}?`)) return;
  run(async () => {
    paymentStatus.textContent = 'Recording payment…';
    paymentSplit.replaceChildren();
    let response, result;
    try {
      response = await request('/api/payments', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payment)
      });
      result = await response.json();
    } catch (error) {
      paymentStatus.textContent = 'Payment outcome unknown. Verify the payment record before trying again.';
      throw error;
    }
    if (response.status === 401 || response.status === 403) return loadDashboard();
    if (paymentSection.hidden) return;
    if (!response.ok) {
      paymentStatus.textContent = result.error;
      return;
    }
    paymentForm.reset();
    paymentTools.clearPreview();
    paymentTools.clearHistory();
    paymentStatus.textContent = `Recorded NPR ${result.amount} for ${payment.registrationNo}. Receipt: ${result.receiptNumber}`;
    for (const row of result.allocations) {
      const item = document.createElement('li');
      item.textContent = `Assignment ${row.fee_assignment_id}, installment ${row.installment_number} (due ${row.due_date}): NPR ${row.amount}`;
      paymentSplit.append(item);
    }
  });
});

run(loadDashboard);
