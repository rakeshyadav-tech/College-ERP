function setupDashboardSummary(request, loadDashboard) {
  const section = document.getElementById('dashboard-summary');
  const title = document.getElementById('summary-title');
  const list = document.getElementById('summary-metrics');
  const activityTitle = document.getElementById('summary-activity-title');
  const activityList = document.getElementById('summary-activity');
  const notificationsSection = document.getElementById('my-notifications');
  const notificationsList = document.getElementById('notification-list');
  const adjustmentsSection = document.getElementById('my-adjustments');
  const adjustmentsList = document.getElementById('adjustment-list');
  let version = 0;

  function addItem(target, text) {
    const li = document.createElement('li');
    li.textContent = text;
    target.append(li);
  }

  function reset() {
    version++;
    section.hidden = true;
    title.textContent = '';
    list.replaceChildren();
    activityTitle.textContent = '';
    activityTitle.hidden = true;
    activityList.replaceChildren();
    notificationsSection.hidden = true;
    notificationsList.replaceChildren();
    adjustmentsSection.hidden = true;
    adjustmentsList.replaceChildren();
  }

  async function show(role) {
    reset();
    if (!role) return;
    const current = version;
    try {
      const response = await request('/api/dashboard/summary');
      if (current !== version) return;
      if (response.status === 401 || response.status === 403) return loadDashboard();
      const data = await response.json();
      if (!response.ok || current !== version) return;

      section.hidden = false;
      if (data.role === 'Admin') {
        title.textContent = 'Overview';
        addItem(list, `Total students: ${data.totalStudents}`);
        addItem(list, `Active students: ${data.activeStudents}`);
        addItem(list, `Total fees collected: NPR ${data.totalFeesCollected}`);
        addItem(list, `Total outstanding dues: NPR ${data.totalOutstandingDues}`);
        if (data.studentRegistrationOverview.length) {
          addItem(list, `Registrations by month: ${data.studentRegistrationOverview.map(r => `${r.month} (${r.count})`).join(', ')}`);
        }
        activityTitle.textContent = 'Recent financial activities';
        activityTitle.hidden = false;
        if (!data.recentFinancialActivities.length) addItem(activityList, 'No financial activities yet.');
        for (const a of data.recentFinancialActivities) {
          addItem(activityList, `${a.created_at} · ${a.action} · ${a.performed_by}: ${a.description}`);
        }
      } else if (data.role === 'Accountant') {
        title.textContent = 'Today overview';
        addItem(list, `Today's collection: NPR ${data.todayCollection}`);
        addItem(list, `Payments recorded today: ${data.paymentsRecordedToday}`);
        addItem(list, `Pending dues: NPR ${data.pendingDues}`);
        addItem(list, `Overdue installments: ${data.overdueInstallments.count} (NPR ${data.overdueInstallments.amount})`);
        activityTitle.textContent = 'Recent payment transactions';
        activityTitle.hidden = false;
        if (!data.recentPayments.length) addItem(activityList, 'No payments yet.');
        for (const p of data.recentPayments) {
          addItem(activityList, `${p.payment_date} · ${p.registration_no} (${p.first_name} ${p.last_name}) · NPR ${p.amount} · ${p.payment_method} · ${p.receipt_number}${p.reversed ? ' [REVERSED]' : ''}`);
        }
      } else if (data.role === 'Student') {
        title.textContent = 'Account overview';
        addItem(list, `Assigned: NPR ${data.totals.assigned}`);
        addItem(list, `Approved adjustments: NPR ${data.totals.adjusted}`);
        addItem(list, `Valid payments: NPR ${data.totals.paid}`);
        addItem(list, `Outstanding balance: NPR ${data.totals.outstanding}`);

        notificationsSection.hidden = false;
        if (!data.notifications.length) {
          addItem(notificationsList, 'No upcoming or overdue dues.');
        } else {
          for (const n of data.notifications) addItem(notificationsList, n.message);
        }

        adjustmentsSection.hidden = false;
        if (!data.approvedAdjustments.length) {
          addItem(adjustmentsList, 'No approved fee adjustments.');
        } else {
          for (const j of data.approvedAdjustments) {
            addItem(adjustmentsList, `${j.adjustment_date} · ${j.adjustment_type}: NPR ${j.amount} (${j.reason})`);
          }
        }
      }
    } catch {
      // Keep the rest of the dashboard usable if summary temporarily fails.
    }
  }

  return { show, reset };
}
