import fs from 'fs';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';

/**
 * Configurações geométricas padrão para A4 (em pontos: 1 pt = 1/72 polegada)
 * A4: 595.28 x 841.89 pt
 */
const SHEET_CONFIG = {
  pageWidth: 595.28,
  pageHeight: 841.89,
  margin: 36, // 0.5 polegada
  markerSize: 24, // Tamanho do quadrado marcador nos cantos
  options: ['A', 'B', 'C', 'D', 'E'],
  totalQuestions: 20,
};

export async function generateAnswerSheet(examData, outputPath) {
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 0, bottom: 0, left: 0, right: 0 }
  });

  const stream = fs.createWriteStream(outputPath);
  doc.pipe(stream);

  const { pageWidth, pageHeight, margin, markerSize, options, totalQuestions } = SHEET_CONFIG;

  // 1. Desenhar os 4 Marcadores de Canto (Âncoras de Alinhamento)
  doc.fillColor('black');
  // Superior Esquerdo
  doc.rect(margin, margin, markerSize, markerSize).fill();
  // Superior Direito
  doc.rect(pageWidth - margin - markerSize, margin, markerSize, markerSize).fill();
  // Inferior Esquerdo
  doc.rect(margin, pageHeight - margin - markerSize, markerSize, markerSize).fill();
  // Inferior Direito
  doc.rect(pageWidth - margin - markerSize, pageHeight - margin - markerSize, markerSize, markerSize).fill();

  // 2. Gerar e Inserir o QR Code de Identificação
  const qrPayload = JSON.stringify({
    examId: examData.examId,
    model: examData.model,
    studentId: examData.studentId || null
  });

  const qrDataUrl = await QRCode.toDataURL(qrPayload, { margin: 1, width: 120 });
  const qrBuffer = Buffer.from(qrDataUrl.split(',')[1], 'base64');
  doc.image(qrBuffer, pageWidth - margin - markerSize - 90, margin + 35, { width: 80, height: 80 });

  // 3. Cabeçalho Informativo
  const headerX = margin + markerSize + 15;
  const headerValue = (value, placeholder) => value || placeholder;

  doc.font('Helvetica-Bold').fontSize(12).text('Centro Educa Mais Ana Isabel Tavares', headerX, margin + 5);
  doc.font('Helvetica').fontSize(10);
  doc.text(`Turma: ${headerValue(examData.className, '____________________')}`, headerX, margin + 25);
  doc.text(`Ano: ${headerValue(examData.year, '________')}`, headerX + 220, margin + 25);
  doc.text(`Nome do aluno: ${headerValue(examData.studentName, '____________________________')}`, headerX, margin + 45);
  doc.text(`Modelo da prova: ${headerValue(examData.model, '______')}`, headerX, margin + 65);
    doc.text(`Disciplina: ${headerValue(examData.discipline, '________________________')}`, headerX, margin + 85);
    doc.text(`Professor: ${headerValue(examData.teacherName, '____________________________')}`, headerX, margin + 105);

  // Linha separadora
    doc.moveTo(margin + markerSize, margin + 135)
      .lineTo(pageWidth - margin - markerSize, margin + 135)
     .lineWidth(1)
     .strokeColor('#aaaaaa')
     .stroke();

  // 4. Instruções de Preenchimento
  doc.font('Helvetica-Bold').fontSize(9).fillColor('black');
  doc.text('INSTRUÇÕES: Preencha totalmente a bolha com caneta azul ou preta.', margin + markerSize + 10, margin + 145);

  // 5. Grade de Questões (2 Colunas com 10 questões cada, por exemplo)
  const startY = margin + 180;
  const questionsPerColumn = Math.ceil(totalQuestions / 2);
  const columnWidth = (pageWidth - (margin * 2) - (markerSize * 2)) / 2;

  const bubbleRadius = 7;
  const optionSpacing = 22;

  for (let i = 1; i <= totalQuestions; i++) {
    const isSecondCol = i > questionsPerColumn;
    const colIndex = isSecondCol ? 1 : 0;
    const rowIndex = isSecondCol ? i - questionsPerColumn - 1 : i - 1;

    const currentX = margin + markerSize + 20 + (colIndex * columnWidth);
    const currentY = startY + (rowIndex * 28);

    // Número da Questão
    doc.font('Helvetica-Bold').fontSize(10).fillColor('black');
    doc.text(i < 10 ? `0${i}` : `${i}`, currentX, currentY - 4);

    // Bolhas das Alternativas (A, B, C, D, E)
    options.forEach((opt, optIndex) => {
      const bubbleX = currentX + 35 + (optIndex * optionSpacing);
      const bubbleY = currentY;

      // Círculo externo
      doc.circle(bubbleX, bubbleY, bubbleRadius)
         .lineWidth(1)
         .strokeColor('black')
         .stroke();

      // Letra da alternativa centralizada
      doc.font('Helvetica').fontSize(8).fillColor('black');
      doc.text(opt, bubbleX - 3, bubbleY - 4);
    });
  }

  doc.end();
  return new Promise((resolve) => stream.on('finish', resolve));
}

// Execução de teste
if (process.argv[1].endsWith('generator.js')) {
  generateAnswerSheet({
    examId: 'AVAL-2026-T200',
    model: 'A',
    className: 'T-200 CPG',
    year: '2026',
    studentName: 'George Torres Portugal',
    discipline: 'Governança de TI',
    teacherName: 'George Torres Portugal'
  }, './output/gabarito_exemplo.pdf').then(() => {
    console.log('Folha de respostas gerada em: output/gabarito_exemplo.pdf');
  });
}