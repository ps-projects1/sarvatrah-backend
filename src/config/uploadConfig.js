const multer = require("multer");
const path = require("path");
const fs = require("fs");

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    let uploadPath = "public/images/holidays/";

    if (file.fieldname === "themeImg") {
      uploadPath = path.join(uploadPath, "theme-images");
    } else if (file.fieldname === "packageImages") {
      uploadPath = path.join(uploadPath, "package-images");
    } else if (file.fieldname === "vehicleImages") {
      uploadPath = path.join(uploadPath, "vehicle-images");
    } else if (file.fieldname === "files") {
      uploadPath = path.join(uploadPath, "files");
    }

    // Create directory if it does not exist
    fs.mkdirSync(uploadPath, { recursive: true });

    cb(null, uploadPath);
  },

  filename: function (req, file, cb) {
    const uniqueSuffix =
      Date.now() + "-" + Math.round(Math.random() * 1e9);

    const ext = path.extname(file.originalname);

    cb(null, uniqueSuffix + ext);
  },
});

// Allow image files
const fileFilter = (req, file, cb) => {
  const allowedTypes = [
    "image/jpeg",
    "image/png",
    "image/webp",
  ];

  if (allowedTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(
      new Error(
        "Invalid file type. Only JPEG, PNG, and WebP are allowed."
      ),
      false
    );
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 10 * 1024 * 1024,
  },
});

module.exports = upload;
