import express from 'express';
import multer from 'multer';
import ExcelJS from 'exceljs';
import path from 'path';
import { fileURLToPath } from 'url';
import { generateAnswerSheet } from './generator.js';
import { loadImageToMat, warpSheet, processAnswers } from './omrEngine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const upload = multer({ limits: { fileSize: 10 * 1024 * 1024 } });

app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

// Base de dados estruturada
const db = {
  classes: [
    { id: 1, name: 'T-200 CPG', year: '2026' }
  ],
  students: [
    { id: 1, classId: 1, name: 'George Torres Portugal', enrollment: '2026001' },
    { id: 2, classId: 1, name: 'Aluno Exemplo 02', enrollment: '2026002' }
  ],
  exams: [
    {
      id: 1,
      title: 'Avaliação de Redes e Cibersegurança',
      classId: 1,
      className: 'T-200 CPG',
      model: 'A',
      questionsCount: 20,
      answerKey: {
        1: 'A', 2: 'C', 3: 'B', 4: 'D', 5: 'E',
        6: 'A', 7: 'A', 8: 'C', 9: 'E', 10: 'B',
        11: 'D', 12: 'B', 13: 'C', 14: 'A', 15: 'E',
        16: 'D', 17: 'C', 18: 'B', 19: 'A', 20: 'E'
      }
    }
  ],
  grades: []
};

// ==========================================
// ROTAS DE TURMAS
// ==========================================
app.get('/api/classes', (req, res) => res.json(db.classes));

app.post('/api/classes', (req, res) => {
  const newClass = { id: Date.now(), ...req.body };
  db.classes.push(newClass);
  res.json(newClass);
});

app.put('/api/classes/:id', (req, res) => {
  const classId = parseInt(req.params.id);
  const index = db.classes.findIndex(c => c.id === classId);
  if (index === -1) return res.status(404).json({ error: 'Turma não encontrada' });

  db.classes[index] = { ...db.classes[index], ...req.body };
  res.json(db.classes[index]);
});

app.delete('/api/classes/:id', (req, res) => {
  const classId = parseInt(req.params.id);
  db.classes = db.classes.filter(c => c.id !== classId);
  // Exclui em cascata alunos vinculados à turma
  db.students = db.students.filter(s => s.classId !== classId);
  res.json({ success: true });
});

// ==========================================
// ROTAS DE ALUNOS
// ==========================================
app.get('/api/students', (req, res) => res.json(db.students));

app.get('/api/classes/:id/students', (req, res) => {
  const classId = parseInt(req.params.id);
  res.json(db.students.filter(s => s.classId === classId));
});

app.post('/api/classes/:id/students', (req, res) => {
  const classId = parseInt(req.params.id);
  const newStudent = { id: Date.now(), classId, ...req.body };
  db.students.push(newStudent);
  res.json(newStudent);
});

app.put('/api/students/:id', (req, res) => {
  const studentId = parseInt(req.params.id);
  const index = db.students.findIndex(s => s.id === studentId);
  if (index === -1) return res.status(404).json({ error: 'Aluno não encontrado' });

  db.students[index] = { ...db.students[index], ...req.body };
  res.json(db.students[index]);
});

app.delete('/api/students/:id', (req, res) => {
  const studentId = parseInt(req.params.id);
  db.students = db.students.filter(s => s.id !== studentId);
  res.json({ success: true });
});

// ==========================================
// ROTAS DE AVALIAÇÕES
// ==========================================
app.get('/api/exams', (req, res) => res.json(db.exams));

app.post('/api/exams', (req, res) => {
  const targetClass = db.classes.find(c => c.id === parseInt(req.body.classId));
  const newExam = {
    id: Date.now(),
    className: targetClass ? targetClass.name : 'Turma Geral',
    ...req.body
  };
  db.exams.push(newExam);
  res.json(newExam);
});

app.put('/api/exams/:id', (req, res) => {
  const examId = parseInt(req.params.id);
  const index = db.exams.findIndex(e => e.id === examId);
  if (index === -1) return res.status(404).json({ error: 'Avaliação não encontrada' });

  db.exams[index] = { ...db.exams[index], ...req.body };
  res.json(db.exams[index]);
});

app.delete('/api/exams/:id', (req, res) => {
  const examId = parseInt(req.params.id);
  db.exams = db.exams.filter(e => e.id !== examId);
  db.grades = db.grades.filter(g => g.examId !== examId);
  res.json({ success: true });
});

