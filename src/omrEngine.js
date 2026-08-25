import cv from '@techstark/opencv-js';
import { createCanvas, loadImage } from 'canvas';
import jsQR from 'jsqr';

/**
 * Converte imagem (Buffer ou arquivo) para Mat do OpenCV
 */
export async function loadImageToMat(imageBuffer) {
  const img = await loadImage(imageBuffer);
  const canvas = createCanvas(img.width, img.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0);

  const imgData = ctx.getImageData(0, 0, img.width, img.height);
  const mat = cv.matFromImageData(imgData);
  return { mat, canvas, ctx, width: img.width, height: img.height };
}

/**
 * Ordena os 4 cantos no sentido: Top-Left, Top-Right, Bottom-Right, Bottom-Left
 */
function orderCornerPoints(pts) {
  // pts: array de {x, y}
  pts.sort((a, b) => (a.x + a.y) - (b.x + b.y));
  const topLeft = pts[0];
  const bottomRight = pts[3];

  const remaining = [pts[1], pts[2]];
  remaining.sort((a, b) => (a.y - a.x) - (b.y - b.x));
  const topRight = remaining[0];
  const bottomLeft = remaining[1];

  return [topLeft, topRight, bottomRight, bottomLeft];
}

/**
 * Retifica a imagem usando Perspective Transform
 */
export function warpSheet(srcMat, corners, targetWidth = 1000, targetHeight = 1414) {
  const ordered = orderCornerPoints(corners);

  const srcCoords = cv.matFromArray(4, 1, cv.CV_32FC2, [
    ordered[0].x, ordered[0].y,
    ordered[1].x, ordered[1].y,
    ordered[2].x, ordered[2].y,
    ordered[3].x, ordered[3].y
  ]);

  const dstCoords = cv.matFromArray(4, 1, cv.CV_32FC2, [
    0, 0,
    targetWidth - 1, 0,
    targetWidth - 1, targetHeight - 1,
    0, targetHeight - 1
  ]);

  const M = cv.getPerspectiveTransform(srcCoords, dstCoords);
  const warped = new cv.Mat();
  cv.warpPerspective(srcMat, warped, M, new cv.Size(targetWidth, targetHeight));

  srcCoords.delete();
  dstCoords.delete();
  M.delete();

  return warped;
}

/**
 * Processa a folha retificada e detecta as respostas marcadas
 */
export function processAnswers(warpedMat, totalQuestions = 20) {
  const gray = new cv.Mat();
  cv.cvtColor(warpedMat, gray, cv.COLOR_RGBA2GRAY);

  // Binarização Otsu Invertida
  const thresh = new cv.Mat();
  cv.threshold(gray, thresh, 0, 255, cv.THRESH_BINARY_INV | cv.THRESH_OTSU);

  const options = ['A', 'B', 'C', 'D', 'E'];
  const results = {};

  // Mapeamento proporcional baseado na geometria da folha A4 (1000x1414)
  const startY = 270;
  const rowSpacing = 47;
  const optionSpacing = 37;
  const colWidth = 430;
  const bubbleRadius = 11;
  const questionsPerColumn = Math.ceil(totalQuestions / 2);

  for (let q = 1; q <= totalQuestions; q++) {
    const isSecondCol = q > questionsPerColumn;
    const colIndex = isSecondCol ? 1 : 0;
    const rowIndex = isSecondCol ? q - questionsPerColumn - 1 : q - 1;

    const baseX = 110 + (colIndex * colWidth);
    const centerY = Math.round(startY + (rowIndex * rowSpacing));

    const optionScores = [];

    options.forEach((opt, optIndex) => {
      const centerX = Math.round(baseX + 60 + (optIndex * optionSpacing));

      // Criar máscara circular para isolar a bolha
      const mask = cv.Mat.zeros(thresh.rows, thresh.cols, cv.CV_8UC1);
      cv.circle(mask, new cv.Point(centerX, centerY), bubbleRadius, new cv.Scalar(255), -1);

      // Calcular densidade de pixels pretos
      const bubbleROI = new cv.Mat();
      cv.bitwise_and(thresh, thresh, bubbleROI, mask);
      const filledPixels = cv.countNonZero(bubbleROI);
      const totalArea = Math.PI * Math.pow(bubbleRadius, 2);
      const fillRatio = filledPixels / totalArea;

      optionScores.push({ option: opt, ratio: fillRatio });

      mask.delete();
      bubbleROI.delete();
    });

    // Filtra alternativas com preenchimento acima de 40%
    const marked = optionScores.filter(s => s.ratio > 0.40);

    if (marked.length === 1) {
      results[q] = marked[0].option; // Resposta válida
    } else if (marked.length > 1) {
      results[q] = 'DUPLA_MARCACAO'; // Anulada
    } else {
      results[q] = 'EM_BRANCO';
    }
  }

  gray.delete();
  thresh.delete();
  return results;
}

/**
 * Leitura de QR Code na imagem retificada
 */
export function readQRCodeFromMat(mat) {
  const canvas = createCanvas(mat.cols, mat.rows);
  cv.imshow(canvas, mat);
  const ctx = canvas.getContext('2d');
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const qr = jsQR(imgData.data, imgData.width, imgData.height);
  return qr ? JSON.parse(qr.data) : null;
}