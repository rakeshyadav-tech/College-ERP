function setupShellUI(onTabChange) {
  const navLinks = document.getElementById('nav-links');
  const brandRole = document.getElementById('brand-role');
  const sidebarFooter = document.querySelector('.sidebar-footer');
  const logoutBtn = document.getElementById('logout');
  const changeForm = document.getElementById('change-password');
  const allTabbedNodes = () => [...document.querySelectorAll('[data-tab]')];
  let activeRole = null;
  let activeTab = null;

  const roleTabs = {
    Admin: [
      { id: 'overview', label: 'Overview' },
      { id: 'courses', label: 'Courses & Fee Plans' },
      { id: 'register', label: 'Register Student' },
      { id: 'students', label: 'Students' },
      { id: 'fee-management', label: 'Manage Fees' },
      { id: 'payments-history', label: 'Payment History' },
      { id: 'reports', label: 'Reports & Exports' },
      { id: 'users', label: 'User Accounts' },
      { id: 'audit-logs', label: 'Audit Logs' }
    ],
    Accountant: [
      { id: 'overview', label: 'Today Overview' },
      { id: 'record-payment', label: 'Record Payment' },
      { id: 'payments-history', label: 'Payment History' },
      { id: 'students', label: 'Students' },
      { id: 'reports', label: 'Reports & Exports' }
    ],
    Student: [
      { id: 'overview', label: 'Overview' },
      { id: 'my-fees', label: 'My Fees & Profile' },
      { id: 'payments-history', label: 'My Payments' }
    ]
  };

  function activateTab(tabId, notify = false) {
    activeTab = tabId;
    for (const btn of navLinks.querySelectorAll('.nav-btn')) {
      btn.classList.toggle('active', btn.dataset.target === tabId);
    }
    const adminCoreTabs = new Set(['courses', 'register', 'fee-management']);
    const coursesContainer = document.getElementById('courses');
    if (coursesContainer && activeRole === 'Admin') {
      coursesContainer.classList.toggle('tab-hidden', !adminCoreTabs.has(tabId));
    }
    for (const node of allTabbedNodes()) {
      const tabs = node.dataset.tab.split(/\s+/);
      node.classList.toggle('tab-hidden', !tabs.includes(tabId));
    }
    if (notify && typeof onTabChange === 'function') onTabChange(tabId, activeRole);
  }

  function showSignedIn(role, username) {
    activeRole = role;
    document.body.classList.add('signed-in');
    sidebarFooter.append(logoutBtn);
    brandRole.textContent = `${role} · ${username}`;
    navLinks.replaceChildren();
    const tabs = roleTabs[role] ?? [];
    for (const tab of tabs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nav-btn';
      btn.dataset.target = tab.id;
      btn.textContent = tab.label;
      btn.addEventListener('click', () => activateTab(tab.id, true));
      navLinks.append(btn);
    }
    activateTab(tabs[0]?.id ?? 'overview');
  }

  function showTempPassword() {
    document.body.classList.remove('signed-in');
    changeForm.after(logoutBtn);
  }

  function showSignedOut() {
    activeRole = null;
    activeTab = null;
    document.body.classList.remove('signed-in');
    sidebarFooter.append(logoutBtn);
    brandRole.textContent = 'Student fee accounting';
    navLinks.replaceChildren();
    for (const node of allTabbedNodes()) node.classList.remove('tab-hidden');
    const coursesContainer = document.getElementById('courses');
    if (coursesContainer) coursesContainer.classList.remove('tab-hidden');
  }

  return { showSignedIn, showSignedOut, showTempPassword, getActiveTab: () => activeTab };
}
