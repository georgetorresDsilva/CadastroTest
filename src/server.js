import express from 'express';
import multer from 'multer';
import ExcelJS from 'exceljs';
import path from 'path';
import { fileURLToPath } from 'url';
import { generateAnswerSheet } from './generator.js';
import { loadImageToMat, warpSheet, processAnswers, readQRCodeFromMat } from './omrEngine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const upload = multer({ limits: { fileSize: 10 * 1024 * 1024 } });

app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

// Banco de dados em memória local (estruturado para uso direto)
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

// Rotas de Turmas e Alunos
app.get('/api/classes', (req, res) => res.json(db.classes));

app.post('/api/classes', (req, res) => {
  const nextId = db.classes.reduce((maxId, currentClass) => Math.max(maxId, currentClass.id), 0) + 1;
  const newClass = { id: nextId, ...req.body };
  db.classes.push(newClass);
  res.json(newClass);
});

app.delete('/api/classes/:id', (req, res) => {
  const classId = parseInt(req.params.id);
  const classIndex = db.classes.findIndex(c => c.id === classId);
  if (classIndex === -1) return res.status(404).json({ error: 'Turma não encontrada' });

  db.classes.splice(classIndex, 1);
  db.students = db.students.filter(student => student.classId !== classId);
  db.exams = db.exams.filter(exam => parseInt(exam.classId) !== classId);

  res.json({ success: true });
});

app.get('/api/classes/:id/students', (req, res) => {
  const classId = parseInt(req.params.id);
  res.json(db.students.filter(s => s.classId === classId));
});

app.post('/api/classes/:id/students', (req, res) => {
  const classId = parseInt(req.params.id);
  const newStudent = { id: db.students.length + 1, classId, ...req.body };
  db.students.push(newStudent);
  res.json(newStudent);
});

// Rotas de Avaliações
app.get('/api/exams', (req, res) => res.json(db.exams));

app.post('/api/exams', (req, res) => {
  const targetClass = db.classes.find(c => c.id === parseInt(req.body.classId));
  const newExam = {
    id: db.exams.length + 1,
    className: targetClass ? targetClass.name : 'Turma Geral',
    ...req.body
  };
  db.exams.push(newExam);
  res.json(newExam);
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

// Rota de Correção OMR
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

    // Salvar registro de nota
    db.grades.push({
      examId: exam.id,
      studentName: 'Aluno Teste',
      enrollment: '2026001',
      model: exam.model,
      score,
      correctCount,
      totalQuestions: exam.questionsCount,
      date: new Date().toISOString()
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