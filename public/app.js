// Controle de Abas
function showTab(tabId) {
  document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
  document.querySelectorAll('.tab-content').forEach(content => content.classList.remove('active'));
  
  event.currentTarget.classList.add('active');
  document.getElementById(tabId).classList.add('active');

  if (tabId === 'tab-avaliacoes' || tabId === 'tab-correcao' || tabId === 'tab-relatorios') {
    loadClassesDropdowns();
    loadExamsDropdowns();
  }
}

// Inicialização
document.addEventListener('DOMContentLoaded', () => {
  renderAnswerKeyInputs(20);
  loadClasses();
  loadExams();

  document.getElementById('examQuestionsCount').addEventListener('change', (e) => {
    renderAnswerKeyInputs(parseInt(e.target.value) || 20);
  });
});

// Renderizar Grade de Respostas do Gabarito Oficial
function renderAnswerKeyInputs(count) {
  const container = document.getElementById('answerKeyInputs');
  container.innerHTML = '';
  for (let i = 1; i <= count; i++) {
    const qNum = i < 10 ? `0${i}` : `${i}`;
    container.innerHTML += `
      <div class="q-box">
        <label><b>Q${qNum}:</b></label>
        <select id="key_q_${i}">
          <option value="A">A</option>
          <option value="B">B</option>
          <option value="C">C</option>
          <option value="D">D</option>
          <option value="E">E</option>
        </select>
      </div>
    `;
  }
}

// 1. Turmas e Alunos
async function addClass() {
  const name = document.getElementById('className').value;
  const year = document.getElementById('classYear').value;
  if (!name) return alert('Informe o nome da turma');

  await fetch('/api/classes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, year })
  });

  document.getElementById('className').value = '';
  document.getElementById('classYear').value = '';
  loadClasses();
}

async function addStudent() {
  const classId = document.getElementById('selectClassStudent').value;
  const name = document.getElementById('studentName').value;
  const enrollment = document.getElementById('studentEnrollment').value;
  if (!name || !enrollment) return alert('Preencha os dados do aluno');

  await fetch(`/api/classes/${classId}/students`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, enrollment })
  });

  document.getElementById('studentName').value = '';
  document.getElementById('studentEnrollment').value = '';
  loadStudents(classId);
}

async function deleteClass() {
  const select = document.getElementById('selectClassStudent');
  const classId = select.value;
  const className = select.options[select.selectedIndex]?.text || 'esta turma';
  if (!classId) return alert('Selecione uma turma para excluir');
  if (!confirm(`Deseja excluir ${className}? Os alunos e avaliações vinculados também serão removidos.`)) return;

  try {
    const res = await fetch(`/api/classes/${classId}`, { method: 'DELETE' });
    if (!res.ok) {
      const error = await res.json().catch(() => ({}));
      return alert(error.error || 'Não foi possível excluir a turma');
    }
  } catch (error) {
    alert('Não foi possível conectar ao servidor. Reinicie o servidor e tente novamente.');
    return;
  }

  await loadClasses();
  loadExams();
}

async function loadClasses() {
  const res = await fetch('/api/classes');
  const classes = await res.json();
  
  const selectStudent = document.getElementById('selectClassStudent');
  selectStudent.innerHTML = classes.map(c => `<option value="${c.id}">${c.name} (${c.year})</option>`).join('');
  if (classes.length > 0) {
    loadStudents(classes[0].id);
  } else {
    document.getElementById('studentsListTable').innerHTML = '<p class="text-muted">Nenhuma turma cadastrada.</p>';
  }
  loadClassesDropdowns();
}

async function loadStudents(classId) {
  const res = await fetch(`/api/classes/${classId}/students`);
  const students = await res.json();
  const container = document.getElementById('studentsListTable');
  container.innerHTML = `
    <table class="table-custom">
      <thead><tr><th>Matrícula</th><th>Nome</th></tr></thead>
      <tbody>
        ${students.map(s => `<tr><td><b>${s.enrollment}</b></td><td>${s.name}</td></tr>`).join('')}
      </tbody>
    </table>
  `;
}

function loadClassesDropdowns() {
  fetch('/api/classes').then(r => r.json()).then(classes => {
    const selectExam = document.getElementById('selectClassExam');
    selectExam.innerHTML = classes.map(c => `<option value="${c.id}">${c.name}</option>`).join('');
  });
}

