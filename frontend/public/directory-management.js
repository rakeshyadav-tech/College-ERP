function setupDirectoryManagement(request, loadDashboard, showCredentials) {
  const byId = id => document.getElementById(id);

  // Student directory (Admin & Accountant read; Admin edit/status)
  const studentSection = byId('student-directory');
  const studentSearchForm = byId('student-search-form');
  const studentStatusText = byId('student-directory-status');
  const studentList = byId('student-list');
  const olderStudentsBtn = byId('older-students');
  const studentDetailBox = byId('student-detail');
  const studentDetailSummary = byId('student-detail-summary');
  const studentAssignmentLinks = byId('student-assignment-links');
  const editStudentForm = byId('edit-student-form');
  const toggleStudentBtn = byId('toggle-student-status');
  const closeStudentBtn = byId('close-student-detail');

  // User management (Admin only)
  const userSection = byId('user-management');
  const createUserForm = byId('create-user-form');
  const userStatusText = byId('user-management-status');
  const userFilterForm = byId('user-filter-form');
  const userList = byId('user-list');

  // Student self-profile (Student only)
  const myProfileBox = byId('my-profile');
  const myProfileDetails = byId('my-profile-details');

  let currentRole = null;
  let currentUsername = null;
  let studentCursor = null;
  let studentQuery = {};
  let selectedStudent = null;
  let generation = 0;

  function clearStudentDetail() {
    selectedStudent = null;
    studentDetailBox.hidden = true;
    studentDetailSummary.textContent = '';
    studentAssignmentLinks.replaceChildren();
    editStudentForm.reset();
    editStudentForm.hidden = true;
    toggleStudentBtn.hidden = true;
  }

  function reset() {
    generation++;
    currentRole = null;
    currentUsername = null;
    studentCursor = null;
    studentQuery = {};
    studentSection.hidden = true;
    studentSearchForm.reset();
    studentStatusText.textContent = '';
    studentList.replaceChildren();
    olderStudentsBtn.hidden = true;
    clearStudentDetail();

    userSection.hidden = true;
    createUserForm.reset();
    userStatusText.textContent = '';
    userFilterForm.reset();
    userList.replaceChildren();

    myProfileBox.hidden = true;
    myProfileDetails.textContent = '';
  }

  async function api(path, options) {
    const response = await request(path, options);
    if (response.status === 401 || response.status === 403) {
      await loadDashboard();
      return { handled: true };
    }
    if (response.status === 204) return { ok: true, data: null };
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || `Request failed (HTTP ${response.status}).`);
    return { ok: true, data };
  }

  async function loadStudents(more) {
    const current = generation;
    if (!more) {
      studentList.replaceChildren();
      clearStudentDetail();
      studentCursor = null;
      const fields = studentSearchForm.elements;
      studentQuery = {
        q: fields.q.value.trim(),
        status: fields.status.value
      };
    }
    const params = new URLSearchParams();
    if (studentQuery.q) params.set('q', studentQuery.q);
    if (studentQuery.status && studentQuery.status !== 'all') params.set('status', studentQuery.status);
    if (more && studentCursor) params.set('before', studentCursor);
    olderStudentsBtn.disabled = true;
    try {
      const result = await api(`/api/students?${params}`);
      if (result.handled || current !== generation) return;
      for (const s of result.data.students) {
        const li = document.createElement('li');
        li.textContent = `${s.registration_no} — ${s.first_name} ${s.last_name} (${s.course_name}, ${s.is_active ? 'active' : 'inactive'}) `;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = 'View';
        btn.addEventListener('click', () => viewStudent(s.student_id));
        li.append(btn);
        studentList.append(li);
      }
      studentCursor = result.data.next;
      olderStudentsBtn.hidden = !studentCursor;
      studentStatusText.textContent = studentList.children.length ? '' : 'No students found.';
    } catch (error) {
      if (current === generation) studentStatusText.textContent = error.message;
    } finally {
      olderStudentsBtn.disabled = false;
    }
  }

  async function viewStudent(studentId) {
    const current = generation;
    studentStatusText.textContent = 'Loading student profile...';
    try {
      const result = await api(`/api/students/${studentId}`);
      if (result.handled || current !== generation) return;
      const s = result.data;
      selectedStudent = s;
      studentStatusText.textContent = '';
      studentDetailSummary.textContent =
        `${s.first_name} ${s.last_name} (${s.registration_no}) · ${s.course_name} · Enrolled ${s.enrollment_date} · ` +
        `Status: ${s.is_active ? 'Active' : 'Inactive'} · Login: ${s.user_active ? 'Active' : 'Inactive'} · ` +
        `DOB: ${s.date_of_birth} · Phone: ${s.phone} · Email: ${s.email || '—'} · Address: ${s.address} · ` +
        `Guardian: ${s.guardian_name} (${s.guardian_phone})`;
      if (currentRole === 'Admin') {
        const e = editStudentForm.elements;
        e.firstName.value = s.first_name;
        e.lastName.value = s.last_name;
        e.birthDate.value = s.date_of_birth;
        e.gender.value = s.gender;
        e.phone.value = s.phone;
        e.email.value = s.email || '';
        e.address.value = s.address;
        e.guardianName.value = s.guardian_name;
        e.guardianPhone.value = s.guardian_phone;
        editStudentForm.hidden = false;
        toggleStudentBtn.hidden = false;
        toggleStudentBtn.textContent = s.is_active ? 'Deactivate student' : 'Activate student';
      } else {
        editStudentForm.hidden = true;
        toggleStudentBtn.hidden = true;
      }
      studentDetailBox.hidden = false;
      studentAssignmentLinks.replaceChildren();
      const assignRes = await api(`/api/students/${studentId}/assignments`);
      if (!assignRes.handled && current === generation) {
        for (const a of assignRes.data) {
          const li = document.createElement('li');
          li.textContent = `#${a.fee_assignment_id} ${a.course_name} ${a.academic_year} v${a.version_no} (${a.status}, NPR ${a.total_fee}) `;
          const dlBtn = document.createElement('button');
          dlBtn.type = 'button';
          dlBtn.textContent = 'Download fee statement PDF';
          dlBtn.addEventListener('click', async () => {
            try {
              const response = await request(`/api/students/${studentId}/statement/${a.fee_assignment_id}`);
              if (response.status === 401 || response.status === 403) return loadDashboard();
              if (!response.ok) throw new Error((await response.json()).error || 'Could not download statement.');
              const blob = await response.blob();
              const link = document.createElement('a');
              const matched = response.headers.get('Content-Disposition')?.match(/filename="?([^";]+)"?/i)?.[1];
              link.download = matched || `fee-statement-${a.fee_assignment_id}.pdf`;
              link.href = URL.createObjectURL(blob);
              link.click();
              setTimeout(() => URL.revokeObjectURL(link.href), 60000);
            } catch (error) {
              studentStatusText.textContent = error.message;
            }
          });
          li.append(dlBtn);
          studentAssignmentLinks.append(li);
        }
        if (!assignRes.data.length) {
          const li = document.createElement('li');
          li.textContent = 'No fee assignments yet.';
          studentAssignmentLinks.append(li);
        }
      }
    } catch (error) {
      if (current === generation) studentStatusText.textContent = error.message;
    }
  }

  async function loadUsers() {
    const current = generation;
    const fields = userFilterForm.elements;
    const params = new URLSearchParams();
    if (fields.q.value.trim()) params.set('q', fields.q.value.trim());
    if (fields.role.value) params.set('role', fields.role.value);
    if (fields.status.value && fields.status.value !== 'all') params.set('status', fields.status.value);
    userList.replaceChildren();
    try {
      const result = await api(`/api/users?${params}`);
      if (result.handled || current !== generation) return;
      for (const u of result.data) {
        const li = document.createElement('li');
        li.textContent = `${u.username} (${u.role}, ${u.is_active ? 'active' : 'inactive'}${u.must_change_password ? ', temp password' : ''}) `;
        if (u.username !== currentUsername) {
          const resetBtn = document.createElement('button');
          resetBtn.type = 'button';
          resetBtn.textContent = 'Reset password';
          resetBtn.addEventListener('click', async () => {
            if (!window.confirm(`Reset password for ${u.username}? A new temporary password will be shown once.`)) return;
            try {
              const res = await api(`/api/users/${u.user_id}/reset-password`, { method: 'POST' });
              if (res.handled || current !== generation) return;
              userStatusText.textContent = `Issued temporary password for ${u.username}.`;
              showCredentials(res.data, userStatusText);
              await loadUsers();
            } catch (error) {
              if (current === generation) userStatusText.textContent = error.message;
            }
          });
          li.append(resetBtn, ' ');
          if (u.role !== 'Student') {
            const toggleBtn = document.createElement('button');
            toggleBtn.type = 'button';
            toggleBtn.textContent = u.is_active ? 'Deactivate' : 'Activate';
            toggleBtn.addEventListener('click', async () => {
              const nextActive = !u.is_active;
              if (!window.confirm(`${nextActive ? 'Activate' : 'Deactivate'} user ${u.username}?`)) return;
              try {
                const res = await api(`/api/users/${u.user_id}/status`, {
                  method: 'PATCH', headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ isActive: nextActive })
                });
                if (res.handled || current !== generation) return;
                userStatusText.textContent = `${nextActive ? 'Activated' : 'Deactivated'} ${u.username}.`;
                await loadUsers();
              } catch (error) {
                if (current === generation) userStatusText.textContent = error.message;
              }
            });
            li.append(toggleBtn);
          }
        }
        userList.append(li);
      }
      userStatusText.textContent = userList.children.length ? '' : 'No users found.';
    } catch (error) {
      if (current === generation) userStatusText.textContent = error.message;
    }
  }

  async function loadMyProfile() {
    const current = generation;
    try {
      const result = await api('/api/me/profile');
      if (result.handled || current !== generation) return;
      const p = result.data;
      myProfileDetails.textContent =
        `${p.first_name} ${p.last_name} (${p.registration_no}) · ${p.course_name} · Enrolled ${p.enrollment_date} · ` +
        `DOB: ${p.date_of_birth} · Phone: ${p.phone} · Email: ${p.email || '—'} · Address: ${p.address} · ` +
        `Guardian: ${p.guardian_name} (${p.guardian_phone})`;
      myProfileBox.hidden = false;
    } catch (error) {
      if (current === generation) myProfileDetails.textContent = error.message;
      myProfileBox.hidden = false;
    }
  }

  studentSearchForm.addEventListener('submit', event => {
    event.preventDefault();
    loadStudents(false);
  });
  olderStudentsBtn.addEventListener('click', () => loadStudents(true));
  closeStudentBtn.addEventListener('click', clearStudentDetail);

  editStudentForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!selectedStudent || currentRole !== 'Admin') return;
    const current = generation;
    const data = Object.fromEntries(new FormData(editStudentForm));
    try {
      const res = await api(`/api/students/${selectedStudent.student_id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
      });
      if (res.handled || current !== generation) return;
      studentStatusText.textContent = `Updated ${selectedStudent.registration_no}.`;
      await viewStudent(selectedStudent.student_id);
      await loadStudents(false);
    } catch (error) {
      if (current === generation) studentStatusText.textContent = error.message;
    }
  });

  toggleStudentBtn.addEventListener('click', async () => {
    if (!selectedStudent || currentRole !== 'Admin') return;
    const nextActive = !selectedStudent.is_active;
    if (!window.confirm(`${nextActive ? 'Activate' : 'Deactivate'} ${selectedStudent.registration_no} and their student login account?`)) return;
    const current = generation;
    try {
      const res = await api(`/api/students/${selectedStudent.student_id}/status`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: nextActive })
      });
      if (res.handled || current !== generation) return;
      const targetId = selectedStudent.student_id;
      await loadStudents(false);
      await viewStudent(targetId);
      studentStatusText.textContent = `${nextActive ? 'Activated' : 'Deactivated'} student and login account.`;
    } catch (error) {
      if (current === generation) studentStatusText.textContent = error.message;
    }
  });

  createUserForm.addEventListener('submit', async event => {
    event.preventDefault();
    const current = generation;
    const data = Object.fromEntries(new FormData(createUserForm));
    try {
      const res = await api('/api/users', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
      });
      if (res.handled || current !== generation) return;
      createUserForm.reset();
      userStatusText.textContent = `${res.data.role} account created. Password change required on first login.`;
      showCredentials(res.data, userStatusText);
      await loadUsers();
    } catch (error) {
      if (current === generation) userStatusText.textContent = error.message;
    }
  });

  userFilterForm.addEventListener('submit', event => {
    event.preventDefault();
    loadUsers();
  });

  async function show(role, username) {
    reset();
    currentRole = role;
    currentUsername = username;
    if (role === 'Admin' || role === 'Accountant') {
      studentSection.hidden = false;
      await loadStudents(false);
    }
    if (role === 'Admin') {
      userSection.hidden = false;
      await loadUsers();
    }
    if (role === 'Student') {
      await loadMyProfile();
    }
  }

  return { show, reset };
}