// Gerar PDF da avaliação
app.get('/api/exams/:id/pdf', async (req, res) => {
  const exam = db.exams.find(e => e.id === parseInt(req.params.id));
  if (!exam) return res.status(404).send('Avaliação não encontrada');

  const filePath = path.join(__dirname, `../output/exam_${exam.id}_${exam.model}.pdf`);
  await generateAnswerSheet({
    examId: `EXAM-${exam.id}`,
    model: exam.model,
    title: exam.title,
    className: exam.className,
    schoolName: 'Centro Educa Mais Ana Isabel Tavares',
    studentName: '',
    studentId: ''
  }, filePath);

  res.download(filePath);
});

// ==========================================
// ROTA DE CORREÇÃO OMR
// ==========================================
app.post('/api/grading/scan', upload.single('sheet_image'), async (req, res) => {
  try {
    const examId = parseInt(req.body.examId);
    const exam = db.exams.find(e => e.id === examId);

    const { mat } = await loadImageToMat(req.file.buffer);
    const detectedCorners = [
      { x: 40, y: 40 },
      { x: mat.cols - 40, y: 40 },
      { x: mat.cols - 40, y: mat.rows - 40 },
      { x: 40, y: mat.rows - 40 }
    ];

    const warped = warpSheet(mat, detectedCorners, 1000, 1414);
    const studentAnswers = processAnswers(warped, exam ? exam.questionsCount : 20);

    let correctCount = 0;
    const detailedResults = {};

    if (exam && exam.answerKey) {
      for (const [qNum, correctOpt] of Object.entries(exam.answerKey)) {
        const studentOpt = studentAnswers[qNum];
        const isCorrect = studentOpt === correctOpt;
        if (isCorrect) correctCount++;

        detailedResults[qNum] = {
          student: studentOpt,
          correct: correctOpt,
          isCorrect
        };
      }
    }

    const score = (correctCount / exam.questionsCount) * 10;

    db.grades.push({
      id: Date.now(),
      examId: exam.id,
      studentName: 'Aluno Corrigido',
      enrollment: '2026001',
      model: exam.model,
      score,
      correctCount,
      totalQuestions: exam.questionsCount,
      date: new Date().toLocaleDateString('pt-BR')
    });

    warped.delete();
    mat.delete();

    res.json({
      success: true,
      score: parseFloat(score.toFixed(2)),
      correctCount,
      totalQuestions: exam.questionsCount,
      results: detailedResults
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Erro ao processar imagem.' });
  }
});

// Resultados da Avaliação
app.get('/api/exams/:id/results', (req, res) => {
  const examId = parseInt(req.params.id);
  res.json(db.grades.filter(g => g.examId === examId));
});

// Exportar para Excel (.xlsx)
app.get('/api/exams/:id/export-excel', async (req, res) => {
  const examId = parseInt(req.params.id);
  const exam = db.exams.find(e => e.id === examId);
  const results = db.grades.filter(g => g.examId === examId);

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Notas');

  sheet.columns = [
    { header: 'Matrícula', key: 'enrollment', width: 15 },
    { header: 'Nome do Aluno', key: 'studentName', width: 35 },
    { header: 'Modelo', key: 'model', width: 10 },
    { header: 'Acertos', key: 'correctCount', width: 12 },
    { header: 'Total Questões', key: 'totalQuestions', width: 15 },
    { header: 'Nota Final', key: 'score', width: 12 },
    { header: 'Data Correção', key: 'date', width: 22 }
  ];

  results.forEach(r => sheet.addRow(r));

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename=relatorio_${exam ? exam.title.replace(/\s+/g, '_') : 'notas'}.xlsx`);

  await workbook.xlsx.write(res);
  res.end();
});

// Exportar para CSV
app.get('/api/exams/:id/export-csv', (req, res) => {
  const examId = parseInt(req.params.id);
  const results = db.grades.filter(g => g.examId === examId);

  let csv = 'Matricula,Nome,Modelo,Acertos,TotalQuestoes,NotaFinal\n';
  results.forEach(r => {
    csv += `"${r.enrollment}","${r.studentName}","${r.model}",${r.correctCount},${r.totalQuestions},${r.score.toFixed(2)}\n`;
  });

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename=notas.csv');
  res.send(csv);
});

const PORT = 3000;
app.listen(PORT, () => {
  console.log(`Interface Web e Servidor ativos em: http://localhost:${PORT}`);
});