// 2. Avaliações
async function createExam() {
  const title = document.getElementById('examTitle').value;
  const classId = document.getElementById('selectClassExam').value;
  const model = document.getElementById('examModel').value;
  const questionsCount = parseInt(document.getElementById('examQuestionsCount').value);

  const answerKey = {};
  for (let i = 1; i <= questionsCount; i++) {
    answerKey[i] = document.getElementById(`key_q_${i}`).value;
  }

  await fetch('/api/exams', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, classId, model, questionsCount, answerKey })
  });

  alert('Avaliação cadastrada com sucesso!');
  loadExams();
}

async function loadExams() {
  const res = await fetch('/api/exams');
  const exams = await res.json();
  
  const examsList = document.getElementById('examsList');
  examsList.innerHTML = exams.map(e => `
    <div class="q-box mt-3" style="padding: 14px;">
      <div>
        <strong>${e.title}</strong> (Turma: ${e.className} | Mod. ${e.model})<br>
        <small class="text-muted">${e.questionsCount} questões</small>
      </div>
      <a href="/api/exams/${e.id}/pdf" target="_blank" class="btn btn-primary">
        <i class="fa-solid fa-file-pdf"></i> Baixar Cartões PDF
      </a>
    </div>
  `).join('');

  loadExamsDropdowns();
}

function loadExamsDropdowns() {
  fetch('/api/exams').then(r => r.json()).then(exams => {
    const opts = exams.map(e => `<option value="${e.id}">${e.title} (${e.className} - Mod. ${e.model})</option>`).join('');
    document.getElementById('selectExamGrading').innerHTML = opts;
    document.getElementById('selectExamReport').innerHTML = opts;
  });
}

// 3. Correção
async function scanSheet() {
  const examId = document.getElementById('selectExamGrading').value;
  const fileInput = document.getElementById('sheetFile');
  if (fileInput.files.length === 0) return alert('Selecione a foto do gabarito.');

  const formData = new FormData();
  formData.append('sheet_image', fileInput.files[0]);
  formData.append('examId', examId);

  const res = await fetch('/api/grading/scan', { method: 'POST', body: formData });
  const data = await res.json();

  const resDiv = document.getElementById('scanResult');
  resDiv.style.display = 'block';
  resDiv.innerHTML = `
    <h3>Resultado da Correção:</h3>
    <p><b>Nota:</b> <span class="badge badge-success" style="font-size: 1.1rem;">${data.score} / 10.0</span></p>
    <p><b>Acertos:</b> ${data.correctCount} / ${data.totalQuestions}</p>
    <hr class="mt-3">
    <div class="mt-3">
      <strong>Detalhamento Questão por Questão:</strong>
      <div class="answer-key-grid mt-3">
        ${Object.entries(data.results).map(([q, r]) => `
          <div class="q-box" style="border-left: 4px solid ${r.isCorrect ? '#2e7d32' : '#c62828'}">
            <span>Q${q}: <b>${r.student}</b></span>
            <span class="badge ${r.isCorrect ? 'badge-success' : 'badge-danger'}">Gab: ${r.correct}</span>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

// 4. Relatórios & Exportação
async function loadExamReport() {
  const examId = document.getElementById('selectExamReport').value;
  if (!examId) return;

  const res = await fetch(`/api/exams/${examId}/results`);
  const results = await res.json();

  const container = document.getElementById('reportTableContainer');
  container.innerHTML = `
    <table class="table-custom">
      <thead>
        <tr>
          <th>Matrícula</th>
          <th>Nome do Aluno</th>
          <th>Mod.</th>
          <th>Acertos</th>
          <th>Nota Final</th>
        </tr>
      </thead>
      <tbody>
        ${results.map(r => `
          <tr>
            <td><b>${r.enrollment}</b></td>
            <td>${r.studentName}</td>
            <td>${r.model}</td>
            <td>${r.correctCount}/${r.totalQuestions}</td>
            <td><b style="color: ${r.score >= 6 ? '#2e7d32' : '#c62828'}">${r.score.toFixed(1)}</b></td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

function exportExcel() {
  const examId = document.getElementById('selectExamReport').value;
  window.open(`/api/exams/${examId}/export-excel`, '_blank');
}

function exportCSV() {
  const examId = document.getElementById('selectExamReport').value;
  window.open(`/api/exams/${examId}/export-csv`, '_blank');
}