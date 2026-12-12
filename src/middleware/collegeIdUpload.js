import multer from 'multer';

const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
const allowedMimeTypes = new Set(['image/jpeg', 'image/png']);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_SIZE, files: 1 },
  fileFilter: (req, file, callback) => {
    if (!allowedMimeTypes.has(file.mimetype)) {
      const error = new Error('College ID must be a JPEG or PNG image.');
      error.statusCode = 400;
      return callback(error);
    }
    callback(null, true);
  },
});

export const collegeIdUpload = (req, res, next) => {
  upload.single('collegeId')(req, res, (error) => {
    if (error instanceof multer.MulterError) {
      const message =
        error.code === 'LIMIT_FILE_SIZE'
          ? 'College ID image must be 5 MB or smaller.'
          : `College ID upload failed: ${error.message}`;
      return res.status(400).json({ success: false, message });
    }
    if (error) {
      return res.status(error.statusCode || 400).json({
        success: false,
        message: error.message || 'College ID upload failed.',
      });
    }
    next();
  });
};
