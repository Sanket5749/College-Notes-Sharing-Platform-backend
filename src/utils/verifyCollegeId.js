import { createWorker } from 'tesseract.js';

const COLLEGE_NAME_REGEX = /\br\s*c\s+patel\s+institute\s+of\s+technology\b/;
let workerPromise;

const getOcrWorker = () => {
  if (!workerPromise) {
    workerPromise = createWorker('eng').catch((error) => {
      workerPromise = undefined;
      throw error;
    });
  }
  return workerPromise;
};

export const verifyCollegeId = async (imageBuffer, expectedPrn) => {
  const worker = await getOcrWorker();
  const {
    data: { text },
  } = await worker.recognize(imageBuffer);
  const normalizedText = text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

  if (!COLLEGE_NAME_REGEX.test(normalizedText)) {
    return {
      valid: false,
      message: 'The image must show an R. C. Patel Institute of Technology college ID.',
    };
  }

  const detectedPrns = normalizedText.match(/\b\d{9}\b/g) || [];
  if (!detectedPrns.includes(expectedPrn)) {
    return {
      valid: false,
      message: 'The PRN on the college ID does not match the entered PRN.',
    };
  }

  return { valid: true };
};
